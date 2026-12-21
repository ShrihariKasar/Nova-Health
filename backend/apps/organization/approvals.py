"""Hospital Admin approvals inbox (hospital-admin plan, phase 1).

One list of every open request across the departments that a Hospital Admin may decide, and the decision itself.
Nothing new is decided here: each row is read from its department's own records and every Approve / Reject goes
through that department's existing service, so the same limits, maker-checker and audit apply as on its own screen.

A row is "escalated" when it has reached the Hospital Admin's level (the top inventory level the Hospital Admin
holds, a Billing escalation, a Lab purchase over the finance limit, a new joiner) or is past its approval timer;
the rest are "department level": the department's own approver normally decides them, the Hospital Admin can step in.
"""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

KINDS = ('requisition', 'purchase_request', 'pharmacy_adjustment', 'stock_count', 'billing_approval', 'lab_purchase', 'joining',
         'leave', 'access')
KIND_LABEL = {'requisition': 'Stock requisition', 'purchase_request': 'Purchase request', 'pharmacy_adjustment': 'Stock adjustment',
              'stock_count': 'Stock count difference', 'billing_approval': 'Billing approval', 'lab_purchase': 'Lab purchase',
              'joining': 'New joiner', 'leave': 'Leave or swap', 'access': 'Posting request'}
TOP_LEVEL = 'INVENTORY_DEPARTMENT_ADMIN'  # the highest inventory level a Hospital Admin holds (requisitions.held_level)


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _iso(dt):
    return dt.isoformat() if dt else None


def _money(v):
    return str((v or Decimal('0')).quantize(Decimal('0.01')))


def _try(check):
    """Run a permission check; return the refusal text, or '' when allowed."""
    try:
        check()
        return ''
    except (PermissionError, ValueError) as e:
        return str(e)


def _row(kind, obj_id, number, dept_code, dept_name, title, *, amount=None, by=None, at=None, reason='', level='',
         escalated=False, why='', overdue=False, blocked='', can_reject=True, lines=None, note=''):
    return {'kind': kind, 'kind_label': KIND_LABEL[kind], 'id': str(obj_id), 'number': number, 'department': dept_code,
            'department_name': dept_name, 'title': title, 'amount': _money(amount) if amount is not None else None,
            'requested_by': _name(by), 'requested_by_id': str(by.id) if by else None, 'requested_at': _iso(at),
            'reason': reason or '', 'level': level, 'escalated': escalated, 'why': why, 'overdue': overdue,
            'can_decide': not blocked, 'blocked': blocked, 'can_reject': can_reject, 'lines': lines or [], 'note': note}


def _own(user, maker_id, what='request'):
    return f'You raised this {what}, so someone else must decide it.' if maker_id and maker_id == user.id else ''


# ---------------------------------------------------------------- the rows, one source per department


def _requisitions(user, now):
    from apps.inventory.models import Requisition, RequisitionStatus
    from apps.inventory.requisitions import LEVEL_LABEL, LEVELS, held_level
    out = []
    qs = (Requisition.objects.filter(status=RequisitionStatus.SUBMITTED)
          .select_related('requested_by', 'from_location', 'to_location__department').prefetch_related('lines__item'))
    for r in qs:
        dept = r.to_location.department
        need = LEVELS.index(r.required_level) if r.required_level in LEVELS else 0
        blocked = _own(user, r.requested_by_id, 'requisition') or (
            '' if held_level(user, dept.code) >= need else f'Needs the {LEVEL_LABEL.get(r.required_level, r.required_level)}.')
        overdue = bool(r.due_at and r.due_at < now)
        top = r.required_level == TOP_LEVEL
        out.append(_row('requisition', r.id, r.requisition_number, dept.code, dept.name,
                        f'{r.to_location.name} asks {r.from_location.name}', amount=r.level_value or r.estimated_value,
                        by=r.requested_by, at=r.requested_at, reason=r.reason, level=LEVEL_LABEL.get(r.required_level, r.required_level),
                        escalated=top or overdue, why='Past its approval time' if overdue else ('At the top inventory level' if top else ''),
                        overdue=overdue, blocked=blocked,
                        lines=[{'label': ln.item.name, 'detail': f'{ln.quantity} × ₹{ln.unit_cost}'} for ln in r.lines.all()],
                        note=(f'Added together with {", ".join(r.split_with)} (possible split)' if r.split_suspected else r.level_note)))
    return out


def _purchase_requests(user, now):
    from apps.inventory.models import PharmacyPurchaseRequest, PRStatus
    from apps.inventory.purchasing import budget_level, check_department_purchase_approver
    from apps.inventory.requisitions import LEVEL_LABEL, LEVELS, held_level
    from apps.pharmacy.services import check_pharmacy_approver
    out = []
    qs = (PharmacyPurchaseRequest.objects.filter(status=PRStatus.PENDING_APPROVAL)
          .select_related('requested_by', 'supplier', 'department').prefetch_related('items__medicine'))
    for pr in qs:
        code = pr.department.code if pr.department_id else 'PHARMACY'
        name = pr.department.name if pr.department_id else 'Pharmacy'
        value = sum((i.requested_quantity * i.estimated_unit_cost for i in pr.items.all()), Decimal('0'))
        level, budget_note = budget_level(value, code, 'purchase_order')
        approver = (lambda: check_pharmacy_approver(user, pr.requested_by_id, 'requisition')) if code == 'PHARMACY' else (
            lambda: check_department_purchase_approver(user, pr.requested_by_id, code))
        blocked = _try(approver) or ('' if held_level(user, code) >= LEVELS.index(level) else f'Needs the {LEVEL_LABEL[level]}.')
        top = level == TOP_LEVEL
        out.append(_row('purchase_request', pr.id, pr.pr_number, code, name,
                        f'Buy from {pr.supplier.name if pr.supplier_id else "supplier not chosen"}', amount=value,
                        by=pr.requested_by, at=pr.created_at, reason=pr.notes or '', level=LEVEL_LABEL[level],
                        escalated=top, why='At the top inventory level' if top else '', blocked=blocked,
                        lines=[{'label': i.medicine.name, 'detail': f'{i.requested_quantity} × ₹{i.estimated_unit_cost}'} for i in pr.items.all()],
                        note=budget_note or ''))
    return out


def _adjustments(user, now):
    from apps.inventory.models import AdjustmentStatus, PharmacyStockAdjustment
    from apps.inventory.requisitions import LEVEL_LABEL, LEVELS, held_level
    from apps.pharmacy.services import check_pharmacy_approver
    out = []
    qs = (PharmacyStockAdjustment.objects.filter(status=AdjustmentStatus.PENDING_APPROVAL)
          .select_related('medicine', 'batch', 'adjusted_by', 'witness', 'location__department'))
    for a in qs:
        value = abs(a.quantity_delta) * (a.batch.cost_price or Decimal('0'))
        lines = [{'label': f'{a.medicine.name} · batch {a.batch.batch_number}',
                  'detail': f'{"+" if a.quantity_delta > 0 else ""}{a.quantity_delta} units'
                            + (f' (counted {a.physical_count})' if a.physical_count is not None else '')}]
        if a.location_id:  # a count at an inventory location: decided by level (inventory.counts.decide_count)
            dept = a.location.department
            level = a.required_level or 'DEPARTMENT_APPROVER'
            blocked = _own(user, a.adjusted_by_id, 'count') or (
                '' if held_level(user, dept.code) >= LEVELS.index(level) else f'Needs the {LEVEL_LABEL[level]}.')
            top = level == TOP_LEVEL
            out.append(_row('stock_count', a.id, a.adjustment_number, dept.code, dept.name, f'Count at {a.location.name}',
                            amount=value, by=a.adjusted_by, at=a.created_at, reason=a.reason, level=LEVEL_LABEL[level],
                            escalated=top, why='At the top inventory level' if top else '', blocked=blocked, lines=lines,
                            note=a.note or ''))
        else:  # a Pharmacy adjustment: the Pharmacy Admin or a Hospital Admin approves (approve_stock_adjustment)
            blocked = _try(lambda: check_pharmacy_approver(user, a.adjusted_by_id, 'stock adjustment'))
            if not blocked and a.medicine.is_narcotic and (a.physical_count is None or not a.witness_id):
                blocked = 'A controlled drug changed without a witnessed count: record a witnessed stock-take instead.'
            out.append(_row('pharmacy_adjustment', a.id, a.adjustment_number, 'PHARMACY', 'Pharmacy', f'Adjust {a.medicine.name}',
                            amount=value, by=a.adjusted_by, at=a.created_at, reason=a.reason, level='Pharmacy Admin',
                            blocked=blocked, can_reject=False, lines=lines,
                            note=(f'Witness: {_name(a.witness)}. ' if a.witness_id else '') + (a.note or '')))
    return out


def _billing(user, now):
    from apps.billing.models import ApprovalStatus, SupervisorApprovalRequest
    from apps.billing.services import SupervisorGovernanceService as G
    out = []
    G.apply_sla_escalation()  # the same lazy timer Billing runs on its own queue
    qs = (SupervisorApprovalRequest.objects.filter(status__in=list(G.OPEN_STATUSES))
          .select_related('patient', 'invoice', 'counter', 'requested_by').order_by('created_at'))
    for r in qs:
        esc = r.status == ApprovalStatus.ESCALATED
        disc = r.request_type == 'DISCOUNT'
        blocked = '' if G.can_decide(user, r.requested_by_id, r.status) else (
            _own(user, r.requested_by_id) or 'Not yours to decide.')
        value = r.discount_amount if disc else r.requested_amount
        out.append(_row('billing_approval', r.id, r.request_number, 'BILLING', 'Billing',
                        f'{G.TYPE_LABELS.get(r.request_type, r.request_type.title())} · {G._patient_name(r.patient)}',
                        amount=value, by=r.requested_by, at=r.created_at, reason=r.reason,
                        level='Billing Admin' if esc else 'Billing Supervisor', escalated=esc,
                        why=(r.get_escalation_reason_display() or 'Escalated') if esc else '',
                        overdue=G.age_minutes(r.created_at) > G.APPROVAL_SLA_MINUTES, blocked=blocked,
                        lines=[{'label': 'Discount', 'detail': f'{r.discount_percent}% of ₹{r.bill_gross}'}] if disc else
                        [{'label': 'Invoice', 'detail': r.invoice.invoice_number}] if r.invoice_id else [],
                        note=r.notes or ''))
    return out


def _lab(user, now):
    from apps.lab.admin_views import FINANCE_APPROVERS
    from apps.lab.models import LabPurchaseRequest, PurchaseStatus
    out = []
    for p in LabPurchaseRequest.objects.filter(status=PurchaseStatus.AWAITING_FINANCE).select_related('raised_by'):
        blocked = _own(user, p.raised_by_id, 'purchase') or (
            '' if (user.is_superuser or user.role in FINANCE_APPROVERS) else 'Finance or a Hospital Admin orders this.')
        out.append(_row('lab_purchase', p.id, p.code, 'LAB', 'Laboratory', f'Buy {p.item}', amount=p.est_cost,
                        by=p.raised_by, at=p.raised_at, level='Finance / Hospital Admin', escalated=True,
                        why='Over the Lab finance limit', blocked=blocked,
                        lines=[{'label': p.item, 'detail': f'{p.qty} {p.unit}'}],
                        note='Approving sends it to Procurement to order.'))
    return out


def _joining(user, now):
    from .models import StaffJoiningRequest, StaffRequestStatus
    out = []
    for j in StaffJoiningRequest.objects.filter(status=StaffRequestStatus.PENDING).select_related('department', 'raised_by'):
        from apps.accounts.models import RoleType
        role = RoleType(j.role).label if j.role in RoleType.values else (j.role or 'joiner')
        dept = j.department   # a self-asked request (Request access) has no department or raiser yet
        out.append(_row('joining', j.id, j.email, dept.code if dept else None, dept.name if dept else 'Not chosen yet',
                        f'New {role}: {j.first_name} {j.last_name}'.strip(), by=j.raised_by, at=j.raised_at, reason=j.note,
                        level='Hospital Admin', escalated=True, why="Only a Hospital Admin creates a new joiner's login",
                        blocked=_own(user, j.raised_by_id),
                        lines=[{'label': 'Designation', 'detail': j.designation or '—'},
                               {'label': 'Joining date', 'detail': j.joining_date.isoformat() if j.joining_date else '—'}]))
        if not j.raised_by_id:
            out[-1]['requested_by'] = 'Asked by themselves'
    return out


def _leave(user, now):
    """Leave and shift swaps. Normally the department admin decides; it is the Hospital Admin's when the admin asked
    for it themselves (nobody decides their own) or it has waited too long."""
    from .models import StaffLeaveRequest, StaffRequestStatus
    from .roster import leave_escalated
    out = []
    for r in StaffLeaveRequest.objects.filter(status=StaffRequestStatus.PENDING).select_related('department', 'user', 'swap_with'):
        escalated, why = leave_escalated(r)
        overdue = why.startswith('Waiting')
        days = (r.end - r.start).days + 1
        what = f'Leave {days} day{"s" if days > 1 else ""}' if r.kind == 'LEAVE' else f'Swap with {_name(r.swap_with)}'
        out.append(_row('leave', r.id, f'{_name(r.user)} · {r.start:%d %b}' + (f'–{r.end:%d %b}' if r.end != r.start else ''),
                        r.department.code, r.department.name, f'{what} · {_name(r.user)}', by=r.raised_by, at=r.raised_at,
                        reason=r.reason, level='Department admin', escalated=escalated, why=why,
                        overdue=overdue, blocked=_own(user, r.user_id, 'leave'),
                        lines=[{'label': 'From', 'detail': r.start.isoformat()}, {'label': 'To', 'detail': r.end.isoformat()}]))
    return out


def _access(user, now):
    """Doctor-access Phase 5: posting changes raised by HR or a department admin; only the Hospital Admin decides."""
    from .access_requests import apply_due
    from .jobs import LABELS
    from .models import StaffAccessRequest, StaffRequestStatus
    apply_due()
    out = []
    for r in StaffAccessRequest.objects.filter(status=StaffRequestStatus.PENDING).select_related('user', 'department', 'raised_by'):
        what = {'ASSIGN': 'Post', 'CHANGE_JOB': 'Change job of', 'END': 'End posting of'}[r.kind]
        lines = [{'label': 'Role', 'detail': r.user.get_role_display()}]
        if r.job:
            lines.append({'label': 'Job', 'detail': LABELS.get(r.job, r.job)})
        lines.append({'label': 'From', 'detail': r.effective_from.isoformat() if r.effective_from else 'On approval'})
        out.append(_row('access', r.id, _name(r.user), r.department.code, r.department.name,
                        f'{what} {_name(r.user)} · {r.department.name}', by=r.raised_by, at=r.raised_at, reason=r.reason,
                        level='Hospital Admin', escalated=True, why='Only the Hospital Admin changes who works where',
                        blocked=_own(user, r.raised_by_id), lines=lines))
    return out


SOURCES = (('requisition', _requisitions), ('purchase_request', _purchase_requests), ('adjustments', _adjustments),
           ('billing', _billing), ('lab', _lab), ('joining', _joining), ('leave', _leave), ('access', _access))


def inbox(user):
    """Every open request a Hospital Admin may decide. A department whose records can't be read is listed in
    `unavailable` rather than silently left out."""
    now = timezone.now()
    rows, unavailable = [], []
    for name, fn in SOURCES:
        try:
            rows.extend(fn(user, now))
        except Exception:  # noqa: BLE001 — one department's failure must not hide the others
            unavailable.append(name)
    rows.sort(key=lambda r: (not r['escalated'], not r['overdue'], r['requested_at'] or ''))
    return {'generated_at': now.isoformat(), 'rows': rows, 'unavailable': unavailable,
            'counts': {'escalated': sum(r['escalated'] for r in rows), 'department': sum(not r['escalated'] for r in rows),
                       'overdue': sum(r['overdue'] for r in rows), 'all': len(rows)}}


# ---------------------------------------------------------------- the decision, through each department's own service


def _lab_decide(user, pk, approve, note):
    from apps.audit.models import AuditLog
    from apps.inventory import labstock
    from apps.lab.admin_views import FINANCE_APPROVERS
    from apps.lab.models import LabPurchaseRequest, PurchaseStatus
    with transaction.atomic():
        p = LabPurchaseRequest.objects.select_for_update().get(id=pk)
        if p.status != PurchaseStatus.AWAITING_FINANCE:
            raise ValueError(f'{p.code} is {p.status.lower()}, not waiting for finance.')
        if not (user.is_superuser or user.role in FINANCE_APPROVERS):
            raise PermissionError(f'{p.code} is over the finance limit; Finance or a Hospital Admin must decide it.')
        if p.raised_by_id == user.id:
            raise PermissionError('You raised this purchase, so someone else must decide it.')
        new = PurchaseStatus.ORDERED if approve else PurchaseStatus.REJECTED
        p.status, p.decided_at, p.decided_by = new, timezone.now(), user
        p.save()
        if approve:  # central purchasing: Procurement places the order (as on the Lab Admin's screen)
            labstock.send_to_procurement(p, user)
        AuditLog.objects.create(action='LAB_ADMIN_STOCK', entity_name='LabAdmin', entity_id='stock', performed_by=user,
                                details={'area': 'stock', 'text': f'{p.code} marked {new.lower()}', 'code': p.code,
                                         'note': note, 'via': 'hospital-admin-inbox'})
    return p


@transaction.atomic
def decide(user, kind, pk, approve, note='', department_code=None, role=None, license_number=None):
    """Approve or reject one inbox row. Returns {'temporary_password': ...} for a new joiner, otherwise {}.
    department_code / role / license_number: the approver's choice for a self-asked joiner (gap doc 27.1 S7, Step 19 B2)."""
    note = (note or '').strip()
    if kind not in KINDS:
        raise ValueError('Unknown request type.')
    if not approve and len(note) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    if kind == 'requisition':
        from apps.inventory import requisitions
        (requisitions.approve(pk, user, note) if approve else requisitions.reject(pk, user, note))
    elif kind == 'purchase_request':
        from apps.pharmacy.services import PharmacyProcurementService
        PharmacyProcurementService.transition_pr(pk, 'approve' if approve else 'reject', user, reason=note)
    elif kind == 'stock_count':
        from apps.inventory.counts import decide_count
        decide_count(pk, user, approve, note)
    elif kind == 'pharmacy_adjustment':
        if not approve:
            raise ValueError('A Pharmacy adjustment is approved here; the Pharmacy Admin handles one that is wrong.')
        from apps.pharmacy.services import PharmacyInventoryActionService
        PharmacyInventoryActionService.approve_stock_adjustment(pk, user)
    elif kind == 'billing_approval':
        from apps.billing.services import SupervisorGovernanceService
        SupervisorGovernanceService.decide_approval(pk, user, 'APPROVE' if approve else 'REJECT', note)
    elif kind == 'lab_purchase':
        _lab_decide(user, pk, approve, note)
    elif kind == 'leave':
        from .roster import decide_request
        decide_request(user, pk, approve, note)
    elif kind == 'access':
        from .access_requests import RequestError, decide as decide_access
        try:
            decide_access(user, pk, approve, note)
        except RequestError as e:
            raise ValueError(str(e))
    elif kind == 'joining':
        from .roster import decide_joining
        j, temp = decide_joining(user, pk, approve, note, department_code=department_code, role=role,
                                 license_number=license_number)
        from .staff_admin import FINANCE_LOGIN_ROLES
        if temp is None and approve and j.role in FINANCE_LOGIN_ROLES:   # Batch A Task 7: the HR Admin hands it over
            return {'temporary_password': None, 'passwordHandover': 'HR_ADMIN'}
        return {'temporary_password': temp}
    return {}
