"""Hospital Admin: staff login accounts and department assignments, on the server.

Rules:
- Only a Hospital Admin (or Super Admin) manages staff logins. Patients are never managed here.
- A new login, and every password reset, gets a one-time temporary password (shown once, never stored in clear) and
  must choose its own password at first sign-in.
- Nobody can change their own role, deactivate themselves, or remove the last active Hospital Admin.
- Only a Super Admin can create or grant the Super Admin role.
- Deactivating a login also ends its department assignments. Every change writes an audit entry.
"""
import secrets
import string

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import DoctorProfile, RoleType, User

STAFF_ROLES = [r for r, _ in RoleType.choices if r != RoleType.PATIENT]
ADMIN_ROLES = (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN)


# Batch A Task 7 (user decision 19 Dec 2026): finance and payroll logins reach salaries, so their temporary password is
# never shown to the Hospital Admin; the HR Admin (or a Super Admin) issues it (apps.hr.services.issue_finance_password)
FINANCE_LOGIN_ROLES = {RoleType.PAYROLL_OFFICER, RoleType.CFO, RoleType.FINANCE_CONTROLLER}
PASSWORD_HANDOVER_ROLES = {RoleType.HR_ADMIN, RoleType.SUPER_ADMIN}


def shown_to(actor, role, temp):
    """The temporary password as the caller may see it: None for a finance login unless the caller hands it over."""
    if role in FINANCE_LOGIN_ROLES and getattr(actor, 'role', None) not in PASSWORD_HANDOVER_ROLES:
        return None
    return temp


class StaffError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _audit(action, user, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='User', entity_id=str(user.id), performed_by=actor,
                            details={'user': user.email or user.username, **details})


def demo_logins():
    from apps.onboarding.brand import show_demo_logins   # Job 3: per hospital
    return show_demo_logins()


def _temp_password():
    from django.conf import settings
    if demo_logins():   # testing phase: every login on the shared demo password (decision 10 Nov 2026)
        return settings.DEMO_PASSWORD
    alphabet = string.ascii_letters + string.digits
    while True:
        p = ''.join(secrets.choice(alphabet) for _ in range(12))
        if any(c.isdigit() for c in p) and any(c.isupper() for c in p) and any(c.islower() for c in p):
            return p


def _reason(reason, what):
    r = (reason or '').strip()
    if len(r) < 5:
        raise StaffError(f'Give a reason for {what} (at least 5 characters).')
    return r


def _check_role(role, actor):
    if role not in STAFF_ROLES:
        raise StaffError(f'"{role}" is not a staff role.')
    if role == RoleType.SUPER_ADMIN and not actor.is_superuser and actor.role != RoleType.SUPER_ADMIN:
        raise StaffError('Only a Super Admin can give the Super Admin role.', 403)


def _last_admin(user):
    """True if `user` is the only active Hospital / Super Admin left."""
    return user.role in ADMIN_ROLES and not User.objects.filter(is_active=True, role__in=ADMIN_ROLES).exclude(id=user.id).exists()


def serialize(u):
    from .models import StaffDepartmentAssignment
    labels = dict(RoleType.choices)
    from .clinics import doctor_clinics
    from .jobs import LABELS, options
    depts = [{'code': a.department.code, 'name': a.department.name, 'since': a.assigned_at.isoformat(),
              'assignedBy': (a.assigned_by.get_full_name() or a.assigned_by.username) if a.assigned_by else '',
              'job': a.job, 'jobLabel': LABELS.get(a.job, ''), 'jobOptions': options(a.department, u.role)}
             for a in (u.active_assignments if hasattr(u, 'active_assignments') else   # prefetched by list_staff()
                       StaffDepartmentAssignment.objects.filter(user=u, is_active=True).select_related('department', 'assigned_by'))]
    doc = getattr(u, 'doctor_profile', None) if u.role in (RoleType.DOCTOR, RoleType.SURGEON) else None
    out = {
        'id': str(u.id), 'username': u.username, 'email': u.email or '', 'firstName': u.first_name, 'lastName': u.last_name,
        'name': u.get_full_name() or u.username, 'role': u.role, 'roleLabel': labels.get(u.role, u.role),
        'phone': u.phone_number or '', 'active': u.is_active, 'mustChangePassword': u.must_change_password,
        'lastLogin': u.last_login.isoformat() if u.last_login else None, 'joined': u.date_joined.isoformat(),
        'passwordChangedAt': u.password_changed_at.isoformat() if u.password_changed_at else None,
        'departments': depts,
        'doctorProfile': {'licenseNumber': doc.license_number, 'qualification': doc.qualification, 'department': doc.department,
                          'clinics': doctor_clinics(doc)} if doc else None,   # doctor-access Phase 3B: each clinic and its fee
    }
    if u.role == RoleType.DOCTOR_ASSISTANT:
        out['assistsDoctors'] = assisted_doctors(u)
    return out


# ---------------------------------------------------------------- Doctor Assistant links (20 Nov 2026)
# The Hospital Admin links a Doctor Assistant to the doctors they work for. One link opens that doctor's OPD chamber desk
# and IPD round notes (for the doctor's co-sign) to the assistant. Ending a link keeps the row (active=False) and every
# change is in the audit trail, so who assisted whom stays traceable.

def assisted_doctors(u):
    from apps.opd.models import AssistantAssignment
    rows = AssistantAssignment.objects.filter(assistant=u).select_related('doctor__user').order_by('-active', 'doctor__user__first_name')
    return [{'doctorId': str(a.doctor.user_id), 'name': a.doctor.user.get_full_name() or a.doctor.user.username,
             'department': a.doctor.department or '', 'active': a.active, 'since': a.created_at.isoformat()} for a in rows]


def _assistant(user_id, doctor_user_id):
    import uuid
    try:
        uuid.UUID(str(doctor_user_id))
    except ValueError:
        raise StaffError('Choose a doctor.')
    u = User.objects.get(id=user_id)
    if u.role != RoleType.DOCTOR_ASSISTANT:
        raise StaffError('Only a Doctor Assistant login can be linked to doctors.')
    return u


@transaction.atomic
def link_doctor(user_id, doctor_user_id, reason, actor):
    from apps.opd.models import AssistantAssignment
    u = _assistant(user_id, doctor_user_id)
    why = _reason(reason, 'linking this doctor')
    if not u.is_active:
        raise StaffError('Reactivate this login before linking it to a doctor.', 409)
    doc = DoctorProfile.objects.select_related('user').filter(user_id=doctor_user_id).first()
    if doc is None or doc.user.role not in (RoleType.DOCTOR, RoleType.SURGEON):
        raise StaffError('Choose a doctor.', 404)
    if not doc.user.is_active:
        raise StaffError(f'{doc.user.get_full_name()} is not active.', 409)
    a = AssistantAssignment.objects.select_for_update().filter(assistant=u, doctor=doc).first()
    if a and a.active:
        raise StaffError(f'{u.get_full_name() or u.username} already assists {doc.user.get_full_name()}.', 409)
    if a:
        a.active = True
        a.save(update_fields=['active'])
    else:
        AssistantAssignment.objects.create(assistant=u, doctor=doc, active=True)
    _audit('ASSISTANT_DOCTOR_LINKED', u, actor, doctor=doc.user.get_full_name(), doctor_id=str(doc.user_id), reason=why)
    return serialize(u)


@transaction.atomic
def end_doctor_link(user_id, doctor_user_id, reason, actor):
    from apps.opd.models import AssistantAssignment
    u = _assistant(user_id, doctor_user_id)
    why = _reason(reason, 'ending this doctor link')
    a = AssistantAssignment.objects.select_for_update().select_related('doctor__user').filter(
        assistant=u, doctor__user_id=doctor_user_id, active=True).first()
    if a is None:
        raise StaffError('This assistant is not linked to that doctor.', 404)
    a.active = False
    a.save(update_fields=['active'])
    _audit('ASSISTANT_DOCTOR_ENDED', u, actor, doctor=a.doctor.user.get_full_name(), doctor_id=str(doctor_user_id), reason=why)
    return serialize(u)


def list_staff():
    from django.db.models import Prefetch
    from .models import StaffDepartmentAssignment
    qs = (User.objects.exclude(role=RoleType.PATIENT).order_by('-is_active', 'first_name', 'username').select_related('doctor_profile')
          .prefetch_related(Prefetch('department_assignments', to_attr='active_assignments',
                                     queryset=StaffDepartmentAssignment.objects.filter(is_active=True).select_related('department', 'assigned_by'))))
    return [serialize(u) for u in qs]


@transaction.atomic
def create(data, actor):
    first, last = str(data.get('firstName') or '').strip(), str(data.get('lastName') or '').strip()
    email = str(data.get('email') or '').strip().lower()
    username = str(data.get('username') or '').strip() or (email.split('@')[0] if email else '')
    role = str(data.get('role') or '')
    if not first or not email or not username:
        raise StaffError('First name, email and username are required.')
    _check_role(role, actor)
    from apps.onboarding.gate import module_off_for_role   # client onboarding: no roles of a module that is off
    off = module_off_for_role(role)
    if off:
        raise StaffError(f'{off} is not in your plan, so this role cannot be given. Add the module first.')
    if User.objects.filter(Q(email__iexact=email) | Q(username__iexact=username)).exists():
        raise StaffError('A login with this email or username already exists.', 409)
    if role == RoleType.DOCTOR and not str(data.get('licenseNumber') or '').strip():
        raise StaffError('A doctor needs a medical licence number.')
    from .models import Department
    code = str(data.get('department') or '').strip().upper()
    if code and not Department.objects.filter(code=code, is_active=True).exists():
        raise StaffError(f'Department {code} does not exist or is not active.', 404)
    temp = _temp_password()
    u = User.objects.create_user(username=username, email=email, password=temp, first_name=first, last_name=last, role=role,
                                 phone_number=str(data.get('phone') or '').strip() or None)
    u.must_change_password = not demo_logins()
    u.save(update_fields=['must_change_password'])
    if role == RoleType.DOCTOR:
        DoctorProfile.objects.create(user=u, license_number=str(data.get('licenseNumber')).strip(),
                                     qualification=str(data.get('qualification') or '').strip(),
                                     department=str(data.get('specialty') or '').strip())
    _audit('STAFF_LOGIN_CREATED', u, actor, role=role)
    if code:   # "Add staff to <department>": posted in the same step (all or nothing)
        from . import access
        try:
            access.assign(u, code, actor, reason='Posted when the login was created')
        except ValueError as e:   # e.g. the department does not use this role (clinics.check_posting)
            raise StaffError(str(e))
    # HR Phase 1: every new staff login gets its draft worker record in the same transaction (hr-plan §10.9); made after
    # the posting, so HR sees the department they were posted to, not a guess from their role
    from apps.hr.models import Source
    from apps.hr.services import create_draft_for_user
    create_draft_for_user(u, Source.LOGIN_CREATED, actor)
    return serialize(u), shown_to(actor, u.role, temp)


def _guard_super(u, actor):
    """Security fix AUD-19: only a Super Admin resets, edits or switches off a Super Admin login."""
    if u.role == RoleType.SUPER_ADMIN and not actor.is_superuser and actor.role != RoleType.SUPER_ADMIN:
        raise StaffError('Only a Super Admin can change a Super Admin.', 403)


@transaction.atomic
def update(user_id, data, actor):
    u = User.objects.select_for_update().exclude(role=RoleType.PATIENT).get(id=user_id)
    _guard_super(u, actor)
    before = {'role': u.role, 'email': u.email, 'name': u.get_full_name()}
    if 'role' in data and data['role'] != u.role:
        if u.id == actor.id:
            raise StaffError('You cannot change your own role.', 403)
        _check_role(data['role'], actor)
        if _last_admin(u):
            raise StaffError('This is the last active Hospital Admin; give another person that role first.', 409)
        if u.role == RoleType.SUPER_ADMIN and not actor.is_superuser and actor.role != RoleType.SUPER_ADMIN:
            raise StaffError('Only a Super Admin can change a Super Admin.', 403)
        u.role = data['role']
    if 'email' in data:
        email = str(data['email']).strip().lower()
        if email and User.objects.filter(email__iexact=email).exclude(id=u.id).exists():
            raise StaffError('Another login already uses this email.', 409)
        u.email = email
    for field, key in (('first_name', 'firstName'), ('last_name', 'lastName')):
        if key in data:
            setattr(u, field, str(data[key]).strip())
    if 'phone' in data:
        u.phone_number = str(data['phone']).strip() or None
    u.save()
    after = {'role': u.role, 'email': u.email, 'name': u.get_full_name()}
    changed = {k: [before[k], after[k]] for k in before if before[k] != after[k]}
    if changed:
        _audit('STAFF_LOGIN_UPDATED', u, actor, changes=changed)
    return serialize(u)


@transaction.atomic
def set_active(user_id, active, reason, actor):
    from . import access
    from .models import StaffDepartmentAssignment
    u = User.objects.select_for_update().exclude(role=RoleType.PATIENT).get(id=user_id)
    _guard_super(u, actor)
    why = _reason(reason, 'deactivating this login' if not active else 'reactivating this login')
    if not active:
        if u.id == actor.id:
            raise StaffError('You cannot deactivate your own login.', 403)
        if _last_admin(u):
            raise StaffError('This is the last active Hospital Admin and cannot be deactivated.', 409)
        for a in StaffDepartmentAssignment.objects.filter(user=u, is_active=True).select_related('department'):
            access.end(u, a.department.code, actor, reason=f'Login deactivated: {why}')
    if u.is_active == active:
        return serialize(u)
    u.is_active = active
    u.save(update_fields=['is_active'])
    _audit('STAFF_LOGIN_REACTIVATED' if active else 'STAFF_LOGIN_DEACTIVATED', u, actor, reason=why)
    return serialize(u)


@transaction.atomic
def reset_password(user_id, reason, actor):
    u = User.objects.select_for_update().exclude(role=RoleType.PATIENT).get(id=user_id)
    _guard_super(u, actor)
    why = _reason(reason, 'resetting the password')
    if not u.is_active:
        raise StaffError('Reactivate this login before resetting its password.', 409)
    temp = _temp_password()
    u.set_password(temp)
    u.must_change_password = not demo_logins()
    u.signed_out_at = timezone.now()   # the old password's sign-ins stop working on every device
    u.save(update_fields=['password', 'must_change_password', 'signed_out_at'])
    _audit('STAFF_PASSWORD_RESET', u, actor, reason=why)
    return serialize(u), shown_to(actor, u.role, temp)


def assign_department(user_id, code, reason, actor, job=None):
    from . import access
    from .models import Department
    u = User.objects.exclude(role=RoleType.PATIENT).get(id=user_id)
    why = _reason(reason, 'this department assignment')
    if not u.is_active:
        raise StaffError('Reactivate this login before assigning it to a department.', 409)
    if not Department.objects.filter(code=code, is_active=True).exists():
        raise StaffError(f'Department {code} does not exist or is not active.', 404)
    try:
        access.assign(u, code, actor, reason=why, job=job)
    except ValueError as e:   # e.g. a template department takes its template roles only (clinics.check_posting)
        raise StaffError(str(e))
    return serialize(u)


def set_department_job(user_id, code, job, reason, actor):
    """Doctor-access Phase 3: change what someone does in a department they are posted to."""
    from . import access
    u = User.objects.exclude(role=RoleType.PATIENT).get(id=user_id)
    why = _reason(reason, 'changing this job')
    try:
        if not access.set_job(u, code, job, actor, reason=why):
            raise StaffError(f'This login is not assigned to {code}.', 404)
    except ValueError as e:
        raise StaffError(str(e))
    return serialize(u)


def end_department(user_id, code, reason, actor):
    from . import access
    u = User.objects.exclude(role=RoleType.PATIENT).get(id=user_id)
    why = _reason(reason, 'ending this department assignment')
    if not access.end(u, code, actor, reason=why):
        raise StaffError(f'This login is not assigned to {code}.', 404)
    return serialize(u)
