"""AC6: approvals have a time limit per level, and an overdue one escalates on its own.

Every pending approval request carries `due_at`: when it is submitted, and again whenever it moves to another level,
`due_at` = now + that level's time limit. The time limits are Accounts delegation limits (role 'approval_sla',
document_type = the level, max_amount = hours), so Accounts can change them like any other limit (F9).

`escalate_overdue()` (the `run_approval_escalation` command, scheduled hourly) moves each overdue request one level up,
the same way a manual escalation does, raised by a system user: the request is marked escalated, its version moves on
(an approver deciding on the old version is refused), an ApprovalStep and an Escalation record it, and every active
user in the new role gets a task. The new level gets a fresh time limit, so a second run inside it does nothing.
At the top (CFO) there is no one to escalate to: the request is flagged to the CFO once and stays where it is.
Decided requests are never touched.
"""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models.signals import post_init, pre_save
from django.utils import timezone

DEFAULT_HOURS = {'supervisor': 24, 'manager': 24, 'controller': 48, 'cfo': 72, 'board': 72}
OPEN = ('pending', 'escalated')
REASON = 'sla_breach'


def sla_hours(level: str) -> Decimal:
    from .models import DelegationLimit
    row, _ = DelegationLimit.objects.get_or_create(role='approval_sla', document_type=str(level),
                                                   defaults={'max_amount': Decimal(DEFAULT_HOURS.get(str(level), 24))})
    return row.max_amount if row.max_amount is not None else Decimal(DEFAULT_HOURS.get(str(level), 24))


def due_from(level: str, start=None):
    return (start or timezone.now()) + timedelta(hours=float(sla_hours(level)))


def system_user():
    """The actor for timer escalations: never a maker, never able to log in."""
    from apps.accounts.models import RoleType, User
    user, _ = User.objects.get_or_create(username='sys_approval_timer',
                                         defaults={'first_name': 'Approval', 'last_name': 'Timer',
                                                   'role': RoleType.ACCOUNTS_SUPERVISOR, 'is_active': False})
    return user


def _remember_level(sender, instance, **kwargs):
    instance._sla_level = instance.current_level if instance.pk else None


def _stamp_due(sender, instance, **kwargs):
    """Set the time limit on submission and whenever the level changes (forward, escalate)."""
    if instance.status not in OPEN:
        return
    moved = getattr(instance, '_sla_level', None) not in (None, instance.current_level)
    if instance.due_at is None or moved:
        instance.due_at = due_from(instance.current_level)
    instance._sla_level = instance.current_level


def connect():
    from .models import ApprovalRequest
    post_init.connect(_remember_level, sender=ApprovalRequest, dispatch_uid='ac6_remember_level')
    pre_save.connect(_stamp_due, sender=ApprovalRequest, dispatch_uid='ac6_stamp_due')


def _notify(role, req, title, due):
    from apps.accounts.models import User
    from .models import AccountTask
    n = 0
    for u in User.objects.filter(role=role, is_active=True):
        if not AccountTask.objects.filter(assignee=u, entity_type='approval_request', entity_id=str(req.id),
                                          title=title, status='open').exists():
            AccountTask.objects.create(title=title, module='approvals', entity_type='approval_request', entity_id=str(req.id),
                                       assignee=u, priority='high', due_at=due)
            n += 1
    return n


def escalate_overdue(now=None):
    """Escalate every overdue open approval one level. Safe to run any number of times. Returns what it did."""
    from .models import ApprovalRequest, ApprovalStep, Escalation, ExpenseRequest, VendorBill
    from .services import ApprovalEngineService, AuditService, NumberSequenceService
    now = timezone.localtime(now) if now else timezone.localtime()
    actor = system_user()
    done = []
    # requests from before AC6 have no time limit yet: theirs runs from when they were submitted
    for r in ApprovalRequest.objects.filter(status__in=OPEN, due_at__isnull=True):
        ApprovalRequest.objects.filter(id=r.id, due_at__isnull=True).update(due_at=due_from(r.current_level, r.submitted_at))

    for rid in ApprovalRequest.objects.filter(status__in=OPEN, due_at__lte=now).values_list('id', flat=True):
        with transaction.atomic():
            req = ApprovalRequest.objects.select_for_update().filter(id=rid, status__in=OPEN, due_at__lte=now).first()
            if not req:
                continue  # decided or escalated by someone else meanwhile
            late = now - req.due_at
            hours = int(late.total_seconds() // 3600)
            from_level = req.current_level
            nxt = ApprovalEngineService.NEXT_LEVEL_MAP.get(from_level)
            top = not nxt or nxt[0] == 'board'
            if top:
                if Escalation.objects.filter(entity_id=req.document_id, reason=REASON, raised_to=from_level).exists():
                    continue  # already flagged to the CFO
                to_level, to_role = from_level, req.current_approver_role
            else:
                to_level, to_role = nxt
            note = (f"Waited past the {from_level} time limit ({sla_hours(from_level):.0f}h) by {hours}h; "
                    + ('flagged to the CFO (top of the chain)' if top else f'escalated to {to_level} automatically'))
            if not top:
                req.current_level, req.current_approver_role = to_level, to_role
                req.status = 'escalated'
                req.due_at, req._sla_level = due_from(to_level, now), to_level  # the new level's time limit runs from now
                if req.document_type == 'vendor_bill':
                    VendorBill.objects.filter(id=req.document_id).update(status='escalated')
                elif req.document_type in ('expense', 'expense_request'):
                    ExpenseRequest.objects.filter(id=req.document_id).update(status='escalated')
            req.version += 1
            req.save()
            ApprovalStep.objects.create(approval_request=req, step_no=req.steps.count() + 1, level=from_level, actor=actor,
                                        decision='escalate', comment=note, reason_code=REASON)
            esc = Escalation.objects.create(
                reference_no=NumberSequenceService.get_next_number('ESC'), type='approval', reason=REASON,
                entity_type=req.document_type, entity_id=req.document_id, raised_by=actor, raised_to=to_level,
                amount=req.amount, status='open',
                notes=[{'who': 'Approval timer', 'when': now.strftime('%d %b, %H:%M'), 't': note}])
            told = _notify(to_role, req, f"Overdue approval {req.reference_no} (₹{req.amount:,.0f}) — escalated to you", req.due_at)
            AuditService.log_action(actor_user=actor, module='approval', action='sla_escalation', entity_type=req.document_type,
                                    entity_id=str(req.document_id), reference_no=req.reference_no,
                                    previous_state={'level': from_level}, new_state={'level': to_level, 'escalation': esc.reference_no},
                                    reason=note)
            done.append({'reference_no': req.reference_no, 'from': from_level, 'to': to_level, 'top': top,
                         'hours_late': hours, 'escalation': esc.reference_no, 'notified': told})
    return done
