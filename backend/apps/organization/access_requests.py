"""Posting requests (doctor-access plan, Phase 5; decisions of 6 Nov 2026).

A change to someone's department posting (a new posting, a change of job, the end of a posting) is raised and then
decided by someone else:
- HR (HR Admin or HR Executive) raises any kind, for any department.
- A department admin raises a new posting in their own department only (their roster's "Add existing staff"); they still
  end postings in their own department directly.
- Nobody raises a request for themselves.
- Only the Hospital Admin decides, and never on a request they raised. Rejecting needs a reason.
- Approved with a future date, the change is applied on that day (apply_due: on every listing, and the daily job).
- The Hospital Admin can still post directly from Staff & logins, with a reason, when it cannot wait.
Every step writes an audit entry; the change itself goes through access.assign / set_job / end, so every posting rule
(jobs, template departments, clinics) applies exactly as it does for a direct posting.
"""
from datetime import date

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType, User

from . import access, clinics, jobs
from .models import AccessRequestKind as K, Department, StaffAccessRequest, StaffDepartmentAssignment, StaffRequestStatus as St

HR_RAISERS = (RoleType.HR_ADMIN, RoleType.HR_EXECUTIVE)
ADMIN_ROLES = (RoleType.DEPARTMENT_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN)


class RequestError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _audit(action, r, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='StaffAccessRequest', entity_id=str(r.id), performed_by=actor,
                            details={'user': r.user.email or r.user.username, 'department': r.department.code, 'kind': r.kind,
                                     'job': r.job, **details})


def _name(u):
    return (u.get_full_name() or u.username) if u else ''


def is_hospital_admin(user):
    return bool(user) and (user.is_superuser or user.role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN))


def is_hr_raiser(user):
    return bool(user) and user.role in HR_RAISERS


def _posted(user, dept):
    return StaffDepartmentAssignment.objects.filter(user=user, department=dept, is_active=True).first()


def row(r):
    return {'id': str(r.id), 'kind': r.kind, 'kindLabel': r.get_kind_display(),
            'user': {'id': str(r.user_id), 'name': _name(r.user), 'role': r.user.role, 'roleLabel': r.user.get_role_display()},
            'department': {'code': r.department.code, 'name': r.department.name},
            'job': r.job, 'jobLabel': jobs.LABELS.get(r.job, ''),
            'effectiveFrom': r.effective_from.isoformat() if r.effective_from else None, 'reason': r.reason,
            'status': r.status, 'statusLabel': r.get_status_display(), 'raisedBy': _name(r.raised_by), 'raisedAt': r.raised_at.isoformat(),
            'decidedBy': _name(r.decided_by), 'decidedAt': r.decided_at.isoformat() if r.decided_at else None,
            'decisionNote': r.decision_note, 'appliedAt': r.applied_at.isoformat() if r.applied_at else None,
            'applyError': r.apply_error, 'scheduled': r.status == St.APPROVED and not r.applied_at and not r.apply_error}


# ---------------------------------------------------------------- raising

@transaction.atomic
def raise_request(actor, data, department_manager=False):
    """`department_manager`: raised from the department's roster by someone the roster already checked manages it
    (a Department Admin posted there, or a role-based manager such as the Billing Admin): a new posting only."""
    kind = str(data.get('kind') or '').upper()
    if kind not in K.values:
        raise RequestError('Choose what should change: a new posting, a change of job or the end of a posting.')
    user = User.objects.filter(id=data.get('userId') or data.get('user_id'), is_active=True).exclude(role=RoleType.PATIENT).first()
    if not user:
        raise RequestError('Choose an active staff member.')
    dept = Department.objects.filter(code=str(data.get('department') or '').upper(), is_active=True).first()
    if not dept:
        raise RequestError('Choose an active department.')
    if user.id == actor.id:
        raise RequestError('You cannot raise a posting request for yourself.', 403)
    if is_hr_raiser(actor):
        pass
    elif kind == K.ASSIGN and (department_manager or (actor.role == RoleType.DEPARTMENT_ADMIN and access.is_assigned(actor, dept.code))):
        if user.role in ADMIN_ROLES:
            raise RequestError('Only HR or the Hospital Admin asks for an administrator to be posted.', 403)
    else:
        raise RequestError('HR raises posting requests; a department admin asks only for a new posting in their own department.', 403)
    reason = str(data.get('reason') or '').strip()
    if len(reason) < 5:
        raise RequestError('Give the reason (at least 5 characters).')
    when = data.get('effectiveFrom') or data.get('effective_from')
    try:
        when = date.fromisoformat(str(when)) if when else None
    except ValueError:
        raise RequestError('The from-date is not a valid date.')
    if when and when < timezone.localdate():
        raise RequestError('The from-date cannot be in the past.')
    job = str(data.get('job') or '').strip().upper()
    posted = _posted(user, dept)
    try:
        if kind == K.ASSIGN:
            if posted:
                raise RequestError(f'{_name(user)} already works in {dept.name}.', 409)
            job = jobs.resolve(user, dept, job)
            clinics.check_posting(user, dept, job)
        elif kind == K.CHANGE_JOB:
            if not posted:
                raise RequestError(f'{_name(user)} is not posted to {dept.name}.', 409)
            if not job:
                raise RequestError('Choose the new job.')
            job = jobs.resolve(user, dept, job)
            if job == posted.job:
                raise RequestError(f'{_name(user)} already has that job in {dept.name}.', 409)
        else:
            if not posted:
                raise RequestError(f'{_name(user)} is not posted to {dept.name}.', 409)
            job = ''
    except ValueError as e:
        raise RequestError(str(e))
    if StaffAccessRequest.objects.filter(user=user, department=dept, status=St.PENDING).exists():
        raise RequestError(f'A request for {_name(user)} in {dept.name} is already waiting.', 409)
    r = StaffAccessRequest.objects.create(user=user, department=dept, kind=kind, job=job, effective_from=when,
                                          reason=reason[:255], raised_by=actor)
    _audit('ACCESS_REQUEST_RAISED', r, actor, reason=reason, effective_from=str(when or ''))
    return r


@transaction.atomic
def withdraw(actor, request_id):
    r = StaffAccessRequest.objects.select_for_update().select_related('user', 'department').get(id=request_id)
    if r.raised_by_id != actor.id:
        raise RequestError('Only the person who raised it withdraws a request.', 403)
    if r.status != St.PENDING:
        raise RequestError('Only a waiting request is withdrawn.', 409)
    r.status = St.WITHDRAWN
    r.save(update_fields=['status'])
    _audit('ACCESS_REQUEST_WITHDRAWN', r, actor)
    return r


# ---------------------------------------------------------------- deciding and applying

def _apply(r):
    """The change itself, through the same rules as a direct posting. Raises ValueError if it no longer fits."""
    actor, why = r.decided_by, f'Posting request approved: {r.reason}'
    if r.kind == K.ASSIGN:
        if _posted(r.user, r.department):
            raise ValueError(f'{_name(r.user)} already works in {r.department.name}.')
        access.assign(r.user, r.department.code, actor, reason=why[:255], job=r.job or None)
    elif r.kind == K.CHANGE_JOB:
        if not access.set_job(r.user, r.department.code, r.job, actor, reason=why[:255]):
            raise ValueError(f'{_name(r.user)} is no longer posted to {r.department.name}.')
    else:
        if not access.end(r.user, r.department.code, actor, reason=why[:255]):
            raise ValueError(f'{_name(r.user)} is no longer posted to {r.department.name}.')
    r.applied_at = timezone.now()
    r.save(update_fields=['applied_at'])
    _audit('ACCESS_REQUEST_APPLIED', r, actor)


@transaction.atomic
def decide(actor, request_id, approve, note=''):
    if not is_hospital_admin(actor):
        raise RequestError('Only the Hospital Admin decides posting requests.', 403)
    r = StaffAccessRequest.objects.select_for_update().select_related('user', 'department', 'raised_by').get(id=request_id)
    if r.status != St.PENDING:
        raise RequestError('This request has already been decided.', 409)
    if r.raised_by_id == actor.id:
        raise RequestError('You raised this request; another Hospital Admin decides it.', 403)
    note = str(note or '').strip()
    if not approve and len(note) < 5:
        raise RequestError('Give the reason for rejecting (at least 5 characters).')
    r.status = St.APPROVED if approve else St.REJECTED
    r.decided_by, r.decided_at, r.decision_note = actor, timezone.now(), note[:255]
    r.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note'])
    _audit('ACCESS_REQUEST_APPROVED' if approve else 'ACCESS_REQUEST_REJECTED', r, actor, note=note)
    if approve and (not r.effective_from or r.effective_from <= timezone.localdate()):
        try:
            _apply(r)
        except ValueError as e:
            raise RequestError(str(e), 409)
    return r


def apply_due():
    """Apply approved requests whose from-date has come (each on its own; one that no longer fits is noted, not lost)."""
    done = 0
    for r in StaffAccessRequest.objects.filter(status=St.APPROVED, applied_at__isnull=True, apply_error='',
                                               effective_from__lte=timezone.localdate()).select_related('user', 'department', 'decided_by'):
        try:
            with transaction.atomic():
                _apply(r)
            done += 1
        except ValueError as e:
            StaffAccessRequest.objects.filter(id=r.id).update(apply_error=str(e)[:255])
    return done


def listing(actor, status=None):
    """HR and the Hospital Admin see every request; a department admin sees their own department's."""
    apply_due()
    qs = StaffAccessRequest.objects.select_related('user', 'department', 'raised_by', 'decided_by')
    if not (is_hospital_admin(actor) or is_hr_raiser(actor)):
        if actor.role != RoleType.DEPARTMENT_ADMIN:
            raise RequestError('Posting requests are for HR, department admins and the Hospital Admin.', 403)
        codes = StaffDepartmentAssignment.objects.filter(user=actor, is_active=True).values_list('department__code', flat=True)
        qs = qs.filter(department__code__in=list(codes))
    if status:
        qs = qs.filter(status=str(status).upper())
    return [row(r) for r in qs[:300]]


def form_options(actor):
    """What HR chooses from: active staff with their current postings, and active departments with their jobs."""
    if not (is_hr_raiser(actor) or is_hospital_admin(actor)):
        return None
    from .departments_admin import job_catalogue
    posts = {}
    for a in StaffDepartmentAssignment.objects.filter(is_active=True, department__is_active=True).select_related('department'):
        posts.setdefault(a.user_id, []).append({'code': a.department.code, 'name': a.department.name, 'job': a.job,
                                                'jobLabel': jobs.LABELS.get(a.job, '')})
    staff = [{'id': str(u.id), 'name': _name(u), 'role': u.role, 'roleLabel': u.get_role_display(), 'postings': posts.get(u.id, [])}
             for u in User.objects.filter(is_active=True).exclude(role=RoleType.PATIENT).exclude(id=actor.id).order_by('first_name', 'last_name')]
    departments = [{'code': d.code, 'name': d.name, 'jobs': job_catalogue(d)} for d in Department.objects.filter(is_active=True).order_by('name')]
    return {'staff': staff, 'departments': departments}
