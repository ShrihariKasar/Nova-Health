"""Template departments (hospital-workflow-test-plan §12 M0-B; decided 5 Nov 2026).

The Hospital Admin creates new departments from ONE model, the OPD-style clinical service: a patient is registered at
the front desk, gets a token for one of the department's doctors, the nurse records vitals, the doctor consults,
orders tests and prescribes, the bill goes to the cashier, medicines to the pharmacy. All of that is the OPD engine,
scoped to the department's own doctors; this module adds only what is particular to a department:

  * renamed copies of the template roles (no brand-new roles: that is a later phase);
  * surgical or non-surgical: a surgical department's doctors can be chosen as surgeons and request OT time;
  * its own services, which stay PENDING until Billing approves the price (approval creates the Billing tariff),
    and only approved services can be charged;
  * a card on the login screen and a workspace for its admin.

Departments with their own safety rules (IPD, OT, Emergency, Lab, Radiology, Pharmacy, Inventory, Billing, Accounts,
HR, Reception) are built in and never created here. Only the Hospital Admin creates or changes a template department.
"""
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from . import access
from .models import Department, DepartmentService, DoctorClinic, StaffDepartmentAssignment

CLINIC = 'CLINIC'
# Template roles, in screen order, with the label a new department starts with
TEMPLATE_ROLES = [
    (RoleType.DEPARTMENT_ADMIN, 'Department Admin'),
    (RoleType.DOCTOR, 'Doctor'),
    (RoleType.SURGEON, 'Surgeon'),            # surgical departments only
    (RoleType.NURSE, 'Nurse'),
    (RoleType.DOCTOR_ASSISTANT, 'Doctor Assistant'),
    (RoleType.RECEPTIONIST, 'Front Desk'),
]
DOCTOR_ROLES = (RoleType.DOCTOR, RoleType.SURGEON)
# Roles the Hospital Admin may switch off (11 Nov 2026). The admin and the doctor are always on (the OPD workflow needs
# them); the surgeon follows the surgical switch.
OPTIONAL_ROLES = (RoleType.NURSE, RoleType.DOCTOR_ASSISTANT, RoleType.RECEPTIONIST)
# Codes the built-in departments use (and close variants): never created from the template
BUILT_IN = {'OPD', 'IPD', 'IPD_WARD', 'ICU', 'SURGERY', 'OT', 'EMERGENCY', 'ED', 'ER', 'LAB', 'LABORATORY', 'PATHOLOGY',
            'RADIOLOGY', 'PHARMACY', 'INVENTORY', 'STORE', 'STORES', 'BILLING', 'ACCOUNTS', 'FINANCE', 'HR', 'RECEPTION',
            'ADMIN', 'ADMINISTRATION'}
SERVICE_DECIDERS = (RoleType.BILLING_ADMIN, RoleType.BILLING_MANAGER)


class ClinicError(ValueError):
    pass


def _audit(action, obj, actor, **details):
    AuditLog.objects.create(action=action, entity_name=type(obj).__name__, entity_id=str(obj.id), performed_by=actor,
                            details=details)


def _hospital_admin(actor):
    if not (actor and actor.is_active and actor.role == RoleType.HOSPITAL_ADMIN):
        raise PermissionError('Only the Hospital Admin creates or changes departments.')


def is_clinic(dept):
    return bool(dept) and dept.template == CLINIC


def clinic_codes():
    return set(Department.objects.filter(template=CLINIC).values_list('code', flat=True))


def allowed_roles(dept):
    off = set(dept.roles_off or [])
    return [r for r, _ in TEMPLATE_ROLES if (r != RoleType.SURGEON or dept.is_surgical) and r not in off]


def _clean_roles_off(raw):
    off = []
    for role in raw or []:
        if role not in OPTIONAL_ROLES:
            raise ClinicError(f'{role} cannot be switched off. The Department Admin and the Doctor are always part of the department.')
        if role not in off:
            off.append(role)
    return off


def _check_roles_off(dept, new_off):
    """A role is switched off only when nobody holds it here: their postings are ended first (their login and history stay)."""
    default = dict(TEMPLATE_ROLES)
    for role in new_off:
        if role in (dept.roles_off or []):
            continue
        holders = [a.user.get_full_name() or a.user.username for a in _posted(dept).filter(user__role=role).select_related('user')]
        if holders:
            label = (dept.role_labels or {}).get(role) or default[role]
            raise ClinicError(f'{len(holders)} {label} still posted here: {", ".join(holders)}. End their posting first.')


def labels(dept):
    """{role: label} for every role the department uses, with the admin's renames applied."""
    given = dept.role_labels or {}
    return {r: (given.get(r) or default) for r, default in TEMPLATE_ROLES if r in allowed_roles(dept)}


def _clean_labels(dept, raw):
    out = {}
    for role, value in (raw or {}).items():
        if role not in dict(TEMPLATE_ROLES):
            raise ClinicError(f'{role} is not a template role. New departments use renamed copies of the template roles only.')
        text = str(value or '').strip()
        if text:
            if len(text) > 40:
                raise ClinicError('A role name is at most 40 characters.')
            out[role] = text
    return out


def _follow_up_days(v):
    try:
        n = int(v)
    except (TypeError, ValueError):
        raise ClinicError('The follow-up window is a number of days.')
    if not 1 <= n <= 365:
        raise ClinicError('The follow-up window is between 1 and 365 days.')
    return n


def _price(v):
    try:
        p = Decimal(str(v)).quantize(Decimal('0.01'))
    except (InvalidOperation, TypeError, ValueError):
        raise ClinicError('The price must be a number.')
    if p <= 0:
        raise ClinicError('The price must be more than zero.')
    return p


# ---------------------------------------------------------------- create and change (Hospital Admin only)

@transaction.atomic
def create(actor, data):
    _hospital_admin(actor)
    code = str(data.get('code') or '').strip().upper().replace(' ', '_').replace('-', '_')
    if not code or not code.replace('_', '').isalnum() or len(code) > 30:
        raise ClinicError('The code is letters, digits and underscores, up to 30 (e.g. ENT).')
    if code in BUILT_IN:
        raise ClinicError(f'{code} is a built-in department with its own workflow; it cannot be created from the template.')
    if Department.objects.filter(code=code).exists():
        raise ClinicError(f'A department with code {code} already exists.')
    name = str(data.get('name') or '').strip()
    if len(name) < 3:
        raise ClinicError('Give the department a name (at least 3 characters).')
    if Department.objects.filter(name__iexact=name).exists():
        raise ClinicError(f'A department called {name} already exists.')
    try:
        floor = int(data.get('floor') or 0)
    except (TypeError, ValueError):
        raise ClinicError('The floor is a number (0 for ground).')
    # the head is not typed here: it is picked later from the staff posted to the department (departments_admin.set_head)
    d = Department(code=code, name=name[:100], department_type='CLINICAL', template=CLINIC, is_surgical=bool(data.get('surgical')),
                   room_number=str(data.get('room') or '').strip()[:50] or None, floor_number=floor,
                   description=str(data.get('description') or '').strip()[:255])
    d.role_labels = _clean_labels(d, data.get('roleLabels'))
    d.roles_off = _clean_roles_off(data.get('rolesOff'))
    d.follow_up_days = _follow_up_days(data.get('followUpDays', 15))
    d.save()
    if data.get('room_id'):   # Phase 7 (G1): a campus room, not typed text
        from .campus import post_room
        try:
            post_room(actor, d, data['room_id'])
        except ValueError as e:
            raise ClinicError(str(e))
    _audit('DEPARTMENT_CREATED', d, actor, code=d.code, name=d.name, template=CLINIC, surgical=d.is_surgical, roles=labels(d))
    if data.get('consultationFee') not in (None, ''):
        propose_service(actor, d.code, {'code': consult_code(d), 'name': f'{d.name} consultation', 'price': data['consultationFee']})
    for key, kind in (('followUpFee', 'FOLLOWUP'), ('triageFee', 'TRIAGE')):
        if data.get(key) not in (None, ''):
            propose_service(actor, d.code, {'code': f'{d.code}-{kind}', 'name': f'{d.name} {FEE_KINDS[kind]}', 'price': data[key]})
    for s in data.get('services') or []:
        propose_service(actor, d.code, s)
    return d


def consult_code(dept):
    return f'{dept.code}-CONSULT'


# The department's own OPD prices (12 Nov 2026), each a service Billing approves: CONSULT, FOLLOWUP, TRIAGE
FEE_KINDS = {'CONSULT': 'consultation', 'FOLLOWUP': 'follow-up consultation', 'TRIAGE': 'triage & vitals'}


def fees(dept):
    """{CONSULT|FOLLOWUP|TRIAGE: {price, status} or None}: the department's own OPD prices and where each stands."""
    rows = {s.code: s for s in DepartmentService.objects.filter(department=dept, code__in=[f'{dept.code}-{k}' for k in FEE_KINDS])}
    return {k: ({'price': str(rows[f'{dept.code}-{k}'].price), 'status': rows[f'{dept.code}-{k}'].status}
                if f'{dept.code}-{k}' in rows else None) for k in FEE_KINDS}


def set_fee(actor, dept, kind, price):
    """Give an existing department one of its OPD prices (12 Nov 2026). New, waiting or rejected: (re)sent to Billing for
    approval. Already approved: changed in Billing's tariff (the price stays under Billing's approval)."""
    s = DepartmentService.objects.select_for_update().filter(department=dept, code=f'{dept.code}-{kind}').first()
    if not s:
        return propose_service(actor, dept.code, {'code': f'{dept.code}-{kind}', 'name': f'{dept.name} {FEE_KINDS[kind]}', 'price': price})
    p = _price(price)
    if s.status == 'APPROVED':
        if p == s.price:
            return s
        raise ClinicError(f'The {FEE_KINDS[kind]} price is already approved by Billing ({s.price}); Billing changes it in the tariff.')
    before = (s.status, str(s.price))
    s.price, s.status, s.requested_by, s.requested_at = p, 'PENDING', actor, timezone.now()
    s.decided_by, s.decided_at, s.decision_note = None, None, ''
    s.save()
    _audit('DEPARTMENT_SERVICE_PROPOSED', s, actor, department=dept.code, code=s.code, price=str(p), before=before)
    return s


def approved_price(dept, kind):
    s = DepartmentService.objects.filter(department=dept, code=f'{dept.code}-{kind}', status='APPROVED').first()
    return s.price if s else None


def _consult_fee(dept):
    s = DepartmentService.objects.filter(department=dept, code=consult_code(dept), status='APPROVED').first()
    return s.price if s else None


def _apply_fee(dept):
    """The approved consultation fee is what the department's doctors charge at the OPD desk. Doctor-access Phase 3B:
    it is read per clinic (clinic_fee); a doctor's own fee follows it only when this is their one clinic, so a doctor
    who also works in another clinic keeps that clinic's fee."""
    from django.db.models import Count, Q
    from apps.accounts.models import DoctorProfile
    fee = _consult_fee(dept)
    if fee is not None:
        users = _posted(dept).filter(user__role__in=DOCTOR_ROLES).values_list('user_id', flat=True)
        (DoctorProfile.objects.filter(user_id__in=list(users))
         .annotate(n=Count('clinics', filter=Q(clinics__is_active=True))).filter(n__lte=1)
         .update(consultation_fee=fee))


@transaction.atomic
def update(actor, code, data):
    _hospital_admin(actor)
    d = _get(code, lock=True)
    before = {'name': d.name, 'surgical': d.is_surgical, 'roles': labels(d), 'rolesOff': list(d.roles_off or []), 'description': d.description}
    if 'name' in data:
        name = str(data.get('name') or '').strip()
        if len(name) < 3:
            raise ClinicError('Give the department a name (at least 3 characters).')
        d.name = name[:100]
    if 'surgical' in data:
        surgical = bool(data['surgical'])
        if not surgical and d.is_surgical and _posted(d).filter(user__role=RoleType.SURGEON).exists():
            raise ClinicError('Surgeons are posted here: move them before making the department non-surgical.')
        d.is_surgical = surgical
    if 'roleLabels' in data:
        d.role_labels = _clean_labels(d, data.get('roleLabels'))
    if 'rolesOff' in data:
        off = _clean_roles_off(data.get('rolesOff'))
        _check_roles_off(d, off)
        d.roles_off = off
    if 'description' in data:
        d.description = str(data.get('description') or '').strip()[:255]
    d.save()
    for key, kind in (('consultationFee', 'CONSULT'), ('followUpFee', 'FOLLOWUP'), ('triageFee', 'TRIAGE')):
        if data.get(key) not in (None, ''):
            set_fee(actor, d, kind, data[key])
    _audit('DEPARTMENT_UPDATED', d, actor, before=before,
           after={'name': d.name, 'surgical': d.is_surgical, 'roles': labels(d), 'rolesOff': list(d.roles_off or []), 'description': d.description})
    return d


def _get(code, lock=False):
    qs = Department.objects.select_for_update() if lock else Department.objects
    d = qs.filter(code=str(code or '').upper(), template=CLINIC).first()
    if not d:
        raise ClinicError('No such template department.')
    return d


def _posted(dept):
    return StaffDepartmentAssignment.objects.filter(department=dept, is_active=True, user__is_active=True)


# ---------------------------------------------------------------- staff posted to a template department

def check_posting(user, dept, job=''):
    """Called before anyone is posted to a department: a template department takes its template roles only. A surgeon
    posted as Clinic consultant may also work in a non-surgical clinic (doctor-access Phase 3)."""
    from .jobs import CLINIC_CONSULTANT
    if is_clinic(dept) and user.role == RoleType.SURGEON and job == CLINIC_CONSULTANT:
        return
    if is_clinic(dept) and user.role in (dept.roles_off or []):
        raise ValueError(f'{dept.name} does not use the {user.get_role_display()} role (switched off in its roles). '
                         'The Hospital Admin switches it on first.')
    if is_clinic(dept) and user.role not in allowed_roles(dept):
        roles = ', '.join(labels(dept).values())
        raise ValueError(f'{dept.name} works with its template roles only ({roles}). '
                         f'{user.get_role_display()} cannot be posted there.')


def on_posted(user, dept):
    """A doctor posted to a template department becomes one of its doctors on the OPD desk. Doctor-access Phase 3B: a
    clinic row per clinic (DoctorClinic), so a second clinic no longer overwrites the first; the doctor's main specialty
    (DoctorProfile.department, read by the desk lists) is set by their first clinic only."""
    if not is_clinic(dept) or user.role not in DOCTOR_ROLES:
        return
    from apps.accounts.models import DoctorProfile
    from .models import DoctorClinic
    p = DoctorProfile.objects.filter(user=user).first()
    if p:
        if not DoctorClinic.objects.filter(doctor=p, is_active=True).exclude(department=dept).exists() and p.department != dept.name:
            p.department = dept.name
            p.save(update_fields=['department'])
    else:
        p = DoctorProfile.objects.create(user=user, department=dept.name, license_number=f'{dept.code}-{str(user.id)[:8]}',
                                         qualification='')
    DoctorClinic.objects.get_or_create(doctor=p, department=dept, is_active=True)
    _apply_fee(dept)


def on_unposted(user, dept):
    """The posting ended: the doctor leaves that clinic (their other clinics stay), and stops being its head."""
    from django.utils import timezone
    from .models import DoctorClinic
    Department.objects.filter(id=dept.id, head_user=user).update(head_user=None, head_of_department=None)
    DoctorClinic.objects.filter(doctor__user=user, department=dept, is_active=True).update(is_active=False, ended_at=timezone.now())


def doctor_clinics(doctor):
    """The clinics a doctor works in now, with the consultation fee each charges."""
    from .models import DoctorClinic
    rows = DoctorClinic.objects.filter(doctor=doctor, is_active=True, department__is_active=True).select_related('department')
    return [{'code': r.department.code, 'name': r.department.name, 'fee': float(clinic_fee(doctor, r.department, 'NEW') or 0)}
            for r in rows.order_by('started_at')]


def clinic_fee(doctor, dept, visit_type='NEW'):
    """The consultation fee for this doctor in this clinic: the clinic row's own fee for the visit type, else the
    clinic's Billing-approved consultation fee (new visits), else the doctor's own fee. None when the doctor is not in it."""
    from .models import DoctorClinic
    row = DoctorClinic.objects.filter(doctor=doctor, department=dept, is_active=True).first()
    if not row:
        return None
    if visit_type == 'FOLLOW_UP':   # 12 Nov 2026: the department's follow-up fee, else its consultation fee
        for v in (row.follow_up_fee, approved_price(dept, 'FOLLOWUP'), row.consultation_fee, _consult_fee(dept)):
            if v is not None:
                return v
        return doctor.follow_up_fee or doctor.consultation_fee
    own = {'FOLLOW_UP': row.follow_up_fee, 'EMERGENCY': row.emergency_fee}.get(visit_type) or row.consultation_fee
    if own is not None:
        return own
    if visit_type not in ('FOLLOW_UP', 'EMERGENCY'):
        approved = _consult_fee(dept)
        if approved is not None:
            return approved
    return {'FOLLOW_UP': doctor.follow_up_fee, 'EMERGENCY': doctor.emergency_fee}.get(visit_type) or doctor.consultation_fee


def member(user, dept):
    return bool(user and (user.role == RoleType.HOSPITAL_ADMIN or access.is_assigned(user, dept.code)))


def surgical_doctor_ids():
    """Users posted as doctors to a surgical template department (OT lists them as surgeons; they may request OT)."""
    return set(StaffDepartmentAssignment.objects.filter(is_active=True, department__template=CLINIC, department__is_surgical=True,
                                                        user__is_active=True, user__role__in=DOCTOR_ROLES)
               .values_list('user_id', flat=True))


# ---------------------------------------------------------------- services (Billing approves the price)

def service_dict(s):
    return {'id': str(s.id), 'department': s.department.code, 'departmentName': s.department.name, 'code': s.code,
            'name': s.name, 'price': str(s.price), 'status': s.status,
            'requestedBy': s.requested_by.get_full_name() or s.requested_by.username, 'requestedAt': s.requested_at.isoformat(),
            'decidedBy': (s.decided_by.get_full_name() or s.decided_by.username) if s.decided_by else None,
            'decidedAt': s.decided_at.isoformat() if s.decided_at else None, 'note': s.decision_note}


@transaction.atomic
def propose_service(actor, code, data):
    d = _get(code)
    if not (actor.role == RoleType.HOSPITAL_ADMIN or (actor.role == RoleType.DEPARTMENT_ADMIN and access.is_assigned(actor, d.code))):
        raise PermissionError("Only the Hospital Admin or this department's admin adds services.")
    from apps.billing.models import TariffMaster
    scode = str(data.get('code') or '').strip().upper().replace(' ', '-')
    if not scode:
        scode = f"{d.code}-{str(data.get('name') or '').strip().upper()[:20].replace(' ', '-')}"
    if len(scode) > 50 or DepartmentService.objects.filter(code=scode).exists() or TariffMaster.objects.filter(code=scode).exists():
        raise ClinicError(f'The service code {scode} is already used; choose another.')
    name = str(data.get('name') or '').strip()
    if len(name) < 3:
        raise ClinicError('Give the service a name.')
    s = DepartmentService.objects.create(department=d, code=scode, name=name[:150], price=_price(data.get('price')), requested_by=actor)
    _audit('DEPARTMENT_SERVICE_PROPOSED', s, actor, department=d.code, code=s.code, price=str(s.price))
    return s


def services(status=None):
    qs = DepartmentService.objects.select_related('department', 'requested_by', 'decided_by')
    if status:
        qs = qs.filter(status=status)
    return [service_dict(s) for s in qs]


@transaction.atomic
def decide_service(actor, service_id, data):
    """Billing approves (optionally at a corrected price) or rejects. Approval creates the Billing tariff."""
    if actor.role not in SERVICE_DECIDERS:
        raise PermissionError('Billing (Billing Admin or Billing Manager) approves department prices.')
    s = DepartmentService.objects.select_for_update().select_related('department').filter(id=service_id).first()
    if not s:
        raise ClinicError('No such service.')
    if s.status != 'PENDING':
        raise ClinicError(f'This service is already {s.get_status_display().lower()}.')
    approve = bool(data.get('approve'))
    note = str(data.get('note') or '').strip()
    if not approve and len(note) < 5:
        raise ClinicError('Give the reason for rejecting (at least 5 characters).')
    if approve and data.get('price') not in (None, ''):
        s.price = _price(data['price'])
    s.status = 'APPROVED' if approve else 'REJECTED'
    s.decided_by, s.decided_at, s.decision_note = actor, timezone.now(), note[:255]
    s.save()
    if approve:
        from apps.billing.models import TariffMaster
        TariffMaster.objects.create(code=s.code, name=s.name, department=s.department.code, owner_department=s.department.code,
                                    base_price=s.price, gst_rate=Decimal('0.00'), is_active=True)
        if s.code == consult_code(s.department):
            _apply_fee(s.department)
    _audit('DEPARTMENT_SERVICE_' + s.status, s, actor, department=s.department.code, code=s.code, price=str(s.price), note=note)
    return s


# ---------------------------------------------------------------- the department's patients (OPD engine, scoped)

def _visits(dept, day):
    from django.db.models import Q
    from apps.opd.models import OpdVisit
    doctors = _posted(dept).filter(user__role__in=DOCTOR_ROLES).values_list('user_id', flat=True)
    # doctor-access Phase 3B: a visit recorded for a clinic belongs to that clinic only (a doctor in two clinics)
    return OpdVisit.objects.filter(Q(clinic=dept) | Q(clinic__isnull=True, doctor__user_id__in=list(doctors)),
                                   visit_date=day).select_related('patient', 'doctor__user')


@transaction.atomic
def charge_service(actor, code, data):
    """A doctor, nurse or the admin of the department charges an APPROVED service to one of today's visits. The charge
    goes to the cashier like any OPD charge (priced from the Billing tariff, never from the screen)."""
    d = _get(code)
    if not (access.is_assigned(actor, d.code) and actor.role in (RoleType.DEPARTMENT_ADMIN, RoleType.NURSE) + DOCTOR_ROLES):
        raise PermissionError("Only this department's doctors, nurses or admin charge its services.")
    s = DepartmentService.objects.filter(id=data.get('serviceId'), department=d).first()
    if not s:
        raise ClinicError('Choose one of this department\'s services.')
    if s.status != 'APPROVED':
        raise ClinicError(f'{s.name} is not approved by Billing yet, so it cannot be charged.')
    visit = _visits(d, timezone.localdate()).filter(id=data.get('visitId')).first()
    if not visit:
        raise ClinicError("Choose one of today's visits in this department.")
    try:
        qty = int(data.get('qty') or 1)
    except (TypeError, ValueError):
        raise ClinicError('The quantity is a whole number.')
    if not 1 <= qty <= 20:
        raise ClinicError('The quantity is between 1 and 20.')
    from apps.billing.models import TariffMaster
    from apps.billing.services import CashierWorkspaceService
    tariff = TariffMaster.objects.get(code=s.code, is_active=True)
    charge = CashierWorkspaceService._charge_from_tariff(visit.patient, tariff, qty, f'CLINIC-{d.code}-{visit.visit_number}')
    _audit('DEPARTMENT_SERVICE_CHARGED', s, actor, department=d.code, visit=visit.visit_number, qty=qty, amount=str(charge.total_amount))
    return {'chargeId': str(charge.id), 'service': s.name, 'qty': qty, 'amount': str(charge.total_amount), 'visit': visit.visit_number}


# ---------------------------------------------------------------- read models

def summary(dept, people=None):
    lab = labels(dept)
    people = list(_posted(dept).select_related('user')) if people is None else people
    by_role = {}
    for a in people:
        by_role.setdefault(a.user.role, []).append(a.user)
    return {'template': CLINIC, 'surgical': dept.is_surgical, 'description': dept.description,
            'rolesOff': list(dept.roles_off or []), 'fees': fees(dept), 'labels': {r: (dept.role_labels or {}).get(r) or x for r, x in TEMPLATE_ROLES},
            'roles': [{'role': r, 'label': lab[r], 'count': len(by_role.get(r, []))} for r in lab],
            'services': dict(DepartmentService.objects.filter(department=dept).values_list('status').annotate(n=Count('id')))}


def state(actor, code):
    d = _get(code)
    if not member(actor, d):
        raise PermissionError("This workspace is for the department's staff and the Hospital Admin.")
    from apps.opd.models import CLOSED_STATUSES
    lab = labels(d)
    today = timezone.localdate()
    people = list(_posted(d).select_related('user').order_by('user__first_name'))
    visits = list(_visits(d, today).order_by('token_number'))
    return {
        'code': d.code, 'name': d.name, 'active': d.is_active, 'surgical': d.is_surgical, 'description': d.description,
        'floor': d.floor_number, 'room': d.room_number or '', 'head': d.head_of_department or '',
        'roles': [{'role': r, 'label': lab[r]} for r in lab],
        'staff': [{'id': str(a.user_id), 'name': a.user.get_full_name() or a.user.username, 'email': a.user.email,
                   'role': a.user.role, 'label': lab.get(a.user.role, a.user.get_role_display()), 'since': a.assigned_at.isoformat()}
                  for a in people],
        'today': {'visits': len(visits), 'waiting': sum(1 for v in visits if v.status not in CLOSED_STATUSES),
                  'done': sum(1 for v in visits if v.status in ('COMPLETED', 'CHECKED_OUT'))},
        'visits': [{'id': str(v.id), 'number': v.visit_number, 'token': v.token_number, 'status': v.status,
                    'patient': f'{v.patient.first_name} {v.patient.last_name}'.strip(), 'uhid': v.patient.uhid,
                    'doctor': f'Dr. {v.doctor.user.get_full_name()}' if v.doctor else ''} for v in visits],
        'services': [service_dict(s) for s in DepartmentService.objects.filter(department=d).select_related('department', 'requested_by', 'decided_by')],
        'canManage': actor.role == RoleType.HOSPITAL_ADMIN or actor.role == RoleType.DEPARTMENT_ADMIN,
        # Phase 7 (G2): the campus rooms posted to this department, and which doctor sits in each
        'rooms': rooms_of(d), 'doctors': [{'id': str(x.doctor_id), 'name': f'Dr. {x.doctor.user.get_full_name()}'}
                                          for x in DoctorClinic.objects.filter(department=d, is_active=True).select_related('doctor__user')],
        'canSeatDoctors': can_seat(actor, d),
        'canCharge': actor.role in (RoleType.DEPARTMENT_ADMIN, RoleType.NURSE) + DOCTOR_ROLES and access.is_assigned(actor, d.code),
    }


def login_staff():
    """Posted staff of the built-in departments (IPD, OT, Billing, ...), by department code, for the one-click picker:
    a login created later shows without changing the login screen. Template departments carry theirs in login_cards."""
    from .models import StaffDepartmentAssignment
    out = {}
    for a in (StaffDepartmentAssignment.objects.filter(is_active=True, user__is_active=True, department__is_active=True)
              .exclude(department__template=CLINIC).select_related('user', 'department').order_by('user__role', 'user__first_name')):
        out.setdefault(a.department.code, []).append({'name': a.user.get_full_name() or a.user.username, 'email': a.user.email,
                                                      'role': a.user.role, 'label': a.user.get_role_display()})
    return out


def login_cards(show_staff):
    """Active template departments for the login screen. Staff (for the demo picker) only on demo builds."""
    out = []
    for d in Department.objects.filter(template=CLINIC, is_active=True).order_by('name'):
        lab = labels(d)
        card = {'code': d.code, 'name': d.name, 'surgical': d.is_surgical, 'description': d.description,
                'roles': [{'role': r, 'label': lab[r]} for r in lab]}
        if show_staff:
            card['staff'] = [{'name': a.user.get_full_name() or a.user.username, 'email': a.user.email, 'role': a.user.role,
                              'label': lab.get(a.user.role, a.user.get_role_display())}
                             for a in _posted(d).select_related('user').order_by('user__role', 'user__first_name')]
        out.append(card)
    return out



# ---------------------------------------------------------------- rooms (bed-management Phase 7, G2, 11 Nov 2026)

def rooms_of(dept):
    from .models import Room
    out = []
    for r in Room.objects.filter(department=dept).select_related('floor__building', 'ward__floor__building', 'doctor__user').order_by('room_number'):
        f = r.floor or (r.ward.floor if r.ward_id else None)
        out.append({'id': str(r.id), 'number': r.room_number, 'type': r.room_type, 'place': f'{f.building.code} · {f.code}' if f else '',
                    'doctor': {'id': str(r.doctor_id), 'name': f'Dr. {r.doctor.user.get_full_name()}'} if r.doctor_id else None})
    return out


def can_seat(actor, dept):
    """Who seats doctors in the department's rooms: its own admin (posted here) or the Hospital Admin."""
    return bool(actor.role == RoleType.HOSPITAL_ADMIN or (actor.role == RoleType.DEPARTMENT_ADMIN and access.is_assigned(actor, dept.code)))


@transaction.atomic
def seat_doctor(actor, code, data):
    """A doctor of this department takes one of its rooms as their chamber (one room per doctor here); no doctor frees it."""
    from apps.accounts.models import DoctorProfile
    from .models import Room
    d = _get(code)
    if not can_seat(actor, d):
        raise PermissionError("The department's admin seats doctors in its rooms.")
    room = Room.objects.select_for_update().filter(id=data.get('roomId'), department=d).first()
    if not room:
        raise ClinicError(f'That room is not one of {d.name}\'s rooms. The Hospital Admin posts rooms under Campus & beds.')
    doctor = None
    if data.get('doctorId'):
        doctor = DoctorProfile.objects.filter(id=data['doctorId']).first()
        if not doctor or not DoctorClinic.objects.filter(doctor=doctor, department=d, is_active=True).exists():
            raise ClinicError(f'That doctor does not work in {d.name}.')
        Room.objects.filter(department=d, doctor=doctor).exclude(id=room.id).update(doctor=None)
    room.doctor = doctor
    room.save(update_fields=['doctor', 'updated_at'])
    _audit('DEPARTMENT_ROOM_DOCTOR', d, actor, room=room.room_number, doctor=doctor.user.get_full_name() if doctor else None)
    return {'rooms': rooms_of(d)}


# ---------------------------------------------------------------- desk scope (11 Nov 2026)

SCOPED_DESK_ROLES = (RoleType.NURSE, RoleType.DOCTOR_ASSISTANT, RoleType.RECEPTIONIST)


def desk_scope(user):
    """The template departments a nurse, doctor assistant or front desk works in, when those are ALL their postings: they
    then see and act on those departments' visits only (and the lab orders of those visits). None = not scoped: the
    general OPD staff, or someone also posted to a built-in department."""
    if not user or getattr(user, 'role', None) not in SCOPED_DESK_ROLES:
        return None
    rows = list(StaffDepartmentAssignment.objects.filter(user=user, is_active=True, department__is_active=True)
                .values_list('department__code', 'department__template'))
    clinic = [code for code, template in rows if template == CLINIC]
    return clinic if clinic and len(clinic) == len(rows) else None


def scope_doctor_ids(codes):
    return set(DoctorClinic.objects.filter(department__code__in=codes, is_active=True).values_list('doctor_id', flat=True))


def posted_clinic_doctors(user):
    """The doctors of every template department this user is posted to (an assistant there assists any of them)."""
    codes = StaffDepartmentAssignment.objects.filter(user=user, is_active=True, department__template=CLINIC,
                                                     department__is_active=True).values_list('department__code', flat=True)
    return [r.doctor for r in DoctorClinic.objects.filter(department__code__in=list(codes), is_active=True, doctor__user__is_active=True)
            .select_related('doctor__user')]
