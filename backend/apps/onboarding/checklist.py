"""The go-live checklist (client onboarding Phase 5).

For every switched-on module, the masters a hospital needs before it takes real patients, each with a live count. The
Hospital Admin sees who fills each line (the department admins fill their own) and can press "Go live" only when every
required line is done and their own setup sections are complete. Until then the system shows "Setup mode"."""
from django.apps import apps
from django.core.exceptions import FieldError
from django.db import transaction
from django.utils import timezone

from apps.audit.models import AuditLog

from .models import HospitalSetup


def _count(model, **filters):
    """Rows of app.Model matching the filters; a filter the model does not have is dropped (never errors)."""
    app, name = model.split('.')
    try:
        qs = apps.get_model(app, name).objects.all()
    except LookupError:
        return 0
    for k, v in filters.items():
        try:
            qs = qs.filter(**{k: v})
        except FieldError:
            pass
    return qs.count()


def _priced(model):
    """Active rows that carry a price above zero (a price of 0 means Billing has not set it)."""
    app, name = model.split('.')
    M = apps.get_model(app, name)
    field = next((f for f in ('price', 'base_price', 'unit_price') if any(x.name == f for x in M._meta.fields)), None)
    qs = M.objects.filter(is_active=True) if any(x.name == 'is_active' for x in M._meta.fields) else M.objects.all()
    return qs.filter(**{f'{field}__gt': 0}).count() if field else qs.count()


def _tests_with_ranges():
    from apps.lab.models import LabTest
    return sum(1 for s in LabTest.objects.filter(is_active=True).values_list('parameters_schema', flat=True) if s)


def _ipd_prices():
    """(IPD price lines the beds use that Billing has not decided, done). Done once beds exist and each line they use
    has a price or is marked not charged (₹0). Same count as Billing's Tariff master (14 Dec 2026)."""
    from apps.billing.services import TariffGovernanceService
    left = sum(1 for x in TariffGovernanceService.ipd_price_lines() if x['price'] is None and x['beds_in_use'] > 0)
    return left, _count('organization.Bed') > 0 and left == 0


def _staff(roles):
    from apps.accounts.models import User
    return User.objects.filter(is_active=True, role__in=roles).count()


# module key -> [(key, label, unit, who, required, count function)]; a count function may return (count, done)
def _lines():
    from apps.accounts.models import RoleType as R
    return {
        'HOSPITAL': [
            ('campus_beds', 'Campus buildings and beds', 'beds', 'Hospital Admin', False, lambda: _count('organization.Bed')),
        ],
        'OPD': [
            ('doctors', 'Doctors', 'doctors', 'Hospital Admin', True, lambda: _staff([R.DOCTOR])),
            ('chambers', 'Doctors posted to a clinical department (so reception can book them)', 'doctors posted', 'Hospital Admin', True, lambda: _count('organization.DoctorClinic', is_active=True)),
        ],
        'BILLING': [
            ('tariffs', 'Price list (priced services)', 'priced services', 'Billing Manager', True, lambda: _priced('billing.TariffMaster')),
            ('counters', 'Cash counters', 'counters', 'Billing Manager', True, lambda: _count('billing.BillingCounter', is_active=True)),
        ],
        'ACCOUNTS': [
            ('banks', 'Bank accounts', 'accounts', 'Finance Controller', True, lambda: _count('accounting.BankAccount')),
            ('limits', 'Approval limits', 'limits', 'Finance Controller', False, lambda: _count('accounting.DelegationLimit')),
        ],
        'HR': [
            ('leave', 'Leave types', 'leave types', 'HR Admin', True, lambda: _count('hr.LeaveType', is_active=True)),
            ('salary', 'Salary structures', 'structures', 'HR Admin', False, lambda: _count('hr.WorkerSalaryStructure', is_active=True)),
        ],
        'INVENTORY': [
            ('suppliers', 'Suppliers', 'suppliers', 'Inventory Manager', True, lambda: _count('inventory.PharmacySupplier', is_active=True)),
            ('stores', 'Stores', 'stores', 'Inventory Manager', True, lambda: _count('inventory.InventoryLocation', is_active=True)),
        ],
        'PHARMACY': [
            ('medicines', 'Medicine list (with price)', 'medicines', 'Pharmacy admin', True, lambda: _priced('inventory.PharmacyMedicine')),
        ],
        'LAB': [
            ('tests', 'Test catalogue (priced)', 'tests', 'Lab admin', True, lambda: _priced('lab.LabTest')),
            # Phase 7 dry run: a test without reference ranges never flags a critical result (patient safety)
            ('ranges', 'Tests with reference and critical ranges', 'tests', 'Pathologist / Lab admin', True, _tests_with_ranges),
            ('machines', 'Lab machines', 'machines', 'Lab admin', False, lambda: _count('lab.Equipment', is_active=True)),
        ],
        'RADIOLOGY': [
            ('studies', 'Study catalogue (priced)', 'studies', 'Radiology admin', True, lambda: _priced('radiology.Study')),
            ('machines', 'Machines and rooms', 'machines', 'Radiology admin', True, lambda: _count('radiology.Machine')),
        ],
        'EMERGENCY': [
            ('bays', 'Emergency bays', 'bays', 'ED admin', True, lambda: _count('emergency.EdBed', is_active=True)),
            ('ed_prices', 'Emergency prices', 'priced', 'Billing Manager', True,
             lambda: _count('billing.TariffMaster', is_active=True, department='EMERGENCY', base_price__gt=0)),
        ],
        'IPD': [
            ('beds', 'Ward beds', 'beds', 'Hospital Admin', True, lambda: _count('organization.Bed')),
            ('prices', 'IPD prices decided (beds, nursing, rounds)', 'still to decide', 'Billing Manager', True, _ipd_prices),
        ],
        'OT': [
            ('theatres', 'Theatres', 'theatres', 'OT Manager', True, lambda: _count('ot.Theatre', is_active=True)),
            ('procedures', 'Procedures (priced)', 'procedures', 'OT Manager', True, lambda: _priced('ot.Procedure')),
        ],
    }


def build(s=None):
    """The checklist for the switched-on modules: groups of lines, each with its count and whether it is done."""
    from . import modules as M
    s = s or HospitalSetup.objects.first()
    on = ['HOSPITAL', *(s.modules if s else [])]
    lines = _lines()
    groups = []
    for key in on:
        if key not in lines:
            continue
        rows = []
        for k, label, unit, who, required, fn in lines[key]:
            try:
                n = fn()
            except Exception:   # a master table missing on this copy counts as none, never breaks the page
                n = 0
            n, done = n if isinstance(n, tuple) else (n, n > 0)
            rows.append({'key': f'{key}.{k}', 'label': label, 'unit': unit, 'who': who, 'required': required,
                         'count': n, 'done': done})
        groups.append({'module': key, 'name': 'Hospital' if key == 'HOSPITAL' else M.name_of(key), 'lines': rows})
    required = [r for g in groups for r in g['lines'] if r['required']]
    return {'groups': groups, 'requiredDone': sum(r['done'] for r in required), 'requiredTotal': len(required),
            'ready': all(r['done'] for r in required)}


def go_live(user, mine_ready):
    """The Hospital Admin switches the hospital to live. Allowed only when their sections and every required line are done."""
    s = HospitalSetup.objects.select_for_update().first() if transaction.get_connection().in_atomic_block else HospitalSetup.objects.first()
    if not s:
        raise ValueError('No hospital is set up on this system yet.')
    if s.live_at:
        raise ValueError('This hospital is already live.')
    if not mine_ready:
        raise ValueError('Finish your own setup sections first.')
    c = build(s)
    if not c['ready']:
        missing = [f"{g['name']}: {r['label']}" for g in c['groups'] for r in g['lines'] if r['required'] and not r['done']]
        raise ValueError('Not ready yet. Still missing: ' + '; '.join(missing) + '.')
    s.live_at, s.live_by = timezone.now(), user
    s.save(update_fields=['live_at', 'live_by', 'updated_at'])
    AuditLog.objects.create(action='HOSPITAL_WENT_LIVE', entity_name='HospitalSetup', entity_id=str(s.id), performed_by=user,
                            details={'checklist': f"{c['requiredDone']}/{c['requiredTotal']}"})
    return s
