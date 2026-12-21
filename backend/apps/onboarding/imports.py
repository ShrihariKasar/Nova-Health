"""Bulk import (client onboarding Phase 5b): medicines, lab tests and radiology studies from a CSV file (Excel: Save as
CSV), or from a starter list. Always a preview first: every row is checked and marked NEW / UPDATE / UNCHANGED / ERROR with
the reason, and nothing is saved until the person confirms. Saving is all-or-nothing and recorded in the audit trail.

Prices: lab tests and radiology studies are imported without prices (they are set and approved through Billing); a
medicine's MRP may be given (it is printed on the pack). Starter lists never carry prices. Price lists (tariffs) have their
own import in Billing (billing TariffGovernanceService.batch_import), which keeps Billing's approval rules."""
import csv
import io
from decimal import Decimal, InvalidOperation

from django.apps import apps
from django.db import transaction

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from . import opening, starter
from .gate import modules_on

MAX_ROWS = 3000
PRICE_FIELDS = ('price', 'tpa_price', 'unit_price', 'cost_price')
MAX_BYTES = 2 * 1024 * 1024
YES = {'yes', 'y', 'true', '1'}
NO = {'no', 'n', 'false', '0', ''}
SCHEDULES = {'H': 'H', 'SCHEDULE H': 'H', 'H1': 'H1', 'SCHEDULE H1': 'H1', 'X': 'X', 'SCHEDULE X': 'X', 'OTC': 'OTC', 'NA': 'NA', '': 'NA'}
FORMS = ['TABLET', 'CAPSULE', 'SYRUP', 'INJECTION', 'IV_FLUID', 'OINTMENT', 'INHALER', 'DROPS', 'OTHER']

# kind: title, model, key field, the module(s) that must be on (any), department admins who may import, extra roles,
#       columns [(column, required, help)]
KINDS = {
    'MEDICINES': {
        'title': 'Medicines', 'model': 'inventory.PharmacyMedicine', 'key': 'item_code', 'modules': ['PHARMACY', 'INVENTORY'],
        'departments': ['PHARMACY', 'INVENTORY'], 'roles': [RoleType.INVENTORY_MANAGER],
        'columns': [('code', True, 'Your item code, e.g. PARA500'), ('name', True, 'As shown to staff, e.g. Paracetamol 500 mg'),
                    ('generic_name', False, ''), ('brand', False, ''), ('manufacturer', False, ''), ('strength', False, 'e.g. 500 mg'),
                    ('form', False, ', '.join(FORMS)), ('unit', False, 'TABLET, CAPSULE, VIAL, AMPOULE, STRIP …'),
                    ('schedule', False, 'H, H1, X, OTC or NA'), ('cold_chain', False, 'yes / no'),
                    ('reorder_level', False, 'whole number'), ('mrp', False, 'MRP per unit in rupees (optional)')],
    },
    'LAB_TESTS': {
        'title': 'Lab tests', 'model': 'lab.LabTest', 'key': 'test_code', 'modules': ['LAB'], 'departments': ['LAB'], 'roles': [],
        'columns': [('code', True, 'e.g. CBC'), ('name', True, 'e.g. Complete Blood Count'), ('category', False, 'e.g. Hematology'),
                    ('sample_type', False, 'e.g. Serum (SST)'), ('container_type', False, 'e.g. Gold Top Tube'),
                    ('turnaround_hours', False, 'whole number')],
    },
    'RADIOLOGY_STUDIES': {
        'title': 'Radiology studies', 'model': 'radiology.Study', 'key': 'code', 'modules': ['RADIOLOGY'], 'departments': ['RADIOLOGY'], 'roles': [],
        'columns': [('code', True, 'e.g. XR-CHEST-PA'), ('name', True, 'e.g. X-ray Chest PA view'), ('modality', True, 'CT, MR, US or XR'),
                    ('body_part', False, 'e.g. Chest'), ('contrast', False, 'yes / no'), ('preparation', False, 'patient instructions'),
                    ('duration_minutes', False, 'whole number')],
    },
    'OPENING_STOCK': opening.KIND,   # opening pharmacy stock (opening.py): only before go-live
}


class ImportError_(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status
        super().__init__(message)


def _model(kind):
    return apps.get_model(*KINDS[kind]['model'].split('.'))


def _on(kind):
    from .brand import is_client   # Job 3: per hospital
    if not is_client():
        return True
    return any(m in modules_on() for m in KINDS[kind]['modules'])


def _may(user, kind):
    if not (user and user.is_active):
        return False
    if user.role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN) or user.role in KINDS[kind]['roles']:
        return True
    if user.role == RoleType.DEPARTMENT_ADMIN:
        from apps.organization.models import StaffDepartmentAssignment
        return StaffDepartmentAssignment.objects.filter(user=user, is_active=True, department__code__in=KINDS[kind]['departments']).exists()
    return False


def overview(user):
    out = []
    for kind, k in KINDS.items():
        if not _may(user, kind):
            continue
        stock_kind = kind == 'OPENING_STOCK'
        out.append({'kind': kind, 'title': k['title'], 'moduleOn': _on(kind),
                    'count': opening.count() if stock_kind else _model(kind).objects.count(),
                    'locked': opening.locked() if stock_kind else False,
                    'byPharmacy': stock_kind and not opening.can_store(user),
                    'starterSize': len(starter.rows(kind)),
                    'columns': [{'name': c, 'required': r, 'help': h} for c, r, h in k['columns']]})
    if not out:
        raise ImportError_('You cannot import any lists.', 403)
    return {'kinds': out, 'maxRows': MAX_ROWS}


def template(kind):
    """The CSV template: the header row and one example row (from the starter list)."""
    if kind not in KINDS:
        raise ImportError_('Unknown list.', 404)
    cols = [c for c, _, _ in KINDS[kind]['columns']]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(cols)
    if kind == 'OPENING_STOCK':
        w.writerow(opening.EXAMPLE)
        return buf.getvalue()
    example = starter.rows(kind)[:1]
    for r in example:
        w.writerow([r.get(c, '') for c in cols])
    return buf.getvalue()


def _read_csv(text):
    text = (text or '').lstrip('﻿')
    if len(text.encode('utf-8')) > MAX_BYTES:
        raise ImportError_('The file is larger than 2 MB. Split it into smaller files.')
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ImportError_('The file is empty. Download the template, fill it in and save it as CSV.')
    rows = [{(k or '').strip().lower().replace(' ', '_'): (v or '').strip() for k, v in r.items() if k is not None} for r in reader]
    rows = [r for r in rows if any(r.values())]
    if len(rows) > MAX_ROWS:
        raise ImportError_(f'At most {MAX_ROWS} rows in one file.')
    return [h.strip().lower().replace(' ', '_') for h in reader.fieldnames], rows


def _int(v, label):
    if v in ('', None):
        return None
    try:
        n = int(Decimal(v))
    except (InvalidOperation, ValueError):
        raise ValueError(f'{label} must be a whole number.')
    if n < 0:
        raise ValueError(f'{label} cannot be negative.')
    return n


def _bool(v, label):
    s = str(v or '').strip().lower()
    if s in YES:
        return True
    if s in NO:
        return False
    raise ValueError(f'{label} must be yes or no.')


def _fields(kind, r):
    """The model fields for one row, or ValueError with the reason."""
    if kind == 'MEDICINES':
        sched = SCHEDULES.get(r.get('schedule', '').upper())
        if sched is None:
            raise ValueError('Schedule must be H, H1, X, OTC or NA.')
        form = (r.get('form') or 'OTHER').upper().replace(' ', '_')
        if form not in FORMS:
            raise ValueError(f"Form must be one of {', '.join(FORMS)}.")
        f = {'name': r['name'][:200], 'generic_name': r.get('generic_name', '')[:200], 'brand': r.get('brand', '')[:120],
             'manufacturer': r.get('manufacturer', '')[:120], 'strength': r.get('strength', '')[:60], 'category': form,
             'unit_of_measure': (r.get('unit') or 'TABLET').upper()[:30], 'schedule': sched, 'is_cold_chain': _bool(r.get('cold_chain'), 'Cold chain'),
             'requires_prescription': sched in ('H', 'H1', 'X'), 'is_narcotic': sched == 'X', 'item_type': 'MEDICINE'}
        level = _int(r.get('reorder_level'), 'Reorder level')
        if level is not None:
            f['reorder_level'] = level
        if r.get('mrp'):
            try:
                mrp = Decimal(r['mrp'])
            except InvalidOperation:
                raise ValueError('MRP must be a number.')
            if mrp < 0:
                raise ValueError('MRP cannot be negative.')
            f['unit_price'] = mrp
        return f
    if kind == 'LAB_TESTS':
        f = {'name': r['name'][:200], 'category': r.get('category', '')[:100], 'sample_type': r.get('sample_type', '')[:100],
             'container_type': r.get('container_type', '')[:100]}
        hours = _int(r.get('turnaround_hours'), 'Turnaround hours')
        if hours is not None:
            f['turnaround_hours'], f['tat_minutes'] = hours, hours * 60
        return f
    Modality = apps.get_model('radiology', 'Modality')
    mod = Modality.objects.filter(code=r.get('modality', '').upper()).first()
    if not mod:
        codes = ', '.join(Modality.objects.values_list('code', flat=True)) or 'none set up'
        raise ValueError(f'Modality must be one of: {codes}.')
    f = {'name': r['name'][:200], 'modality': mod, 'body_part': r.get('body_part', '')[:60], 'contrast': _bool(r.get('contrast'), 'Contrast'),
         'preparation': r.get('preparation', '')}
    mins = _int(r.get('duration_minutes'), 'Duration')
    if mins is not None:
        f['duration_minutes'] = mins
    return f


def _fit(M, fields):
    """Cut text to each column's length (a long name never fails the save)."""
    for name, v in fields.items():
        size = getattr(M._meta.get_field(name), 'max_length', None)
        if size and isinstance(v, str):
            fields[name] = v[:size]
    return fields


def _same(obj, fields):
    for k, v in fields.items():
        cur = getattr(obj, k)
        if hasattr(cur, 'pk') and hasattr(v, 'pk'):
            if cur.pk != v.pk:
                return False
        elif str(cur if cur is not None else '') != str(v if v is not None else ''):
            return False
    return True


def run(user, kind, csv_text=None, use_starter=False, dry_run=True):
    if kind not in KINDS:
        raise ImportError_('Unknown list.', 404)
    if not _may(user, kind):
        raise ImportError_('You cannot import this list.', 403)
    if not _on(kind):
        raise ImportError_(f"{KINDS[kind]['title']} are not in your plan. Add the module first (Departments).")
    k = KINDS[kind]
    if kind == 'OPENING_STOCK':
        if use_starter:
            raise ImportError_('Opening stock has no starter list: it is what is on your own shelves.')
        headers, rows = _read_csv(csv_text)
        missing = [c for c, req, _ in k['columns'] if req and c not in headers]
        if missing:
            raise ImportError_(f"The header row is missing: {', '.join(missing)}. Download the template to see the columns.")
        return opening.run(user, rows, dry_run, ImportError_, _int)
    if use_starter:
        rows = starter.rows(kind)
    else:
        headers, rows = _read_csv(csv_text)
        missing = [c for c, req, _ in k['columns'] if req and c not in headers]
        if missing:
            raise ImportError_(f"The header row is missing: {', '.join(missing)}. Download the template to see the columns.")
    if not rows:
        raise ImportError_('The file has no rows to import.')
    M = _model(kind)
    existing = {getattr(o, k['key']).upper(): o for o in M.objects.all()}
    out, seen = [], set()
    for n, r in enumerate(rows, start=2):
        code = str(r.get('code', '')).strip().upper()[:50]
        row = {'line': n, 'code': code, 'name': r.get('name', ''), 'action': 'ERROR', 'message': ''}
        try:
            if not code:
                raise ValueError('The code is empty.')
            if code in seen:
                raise ValueError('The same code appears twice in the file.')
            seen.add(code)
            if not r.get('name'):
                raise ValueError('The name is empty.')
            limit = M._meta.get_field(k['key']).max_length
            if limit and len(code) > limit:
                raise ValueError(f'The code is longer than {limit} characters.')
            fields = _fit(M, _fields(kind, r))
            obj = existing.get(code)
            row['action'] = 'NEW' if not obj else ('UNCHANGED' if _same(obj, fields) else 'UPDATE')
            if obj and use_starter:
                row['action'], row['message'] = 'UNCHANGED', 'Already in your list: kept as you have it.'
            row['_fields'] = fields
        except ValueError as e:
            row['message'] = str(e)
        out.append(row)
    summary = {a: sum(1 for x in out if x['action'] == a) for a in ('NEW', 'UPDATE', 'UNCHANGED', 'ERROR')}
    result = {'kind': kind, 'dryRun': dry_run, 'starter': use_starter, 'summary': summary,
              'rows': [{x: v for x, v in r.items() if x != '_fields'} for r in out]}
    if dry_run:
        return result
    if summary['ERROR']:
        raise ImportError_(f"{summary['ERROR']} row(s) have errors; nothing was saved. Fix them and upload again.")
    with transaction.atomic():
        for r in out:
            if r['action'] == 'NEW':
                # a new row has no price unless the file gave one (some tables default to a sample price)
                prices = {f: 0 for f in PRICE_FIELDS if f not in r['_fields'] and any(x.name == f for x in M._meta.fields)}
                M.objects.create(**{k['key']: r['code'], 'is_active': True, **prices, **r['_fields']})
            elif r['action'] == 'UPDATE':
                M.objects.filter(pk=existing[r['code']].pk).update(**r['_fields'])
        AuditLog.objects.create(action='MASTER_LIST_IMPORTED', entity_name=k['model'], entity_id=kind, performed_by=user,
                                details={'source': 'starter list' if use_starter else 'CSV file', **summary})
    return result
