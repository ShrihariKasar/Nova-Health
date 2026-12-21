"""Care team of an admission (doctor-access plan, Phase 1; decisions of 6 Nov 2026).

Who is responsible for a patient, and as what: one primary consultant, operating surgeons, consultants called in,
residents, a nurse in charge. Rows are never deleted; a member leaves by `ended_at`, with who and why.

Rules:
- The admitting doctor becomes primary consultant, and the operating surgeon of a linked surgery joins as Operating
  surgeon, automatically (`sync`), once: a member someone ended is not added back.
- The IPD Admin changes the primary consultant directly, with a reason.
- The current primary consultant hands over to another eligible consultant, with a reason; it takes effect only when
  the incoming consultant accepts. One pending handover per admission.
- A change of primary never removes the previous primary from the team: they stay on as Consultant until their
  membership is ended separately.
- The IPD Admin or the primary consultant adds and ends members; the ward manager also sets the nurse in charge.
- Every step writes an audit entry.
"""
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.accounts.permissions import HOSPITAL_ADMINS, is_hospital_staff
from apps.audit.models import AuditLog
from apps.organization.access import is_assigned

from .models import (
    IN_HOSPITAL_STATUSES, CareTeamJob as J, CareTeamMember, HandoverStatus, InpatientAdmission, PrimaryConsultantChange,
)

IPD_DEPARTMENT = 'IPD_WARD'
DOCTORS = {RoleType.DOCTOR, RoleType.SURGEON}
NURSES = {RoleType.NURSE, RoleType.WARD_MANAGER}
ELIGIBLE = {J.PRIMARY: DOCTORS, J.SURGEON: DOCTORS, J.CONSULTANT: DOCTORS, J.RESIDENT: DOCTORS, J.NURSE_IN_CHARGE: NURSES}


class CareTeamError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _name(u):
    return (u.get_full_name() or u.username) if u else ''


def _audit(action, adm, actor, **details):
    AuditLog.objects.create(action=action, entity_name='InpatientAdmission', entity_id=str(adm.id), performed_by=actor,
                            details={'admission': adm.admission_number, **details})


def _reason(text, what):
    text = str(text or '').strip()
    if len(text) < 5:
        raise CareTeamError(f'Give a reason for {what} (at least 5 characters).')
    return text[:500]


# ---------------------------------------------------------------- who

def is_ipd_admin(user):
    if not is_hospital_staff(user):
        return False
    return user.is_superuser or user.role in HOSPITAL_ADMINS or (
        user.role == RoleType.DEPARTMENT_ADMIN and is_assigned(user, IPD_DEPARTMENT))


def _active(adm):
    return adm.care_team.filter(ended_at__isnull=True)


def primary_of(adm):
    m = _active(adm).filter(job=J.PRIMARY).select_related('user').first()
    return m.user if m else None


def is_member(user, adm):
    return bool(user and adm and _active(adm).filter(user=user).exists())


def can_manage(user, adm):
    p = primary_of(adm)
    return is_ipd_admin(user) or bool(p and p.id == user.id)


def _eligible(user, job):
    if not user or not user.is_active or user.role not in ELIGIBLE[job]:
        who = 'a doctor or surgeon' if job != J.NURSE_IN_CHARGE else 'a nurse or ward manager'
        raise CareTeamError(f'{J(job).label} must be {who} with an active login.')
    if job in (J.PRIMARY, J.SURGEON, J.CONSULTANT) and not hasattr(user, 'doctor_profile'):
        raise CareTeamError(f'{_name(user)} has no doctor profile, so cannot be {J(job).label.lower()}.')


def _in_hospital(adm):
    if adm.status not in IN_HOSPITAL_STATUSES:
        raise CareTeamError('The care team is changed only while the patient is in hospital.', 409)


# ---------------------------------------------------------------- automatic members

def sync(adm):
    """Add what the record already says, once: the admitting doctor as primary, each operating surgeon as surgeon."""
    from apps.ot.models import SurgeryBooking
    rows = list(adm.care_team.all())
    made = []
    if adm.admitting_doctor_id and not any(r.job == J.PRIMARY for r in rows):
        made.append(CareTeamMember(admission=adm, user_id=adm.admitting_doctor.user_id, job=J.PRIMARY,
                                   started_at=adm.admission_date or timezone.now(), reason='Admitting doctor'))
    had = {r.user_id for r in rows if r.job == J.SURGEON}
    for sb in SurgeryBooking.objects.filter(admission=adm, primary_surgeon__isnull=False).exclude(status='CANCELLED').select_related('primary_surgeon'):
        uid = sb.primary_surgeon.user_id
        if uid not in had:
            had.add(uid)
            made.append(CareTeamMember(admission=adm, user_id=uid, job=J.SURGEON, reason=f'Operating surgeon, {sb.booking_number}'))
    for m in made:
        try:
            with transaction.atomic():
                m.save()
        except Exception:   # a parallel request added it first (unique constraints)
            pass
    return made


# ---------------------------------------------------------------- reading

def member_dict(m):
    return {'id': str(m.id), 'userId': str(m.user_id), 'name': _name(m.user), 'role': m.user.role,
            'job': m.job, 'jobLabel': m.get_job_display(), 'startedAt': m.started_at.isoformat(),
            'addedBy': _name(m.added_by) or 'From the record', 'reason': m.reason,
            'endedAt': m.ended_at.isoformat() if m.ended_at else None, 'endedBy': _name(m.ended_by), 'endReason': m.end_reason}


def change_dict(c):
    return {'id': str(c.id), 'kind': c.kind, 'from': _name(c.from_user), 'to': _name(c.to_user), 'toUserId': str(c.to_user_id),
            'initiatedBy': _name(c.initiated_by), 'reason': c.reason, 'status': c.status, 'statusLabel': c.get_status_display(),
            'createdAt': c.created_at.isoformat(), 'decidedBy': _name(c.decided_by),
            'decidedAt': c.decided_at.isoformat() if c.decided_at else None, 'decisionNote': c.decision_note}


def view(adm, user):
    sync(adm)
    rows = list(adm.care_team.select_related('user', 'added_by', 'ended_by'))
    changes = list(adm.primary_changes.select_related('from_user', 'to_user', 'initiated_by', 'decided_by'))
    pending = next((c for c in changes if c.status == HandoverStatus.PENDING), None)
    p = next((r.user for r in rows if r.job == J.PRIMARY and not r.ended_at), None)
    open_ = adm.status in IN_HOSPITAL_STATUSES
    return {
        'members': [member_dict(m) for m in rows if not m.ended_at],
        'past': [member_dict(m) for m in rows if m.ended_at],
        'primary': {'userId': str(p.id), 'name': _name(p)} if p else None,
        'pendingHandover': change_dict(pending) if pending else None,
        'changes': [change_dict(c) for c in changes],
        'can': {
            'manage': open_ and can_manage(user, adm),
            'setNurse': open_ and (can_manage(user, adm) or user.role == RoleType.WARD_MANAGER),
            'changePrimary': open_ and is_ipd_admin(user),
            'handover': open_ and bool(p and p.id == user.id) and not pending,
            'decide': bool(pending and pending.to_user_id == user.id),
            'cancel': bool(pending and (pending.initiated_by_id == user.id or is_ipd_admin(user))),
        },
    }


def candidates(job):
    from apps.accounts.models import User
    qs = User.objects.filter(is_active=True, role__in=ELIGIBLE[job]).order_by('first_name', 'last_name')
    if job in (J.PRIMARY, J.SURGEON, J.CONSULTANT):
        qs = qs.filter(doctor_profile__isnull=False).select_related('doctor_profile')
    return [{'userId': str(u.id), 'name': _name(u), 'role': u.role,
             'specialty': getattr(getattr(u, 'doctor_profile', None), 'department', '') or ''} for u in qs[:300]]


# ---------------------------------------------------------------- members

@transaction.atomic
def add(actor, adm, user, job, reason):
    adm = InpatientAdmission.objects.select_for_update().get(id=adm.id)
    _in_hospital(adm)
    if job not in J.values or job == J.PRIMARY:
        raise CareTeamError('Choose a job; the primary consultant is changed through a handover or by the IPD Admin.')
    if not (can_manage(actor, adm) or (job == J.NURSE_IN_CHARGE and actor.role == RoleType.WARD_MANAGER)):
        raise CareTeamError('The IPD Admin or the primary consultant changes the care team.', 403)
    _eligible(user, job)
    why = _reason(reason, 'adding to the care team')
    if _active(adm).filter(user=user, job=job).exists():
        raise CareTeamError(f'{_name(user)} is already on the team as {J(job).label.lower()}.', 409)
    if job == J.NURSE_IN_CHARGE:   # one nurse in charge at a time: the new one replaces the old
        for old in _active(adm).filter(job=J.NURSE_IN_CHARGE):
            _end(old, actor, f'Replaced by {_name(user)}')
    m = CareTeamMember.objects.create(admission=adm, user=user, job=job, added_by=actor, reason=why)
    _audit('CARE_TEAM_ADDED', adm, actor, member=_name(user), job=job, reason=why)
    return m


def _end(m, actor, why):
    m.ended_at, m.ended_by, m.end_reason = timezone.now(), actor, why
    m.save(update_fields=['ended_at', 'ended_by', 'end_reason'])


@transaction.atomic
def end(actor, member_id, reason):
    m = CareTeamMember.objects.select_related('admission', 'user').select_for_update().get(id=member_id)
    adm = m.admission
    if m.ended_at:
        raise CareTeamError('This membership has already ended.', 409)
    if m.job == J.PRIMARY:
        raise CareTeamError('The primary consultant stays until someone else takes over (handover or IPD Admin).', 409)
    if not (can_manage(actor, adm) or (m.job == J.NURSE_IN_CHARGE and actor.role == RoleType.WARD_MANAGER)):
        raise CareTeamError('The IPD Admin or the primary consultant changes the care team.', 403)
    why = _reason(reason, 'ending this membership')
    _end(m, actor, why)
    _audit('CARE_TEAM_ENDED', adm, actor, member=_name(m.user), job=m.job, reason=why)
    return m


# ---------------------------------------------------------------- primary consultant

def _make_primary(adm, new, actor, why):
    """The switch itself: the old primary stays on the team as Consultant (ended separately), the new one becomes primary."""
    old_row = _active(adm).filter(job=J.PRIMARY).select_related('user').first()
    if old_row:
        _end(old_row, actor, f'Primary consultant now {_name(new)}')
        if not _active(adm).filter(user=old_row.user, job=J.CONSULTANT).exists():
            CareTeamMember.objects.create(admission=adm, user=old_row.user, job=J.CONSULTANT, added_by=actor,
                                          reason=f'Primary consultant until {timezone.localtime().strftime("%d %b %Y %H:%M")}; '
                                                 'stays on the team until ended separately')
    for dup in _active(adm).filter(user=new, job=J.CONSULTANT):   # their consultant row becomes the primary row
        _end(dup, actor, 'Now primary consultant')
    CareTeamMember.objects.create(admission=adm, user=new, job=J.PRIMARY, added_by=actor, reason=why)
    return old_row.user if old_row else None


@transaction.atomic
def admin_change_primary(actor, adm, new, reason):
    adm = InpatientAdmission.objects.select_for_update().get(id=adm.id)
    _in_hospital(adm)
    if not is_ipd_admin(actor):
        raise CareTeamError('Only the IPD Admin changes the primary consultant directly.', 403)
    _eligible(new, J.PRIMARY)
    sync(adm)
    if primary_of(adm) and primary_of(adm).id == new.id:
        raise CareTeamError(f'{_name(new)} is already the primary consultant.', 409)
    why = _reason(reason, 'changing the primary consultant')
    for p in adm.primary_changes.filter(status=HandoverStatus.PENDING):
        p.status, p.decided_by, p.decided_at, p.decision_note = HandoverStatus.CANCELLED, actor, timezone.now(), 'Superseded by an IPD Admin change'
        p.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note'])
    old = _make_primary(adm, new, actor, why)
    c = PrimaryConsultantChange.objects.create(admission=adm, kind='ADMIN', from_user=old, to_user=new, initiated_by=actor, reason=why,
                                               status=HandoverStatus.ACCEPTED, decided_by=actor, decided_at=timezone.now())
    _audit('PRIMARY_CONSULTANT_CHANGED', adm, actor, frm=_name(old), to=_name(new), reason=why, by='IPD_ADMIN')
    return c


@transaction.atomic
def start_handover(actor, adm, new, reason):
    adm = InpatientAdmission.objects.select_for_update().get(id=adm.id)
    _in_hospital(adm)
    sync(adm)
    p = primary_of(adm)
    if not p or p.id != actor.id:
        raise CareTeamError('Only the current primary consultant hands the patient over.', 403)
    _eligible(new, J.PRIMARY)
    if new.id == actor.id:
        raise CareTeamError('Choose another consultant.')
    if adm.primary_changes.filter(status=HandoverStatus.PENDING).exists():
        raise CareTeamError('A handover is already waiting for an answer; cancel it first.', 409)
    why = _reason(reason, 'the handover')
    c = PrimaryConsultantChange.objects.create(admission=adm, kind='HANDOVER', from_user=actor, to_user=new, initiated_by=actor, reason=why)
    _audit('PRIMARY_HANDOVER_STARTED', adm, actor, to=_name(new), reason=why)
    return c


@transaction.atomic
def decide(actor, change_id, decision, note=''):
    c = PrimaryConsultantChange.objects.select_related('admission', 'to_user', 'initiated_by').select_for_update().get(id=change_id)
    adm = c.admission
    if c.status != HandoverStatus.PENDING:
        raise CareTeamError('This handover has already been answered.', 409)
    if decision in ('accept', 'decline') and actor.id != c.to_user_id:
        raise CareTeamError(f'Only {_name(c.to_user)} answers this handover.', 403)
    if decision == 'cancel' and not (actor.id == c.initiated_by_id or is_ipd_admin(actor)):
        raise CareTeamError('Only the consultant who started it, or the IPD Admin, cancels a handover.', 403)
    if decision == 'accept':
        _in_hospital(adm)
        p = primary_of(adm)
        if not p or p.id != c.from_user_id:
            raise CareTeamError('The primary consultant changed since this handover was started.', 409)
        _make_primary(adm, c.to_user, actor, f'Accepted handover from {_name(c.from_user)}: {c.reason}')
        c.status = HandoverStatus.ACCEPTED
    elif decision == 'decline':
        note = _reason(note, 'declining')
        c.status = HandoverStatus.DECLINED
    elif decision == 'cancel':
        c.status = HandoverStatus.CANCELLED
    else:
        raise CareTeamError('Unknown answer.')
    c.decided_by, c.decided_at, c.decision_note = actor, timezone.now(), str(note or '')[:500]
    c.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note'])
    _audit(f'PRIMARY_HANDOVER_{c.status}', adm, actor, frm=_name(c.from_user), to=_name(c.to_user), note=c.decision_note)
    return c
