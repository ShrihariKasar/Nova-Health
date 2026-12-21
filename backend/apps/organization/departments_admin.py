"""Hospital Admin · Departments on the server (hospital-admin plan, phase 3).

Replaces the browser-only Departments screen. Each department's row is read from the server: its admin (a Department
Admin assigned to it, or the department's own admin role), its staff, who is on duty today on the shared roster, and
how many requests are waiting in the approvals inbox. A Hospital Admin adds or edits a department, deactivates one
(never while staff are posted to it) and names or removes its Department Admin. Every change is audited.
"""
from collections import Counter

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import RoleType, User

from . import access
from .models import Department, RosterShift, StaffDepartmentAssignment

TYPES = ['CLINICAL', 'DIAGNOSTIC', 'INPATIENT', 'SUPPORT', 'ADMINISTRATIVE']
# Each working role's home department, for counting staff (people posted elsewhere count there through an assignment).
ROLE_HOME = {
    RoleType.RECEPTIONIST: 'RECEPTION', RoleType.RECEPTION_SUPERVISOR: 'RECEPTION',
    RoleType.DOCTOR: 'OPD', RoleType.DOCTOR_ASSISTANT: 'OPD', RoleType.NURSE: 'OPD',
    RoleType.LAB_TECH: 'LAB', RoleType.PATHOLOGIST: 'LAB', RoleType.PHARMACIST: 'PHARMACY',
    RoleType.RADIOLOGIST: 'RADIOLOGY', RoleType.RADIOGRAPHER: 'RADIOLOGY', RoleType.RADIOLOGY_FRONT_DESK: 'RADIOLOGY',
    RoleType.HR_ADMIN: 'HR', RoleType.HR_EXECUTIVE: 'HR', RoleType.PAYROLL_OFFICER: 'HR',
    RoleType.SURGEON: 'SURGERY', RoleType.ANESTHETIST: 'SURGERY', RoleType.OT_MANAGER: 'SURGERY', RoleType.WARD_MANAGER: 'IPD_WARD',
    RoleType.HOUSEKEEPING: 'HOUSEKEEPING',
    RoleType.CASHIER: 'BILLING', RoleType.BILLING_SUPERVISOR: 'BILLING', RoleType.BILLING_MANAGER: 'BILLING',
    RoleType.BILLING_ADMIN: 'BILLING', RoleType.INSURANCE_COORDINATOR: 'BILLING',
    RoleType.ACCOUNTS_EXECUTIVE: 'ACCOUNTS', RoleType.ACCOUNTS_SUPERVISOR: 'ACCOUNTS', RoleType.ACCOUNTS_MANAGER: 'ACCOUNTS',
    RoleType.FINANCE_CONTROLLER: 'ACCOUNTS', RoleType.FINANCE_MANAGER: 'ACCOUNTS', RoleType.CFO: 'ACCOUNTS',
    RoleType.INVENTORY_MANAGER: 'INVENTORY', RoleType.STOREKEEPER: 'INVENTORY', RoleType.PROCUREMENT_OFFICER: 'INVENTORY',
    RoleType.STOCK_CONTROLLER: 'INVENTORY',
}
# A department whose own role is its admin (no Department Admin assignment needed)
OWN_ADMIN_ROLE = {'BILLING': RoleType.BILLING_ADMIN, 'ACCOUNTS': RoleType.FINANCE_CONTROLLER}
# The workspace each department's people use (shown so the Hospital Admin knows where its work is done)
WORKSPACE = {'RECEPTION': '/reception', 'OPD': '/opd/admin', 'LAB': '/lab/admin', 'PHARMACY': '/pharmacy/admin',
             'BILLING': '/billing', 'ACCOUNTS': '/accounts', 'INVENTORY': '/inventory/admin',
             'RADIOLOGY': '/radiology/admin', 'HR': '/hr'}


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _audit(action, dept, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='Department', entity_id=str(dept.id), performed_by=actor,
                            details={'department': dept.code, **details})


def _check(actor):
    if not (actor and (actor.is_superuser or actor.role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN))):
        raise PermissionError('Only a Hospital Admin manages departments.')


def staff_of(code):
    """Active logins whose role belongs here, plus anyone posted here by an assignment."""
    roles = [r for r, home in ROLE_HOME.items() if home == code]
    posted = StaffDepartmentAssignment.objects.filter(department__code=code, is_active=True).values_list('user_id', flat=True)
    return list(User.objects.filter(is_active=True).filter(Q(role__in=roles) | Q(id__in=list(posted)))
                .exclude(role=RoleType.PATIENT).order_by('first_name', 'last_name'))


def admins_of(dept):
    out = [{'id': str(a.user_id), 'name': _name(a.user), 'email': a.user.email, 'kind': 'Department Admin',
            'since': a.assigned_at.isoformat(), 'removable': True}
           for a in StaffDepartmentAssignment.objects.filter(department=dept, is_active=True, user__is_active=True,
                                                             user__role=RoleType.DEPARTMENT_ADMIN).select_related('user')]
    own = OWN_ADMIN_ROLE.get(dept.code)
    if own:
        out += [{'id': str(u.id), 'name': _name(u), 'email': u.email, 'kind': RoleType(own).label, 'since': None, 'removable': False}
                for u in User.objects.filter(role=own, is_active=True)]
    return out


def _on_duty(today):
    """{department code: {'M': n, 'E': n, ...}} from published rosters for today."""
    out = {}
    for code, shift in RosterShift.objects.filter(day=today, roster__published=True).exclude(code__in=['O', 'L']) \
            .values_list('roster__department__code', 'code'):
        out.setdefault(code, Counter())[shift] += 1
    return out


def _waiting(user):
    try:
        from .approvals import inbox
        return Counter(r['department'] for r in inbox(user)['rows'])
    except Exception:  # noqa: BLE001 — the list still shows without the counts
        return None


def job_catalogue(d):
    from .jobs import LABELS, jobs_for
    return [{'job': j, 'label': LABELS[j], 'roles': list(roles)} for j, roles in jobs_for(d)]


def row(d, today=None, duty=None, waiting=None, people=None, admins=None):
    """`people` / `admins`: precomputed by listing() (one query for everyone instead of three per department)."""
    today = today or timezone.localdate()
    people = staff_of(d.code) if people is None else people
    roles = Counter(RoleType(u.role).label if u.role in RoleType.values else u.role for u in people)
    shifts = (duty or {}).get(d.code)
    head = d.head_user if d.head_user_id and d.head_user.is_active else None
    return {'id': str(d.id), 'code': d.code, 'name': d.name, 'type': d.department_type, 'active': d.is_active,
            # the head is one of the staff posted here; an old typed name shows as not linked until someone is picked
            'head': _name(head) if head else (d.head_of_department or ''), 'head_id': str(head.id) if head else None,
            'head_linked': bool(head),
            'people': [{'id': str(u.id), 'name': _name(u), 'role': RoleType(u.role).label if u.role in RoleType.values else u.role}
                       for u in people],
            'linked_rooms': [r.room_number for r in d.rooms.all()],
            'room': d.room_number or '', 'floor': d.floor_number, 'follow_up_days': d.follow_up_days,
            'admins': admins_of(d) if admins is None else admins, 'staff_count': len(people),
            'staff_by_role': [{'label': k, 'count': v} for k, v in roles.most_common()],
            'on_duty_today': sum(shifts.values()) if shifts else None, 'on_duty_by_shift': dict(shifts) if shifts else {},
            'waiting': (waiting or {}).get(d.code, 0) if waiting is not None else None,
            'workspace': WORKSPACE.get(d.code, '') or (f'/clinic/{d.code}' if d.template else ''),
            'clinic': _clinic(d, people), 'created_at': d.created_at.isoformat(),
            'jobs': job_catalogue(d)}   # doctor-access Phase 3: what a person can be posted here as


def _clinic(d, people):
    if not d.template:
        return None
    from . import clinics
    return clinics.summary(d)


def listing(user):
    today = timezone.localdate()
    duty, waiting = _on_duty(today), _waiting(user)
    depts = list(Department.objects.select_related('head_user').prefetch_related('rooms').order_by('name'))
    # everyone once: same membership rules as staff_of() / admins_of(), grouped in memory
    users = {u.id: u for u in User.objects.filter(is_active=True).exclude(role=RoleType.PATIENT).order_by('first_name', 'last_name')}
    assignments = list(StaffDepartmentAssignment.objects.filter(is_active=True).select_related('department'))
    people_by, admins_by = {}, {}
    for d in depts:
        roles = {r for r, home in ROLE_HOME.items() if home == d.code}
        posted = {a.user_id for a in assignments if a.department_id == d.id}
        people_by[d.id] = [u for u in users.values() if u.role in roles or u.id in posted]
        adm = [{'id': str(a.user_id), 'name': _name(users[a.user_id]), 'email': users[a.user_id].email, 'kind': 'Department Admin',
                'since': a.assigned_at.isoformat(), 'removable': True}
               for a in assignments if a.department_id == d.id and a.user_id in users and users[a.user_id].role == RoleType.DEPARTMENT_ADMIN]
        own = OWN_ADMIN_ROLE.get(d.code)
        if own:
            adm += [{'id': str(u.id), 'name': _name(u), 'email': u.email, 'kind': RoleType(own).label, 'since': None, 'removable': False}
                    for u in users.values() if u.role == own]
        admins_by[d.id] = adm
    rows = [row(d, today, duty, waiting, people_by[d.id], admins_by[d.id]) for d in depts]
    candidates = [{'id': str(u.id), 'name': _name(u), 'email': u.email,
                   'departments': list(u.department_assignments.filter(is_active=True).values_list('department__code', flat=True))}
                  for u in User.objects.filter(role=RoleType.DEPARTMENT_ADMIN, is_active=True).order_by('first_name')]
    return {'departments': rows, 'admin_candidates': candidates, 'types': TYPES}


def _clean(data, creating):
    out = {}
    if creating:
        code = (data.get('code') or '').strip().upper().replace(' ', '_')
        if not code or not code.replace('_', '').isalnum() or len(code) > 30:
            raise ValueError('The code is letters, digits and underscores, up to 30 (e.g. RADIOLOGY).')
        if Department.objects.filter(code=code).exists():
            raise ValueError(f'A department with code {code} already exists.')
        out['code'] = code
    if creating or 'name' in data:
        name = (data.get('name') or '').strip()
        if len(name) < 3:
            raise ValueError('Give the department a name (at least 3 characters).')
        out['name'] = name[:100]
    if creating or 'type' in data:
        t = str(data.get('type') or '').strip().upper()   # gap §30.11 HA5: a blank type is refused, not made Clinical
        if t not in TYPES:
            raise ValueError(f'The type is one of: {", ".join(TYPES)}.')
        out['department_type'] = t
    # the head is picked from the department's staff (set_head), never typed
    for key, field, size in (('room', 'room_number', 50),):
        if key in data:
            out[field] = (data.get(key) or '').strip()[:size] or None
    if 'followUpDays' in data:
        from .clinics import ClinicError, _follow_up_days
        try:
            out['follow_up_days'] = _follow_up_days(data.get('followUpDays'))
        except ClinicError as e:
            raise ValueError(str(e))
    if 'floor' in data:
        try:
            out['floor_number'] = int(data.get('floor') or 0)
        except (TypeError, ValueError):
            raise ValueError('The floor is a number (0 for ground).')
    return out


def create(actor, data):
    """Every department created on screen is a template (OPD-style) department; built-in kinds are never created here."""
    from . import clinics
    return clinics.create(actor, data)


@transaction.atomic
def update(actor, dept_id, data):
    _check(actor)
    d = Department.objects.select_for_update().get(id=dept_id)
    changes = _clean(data, False)
    before = {k: getattr(d, k) for k in changes}
    for k, v in changes.items():
        setattr(d, k, v)
    d.save()
    if data.get('room_id'):   # Phase 7 (G1): a campus room, not typed text
        from .campus import post_room
        post_room(actor, d, data['room_id'])
    if 'head_id' in data:
        set_head(actor, d, data.get('head_id'))
    _audit('DEPARTMENT_UPDATED', d, actor, before={k: str(v) for k, v in before.items()}, after={k: str(v) for k, v in changes.items()})
    return d


def set_head(actor, d, user_id):
    """The head of department is one of the active staff of this department (posted here, or here by their role); none
    clears it. The name is kept in head_of_department too, for the screens that read it."""
    _check(actor)
    before = _name(d.head_user) if d.head_user_id else d.head_of_department
    if not user_id:
        d.head_user, d.head_of_department = None, None
    else:
        u = next((x for x in staff_of(d.code) if str(x.id) == str(user_id)), None)
        if not u:
            raise ValueError(f'The head is picked from the staff of {d.name}. Post them to the department first.')
        d.head_user, d.head_of_department = u, _name(u)[:100]
    d.save(update_fields=['head_user', 'head_of_department', 'updated_at'])
    _audit('DEPARTMENT_HEAD_SET', d, actor, before=before, after=d.head_of_department)


@transaction.atomic
def set_active(actor, dept_id, active, reason):
    _check(actor)
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    d = Department.objects.select_for_update().get(id=dept_id)
    if active:
        from apps.onboarding.gate import module_off_for_department   # client onboarding: an off module stays off
        off = module_off_for_department(d.code)
        if off:
            raise ValueError(f'{off} is not in your plan. Add the module first (Departments › Add module).')
    if not active:
        if d.code in WORKSPACE:
            raise ValueError(f'{d.name} is a working department with its own workspace; it cannot be deactivated here.')
        posted = StaffDepartmentAssignment.objects.filter(department=d, is_active=True).count()
        if posted:
            raise ValueError(f'{posted} staff member(s) are still posted to {d.name}. Move them first.')
    d.is_active = active
    d.save(update_fields=['is_active', 'updated_at'])
    _audit('DEPARTMENT_REACTIVATED' if active else 'DEPARTMENT_DEACTIVATED', d, actor, reason=reason.strip())
    return d


def set_admin(actor, dept_id, user_id, reason=''):
    _check(actor)
    d = Department.objects.get(id=dept_id)
    if not d.is_active:
        raise ValueError(f'{d.name} is inactive.')
    u = User.objects.get(id=user_id, is_active=True)
    if u.role != RoleType.DEPARTMENT_ADMIN:
        raise ValueError(f'{_name(u)} is a {u.get_role_display()}; only a Department Admin login can be named here. '
                         'Change their role in Staff & logins first.')
    return access.assign(u, d.code, actor, reason or f'Department Admin of {d.name}')


def end_admin(actor, dept_id, user_id, reason):
    _check(actor)
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    d = Department.objects.get(id=dept_id)
    u = User.objects.get(id=user_id)
    if not access.end(u, d.code, actor, reason.strip()):
        raise ValueError(f'{_name(u)} is not the admin of {d.name}.')
