"""Phase 5: the stock-posting configuration Accounts owns (central inventory plan §10, decisions doc A–D).

What it holds: which chart-of-accounts account each posting role uses, which cost centre each department's consumption is
charged to, and an append-only history of every change (who, when, previous value, new value, reason).

Who may do what (existing roles only; nothing is assigned here):
  * view: Accounts staff and auditors, the Inventory Manager, hospital admins;
  * set or clear a mapping: Accounts Manager and above (Finance Manager / Controller, CFO, hospital admins);
  * approve a mapping: Finance Controller and above, and never the person who set it (maker-checker).

Nothing here chooses an account code. A mapping to a real (non TEST-INV-) account can be saved and approved, but it is
not posted to until production postings are approved (`postings_production_approved`, which no code switches on).
"""
from django.db import transaction
from django.utils import timezone

from .models import (DepartmentCostCenterMap, InventoryLocation, InventoryPostingMap, MappingApproval, PostingConfigChange,
                     PostingRole)

TEST_PREFIX = 'TEST-INV-'

# role → (category, account types it may use, why). Types outside the list are refused as incompatible.
ROLE_SPEC = {
    'STOCK': ('inventory_asset', {'asset'}, 'the stock held, valued at batch cost'),
    'GRNI': ('supplier_liability', {'liability'}, 'owed to suppliers for goods received and not yet billed'),
    'TAX_INPUT': ('tax', {'asset'}, 'GST input credit; not posted by any rule until Accounts decides A2'),
    'COST_OF_ISSUES': ('expense', {'expense'}, 'cost of medicines issued or sold to patients'),
    'CONSUMPTION_EXPENSE': ('expense', {'expense'}, "a department's own use, tagged with that department's cost centre"),
    'WRITE_OFF_EXPENSE': ('expense', {'expense'}, 'expired, damaged or destroyed stock'),
    'STOCK_ADJUSTMENT': ('expense', {'expense', 'revenue'}, 'count gains and losses'),
    'PURCHASE_RETURNS': ('other', {'liability', 'expense'}, 'goods sent back to the supplier (payable or a returns account)'),
    'OPENING_BALANCE': ('other', {'equity', 'liability'}, 'stock taken over at go-live (equity or suspense)'),
}
CATEGORY_LABELS = {'inventory_asset': 'Inventory asset', 'supplier_liability': 'Supplier liability / GRNI', 'tax': 'Tax',
                   'expense': 'Expense', 'other': 'Other'}
# roles the posting rules can produce today (TAX_INPUT is configurable but unused until A2 is answered)
POSTED_ROLES = [r for r in PostingRole.values if r != 'TAX_INPUT']

# the decisions Accounts has to take (phase5-accounts-decisions.md); all pending until answered in writing
DECISIONS = [
    ('A1', 'Stock account code and name (1200 vs 1300 conflict)'), ('A2', 'GST input tax credit code (separate from stock)'),
    ('A3', 'Goods received, not billed code (not 2200)'), ('A4', 'Post deliveries to GRNI at goods receipt'),
    ('A5', 'TDS payable: one account (2150)'), ('A6', 'What happens to 2200'), ('A7', 'Cost of issues account'),
    ('A8', 'Consumption expense account'), ('A9', 'Write-off expense account'), ('A10', 'Count adjustment account(s)'),
    ('A11', 'Purchase returns account'), ('A12', 'Opening balance account'),
    ('B1', 'Official cost-centre set (CC-100… vs CC-OPD…)'), ('B2', 'Retire the other set'), ('B3', 'Inventory cost centre'),
    ('B4', 'Which lines carry a cost centre'),
    ('C1', 'One daily summary journal'), ('C2', 'System posting or maker-checker'), ('C3', 'Posting schedule'),
    ('C4', 'Valuation at batch purchase cost'), ('C5', 'Corrections by reversal only'), ('C6', 'Period close blocked on difference'),
    ('C7', 'The ₹4,500 test line on 1200'),
    ('D2', 'One-month reconciliation test period'), ('D3', 'Written acceptance of the test period'),
]


# ---------------------------------------------------------------- who may

def _role(user):
    return getattr(user, 'role', None) if user and getattr(user, 'is_authenticated', False) else None


def _in(user, attr):
    from apps.accounting import permissions as P
    if not _role(user):
        return False
    return bool(getattr(user, 'is_superuser', False)) or _role(user) in getattr(P, attr)


def can_view(user):
    from apps.accounts.models import RoleType
    return _in(user, 'ALL_ACCOUNTS_READERS') or _in(user, 'ADMIN_ROLES') or _role(user) == RoleType.INVENTORY_MANAGER


def can_configure(user):
    return _in(user, 'MANAGER_ROLES')


def can_approve(user):
    return _in(user, 'CONTROLLER_ROLES')


# ---------------------------------------------------------------- checks

def is_test(account):
    return bool(account and account.code.startswith(TEST_PREFIX))


def account_problems(role, account):
    """Why `account` can't serve `role` (empty if it can)."""
    if account is None:
        return ['no account mapped']
    out = []
    if not account.active:
        out.append(f'{account.code} is closed (inactive)')
    if not account.is_postable:
        out.append(f'{account.code} is a header account (not postable)')
    allowed = ROLE_SPEC[role][1]
    if account.type not in allowed:
        out.append(f"{account.code} is a {account.type} account; {PostingRole(role).label} needs {' or '.join(sorted(allowed))}")
    return out


def validate_config():
    """Every problem in the configuration, for the screen and for posting. Each: {kind, key, severity, message}.
    severity: 'error' (blocks posting to it), 'pending' (waiting for an Accounts decision or approval)."""
    issues = []
    production = _production_approved()
    maps = {m.role: m for m in InventoryPostingMap.objects.select_related('account', 'cost_center')}
    used = {}
    for r in PostingRole.values:
        m = maps.get(r)
        label = PostingRole(r).label
        if not m or not m.account_id:
            issues.append({'kind': 'ROLE_MAP', 'key': r, 'severity': 'pending' if r == 'TAX_INPUT' else 'error',
                           'message': f'{label}: no account mapped (Accounts decision pending).'})
            continue
        for p in account_problems(r, m.account):
            issues.append({'kind': 'ROLE_MAP', 'key': r, 'severity': 'error', 'message': f'{label}: {p}.'})
        if m.cost_center_id and not m.cost_center.active:
            issues.append({'kind': 'ROLE_MAP', 'key': r, 'severity': 'error', 'message': f'{label}: cost centre {m.cost_center.code} is inactive.'})
        if m.account.requires_cost_center and not m.cost_center_id and r != 'CONSUMPTION_EXPENSE':
            issues.append({'kind': 'ROLE_MAP', 'key': r, 'severity': 'error',
                           'message': f'{label}: {m.account.code} requires a cost centre and none is set.'})
        used.setdefault(m.account_id, []).append(r)
        if not is_test(m.account):
            if m.approval_status != MappingApproval.APPROVED:
                issues.append({'kind': 'ROLE_MAP', 'key': r, 'severity': 'pending', 'message': f'{label}: {m.account.code} waits for approval.'})
            elif not production:
                issues.append({'kind': 'ROLE_MAP', 'key': r, 'severity': 'pending',
                               'message': f'{label}: {m.account.code} approved, but production postings are not approved yet.'})
    for acc_id, roles in used.items():
        if len(roles) > 1:
            issues.append({'kind': 'ROLE_MAP', 'key': ','.join(roles), 'severity': 'error',
                           'message': 'One account is mapped to several roles (' + ', '.join(roles) + '); each role needs its own account.'})
    kinds = {is_test(m.account) for m in maps.values() if m.account_id}
    if len(kinds) > 1:
        issues.append({'kind': 'ROLE_MAP', 'key': '*', 'severity': 'error',
                       'message': 'Test (TEST-INV-) and real accounts are mixed in one mapping; a journal must use one or the other.'})
    dept_maps = {d.department_id: d for d in DepartmentCostCenterMap.objects.select_related('cost_center')}
    for dept in consuming_departments():
        d = dept_maps.get(dept.id)
        if not d or not d.cost_center_id:
            issues.append({'kind': 'DEPT_COST_CENTER', 'key': dept.code, 'severity': 'pending',
                           'message': f'{dept.name}: no cost centre for its consumption (decision B4); its consumption cannot post.'})
        elif not d.cost_center.active:
            issues.append({'kind': 'DEPT_COST_CENTER', 'key': dept.code, 'severity': 'error',
                           'message': f'{dept.name}: cost centre {d.cost_center.code} is inactive.'})
        elif not d.cost_center.code.startswith(TEST_PREFIX) and d.approval_status != MappingApproval.APPROVED:
            issues.append({'kind': 'DEPT_COST_CENTER', 'key': dept.code, 'severity': 'pending',
                           'message': f'{dept.name}: cost centre {d.cost_center.code} waits for approval.'})
    return issues


def consuming_departments():
    """Departments that hold stock (and so can consume it)."""
    from apps.organization.models import Department
    ids = InventoryLocation.objects.filter(is_active=True).exclude(code='TRANSIT').values_list('department_id', flat=True)
    return list(Department.objects.filter(id__in=set(ids)).order_by('code'))


def _production_approved():
    from .models import InventorySetting
    return InventorySetting.objects.filter(key='postings_production_approved').values_list('value', flat=True).first() is True


# ---------------------------------------------------------------- changes (audited)

def _snap_role(m):
    return {'account': m.account.code if m.account_id else None, 'cost_center': m.cost_center.code if m.cost_center_id else None,
            'approval_status': m.approval_status}


def _snap_dept(d):
    return {'cost_center': d.cost_center.code if d.cost_center_id else None, 'approval_status': d.approval_status}


def _record(user, kind, key, action, previous, new, reason):
    from apps.audit.models import AuditLog
    PostingConfigChange.objects.create(kind=kind, key=key, action=action, previous=previous, new=new, reason=reason, changed_by=user)
    AuditLog.objects.create(action=f'INVENTORY_POSTING_CONFIG_{action}', entity_name=kind, entity_id=key, performed_by=user,
                            details={'previous': previous, 'new': new, 'reason': reason})


def _reason(reason):
    reason = (reason or '').strip()
    if len(reason) < 5:
        raise ValueError('Give the reason for the change (at least 5 characters).')
    return reason[:255]


@transaction.atomic
def set_role_mapping(user, role, account_id, cost_center_id=None, reason=''):
    """Map (or clear, with account_id None) one posting role. Refuses incompatible, closed or already-used accounts.
    Any change sends the mapping back to PENDING approval."""
    from apps.accounting.models import ChartOfAccount, CostCenter
    if not can_configure(user):
        raise PermissionError('Only Accounts Manager and above can change stock-posting mappings.')
    if role not in ROLE_SPEC:
        raise ValueError(f'Unknown posting role {role}.')
    reason = _reason(reason)
    m = InventoryPostingMap.objects.select_for_update().select_related('account', 'cost_center').get_or_create(role=role)[0]
    before = _snap_role(m)
    account = ChartOfAccount.objects.filter(id=account_id).first() if account_id else None
    if account_id and not account:
        raise ValueError('That account is not in the chart of accounts.')
    cc = CostCenter.objects.filter(id=cost_center_id).first() if cost_center_id else None
    if cost_center_id and not cc:
        raise ValueError('That cost centre does not exist.')
    if account:
        problems = account_problems(role, account)
        if problems:
            raise ValueError('Cannot map this account: ' + '; '.join(problems) + '.')
        other = InventoryPostingMap.objects.filter(account=account).exclude(role=role).first()
        if other:
            raise ValueError(f'{account.code} is already mapped to {PostingRole(other.role).label}; each role needs its own account.')
    if cc and not cc.active:
        raise ValueError(f'Cost centre {cc.code} is inactive.')
    m.account, m.cost_center, m.set_by, m.note = account, cc, user, reason
    m.approval_status, m.approved_by, m.approved_at = MappingApproval.PENDING, None, None
    m.save()
    _record(user, 'ROLE_MAP', role, 'SET' if account else 'CLEAR', before, _snap_role(m), reason)
    return m


@transaction.atomic
def set_department_cost_center(user, department_id, cost_center_id, reason=''):
    from apps.accounting.models import CostCenter
    from apps.organization.models import Department
    if not can_configure(user):
        raise PermissionError('Only Accounts Manager and above can change department cost centres.')
    reason = _reason(reason)
    dept = Department.objects.get(id=department_id)
    cc = CostCenter.objects.filter(id=cost_center_id).first() if cost_center_id else None
    if cost_center_id and not cc:
        raise ValueError('That cost centre does not exist.')
    if cc and not cc.active:
        raise ValueError(f'Cost centre {cc.code} is inactive.')
    d = DepartmentCostCenterMap.objects.select_for_update().get_or_create(department=dept)[0]
    before = _snap_dept(d)
    d.cost_center, d.set_by = cc, user
    d.approval_status, d.approved_by, d.approved_at = MappingApproval.PENDING, None, None
    d.save()
    _record(user, 'DEPT_COST_CENTER', dept.code, 'SET' if cc else 'CLEAR', before, _snap_dept(d), reason)
    return d


@transaction.atomic
def approve(user, kind, key, reason=''):
    """The checker step: a Finance Controller (or above), not the person who set it, approves one mapping."""
    if not can_approve(user):
        raise PermissionError('Only the Finance Controller and above can approve stock-posting mappings.')
    reason = _reason(reason)
    if kind == 'ROLE_MAP':
        obj = InventoryPostingMap.objects.select_for_update().select_related('account', 'cost_center').get(role=key)
        if not obj.account_id:
            raise ValueError('Nothing to approve: no account is mapped.')
        problems = account_problems(key, obj.account)
        if problems:
            raise ValueError('Cannot approve: ' + '; '.join(problems) + '.')
        snap = _snap_role
    elif kind == 'DEPT_COST_CENTER':
        obj = DepartmentCostCenterMap.objects.select_for_update().select_related('cost_center').get(department__code=key)
        if not obj.cost_center_id:
            raise ValueError('Nothing to approve: no cost centre is set.')
        if not obj.cost_center.active:
            raise ValueError(f'Cost centre {obj.cost_center.code} is inactive.')
        snap = _snap_dept
    else:
        raise ValueError(f'Unknown configuration kind {kind}.')
    if obj.approval_status == MappingApproval.APPROVED:
        raise ValueError('Already approved.')
    if obj.set_by_id == user.id:
        raise PermissionError('The person who set a mapping cannot approve it (maker-checker).')
    before = snap(obj)
    obj.approval_status, obj.approved_by, obj.approved_at = MappingApproval.APPROVED, user, timezone.now()
    obj.save()
    _record(user, kind, key, 'APPROVE', before, snap(obj), reason)
    return obj
