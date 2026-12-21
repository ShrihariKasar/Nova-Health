"""Hospital Admin · Audit trail (hospital-admin plan, phase 6). Read-only.

One search over the hospital's four audit logs: the shared log (staff, lab, inventory, departments, limits…), Billing's
and Accounts' tamper-evident chains, and Pharmacy's governance log. Filters: dates (hospital local days), department,
person, words, and "sensitive only". Sensitive events are the ones a hospital reviews first: role and access changes,
limit changes, overrides, voids, refunds and write-offs, controlled drugs, amended reports, period locks and reopening.
Exports are themselves audited. Nothing here changes a log.
"""
import csv
import io
from datetime import date, datetime, time, timedelta

from django.utils import timezone

SOURCES = {'shared': 'Hospital log', 'billing': 'Billing chain', 'accounts': 'Accounts chain', 'pharmacy': 'Pharmacy governance'}
DEPARTMENTS = {'LAB': 'Laboratory', 'RADIOLOGY': 'Radiology', 'HR': 'HR', 'PHARMACY': 'Pharmacy', 'BILLING': 'Billing', 'ACCOUNTS': 'Accounts', 'INVENTORY': 'Central Inventory',
               'OPD': 'OPD', 'RECEPTION': 'Reception', 'STAFF': 'Staff & access', 'GOVERNANCE': 'Governance', 'OTHER': 'Other'}
# shared-log action prefixes → department (an event's own details.department wins)
PREFIX = [(('RADIOLOGY_',), 'RADIOLOGY'), (('HR_',), 'HR'), (('LAB_', 'SAMPLE_', 'REPORT_', 'QC_', 'RANGES_', 'CRITICAL_', 'ANALYZER_', 'RESULTS_', 'ANALYSIS_'), 'LAB'),
          (('STAFF_', 'DEPARTMENT_', 'PASSWORD_', 'ROSTER_', 'INVENTORY_PROFILE'), 'STAFF'),
          (('REQUISITION_', 'STOCK_', 'PO_', 'GRN_', 'TRANSFER_', 'INVENTORY_', 'SUPPLIER_', 'REORDER_', 'COUNT_', 'PURCHASE_'), 'INVENTORY'),
          (('LIMIT_',), 'GOVERNANCE'), (('OPD_', 'VISIT_', 'CONSULT'), 'OPD'), (('PATIENT_', 'APPOINTMENT_', 'TOKEN_'), 'RECEPTION'),
          (('PHARMACY_', 'DISPENSE', 'CD_'), 'PHARMACY'), (('BILL', 'INVOICE', 'PAYMENT'), 'BILLING')]
SENSITIVE_WORDS = ('ROLE', 'LOGIN', 'PASSWORD', 'DEACTIVAT', 'REACTIVAT', 'ASSIGN', 'PROFILE_GIVEN', 'PROFILE_ENDED', 'LIMIT_', 'OVERRIDE',
                   'EMERGENCY', 'VOID', 'REFUND', 'WRITE_OFF', 'WRITEOFF', 'REVERS', 'CONTROLLED', 'NARCOTIC', 'WITNESS', 'CD_', 'AMEND',
                   'REOPEN', 'LOCK', 'UNLOCK', 'DELETE', 'CANCEL', 'REJECT', 'ESCALAT', 'PRICE', 'TARIFF', 'DISCOUNT', 'BANK')
MAX_PER_SOURCE = 3000


def _dept_of(action, details):
    d = (details or {}).get('department') if isinstance(details, dict) else None
    if isinstance(d, str) and d.upper() in DEPARTMENTS:
        return d.upper()
    a = (action or '').upper()
    for prefixes, dept in PREFIX:
        if a.startswith(prefixes):
            return dept
    return 'OTHER'


def _sensitive(*texts):
    t = ' '.join(str(x or '') for x in texts).upper().replace(' ', '_')
    return any(w in t for w in SENSITIVE_WORDS)


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _role(u):
    from apps.accounts.models import RoleType
    return RoleType(u.role).label if u and u.role in RoleType.values else (getattr(u, 'role', '') or '')


def _summary(details):
    if not isinstance(details, dict):
        return str(details or '')[:300]
    keep = [f'{k}: {v}' for k, v in details.items() if k not in ('department',) and v not in (None, '', [], {})]
    return ' · '.join(keep)[:300]


def _bounds(d_from, d_to):
    tz = timezone.get_current_timezone()
    start = timezone.make_aware(datetime.combine(d_from, time.min), tz) if d_from else None
    end = timezone.make_aware(datetime.combine(d_to + timedelta(days=1), time.min), tz) if d_to else None
    return start, end


def _window(qs, field, start, end):
    if start:
        qs = qs.filter(**{f'{field}__gte': start})
    if end:
        qs = qs.filter(**{f'{field}__lt': end})
    return qs.order_by(f'-{field}')[:MAX_PER_SOURCE]


def _shared(start, end):
    from apps.audit.models import AuditLog
    for a in _window(AuditLog.objects.select_related('performed_by'), 'created_at', start, end):
        yield {'source': 'shared', 'id': str(a.id), 'at': a.created_at, 'department': _dept_of(a.action, a.details), 'action': a.action,
               'title': a.action.replace('_', ' ').capitalize(), 'detail': _summary(a.details), 'actor': _name(a.performed_by) or 'System',
               'actor_role': _role(a.performed_by), 'reference': f'{a.entity_name} {a.entity_id}'.strip(), 'severity': '',
               'sensitive': _sensitive(a.action)}


def _billing(start, end):
    from apps.billing.models import BillingAuditEvent
    for e in _window(BillingAuditEvent.objects.select_related('actor'), 'occurred_at', start, end):
        sev = (e.severity or '').upper()
        yield {'source': 'billing', 'id': str(e.id), 'at': e.occurred_at, 'department': 'BILLING', 'action': e.event_type, 'title': e.title,
               'detail': e.detail, 'actor': _name(e.actor) or 'System', 'actor_role': _role(e.actor), 'reference': e.reference,
               'severity': e.get_severity_display(), 'sensitive': sev in ('HIGH', 'CRITICAL') or _sensitive(e.event_type, e.title)}


def _accounts(start, end):
    from apps.accounting.models import AccountAuditLog
    for e in _window(AccountAuditLog.objects.all(), 'occurred_at', start, end):
        yield {'source': 'accounts', 'id': str(e.id), 'at': e.occurred_at, 'department': 'ACCOUNTS', 'action': e.action,
               'title': f'{e.module}: {e.action}'.replace('_', ' '), 'detail': (e.reason or '')[:300], 'actor': e.actor_name or 'System',
               'actor_role': e.actor_role, 'reference': e.reference_no or f'{e.entity_type} {e.entity_id}', 'severity': '',
               'sensitive': _sensitive(e.action, e.module)}


def _pharmacy(start, end):
    from apps.pharmacy.models import PharmacyGovernanceAuditLog
    for e in _window(PharmacyGovernanceAuditLog.objects.all(), 'timestamp', start, end):
        yield {'source': 'pharmacy', 'id': str(e.id), 'at': e.timestamp, 'department': 'PHARMACY', 'action': e.action, 'title': e.action,
               'detail': (e.details or '')[:300], 'actor': e.user_name or 'System', 'actor_role': '', 'reference': e.entity_reference,
               'severity': e.severity, 'sensitive': (e.severity or 'Info').lower() not in ('info', 'low') or _sensitive(e.action)}


READERS = {'shared': _shared, 'billing': _billing, 'accounts': _accounts, 'pharmacy': _pharmacy}


def _parse(d):
    try:
        return date.fromisoformat(str(d)) if d else None
    except ValueError:
        raise ValueError('Dates are YYYY-MM-DD.')


def search(params, limit=500):
    d_to = _parse(params.get('to')) or timezone.localdate()
    d_from = _parse(params.get('from')) or d_to - timedelta(days=30)
    if d_from > d_to:
        raise ValueError('The start date is after the end date.')
    start, end = _bounds(d_from, d_to)
    dept, who = (params.get('department') or '').upper(), (params.get('actor') or '').strip().lower()
    q, sensitive_only = (params.get('q') or '').strip().lower(), str(params.get('sensitive') or '') in ('1', 'true', 'yes')
    sources = [s for s in (params.get('source') or '').split(',') if s in READERS] or list(READERS)
    rows, unavailable, capped = [], [], []
    for s in sources:
        try:
            got = list(READERS[s](start, end))
        except Exception:  # noqa: BLE001 — one log unreadable must not hide the others
            unavailable.append(s)
            continue
        if len(got) >= MAX_PER_SOURCE:
            capped.append(s)
        rows.extend(got)
    rows = [r for r in rows if (not dept or r['department'] == dept) and (not who or who in (r['actor'] or '').lower())
            and (not q or q in ' '.join(str(r[k] or '') for k in ('action', 'title', 'detail', 'reference')).lower())]
    total_all, sensitive_all = len(rows), sum(r['sensitive'] for r in rows)
    if sensitive_only:
        rows = [r for r in rows if r['sensitive']]
    rows.sort(key=lambda r: r['at'], reverse=True)
    total = len(rows)
    by_dept = {}
    for r in rows:
        by_dept[r['department']] = by_dept.get(r['department'], 0) + 1
    return {'from': d_from.isoformat(), 'to': d_to.isoformat(), 'total': total, 'shown': min(total, limit),
            'total_all': total_all, 'sensitive': sensitive_all, 'by_department': by_dept, 'unavailable': unavailable, 'capped': capped,
            'rows': [{**r, 'at': timezone.localtime(r['at']).isoformat(), 'department_name': DEPARTMENTS.get(r['department'], r['department']),
                      'source_name': SOURCES[r['source']]} for r in rows[:limit]],
            'departments': [{'code': k, 'name': v} for k, v in DEPARTMENTS.items()], 'sources': SOURCES}


def integrity():
    """The two tamper-evident chains: do they still verify end to end?"""
    out = {}
    try:
        from apps.accounting.services import AuditService
        r = AuditService.verify_integrity()
        out['accounts'] = {'valid': bool(r.get('valid')), 'checked': r.get('total_records', r.get('total')), 'broken_at': r.get('broken_at_sequence')}
    except Exception:  # noqa: BLE001
        out['accounts'] = None
    try:
        from apps.billing.services import BillingAuditLogService
        r = BillingAuditLogService.verify_chain()
        out['billing'] = {'valid': bool(r.get('intact')), 'checked': r.get('checked'), 'broken_at': r.get('broken_at_sequence')}
    except Exception:  # noqa: BLE001
        out['billing'] = None
    return out


def export_csv(params, actor):
    from apps.audit.models import AuditLog
    data = search(params, limit=10000)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(['When (IST)', 'Department', 'Log', 'Action', 'What', 'Detail', 'Who', 'Role', 'Reference', 'Severity', 'Sensitive'])
    for r in data['rows']:
        w.writerow([r['at'], r['department_name'], r['source_name'], r['action'], r['title'], r['detail'], r['actor'], r['actor_role'],
                    r['reference'], r['severity'], 'yes' if r['sensitive'] else ''])
    AuditLog.objects.create(action='AUDIT_EXPORTED', entity_name='AuditTrail', entity_id=f'{data["from"]}..{data["to"]}', performed_by=actor,
                            details={'rows': data['shown'], 'filters': {k: v for k, v in params.items() if k in ('department', 'actor', 'q', 'sensitive', 'source')}})
    return buf.getvalue(), data
