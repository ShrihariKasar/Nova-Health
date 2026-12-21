"""Department-scoped access. A DEPARTMENT_ADMIN holds admin rights only in departments they are actively
assigned to on the server; elsewhere they have no department role. Never trust a department id from the client."""
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType

DEPARTMENT_SCOPED_ROLES = {RoleType.DEPARTMENT_ADMIN}
ASSIGNERS = {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}


def is_assigned(user, department_code: str) -> bool:
    from .models import StaffDepartmentAssignment
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    return StaffDepartmentAssignment.objects.filter(
        user=user, department__code=department_code, department__is_active=True, is_active=True).exists()


def scoped_role(user, department_code: str) -> str:
    """The user's role for this department: department-scoped roles count only with an active assignment."""
    role = getattr(user, 'role', '') or ''
    if role in DEPARTMENT_SCOPED_ROLES and not is_assigned(user, department_code):
        return ''
    return role


def _audit(action, assignment, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='StaffDepartmentAssignment', entity_id=str(assignment.id),
                            performed_by=actor, details={'user': assignment.user.email,
                                                         'department': assignment.department.code, **details})


def _check_assigner(actor):
    if not actor or not (getattr(actor, 'role', None) in ASSIGNERS or getattr(actor, 'is_superuser', False)):
        raise PermissionError('Only a Hospital Admin can change department assignments.')


@transaction.atomic
def assign(user, department_code: str, actor, reason: str = '', new_joiner=False, job=None):
    """`new_joiner`: posting a just-approved joiner, which whoever holds the joiner authority may do (HR later).
    `job`: what they do there (organization/jobs.py); left out, the department's usual job for their role."""
    from .models import Department, StaffDepartmentAssignment
    from .authority import holds
    from . import jobs
    if not (new_joiner and holds(actor, 'approve_new_joiner')):
        _check_assigner(actor)
    dept = Department.objects.get(code=department_code, is_active=True)
    existing = StaffDepartmentAssignment.objects.filter(user=user, department=dept, is_active=True).first()
    if existing:
        return existing
    from . import clinics
    job = jobs.resolve(user, dept, job)
    clinics.check_posting(user, dept, job)
    a = StaffDepartmentAssignment.objects.create(user=user, department=dept, assigned_by=actor, reason=(reason or '')[:255], job=job)
    _audit('DEPARTMENT_ASSIGNED', a, actor, reason=reason, job=job)
    clinics.on_posted(user, dept)
    return a


@transaction.atomic
def set_job(user, department_code: str, job, actor, reason: str = ''):
    """Change what someone does in a department they are posted to (Hospital Admin, with a reason)."""
    from .models import StaffDepartmentAssignment
    from . import clinics, jobs
    _check_assigner(actor)
    a = StaffDepartmentAssignment.objects.select_for_update().select_related('department').filter(
        user=user, department__code=department_code, is_active=True).first()
    if not a:
        return None
    if not str(job or '').strip():
        raise ValueError('Choose a job.')
    new = jobs.resolve(user, a.department, job)
    clinics.check_posting(user, a.department, new)
    if new != a.job:
        before, a.job = a.job, new
        a.save(update_fields=['job'])
        _audit('DEPARTMENT_JOB_CHANGED', a, actor, reason=reason, before=before, after=new)
    return a


@transaction.atomic
def end(user, department_code: str, actor, reason: str = ''):
    from .models import StaffDepartmentAssignment
    _check_assigner(actor)
    a = StaffDepartmentAssignment.objects.select_for_update().filter(
        user=user, department__code=department_code, is_active=True).first()
    if not a:
        return None
    a.is_active, a.ended_by, a.ended_at = False, actor, timezone.now()
    a.save(update_fields=['is_active', 'ended_by', 'ended_at'])
    _audit('DEPARTMENT_ASSIGNMENT_ENDED', a, actor, reason=reason)
    from . import clinics
    clinics.on_unposted(user, a.department)
    return a
