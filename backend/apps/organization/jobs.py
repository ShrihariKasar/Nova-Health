"""Department jobs (doctor-access plan, Phase 3; decision of 6 Nov 2026).

A person keeps their role (Doctor, Surgeon, ...); each department posting also says what they do there. Effective rights
are the role's rights plus what a job explicitly adds, and only where this file says so:

- SURGERY (the OT) · Operating surgeon: a Doctor holding it acts as a Surgeon in the OT checks. Nothing else.
- IPD_WARD · Ward consultant: the whole ward (as every IPD posting did before).
- IPD_WARD · Visiting consultant: NOT a ward member; works only on the patients whose care team they are on.
- A template (clinic) department · Clinic consultant: a doctor of that clinic; also lets a Surgeon be posted to a
  non-surgical clinic (e.g. a surgeon who also runs a Cardiology OPD).

A job title alone never grants anything: there is no job that is not listed here with what it means.
"""
from apps.accounts.models import RoleType

DOCTOR_ROLES = (RoleType.DOCTOR, RoleType.SURGEON)

OPERATING_SURGEON = 'OPERATING_SURGEON'
WARD_CONSULTANT = 'WARD_CONSULTANT'
VISITING_CONSULTANT = 'VISITING_CONSULTANT'
CLINIC_CONSULTANT = 'CLINIC_CONSULTANT'

LABELS = {
    OPERATING_SURGEON: 'Operating surgeon',
    WARD_CONSULTANT: 'Ward consultant (whole ward)',
    VISITING_CONSULTANT: 'Visiting consultant (own patients only)',
    CLINIC_CONSULTANT: 'Clinic consultant',
}
# department code -> [(job, roles that may hold it)]; template departments use CLINIC below
BY_DEPARTMENT = {
    'SURGERY': [(OPERATING_SURGEON, DOCTOR_ROLES)],
    'IPD_WARD': [(WARD_CONSULTANT, DOCTOR_ROLES), (VISITING_CONSULTANT, DOCTOR_ROLES)],
}
CLINIC = [(CLINIC_CONSULTANT, DOCTOR_ROLES)]
# the one job that widens a role, and only inside its department
ACTS_AS = {('SURGERY', OPERATING_SURGEON, RoleType.DOCTOR): RoleType.SURGEON}


def jobs_for(dept):
    from .clinics import is_clinic
    return CLINIC if is_clinic(dept) else BY_DEPARTMENT.get(dept.code, [])


def options(dept, role=None):
    """[{job, label}] a person of `role` may hold in `dept` (all jobs of the department when role is None)."""
    return [{'job': j, 'label': LABELS[j]} for j, roles in jobs_for(dept) if role is None or role in roles]


def resolve(user, dept, job):
    """The job to record for this posting: the one asked for (checked), else the department's usual job for this role
    (the meaning postings had before jobs existed), else ''. A job that widens the role is only ever given explicitly."""
    allowed = [j for j, roles in jobs_for(dept) if user.role in roles]
    job = str(job or '').strip().upper()
    if job:
        if job not in allowed:
            raise ValueError(f'{LABELS.get(job, job)} is not a job a {user.get_role_display()} can hold in {dept.name}.')
        return job
    # never by default a job that widens what the posting allows: a Doctor in the OT is not a surgeon, and a Surgeon in a
    # non-surgical clinic is not posted there, unless someone says so
    from .clinics import is_clinic
    if is_clinic(dept) and user.role == RoleType.SURGEON and not dept.is_surgical:
        return ''
    usual = [j for j in allowed if (dept.code, j, user.role) not in ACTS_AS]
    return usual[0] if usual else ''


def job_of(user, department_code):
    from .models import StaffDepartmentAssignment
    a = (StaffDepartmentAssignment.objects.filter(user=user, department__code=department_code, department__is_active=True,
                                                  is_active=True).values_list('job', flat=True).first())
    return a


def acts_as(user, department_code):
    """The role this person acts as in this department: their own role, or what their job there explicitly adds."""
    role = getattr(user, 'role', '') or ''
    for (code, job, base), target in ACTS_AS.items():
        if code == department_code and role == base and job_of(user, code) == job:
            return target
    return role


def holders(department_code, job):
    """User ids actively posted to this department with this job."""
    from .models import StaffDepartmentAssignment
    return set(StaffDepartmentAssignment.objects.filter(department__code=department_code, job=job, is_active=True,
                                                        department__is_active=True, user__is_active=True)
               .values_list('user_id', flat=True))
