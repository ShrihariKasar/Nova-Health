"""Staff & roster, shared by every department admin (Billing, Accounts, Inventory; Lab and Pharmacy keep their own for
now). One department at a time: its staff and their credentials, the weekly duty roster (draft → published), shift
coverage against the department's minimum, and leave / shift-swap requests decided by the department's manager.

Who belongs to a department: the roles that work there, plus anyone the server has assigned to it. Who manages it: that
department's Department Admin (assigned), its senior roles (below), or a Hospital Admin. Nobody decides their own
request. Every change is written to the audit log."""
from datetime import date, timedelta
from decimal import Decimal

from django.db import models, transaction
from django.db.models import Case, F, Q, When
from django.utils import timezone

from apps.accounts.models import RoleType, User

from .access import scoped_role
from .models import (Department, DutyRoster, JoiningSource, RosterShift, ShiftCode, StaffCredential, StaffDepartmentAssignment,
                     StaffJoiningRequest, StaffLeaveRequest, StaffProfile, StaffRequestStatus)

STAFF_ROLES = {
    'BILLING': {RoleType.CASHIER, RoleType.BILLING_SUPERVISOR, RoleType.BILLING_MANAGER, RoleType.BILLING_ADMIN,
                RoleType.INSURANCE_COORDINATOR},
    'ACCOUNTS': {RoleType.ACCOUNTS_EXECUTIVE, RoleType.ACCOUNTS_SUPERVISOR, RoleType.ACCOUNTS_MANAGER, RoleType.FINANCE_CONTROLLER,
                 RoleType.FINANCE_MANAGER, RoleType.CFO},
    'INVENTORY': {RoleType.INVENTORY_MANAGER, RoleType.STOREKEEPER, RoleType.PROCUREMENT_OFFICER, RoleType.STOCK_CONTROLLER},
    # hospital-admin plan phase 4: staff lists and new joiners (their own rosters and schedules stay in their workspaces)
    'OPD': {RoleType.DOCTOR, RoleType.DOCTOR_ASSISTANT, RoleType.NURSE},
    'LAB': {RoleType.LAB_TECH, RoleType.PATHOLOGIST},
    'RADIOLOGY': {RoleType.RADIOLOGIST, RoleType.RADIOGRAPHER, RoleType.RADIOLOGY_FRONT_DESK},
    'PHARMACY': {RoleType.PHARMACIST},
    'RECEPTION': {RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR},
}
MANAGER_ROLES = {
    'BILLING': {RoleType.BILLING_ADMIN, RoleType.BILLING_MANAGER},
    'ACCOUNTS': {RoleType.FINANCE_CONTROLLER, RoleType.CFO, RoleType.ACCOUNTS_MANAGER},
    'INVENTORY': set(),
    'OPD': set(), 'LAB': set(), 'RADIOLOGY': set(), 'PHARMACY': set(), 'RECEPTION': set(),
}
# provisional (plan §19): the shifts each department works and the minimum people per shift each day
SHIFTS = {'BILLING': ['M', 'E', 'N'], 'ACCOUNTS': ['G'], 'INVENTORY': ['M', 'E', 'G'],
          'OPD': ['M', 'E', 'G'], 'LAB': ['M', 'E', 'N'], 'RADIOLOGY': ['M', 'E', 'N'], 'PHARMACY': ['M', 'E', 'N'], 'RECEPTION': ['M', 'E']}
MINIMUM = {'BILLING': {'M': 2, 'E': 2, 'N': 1}, 'ACCOUNTS': {'G': 3}, 'INVENTORY': {'M': 2, 'E': 1},
           'OPD': {'M': 2, 'E': 1}, 'LAB': {'M': 2, 'E': 1, 'N': 1}, 'RADIOLOGY': {'M': 2, 'E': 1, 'N': 1}, 'PHARMACY': {'M': 2, 'E': 1, 'N': 1}, 'RECEPTION': {'M': 2, 'E': 1}}
DEPARTMENTS = set(STAFF_ROLES)


def _shifts(code):
    """The shifts a department works: its built-in ones plus any the hospital added for it (client onboarding, Hospital
    profile / HR shifts). On a copy without added shifts this is exactly SHIFTS[code]."""
    try:
        from apps.onboarding.shifts import added_for_department
        extra = added_for_department(code)
    except Exception:   # onboarding not installed or its tables not ready: the built-in list only
        extra = []
    return SHIFTS[code] + [c for c in extra if c not in SHIFTS[code]]


def _shift_names(code):
    """Names of the shifts added for a department (the built-in ones are named on screen)."""
    extra = [c for c in _shifts(code) if c not in SHIFTS[code]]
    if not extra:
        return {}
    from apps.hr.models import ShiftTiming
    return dict(ShiftTiming.objects.filter(code__in=extra).values_list('code', 'name'))


def _dept(code):
    if code not in DEPARTMENTS:
        raise ValueError(f'Staff & roster is not set up for {code}.')
    names = {'BILLING': ('Patient Billing & Cashier Desk', 'ADMINISTRATIVE'), 'ACCOUNTS': ('Accounts & Financial Governance', 'ADMINISTRATIVE'),
             'INVENTORY': ('Materials Management', 'SUPPORT'), 'OPD': ('Outpatient Department', 'CLINICAL'),
             'LAB': ('Diagnostic Laboratory', 'DIAGNOSTIC'), 'RADIOLOGY': ('Radiology & Imaging', 'DIAGNOSTIC'), 'PHARMACY': ('Pharmacy', 'SUPPORT'),
             'RECEPTION': ('Reception & Front Desk', 'ADMINISTRATIVE')}
    return Department.objects.get_or_create(code=code, defaults={'name': names[code][0], 'department_type': names[code][1]})[0]


def monday(d):
    d = d if isinstance(d, date) else date.fromisoformat(str(d))
    return d - timedelta(days=d.weekday())


def can_manage(user, code):
    if not user or not getattr(user, 'is_authenticated', False) or not user.is_active:
        return False
    if user.is_superuser or user.role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN):
        return True
    return scoped_role(user, code) == RoleType.DEPARTMENT_ADMIN or user.role in MANAGER_ROLES.get(code, set())


def _check_manager(user, code):
    if not can_manage(user, code):
        raise PermissionError(f'Only the {code} department admin or a Hospital Admin manages its staff and roster.')


def _audit(action, entity, entity_id, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name=entity, entity_id=str(entity_id), performed_by=actor, details=details)


def staff_of(code):
    assigned = StaffDepartmentAssignment.objects.filter(department__code=code, is_active=True).values_list('user_id', flat=True)
    return list(User.objects.filter(is_active=True).filter(Q(role__in=STAFF_ROLES[code]) | Q(id__in=list(assigned)))
                .exclude(role=RoleType.PATIENT).order_by('first_name', 'last_name'))


def _member(code, user_id):
    u = next((s for s in staff_of(code) if str(s.id) == str(user_id)), None)
    if not u:
        raise ValueError('That person is not on this department\'s staff.')
    return u


# ---------------------------------------------------------------- reading

def overview(code, week=None):
    """Everything the department's Staff & roster sections show for one week."""
    dept = _dept(code)
    week = monday(week or timezone.localdate())
    days = [week + timedelta(days=i) for i in range(7)]
    today = timezone.localdate()
    people = staff_of(code)
    roster = DutyRoster.objects.filter(department=dept, week_start=week).first()
    cells = {}
    if roster:
        for s in roster.shifts.all():
            cells.setdefault(str(s.user_id), {})[s.day.isoformat()] = s.code
    gaps = []
    for d in days:
        for code_, need in MINIMUM[code].items():
            have = sum(1 for p in people if cells.get(str(p.id), {}).get(d.isoformat()) == code_)
            if have < need:
                gaps.append({'day': d.isoformat(), 'shift': code_, 'need': need, 'have': have})
    creds = {}
    for c in StaffCredential.objects.filter(user__in=people, is_active=True).order_by('expires_on'):
        creds.setdefault(str(c.user_id), []).append({
            'id': str(c.id), 'kind': c.kind, 'number': c.number, 'expires_on': c.expires_on.isoformat() if c.expires_on else None,
            'days_left': (c.expires_on - today).days if c.expires_on else None})
    leave = StaffLeaveRequest.objects.filter(department=dept).select_related('user', 'swap_with', 'decided_by')[:200]
    profiles = {sp.user_id: sp for sp in StaffProfile.objects.filter(user__in=people)}
    posted = set(StaffDepartmentAssignment.objects.filter(department=dept, is_active=True).values_list('user_id', flat=True))
    nxt = {}
    for sh in RosterShift.objects.filter(roster__department=dept, user__in=people, day__gte=today, day__lte=today + timedelta(days=6)).order_by('day'):
        nxt.setdefault(str(sh.user_id), []).append({'day': sh.day.isoformat(), 'code': sh.code})
    on_leave_today = set(StaffLeaveRequest.objects.filter(department=dept, kind='LEAVE', status=StaffRequestStatus.APPROVED,
                                                          start__lte=today, end__gte=today).values_list('user_id', flat=True))
    name = lambda u: (u.get_full_name() or u.username) if u else None  # noqa: E731
    return {
        'department': code, 'department_name': dept.name, 'week_start': week.isoformat(), 'days': [d.isoformat() for d in days],
        'shifts': _shifts(code), 'shift_names': _shift_names(code), 'minimum': MINIMUM[code],
        'published': bool(roster and roster.published), 'published_by': name(roster.published_by) if roster else None,
        'published_at': roster.published_at if roster else None,
        'staff': [{'id': str(p.id), 'name': name(p), 'email': p.email, 'role': p.role, 'role_label': p.get_role_display(),
                   'last_login': p.last_login, 'today': cells.get(str(p.id), {}).get(today.isoformat()) if week <= today < week + timedelta(days=7) else None,
                   'credentials': creds.get(str(p.id), []), **profile_of(p, profiles.get(p.id), p.id in on_leave_today),
                   'next7': nxt.get(str(p.id), []), 'posted': p.id in posted} for p in people],
        'cells': cells, 'gaps': gaps,
        'joining': [joining_row(j) for j in StaffJoiningRequest.objects.filter(department=dept).select_related('department', 'raised_by', 'decided_by')[:100]],
        'requestable_roles': [{'role': r, 'label': RoleType(r).label} for r in REQUESTABLE_ROLES.get(code, [])],
        'requests': [{'id': str(r.id), 'user_id': str(r.user_id), 'user': name(r.user), 'kind': r.kind, 'start': r.start.isoformat(),
                      'end': r.end.isoformat(), 'swap_with': name(r.swap_with), 'reason': r.reason, 'status': r.status,
                      'raised_at': r.raised_at, 'decided_by': name(r.decided_by), 'decided_at': r.decided_at, 'decision_note': r.decision_note}
                     for r in leave],
    }


# ---------------------------------------------------------------- roster

def _roster(dept, week, create=True):
    week = monday(week)
    if create:
        return DutyRoster.objects.get_or_create(department=dept, week_start=week)[0]
    return DutyRoster.objects.filter(department=dept, week_start=week).first()


@transaction.atomic
def set_shift(actor, code, staff_id, day, shift):
    """Put one person on one shift for one day. A change to a published roster returns it to draft (re-publish)."""
    _check_manager(actor, code)
    dept = _dept(code)
    day = date.fromisoformat(str(day))
    allowed = set(_shifts(code)) | {ShiftCode.OFF, ShiftCode.LEAVE}
    if shift not in allowed:
        raise ValueError(f'{code} works shifts {", ".join(sorted(allowed))}.')
    person = _member(code, staff_id)
    roster = DutyRoster.objects.select_for_update().get(pk=_roster(dept, day).pk)
    RosterShift.objects.update_or_create(roster=roster, user=person, day=day, defaults={'code': shift, 'set_by': actor})
    if roster.published:
        roster.published, roster.published_by, roster.published_at = False, None, None
        roster.save(update_fields=['published', 'published_by', 'published_at'])
    _audit('ROSTER_SHIFT_SET', 'DutyRoster', roster.id, actor, department=code, staff=str(person.id), day=str(day), shift=shift)
    return roster


@transaction.atomic
def publish(actor, code, week):
    _check_manager(actor, code)
    roster = _roster(_dept(code), week)
    if not roster.shifts.exists():
        raise ValueError('The roster is empty: put people on shifts before publishing.')
    roster.published, roster.published_by, roster.published_at = True, actor, timezone.now()
    roster.save(update_fields=['published', 'published_by', 'published_at'])
    gaps = overview(code, roster.week_start)['gaps']
    _audit('ROSTER_PUBLISHED', 'DutyRoster', roster.id, actor, department=code, week=str(roster.week_start), gaps=len(gaps))
    return roster, gaps


@transaction.atomic
def copy_previous(actor, code, week):
    """Start a week from the one before it (only into an empty week)."""
    _check_manager(actor, code)
    dept = _dept(code)
    roster = _roster(dept, week)
    if roster.shifts.exists():
        raise ValueError('This week already has shifts; change them one by one.')
    prev = _roster(dept, roster.week_start - timedelta(days=7), create=False)
    if not prev or not prev.shifts.exists():
        raise ValueError('The week before has no roster to copy.')
    members = {p.id for p in staff_of(code)}
    n = 0
    for s in prev.shifts.all():
        if s.user_id in members:
            RosterShift.objects.create(roster=roster, user_id=s.user_id, day=s.day + timedelta(days=7),
                                       code=ShiftCode.OFF if s.code == ShiftCode.LEAVE else s.code, set_by=actor)
            n += 1
    _audit('ROSTER_COPIED', 'DutyRoster', roster.id, actor, department=code, week=str(roster.week_start), shifts=n)
    return roster


# ---------------------------------------------------------------- leave and swaps

@transaction.atomic
def raise_request(actor, code, staff_id, kind, start, end, reason, swap_with=None, leave_type_code=None, document_ref='', is_exception=False):
    """A staff member asks for leave or a swap (or their manager records it for them)."""
    dept = _dept(code)
    person = _member(code, staff_id)
    if actor.id != person.id and not can_manage(actor, code):
        raise PermissionError('Only the person themselves or their department admin can raise this.')
    if kind not in ('LEAVE', 'SWAP'):
        raise ValueError('Leave or shift swap.')
    s, e = date.fromisoformat(str(start)), date.fromisoformat(str(end))
    if e < s:
        raise ValueError('The leave ends before it starts.')
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    other = _member(code, swap_with) if kind == 'SWAP' and swap_with else None
    if kind == 'SWAP' and not other:
        raise ValueError('Choose the colleague to swap with.')

    days = float((e - s).days + 1)
    lt = None
    hr_escalated = False
    escalation_reason = ''

    if kind == 'LEAVE':
        from apps.hr.models import WorkerRecord, LeaveType, LeaveBalance
        from apps.hr.services import get_or_create_leave_balances, calculate_working_days
        days = calculate_working_days(s, e, include_holidays=False)
        if days <= 0:
            days = float((e - s).days + 1)

        if leave_type_code:
            lt = LeaveType.objects.filter(code=leave_type_code).first()
        else:
            lt = LeaveType.objects.filter(code='CASUAL').first()

        w = WorkerRecord.objects.filter(user=person).first()
        if w and lt:
            get_or_create_leave_balances(w, s.year)
            bal = LeaveBalance.objects.select_for_update().filter(worker=w, leave_type=lt, year=s.year).first()
            if bal:
                avail = bal.available
                if days > avail:
                    if not is_exception and lt.is_paid and lt.code != 'UNPAID':
                        raise ValueError(f'Insufficient leave balance. You have {avail:.1f} days available, but requested {days:.1f} days. Submit as a Policy Exception to request HR approval.')
                    is_exception = True
                    hr_escalated = True
                    escalation_reason = f'Policy Exception: requested {days:.1f} days exceeding available balance of {avail:.1f} days.'
                bal.pending = bal.pending + Decimal(str(days))
                bal.save(update_fields=['pending'])

    r = StaffLeaveRequest.objects.create(
        department=dept, user=person, kind=kind, start=s, end=e, swap_with=other,
        reason=reason.strip()[:255], raised_by=actor,
        leave_type=lt, days_count=days, document_ref=document_ref,
        is_policy_exception=is_exception, hr_escalated=hr_escalated, escalation_reason=escalation_reason
    )
    _audit('STAFF_REQUEST_RAISED', 'StaffLeaveRequest', r.id, actor, department=code, staff=str(person.id), kind=kind, start=str(s), end=str(e))
    return r


@transaction.atomic
def decide_request(actor, request_id, approve, note=''):
    r = StaffLeaveRequest.objects.select_for_update().select_related('department', 'user').get(id=request_id)
    code = r.department.code
    from .authority import holds, require
    if r.is_policy_exception or r.hr_escalated or can_manage(r.user, code):     # the department's own admin asked or policy exception: only the escalation authority decides
        require(actor, 'decide_escalated_leave')
    elif not can_manage(actor, code) and not (leave_escalated(r)[0] and holds(actor, 'decide_escalated_leave')):
        _check_manager(actor, code)
    if r.status != StaffRequestStatus.PENDING:
        raise ValueError(f'This request is already {r.get_status_display().lower()}.')
    if actor.id == r.user_id:
        raise PermissionError('You cannot decide your own leave or swap.')
    if not approve and len((note or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    r.status = StaffRequestStatus.APPROVED if approve else StaffRequestStatus.REJECTED
    r.decided_by, r.decided_at, r.decision_note = actor, timezone.now(), (note or '').strip()[:255]
    r.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note'])

    # Phase 3: update leave balance ledger
    if r.leave_type and r.kind == 'LEAVE':
        from apps.hr.models import WorkerRecord, LeaveBalance
        w = WorkerRecord.objects.filter(user=r.user).first()
        if w:
            bal = LeaveBalance.objects.select_for_update().filter(worker=w, leave_type=r.leave_type, year=r.start.year).first()
            if bal:
                bal.pending = max(Decimal('0.0'), bal.pending - r.days_count)
                if approve:
                    bal.used = bal.used + r.days_count
                    bal.save(update_fields=['pending', 'used'])
                else:
                    bal.save(update_fields=['pending'])

    if approve and r.kind == 'LEAVE':  # the approved leave shows on the roster
        d = r.start
        while d <= r.end:
            roster = _roster(r.department, d)
            RosterShift.objects.update_or_create(roster=roster, user=r.user, day=d, defaults={'code': ShiftCode.LEAVE, 'set_by': actor})
            d += timedelta(days=1)
    if approve and r.kind == 'SWAP' and r.swap_with_id:  # the two people exchange shifts on those days
        d = r.start
        while d <= r.end:
            roster = _roster(r.department, d)
            a = RosterShift.objects.filter(roster=roster, user=r.user, day=d).first()
            b = RosterShift.objects.filter(roster=roster, user=r.swap_with, day=d).first()
            ca, cb = (a.code if a else ShiftCode.OFF), (b.code if b else ShiftCode.OFF)
            RosterShift.objects.update_or_create(roster=roster, user=r.user, day=d, defaults={'code': cb, 'set_by': actor})
            RosterShift.objects.update_or_create(roster=roster, user=r.swap_with, day=d, defaults={'code': ca, 'set_by': actor})
            d += timedelta(days=1)
    _audit('STAFF_REQUEST_APPROVED' if approve else 'STAFF_REQUEST_REJECTED', 'StaffLeaveRequest', r.id, actor, department=code, note=note)
    return r


@transaction.atomic
def withdraw_leave(actor, request_id):
    """Withdraws a pending leave request, releasing reserved quota in LeaveBalance."""
    r = StaffLeaveRequest.objects.select_for_update().select_related('department', 'leave_type', 'user').get(id=request_id)
    if actor.id != r.user_id and not can_manage(actor, r.department.code):
        from .authority import holds
        if not holds(actor, 'decide_escalated_leave'):
            raise PermissionError('You can only withdraw your own leave requests.')
    if r.status != StaffRequestStatus.PENDING:
        raise ValueError(f'This request is already {r.get_status_display().lower()}.')
    if r.leave_type and r.kind == 'LEAVE':
        from apps.hr.models import WorkerRecord, LeaveBalance
        w = WorkerRecord.objects.filter(user=r.user).first()
        if w:
            bal = LeaveBalance.objects.select_for_update().filter(worker=w, leave_type=r.leave_type, year=r.start.year).first()
            if bal:
                bal.pending = max(Decimal('0.0'), bal.pending - r.days_count)
                bal.save(update_fields=['pending'])
    r.status = StaffRequestStatus.WITHDRAWN
    r.save(update_fields=['status'])
    _audit('STAFF_REQUEST_WITHDRAWN', 'StaffLeaveRequest', r.id, actor, department=r.department.code)
    return r


# ---------------------------------------------------------------- credentials

@transaction.atomic
def set_credential(actor, code, staff_id, kind, number='', expires_on=None):
    _check_manager(actor, code)
    person = _member(code, staff_id)
    if len((kind or '').strip()) < 3:
        raise ValueError('Name the credential (e.g. GST practitioner, Tally certification, fire safety training).')
    exp = date.fromisoformat(str(expires_on)) if expires_on else None
    c = StaffCredential.objects.create(user=person, kind=kind.strip()[:60], number=(number or '').strip()[:80], expires_on=exp, recorded_by=actor)
    _audit('STAFF_CREDENTIAL_RECORDED', 'StaffCredential', c.id, actor, department=code, staff=str(person.id), kind=c.kind, expires=str(exp))
    return c


@transaction.atomic
def end_credential(actor, code, credential_id):
    _check_manager(actor, code)
    c = StaffCredential.objects.select_for_update().get(id=credential_id, is_active=True)
    _member(code, c.user_id)
    c.is_active = False
    c.save(update_fields=['is_active'])
    _audit('STAFF_CREDENTIAL_ENDED', 'StaffCredential', c.id, actor, department=code)
    return c


# ---------------------------------------------------------------- staff profiles

PROFILE_FIELDS = ['phone', 'email', 'employee_code', 'designation', 'qualification', 'joining_date', 'emergency_contact']


def profile_of(user, sp, leave_today=False):
    """The profile as the screens read it, with its completeness (share of the main fields filled in)."""
    vals = {'phone': user.phone_number or '', 'email': user.email or '', 'employee_code': sp.employee_code if sp else '',
            'designation': sp.designation if sp else '', 'qualification': sp.qualification if sp else '',
            'joining_date': sp.joining_date.isoformat() if sp and sp.joining_date else None,
            'emergency_contact': sp.emergency_contact if sp else ''}
    filled = sum(1 for k in PROFILE_FIELDS if vals.get(k))
    return {**vals, 'registration_no': sp.registration_no if sp else '', 'default_shift': sp.default_shift if sp else '',
            'work_area': sp.work_area if sp else '', 'on_leave': bool((sp and sp.on_leave) or leave_today),
            'profile_pct': round(100 * filled / len(PROFILE_FIELDS)),
            'missing': [k for k in PROFILE_FIELDS if not vals.get(k)]}


@transaction.atomic
def update_profile(actor, code, staff_id, fields):
    """The department admin changes a person's shift, area, status or details (audited, with old and new values)."""
    _check_manager(actor, code)
    person = _member(code, staff_id)
    sp, _ = StaffProfile.objects.select_for_update().get_or_create(user=person)
    before = profile_of(person, sp)
    allowed_shift = set(_shifts(code)) | {''}
    if 'default_shift' in fields and fields['default_shift'] not in allowed_shift:
        raise ValueError(f'{code} works shifts {", ".join(_shifts(code))}.')
    for k in ('employee_code', 'designation', 'qualification', 'registration_no', 'emergency_contact', 'default_shift', 'work_area'):
        if k in fields:
            setattr(sp, k, (fields[k] or '').strip()[:150])
    if 'joining_date' in fields:
        sp.joining_date = date.fromisoformat(str(fields['joining_date'])) if fields['joining_date'] else None
    if 'on_leave' in fields:
        sp.on_leave = bool(fields['on_leave'])
    if 'phone' in fields:
        person.phone_number = (fields['phone'] or '').strip()[:20] or None
        person.save(update_fields=['phone_number'])
    sp.updated_by = actor
    sp.save()
    after = profile_of(person, sp)
    changed = {k: [before.get(k), after.get(k)] for k in after if before.get(k) != after.get(k) and k not in ('profile_pct', 'missing')}
    _audit('STAFF_PROFILE_UPDATED', 'StaffProfile', person.id, actor, department=code, changed=changed)
    return sp


# ---------------------------------------------------------------- adding staff to a department (like OPD's "Add doctor")

def candidates(code):
    """Active hospital staff who are not yet in this department (new joiners are created by HR / Hospital Admin first)."""
    _dept(code)
    members = {u.id for u in staff_of(code)}
    return [{'id': str(u.id), 'name': u.get_full_name() or u.username, 'email': u.email, 'role': u.role, 'role_label': u.get_role_display()}
            for u in User.objects.filter(is_active=True).exclude(role=RoleType.PATIENT).exclude(id__in=members).order_by('first_name', 'last_name')]


@transaction.atomic
def add_staff(actor, code, user_id, fields=None):
    """Post an existing hospital staff member to the department, with their working details. A department admin cannot
    post another Department Admin (that would grant admin powers): only a Hospital Admin can."""
    _check_manager(actor, code)
    dept = _dept(code)
    u = User.objects.filter(id=user_id, is_active=True).exclude(role=RoleType.PATIENT).first()
    if not u:
        raise ValueError('Choose an active hospital staff member.')
    if any(s.id == u.id for s in staff_of(code)):
        raise ValueError(f'{u.get_full_name() or u.username} already works in this department.')
    hospital_admin = actor.is_superuser or actor.role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN)
    if u.role in (RoleType.DEPARTMENT_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN) and not hospital_admin:
        raise PermissionError('Only a Hospital Admin can post an administrator to a department.')
    if not hospital_admin:
        # doctor-access Phase 5 (decided 6 Nov 2026): a department admin asks; the Hospital Admin approves the posting
        from .access_requests import RequestError, raise_request
        try:
            raise_request(actor, {'kind': 'ASSIGN', 'userId': str(u.id), 'department': code, 'job': (fields or {}).get('job'),
                                  'reason': (fields or {}).get('reason') or f'Asked for by the {code} department admin'},
                          department_manager=True)
        except RequestError as e:
            raise ValueError(str(e))
        u.posting_requested = True
        return u
    from . import clinics, jobs
    job = jobs.resolve(u, dept, (fields or {}).get('job'))
    clinics.check_posting(u, dept, job)
    a = StaffDepartmentAssignment.objects.create(user=u, department=dept, assigned_by=actor, job=job,
                                                 reason=f'Added to {code} staff by the Hospital Admin')
    _audit('STAFF_ADDED_TO_DEPARTMENT', 'StaffDepartmentAssignment', a.id, actor, department=code, staff=str(u.id), job=job)
    clinics.on_posted(u, dept)
    if fields:
        update_profile(actor, code, u.id, {k: v for k, v in fields.items() if k not in ('job', 'reason')})
    return u


@transaction.atomic
def remove_staff(actor, code, user_id, reason):
    """Take someone off the department's staff (their login and history stay). People who belong by their role (e.g. a
    Cashier in Billing) are moved by HR changing their role, not here."""
    _check_manager(actor, code)
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    a = StaffDepartmentAssignment.objects.select_for_update().filter(user_id=user_id, department__code=code, is_active=True).first()
    if not a:
        raise ValueError('This person belongs to the department by their role; HR changes their role to move them.')
    if a.user_id == actor.id:
        raise PermissionError('You cannot remove yourself.')
    a.is_active, a.ended_by, a.ended_at = False, actor, timezone.now()
    a.save(update_fields=['is_active', 'ended_by', 'ended_at'])
    _audit('STAFF_REMOVED_FROM_DEPARTMENT', 'StaffDepartmentAssignment', a.id, actor, department=code, staff=str(user_id), reason=reason.strip())
    from . import clinics
    clinics.on_unposted(a.user, a.department)   # a doctor leaves that clinic too (doctor-access Phase 3B)
    return a


# ---------------------------------------------------------------- new joiners: the department asks, the Hospital Admin approves

# the roles a department admin may request for a new joiner: their own department's working roles, never an admin role
REQUESTABLE_ROLES = {
    'BILLING': [RoleType.CASHIER, RoleType.BILLING_SUPERVISOR, RoleType.INSURANCE_COORDINATOR],
    'ACCOUNTS': [RoleType.ACCOUNTS_EXECUTIVE, RoleType.ACCOUNTS_SUPERVISOR, RoleType.ACCOUNTS_MANAGER],
    'INVENTORY': [RoleType.STOREKEEPER, RoleType.PROCUREMENT_OFFICER, RoleType.STOCK_CONTROLLER],
    'OPD': [RoleType.DOCTOR, RoleType.NURSE, RoleType.DOCTOR_ASSISTANT],
    'LAB': [RoleType.LAB_TECH, RoleType.PATHOLOGIST],
    'RADIOLOGY': [RoleType.RADIOLOGIST, RoleType.RADIOGRAPHER, RoleType.RADIOLOGY_FRONT_DESK],
    'PHARMACY': [RoleType.PHARMACIST],
    'RECEPTION': [RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR],
}
JOINING_FIELDS = ('designation', 'employee_code', 'default_shift', 'work_area', 'qualification', 'emergency_contact', 'note',
                  'license_number', 'specialty')


def _is_hospital_admin(user):
    """Holds the new-joiner authority (the Hospital Admin until HR exists: organization/authority.py)."""
    from .authority import holds
    return holds(user, 'approve_new_joiner')


LEAVE_WAIT_HOURS = 48  # provisional: a leave request undecided this long can be decided by the escalation authority


def leave_escalated(r):
    """(escalated, why): the requester runs the department, it's a policy exception, or it waited too long."""
    if getattr(r, 'is_policy_exception', False) or getattr(r, 'hr_escalated', False):
        return True, getattr(r, 'escalation_reason', '') or 'Policy Exception / Exceeds Quota'
    if can_manage(r.user, r.department.code):
        return True, 'The department admin asked for it themselves'
    if r.raised_at < timezone.now() - timedelta(hours=LEAVE_WAIT_HOURS):
        return True, 'Waiting over 2 days'
    return False, ''


def _name(u):
    return (u.get_full_name() or u.username) if u else None


SELF_ASKED = 'Asked by themselves'


def joining_row(j):
    """One joining request for the screens. A self-asked one (source SELF) has no department or raiser yet."""
    dept = j.department
    return {'id': str(j.id), 'source': j.source, 'department': dept.code if dept else None, 'department_name': dept.name if dept else None,
            'name': f'{j.first_name} {j.last_name}'.strip(), 'first_name': j.first_name, 'last_name': j.last_name, 'email': j.email,
            'phone': j.phone, 'role': j.role, 'role_label': RoleType(j.role).label if j.role in RoleType.values else j.role,
            'designation': j.designation, 'employee_code': j.employee_code, 'joining_date': j.joining_date.isoformat() if j.joining_date else None,
            'default_shift': j.default_shift, 'work_area': j.work_area, 'qualification': j.qualification, 'emergency_contact': j.emergency_contact,
            'license_number': j.license_number, 'specialty': j.specialty, 'note': j.note, 'status': j.status, 'raised_by': _name(j.raised_by) if j.raised_by_id else SELF_ASKED, 'raised_at': j.raised_at, 'decided_by': _name(j.decided_by),
            'decided_at': j.decided_at, 'decision_note': j.decision_note, 'created_user_id': str(j.created_user_id) if j.created_user_id else None,
            'self_roles': _self_roles() if j.source == JoiningSource.SELF and j.status == StaffRequestStatus.PENDING else []}


def _self_roles():
    """What the approver may choose for a self-asked request: each open department that takes new joiners, with the roles
    it may ask for (the same REQUESTABLE_ROLES _choose_for_self accepts, Step 19 S1)."""
    open_ = dict(Department.objects.filter(code__in=list(REQUESTABLE_ROLES), is_active=True).values_list('code', 'name'))
    return [{'department': code, 'department_name': open_[code], 'roles': [{'role': r, 'label': RoleType(r).label} for r in roles]}
            for code, roles in REQUESTABLE_ROLES.items() if code in open_]


@transaction.atomic
def raise_joining(actor, code, data):
    """The department admin asks for a new joiner. Nothing is created until the Hospital Admin approves."""
    _check_manager(actor, code)
    dept = _dept(code)
    first = (data.get('first_name') or '').strip()
    email = (data.get('email') or '').strip().lower()
    role = data.get('role') or ''
    if not first or not email or '@' not in email:
        raise ValueError('First name and a valid email are required.')
    if role not in REQUESTABLE_ROLES.get(code, []):
        raise ValueError(f'{code} can request: {", ".join(RoleType(r).label for r in REQUESTABLE_ROLES[code])}.')
    if User.objects.filter(email__iexact=email).exists():
        raise ValueError('A login with this email already exists: use "Add existing staff" to post them here.')
    if StaffJoiningRequest.objects.filter(email__iexact=email, status=StaffRequestStatus.PENDING).exists():
        raise ValueError('A joining request for this email is already waiting.')
    if role == RoleType.DOCTOR and not (data.get('license_number') or '').strip():
        raise ValueError("A doctor needs their medical licence number (it goes on their login and prescriptions).")
    shift = data.get('default_shift') or ''
    if shift and shift not in _shifts(code):
        raise ValueError(f'{code} works shifts {", ".join(_shifts(code))}.')
    jd = data.get('joining_date')
    j = StaffJoiningRequest.objects.create(
        department=dept, first_name=first[:80], last_name=(data.get('last_name') or '').strip()[:80], email=email[:150],
        phone=(data.get('phone') or '').strip()[:20], role=role, joining_date=date.fromisoformat(str(jd)) if jd else None,
        raised_by=actor, **{k: (data.get(k) or '').strip()[:StaffJoiningRequest._meta.get_field(k).max_length] for k in JOINING_FIELDS})
    _audit('STAFF_JOINING_REQUESTED', 'StaffJoiningRequest', j.id, actor, department=code, email=email, role=role)
    return j


def can_decide_joining(actor, j):
    """Whether this person may approve or reject this joining request (same rules as decide_joining), so screens
    show the buttons only to them."""
    from . import authority
    if j.status != StaffRequestStatus.PENDING or j.raised_by_id == actor.id:
        return False
    return bool(authority.holds(actor, 'approve_new_joiner') or _is_hospital_admin(actor))


# roles a self-asked joiner can never be given (the Hospital Admin screen does not offer them either)
SELF_NEVER = {RoleType.PATIENT, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN}


def _choose_for_self(j, department_code, role, license_number=''):
    """Put the approver's choice of department and role on a self-asked request, before it is approved. Only a role the
    department itself may ask for (REQUESTABLE_ROLES), so a request from the public form never becomes a finance, HR or
    admin login (Step 19 S1); a doctor also needs the licence number the approver gives (Step 19 B2)."""
    code, role = str(department_code or '').strip().upper(), str(role or '').strip()
    if not code or not role:
        raise ValueError('Choose the department and role first.')
    dept = Department.objects.filter(code=code, is_active=True).first()
    if dept is None:
        raise ValueError('Choose a department that is open.')
    if role not in RoleType.values or role in SELF_NEVER:
        raise ValueError('Choose a staff role.')
    if role not in REQUESTABLE_ROLES.get(code, []):
        raise ValueError('Choose a role this department takes.')
    licence = str(license_number or '').strip()[:80]
    if role == RoleType.DOCTOR and not licence:
        raise ValueError('A doctor needs a medical licence number.')
    j.department, j.role = dept, role
    fields = ['department', 'role']
    if licence:
        j.license_number = licence
        fields.append('license_number')
    j.save(update_fields=fields)


@transaction.atomic
def decide_joining(actor, request_id, approve, note='', initiate_onboarding=False, department_code=None, role=None,
                   license_number=None):
    """The Hospital Admin or HR Admin approves (creating the login, posting them, carrying details over) or rejects.
    If initiate_onboarding=True, user login is kept inactive until onboarding is completed by HR.
    A self-asked request (source SELF) is approved only with the department and role chosen here (gap doc 27.1 S7);
    a department's request keeps its own and ignores these."""
    from . import authority
    if not authority.holds(actor, 'approve_new_joiner') and not _is_hospital_admin(actor):
        raise PermissionError("Only Hospital Admin or HR Admin approves a new joiner's login.")
    j = StaffJoiningRequest.objects.select_for_update().select_related('department', 'raised_by').get(id=request_id)
    if j.status != StaffRequestStatus.PENDING:
        raise ValueError(f'This request is already {j.get_status_display().lower()}.')
    if j.raised_by_id == actor.id:
        raise PermissionError('You raised this request, so another authorized person must approve it.')
    if not approve and len((note or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    if approve and j.source == JoiningSource.SELF:
        _choose_for_self(j, department_code, role, license_number)
    temp = None
    if approve:
        from .access import assign
        from .staff_admin import StaffError, create
        try:
            _, temp = create({'firstName': j.first_name, 'lastName': j.last_name, 'email': j.email, 'role': j.role, 'phone': j.phone,
                              'licenseNumber': j.license_number, 'qualification': j.qualification, 'specialty': j.specialty}, actor)
        except StaffError as e:
            raise ValueError(str(e))
        u = User.objects.get(email__iexact=j.email)
        assign(u, j.department.code, actor, f'New joiner requested by {_name(j.raised_by) if j.raised_by_id else SELF_ASKED.lower()}', new_joiner=True)
        StaffProfile.objects.update_or_create(user=u, defaults={
            'employee_code': j.employee_code, 'designation': j.designation, 'qualification': j.qualification,
            'joining_date': j.joining_date, 'emergency_contact': j.emergency_contact, 'default_shift': j.default_shift,
            'work_area': j.work_area, 'updated_by': actor})
        j.created_user = u

        # HR Phase 2: sync worker record and initiate onboarding checklist
        from apps.hr.models import EngagementType, OnboardingStatus, WorkerRecord
        from apps.hr.services import create_default_onboarding_tasks
        w = WorkerRecord.objects.filter(user=u).first()
        if w:
            w.employee_code = j.employee_code
            w.designation = j.designation
            w.qualification = j.qualification
            w.joining_date = j.joining_date
            w.emergency_contact = j.emergency_contact
            w.engagement_type = EngagementType.PERMANENT
            w.primary_department = j.department
            w.onboarding_status = OnboardingStatus.IN_PROGRESS
            w.save(update_fields=['employee_code', 'designation', 'qualification', 'joining_date',
                                  'emergency_contact', 'engagement_type', 'primary_department', 'onboarding_status'])
            create_default_onboarding_tasks(w, j.role, actor)

        if initiate_onboarding:
            u.is_active = False
            u.save(update_fields=['is_active'])
            temp = None

    j.status = StaffRequestStatus.APPROVED if approve else StaffRequestStatus.REJECTED
    j.decided_by, j.decided_at, j.decision_note = actor, timezone.now(), (note or '').strip()[:255]
    j.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note', 'created_user'])
    _audit('STAFF_JOINING_APPROVED' if approve else 'STAFF_JOINING_REJECTED', 'StaffJoiningRequest', j.id, actor,
           department=j.department.code if j.department_id else None, email=j.email, role=j.role, note=note, source=j.source)
    return j, temp


@transaction.atomic
def withdraw_joining(actor, request_id):
    j = StaffJoiningRequest.objects.select_for_update().select_related('department').get(id=request_id)
    if j.department_id is None:
        raise PermissionError('They asked for access themselves: the Hospital Admin approves or rejects it.')
    _check_manager(actor, j.department.code)
    if j.status != StaffRequestStatus.PENDING:
        raise ValueError(f'This request is already {j.get_status_display().lower()}.')
    j.status = StaffRequestStatus.WITHDRAWN
    j.save(update_fields=['status'])
    _audit('STAFF_JOINING_WITHDRAWN', 'StaffJoiningRequest', j.id, actor, department=j.department.code)
    return j
