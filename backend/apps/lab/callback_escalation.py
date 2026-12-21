"""LB8: an unacknowledged critical call-back escalates up a ladder until someone reads it back.

Tiers fall due at multiples of the call-back's acknowledgement window after release (15 min by default, from Lab Admin's
settings): 1 x window -> the ordering doctor again and the pathologists on duty today (lab roster: a shift or on call;
leave / off excluded; with no published roster for the week, every active pathologist) · 2 x -> the Department Admin of
OPD · 3 x -> the Hospital Admin (medical superintendent).

Each tier is recorded once (unique per call-back and tier), with who was told. A tier with no one available (inactive
accounts, everyone on leave) is recorded as such and the next tier is tried in the same run. Escalation never changes the
call-back's status: only a recorded read-back closes it, and an acknowledged call-back is never escalated.
`escalate_overdue()` runs from the `run_critical_callback_escalation` command (schedule every 5 minutes; safe to re-run).
"""
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

TIERS = {1: 'Lab in-charge and the ordering doctor', 2: 'Department Admin', 3: 'Medical superintendent (Hospital Admin)'}
ON_DUTY = {'M', 'D', 'E', 'N', 'OC'}


def _who(u, why):
    return {'id': str(u.id), 'name': u.get_full_name() or u.username, 'role': u.role, 'why': why}


def _pathologists_on_duty(now):
    from apps.accounts.models import RoleType, User
    from .models import LabRosterCell
    today = timezone.localdate(now)
    week = today - timedelta(days=today.weekday())
    cells = list(LabRosterCell.objects.filter(week__week_start=week, week__published=True, day=today.weekday(),
                                              staff__user__role=RoleType.PATHOLOGIST, staff__user__is_active=True)
                 .select_related('staff__user'))
    if cells:
        return [c.staff.user for c in cells if c.code in ON_DUTY]
    return list(User.objects.filter(role=RoleType.PATHOLOGIST, is_active=True))


def recipients(cb, tier, now):
    from apps.accounts.models import RoleType, User
    if tier == 1:
        out = []
        doc = getattr(getattr(cb.order, 'doctor', None), 'user', None)
        if doc and doc.is_active:
            out.append(_who(doc, 'ordering doctor'))
        out += [_who(u, 'pathologist on duty') for u in _pathologists_on_duty(now) if not doc or u.id != doc.id]
        return out
    if tier == 2:
        from apps.organization.models import StaffDepartmentAssignment
        rows = StaffDepartmentAssignment.objects.filter(is_active=True, department__code='OPD', user__is_active=True,
                                                        user__role=RoleType.DEPARTMENT_ADMIN).select_related('user')
        return [_who(r.user, 'OPD department admin') for r in rows]
    return [_who(u, 'medical superintendent') for u in User.objects.filter(role=RoleType.HOSPITAL_ADMIN, is_active=True)]


def escalate_overdue(now=None):
    """Record every tier that has fallen due on an unacknowledged call-back. Returns what it did."""
    from apps.audit.models import AuditLog
    from .models import CallbackStatus, CriticalCallback, CriticalCallbackEscalation
    now = now or timezone.now()
    done = []
    for cb in CriticalCallback.objects.filter(status=CallbackStatus.PENDING).select_related('order__doctor__user'):
        window = timedelta(minutes=max(cb.ack_window_minutes, 1))
        recorded = {e.tier: e for e in cb.escalations.all()}
        carry = False  # the tier below had no one available: try this one now
        for tier in sorted(TIERS):
            if tier in recorded:
                carry = recorded[tier].no_one_available
                continue
            due = cb.released_at + window * tier
            if due > now and not carry:
                break
            people = recipients(cb, tier, now)
            mins = int((now - cb.released_at).total_seconds() // 60)
            note = (f"Not read back {mins} min after release (window {cb.ack_window_minutes} min) -> {TIERS[tier]}"
                    + ('' if people else ' · no one available, moved on to the next tier'))
            try:
                with transaction.atomic():
                    still = CriticalCallback.objects.select_for_update().filter(id=cb.id).values_list('status', flat=True).first()
                    if still != CallbackStatus.PENDING:
                        break  # read back meanwhile
                    CriticalCallbackEscalation.objects.create(callback=cb, tier=tier, due_at=due, escalated_at=now,
                                                              notified=people, no_one_available=not people, note=note)
                    AuditLog.objects.create(action='CRITICAL_ESCALATED', entity_name='LabOrder', entity_id=str(cb.order_id),
                                            performed_by=None,
                                            details={'orderNumber': cb.order.order_number, 'tier': tier, 'minutesOpen': mins,
                                                     'notified': [p['name'] for p in people], 'note': note})
            except IntegrityError:
                break  # another run recorded this tier first
            done.append({'order': cb.order.order_number, 'tier': tier, 'notified': [p['name'] for p in people],
                         'no_one_available': not people, 'minutes_open': mins})
            carry = not people
    return done
