"""HR Phase 1 services (hr-plan §10). Every rule is here, on the server; every change and every restricted read is
audited (entity "WorkerRecord", actions HR_*)."""
from decimal import Decimal
import datetime
import re

from django.db import models, transaction
from django.db.models import Case, Count, F, Q, When
from django.utils import timezone

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from . import access
from .models import (
    AccrualMode, AttendanceCorrectionRequest, AttendanceRecord, AttendanceSource,
    AttendanceStatus, CandidateStage, ClearanceCategory, ClearanceStatus, CorrectionReasonCategory,
    CredentialCategory, CredentialType, CredentialVerificationStatus, DepartmentClearanceItem,
    EmploymentStatus, EngagementType, ExitInitiationType, ExitStatus, FnfStatus,
    HospitalHoliday, HrAuthorityGrant, InterviewEvaluation, InterviewRecommendation,
    JobApplication, JobCandidate, JobOffer, JobRequisition, LeaveBalance, LeaveType, LeaveTypeCode,
    OfferStatus, OnboardingCategory, OnboardingStatus, OnboardingTask, OnboardingTaskStatus,
    RecordStatus, RequisitionStatus, ShiftTiming, Source, WorkerBank, WorkerExitRecord,
    WorkerIdentity, WorkerRecord,
    PayrollPeriod, PayrollRun, PayrollRunStatus, PayslipPaymentStatus,
    WorkerPayslip, WorkerSalaryStructure,
    AppraisalCycle, AppraisalCycleStatus, AppraisalCycleType, AppraisalStatus,
    TrainingCategory, TrainingEnrollment, TrainingProgram, TrainingSession,
    TrainingSessionStatus, WorkerAppraisal, EnrollmentStatus,
)

PAN = re.compile(r'^[A-Z]{5}[0-9]{4}[A-Z]$')
IFSC = re.compile(r'^[A-Z]{4}0[A-Z0-9]{6}$')
GENERAL_FIELDS = ('full_name', 'engagement_type', 'employment_status', 'grade', 'work_phone', 'work_email', 'notes',
                  'employee_code', 'designation', 'qualification', 'joining_date', 'emergency_contact', 'onboarding_status')


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _audit(actor, action, worker_id, **details):
    AuditLog.objects.create(action=f'HR_{action}', entity_name='WorkerRecord', entity_id=str(worker_id or ''), performed_by=actor,
                            details={'department': 'HR', **details})


def _reason(text, what='the reason'):
    text = (text or '').strip()
    if len(text) < 5:
        raise ValueError(f'Give {what} (at least 5 characters).')
    return text[:255]


def _code():
    from apps.organization.numbering import next_doc
    return next_doc(WorkerRecord, 'worker_code', 'W-', 6)


# ---------------------------------------------------------------- which logins get a worker record

def is_super(u):
    """The Super Admin role. The Django superuser flag alone gives nothing in HR (the Hospital Admin login carries it)."""
    return bool(u and getattr(u, 'role', None) == RoleType.SUPER_ADMIN)


def is_system_account(u):
    """System accounts (hr-plan §10.8): the Super Admin role, or a superuser with no hospital role. They are listed in
    the backfill report and never given a worker. A superuser who is also the Hospital Admin is a person: it gets one."""
    return u.role == RoleType.SUPER_ADMIN or (u.is_superuser and u.role != RoleType.HOSPITAL_ADMIN)


def eligible_logins():
    return User.objects.exclude(role=RoleType.PATIENT)


def _department_for(u):
    """The login's department only when it is unambiguous: exactly one active posting, or none and a role home."""
    from apps.organization.departments_admin import ROLE_HOME
    from apps.organization.models import Department, StaffDepartmentAssignment
    codes = list(StaffDepartmentAssignment.objects.filter(user=u, is_active=True).values_list('department__code', flat=True))
    if len(codes) == 1:
        return Department.objects.filter(code=codes[0]).first()
    if not codes and ROLE_HOME.get(u.role):
        return Department.objects.filter(code=ROLE_HOME[u.role]).first()
    return None


def create_draft_for_user(user, source, actor=None, batch=''):
    """A draft worker record for a staff login: reads StaffProfile if present, otherwise no guesses."""
    if user.role == RoleType.PATIENT or is_system_account(user):
        return None
    existing = WorkerRecord.objects.filter(user=user).first()
    if existing:
        return existing
    from apps.organization.models import StaffProfile
    sp = StaffProfile.objects.filter(user=user).first()
    w = WorkerRecord.objects.create(
        worker_code=_code(), user=user, full_name=_name(user)[:150], source=source, backfill_batch=batch,
        primary_department=_department_for(user), created_by=actor,
        employee_code=sp.employee_code if sp else '',
        designation=sp.designation if sp else '',
        qualification=sp.qualification if sp else '',
        joining_date=sp.joining_date if sp else None,
        emergency_contact=sp.emergency_contact if sp else '',
        onboarding_status=OnboardingStatus.NOT_APPLICABLE if user.is_active else OnboardingStatus.PENDING,
    )
    _audit(actor, 'WORKER_DRAFTED', w.id, worker=w.worker_code, login=user.email, source=source, batch=batch or None)
    return w


# ---------------------------------------------------------------- backfill (a command, never a migration)

def backfill(actor=None, apply=False):
    report = {'wouldCreate': [], 'alreadyLinked': 0, 'skippedSystem': [], 'created': 0, 'batch': None}
    users = list(eligible_logins().order_by('date_joined'))
    linked = set(WorkerRecord.objects.filter(user__isnull=False).values_list('user_id', flat=True))
    todo = []
    for u in users:
        if is_system_account(u):
            report['skippedSystem'].append(u.email or u.username)
        elif u.id in linked:
            report['alreadyLinked'] += 1
        else:
            todo.append(u)
            report['wouldCreate'].append({'email': u.email, 'role': u.role, 'active': u.is_active,
                                          'department': (lambda d: d.code if d else None)(_department_for(u))})
    if apply and todo:
        batch = f'BF-{timezone.localtime():%Y%m%d-%H%M%S}'
        with transaction.atomic():
            for u in todo:
                if create_draft_for_user(u, Source.BACKFILL, actor, batch):
                    report['created'] += 1
            AuditLog.objects.create(action='HR_BACKFILL_APPLIED', entity_name='WorkerRecord', entity_id=batch, performed_by=actor,
                                    details={'department': 'HR', 'created': report['created'], 'skipped_system': report['skippedSystem']})
        report['batch'] = batch
    return report


@transaction.atomic
def undo_backfill(batch, actor=None):
    """Removes only the batch's drafts nobody has touched; touched ones are reported, not deleted."""
    rows = WorkerRecord.objects.select_for_update().filter(backfill_batch=batch, source=Source.BACKFILL)
    removed, kept = [], []
    for w in rows:
        untouched = (w.record_status == RecordStatus.DRAFT and not w.edited and not WorkerIdentity.objects.filter(worker=w).exists()
                     and not WorkerBank.objects.filter(worker=w).exists() and not WorkerRecord.objects.filter(reporting_manager=w).exists())
        (removed if untouched else kept).append(w.worker_code)
        if untouched:
            w.delete()
    AuditLog.objects.create(action='HR_BACKFILL_UNDONE', entity_name='WorkerRecord', entity_id=batch, performed_by=actor,
                            details={'department': 'HR', 'removed': len(removed), 'kept': kept})
    return {'removed': removed, 'kept': kept}


def logins_without_worker():
    linked = WorkerRecord.objects.filter(user__isnull=False).values_list('user_id', flat=True)
    return [{'id': str(u.id), 'email': u.email, 'name': _name(u), 'role': u.role, 'active': u.is_active}
            for u in eligible_logins().exclude(id__in=linked) if not is_system_account(u)]


# ---------------------------------------------------------------- reading

def _mask(v, keep=4):
    v = v or ''
    return ('X' * max(0, len(v) - keep) + v[-keep:]) if v else ''


def _login_card(u):
    if not u:
        return None
    from apps.organization.models import StaffCredential, StaffDepartmentAssignment, StaffProfile
    sp = StaffProfile.objects.filter(user=u).first()
    creds = list(StaffCredential.objects.filter(user=u, is_active=True).order_by('expires_on'))
    expiring = [c for c in creds if c.expires_on]
    return {'id': str(u.id), 'email': u.email, 'role': u.role, 'roleLabel': RoleType(u.role).label if u.role in RoleType.values else u.role,
            'active': u.is_active, 'departments': list(StaffDepartmentAssignment.objects.filter(user=u, is_active=True).values_list('department__code', flat=True)),
            # owned by the staff profile in Phase 1: shown here, never copied into HR
            'staffProfile': {'employeeCode': sp.employee_code, 'designation': sp.designation, 'qualification': sp.qualification,
                             'registrationNo': sp.registration_no, 'joiningDate': sp.joining_date.isoformat() if sp.joining_date else None,
                             'emergencyContact': sp.emergency_contact} if sp else None,
            'credentials': {'count': len(creds), 'nextExpiry': expiring[0].expires_on.isoformat() if expiring else None,
                            'nextKind': expiring[0].kind if expiring else None}}


def worker_dict(w, caps=frozenset(), detail=False):
    d = {'id': str(w.id), 'workerCode': w.worker_code, 'fullName': w.full_name, 'hasLogin': bool(w.user_id),
         'engagementType': w.engagement_type, 'engagementLabel': w.get_engagement_type_display(),
         'recordStatus': w.record_status, 'employmentStatus': w.employment_status, 'employmentLabel': w.get_employment_status_display(),
         'department': {'code': w.primary_department.code, 'name': w.primary_department.name} if w.primary_department_id else None,
         'reportingManager': {'id': str(w.reporting_manager_id), 'name': w.reporting_manager.full_name} if w.reporting_manager_id else None,
         'grade': w.grade, 'source': w.source, 'loginActive': w.user.is_active if w.user_id else None,
         'role': w.user.role if w.user_id else None, 'email': w.user.email if w.user_id else w.work_email,
         'employeeCode': w.employee_code, 'designation': w.designation, 'qualification': w.qualification,
         'joiningDate': w.joining_date.isoformat() if w.joining_date else None, 'emergencyContact': w.emergency_contact,
         'onboardingStatus': w.onboarding_status, 'onboardingLabel': w.get_onboarding_status_display()}
    if detail:
        d.update({'workPhone': w.work_phone, 'workEmail': w.work_email, 'notes': w.notes, 'login': _login_card(w.user),
                  'createdAt': w.created_at.isoformat(), 'createdBy': _name(w.created_by), 'confirmedBy': _name(w.confirmed_by),
                  'confirmedAt': w.confirmed_at.isoformat() if w.confirmed_at else None, 'updatedBy': _name(w.updated_by),
                  'can': {'edit': 'hr.edit_general' in caps, 'confirm': 'hr.confirm_record' in caps,
                          'viewIdentity': 'hr.view_identity' in caps, 'editIdentity': 'hr.edit_identity' in caps,
                          'viewBank': 'hr.view_bank' in caps, 'editBank': 'hr.edit_bank' in caps,
                          'manageOnboarding': 'hr.manage_onboarding' in caps or 'hr.edit_general' in caps,
                          'uploadDocuments': 'hr.upload_documents' in caps or 'hr.edit_general' in caps,
                          'viewDocuments': 'hr.view_documents' in caps or 'hr.view_general' in caps}})
    return d


def _visible(user):
    """The workers this person may see (general fields), or raises."""
    caps = access.capabilities_of(user)
    qs = WorkerRecord.objects.select_related('user', 'primary_department', 'reporting_manager')
    if 'hr.view_general' in caps:
        return qs, caps
    scope = access.department_scope(user)
    if scope:
        from apps.organization.models import StaffDepartmentAssignment
        posted = StaffDepartmentAssignment.objects.filter(department__code__in=scope, is_active=True).values_list('user_id', flat=True)
        return qs.filter(Q(primary_department__code__in=scope) | Q(user_id__in=list(posted))), set()
    raise PermissionError('HR records are for HR and the department admins of their own staff.')


def directory(user, q='', status='', engagement='', department='', login='', onboarding=''):
    qs, _ = _visible(user)
    if q:
        qs = qs.filter(Q(full_name__icontains=q) | Q(worker_code__icontains=q) | Q(user__email__icontains=q) | Q(employee_code__icontains=q))
    if status:
        qs = qs.filter(record_status=status)
    if engagement:
        qs = qs.filter(engagement_type=engagement)
    if department:
        qs = qs.filter(primary_department__code=department) if department != 'NONE' else qs.filter(primary_department__isnull=True)
    if login in ('yes', 'no'):
        qs = qs.filter(user__isnull=(login == 'no'))
    if onboarding:
        qs = qs.filter(onboarding_status=onboarding)
    return [worker_dict(w) for w in qs[:500]]


def get_worker(user, worker_id):
    qs, caps = _visible(user)
    return worker_dict(qs.get(id=worker_id), caps, detail=True)


def overview(user):
    caps = access.capabilities_of(user)
    my_sections = access.sections(user, caps)
    if not my_sections:
        raise PermissionError('The HR overview is for people who hold an HR authority.')
    qs = WorkerRecord.objects.all()
    by = lambda f: dict(qs.values_list(f).annotate(n=Count('id')))  # noqa: E731
    interim = HrAuthorityGrant.objects.filter(interim=True, ended_at__isnull=True).select_related('user')
    from apps.organization.models import StaffJoiningRequest, StaffRequestStatus
    joining_pending = StaffJoiningRequest.objects.filter(status=StaffRequestStatus.PENDING).count()
    return {'total': qs.count(), 'byStatus': by('record_status'), 'byEngagement': by('engagement_type'),
            'byOnboarding': by('onboarding_status'), 'pendingJoiningRequests': joining_pending,
            'noDepartment': qs.filter(primary_department__isnull=True).count(), 'noLogin': qs.filter(user__isnull=True).count(),
            'loginsWithoutWorker': len(logins_without_worker()),
            'interim': sorted({_name(g.user) for g in interim}), 'myCapabilities': sorted(caps), 'mySections': my_sections,
            # a Department Admin acts on their own department's attendance, corrections and credentials (role-scoped on
            # the server, not a capability), so the screen needs to know which departments those are
            'myDepartments': access.department_scope(user),
            'summaryOnly': 'hr.view_general' not in caps and not access.department_scope(user)}


# ---------------------------------------------------------------- changing general details

def _lock(worker_id):
    return WorkerRecord.objects.select_for_update().select_related('user').get(id=worker_id)


def _department(code):
    from apps.organization.models import Department
    if not code:
        return None
    d = Department.objects.filter(code=code, is_active=True).first()
    if not d:
        raise ValueError('Unknown department.')
    return d


def _apply_general(w, d):
    if 'fullName' in d:
        name = str(d['fullName'] or '').strip()
        if len(name) < 2:
            raise ValueError('Give the full name.')
        w.full_name = name[:150]
    if 'engagementType' in d:
        if d['engagementType'] not in EngagementType.values:
            raise ValueError('Unknown engagement type.')
        w.engagement_type = d['engagementType']
    if 'employmentStatus' in d:
        if d['employmentStatus'] not in EmploymentStatus.values:
            raise ValueError('Unknown employment status.')
        w.employment_status = d['employmentStatus']
    if 'departmentCode' in d:
        w.primary_department = _department(d['departmentCode'])
    if 'reportingManagerId' in d:
        if d['reportingManagerId']:
            m = WorkerRecord.objects.filter(id=d['reportingManagerId']).first()
            if not m or (w.id and m.id == w.id):
                raise ValueError('Choose another worker as the reporting manager.')
            cur, seen = m, set()
            while cur and cur.id not in seen:         # no manager loops
                if w.id and cur.id == w.id:
                    raise ValueError('That would make a reporting loop.')
                seen.add(cur.id)
                cur = cur.reporting_manager
            w.reporting_manager = m
        else:
            w.reporting_manager = None
    for key, attr, n in (('grade', 'grade', 40), ('workPhone', 'work_phone', 20), ('workEmail', 'work_email', 150), ('notes', 'notes', 500),
                         ('employeeCode', 'employee_code', 30), ('designation', 'designation', 100),
                         ('qualification', 'qualification', 150), ('emergencyContact', 'emergency_contact', 150)):
        if key in d:
            setattr(w, attr, str(d[key] or '').strip()[:n])
    if 'joiningDate' in d:
        val = d['joiningDate']
        if val:
            if isinstance(val, str):
                import datetime
                try:
                    val = datetime.date.fromisoformat(val[:10])
                except Exception:
                    raise ValueError('Joining date must be YYYY-MM-DD.')
            w.joining_date = val
        else:
            w.joining_date = None
    if 'onboardingStatus' in d:
        if d['onboardingStatus'] in OnboardingStatus.values:
            w.onboarding_status = d['onboardingStatus']


def _snapshot(w):
    snap = {}
    for f in GENERAL_FIELDS:
        val = getattr(w, f)
        if hasattr(val, 'isoformat'):
            val = val.isoformat()
        snap[f] = val
    snap['department'] = w.primary_department.code if w.primary_department_id else None
    snap['manager'] = w.reporting_manager.worker_code if w.reporting_manager_id else None
    return snap


@transaction.atomic
def create_worker(actor, d):
    """A worker without a login (e.g. a visiting consultant paid per case)."""
    access.require(actor, 'hr.edit_general')
    w = WorkerRecord(worker_code=_code(), source=Source.HR_CREATED, created_by=actor, updated_by=actor, edited=True, full_name='')
    _apply_general(w, {'engagementType': EngagementType.TO_CONFIRM, **d})
    if not w.full_name:
        raise ValueError('Give the full name.')
    w.save()
    _audit(actor, 'WORKER_CREATED', w.id, worker=w.worker_code, after=_snapshot(w))
    return w


@transaction.atomic
def update_general(actor, worker_id, d):
    access.require(actor, 'hr.edit_general')
    w = _lock(worker_id)
    before = _snapshot(w)
    _apply_general(w, d)
    w.edited, w.updated_by = True, actor
    w.save()
    if w.user_id:
        from apps.organization.models import StaffProfile
        StaffProfile.objects.update_or_create(user_id=w.user_id, defaults={
            'employee_code': w.employee_code,
            'designation': w.designation,
            'qualification': w.qualification,
            'joining_date': w.joining_date,
            'emergency_contact': w.emergency_contact,
            'updated_by': actor,
        })
    after = _snapshot(w)
    _audit(actor, 'WORKER_CHANGED', w.id, worker=w.worker_code, before={k: v for k, v in before.items() if after[k] != v},
           after={k: v for k, v in after.items() if before[k] != v})
    return w


@transaction.atomic
def confirm(actor, worker_id):
    access.require(actor, 'hr.confirm_record')
    w = _lock(worker_id)
    if w.record_status != RecordStatus.DRAFT:
        raise ValueError('Only a draft record is confirmed.')
    if w.engagement_type == EngagementType.TO_CONFIRM or w.employment_status == EmploymentStatus.UNKNOWN:
        raise ValueError('Set the engagement type and the employment status before confirming.')
    w.record_status, w.confirmed_by, w.confirmed_at, w.edited, w.updated_by = RecordStatus.ACTIVE, actor, timezone.now(), True, actor
    w.save()
    _audit(actor, 'WORKER_CONFIRMED', w.id, worker=w.worker_code)
    return w


@transaction.atomic
def link_login(actor, worker_id, user_id):
    access.require(actor, 'hr.edit_general')
    w = _lock(worker_id)
    if w.user_id:
        raise ValueError('This worker already has a login.')
    u = User.objects.filter(id=user_id).first()
    if not u or u.role == RoleType.PATIENT or is_system_account(u):
        raise ValueError('Choose a staff login.')
    if WorkerRecord.objects.filter(user=u).exists():
        raise ValueError('That login already has a worker record.')
    w.user, w.edited, w.updated_by = u, True, actor
    w.save()
    _audit(actor, 'WORKER_LOGIN_LINKED', w.id, worker=w.worker_code, login=u.email)
    return w


# ---------------------------------------------------------------- restricted: identity and bank

def _identity_dict(i):
    return {'dateOfBirth': i.date_of_birth.isoformat() if i and i.date_of_birth else None, 'gender': i.gender if i else '',
            'address': i.address if i else '', 'pan': i.pan if i else '', 'aadhaarLast4': i.aadhaar_last4 if i else '',
            'personalPhone': i.personal_phone if i else '', 'personalEmail': i.personal_email if i else '',
            'updatedBy': _name(i.updated_by) if i else None, 'updatedAt': i.updated_at.isoformat() if i else None}


def _bank_dict(b, full):
    acc = b.account_number if b else ''
    return {'accountHolder': b.account_holder if b else '', 'bankName': b.bank_name if b else '', 'branch': b.branch if b else '',
            'ifsc': b.ifsc if b else '', 'accountNumber': acc if full else _mask(acc), 'verifiedBy': _name(b.verified_by) if b else None,
            'verifiedAt': b.verified_at.isoformat() if b and b.verified_at else None}


def identity(actor, worker_id):
    access.require(actor, 'hr.view_identity')
    w = WorkerRecord.objects.get(id=worker_id)
    _audit(actor, 'SENSITIVE_VIEWED', w.id, worker=w.worker_code, category='IDENTITY')
    return _identity_dict(WorkerIdentity.objects.filter(worker=w).select_related('updated_by').first())


@transaction.atomic
def set_identity(actor, worker_id, d):
    access.require(actor, 'hr.edit_identity')
    import datetime
    w = _lock(worker_id)
    i = WorkerIdentity.objects.select_for_update().filter(worker=w).first() or WorkerIdentity(worker=w)
    changed = []
    if 'aadhaarLast4' in d:
        a = re.sub(r'\s', '', str(d['aadhaarLast4'] or ''))
        if a and not re.fullmatch(r'\d{4}', a):
            raise ValueError('Enter only the last 4 digits of the Aadhaar number; the full number is never stored.')
        i.aadhaar_last4 = a
        changed.append('aadhaar_last4')
    if 'pan' in d:
        p = str(d['pan'] or '').strip().upper()
        if p and not PAN.match(p):
            raise ValueError('PAN must look like ABCDE1234F.')
        i.pan = p
        changed.append('pan')
    if 'dateOfBirth' in d:
        v = d['dateOfBirth']
        try:
            i.date_of_birth = datetime.date.fromisoformat(str(v)[:10]) if v else None
        except ValueError:
            raise ValueError('Date of birth must be a date.')
        if i.date_of_birth and i.date_of_birth >= timezone.localdate():
            raise ValueError('Date of birth must be in the past.')
        changed.append('date_of_birth')
    for key, attr, n in (('gender', 'gender', 20), ('address', 'address', 1000), ('personalPhone', 'personal_phone', 20), ('personalEmail', 'personal_email', 150)):
        if key in d:
            setattr(i, attr, str(d[key] or '').strip()[:n])
            changed.append(attr)
    i.updated_by = actor
    i.save()
    w.edited, w.updated_by = True, actor
    w.save(update_fields=['edited', 'updated_by', 'updated_at'])
    _audit(actor, 'IDENTITY_CHANGED', w.id, worker=w.worker_code, fields=changed)   # which fields, never their values
    return _identity_dict(i)


def bank(actor, worker_id):
    access.require(actor, 'hr.view_bank')
    w = WorkerRecord.objects.get(id=worker_id)
    _audit(actor, 'SENSITIVE_VIEWED', w.id, worker=w.worker_code, category='BANK')
    return _bank_dict(WorkerBank.objects.filter(worker=w).select_related('verified_by').first(), full=True)


@transaction.atomic
def set_bank(actor, worker_id, d):
    access.require(actor, 'hr.edit_bank')
    w = _lock(worker_id)
    b = WorkerBank.objects.select_for_update().filter(worker=w).first() or WorkerBank(worker=w)
    changed = []
    if 'ifsc' in d:
        v = str(d['ifsc'] or '').strip().upper()
        if v and not IFSC.match(v):
            raise ValueError('IFSC must look like SBIN0001234.')
        b.ifsc = v
        changed.append('ifsc')
    if 'accountNumber' in d:
        v = re.sub(r'\s', '', str(d['accountNumber'] or ''))
        if v and not re.fullmatch(r'\d{6,18}', v):
            raise ValueError('The account number must be 6 to 18 digits.')
        if v != b.account_number:
            b.verified_by, b.verified_at = None, None      # a changed account must be verified again
        b.account_number = v
        changed.append('account_number')
    for key, attr, n in (('accountHolder', 'account_holder', 150), ('bankName', 'bank_name', 100), ('branch', 'branch', 100)):
        if key in d:
            setattr(b, attr, str(d[key] or '').strip()[:n])
            changed.append(attr)
    if d.get('verified'):
        if not b.account_number:
            raise ValueError('Record the account before verifying it.')
        b.verified_by, b.verified_at = actor, timezone.now()
        changed.append('verified')
    b.updated_by = actor
    b.save()
    w.edited, w.updated_by = True, actor
    w.save(update_fields=['edited', 'updated_by', 'updated_at'])
    _audit(actor, 'BANK_CHANGED', w.id, worker=w.worker_code, fields=changed, account=_mask(b.account_number))
    return _bank_dict(b, full=False)


# ---------------------------------------------------------------- authority grants and handover

def _grant_dict(g):
    return {'id': str(g.id), 'user': {'id': str(g.user_id), 'name': _name(g.user), 'role': g.user.role}, 'capability': g.capability,
            'label': access.CAPABILITIES.get(g.capability, g.capability), 'reason': g.reason, 'interim': g.interim,
            'grantedBy': _name(g.granted_by), 'grantedAt': g.granted_at.isoformat(), 'endedBy': _name(g.ended_by),
            'endedAt': g.ended_at.isoformat() if g.ended_at else None, 'endReason': g.end_reason}


def authority(user):
    caps = access.capabilities_of(user)
    if 'hr.view_general' not in caps and not is_super(user):
        raise PermissionError('Only HR sees the HR authority list.')
    holders = {}
    for role, rc in access.ROLE_CAPABILITIES.items():
        for u in User.objects.filter(role=role, is_active=True):
            for c in rc:
                holders.setdefault(c, []).append({'name': _name(u), 'via': RoleType(role).label})
    grants = list(HrAuthorityGrant.objects.select_related('user', 'granted_by', 'ended_by')[:200])
    for g in grants:
        if not g.ended_at:
            holders.setdefault(g.capability, []).append({'name': _name(g.user), 'via': 'Interim grant' if g.interim else 'Grant'})
    return {'capabilities': [{'key': k, 'label': v, 'restricted': k in access.RESTRICTED, 'holders': holders.get(k, [])} for k, v in access.CAPABILITIES.items()],
            'grants': [_grant_dict(g) for g in grants], 'canManage': 'hr.manage_grants' in caps or is_super(user)}


@transaction.atomic
def grant(actor, user_id, capabilities, reason, interim=False, bootstrap=False):
    """`bootstrap`: the one-time interim set-up command (nobody holds hr.manage_grants yet)."""
    if not bootstrap and not (is_super(actor) or access.holds(actor, 'hr.manage_grants')):
        raise PermissionError('Only someone holding HR authority management can grant HR authority.')
    u = User.objects.filter(id=user_id, is_active=True).first()
    if not u or u.role == RoleType.PATIENT:
        raise ValueError('Choose an active staff login.')
    if u.id == actor.id:
        raise PermissionError('Nobody grants HR authority to themselves.')
    caps = list(dict.fromkeys(capabilities or []))
    if not caps or any(c not in access.CAPABILITIES for c in caps):
        raise ValueError('Choose valid HR capabilities.')
    if u.role == RoleType.HOSPITAL_ADMIN and set(caps) & access.PAYROLL_CAPS:   # security fix AUD-17
        raise PermissionError('The Hospital Admin has no payroll or salary access (hospital decision).')
    if not bootstrap and set(caps) & access.RESTRICTED and not (is_super(actor) or actor.role == RoleType.HR_ADMIN):
        raise PermissionError('Identity, bank, payroll and grant-management rights are granted only by the HR Admin '
                              '(or a Super Admin).')
    reason = _reason(reason)
    made = []
    for c in caps:
        if HrAuthorityGrant.objects.filter(user=u, capability=c, ended_at__isnull=True).exists():
            continue
        made.append(HrAuthorityGrant.objects.create(user=u, capability=c, reason=reason, interim=interim, granted_by=actor))
    AuditLog.objects.create(action='HR_AUTHORITY_GRANTED', entity_name='HrAuthorityGrant', entity_id=str(u.id), performed_by=actor,
                            details={'department': 'HR', 'to': u.email, 'capabilities': [g.capability for g in made], 'interim': interim, 'reason': reason})
    return made


@transaction.atomic
def end_grant(actor, grant_id, reason):
    if not (is_super(actor) or access.holds(actor, 'hr.manage_grants')):
        raise PermissionError('Only someone holding HR authority management can end HR authority.')
    g = HrAuthorityGrant.objects.select_for_update().select_related('user').get(id=grant_id)
    if g.ended_at:
        raise ValueError('This grant has already ended.')
    g.ended_by, g.ended_at, g.end_reason = actor, timezone.now(), _reason(reason)
    g.save()
    AuditLog.objects.create(action='HR_AUTHORITY_ENDED', entity_name='HrAuthorityGrant', entity_id=str(g.id), performed_by=actor,
                            details={'department': 'HR', 'from': g.user.email, 'capability': g.capability, 'reason': g.end_reason})
    return g


@transaction.atomic
def handover(actor, new_admin_id):
    """The real HR Admin takes over: every interim grant ends at once, in one audited event."""
    if not (is_super(actor) or access.holds(actor, 'hr.manage_grants')):
        raise PermissionError('Only the interim HR Admin or a Super Admin hands over HR authority.')
    new = User.objects.filter(id=new_admin_id, role=RoleType.HR_ADMIN, is_active=True).first()
    if not new:
        raise ValueError('Choose an active HR Admin login (create it first with the HR Admin role).')
    grants = list(HrAuthorityGrant.objects.select_for_update().filter(interim=True, ended_at__isnull=True).select_related('user'))
    if not grants:
        raise ValueError('No interim HR authority is active.')
    now = timezone.now()
    for g in grants:
        g.ended_by, g.ended_at, g.end_reason = actor, now, f'Handed over to {_name(new)}'
        g.save()
    AuditLog.objects.create(action='HR_AUTHORITY_HANDED_OVER', entity_name='HrAuthorityGrant', entity_id=str(new.id), performed_by=actor,
                            details={'department': 'HR', 'to': new.email, 'ended': [{'from': g.user.email, 'capability': g.capability} for g in grants]})
    return {'to': _name(new), 'ended': len(grants)}


def staff_logins(q=''):
    """For linking a login to a worker, or choosing who receives a grant."""
    qs = User.objects.filter(is_active=True).exclude(role=RoleType.PATIENT)
    if q:
        qs = qs.filter(Q(email__icontains=q) | Q(first_name__icontains=q) | Q(last_name__icontains=q))
    linked = set(WorkerRecord.objects.filter(user__isnull=False).values_list('user_id', flat=True))
    return [{'id': str(u.id), 'name': _name(u), 'email': u.email, 'role': u.role, 'hasWorker': u.id in linked} for u in qs.order_by('first_name')[:30]]


# ---------------------------------------------------------------- Phase 2: Onboarding & Employee Master (hr-plan §11)

DEFAULT_ONBOARDING_TASKS = [
    {
        'category': OnboardingCategory.DOCUMENTS,
        'title': 'Identity & Address Proof',
        'description': 'Collect and verify government-issued photo ID (Aadhaar/PAN/Passport) and residential address proof.',
        'is_mandatory': True,
        'sort_order': 1,
    },
    {
        'category': OnboardingCategory.DOCUMENTS,
        'title': 'Offer & Academic Certificates',
        'description': 'Collect signed offer letter, graduation/diploma certificates, and previous experience letters.',
        'is_mandatory': True,
        'sort_order': 2,
    },
    {
        'category': OnboardingCategory.CREDENTIALS,
        'title': 'Council Registration & Licence Verification',
        'description': 'Verify active registration with State Medical Council, Nursing Council, or Pharmacy Council.',
        'is_mandatory': True,   # can be waived for non-clinical staff
        'sort_order': 3,
    },
    {
        'category': OnboardingCategory.INDUCTION,
        'title': 'Hospital Induction & HR Policies',
        'description': 'Complete hospital code of conduct orientation, POSH training, and policy handbook acknowledgement.',
        'is_mandatory': True,
        'sort_order': 4,
    },
    {
        'category': OnboardingCategory.TRAINING,
        'title': 'Fire Safety & Infection Control',
        'description': 'Complete biomedical waste handling, hand hygiene, and fire safety orientation.',
        'is_mandatory': True,
        'sort_order': 5,
    },
    {
        'category': OnboardingCategory.EQUIPMENT,
        'title': 'ID Badge & Workstation Handover',
        'description': 'Issue hospital employee ID card, uniform/scrubs, computer login, and department introduction.',
        'is_mandatory': True,
        'sort_order': 6,
    },
]


def create_default_onboarding_tasks(worker, role='', actor=None):
    from .models import OnboardingTask
    if worker.onboarding_tasks.exists():
        return list(worker.onboarding_tasks.all())
    created = []
    clinical_roles = {RoleType.DOCTOR, RoleType.NURSE, RoleType.PHARMACIST, RoleType.LAB_TECH, RoleType.RADIOLOGIST, RoleType.RADIOGRAPHER}
    for t in DEFAULT_ONBOARDING_TASKS:
        is_mand = t['is_mandatory']
        if t['category'] == OnboardingCategory.CREDENTIALS and role and role not in clinical_roles:
            is_mand = False
        task = OnboardingTask.objects.create(
            worker=worker, category=t['category'], title=t['title'], description=t['description'],
            is_mandatory=is_mand, sort_order=t['sort_order'],
        )
        created.append(task)
    return created


def get_onboarding(user, worker_id):
    qs, caps = _visible(user)
    w = qs.get(id=worker_id)
    tasks = list(w.onboarding_tasks.select_related('completed_by').order_by('sort_order', 'created_at'))
    total = len(tasks)
    completed = sum(1 for t in tasks if t.status in (OnboardingTaskStatus.COMPLETED, OnboardingTaskStatus.WAIVED))
    mandatory_pending = sum(1 for t in tasks if t.is_mandatory and t.status == OnboardingTaskStatus.PENDING)
    return {
        'worker': worker_dict(w, caps, detail=False),
        'onboardingStatus': w.onboarding_status,
        'onboardingLabel': w.get_onboarding_status_display(),
        'total': total,
        'completed': completed,
        'progressPct': int((completed / total) * 100) if total else 0,
        'mandatoryPending': mandatory_pending,
        'canComplete': (mandatory_pending == 0) and (w.onboarding_status != OnboardingStatus.COMPLETED),
        'tasks': [{
            'id': str(t.id),
            'category': t.category,
            'categoryLabel': t.get_category_display(),
            'title': t.title,
            'description': t.description,
            'isMandatory': t.is_mandatory,
            'status': t.status,
            'statusLabel': t.get_status_display(),
            'completedBy': _name(t.completed_by),
            'completedAt': t.completed_at.isoformat() if t.completed_at else None,
            'notes': t.notes,
            'documentRef': t.document_ref,
            'sortOrder': t.sort_order,
        } for t in tasks],
    }


@transaction.atomic
def initiate_onboarding(actor, worker_id):
    access.require(actor, 'hr.manage_onboarding')
    w = _lock(worker_id)
    if w.onboarding_status == OnboardingStatus.COMPLETED:
        raise ValueError('Onboarding is already completed for this worker.')
    w.onboarding_status = OnboardingStatus.IN_PROGRESS
    w.edited, w.updated_by = True, actor
    w.save(update_fields=['onboarding_status', 'edited', 'updated_by'])
    create_default_onboarding_tasks(w, w.user.role if w.user else '', actor)
    _audit(actor, 'ONBOARDING_INITIATED', w.id, worker=w.worker_code)
    return w


@transaction.atomic
def update_onboarding_task(actor, task_id, data):
    access.require(actor, 'hr.manage_onboarding')
    from .models import OnboardingTask
    task = OnboardingTask.objects.select_for_update().select_related('worker').get(id=task_id)
    st = data.get('status')
    if st:
        if st not in OnboardingTaskStatus.values:
            raise ValueError('Unknown task status.')
        task.status = st
        if st in (OnboardingTaskStatus.COMPLETED, OnboardingTaskStatus.WAIVED):
            task.completed_by = actor
            task.completed_at = timezone.now()
        else:
            task.completed_by = None
            task.completed_at = None
    if 'notes' in data:
        task.notes = str(data['notes'] or '').strip()[:255]
    if 'documentRef' in data:
        task.document_ref = str(data['documentRef'] or '').strip()[:64]
    task.save()
    w = task.worker
    if w.onboarding_status == OnboardingStatus.PENDING:
        w.onboarding_status = OnboardingStatus.IN_PROGRESS
        w.save(update_fields=['onboarding_status'])
    _audit(actor, 'ONBOARDING_TASK_UPDATED', w.id, task_id=str(task.id), status=task.status, title=task.title)
    return task


# security fix AUD-01: logins HR onboarding may never switch back on (only the Hospital Admin does, on the Staff screen)
PROTECTED_ROLES = {RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.CFO, RoleType.FINANCE_CONTROLLER}


@transaction.atomic
def complete_onboarding(actor, worker_id):
    """Complete onboarding gate: checks all mandatory checklist tasks are completed or waived, confirms the worker,
    activates the user login, sets temporary password if needed, and syncs StaffProfile."""
    access.require(actor, 'hr.manage_onboarding')
    w = _lock(worker_id)
    # security fix AUD-01: only a hire whose onboarding was started, and never an admin or finance head's login
    if w.onboarding_status not in (OnboardingStatus.PENDING, OnboardingStatus.IN_PROGRESS):
        raise ValueError('Onboarding has not been started for this person.')
    # only a new hire's login, which has never signed in; any other switched-off login (or an admin/finance head's) goes
    # back on through the Hospital Admin (final review: HR can set "onboarding started" itself, so status is not proof)
    if w.user_id and not w.user.is_active and (w.user.role in PROTECTED_ROLES or w.user.last_login is not None):
        raise PermissionError('This is not a new hire login: ask the Hospital Admin to switch it back on and reset the '
                              'password on the Staff screen.')
    pending_mandatory = w.onboarding_tasks.filter(is_mandatory=True, status=OnboardingTaskStatus.PENDING).count()
    if pending_mandatory > 0:
        raise ValueError(f'Cannot complete onboarding: {pending_mandatory} mandatory task(s) are still pending.')

    temp_password = None
    if w.user:
        u = User.objects.select_for_update().get(id=w.user_id)
        if not u.is_active:
            from apps.organization.staff_admin import _temp_password
            temp_password = _temp_password()
            u.set_password(temp_password)
            u.is_active = True
            from apps.organization.staff_admin import demo_logins
            u.must_change_password = not demo_logins()
            u.save(update_fields=['password', 'is_active', 'must_change_password'])
            _audit(actor, 'STAFF_LOGIN_ACTIVATED', w.id, login=u.email)

        # sync StaffProfile
        from apps.organization.models import StaffProfile
        StaffProfile.objects.update_or_create(user=u, defaults={
            'employee_code': w.employee_code,
            'designation': w.designation,
            'qualification': w.qualification,
            'joining_date': w.joining_date,
            'emergency_contact': w.emergency_contact,
            'updated_by': actor,
        })

    w.onboarding_status = OnboardingStatus.COMPLETED
    w.record_status = RecordStatus.ACTIVE
    w.employment_status = EmploymentStatus.ACTIVE
    w.confirmed_by = actor
    w.confirmed_at = timezone.now()
    w.edited = True
    w.updated_by = actor
    w.save()

    _audit(actor, 'ONBOARDING_COMPLETED', w.id, worker=w.worker_code, login=w.user.email if w.user else None)
    from apps.organization.staff_admin import shown_to   # Batch A Task 7: finance logins' passwords go via the HR Admin
    return w, (shown_to(actor, w.user.role, temp_password) if w.user_id else temp_password)


def onboarding_pipeline(user, q='', status=''):
    """All workers currently in the onboarding lifecycle."""
    qs, caps = _visible(user)
    if status:
        qs = qs.filter(onboarding_status=status)
    else:
        qs = qs.filter(onboarding_status__in=[OnboardingStatus.PENDING, OnboardingStatus.IN_PROGRESS])
    if q:
        qs = qs.filter(Q(full_name__icontains=q) | Q(worker_code__icontains=q) | Q(user__email__icontains=q))
    return [worker_dict(w, caps) for w in qs[:200]]


# ---------------------------------------------------------------- Phase 2: Documents (hr-plan §11.2)

def list_worker_documents(user, worker_id):
    from apps.documents import services as doc_services
    qs, _ = _visible(user)
    w = qs.get(id=worker_id)
    return doc_services.list_files(user, 'hr.worker', str(w.id))


def upload_worker_document(user, worker_id, file, kind='DOCUMENT', note='', replaces=None):
    from apps.documents import services as doc_services
    qs, _ = _visible(user)
    w = qs.get(id=worker_id)
    return doc_services.upload(user, 'hr.worker', str(w.id), file, kind=kind, note=note, replaces=replaces)


def withdraw_worker_document(user, file_id, reason):
    from apps.documents import services as doc_services
    return doc_services.withdraw(user, file_id, reason)


# ---------------------------------------------------------------- Phase 2: StaffProfile Sync (hr-plan §11.2)

@transaction.atomic
def sync_staff_profiles(actor=None):
    """Copies existing StaffProfile values into WorkerRecord for all linked users, keeping both in sync."""
    from apps.organization.models import StaffProfile
    count = 0
    for w in WorkerRecord.objects.select_for_update().filter(user__isnull=False):
        sp = StaffProfile.objects.filter(user=w.user).first()
        if not sp:
            continue
        changed = False
        if not w.employee_code and sp.employee_code:
            w.employee_code = sp.employee_code
            changed = True
        if not w.designation and sp.designation:
            w.designation = sp.designation
            changed = True
        if not w.qualification and sp.qualification:
            w.qualification = sp.qualification
            changed = True
        if not w.joining_date and sp.joining_date:
            w.joining_date = sp.joining_date
            changed = True
        if not w.emergency_contact and sp.emergency_contact:
            w.emergency_contact = sp.emergency_contact
            changed = True
        if changed:
            w.save(update_fields=['employee_code', 'designation', 'qualification', 'joining_date', 'emergency_contact'])
            count += 1
    return count


# ---------------------------------------------------------------- Phase 2: Joining Requests in HR Workspace

def hr_joining_requests(user, status='PENDING'):
    """HR (onboarding authority) sees every joining request; a Department Admin sees their own department's; nobody else."""
    from apps.organization.models import StaffJoiningRequest
    from apps.organization.roster import joining_row
    qs = StaffJoiningRequest.objects.select_related('department', 'raised_by', 'decided_by', 'created_user')
    if not (access.holds(user, 'hr.manage_onboarding') or is_super(user)):
        depts = access.department_scope(user)
        if not depts:
            raise PermissionError('Joining requests are for HR and the requesting department only.')
        qs = qs.filter(department__code__in=depts)
    if status and status != 'ALL':
        qs = qs.filter(status=status)
    from apps.organization.roster import can_decide_joining
    return [{**joining_row(j), 'can_decide': can_decide_joining(user, j)} for j in qs[:200]]


def hr_decide_joining(actor, request_id, approve, note='', initiate_onboarding=True, department_code=None, role=None,
                      license_number=None):
    """department_code / role / license_number: HR's choice for a self-asked request (Step 19 B1); a department's own
    request keeps what the department asked for."""
    from apps.organization.roster import decide_joining
    j, temp = decide_joining(actor, request_id, approve, note=note, initiate_onboarding=initiate_onboarding,
                             department_code=department_code, role=role, license_number=license_number)
    return j, temp


# ---------------------------------------------------------------- Phase 3: Leave Engine & ESS (hr-plan §12)

DEFAULT_LEAVE_TYPES = [
    {
        'code': LeaveTypeCode.CASUAL,
        'name': 'Casual Leave (CL)',
        'description': 'Short leave for urgent personal matters, rest or family occasions.',
        'annual_quota': 12.0,
        'accrual_mode': AccrualMode.ANNUAL_UPFRONT,
        'is_paid': True,
        'requires_document': False,
        'carry_forward_max': 0,
    },
    {
        'code': LeaveTypeCode.SICK,
        'name': 'Sick / Medical Leave (SL)',
        'description': 'Leave due to personal illness or medical recuperation. Certificate required if > 2 days.',
        'annual_quota': 10.0,
        'accrual_mode': AccrualMode.ANNUAL_UPFRONT,
        'is_paid': True,
        'requires_document': True,
        'carry_forward_max': 0,
    },
    {
        'code': LeaveTypeCode.EARNED,
        'name': 'Earned / Privilege Leave (EL)',
        'description': 'Accrued statutory annual vacation leave (1.25 days per month).',
        'annual_quota': 15.0,
        'accrual_mode': AccrualMode.MONTHLY_PRORATA,
        'is_paid': True,
        'requires_document': False,
        'carry_forward_max': 30,
    },
    {
        'code': LeaveTypeCode.MATERNITY,
        'name': 'Maternity Leave (ML)',
        'description': 'Paid maternity leave for female employees per Maternity Benefit Act (26 weeks).',
        'annual_quota': 180.0,
        'accrual_mode': AccrualMode.ANNUAL_UPFRONT,
        'is_paid': True,
        'requires_document': True,
        'carry_forward_max': 0,
    },
    {
        'code': LeaveTypeCode.PATERNITY,
        'name': 'Paternity Leave (PL)',
        'description': 'Paid paternity leave for male employees upon childbirth.',
        'annual_quota': 15.0,
        'accrual_mode': AccrualMode.ANNUAL_UPFRONT,
        'is_paid': True,
        'requires_document': False,
        'carry_forward_max': 0,
    },
    {
        'code': LeaveTypeCode.COMPENSATORY,
        'name': 'Compensatory Off (CO)',
        'description': 'Compensatory off earned by working extra on a roster holiday or scheduled off day.',
        'annual_quota': 0.0,
        'accrual_mode': AccrualMode.ANNUAL_UPFRONT,
        'is_paid': True,
        'requires_document': False,
        'carry_forward_max': 5,
    },
    {
        'code': LeaveTypeCode.UNPAID,
        'name': 'Loss of Pay (LOP)',
        'description': 'Leave taken without pay when paid quotas are exhausted or for unauthorized absence.',
        'annual_quota': 0.0,
        'accrual_mode': AccrualMode.ANNUAL_UPFRONT,
        'is_paid': False,
        'requires_document': False,
        'carry_forward_max': 0,
    },
]

DEFAULT_HOLIDAYS_2026 = [
    ('2026-01-26', 'Republic Day', 'National Holiday', False),
    ('2026-03-03', 'Holi', 'Festival of Colours', False),
    ('2026-04-03', 'Good Friday', 'Christian Holiday', False),
    ('2026-04-14', 'Dr. B.R. Ambedkar Jayanti', 'Commemoration', False),
    ('2026-05-01', 'May Day', 'International Workers Day', False),
    ('2026-08-15', 'Independence Day', 'National Holiday', False),
    ('2026-10-02', 'Mahatma Gandhi Jayanti', 'National Holiday', False),
    ('2026-10-20', 'Dussehra / Vijayadashami', 'Festival Holiday', False),
    ('2026-11-08', 'Diwali / Deepavali', 'Festival of Lights', False),
    ('2026-12-25', 'Christmas Day', 'Christian Holiday', False),
]


def seed_default_leave_types():
    """The default leave types, created only if missing (one read when they already exist, instead of one per type)."""
    from .models import LeaveType
    have = {lt.code: lt for lt in LeaveType.objects.filter(code__in=[d['code'] for d in DEFAULT_LEAVE_TYPES])}
    for d in DEFAULT_LEAVE_TYPES:
        if d['code'] not in have:
            have[d['code']], _ = LeaveType.objects.get_or_create(code=d['code'], defaults=d)
    return [have[d['code']] for d in DEFAULT_LEAVE_TYPES]


def seed_default_holidays(year=2026):
    from .models import HospitalHoliday
    import datetime
    created = []
    if year == 2026:
        dates = [datetime.date.fromisoformat(d[0]) for d in DEFAULT_HOLIDAYS_2026]
        have = {h.date: h for h in HospitalHoliday.objects.filter(date__in=dates)}   # one read; create only what is missing
        for (dt_str, name, desc, rest), dt in zip(DEFAULT_HOLIDAYS_2026, dates):
            h = have.get(dt) or HospitalHoliday.objects.get_or_create(date=dt, defaults={'name': name, 'description': desc, 'is_restricted': rest})[0]
            created.append(h)
    return created


def calculate_working_days(start_date, end_date, include_holidays=False):
    """Calculates number of working days between start_date and end_date (inclusive), optionally excluding holidays."""
    import datetime
    from .models import HospitalHoliday
    if isinstance(start_date, str):
        start_date = datetime.date.fromisoformat(start_date[:10])
    if isinstance(end_date, str):
        end_date = datetime.date.fromisoformat(end_date[:10])
    if end_date < start_date:
        raise ValueError('End date cannot precede start date.')
    total_days = (end_date - start_date).days + 1
    if include_holidays:
        return float(total_days)
    holiday_count = HospitalHoliday.objects.filter(date__gte=start_date, date__lte=end_date, is_restricted=False).count()
    return float(max(0, total_days - holiday_count))


def _initial_allocation(worker, lt, year, current_month):
    if lt.accrual_mode == AccrualMode.ANNUAL_UPFRONT:
        return float(lt.annual_quota)
    if lt.accrual_mode == AccrualMode.MONTHLY_PRORATA:
        # Pro-rata based on months elapsed or joined
        joining_month = 1
        if worker.joining_date and worker.joining_date.year == year:
            joining_month = worker.joining_date.month
        months = max(1, current_month - joining_month + 1)
        return round(float(lt.annual_quota) * (months / 12.0), 1)
    return 0.0


def ensure_leave_balances(workers, year=None):
    """{worker_id: [LeaveBalance, ...]} for many workers at once: one read of the existing ledger, the missing rows
    created in one bulk insert (same quotas as before). Was ~14 queries per worker."""
    from .models import LeaveType, LeaveBalance
    seed_default_leave_types()
    if year is None:
        year = timezone.localdate().year
    current_date = timezone.localdate()
    current_month = current_date.month if current_date.year == year else 12
    workers = list(workers)
    types = list(LeaveType.objects.filter(is_active=True))
    have = {(b.worker_id, b.leave_type_id): b for b in
            LeaveBalance.objects.filter(worker__in=workers, year=year, leave_type__in=types).select_related('leave_type')}
    missing = [LeaveBalance(worker=w, leave_type=lt, year=year, allocated=_initial_allocation(w, lt, year, current_month),
                            used=0.0, pending=0.0, carry_forward=0.0)
               for w in workers for lt in types if (w.id, lt.id) not in have]
    if missing:
        LeaveBalance.objects.bulk_create(missing, ignore_conflicts=True)
        have = {(b.worker_id, b.leave_type_id): b for b in
                LeaveBalance.objects.filter(worker__in=workers, year=year, leave_type__in=types).select_related('leave_type')}
    return {w.id: [have[(w.id, lt.id)] for lt in types if (w.id, lt.id) in have] for w in workers}


def get_or_create_leave_balances(worker, year=None):
    """Ensures leave balance ledger exists for the given worker and year, applying annual or pro-rata quotas."""
    return ensure_leave_balances([worker], year)[worker.id]


def leave_balance_dict(b):
    return {
        'id': str(b.id),
        'code': b.leave_type.code,
        'name': b.leave_type.name,
        'description': b.leave_type.description,
        'annualQuota': float(b.leave_type.annual_quota),
        'allocated': float(b.allocated),
        'carryForward': float(b.carry_forward),
        'used': float(b.used),
        'pending': float(b.pending),
        'available': b.available,
        'isPaid': b.leave_type.is_paid,
        'requiresDocument': b.leave_type.requires_document,
        'year': b.year,
    }


def get_my_self_service_summary(user):
    """Authoritative self-service payload for the logged-in staff member."""
    if not user or not getattr(user, 'is_authenticated', False) or not user.is_active:
        raise PermissionError('Authentication required.')
    from .models import WorkerRecord, HospitalHoliday
    from apps.organization.models import StaffLeaveRequest
    w = WorkerRecord.objects.select_related('primary_department', 'reporting_manager').filter(user=user).first()
    if not w:
        # Auto-create draft worker record if missing
        from .services import _ensure_worker_for_login
        w = _ensure_worker_for_login(user)

    year = timezone.localdate().year
    seed_default_holidays(year)
    balances = get_or_create_leave_balances(w, year)

    today = timezone.localdate()
    holidays = HospitalHoliday.objects.filter(date__gte=today).order_by('date')[:5]

    leave_requests = StaffLeaveRequest.objects.filter(user=user).select_related('department', 'leave_type', 'swap_with', 'decided_by').order_by('-raised_at')[:15]

    from apps.documents import services as doc_services
    docs = doc_services.list_files(user, 'hr.worker', str(w.id))

    return {
        'worker': {
            'id': str(w.id),
            'workerCode': w.worker_code,
            'employeeCode': w.employee_code,
            'fullName': w.full_name,
            'designation': w.designation,
            'qualification': w.qualification,
            'joiningDate': w.joining_date.isoformat() if w.joining_date else None,
            'emergencyContact': w.emergency_contact,
            'engagementType': w.engagement_type,
            'engagementLabel': w.get_engagement_type_display(),
            'employmentStatus': w.employment_status,
            'department': {'code': w.primary_department.code, 'name': w.primary_department.name} if w.primary_department else None,
            'reportingManager': w.reporting_manager.full_name if w.reporting_manager else None,
        },
        'balances': [leave_balance_dict(b) for b in balances],
        'holidays': [{
            'id': str(h.id),
            'date': h.date.isoformat(),
            'name': h.name,
            'description': h.description,
            'isRestricted': h.is_restricted,
        } for h in holidays],
        'leaveRequests': [{
            'id': str(r.id),
            'kind': r.kind,
            'leaveTypeCode': r.leave_type.code if r.leave_type else None,
            'leaveTypeName': r.leave_type.name if r.leave_type else ('Shift Swap' if r.kind == 'SWAP' else 'General Leave'),
            'start': r.start.isoformat(),
            'end': r.end.isoformat(),
            'daysCount': float(r.days_count),
            'reason': r.reason,
            'status': r.status,
            'isPolicyException': r.is_policy_exception,
            'hrEscalated': r.hr_escalated,
            'escalationReason': r.escalation_reason,
            'documentRef': r.document_ref,
            'swapWith': (r.swap_with.get_full_name() or r.swap_with.username) if r.swap_with else None,
            'raisedAt': r.raised_at.isoformat(),
            'decidedBy': (r.decided_by.get_full_name() or r.decided_by.username) if r.decided_by else None,
            'decidedAt': r.decided_at.isoformat() if r.decided_at else None,
            'decisionNote': r.decision_note,
        } for r in leave_requests],
        'documents': docs,
    }


@transaction.atomic
def apply_leave_self_service(user, leave_type_code, start, end, reason, swap_with_id=None, is_exception=False, document_file=None):
    """Self-service leave application with balance checks, policy exception routing, and optional document attachment."""
    if not user or not getattr(user, 'is_authenticated', False) or not user.is_active:
        raise PermissionError('Authentication required.')
    import datetime
    from .models import WorkerRecord, LeaveType, LeaveBalance
    from apps.organization.models import StaffLeaveRequest, StaffDepartmentAssignment, StaffRequestStatus

    w = WorkerRecord.objects.select_for_update().filter(user=user).first()
    if not w:
        raise ValueError('No worker record found for this staff member.')

    s = datetime.date.fromisoformat(str(start)[:10])
    e = datetime.date.fromisoformat(str(end)[:10])
    if e < s:
        raise ValueError('Leave end date cannot precede start date.')
    if len((reason or '').strip()) < 5:
        raise ValueError('Please provide a reason with at least 5 characters.')

    dept = w.primary_department
    if not dept:
        assign = StaffDepartmentAssignment.objects.filter(user=user, is_active=True).first()
        if assign:
            dept = assign.department
    if not dept:
        raise ValueError('No department assigned for this staff member.')

    days = calculate_working_days(s, e, include_holidays=False)
    if days <= 0:
        days = float((e - s).days + 1)

    seed_default_leave_types()
    lt = LeaveType.objects.filter(code=leave_type_code, is_active=True).first()
    if not lt:
        raise ValueError(f'Invalid leave type code: {leave_type_code}.')

    # Handle document attachment
    doc_ref = ''
    if document_file:
        from apps.documents import services as doc_services
        saved_doc = doc_services.upload(
            user, 'hr.worker', str(w.id), document_file,
            kind='MEDICAL_FITNESS' if lt.code == LeaveTypeCode.SICK else 'OTHER',
            note=f'Attached to {lt.name} request ({s} to {e})',
        )
        doc_ref = str(saved_doc.get('id') or '')

    if lt.requires_document and days > 2 and not doc_ref:
        raise ValueError(f'Medical certificate or document proof is mandatory for {lt.name} exceeding 2 days.')

    # Check leave balance
    bal = LeaveBalance.objects.select_for_update().filter(worker=w, leave_type=lt, year=s.year).first()
    if not bal:
        get_or_create_leave_balances(w, s.year)
        bal = LeaveBalance.objects.select_for_update().get(worker=w, leave_type=lt, year=s.year)

    avail = bal.available
    hr_escalated = False
    escalation_reason = ''

    if days > avail:
        if not is_exception and lt.is_paid and lt.code != LeaveTypeCode.UNPAID:
            raise ValueError(f'Insufficient leave balance. You have {avail:.1f} days available, but requested {days:.1f} days. Submit as a Policy Exception to request HR approval.')
        is_exception = True
        hr_escalated = True
        escalation_reason = f'Policy Exception: requested {days:.1f} days exceeding available balance of {avail:.1f} days.'

    # Reserve pending
    bal.pending = bal.pending + Decimal(str(days))
    bal.save(update_fields=['pending'])

    other_user = None
    if swap_with_id:
        from apps.accounts.models import User
        other_user = User.objects.filter(id=swap_with_id, is_active=True).first()

    req = StaffLeaveRequest.objects.create(
        department=dept,
        user=user,
        kind='SWAP' if other_user else 'LEAVE',
        start=s,
        end=e,
        swap_with=other_user,
        reason=reason.strip()[:255],
        status=StaffRequestStatus.PENDING,
        raised_by=user,
        leave_type=lt,
        days_count=days,
        document_ref=doc_ref,
        is_policy_exception=is_exception,
        hr_escalated=hr_escalated,
        escalation_reason=escalation_reason,
    )

    _audit(user, 'STAFF_LEAVE_APPLIED', w.id, request_id=str(req.id), leave_type=lt.code, days=days, is_exception=is_exception)
    return req


@transaction.atomic
def withdraw_leave_self_service(user, request_id):
    """Permits an employee to withdraw their own pending leave request, releasing reserved quota."""
    if not user or not getattr(user, 'is_authenticated', False) or not user.is_active:
        raise PermissionError('Authentication required.')
    from .models import WorkerRecord, LeaveBalance
    from apps.organization.models import StaffLeaveRequest, StaffRequestStatus

    r = StaffLeaveRequest.objects.select_for_update().select_related('department', 'leave_type', 'user').get(id=request_id)
    if r.user_id != user.id and not access.holds(user, 'hr.manage_leave'):
        raise PermissionError('You can only withdraw your own leave requests.')
    if r.status != StaffRequestStatus.PENDING:
        raise ValueError(f'This request is already {r.get_status_display().lower()} and cannot be withdrawn.')

    if r.leave_type and r.kind == 'LEAVE':
        w = WorkerRecord.objects.filter(user=r.user).first()
        if w:
            bal = LeaveBalance.objects.select_for_update().filter(worker=w, leave_type=r.leave_type, year=r.start.year).first()
            if bal:
                bal.pending = max(Decimal('0.0'), bal.pending - r.days_count)
                bal.save(update_fields=['pending'])

    r.status = StaffRequestStatus.WITHDRAWN
    r.save(update_fields=['status'])

    _audit(user, 'STAFF_LEAVE_WITHDRAWN', r.id, request_id=str(r.id), days=float(r.days_count))
    return r


def upload_my_permitted_document(user, file, kind='OTHER', note=''):
    """Self-service upload for permitted personal and qualification proofs."""
    if not user or not getattr(user, 'is_authenticated', False) or not user.is_active:
        raise PermissionError('Authentication required.')
    from .models import WorkerRecord
    from apps.documents import services as doc_services

    w = WorkerRecord.objects.filter(user=user).first()
    if not w:
        raise ValueError('No worker record found for this staff member.')

    # Allowed self-service document kinds
    allowed = {'EDUCATION_CERTIFICATE', 'EXPERIENCE_LETTER', 'MEDICAL_FITNESS', 'TRAINING_CERTIFICATE', 'OTHER'}
    if kind not in allowed:
        raise ValueError(f'Document kind "{kind}" is not permitted for self-service upload. Contact HR.')

    return doc_services.upload(user, 'hr.worker', str(w.id), file, kind=kind, note=note)


def get_escalated_leave_requests(user):
    """Returns leave requests requiring HR Admin intervention: policy exceptions, department head requests, or waiting > 48h."""
    from apps.organization.authority import holds
    from apps.organization.models import StaffLeaveRequest, StaffRequestStatus
    from apps.organization.roster import leave_escalated

    if not (access.holds(user, 'hr.manage_leave') or holds(user, 'decide_escalated_leave')):
        raise PermissionError('Only HR Admin or Escalation Authority may review escalated leave.')

    out = []
    qs = StaffLeaveRequest.objects.filter(status=StaffRequestStatus.PENDING).select_related('department', 'user', 'leave_type', 'swap_with', 'raised_by')
    for r in qs:
        escalated, why = leave_escalated(r)
        if escalated or r.is_policy_exception or r.hr_escalated:
            out.append({
                'id': str(r.id),
                'workerName': (r.user.get_full_name() or r.user.username),
                'department': {'code': r.department.code, 'name': r.department.name},
                'kind': r.kind,
                'leaveTypeCode': r.leave_type.code if r.leave_type else None,
                'leaveTypeName': r.leave_type.name if r.leave_type else ('Swap' if r.kind == 'SWAP' else 'Leave'),
                'start': r.start.isoformat(),
                'end': r.end.isoformat(),
                'daysCount': float(r.days_count),
                'reason': r.reason,
                'isPolicyException': r.is_policy_exception,
                'hrEscalated': r.hr_escalated,
                'escalationReason': r.escalation_reason or why,
                'documentRef': r.document_ref,
                'raisedBy': (r.raised_by.get_full_name() or r.raised_by.username) if r.raised_by else '',
                'raisedAt': r.raised_at.isoformat(),
            })
    return out


@transaction.atomic
def decide_escalated_leave_hr(actor, request_id, approve, note=''):
    """Decides an escalated leave request in HR."""
    from apps.organization.authority import holds
    if not (access.holds(actor, 'hr.manage_leave') or holds(actor, 'decide_escalated_leave')):
        raise PermissionError('Only HR Admin or Escalation Authority may decide escalated leave.')

    from apps.organization.roster import decide_request
    return decide_request(actor, request_id, approve, note=note)


def get_leave_balances_overview(user, department_code=None, year=None):
    """Hospital-wide or department-scoped leave balance ledger for HR."""
    from .models import WorkerRecord, LeaveBalance, LeaveType
    from apps.accounts.models import RoleType

    if not (access.holds(user, 'hr.view_leave_balances') or access.holds(user, 'hr.manage_leave')):
        if user.role != RoleType.DEPARTMENT_ADMIN:
            raise PermissionError('Permission denied to view staff leave balances.')

    if year is None:
        year = timezone.localdate().year

    seed_default_leave_types()
    qs = WorkerRecord.objects.filter(record_status=RecordStatus.ACTIVE).select_related('primary_department')
    if department_code:
        qs = qs.filter(primary_department__code=department_code)
    elif user.role == RoleType.DEPARTMENT_ADMIN:
        depts = access.department_scope(user)
        qs = qs.filter(primary_department__code__in=depts)

    types = list(LeaveType.objects.filter(is_active=True).order_by('code'))
    rows = []
    workers = list(qs[:200])
    by_worker = ensure_leave_balances(workers, year)
    for w in workers:
        balances = by_worker[w.id]
        b_map = {b.leave_type.code: b for b in balances}
        rows.append({
            'workerId': str(w.id),
            'workerCode': w.worker_code,
            'employeeCode': w.employee_code,
            'name': w.full_name,
            'department': w.primary_department.name if w.primary_department else '—',
            'departmentCode': w.primary_department.code if w.primary_department else '',
            'designation': w.designation,
            'balances': {
                code: {
                    'allocated': float(b_map[code].allocated),
                    'used': float(b_map[code].used),
                    'pending': float(b_map[code].pending),
                    'available': b_map[code].available,
                } for code in b_map
            }
        })

    return {
        'year': year,
        'types': [{'code': t.code, 'name': t.name, 'isPaid': t.is_paid} for t in types],
        'rows': rows,
    }


def get_holidays(year=None):
    from .models import HospitalHoliday
    if year is None:
        year = timezone.localdate().year
    seed_default_holidays(year)
    holidays = HospitalHoliday.objects.filter(date__year=year).order_by('date')
    return [{
        'id': str(h.id),
        'date': h.date.isoformat(),
        'name': h.name,
        'description': h.description,
        'isRestricted': h.is_restricted,
    } for h in holidays]


def create_holiday(actor, date_val, name, description='', is_restricted=False):
    access.require(actor, 'hr.manage_leave')
    import datetime
    from .models import HospitalHoliday
    dt = datetime.date.fromisoformat(str(date_val)[:10])
    h = HospitalHoliday.objects.create(
        date=dt, name=str(name).strip()[:100], description=str(description).strip()[:255], is_restricted=bool(is_restricted)
    )
    _audit(actor, 'HOSPITAL_HOLIDAY_CREATED', h.id, date=dt.isoformat(), name=h.name)
    return {
        'id': str(h.id),
        'date': h.date.isoformat(),
        'name': h.name,
        'description': h.description,
        'isRestricted': h.is_restricted,
    }


# ---------------------------------------------------------------- Phase 4: Attendance & Workforce Tracking

DEFAULT_SHIFT_TIMINGS = [
    ('M', 'Morning Shift', '08:00', '16:00', 15, Decimal('4.00'), Decimal('7.50')),
    ('E', 'Evening Shift', '14:00', '22:00', 15, Decimal('4.00'), Decimal('7.50')),
    ('N', 'Night Shift', '22:00', '06:00', 15, Decimal('4.00'), Decimal('7.50')),
    ('G', 'General Day Shift', '09:00', '17:00', 15, Decimal('4.00'), Decimal('7.50')),
]


def seed_default_shift_timings():
    """Seeds standardized hospital shift timings if absent."""
    import datetime
    have = set(ShiftTiming.objects.filter(code__in=[t[0] for t in DEFAULT_SHIFT_TIMINGS]).values_list('code', flat=True))
    for code, name, start_str, end_str, grace, half_day, full_day in DEFAULT_SHIFT_TIMINGS:
        if code in have:          # one read when they all exist (was one query per shift, on every page view)
            continue
        st = datetime.time.fromisoformat(start_str)
        et = datetime.time.fromisoformat(end_str)
        ShiftTiming.objects.get_or_create(
            code=code,
            defaults={
                'name': name,
                'start_time': st,
                'end_time': et,
                'grace_period_minutes': grace,
                'half_day_min_hours': half_day,
                'full_day_min_hours': full_day,
                'is_active': True,
            }
        )


def serialize_attendance_record(rec):
    """Formats an AttendanceRecord into a frontend-safe dict."""
    return {
        'id': str(rec.id),
        'workerId': str(rec.worker_id),
        'workerCode': rec.worker.worker_code,
        'workerName': rec.worker.full_name,
        'department': rec.worker.primary_department.name if rec.worker.primary_department else '—',
        'departmentCode': rec.worker.primary_department.code if rec.worker.primary_department else '',
        'designation': rec.worker.designation or '',
        'date': rec.date.isoformat(),
        'shiftCode': rec.shift_code,
        'checkIn': rec.check_in.isoformat() if rec.check_in else None,
        'checkOut': rec.check_out.isoformat() if rec.check_out else None,
        'status': rec.status,
        'lateMinutes': rec.late_minutes,
        'workedHours': float(rec.worked_hours),
        'overtimeHours': float(rec.overtime_hours),
        'isOvertimeApproved': rec.is_overtime_approved,
        'source': rec.source,
        'notes': rec.notes,
        'ipAddress': rec.ip_address,
        'deviceInfo': rec.device_info,
    }


def hospital_name():
    """The hospital's name for HR documents (client onboarding: a client copy uses its own; the demo keeps North Hospital)."""
    try:
        from apps.onboarding.brand import name
        return name()
    except Exception:
        return 'North Hospital'


def _duty_of(worker):
    """Shift duty, general duty or on call (client onboarding, set by HR on the staff record). 'SHIFT' when not set."""
    try:
        from apps.onboarding.duty import duty_of
        return duty_of(worker)
    except Exception:   # onboarding not installed: everyone is on shift duty, as before
        return 'SHIFT'


def get_or_create_daily_attendance(worker, target_date):
    """Retrieves or provisions the daily attendance record for a worker against published rosters and leaves.
    Only for actions (punch, marking, a correction): viewing a day never creates a record (gap §30.10 H1)."""
    seed_default_shift_timings()
    rec = AttendanceRecord.objects.filter(worker=worker, date=target_date).first()
    if rec:
        return rec
    shift_code, roster_shift, status = _derive_day(worker, target_date)
    return AttendanceRecord.objects.create(
        worker=worker,
        date=target_date,
        shift_code=shift_code,
        roster_shift=roster_shift,
        status=status,
        source=AttendanceSource.SYSTEM_SYNC
    )


def unmarked_day_row(worker, target_date):
    """How a day with no attendance record reads, without saving anything: leave, holiday or off when that is known,
    otherwise NOT_MARKED (never Absent: nobody recorded an absence)."""
    shift_code, _roster, status = _derive_day(worker, target_date)
    dept = worker.primary_department
    return {
        'id': None, 'workerId': str(worker.id), 'workerCode': worker.worker_code, 'workerName': worker.full_name,
        'department': dept.name if dept else '—', 'departmentCode': dept.code if dept else '',
        'designation': worker.designation or '', 'date': target_date.isoformat(), 'shiftCode': shift_code,
        'checkIn': None, 'checkOut': None,
        'status': 'NOT_MARKED' if status == AttendanceStatus.ABSENT else status,
        'lateMinutes': 0, 'workedHours': 0.0, 'overtimeHours': 0.0, 'isOvertimeApproved': False,
        'source': '', 'notes': '', 'ipAddress': '', 'deviceInfo': '',
    }


def _derive_day(worker, target_date):
    """(shift code, roster shift, status) for a day from rosters, approved leave, scheduled off and holidays. Status
    ABSENT here means only that nothing else applies."""
    # 1. Check scheduled RosterShift
    shift_code = 'G'
    roster_shift = None
    if worker.user:
        from apps.organization.models import RosterShift, StaffProfile
        r_shift = RosterShift.objects.filter(user=worker.user, day=target_date).select_related('roster').first()
        if r_shift:
            roster_shift = r_shift
            shift_code = r_shift.code
        else:
            profile = StaffProfile.objects.filter(user=worker.user).first()
            if profile and profile.default_shift:
                shift_code = profile.default_shift

    duty = _duty_of(worker)
    if duty == 'GENERAL' and not roster_shift:
        shift_code = 'G'              # general duty: office hours unless a roster says otherwise

    status = AttendanceStatus.ABSENT

    # 2. Check Approved Leave
    if worker.user:
        from apps.organization.models import StaffLeaveRequest
        on_leave = StaffLeaveRequest.objects.filter(
            user=worker.user,
            status='APPROVED',
            start__lte=target_date,
            end__gte=target_date
        ).exists()
        if on_leave:
            status = AttendanceStatus.ON_LEAVE
            shift_code = 'L'

    # 3. Check Scheduled Off
    if shift_code == 'O':
        status = AttendanceStatus.OFF

    # 4. Check Hospital Holiday (if not already leave or off)
    if status == AttendanceStatus.ABSENT:
        is_holiday = HospitalHoliday.objects.filter(date=target_date).exists()
        if is_holiday:
            status = AttendanceStatus.HOLIDAY

    if duty == 'ON_CALL' and not roster_shift and status == AttendanceStatus.ABSENT:
        status, shift_code = AttendanceStatus.OFF, 'O'   # on call / visiting: not absent for not being rostered
    return shift_code, roster_shift, status


@transaction.atomic
def self_service_check_in(user, ip_address='', device_info=''):
    """Punch in from employee self-service portal with 15-minute grace period evaluation."""
    w = WorkerRecord.objects.filter(user=user, record_status=RecordStatus.ACTIVE).first()
    if not w:
        raise PermissionError('You do not have an active employee master record.')

    today = timezone.localdate()
    now = timezone.now()
    seed_default_shift_timings()

    rec = AttendanceRecord.objects.select_for_update().filter(worker=w, date=today).first()
    if not rec:
        rec = get_or_create_daily_attendance(w, today)
        rec = AttendanceRecord.objects.select_for_update().get(id=rec.id)

    if rec.check_in:
        raise ValueError(f"You have already checked in today at {timezone.localtime(rec.check_in).strftime('%H:%M')}.")

    timing = ShiftTiming.objects.filter(code=rec.shift_code).first() or ShiftTiming.objects.filter(code='G').first()

    rec.check_in = now
    rec.source = AttendanceSource.SELF_SERVICE
    rec.ip_address = str(ip_address)[:45]
    rec.device_info = str(device_info)[:150]

    if timing and not (_duty_of(w) == 'ON_CALL' and not rec.roster_shift_id):   # on call: never late
        import datetime
        shift_start = timezone.make_aware(datetime.datetime.combine(today, timing.start_time))
        grace_limit = shift_start + datetime.timedelta(minutes=timing.grace_period_minutes)

        if now > grace_limit:
            rec.status = AttendanceStatus.LATE
            rec.late_minutes = max(0, int((now - shift_start).total_seconds() / 60))
        else:
            rec.status = AttendanceStatus.PRESENT
            rec.late_minutes = 0
    else:
        rec.status = AttendanceStatus.PRESENT

    rec.save()
    _audit(user, 'ATTENDANCE_CHECK_IN', w.id, date=today.isoformat(), status=rec.status, late=rec.late_minutes)
    return serialize_attendance_record(rec)


@transaction.atomic
def self_service_check_out(user):
    """Punch out from employee self-service portal, calculating worked and overtime hours."""
    w = WorkerRecord.objects.filter(user=user, record_status=RecordStatus.ACTIVE).first()
    if not w:
        raise PermissionError('You do not have an active employee master record.')

    today = timezone.localdate()
    now = timezone.now()
    rec = AttendanceRecord.objects.select_for_update().filter(worker=w, date=today).first()
    if not rec or not rec.check_in:
        raise ValueError('You must check in before checking out.')
    if rec.check_out:
        raise ValueError(f"You have already checked out today at {timezone.localtime(rec.check_out).strftime('%H:%M')}.")

    timing = ShiftTiming.objects.filter(code=rec.shift_code).first() or ShiftTiming.objects.filter(code='G').first()

    rec.check_out = now
    duration_hours = max(0.0, (now - rec.check_in).total_seconds() / 3600.0)
    rec.worked_hours = round(Decimal(str(duration_hours)), 2)

    # Half day evaluation
    if timing and Decimal(str(duration_hours)) < timing.half_day_min_hours:
        rec.status = AttendanceStatus.HALF_DAY

    # Overtime evaluation (> 8.0 hours)
    std_duration = Decimal('8.00')
    if Decimal(str(duration_hours)) > std_duration:
        rec.overtime_hours = round(Decimal(str(duration_hours)) - std_duration, 2)

    rec.save()
    _audit(user, 'ATTENDANCE_CHECK_OUT', w.id, date=today.isoformat(), worked_hours=float(rec.worked_hours), ot=float(rec.overtime_hours))
    return serialize_attendance_record(rec)


def get_my_attendance_summary(user, month=None, year=None):
    """Monthly attendance calendar & today punch state for self-service portal."""
    w = WorkerRecord.objects.filter(user=user, record_status=RecordStatus.ACTIVE).select_related('primary_department').first()
    if not w:
        return {'worker': None, 'today': None, 'history': [], 'corrections': []}

    today = timezone.localdate()
    now_year = int(year) if year else today.year
    now_month = int(month) if month else today.month

    today_rec = AttendanceRecord.objects.filter(worker=w, date=today).first()   # viewing writes nothing (H1)
    records = AttendanceRecord.objects.filter(
        worker=w, date__year=now_year, date__month=now_month
    ).order_by('-date')

    corrections = AttendanceCorrectionRequest.objects.filter(worker=w).order_by('-raised_at')[:20]

    return {
        'worker': {
            'id': str(w.id),
            'workerCode': w.worker_code,
            'fullName': w.full_name,
            'designation': w.designation,
            'department': w.primary_department.name if w.primary_department else '—',
        },
        'today': serialize_attendance_record(today_rec) if today_rec else unmarked_day_row(w, today),
        'history': [serialize_attendance_record(r) for r in records],
        'corrections': [{
            'id': str(c.id),
            'date': c.date.isoformat(),
            'requestedShift': c.requested_shift_code,
            'requestedCheckIn': c.requested_check_in.isoformat() if c.requested_check_in else None,
            'requestedCheckOut': c.requested_check_out.isoformat() if c.requested_check_out else None,
            'reasonCategory': c.reason_category,
            'explanation': c.explanation,
            'status': c.status,
            'raisedAt': c.raised_at.isoformat(),
            'decisionNote': c.decision_note,
            'decidedBy': _name(c.decided_by),
            'hrEscalated': c.hr_escalated,
            'escalationReason': c.escalation_reason,
        } for c in corrections],
    }


@transaction.atomic
def raise_attendance_correction(user, date_val, requested_shift='G', requested_check_in=None, requested_check_out=None, reason_category='PUNCH_FORGOTTEN', explanation=''):
    """Submits an attendance regularization request with escalation for department heads."""
    import datetime
    w = WorkerRecord.objects.filter(user=user, record_status=RecordStatus.ACTIVE).select_related('primary_department').first()
    if not w:
        raise PermissionError('Only active employees can request attendance corrections.')
    if not w.primary_department:
        raise ValueError('Employee must have an assigned department to request corrections.')

    dt = datetime.date.fromisoformat(str(date_val)[:10])
    if dt > timezone.localdate():
        raise ValueError('Cannot request attendance correction for future dates.')

    exp = _reason(explanation, 'explanation for correction')
    rec = get_or_create_daily_attendance(w, dt)

    if AttendanceCorrectionRequest.objects.filter(worker=w, date=dt, status='PENDING').exists():
        raise ValueError(f'A pending correction request already exists for {dt}.')

    in_dt = None
    if requested_check_in:
        in_dt = timezone.datetime.fromisoformat(str(requested_check_in).replace('Z', '+00:00'))
        if timezone.is_naive(in_dt):
            in_dt = timezone.make_aware(in_dt)

    out_dt = None
    if requested_check_out:
        out_dt = timezone.datetime.fromisoformat(str(requested_check_out).replace('Z', '+00:00'))
        if timezone.is_naive(out_dt):
            out_dt = timezone.make_aware(out_dt)

    # Escalation rule: if user is Department Admin or Head of Dept, route to HR Admin
    is_head = (user.role == RoleType.DEPARTMENT_ADMIN)
    req = AttendanceCorrectionRequest.objects.create(
        worker=w,
        attendance_record=rec,
        date=dt,
        requested_shift_code=requested_shift or rec.shift_code,
        requested_check_in=in_dt,
        requested_check_out=out_dt,
        reason_category=reason_category,
        explanation=exp,
        status='PENDING',
        department=w.primary_department,
        raised_by=user,
        hr_escalated=is_head,
        escalation_reason='Department head attendance regularization' if is_head else ''
    )

    _audit(user, 'ATTENDANCE_CORRECTION_RAISED', w.id, date=dt.isoformat(), reason=reason_category, escalated=is_head)
    return {
        'id': str(req.id),
        'status': req.status,
        'date': req.date.isoformat(),
        'hrEscalated': req.hr_escalated,
        'message': 'Attendance correction submitted for review.'
    }


@transaction.atomic
def decide_attendance_correction(actor, request_id, approved, decision_note=''):
    """Decides an attendance correction with permission check and audit trail."""
    from apps.organization.authority import holds
    req = AttendanceCorrectionRequest.objects.select_for_update().filter(id=request_id).select_related('worker', 'department', 'attendance_record').first()
    if not req:
        raise ValueError('Correction request not found.')
    if req.status != 'PENDING':
        raise ValueError(f'Request is already {req.status.lower()}.')

    is_hr = access.holds(actor, 'hr.manage_attendance') or holds(actor, 'decide_attendance_correction')
    dept_code = req.department.code
    is_dept_admin = (actor.role == RoleType.DEPARTMENT_ADMIN and dept_code in access.department_scope(actor))

    if req.hr_escalated:
        if not is_hr:
            raise PermissionError('This request is escalated to HR Admin.')
    else:
        if not (is_dept_admin or is_hr):
            raise PermissionError('Only the department admin or HR admin can decide this request.')

    note = (decision_note or '').strip()[:255]
    if not approved and not note:
        raise ValueError('Provide a reason for rejecting the correction.')

    req.status = 'APPROVED' if approved else 'REJECTED'
    req.decided_by = actor
    req.decided_at = timezone.now()
    req.decision_note = note
    req.save()

    if approved:
        rec = req.attendance_record or get_or_create_daily_attendance(req.worker, req.date)
        rec.shift_code = req.requested_shift_code
        if req.requested_check_in:
            rec.check_in = req.requested_check_in
        if req.requested_check_out:
            rec.check_out = req.requested_check_out

        if rec.check_in and rec.check_out:
            hrs = max(0.0, (rec.check_out - rec.check_in).total_seconds() / 3600.0)
            rec.worked_hours = round(Decimal(str(hrs)), 2)
            if hrs >= 7.5:
                rec.status = AttendanceStatus.PRESENT
            elif hrs >= 4.0:
                rec.status = AttendanceStatus.HALF_DAY
            else:
                rec.status = AttendanceStatus.PRESENT
        elif rec.check_in:
            rec.status = AttendanceStatus.PRESENT

        rec.source = AttendanceSource.CORRECTION
        rec.notes = f"Regularized by {_name(actor)}: {note}"
        rec.save()

    _audit(actor, 'ATTENDANCE_CORRECTION_DECIDED', req.worker.id, date=req.date.isoformat(), decision=req.status, note=note)
    return {
        'id': str(req.id),
        'status': req.status,
        'decisionNote': req.decision_note,
        'message': f"Correction request {req.status.lower()}."
    }


def get_pending_corrections(actor, department_code=None):
    """Returns pending attendance corrections for department or HR review."""
    from apps.organization.authority import holds
    is_hr = access.holds(actor, 'hr.manage_attendance') or holds(actor, 'decide_attendance_correction')

    qs = AttendanceCorrectionRequest.objects.filter(status='PENDING').select_related('worker', 'department', 'raised_by')
    if department_code:
        qs = qs.filter(department__code=department_code)
    elif actor.role == RoleType.DEPARTMENT_ADMIN and not is_hr:
        depts = access.department_scope(actor)
        qs = qs.filter(department__code__in=depts)

    now = timezone.now()
    results = []
    for c in qs:
        # Check if waiting > 48h and needs escalation
        waiting_hours = (now - c.raised_at).total_seconds() / 3600.0
        escalated = c.hr_escalated or (waiting_hours > 48.0)
        reason = c.escalation_reason
        if waiting_hours > 48.0 and not reason:
            reason = 'Awaiting department action for over 48 hours'

        results.append({
            'id': str(c.id),
            'workerId': str(c.worker_id),
            'workerCode': c.worker.worker_code,
            'workerName': c.worker.full_name,
            'department': c.department.name,
            'departmentCode': c.department.code,
            'date': c.date.isoformat(),
            'requestedShift': c.requested_shift_code,
            'requestedCheckIn': c.requested_check_in.isoformat() if c.requested_check_in else None,
            'requestedCheckOut': c.requested_check_out.isoformat() if c.requested_check_out else None,
            'reasonCategory': c.reason_category,
            'explanation': c.explanation,
            'raisedBy': _name(c.raised_by),
            'raisedAt': c.raised_at.isoformat(),
            'hrEscalated': escalated,
            'escalationReason': reason,
        })
    return results


def get_daily_attendance_sheet(actor, date_val=None, department_code=None):
    """Daily workforce attendance register with status KPIs and department filtering."""
    import datetime
    if date_val:
        dt = datetime.date.fromisoformat(str(date_val)[:10])
    else:
        dt = timezone.localdate()

    seed_default_shift_timings()
    from apps.accounts.models import RoleType
    is_hr = access.holds(actor, 'hr.view_attendance') or access.holds(actor, 'hr.manage_attendance')
    if not is_hr:
        if actor.role != RoleType.DEPARTMENT_ADMIN:
            raise PermissionError('Permission denied to view attendance sheets.')

    qs = WorkerRecord.objects.filter(record_status=RecordStatus.ACTIVE).select_related('primary_department', 'user')
    if department_code:
        qs = qs.filter(primary_department__code=department_code)
    elif actor.role == RoleType.DEPARTMENT_ADMIN and not is_hr:
        depts = access.department_scope(actor)
        qs = qs.filter(primary_department__code__in=depts)

    rows = []
    present_cnt = 0
    late_cnt = 0
    half_cnt = 0
    absent_cnt = 0
    leave_cnt = 0
    holiday_cnt = 0
    total_ot = Decimal('0.00')

    workers = list(qs[:250])
    # the day's existing rows for everyone in one query; a row is only created for someone without one yet
    existing = {r.worker_id: r for r in AttendanceRecord.objects.filter(worker__in=workers, date=dt)
                .select_related('worker', 'worker__primary_department', 'worker__user')}
    not_marked_cnt = 0
    for w in workers:
        rec = existing.get(w.id)
        if rec is None:               # nothing recorded: show it, save nothing (gap §30.10 H1)
            row = unmarked_day_row(w, dt)
            if row['status'] == 'NOT_MARKED':
                not_marked_cnt += 1
            elif row['status'] == AttendanceStatus.ON_LEAVE:
                leave_cnt += 1
            elif row['status'] == AttendanceStatus.HOLIDAY:
                holiday_cnt += 1
            rows.append(row)
            continue
        if rec.status == AttendanceStatus.PRESENT:
            present_cnt += 1
        elif rec.status == AttendanceStatus.LATE:
            late_cnt += 1
        elif rec.status == AttendanceStatus.HALF_DAY:
            half_cnt += 1
        elif rec.status == AttendanceStatus.ABSENT:
            absent_cnt += 1
        elif rec.status == AttendanceStatus.ON_LEAVE:
            leave_cnt += 1
        elif rec.status == AttendanceStatus.HOLIDAY:
            holiday_cnt += 1

        total_ot += Decimal(str(rec.overtime_hours or '0.00'))
        rows.append(serialize_attendance_record(rec))

    pending_corrections = AttendanceCorrectionRequest.objects.filter(status='PENDING')
    if department_code:
        pending_corrections = pending_corrections.filter(department__code=department_code)
    elif actor.role == RoleType.DEPARTMENT_ADMIN and not is_hr:
        pending_corrections = pending_corrections.filter(department__code__in=access.department_scope(actor))

    return {
        'date': dt.isoformat(),
        'department': department_code or 'ALL',
        'kpis': {
            'totalScheduled': len(rows),
            'present': present_cnt,
            'late': late_cnt,
            'halfDay': half_cnt,
            'absent': absent_cnt,
            'notMarked': not_marked_cnt,
            'onLeave': leave_cnt,
            'holiday': holiday_cnt,
            'totalOvertimeHours': float(total_ot),
            'pendingCorrections': pending_corrections.count(),
        },
        'rows': rows,
    }


@transaction.atomic
def mark_department_attendance(actor, department_code, date_val, records):
    """Supervisor marks or adjusts shift attendance records for their department roster."""
    import datetime
    from apps.organization.models import Department
    dept = Department.objects.filter(code=department_code).first()
    if not dept:
        raise ValueError('Department not found.')

    is_hr = access.holds(actor, 'hr.manage_attendance')
    is_dept_admin = (actor.role == RoleType.DEPARTMENT_ADMIN and department_code in access.department_scope(actor))
    if not (is_hr or is_dept_admin):
        raise PermissionError('Permission denied to mark department attendance.')

    dt = datetime.date.fromisoformat(str(date_val)[:10])
    updated_records = []
    for r in records:
        worker_id = r.get('workerId')
        w = WorkerRecord.objects.filter(id=worker_id, record_status=RecordStatus.ACTIVE).first()
        if not w:
            continue

        rec = AttendanceRecord.objects.select_for_update().filter(worker=w, date=dt).first()
        if not rec:
            rec = get_or_create_daily_attendance(w, dt)
            rec = AttendanceRecord.objects.select_for_update().get(id=rec.id)

        if 'shiftCode' in r and r['shiftCode']:
            rec.shift_code = r['shiftCode']
        if 'status' in r and r['status']:
            rec.status = r['status']
        if 'notes' in r:
            rec.notes = str(r['notes'])[:255]

        rec.source = AttendanceSource.DEPARTMENT_ADMIN
        rec.save()
        updated_records.append(rec)

    _audit(actor, 'DEPARTMENT_ATTENDANCE_MARKED', None, department=department_code, date=dt.isoformat(), count=len(updated_records))
    return {'count': len(updated_records), 'date': dt.isoformat(), 'department': department_code}


# ---------------------------------------------------------------- Phase 5: Credentials & Compliance (hr-plan §14)

def seed_default_credential_types():
    """Initializes standard statutory credential types mapped to roles."""
    if CredentialType.objects.exists():
        return
    defaults = [
        {
            'code': 'STATE_MEDICAL_COUNCIL',
            'name': 'State Medical Council / NMC Registration',
            'category': CredentialCategory.REGISTRATION,
            'description': 'Mandatory active medical practice licence with state medical council or NMC',
            'issuing_body_default': 'State Medical Council / National Medical Commission',
            'validity_years': 5,
            'requires_document': True,
            'mandatory_roles': [RoleType.DOCTOR],
        },
        {
            'code': 'NURSING_COUNCIL',
            'name': 'State Nursing Council Registration',
            'category': CredentialCategory.REGISTRATION,
            'description': 'Mandatory professional nurse and midwife licence under State Nursing Council Act',
            'issuing_body_default': 'State Nursing Council',
            'validity_years': 5,
            'requires_document': True,
            'mandatory_roles': [RoleType.NURSE],
        },
        {
            'code': 'PHARMACY_COUNCIL',
            'name': 'State Pharmacy Council Registration',
            'category': CredentialCategory.REGISTRATION,
            'description': 'Registered Pharmacist licence under Pharmacy Act 1948',
            'issuing_body_default': 'State Pharmacy Council',
            'validity_years': 5,
            'requires_document': True,
            'mandatory_roles': [RoleType.PHARMACIST],
        },
        {
            'code': 'PC_PNDT',
            'name': 'PC-PNDT Registration Certificate',
            'category': CredentialCategory.STATUTORY_COMPLIANCE,
            'description': 'Pre-Conception and Pre-Natal Diagnostic Techniques ultrasound statutory registration',
            'issuing_body_default': 'District Appropriate Authority (PC-PNDT)',
            'validity_years': 5,
            'requires_document': True,
            'mandatory_roles': [RoleType.RADIOLOGIST],
        },
        {
            'code': 'AERB_RSO',
            'name': 'AERB Radiological Safety / TLD Badge',
            'category': CredentialCategory.STATUTORY_COMPLIANCE,
            'description': 'Atomic Energy Regulatory Board radiation safety clearance and personal dosimeter',
            'issuing_body_default': 'Atomic Energy Regulatory Board (AERB)',
            'validity_years': 1,
            'requires_document': True,
            'mandatory_roles': [RoleType.RADIOLOGIST, RoleType.LAB_TECH],
        },
        {
            'code': 'BLS_ACLS',
            'name': 'Basic & Advanced Cardiac Life Support (BLS / ACLS)',
            'category': CredentialCategory.CLINICAL_CERTIFICATION,
            'description': 'AHA / ERC certified emergency resuscitation and airway certification',
            'issuing_body_default': 'American Heart Association / Resuscitation Council',
            'validity_years': 2,
            'requires_document': True,
            'mandatory_roles': [RoleType.DOCTOR, RoleType.NURSE],
        },
        {
            'code': 'FIRE_SAFETY',
            'name': 'Hospital Fire Safety & Evacuation Training',
            'category': CredentialCategory.SAFETY_TRAINING,
            'description': 'Annual mandatory fire prevention and patient evacuation drill certification',
            'issuing_body_default': 'Northmark Hospital Disaster Management Committee',
            'validity_years': 1,
            'requires_document': False,
            'mandatory_roles': [RoleType.HOSPITAL_ADMIN, RoleType.DOCTOR, RoleType.NURSE, RoleType.LAB_TECH, RoleType.PHARMACIST, RoleType.RECEPTIONIST, RoleType.CASHIER],
        },
        {
            'code': 'BMW_TRAINING',
            'name': 'Biomedical Waste & Infection Control Protocol',
            'category': CredentialCategory.SAFETY_TRAINING,
            'description': 'Pollution Control Board compliant hospital waste segregation & sharps safety protocol',
            'issuing_body_default': 'Hospital Infection Control Committee (HICC)',
            'validity_years': 1,
            'requires_document': False,
            'mandatory_roles': [RoleType.DOCTOR, RoleType.NURSE, RoleType.LAB_TECH, RoleType.PHARMACIST],
        },
    ]

    for d in defaults:
        CredentialType.objects.get_or_create(
            code=d['code'],
            defaults={
                'name': d['name'],
                'category': d['category'],
                'description': d['description'],
                'issuing_body_default': d['issuing_body_default'],
                'validity_years': d['validity_years'],
                'requires_document': d['requires_document'],
                'mandatory_roles': d['mandatory_roles'],
                'is_active': True,
            }
        )


def serialize_staff_credential(c):
    """Serializes a StaffCredential with verification status and days to expiry."""
    today = timezone.localdate()
    days_to_expiry = (c.expires_on - today).days if c.expires_on else None

    computed_status = 'VALID'
    if not c.is_active or c.verification_status == 'REJECTED':
        computed_status = 'REJECTED'
    elif c.verification_status == 'PENDING':
        computed_status = 'PENDING_VERIFICATION'
    elif c.expires_on and c.expires_on < today:
        computed_status = 'EXPIRED'
    elif c.expires_on and days_to_expiry is not None and days_to_expiry <= 30:
        computed_status = 'EXPIRING_SOON'

    w = c.worker
    u = c.user
    return {
        'id': str(c.id),
        'workerId': str(w.id) if w else None,
        'workerCode': w.worker_code if w else '',
        'workerName': w.full_name if w else (_name(u) or '—'),
        'department': w.primary_department.name if (w and w.primary_department) else '',
        'departmentCode': w.primary_department.code if (w and w.primary_department) else '',
        'typeCode': c.credential_type.code if c.credential_type else '',
        'typeName': c.credential_type.name if c.credential_type else c.kind,
        'category': c.credential_type.category if c.credential_type else 'REGISTRATION',
        'kind': c.kind,
        'number': c.number,
        'issuingAuthority': c.issuing_authority or (c.credential_type.issuing_body_default if c.credential_type else ''),
        'issuedDate': c.issued_date.isoformat() if c.issued_date else None,
        'expiresOn': c.expires_on.isoformat() if c.expires_on else None,
        'verificationStatus': c.verification_status,
        'verifiedBy': _name(c.verified_by) if c.verified_by else '',
        'verifiedAt': c.verified_at.isoformat() if c.verified_at else None,
        'verificationNote': c.verification_note,
        'documentRef': c.document_ref,
        'isActive': c.is_active,
        'daysToExpiry': days_to_expiry,
        'status': computed_status,
    }


def calculate_worker_compliance(worker, all_types=None, preloaded_creds=None):
    """Calculates credential compliance matrix for a worker based on mandatory role types."""
    from apps.organization.models import StaffCredential
    today = timezone.localdate()

    role = worker.user.role if worker.user else None
    required_types = []
    if role:
        if all_types is None:
            all_types = list(CredentialType.objects.filter(is_active=True))
        for t in all_types:
            if role in (t.mandatory_roles or []):
                required_types.append(t)

    # Worker credentials
    if preloaded_creds is not None:
        creds = preloaded_creds
    else:
        q_worker = Q(worker=worker)
        if worker.user:
            q_worker |= Q(user=worker.user)
        creds = list(StaffCredential.objects.filter(q_worker, is_active=True).select_related('credential_type'))

    active_count = 0
    missing_types = []
    expiring_types = []
    expired_types = []

    for req in required_types:
        # Match by credential_type or fallback substring in kind
        matched = [c for c in creds if (c.credential_type_id == req.id or req.code.lower() in (c.kind or '').lower() or req.name.lower() in (c.kind or '').lower())]
        if not matched:
            missing_types.append(req.name)
            continue

        # Check latest valid matching credential
        latest = sorted(matched, key=lambda x: x.expires_on or today, reverse=True)[0]
        if latest.verification_status == 'REJECTED':
            missing_types.append(f"{req.name} (Rejected)")
        elif latest.expires_on and latest.expires_on < today:
            expired_types.append(req.name)
        elif latest.expires_on and (latest.expires_on - today).days <= 30:
            expiring_types.append(req.name)
            active_count += 1
        else:
            active_count += 1

    total_required = len(required_types)
    if total_required == 0:
        compliance_status = 'COMPLIANT'
    elif missing_types or expired_types:
        compliance_status = 'NON_COMPLIANT'
    elif expiring_types:
        compliance_status = 'EXPIRING_SOON'
    else:
        compliance_status = 'COMPLIANT'

    return {
        'status': compliance_status,
        'totalRequired': total_required,
        'activeCount': active_count,
        'missingCount': len(missing_types),
        'expiringCount': len(expiring_types),
        'expiredCount': len(expired_types),
        'missingTypes': missing_types,
        'expiringTypes': expiring_types,
        'expiredTypes': expired_types,
    }


def list_credential_types():
    """Lists all active hospital statutory credential types."""
    seed_default_credential_types()
    types = CredentialType.objects.filter(is_active=True).order_by('category', 'name')
    return [{
        'id': str(t.id),
        'code': t.code,
        'name': t.name,
        'category': t.category,
        'categoryLabel': t.get_category_display(),
        'description': t.description,
        'issuingBodyDefault': t.issuing_body_default,
        'validityYears': t.validity_years,
        'requiresDocument': t.requires_document,
        'mandatoryRoles': t.mandatory_roles,
    } for t in types]


def get_compliance_matrix(actor, department_code=None):
    """Calculates hospital-wide or departmental credential compliance overview & matrix."""
    from apps.organization.models import StaffCredential
    from collections import defaultdict

    seed_default_credential_types()
    is_hr = access.holds(actor, 'hr.view_credentials') or access.holds(actor, 'hr.manage_credentials')
    if not is_hr:
        if actor.role != RoleType.DEPARTMENT_ADMIN:
            raise PermissionError('Permission denied to view credential compliance matrix.')

    qs = WorkerRecord.objects.filter(record_status=RecordStatus.ACTIVE).select_related('primary_department', 'user')
    if department_code:
        qs = qs.filter(primary_department__code=department_code)
    elif actor.role == RoleType.DEPARTMENT_ADMIN and not is_hr:
        depts = access.department_scope(actor)
        qs = qs.filter(primary_department__code__in=depts)

    workers_list = list(qs[:300])

    # Pre-fetch all credential types and active credentials in single batch queries
    all_types = list(CredentialType.objects.filter(is_active=True))
    worker_ids = [w.id for w in workers_list]
    user_ids = [w.user_id for w in workers_list if w.user_id]

    creds_by_worker = defaultdict(list)
    creds_by_user = defaultdict(list)

    if worker_ids or user_ids:
        q_all = Q(worker_id__in=worker_ids)
        if user_ids:
            q_all |= Q(user_id__in=user_ids)
        all_creds_list = list(
            StaffCredential.objects.filter(q_all, is_active=True)
            .select_related('credential_type', 'verified_by', 'worker', 'worker__primary_department', 'user')
            .order_by('expires_on')
        )
        for c in all_creds_list:
            if c.worker_id:
                creds_by_worker[c.worker_id].append(c)
            if c.user_id:
                creds_by_user[c.user_id].append(c)

    rows = []
    compliant_cnt = 0
    expiring_cnt = 0
    non_compliant_cnt = 0

    for w in workers_list:
        w_creds = []
        seen_c_ids = set()
        for c in creds_by_worker.get(w.id, []):
            if c.id not in seen_c_ids:
                seen_c_ids.add(c.id)
                w_creds.append(c)
        if w.user_id:
            for c in creds_by_user.get(w.user_id, []):
                if c.id not in seen_c_ids:
                    seen_c_ids.add(c.id)
                    w_creds.append(c)

        comp = calculate_worker_compliance(w, all_types=all_types, preloaded_creds=w_creds)
        if comp['status'] == 'COMPLIANT':
            compliant_cnt += 1
        elif comp['status'] == 'EXPIRING_SOON':
            expiring_cnt += 1
        else:
            non_compliant_cnt += 1

        rows.append({
            'workerId': str(w.id),
            'workerCode': w.worker_code,
            'workerName': w.full_name,
            'role': w.user.role if w.user else '',
            'roleLabel': w.user.get_role_display() if w.user else 'No login',
            'department': w.primary_department.name if w.primary_department else '—',
            'departmentCode': w.primary_department.code if w.primary_department else '',
            'designation': w.designation,
            'compliance': comp,
            'credentials': [serialize_staff_credential(c) for c in w_creds[:10]],
        })

    total_staff = len(rows)
    compliance_rate = round((compliant_cnt / total_staff * 100.0), 1) if total_staff > 0 else 100.0

    pending_qs = StaffCredential.objects.filter(is_active=True, verification_status='PENDING')
    if department_code:
        pending_qs = pending_qs.filter(worker__primary_department__code=department_code)
    elif actor.role == RoleType.DEPARTMENT_ADMIN and not is_hr:
        pending_qs = pending_qs.filter(worker__primary_department__code__in=access.department_scope(actor))

    return {
        'department': department_code or 'ALL',
        'kpis': {
            'totalStaff': total_staff,
            'compliantStaff': compliant_cnt,
            'expiringStaff': expiring_cnt,
            'nonCompliantStaff': non_compliant_cnt,
            'complianceRate': compliance_rate,
            'pendingVerifications': pending_qs.count(),
        },
        'rows': rows,
    }


def get_pending_credential_verifications(actor, department_code=None):
    """Retrieves all pending credential verification submissions."""
    from apps.organization.models import StaffCredential
    seed_default_credential_types()
    is_hr = access.holds(actor, 'hr.verify_credentials') or access.holds(actor, 'hr.manage_credentials')
    if not is_hr:
        if actor.role != RoleType.DEPARTMENT_ADMIN:
            raise PermissionError('Permission denied to view credential verification queue.')

    qs = StaffCredential.objects.filter(is_active=True, verification_status='PENDING').select_related('worker', 'worker__primary_department', 'user', 'credential_type', 'recorded_by').order_by('-recorded_at')
    if department_code:
        qs = qs.filter(worker__primary_department__code=department_code)
    elif actor.role == RoleType.DEPARTMENT_ADMIN and not is_hr:
        depts = access.department_scope(actor)
        qs = qs.filter(worker__primary_department__code__in=depts)

    return [serialize_staff_credential(c) for c in qs[:150]]


@transaction.atomic
def decide_credential_verification(actor, credential_id, approved, note=''):
    """Approves or rejects a staff credential renewal/submission with audit trail."""
    from apps.organization.models import StaffCredential, StaffProfile
    seed_default_credential_types()
    is_hr = access.holds(actor, 'hr.verify_credentials') or access.holds(actor, 'hr.manage_credentials')
    c = StaffCredential.objects.select_for_update().filter(id=credential_id, is_active=True).select_related('worker', 'worker__primary_department', 'user', 'credential_type').first()
    if not c:
        raise ValueError('Credential record not found.')

    if not is_hr:
        dept_code = c.worker.primary_department.code if (c.worker and c.worker.primary_department) else ''
        if not (actor.role == RoleType.DEPARTMENT_ADMIN and dept_code in access.department_scope(actor)):
            raise PermissionError('Only HR Admin or Department Admin can verify credentials.')

    note_clean = (note or '').strip()[:255]
    if not approved and not note_clean:
        raise ValueError('Provide a reason for rejecting the credential verification.')

    c.verification_status = 'VERIFIED' if approved else 'REJECTED'
    c.verified_by = actor
    c.verified_at = timezone.now()
    c.verification_note = note_clean
    c.save()

    # Sync registration number with StaffProfile if approved and this is a Council Registration
    if approved and c.number and c.user:
        if not c.credential_type or c.credential_type.category == CredentialCategory.REGISTRATION:
            sp = StaffProfile.objects.filter(user=c.user).first()
            if sp and not sp.registration_no:
                sp.registration_no = c.number
                sp.save(update_fields=['registration_no'])

    action_label = 'VERIFIED' if approved else 'REJECTED'
    _audit(actor, f'STAFF_CREDENTIAL_{action_label}', c.worker_id if c.worker else None, credential_id=str(c.id), kind=c.kind, number=c.number)
    return serialize_staff_credential(c)


@transaction.atomic
def submit_staff_credential(actor, worker_id, type_code, number, issuing_authority='', issued_date=None, expires_on=None, document_file=None):
    """Submits or updates a staff credential. Self-service submissions require verification."""
    from apps.organization.models import StaffCredential
    import datetime
    seed_default_credential_types()
    w = WorkerRecord.objects.filter(id=worker_id, record_status=RecordStatus.ACTIVE).select_related('primary_department', 'user').first()
    if not w:
        raise ValueError('Active worker record not found.')

    is_self = (w.user == actor)
    is_hr = access.holds(actor, 'hr.manage_credentials')
    is_dept_admin = (actor.role == RoleType.DEPARTMENT_ADMIN and w.primary_department and w.primary_department.code in access.department_scope(actor))

    if not (is_self or is_hr or is_dept_admin):
        raise PermissionError('You do not have permission to submit credentials for this worker.')

    cred_type = CredentialType.objects.filter(code=type_code).first()
    kind_label = cred_type.name if cred_type else str(type_code)[:60]

    iss_dt = datetime.date.fromisoformat(str(issued_date)[:10]) if issued_date else None
    exp_dt = datetime.date.fromisoformat(str(expires_on)[:10]) if expires_on else None

    # Handle document attachment
    doc_ref = ''
    if document_file:
        doc = upload_worker_document(actor, str(w.id), document_file, kind='CREDENTIAL', note=f"Proof for {kind_label} ({number})")
        doc_ref = str(doc.get('id') or '')

    # Auto-verify if entered directly by HR or Department Admin
    auto_verify = (is_hr or is_dept_admin) and not is_self

    # Check if there is an existing credential of this type to update or create new
    existing = None
    if cred_type:
        existing = StaffCredential.objects.filter(Q(worker=w) | Q(user=w.user), credential_type=cred_type, is_active=True).first()
    else:
        existing = StaffCredential.objects.filter(Q(worker=w) | Q(user=w.user), kind=kind_label, is_active=True).first()

    if existing:
        c = existing
        c.number = str(number).strip()[:80]
        c.issuing_authority = str(issuing_authority).strip()[:150]
        c.issued_date = iss_dt
        c.expires_on = exp_dt
        if doc_ref:
            c.document_ref = doc_ref
        c.verification_status = 'VERIFIED' if auto_verify else 'PENDING'
        c.verified_by = actor if auto_verify else None
        c.verified_at = timezone.now() if auto_verify else None
        c.recorded_by = actor
        c.save()
    else:
        c = StaffCredential.objects.create(
            worker=w,
            user=w.user,
            credential_type=cred_type,
            kind=kind_label,
            number=str(number).strip()[:80],
            issuing_authority=str(issuing_authority).strip()[:150],
            issued_date=iss_dt,
            expires_on=exp_dt,
            verification_status='VERIFIED' if auto_verify else 'PENDING',
            verified_by=actor if auto_verify else None,
            verified_at=timezone.now() if auto_verify else None,
            document_ref=doc_ref,
            recorded_by=actor,
            is_active=True,
        )

    _audit(actor, 'STAFF_CREDENTIAL_RECORDED', w.id, credential_id=str(c.id), kind=c.kind, number=c.number, status=c.verification_status)
    return serialize_staff_credential(c)


def get_my_credentials_summary(user):
    """Retrieves staff credentials and compliance status for self-service portal."""
    from apps.organization.models import StaffCredential
    seed_default_credential_types()
    w = WorkerRecord.objects.filter(user=user, record_status=RecordStatus.ACTIVE).select_related('primary_department').first()
    if not w:
        return {'worker': None, 'compliance': None, 'credentials': [], 'availableTypes': list_credential_types()}

    comp = calculate_worker_compliance(w)
    creds = StaffCredential.objects.filter(Q(worker=w) | Q(user=user), is_active=True).select_related('credential_type', 'verified_by').order_by('expires_on')

    return {
        'worker': {
            'id': str(w.id),
            'workerCode': w.worker_code,
            'fullName': w.full_name,
            'role': user.role,
            'roleLabel': user.get_role_display(),
            'department': w.primary_department.name if w.primary_department else '—',
        },
        'compliance': comp,
        'credentials': [serialize_staff_credential(c) for c in creds],
        'availableTypes': list_credential_types(),
    }


# ---------------------------------------------------------------- Phase 6: Recruitment & Workforce Planning

def serialize_job_requisition(req):
    from apps.accounts.models import RoleType
    try:
        role_label = RoleType(req.role).label
    except (ValueError, KeyError):
        role_label = req.role

    apps = req.applications.all()
    active_stages = [
        CandidateStage.APPLIED, CandidateStage.SHORTLISTED,
        CandidateStage.INTERVIEW_SCHEDULED, CandidateStage.INTERVIEW_PASSED,
        CandidateStage.OFFER_EXTENDED, CandidateStage.OFFER_ACCEPTED
    ]
    active_count = sum(1 for a in apps if a.stage in active_stages)

    return {
        'id': str(req.id),
        'code': req.requisition_code,
        'title': req.title,
        'department': {
            'code': req.department.code,
            'name': req.department.name,
        },
        'role': req.role,
        'roleLabel': role_label,
        'engagementType': req.engagement_type,
        'engagementLabel': req.get_engagement_type_display(),
        'openingsCount': req.openings_count,
        'filledCount': req.filled_count,
        'targetDate': req.target_date.isoformat() if req.target_date else None,
        'minExperienceYears': float(req.min_experience_years),
        'qualification': req.qualification,
        'justification': req.justification,
        'status': req.status,
        'statusLabel': req.get_status_display(),
        'requestedBy': req.requested_by.get_full_name() or req.requested_by.username,
        'requestedAt': req.requested_at.isoformat(),
        'sanctionedBy': (req.sanctioned_by.get_full_name() or req.sanctioned_by.username) if req.sanctioned_by else None,
        'sanctionedAt': req.sanctioned_at.isoformat() if req.sanctioned_at else None,
        'decisionNote': req.decision_note,
        'applicationsCount': len(apps),
        'activeCandidatesCount': active_count,
    }


def serialize_candidate(c):
    return {
        'id': str(c.id),
        'candidateCode': c.candidate_code,
        'fullName': c.full_name,
        'email': c.email,
        'phone': c.phone,
        'highestQualification': c.highest_qualification,
        'totalExperienceYears': float(c.total_experience_years),
        'currentEmployer': c.current_employer,
        'currentDesignation': c.current_designation,
        'resumeDocumentRef': c.resume_document_ref,
        'createdAt': c.created_at.isoformat(),
    }


def serialize_interview(iv):
    from apps.accounts.models import RoleType
    try:
        role_label = RoleType(iv.interviewer.role).label
    except (ValueError, KeyError):
        role_label = getattr(iv.interviewer, 'role', '')
    return {
        'id': str(iv.id),
        'roundName': iv.round_name,
        'scheduledAt': iv.scheduled_at.isoformat() if iv.scheduled_at else None,
        'interviewer': {
            'id': str(iv.interviewer.id),
            'name': iv.interviewer.get_full_name() or iv.interviewer.username,
            'role': iv.interviewer.role,
            'roleLabel': role_label,
        },
        'recommendation': iv.recommendation,
        'recommendationLabel': iv.get_recommendation_display(),
        'rating': iv.rating,
        'feedback': iv.feedback,
        'conductedAt': iv.conducted_at.isoformat() if iv.conducted_at else None,
    }


def serialize_job_offer(off):
    return {
        'id': str(off.id),
        'offeredDesignation': off.offered_designation,
        'offeredGrade': off.offered_grade,
        'proposedJoiningDate': off.proposed_joining_date.isoformat(),
        'status': off.status,
        'statusLabel': off.get_status_display(),
        'notes': off.notes,
        'extendedBy': off.extended_by.get_full_name() or off.extended_by.username,
        'extendedAt': off.extended_at.isoformat(),
        'acceptedAt': off.accepted_at.isoformat() if off.accepted_at else None,
    }


def serialize_job_application(app):
    offer_data = None
    if hasattr(app, 'offer'):
        offer_data = serialize_job_offer(app.offer)

    return {
        'id': str(app.id),
        'candidate': serialize_candidate(app.candidate),
        'requisition': {
            'id': str(app.requisition.id),
            'code': app.requisition.requisition_code,
            'title': app.requisition.title,
            'department': {
                'code': app.requisition.department.code,
                'name': app.requisition.department.name,
            },
            'role': app.requisition.role,
        },
        'stage': app.stage,
        'stageLabel': app.get_stage_display(),
        'stageUpdatedAt': app.stage_updated_at.isoformat(),
        'rating': app.rating,
        'stageNote': app.stage_note,
        'hiredWorker': {
            'id': str(app.hired_worker.id),
            'workerCode': app.hired_worker.worker_code,
            'fullName': app.hired_worker.full_name,
        } if app.hired_worker else None,
        'offer': offer_data,
        'interviews': [serialize_interview(iv) for iv in app.interviews.all()],
        'createdAt': app.created_at.isoformat(),
    }


def list_job_requisitions(actor, department_code=None, status=None, query=None):
    from .models import JobRequisition
    scope = access.department_scope(actor)
    has_hr = access.holds(actor, 'hr.view_recruitment')

    if not has_hr and not scope:
        raise PermissionError('You do not have permission to view job requisitions.')

    qs = JobRequisition.objects.select_related('department', 'requested_by', 'sanctioned_by').prefetch_related('applications')

    if not has_hr:
        qs = qs.filter(department__code__in=scope)
    elif department_code:
        qs = qs.filter(department__code=department_code)

    if status:
        qs = qs.filter(status=status)

    if query and query.strip():
        q = query.strip()
        qs = qs.filter(Q(title__icontains=q) | Q(requisition_code__icontains=q) | Q(role__icontains=q))

    return [serialize_job_requisition(r) for r in qs]


@transaction.atomic
def create_job_requisition(actor, department_code, title, role, engagement_type='PERMANENT', openings_count=1, target_date=None, min_experience_years=0, qualification='', justification='', as_draft=False):
    from .models import JobRequisition
    from apps.organization.models import Department
    scope = access.department_scope(actor)
    has_hr = access.holds(actor, 'hr.manage_recruitment')

    if not has_hr and (not scope or department_code not in scope):
        raise PermissionError('You can only create requisitions for your own assigned department.')

    dept = Department.objects.filter(code=department_code).first()
    if not dept:
        raise ValueError(f"Department '{department_code}' does not exist.")

    if not title or len(title.strip()) < 3:
        raise ValueError('Requisition title must be at least 3 characters.')

    openings = max(1, int(openings_count or 1))
    year = timezone.now().year
    count = JobRequisition.objects.filter(requisition_code__startswith=f'REQ-{year}').count() + 1
    code = f'REQ-{year}-{count:03d}'

    status = RequisitionStatus.DRAFT if as_draft else RequisitionStatus.PENDING_APPROVAL

    t_date = None
    if target_date:
        if isinstance(target_date, str):
            t_date = datetime.date.fromisoformat(target_date)
        else:
            t_date = target_date

    req = JobRequisition.objects.create(
        requisition_code=code,
        title=title.strip(),
        department=dept,
        role=role,
        engagement_type=engagement_type,
        openings_count=openings,
        target_date=t_date,
        min_experience_years=Decimal(str(min_experience_years or '0.0')),
        qualification=qualification.strip(),
        justification=justification.strip(),
        status=status,
        requested_by=actor,
    )

    _audit(actor, 'JOB_REQUISITION_CREATED', req.id, code=req.requisition_code, department=dept.code, openings=openings)
    return serialize_job_requisition(req)


@transaction.atomic
def sanction_job_requisition(actor, requisition_id, approved=True, decision_note=''):
    from .models import JobRequisition
    from apps.organization import authority

    can_sanction = access.holds(actor, 'hr.approve_headcount') or authority.holds(actor, 'sanction_job_requisition')
    if not can_sanction:
        raise PermissionError('Only Hospital Administration or authorized HR Admin can sanction headcount for vacancies.')

    req = JobRequisition.objects.select_for_update().filter(id=requisition_id).first()
    if not req:
        raise ValueError('Job requisition not found.')

    if req.status not in (RequisitionStatus.PENDING_APPROVAL, RequisitionStatus.DRAFT):
        raise ValueError(f'Requisition is currently in status {req.status} and cannot be sanctioned.')

    req.status = RequisitionStatus.APPROVED if approved else RequisitionStatus.REJECTED
    req.sanctioned_by = actor
    req.sanctioned_at = timezone.now()
    req.decision_note = decision_note.strip()
    req.save()

    _audit(actor, 'JOB_REQUISITION_SANCTIONED', req.id, approved=approved, code=req.requisition_code, note=req.decision_note)
    return serialize_job_requisition(req)


def list_candidates(actor, requisition_id=None, stage=None, query=None, department_code=None):
    from .models import JobApplication
    scope = access.department_scope(actor)
    has_hr = access.holds(actor, 'hr.view_recruitment')

    if not has_hr and not scope:
        raise PermissionError('You do not have permission to view candidate applications.')

    qs = JobApplication.objects.select_related(
        'candidate', 'requisition', 'requisition__department', 'hired_worker'
    ).prefetch_related('interviews', 'interviews__interviewer')

    if not has_hr:
        qs = qs.filter(requisition__department__code__in=scope)
    elif department_code:
        qs = qs.filter(requisition__department__code=department_code)

    if requisition_id:
        qs = qs.filter(requisition_id=requisition_id)

    if stage:
        qs = qs.filter(stage=stage)

    if query and query.strip():
        q = query.strip()
        qs = qs.filter(Q(candidate__full_name__icontains=q) | Q(candidate__email__icontains=q) | Q(candidate__candidate_code__icontains=q))

    return [serialize_job_application(app) for app in qs]


@transaction.atomic
def create_candidate_application(actor, requisition_id, full_name, email, phone='', qualification='', total_experience_years=0, current_employer='', current_designation='', resume_file=None, stage_note=''):
    from .models import JobCandidate, JobApplication, JobRequisition
    from apps.documents import services as doc_services

    req = JobRequisition.objects.filter(id=requisition_id).select_related('department').first()
    if not req:
        raise ValueError('Target job requisition does not exist.')

    scope = access.department_scope(actor)
    has_hr = access.holds(actor, 'hr.manage_recruitment')
    if not has_hr and (not scope or req.department.code not in scope):
        raise PermissionError('You do not have permission to add candidates for this department.')

    if not full_name or len(full_name.strip()) < 2:
        raise ValueError('Candidate full name is required.')
    if not email or '@' not in email:
        raise ValueError('Valid candidate email is required.')

    year = timezone.now().year
    c_count = JobCandidate.objects.filter(candidate_code__startswith=f'CND-{year}').count() + 1
    code = f'CND-{year}-{c_count:04d}'

    resume_ref = ''
    if resume_file:
        try:
            doc = doc_services.store_file(resume_file, actor=actor, description=f"Resume for {full_name}")
            resume_ref = str(doc.id) if hasattr(doc, 'id') else str(doc)
        except Exception:
            resume_ref = getattr(resume_file, 'name', '')

    cand, _ = JobCandidate.objects.get_or_create(
        email=email.strip().lower(),
        defaults={
            'candidate_code': code,
            'full_name': full_name.strip(),
            'phone': phone.strip(),
            'highest_qualification': qualification.strip(),
            'total_experience_years': Decimal(str(total_experience_years or '0.0')),
            'current_employer': current_employer.strip(),
            'current_designation': current_designation.strip(),
            'resume_document_ref': resume_ref,
        }
    )

    app = JobApplication.objects.create(
        candidate=cand,
        requisition=req,
        stage=CandidateStage.APPLIED,
        stage_note=stage_note.strip(),
    )

    _audit(actor, 'CANDIDATE_APPLICATION_CREATED', app.id, candidate=cand.full_name, requisition=req.requisition_code)
    return serialize_job_application(app)


@transaction.atomic
def update_application_stage(actor, application_id, stage, note='', rating=0):
    from .models import JobApplication
    app = JobApplication.objects.select_for_update().select_related('requisition', 'candidate').filter(id=application_id).first()
    if not app:
        raise ValueError('Application not found.')

    scope = access.department_scope(actor)
    has_hr = access.holds(actor, 'hr.manage_recruitment')
    if not has_hr and (not scope or app.requisition.department.code not in scope):
        raise PermissionError('You do not have authority to update this application.')

    if stage not in CandidateStage.values:
        raise ValueError(f"Invalid candidate stage '{stage}'.")

    old_stage = app.stage
    app.stage = stage
    if note:
        app.stage_note = note.strip()
    if rating:
        app.rating = min(5, max(0, int(rating)))
    app.save()

    _audit(actor, 'APPLICATION_STAGE_CHANGED', app.id, from_stage=old_stage, to_stage=stage, candidate=app.candidate.full_name)
    return serialize_job_application(app)


@transaction.atomic
def record_interview_evaluation(actor, application_id, round_name, recommendation, rating=None, feedback='', scheduled_at=None, interviewer_user=None):
    from .models import JobApplication, InterviewEvaluation
    app = JobApplication.objects.select_related('requisition', 'candidate').filter(id=application_id).first()
    if not app:
        raise ValueError('Application not found.')
    # same rule as stage changes: recruitment permission, or the requisition's own department (gap §30.10 H6)
    scope = access.department_scope(actor)
    if not access.holds(actor, 'hr.manage_recruitment') and (not scope or app.requisition.department.code not in scope):
        raise PermissionError('You do not have authority to record interviews for this application.')
    if recommendation not in InterviewRecommendation.values:
        raise ValueError('Choose the recommendation.')
    if recommendation != InterviewRecommendation.PENDING:   # an outcome needs its rating; scheduling (PENDING) does not
        try:
            rating = int(rating)
        except (TypeError, ValueError):
            raise ValueError('Give a rating from 1 to 5.')
        if not 1 <= rating <= 5:
            raise ValueError('Give a rating from 1 to 5.')

    interviewer = interviewer_user or actor
    sched = None
    if scheduled_at:
        if isinstance(scheduled_at, str):
            sched = datetime.datetime.fromisoformat(scheduled_at)
        else:
            sched = scheduled_at

    iv = InterviewEvaluation.objects.create(
        application=app,
        round_name=round_name.strip() or 'Interview Round',
        scheduled_at=sched,
        interviewer=interviewer,
        recommendation=recommendation,
        rating=min(5, max(0, int(rating or 0))),
        feedback=feedback.strip(),
        conducted_at=timezone.now(),
    )

    if recommendation == InterviewRecommendation.RECOMMEND_HIRE and app.stage in (CandidateStage.APPLIED, CandidateStage.SHORTLISTED, CandidateStage.INTERVIEW_SCHEDULED):
        app.stage = CandidateStage.INTERVIEW_PASSED
        app.save()

    _audit(actor, 'INTERVIEW_EVALUATION_RECORDED', iv.id, candidate=app.candidate.full_name, round=iv.round_name, recommendation=recommendation)
    return serialize_job_application(app)


@transaction.atomic
def extend_job_offer(actor, application_id, offered_designation, offered_grade='', proposed_joining_date=None, notes=''):
    from .models import JobApplication, JobOffer
    access.require(actor, 'hr.manage_recruitment')

    app = JobApplication.objects.select_for_update().select_related('requisition', 'candidate').filter(id=application_id).first()
    if not app:
        raise ValueError('Application not found.')

    if not offered_designation:
        offered_designation = app.requisition.title

    p_date = None
    if proposed_joining_date:
        if isinstance(proposed_joining_date, str):
            p_date = datetime.date.fromisoformat(proposed_joining_date)
        else:
            p_date = proposed_joining_date
    else:
        p_date = timezone.now().date() + datetime.timedelta(days=15)

    offer, _ = JobOffer.objects.update_or_create(
        application=app,
        defaults={
            'offered_designation': offered_designation.strip(),
            'offered_grade': offered_grade.strip(),
            'proposed_joining_date': p_date,
            'status': OfferStatus.EXTENDED,
            'notes': notes.strip(),
            'extended_by': actor,
            'extended_at': timezone.now(),
        }
    )

    app.stage = CandidateStage.OFFER_EXTENDED
    app.save()

    _audit(actor, 'JOB_OFFER_EXTENDED', offer.id, candidate=app.candidate.full_name, designation=offer.offered_designation)
    return serialize_job_application(app)


@transaction.atomic
def decide_job_offer(actor, offer_id, accepted=True, decision_note=''):
    from .models import JobOffer
    access.require(actor, 'hr.manage_recruitment')

    offer = JobOffer.objects.select_for_update().select_related('application', 'application__candidate').filter(id=offer_id).first()
    if not offer:
        raise ValueError('Job offer not found.')

    app = offer.application
    if accepted:
        offer.status = OfferStatus.ACCEPTED
        offer.accepted_at = timezone.now()
        app.stage = CandidateStage.OFFER_ACCEPTED
    else:
        offer.status = OfferStatus.DECLINED
        app.stage = CandidateStage.WITHDRAWN

    if decision_note:
        offer.notes = (offer.notes + '\n' + decision_note).strip()

    offer.save()
    app.save()

    _audit(actor, 'JOB_OFFER_DECIDED', offer.id, candidate=app.candidate.full_name, accepted=accepted)
    return serialize_job_application(app)


@transaction.atomic
def convert_hired_candidate_to_onboarding(actor, application_id):
    """Transition Gate: Converts an accepted candidate into a WorkerRecord and initiates onboarding."""
    from .models import JobApplication
    access.require(actor, 'hr.manage_onboarding')

    app = JobApplication.objects.select_for_update().select_related('requisition', 'requisition__department', 'candidate').filter(id=application_id).first()
    if not app:
        raise ValueError('Application not found.')

    if app.hired_worker:
        raise ValueError(f'Candidate is already converted to worker {app.hired_worker.worker_code}.')

    cand = app.candidate
    req = app.requisition

    # Generate sequential worker code
    w_count = WorkerRecord.objects.count() + 1
    w_code = f'W-{w_count:04d}'

    desig = app.offer.offered_designation if hasattr(app, 'offer') else cand.current_designation or req.title
    j_date = app.offer.proposed_joining_date if hasattr(app, 'offer') else timezone.now().date()

    w = WorkerRecord.objects.create(
        worker_code=w_code,
        full_name=cand.full_name,
        primary_department=req.department,
        designation=desig,
        qualification=cand.highest_qualification,
        engagement_type=req.engagement_type,
        record_status=RecordStatus.ACTIVE,
        employment_status=EmploymentStatus.ACTIVE,
        joining_date=j_date,
        source=Source.HR_CREATED,
        work_email=cand.email,
        work_phone=cand.phone,
        created_by=actor,
        confirmed_by=actor,
        confirmed_at=timezone.now(),
        onboarding_status=OnboardingStatus.IN_PROGRESS,
    )

    # Provision standard onboarding tasks
    create_default_onboarding_tasks(w, actor=actor)

    # Update application & requisition
    app.hired_worker = w
    app.stage = CandidateStage.JOINED
    app.save()

    req.filled_count += 1
    if req.filled_count >= req.openings_count:
        req.status = RequisitionStatus.FILLED
    req.save()

    _audit(actor, 'CANDIDATE_CONVERTED_TO_ONBOARDING', w.id, application_id=str(app.id), worker_code=w.worker_code, candidate=cand.full_name)
    return {
        'workerId': str(w.id),
        'workerCode': w.worker_code,
        'fullName': w.full_name,
        'department': req.department.name,
        'application': serialize_job_application(app),
    }


def get_recruitment_overview(actor):
    """Provides high-level KPIs and department-by-department position workforce planning metrics."""
    from .models import JobRequisition, JobApplication
    from apps.organization.models import Department
    has_hr = access.holds(actor, 'hr.view_recruitment')
    scope = access.department_scope(actor)

    if not has_hr and not scope:
        raise PermissionError('You do not have permission to view recruitment overview.')

    reqs_qs = JobRequisition.objects.select_related('department')
    apps_qs = JobApplication.objects.select_related('requisition', 'requisition__department')

    if not has_hr:
        reqs_qs = reqs_qs.filter(department__code__in=scope)
        apps_qs = apps_qs.filter(requisition__department__code__in=scope)

    reqs = list(reqs_qs)
    apps = list(apps_qs)

    total_openings = sum(r.openings_count for r in reqs if r.status in (RequisitionStatus.APPROVED, RequisitionStatus.FILLED))
    filled_count = sum(r.filled_count for r in reqs)
    pending_sanction = sum(1 for r in reqs if r.status == RequisitionStatus.PENDING_APPROVAL)
    active_vacancies = sum(r.openings_count - r.filled_count for r in reqs if r.status == RequisitionStatus.APPROVED and r.openings_count > r.filled_count)

    active_stages = [
        CandidateStage.APPLIED, CandidateStage.SHORTLISTED,
        CandidateStage.INTERVIEW_SCHEDULED, CandidateStage.INTERVIEW_PASSED,
        CandidateStage.OFFER_EXTENDED, CandidateStage.OFFER_ACCEPTED
    ]
    in_pipeline_count = sum(1 for a in apps if a.stage in active_stages)
    interviews_count = sum(1 for a in apps if a.stage in (CandidateStage.INTERVIEW_SCHEDULED, CandidateStage.INTERVIEW_PASSED))
    offers_extended = sum(1 for a in apps if a.stage == CandidateStage.OFFER_EXTENDED)
    offers_accepted = sum(1 for a in apps if a.stage == CandidateStage.OFFER_ACCEPTED)
    joined_count = sum(1 for a in apps if a.stage == CandidateStage.JOINED)

    # Department-wise workforce planning
    dept_map = {}
    for r in reqs:
        d_code = r.department.code
        if d_code not in dept_map:
            dept_map[d_code] = {
                'departmentCode': d_code,
                'departmentName': r.department.name,
                'sanctionedCount': 0,
                'filledCount': 0,
                'openVacancies': 0,
                'pipelineCount': 0,
            }
        if r.status in (RequisitionStatus.APPROVED, RequisitionStatus.FILLED):
            dept_map[d_code]['sanctionedCount'] += r.openings_count
            dept_map[d_code]['filledCount'] += r.filled_count
            dept_map[d_code]['openVacancies'] += max(0, r.openings_count - r.filled_count)

    for a in apps:
        d_code = a.requisition.department.code
        if d_code in dept_map and a.stage in active_stages:
            dept_map[d_code]['pipelineCount'] += 1

    return {
        'kpis': {
            'totalSanctioned': total_openings,
            'filledCount': filled_count,
            'activeVacancies': active_vacancies,
            'pendingSanction': pending_sanction,
            'inPipeline': in_pipeline_count,
            'interviewsCount': interviews_count,
            'offersExtended': offers_extended,
            'offersAccepted': offers_accepted,
            'joinedCount': joined_count,
        },
        'departments': list(dept_map.values()),
    }


# =====================================================================
# Phase 7 — Exit, clearance and access revocation services (hr-plan §16)
# =====================================================================

DEFAULT_DEPARTMENT_CLEARANCES = [
    {
        'category': ClearanceCategory.DEPARTMENT_HOD,
        'title': 'Department Duty Handover & Clinical Transfer',
        'description': 'Handover of active shift responsibilities, clinical case files, patient charts, and department keys.',
        'sort_order': 1,
    },
    {
        'category': ClearanceCategory.INVENTORY,
        'title': 'Central Medical Equipment & Asset Return',
        'description': 'Return of diagnostic devices, stethoscopes/scopes, hospital tablets/laptops, and tools.',
        'sort_order': 2,
    },
    {
        'category': ClearanceCategory.PHARMACY,
        'title': 'Pharmacy & Narcotic Register Handover',
        'description': 'Schedule-X / NDPS register sign-off, medicine locker keys, and dispensary stock reconciliation.',
        'sort_order': 3,
    },
    {
        'category': ClearanceCategory.BILLING_CASHIER,
        'title': 'Counter Cash Drawer & POS Terminal Clearance',
        'description': 'Settlement of day-end cash, unposted collection receipts, and counter float refund.',
        'sort_order': 4,
    },
    {
        'category': ClearanceCategory.IT_SECURITY,
        'title': 'IT Systems & Digital Certificate Revocation',
        'description': 'EHR privileges, email forwarding setup, digital signature token return, and active session termination.',
        'sort_order': 5,
    },
    {
        'category': ClearanceCategory.ADMIN_SECURITY,
        'title': 'Hospital ID Badge, Locker & Access Card Return',
        'description': 'Physical security access card, ID badge, staff uniform/scrubs, and locker key handover.',
        'sort_order': 6,
    },
    {
        'category': ClearanceCategory.FINANCE,
        'title': 'Travel Imprest & Salary Advance Reconciliation',
        'description': 'Adjustment of pending expense vouchers, petty cash imprest, and advance dues.',
        'sort_order': 7,
    },
]


def create_default_clearance_items(exit_record):
    items = []
    for t in DEFAULT_DEPARTMENT_CLEARANCES:
        item = DepartmentClearanceItem.objects.create(
            exit_record=exit_record,
            category=t['category'],
            title=t['title'],
            description=t['description'],
            status=ClearanceStatus.PENDING,
            sort_order=t['sort_order'],
        )
        items.append(item)
    return items


def serialize_clearance_item(item):
    return {
        'id': str(item.id),
        'exitId': str(item.exit_record_id),
        'category': item.category,
        'categoryLabel': item.get_category_display(),
        'title': item.title,
        'description': item.description,
        'status': item.status,
        'statusLabel': item.get_status_display(),
        'dueAmount': str(item.due_amount),
        'remarks': item.remarks,
        'clearedBy': _name(item.cleared_by),
        'clearedAt': item.cleared_at.isoformat() if item.cleared_at else None,
        'sortOrder': item.sort_order,
    }


def serialize_worker_exit(ex, include_restricted=False):
    w = ex.worker
    return {
        'id': str(ex.id),
        'workerId': str(w.id),
        'workerCode': w.worker_code,
        'fullName': w.full_name,
        'departmentCode': w.primary_department.code if w.primary_department else None,
        'departmentName': w.primary_department.name if w.primary_department else '—',
        'designation': w.designation or '—',
        'initiationType': ex.initiation_type,
        'initiationTypeLabel': ex.get_initiation_type_display(),
        'initiatedBy': _name(ex.initiated_by),
        'initiatedAt': ex.initiated_at.isoformat() if ex.initiated_at else None,
        'resignationDate': ex.resignation_date.isoformat() if ex.resignation_date else None,
        'noticePeriodDays': ex.notice_period_days,
        'proposedLastWorkingDay': ex.proposed_last_working_day.isoformat() if ex.proposed_last_working_day else None,
        'actualLastWorkingDay': ex.actual_last_working_day.isoformat() if ex.actual_last_working_day else None,
        'exitReason': ex.exit_reason,
        'reasonDetail': ex.reason_detail if include_restricted else None,
        'exitInterviewFeedback': ex.exit_interview_feedback if include_restricted else None,
        'status': ex.status,
        'statusLabel': ex.get_status_display(),
        'fnfStatus': ex.fnf_status,
        'fnfStatusLabel': ex.get_fnf_status_display(),
        'approvedBy': _name(ex.approved_by),
        'approvedAt': ex.approved_at.isoformat() if ex.approved_at else None,
        'revokedBy': _name(ex.revoked_by),
        'revokedAt': ex.revoked_at.isoformat() if ex.revoked_at else None,
        'withdrawalReason': ex.withdrawal_reason,
        'clearances': [serialize_clearance_item(c) for c in ex.clearances.all()],
        'hasLogin': bool(w.user_id),
        'userIsActive': w.user.is_active if w.user else False,
    }


@transaction.atomic
def initiate_worker_exit(actor, data):
    """Initiates an exit lifecycle for an employee, creates clearance checklist, and places on notice."""
    from rest_framework.exceptions import ValidationError, PermissionDenied

    worker_id = data.get('workerId')
    if not worker_id:
        raise ValidationError('workerId is required.')

    try:
        w = WorkerRecord.objects.select_for_update().get(id=worker_id)
    except WorkerRecord.DoesNotExist:
        raise ValidationError('Worker record not found.')

    is_self = (w.user == actor)
    can_manage = access.holds(actor, 'hr.manage_exits') or access.holds(actor, 'hr.approve_exit')
    if not (is_self or can_manage):
        raise PermissionDenied('You do not have permission to initiate an exit for this worker.')

    # Check for existing active exit
    existing = WorkerExitRecord.objects.filter(worker=w).exclude(status__in=[ExitStatus.REVOKED_AND_CLOSED, ExitStatus.WITHDRAWN]).first()
    if existing:
        raise ValidationError(f'Worker {w.worker_code} already has an exit process active (Status: {existing.get_status_display()}).')

    init_type = data.get('initiationType', ExitInitiationType.RESIGNATION)
    if is_self and init_type != ExitInitiationType.RESIGNATION:
        raise ValidationError('Employees can only initiate Resignations through self-service.')

    resig_date_raw = data.get('resignationDate')
    resig_date = datetime.date.fromisoformat(resig_date_raw) if resig_date_raw else timezone.now().date()
    notice_days = int(data.get('noticePeriodDays', 30))

    proposed_lwd_raw = data.get('proposedLastWorkingDay')
    if proposed_lwd_raw:
        proposed_lwd = datetime.date.fromisoformat(proposed_lwd_raw)
    else:
        proposed_lwd = resig_date + datetime.timedelta(days=notice_days)

    exit_reason = data.get('exitReason', '')
    reason_detail = data.get('reasonDetail', '')

    ex = WorkerExitRecord.objects.create(
        worker=w,
        initiation_type=init_type,
        initiated_by=actor,
        resignation_date=resig_date,
        notice_period_days=notice_days,
        proposed_last_working_day=proposed_lwd,
        exit_reason=exit_reason,
        reason_detail=reason_detail,
        status=ExitStatus.NOTICE_PERIOD,
        fnf_status=FnfStatus.PENDING,
    )

    w.employment_status = EmploymentStatus.ON_NOTICE
    w.save(update_fields=['employment_status', 'updated_at'])

    create_default_clearance_items(ex)

    _audit(actor, 'WORKER_EXIT_INITIATED', w.id, exit_id=str(ex.id), worker_code=w.worker_code, initiation_type=init_type)
    return serialize_worker_exit(ex, include_restricted=access.holds(actor, 'hr.view_exit_restricted'))


def list_worker_exits(actor, status=None, department_code=None):
    can_manage = access.holds(actor, 'hr.manage_exits') or access.holds(actor, 'hr.approve_exit')
    dept_codes = access.department_scope(actor)

    qs = WorkerExitRecord.objects.select_related('worker', 'worker__primary_department', 'worker__user', 'initiated_by', 'approved_by', 'revoked_by').prefetch_related('clearances', 'clearances__cleared_by').all()

    if can_manage:
        if department_code:
            qs = qs.filter(worker__primary_department__code=department_code)
    elif dept_codes:
        qs = qs.filter(worker__primary_department__code__in=dept_codes)
    else:
        # Individual employee sees only own exit
        qs = qs.filter(worker__user=actor)

    if status:
        qs = qs.filter(status=status)

    include_restricted = access.holds(actor, 'hr.view_exit_restricted')
    return [serialize_worker_exit(ex, include_restricted=include_restricted) for ex in qs]


def get_worker_exit(actor, exit_id):
    from rest_framework.exceptions import PermissionDenied, NotFound

    try:
        ex = WorkerExitRecord.objects.select_related('worker', 'worker__primary_department', 'worker__user', 'initiated_by', 'approved_by', 'revoked_by').prefetch_related('clearances', 'clearances__cleared_by').get(id=exit_id)
    except WorkerExitRecord.DoesNotExist:
        raise NotFound('Worker exit record not found.')

    is_self = (ex.worker.user == actor)
    can_manage = access.holds(actor, 'hr.manage_exits') or access.holds(actor, 'hr.approve_exit')
    dept_codes = access.department_scope(actor)

    if not (can_manage or is_self or (ex.worker.primary_department and ex.worker.primary_department.code in dept_codes)):
        raise PermissionDenied('You do not have permission to view this exit record.')

    include_restricted = access.holds(actor, 'hr.view_exit_restricted')
    return serialize_worker_exit(ex, include_restricted=include_restricted)


@transaction.atomic
def sign_department_clearance(actor, clearance_id, data):
    from rest_framework.exceptions import ValidationError, PermissionDenied, NotFound

    can_sign = access.holds(actor, 'hr.sign_clearance') or access.holds(actor, 'hr.manage_exits') or access.holds(actor, 'hr.approve_exit')
    if not can_sign:
        raise PermissionDenied('You do not hold authority to sign department clearances.')

    try:
        item = DepartmentClearanceItem.objects.select_for_update().select_related('exit_record', 'exit_record__worker').get(id=clearance_id)
    except DepartmentClearanceItem.DoesNotExist:
        raise NotFound('Department clearance item not found.')

    ex = item.exit_record
    if ex.status in (ExitStatus.REVOKED_AND_CLOSED, ExitStatus.WITHDRAWN):
        raise ValidationError(f'Cannot update clearance on an exit that is {ex.get_status_display().lower()}.')

    st = data.get('status')
    if st not in ClearanceStatus.values:
        raise ValidationError(f'Invalid clearance status: {st}')

    due = Decimal(str(data.get('dueAmount', 0) or 0))
    remarks = data.get('remarks', '').strip()

    item.status = st
    item.due_amount = due
    item.remarks = remarks
    item.cleared_by = actor
    item.cleared_at = timezone.now()
    item.save()

    # Check overall clearances status
    all_items = list(ex.clearances.all())
    all_cleared = all(c.status in (ClearanceStatus.CLEARED, ClearanceStatus.WAIVED) for c in all_items)
    any_rejected = any(c.status == ClearanceStatus.REJECTED for c in all_items)

    if all_cleared:
        ex.status = ExitStatus.CLEARANCE_COMPLETED
    elif any_rejected:
        ex.status = ExitStatus.CLEARANCE_PENDING
    else:
        ex.status = ExitStatus.CLEARANCE_PENDING
    ex.save(update_fields=['status', 'updated_at'])

    _audit(actor, 'DEPARTMENT_CLEARANCE_SIGNED', ex.worker_id, clearance_id=str(item.id), category=item.category, status=st, due_amount=str(due))
    return serialize_clearance_item(item)


@transaction.atomic
def record_exit_interview(actor, exit_id, data):
    from rest_framework.exceptions import ValidationError, NotFound

    access.require(actor, 'hr.manage_exits')
    try:
        ex = WorkerExitRecord.objects.select_for_update().select_related('worker').get(id=exit_id)
    except WorkerExitRecord.DoesNotExist:
        raise NotFound('Worker exit record not found.')

    feedback = data.get('feedback', '').strip()
    if not feedback:
        raise ValidationError('Exit interview feedback notes cannot be empty.')

    ex.exit_interview_feedback = feedback
    if 'exitReason' in data and data['exitReason']:
        ex.exit_reason = data['exitReason']
    ex.save(update_fields=['exit_interview_feedback', 'exit_reason', 'updated_at'])

    _audit(actor, 'EXIT_INTERVIEW_RECORDED', ex.worker_id, exit_id=str(ex.id))
    return serialize_worker_exit(ex, include_restricted=True)


@transaction.atomic
def revoke_and_close_exit(actor, exit_id, data=None):
    """The authoritative Phase 7 Revocation Gate. Verifies all clearances, revokes logins, archives worker."""
    from apps.organization.models import RosterShift, StaffDepartmentAssignment
    from rest_framework.exceptions import ValidationError, NotFound

    access.require(actor, 'hr.approve_exit')
    try:
        ex = WorkerExitRecord.objects.select_for_update().select_related('worker', 'worker__user').get(id=exit_id)
    except WorkerExitRecord.DoesNotExist:
        raise NotFound('Worker exit record not found.')

    if ex.status == ExitStatus.REVOKED_AND_CLOSED:
        raise ValidationError('This exit has already been finalized and access revoked.')

    # Verify all clearances are cleared or waived
    pending = ex.clearances.exclude(status__in=[ClearanceStatus.CLEARED, ClearanceStatus.WAIVED])
    if pending.exists():
        categories = ', '.join(c.get_category_display() for c in pending)
        raise ValidationError(f'Cannot finalize exit: Pending or blocked clearances remain ({categories}).')

    data = data or {}
    actual_lwd_raw = data.get('actualLastWorkingDay')
    actual_lwd = datetime.date.fromisoformat(actual_lwd_raw) if actual_lwd_raw else timezone.now().date()

    ex.status = ExitStatus.REVOKED_AND_CLOSED
    ex.actual_last_working_day = actual_lwd
    ex.approved_by = actor
    ex.approved_at = timezone.now()
    ex.revoked_by = actor
    ex.revoked_at = timezone.now()
    ex.fnf_status = FnfStatus.READY_FOR_SETTLEMENT
    ex.save()

    w = ex.worker
    w.employment_status = EmploymentStatus.EXITED
    w.record_status = RecordStatus.ARCHIVED
    w.save(update_fields=['employment_status', 'record_status', 'updated_at'])

    if w.user:
        u = w.user
        if u.role in (RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN):   # security fix AUD-01
            raise PermissionError("A Hospital Admin's login is switched off by another Hospital Admin on the Staff screen, "
                                  "not through an HR exit.")
        u.is_active = False
        u.save(update_fields=['is_active'])
        StaffDepartmentAssignment.objects.filter(user=u).update(is_active=False)
        RosterShift.objects.filter(user=u, day__gt=actual_lwd).delete()

    _audit(actor, 'WORKER_EXIT_COMPLETED_AND_ACCESS_REVOKED', w.id, exit_id=str(ex.id), worker_code=w.worker_code, user_id=str(w.user_id) if w.user_id else None)
    return serialize_worker_exit(ex, include_restricted=access.holds(actor, 'hr.view_exit_restricted'))


@transaction.atomic
def withdraw_worker_exit(actor, exit_id, data=None):
    from rest_framework.exceptions import ValidationError, PermissionDenied, NotFound

    try:
        ex = WorkerExitRecord.objects.select_for_update().select_related('worker', 'worker__user').get(id=exit_id)
    except WorkerExitRecord.DoesNotExist:
        raise NotFound('Worker exit record not found.')

    is_self = (ex.worker.user == actor)
    can_manage = access.holds(actor, 'hr.manage_exits') or access.holds(actor, 'hr.approve_exit')
    if not (is_self or can_manage):
        raise PermissionDenied('You do not have permission to withdraw this exit.')

    if ex.status == ExitStatus.REVOKED_AND_CLOSED:
        raise ValidationError('Cannot withdraw an exit that is already revoked and closed.')

    data = data or {}
    reason = data.get('reason', '').strip()

    ex.status = ExitStatus.WITHDRAWN
    ex.withdrawal_reason = reason
    ex.save(update_fields=['status', 'withdrawal_reason', 'updated_at'])

    w = ex.worker
    w.employment_status = EmploymentStatus.ACTIVE
    w.save(update_fields=['employment_status', 'updated_at'])

    _audit(actor, 'WORKER_EXIT_WITHDRAWN', w.id, exit_id=str(ex.id), reason=reason)
    return serialize_worker_exit(ex, include_restricted=access.holds(actor, 'hr.view_exit_restricted'))


def get_exit_overview(actor):
    can_manage = access.holds(actor, 'hr.manage_exits') or access.holds(actor, 'hr.approve_exit')
    dept_codes = access.department_scope(actor)

    qs = WorkerExitRecord.objects.all()
    if not can_manage:
        if dept_codes:
            qs = qs.filter(worker__primary_department__code__in=dept_codes)
        else:
            qs = qs.filter(worker__user=actor)

    active_notice = qs.filter(status=ExitStatus.NOTICE_PERIOD).count()
    clearance_pending = qs.filter(status=ExitStatus.CLEARANCE_PENDING).count()
    ready_for_revocation = qs.filter(status=ExitStatus.CLEARANCE_COMPLETED).count()
    revoked_and_closed = qs.filter(status=ExitStatus.REVOKED_AND_CLOSED).count()
    total_initiated = qs.exclude(status=ExitStatus.WITHDRAWN).count()

    # Sum of dues across non-withdrawn exits
    active_exit_ids = qs.exclude(status__in=[ExitStatus.REVOKED_AND_CLOSED, ExitStatus.WITHDRAWN]).values_list('id', flat=True)
    total_dues = DepartmentClearanceItem.objects.filter(exit_record_id__in=active_exit_ids).aggregate(models.Sum('due_amount'))['due_amount__sum'] or Decimal('0.00')

    recent_qs = qs.select_related('worker', 'worker__primary_department', 'worker__user', 'initiated_by', 'approved_by', 'revoked_by').prefetch_related('clearances')[:10]
    include_restricted = access.holds(actor, 'hr.view_exit_restricted')

    return {
        'kpis': {
            'totalInitiated': total_initiated,
            'activeNotice': active_notice,
            'clearancePending': clearance_pending,
            'readyForRevocation': ready_for_revocation,
            'revokedAndClosed': revoked_and_closed,
            'totalDues': str(total_dues),
        },
        'recentExits': [serialize_worker_exit(ex, include_restricted=include_restricted) for ex in recent_qs],
    }


# =============================================================================
# Phase 8 (hr-plan §17): Compensation, Payroll Runs, Itemized Payslips & GL Sync
# =============================================================================

def serialize_salary_structure(s):
    if not s:
        return None
    return {
        'id': str(s.id),
        'workerId': str(s.worker_id),
        'workerCode': s.worker.worker_code,
        'workerName': s.worker.full_name,
        'department': s.worker.primary_department.name if s.worker.primary_department else '',
        'designation': s.worker.designation or '',
        'effectiveFrom': s.effective_from.isoformat() if s.effective_from else None,
        'basicPay': str(s.basic_pay),
        'hra': str(s.hra),
        'specialAllowance': str(s.special_allowance),
        'conveyanceAllowance': str(s.conveyance_allowance),
        'medicalAllowance': str(s.medical_allowance),
        'consultantFeeSharePct': str(s.consultant_fee_share_pct),
        'pfApplicable': s.pf_applicable,
        'esiApplicable': s.esi_applicable,
        'ptApplicable': s.pt_applicable,
        'tdsMonthlyAmount': str(s.tds_monthly_amount),
        'grossSalary': str(s.gross_salary),
        'ctcAnnual': str(s.ctc_annual),
        'isActive': s.is_active,
        'createdAt': s.created_at.isoformat() if s.created_at else None,
        'updatedAt': s.updated_at.isoformat() if s.updated_at else None,
    }


def serialize_payroll_period(p):
    if not p:
        return None
    return {
        'id': str(p.id),
        'month': p.month,
        'year': p.year,
        'startDate': p.start_date.isoformat(),
        'endDate': p.end_date.isoformat(),
        'workingDaysCount': p.working_days_count,
        'isClosed': p.is_closed,
        'label': f"{p.year}-{p.month:02d}",
    }


def serialize_worker_payslip(ps):
    if not ps:
        return None
    return {
        'id': str(ps.id),
        'runId': str(ps.payroll_run_id),
        'runCode': ps.payroll_run.run_code,
        'period': f"{ps.payroll_run.period.year}-{ps.payroll_run.period.month:02d}",
        'workerId': str(ps.worker_id),
        'workerCode': ps.worker.worker_code,
        'workerName': ps.worker.full_name,
        'department': ps.worker.primary_department.name if ps.worker.primary_department else '',
        'designation': ps.worker.designation or '',
        'payslipNumber': ps.payslip_number,
        'workingDays': ps.working_days,
        'attendedDays': str(ps.attended_days),
        'paidLeaveDays': str(ps.paid_leave_days),
        'lopDays': str(ps.lop_days),
        'grossEarnings': str(ps.gross_earnings),
        'totalDeductions': str(ps.total_deductions),
        'netSalary': str(ps.net_salary),
        'earningsBreakdown': ps.earnings_breakdown,
        'deductionsBreakdown': ps.deductions_breakdown,
        'employerContributions': ps.employer_contributions,
        'paymentStatus': ps.payment_status,
        'paymentReference': ps.payment_reference,
        'paidAt': ps.paid_at.isoformat() if ps.paid_at else None,
        'createdAt': ps.created_at.isoformat() if ps.created_at else None,
    }


def serialize_payroll_run(r, include_payslips=False):
    if not r:
        return None
    res = {
        'id': str(r.id),
        'runCode': r.run_code,
        'period': serialize_payroll_period(r.period),
        'status': r.status,
        'totalGross': str(r.total_gross),
        'totalDeductions': str(r.total_deductions),
        'totalNetPayable': str(r.total_net_payable),
        'totalEmployerCost': str(r.total_employer_cost),
        'payslipsCount': r.payslips_count,
        'preparedBy': _name(r.prepared_by),
        'preparedById': str(r.prepared_by_id) if r.prepared_by_id else None,
        'reviewedBy': _name(r.reviewed_by),
        'reviewedById': str(r.reviewed_by_id) if r.reviewed_by_id else None,
        'reviewedAt': r.reviewed_at.isoformat() if r.reviewed_at else None,
        'reviewNotes': r.review_notes,
        'approvedBy': _name(r.approved_by),
        'approvedById': str(r.approved_by_id) if r.approved_by_id else None,
        'approvedAt': r.approved_at.isoformat() if r.approved_at else None,
        'approvalNotes': r.approval_notes,
        'postedJournalId': str(r.posted_journal_id) if r.posted_journal_id else None,
        'postedJournalRef': r.posted_journal.reference_no if r.posted_journal else None,
        'createdAt': r.created_at.isoformat() if r.created_at else None,
        'updatedAt': r.updated_at.isoformat() if r.updated_at else None,
    }
    if include_payslips:
        res['payslips'] = [serialize_worker_payslip(p) for p in r.payslips.select_related('worker', 'worker__primary_department', 'payroll_run__period').all()]
    return res


# Payroll's own ledger accounts (gap §30.10 H2). Codes clash with no other department's chart (5000 / 2200 / 1150 are
# Pharmacy COGS, GRNI and unbilled revenue on a new hospital); TDS goes to the hospital's TDS payable 2150.
PAYROLL_ACCOUNTS = {
    'salaries': '5500', 'employer': '5510', 'net': '2500', 'epf': '2510', 'esi': '2520', 'pt': '2530',
    'tds': '2150', 'recovery': '1160',
}


def _ensure_payroll_accounts():
    """The payroll accounts, created when missing. An existing account is never renamed or changed."""
    from apps.accounting.models import ChartOfAccount, AccountType, ControlAccountType
    a = PAYROLL_ACCOUNTS
    accounts = {
        a['salaries']: ('Staff Salaries and Wages', AccountType.EXPENSE, 'payroll', ControlAccountType.NONE),
        a['employer']: ('Employer Statutory Contributions (EPF/ESI)', AccountType.EXPENSE, 'benefits', ControlAccountType.NONE),
        a['net']: ('Net Salaries Payable', AccountType.LIABILITY, 'payable', ControlAccountType.PAYABLE),
        a['tds']: ('TDS Withholding Payable', AccountType.LIABILITY, 'statutory', ControlAccountType.NONE),
        a['epf']: ('Employee Provident Fund (EPF) Payable', AccountType.LIABILITY, 'statutory', ControlAccountType.NONE),
        a['esi']: ('Employee State Insurance (ESI) Payable', AccountType.LIABILITY, 'statutory', ControlAccountType.NONE),
        a['pt']: ('Professional Tax (PT) Payable', AccountType.LIABILITY, 'statutory', ControlAccountType.NONE),
        a['recovery']: ('Staff Dues Recovered from Salary', AccountType.ASSET, 'current_asset', ControlAccountType.NONE),
    }
    coa_map = {}
    for code, (name, acc_type, sub_type, ctrl) in accounts.items():
        obj = ChartOfAccount.objects.filter(code=code).first()
        if obj:
            coa_map[code] = obj
            continue
        obj, _ = ChartOfAccount.objects.get_or_create(
            code=code,
            defaults={
                'name': name,
                'type': acc_type,
                'sub_type': sub_type,
                'is_postable': True,
                'is_control_account': ctrl != ControlAccountType.NONE,
                'control_for': ctrl,
                'active': True,
            }
        )
        coa_map[code] = obj
    return coa_map


ensure_payroll_accounts = _ensure_payroll_accounts   # used by Accounts when a payroll batch is paid out


def get_worker_salary_structure(actor, worker_id):
    from rest_framework.exceptions import PermissionDenied, NotFound
    try:
        w = WorkerRecord.objects.select_related('primary_department', 'salary_structure').get(id=worker_id)
    except WorkerRecord.DoesNotExist:
        raise NotFound('Worker not found.')

    is_self = (w.user == actor)
    has_perm = access.holds(actor, 'hr.view_compensation') or access.holds(actor, 'hr.manage_compensation')
    if not (is_self or has_perm):
        raise PermissionDenied('Access denied: You do not have permission to view worker compensation.')

    struct = getattr(w, 'salary_structure', None)
    return serialize_salary_structure(struct)


@transaction.atomic
def save_worker_salary_structure(actor, worker_id, data):
    from rest_framework.exceptions import PermissionDenied, NotFound, ValidationError
    access.require(actor, 'hr.manage_compensation')

    try:
        w = WorkerRecord.objects.select_related('primary_department').get(id=worker_id)
    except WorkerRecord.DoesNotExist:
        raise NotFound('Worker not found.')

    data = data or {}
    eff_raw = data.get('effectiveFrom')
    effective_from = datetime.date.fromisoformat(eff_raw) if eff_raw else timezone.now().date()

    missing = [k for k in ('basicPay', 'pfApplicable', 'esiApplicable', 'ptApplicable') if data.get(k) in (None, '')]
    if missing:   # nothing assumed (gap §30.10 H4): the basic pay and each statutory choice are HR's decision
        raise ValidationError({k: 'Required.' for k in missing})
    for k in ('pfApplicable', 'esiApplicable', 'ptApplicable'):
        if not isinstance(data.get(k), bool):
            raise ValidationError({k: 'Choose yes or no.'})
    basic_pay = Decimal(str(data.get('basicPay')))
    hra = Decimal(str(data.get('hra', '0.00')))
    special_allowance = Decimal(str(data.get('specialAllowance', '0.00')))
    conveyance = Decimal(str(data.get('conveyanceAllowance', '0.00')))
    medical = Decimal(str(data.get('medicalAllowance', '0.00')))
    fee_share = Decimal(str(data.get('consultantFeeSharePct', '0.00')))
    pf_applicable = data['pfApplicable']
    esi_applicable = data['esiApplicable']
    pt_applicable = data['ptApplicable']
    tds = Decimal(str(data.get('tdsMonthlyAmount', '0.00')))

    if basic_pay <= Decimal('0.00'):
        raise ValidationError({'basicPay': 'Basic pay must be more than zero.'})

    struct, created = WorkerSalaryStructure.objects.get_or_create(
        worker=w,
        defaults={
            'effective_from': effective_from,
            'basic_pay': basic_pay,
            'hra': hra,
            'special_allowance': special_allowance,
            'conveyance_allowance': conveyance,
            'medical_allowance': medical,
            'consultant_fee_share_pct': fee_share,
            'pf_applicable': pf_applicable,
            'esi_applicable': esi_applicable,
            'pt_applicable': pt_applicable,
            'tds_monthly_amount': tds,
            'created_by': actor,
        }
    )
    if not created:
        struct.effective_from = effective_from
        struct.basic_pay = basic_pay
        struct.hra = hra
        struct.special_allowance = special_allowance
        struct.conveyance_allowance = conveyance
        struct.medical_allowance = medical
        struct.consultant_fee_share_pct = fee_share
        struct.pf_applicable = pf_applicable
        struct.esi_applicable = esi_applicable
        struct.pt_applicable = pt_applicable
        struct.tds_monthly_amount = tds
        struct.save()

    _audit(actor, 'SALARY_STRUCTURE_UPDATED', w.id, basic_pay=str(basic_pay), gross=str(struct.gross_salary), ctc=str(struct.ctc_annual))
    return serialize_salary_structure(struct)


def list_worker_salary_structures(actor, search='', department=''):
    access.require(actor, 'hr.view_compensation')

    qs = WorkerRecord.objects.filter(record_status=RecordStatus.ACTIVE).select_related('primary_department', 'salary_structure')
    if search:
        qs = qs.filter(Q(full_name__icontains=search) | Q(worker_code__icontains=search))
    if department:
        qs = qs.filter(primary_department__code=department)

    results = []
    for w in qs[:100]:
        struct = getattr(w, 'salary_structure', None)
        results.append({
            'workerId': str(w.id),
            'workerCode': w.worker_code,
            'workerName': w.full_name,
            'department': w.primary_department.name if w.primary_department else '',
            'designation': w.designation or '',
            'hasStructure': struct is not None,
            'structure': serialize_salary_structure(struct) if struct else None,
        })
    return results


def get_or_create_payroll_period(year, month, working_days_count=30):
    start_date = datetime.date(year, month, 1)
    if month == 12:
        end_date = datetime.date(year, 12, 31)
    else:
        end_date = datetime.date(year, month + 1, 1) - datetime.timedelta(days=1)

    period, _ = PayrollPeriod.objects.get_or_create(
        year=year,
        month=month,
        defaults={
            'start_date': start_date,
            'end_date': end_date,
            'working_days_count': working_days_count,
        }
    )
    return period


def list_payroll_periods(actor):
    access.require(actor, 'hr.view_compensation')
    periods = PayrollPeriod.objects.all().order_by('-year', '-month')
    return [serialize_payroll_period(p) for p in periods]


@transaction.atomic
def generate_payroll_run(actor, data):
    from rest_framework.exceptions import PermissionDenied, ValidationError
    access.require(actor, 'hr.run_payroll')

    data = data or {}
    year = int(data.get('year', timezone.now().year))
    month = int(data.get('month', timezone.now().month))
    working_days = int(data.get('workingDays', 30))

    period = get_or_create_payroll_period(year, month, working_days)
    if period.is_closed:
        raise ValidationError(f"Payroll period {period} is already closed.")

    # Check for existing run in period
    existing = PayrollRun.objects.filter(period=period).exclude(status=PayrollRunStatus.REVERSED).first()
    if existing:
        if existing.status in [PayrollRunStatus.POSTED_TO_GL, PayrollRunStatus.PAID]:
            raise ValidationError(f"A finalized payroll run ({existing.run_code}) already exists for this period.")
        # If in DRAFT, delete existing payslips and re-generate
        existing.payslips.all().delete()
        run = existing
        run.status = PayrollRunStatus.DRAFT
        run.prepared_by = actor
    else:
        import uuid
        code_suffix = uuid.uuid4().hex[:6].upper()
        run_code = f"PR-{year}{month:02d}-{code_suffix}"
        run = PayrollRun.objects.create(
            run_code=run_code,
            period=period,
            status=PayrollRunStatus.DRAFT,
            prepared_by=actor,
        )

    # Fetch active workers with active salary structures
    workers = WorkerRecord.objects.filter(
        employment_status__in=[EmploymentStatus.ACTIVE, EmploymentStatus.ON_NOTICE],
        record_status=RecordStatus.ACTIVE,
        salary_structure__isnull=False,
    ).select_related('salary_structure', 'primary_department')

    total_gross = Decimal('0.00')
    total_deductions = Decimal('0.00')
    total_net_payable = Decimal('0.00')
    total_employer_cost = Decimal('0.00')
    payslips_count = 0

    for idx, w in enumerate(workers, start=1):
        struct = w.salary_structure
        if not struct.is_active:
            continue

        # Pro-rata attendance & leave analysis
        att_records = AttendanceRecord.objects.filter(
            worker=w,
            date__gte=period.start_date,
            date__lte=period.end_date,
        )
        if att_records.exists():
            attended = Decimal(str(att_records.filter(status__in=[
                AttendanceStatus.PRESENT, AttendanceStatus.LATE, AttendanceStatus.MISSED_CHECKOUT
            ]).count()))
            half_days = Decimal(str(att_records.filter(status=AttendanceStatus.HALF_DAY).count())) * Decimal('0.5')
            attended += half_days

            paid_leaves = Decimal(str(att_records.filter(status__in=[
                AttendanceStatus.ON_LEAVE, AttendanceStatus.HOLIDAY, AttendanceStatus.OFF
            ]).count()))

            absent_count = Decimal(str(att_records.filter(status=AttendanceStatus.ABSENT).count())) + half_days
            lop_days = absent_count
        else:
            attended = Decimal(str(period.working_days_count))
            paid_leaves = Decimal('0.0')
            lop_days = Decimal('0.0')

        # Earnings calculation
        per_day_wage = struct.gross_salary / Decimal(str(period.working_days_count))
        lop_deduction = (per_day_wage * lop_days).quantize(Decimal('0.01'))

        basic_earned = struct.basic_pay
        hra_earned = struct.hra
        special_earned = struct.special_allowance
        conveyance_earned = struct.conveyance_allowance
        medical_earned = struct.medical_allowance

        gross_earned = (struct.gross_salary - lop_deduction).quantize(Decimal('0.01'))
        if gross_earned < Decimal('0.00'):
            gross_earned = Decimal('0.00')

        # Statutory deductions
        epf_employee = (struct.basic_pay * Decimal('0.12')).quantize(Decimal('0.01')) if struct.pf_applicable else Decimal('0.00')
        epf_employer = epf_employee

        esi_employee = (gross_earned * Decimal('0.0075')).quantize(Decimal('0.01')) if struct.esi_applicable else Decimal('0.00')
        esi_employer = (gross_earned * Decimal('0.0325')).quantize(Decimal('0.01')) if struct.esi_applicable else Decimal('0.00')

        pt_amount = Decimal('200.00') if struct.pt_applicable and gross_earned >= Decimal('15000.00') else Decimal('0.00')
        tds_amount = struct.tds_monthly_amount

        clearance_recovery = Decimal('0.00')
        try:
            ex = getattr(w, 'exit_record', None)
            if ex and ex.status != ExitStatus.WITHDRAWN and ex.fnf_status in [FnfStatus.PENDING, FnfStatus.READY_FOR_SETTLEMENT]:
                dues_sum = ex.clearances.filter(due_amount__gt=0).aggregate(models.Sum('due_amount'))['due_amount__sum'] or Decimal('0.00')
                clearance_recovery = dues_sum
        except Exception:
            clearance_recovery = Decimal('0.00')

        # Exit dues are recovered only from what is left after statutory deductions; the rest stays with the exit
        # settlement (gap §30.10 H3), so the payslip and the journal always balance.
        statutory = epf_employee + esi_employee + pt_amount + tds_amount
        left = gross_earned - statutory
        if left < Decimal('0.00'):
            raise ValidationError(f"{w.full_name} ({w.worker_code}): statutory deductions (₹{statutory}) exceed this month's "
                                  f"earnings (₹{gross_earned}). Correct the salary structure or attendance before running payroll.")
        clearance_recovery = min(clearance_recovery, left)
        total_worker_deductions = statutory + clearance_recovery
        net_salary = gross_earned - total_worker_deductions

        employer_total_cost = gross_earned + epf_employer + esi_employer

        payslip_num = f"PS-{year}{month:02d}-{w.worker_code}-{idx:03d}"

        WorkerPayslip.objects.create(
            payroll_run=run,
            worker=w,
            payslip_number=payslip_num,
            working_days=period.working_days_count,
            attended_days=attended,
            paid_leave_days=paid_leaves,
            lop_days=lop_days,
            gross_earnings=gross_earned,
            total_deductions=total_worker_deductions,
            net_salary=net_salary,
            earnings_breakdown={
                'basicPay': str(basic_earned),
                'hra': str(hra_earned),
                'specialAllowance': str(special_earned),
                'conveyanceAllowance': str(conveyance_earned),
                'medicalAllowance': str(medical_earned),
                'lopDeduction': str(lop_deduction),
                'consultantFeeShare': '0.00',
            },
            deductions_breakdown={
                'epf': str(epf_employee),
                'esi': str(esi_employee),
                'professionalTax': str(pt_amount),
                'tds': str(tds_amount),
                'clearanceDuesRecovery': str(clearance_recovery),
            },
            employer_contributions={
                'epfEmployer': str(epf_employer),
                'esiEmployer': str(esi_employer),
            },
            payment_status=PayslipPaymentStatus.PENDING,
        )

        total_gross += gross_earned
        total_deductions += total_worker_deductions
        total_net_payable += net_salary
        total_employer_cost += employer_total_cost
        payslips_count += 1

    run.total_gross = total_gross
    run.total_deductions = total_deductions
    run.total_net_payable = total_net_payable
    run.total_employer_cost = total_employer_cost
    run.payslips_count = payslips_count
    run.save()

    _audit(actor, 'PAYROLL_RUN_GENERATED', None, run_code=run.run_code, period=str(period), payslips=payslips_count, total_net=str(total_net_payable))
    return serialize_payroll_run(run, include_payslips=True)


@transaction.atomic
def review_payroll_run(actor, run_id, notes=''):
    from rest_framework.exceptions import PermissionDenied, NotFound, ValidationError
    if not (access.holds(actor, 'hr.run_payroll') or access.holds(actor, 'hr.approve_payroll')):
        raise PermissionDenied('Access denied: You do not have authority to review payroll runs.')

    try:
        run = PayrollRun.objects.select_for_update().select_related('period', 'prepared_by', 'posted_journal').get(id=run_id)
    except PayrollRun.DoesNotExist:
        raise NotFound('Payroll run not found.')

    if run.status != PayrollRunStatus.DRAFT:
        raise ValidationError(f"Cannot review payroll run with status '{run.status}'. Only DRAFT runs can be reviewed.")

    run.status = PayrollRunStatus.REVIEWED
    run.reviewed_by = actor
    run.reviewed_at = timezone.now()
    run.review_notes = notes.strip()
    run.save()

    _audit(actor, 'PAYROLL_RUN_REVIEWED', None, run_code=run.run_code, notes=notes)
    return serialize_payroll_run(run)


@transaction.atomic
def approve_and_post_payroll(actor, run_id, notes=''):
    from rest_framework.exceptions import PermissionDenied, NotFound, ValidationError
    from apps.accounting.models import Journal, JournalLine, JournalEntryType, JournalStatus
    from apps.accounting.services import JournalService

    access.require(actor, 'hr.approve_payroll')

    try:
        run = PayrollRun.objects.select_for_update().select_related('period', 'prepared_by').prefetch_related('payslips').get(id=run_id)
    except PayrollRun.DoesNotExist:
        raise NotFound('Payroll run not found.')

    # Maker-Checker verification
    if run.prepared_by_id == actor.id:
        raise ValidationError('Maker-Checker Violation: The user who prepared the payroll run cannot authorize and post it.')

    if run.status not in [PayrollRunStatus.DRAFT, PayrollRunStatus.REVIEWED]:
        raise ValidationError(f"Cannot authorize payroll run in status '{run.status}': it has already been sent to Accounts.")

    # Ensure Chart of Accounts exist
    coa = _ensure_payroll_accounts()

    sum_gross = Decimal('0.00')
    sum_epf_emp = Decimal('0.00')
    sum_esi_emp = Decimal('0.00')
    sum_pt = Decimal('0.00')
    sum_tds = Decimal('0.00')
    sum_clearance = Decimal('0.00')
    sum_net = Decimal('0.00')
    sum_epf_co = Decimal('0.00')
    sum_esi_co = Decimal('0.00')

    for p in run.payslips.all():
        sum_gross += p.gross_earnings
        sum_net += p.net_salary
        ded = p.deductions_breakdown or {}
        sum_epf_emp += Decimal(str(ded.get('epf', '0.00')))
        sum_esi_emp += Decimal(str(ded.get('esi', '0.00')))
        sum_pt += Decimal(str(ded.get('professionalTax', '0.00')))
        sum_tds += Decimal(str(ded.get('tds', '0.00')))
        sum_clearance += Decimal(str(ded.get('clearanceDuesRecovery', '0.00')))

        emp = p.employer_contributions or {}
        sum_epf_co += Decimal(str(emp.get('epfEmployer', '0.00')))
        sum_esi_co += Decimal(str(emp.get('esiEmployer', '0.00')))

    employer_benefits_total = sum_epf_co + sum_esi_co
    total_debits = sum_gross + employer_benefits_total

    total_credits = (
        sum_net +
        (sum_epf_emp + sum_epf_co) +
        (sum_esi_emp + sum_esi_co) +
        sum_pt +
        sum_tds +
        sum_clearance
    )

    if total_debits != total_credits:   # never plugged into net pay (gap §30.10 H3)
        raise ValidationError(f"Payroll run {run.run_code} does not balance (debits ₹{total_debits}, credits ₹{total_credits}). "
                              f"Generate the run again before approving it.")

    # The journal is built as a draft and sent into Accounts' approval chain (submit -> approve -> post). Nothing reaches
    # the General Ledger from HR: Accounts posts it on final approval, and only then are the payslips treated as paid.
    posting_period = f"{run.period.year}-{run.period.month:02d}"
    journal = Journal.objects.create(
        branch_id='MAIN',
        reference_no=f"JV-PAY-{run.run_code}",
        journal_date=run.period.end_date,
        posting_period=posting_period,
        entry_type=JournalEntryType.PAYROLL,
        source='system',
        description=f"Payroll disbursement & statutory liabilities for period {posting_period} ({run.payslips_count} staff)",
        total_debit=total_debits,
        total_credit=total_credits,
        status=JournalStatus.DRAFT,
        maker=actor,
    )
    total_epf = sum_epf_emp + sum_epf_co
    total_esi = sum_esi_emp + sum_esi_co
    a = PAYROLL_ACCOUNTS
    lines = [
        (a['salaries'], sum_gross, True, f"Gross staff salaries for {posting_period}"),
        (a['employer'], employer_benefits_total, True, f"Employer statutory contribution (EPF ₹{sum_epf_co}, ESI ₹{sum_esi_co})"),
        (a['net'], sum_net, False, f"Net salaries payable to staff bank accounts for {posting_period}"),
        (a['epf'], total_epf, False, f"EPF contribution payable to EPFO for {posting_period}"),
        (a['esi'], total_esi, False, f"ESI contribution payable to ESIC for {posting_period}"),
        (a['pt'], sum_pt, False, f"Professional tax deducted for {posting_period}"),
        (a['tds'], sum_tds, False, f"TDS withholding tax under section 192 for {posting_period}"),
        (a['recovery'], sum_clearance, False, "Exit clearance and asset loss dues recovered from final settlement"),
    ]
    line_no = 0
    for code, amount, is_debit, narration in lines:
        if code not in (a['salaries'], a['net']) and amount <= Decimal('0.00'):
            continue
        line_no += 1
        JournalLine.objects.create(journal=journal, line_no=line_no, account=coa[code], narration=narration,
                                   debit=amount if is_debit else Decimal('0.00'), credit=Decimal('0.00') if is_debit else amount)
    approval = JournalService.submit_journal(journal.id, actor, version=journal.version)

    run.status = PayrollRunStatus.FINANCE_APPROVED
    run.approved_by = actor
    run.approved_at = timezone.now()
    run.approval_notes = notes.strip()
    run.posted_journal = journal
    run.save()

    run.period.is_closed = True
    run.period.save(update_fields=['is_closed', 'updated_at'])

    _audit(actor, 'PAYROLL_APPROVED_SENT_TO_ACCOUNTS', None, run_code=run.run_code, journal_ref=journal.reference_no,
           approval_request=str(approval.id), debits=str(total_debits))
    return serialize_payroll_run(run, include_payslips=True)


def sync_payroll_postings():
    """Runs whose journal Accounts has since posted become POSTED_TO_GL; their payslips are marked paid and settled exits closed."""
    from apps.accounting.models import JournalStatus
    runs = PayrollRun.objects.filter(status=PayrollRunStatus.FINANCE_APPROVED, posted_journal__status=JournalStatus.POSTED)
    for run in runs:
        with transaction.atomic():
            run.status = PayrollRunStatus.POSTED_TO_GL
            run.save(update_fields=['status', 'updated_at'])
            run.payslips.all().update(payment_status=PayslipPaymentStatus.DISBURSED, paid_at=timezone.now())
            for p in run.payslips.select_related('worker'):
                ex = getattr(p.worker, 'exit_record', None)
                if ex and ex.status == ExitStatus.REVOKED_AND_CLOSED and ex.fnf_status != FnfStatus.SETTLED:
                    ex.fnf_status = FnfStatus.SETTLED
                    ex.save(update_fields=['fnf_status', 'updated_at'])


def list_payroll_runs(actor):
    access.require(actor, 'hr.view_compensation')
    sync_payroll_postings()
    runs = PayrollRun.objects.select_related('period', 'prepared_by', 'reviewed_by', 'approved_by', 'posted_journal').order_by('-period__year', '-period__month', '-created_at')
    return [serialize_payroll_run(r) for r in runs]


def get_payroll_run_detail(actor, run_id):
    from rest_framework.exceptions import NotFound
    access.require(actor, 'hr.view_compensation')
    try:
        run = PayrollRun.objects.select_related('period', 'prepared_by', 'reviewed_by', 'approved_by', 'posted_journal').prefetch_related('payslips', 'payslips__worker', 'payslips__worker__primary_department').get(id=run_id)
    except PayrollRun.DoesNotExist:
        raise NotFound('Payroll run not found.')
    return serialize_payroll_run(run, include_payslips=True)


def get_my_payslips(user):
    from rest_framework.exceptions import NotFound
    try:
        w = WorkerRecord.objects.get(user=user)
    except WorkerRecord.DoesNotExist:
        return []

    payslips = WorkerPayslip.objects.filter(
        worker=w,
        payroll_run__status__in=[PayrollRunStatus.POSTED_TO_GL, PayrollRunStatus.PAID, PayrollRunStatus.FINANCE_APPROVED]
    ).select_related('payroll_run', 'payroll_run__period', 'worker', 'worker__primary_department').order_by('-payroll_run__period__year', '-payroll_run__period__month')

    return [serialize_worker_payslip(ps) for ps in payslips]


def get_payslip_detail(actor, payslip_id):
    from rest_framework.exceptions import PermissionDenied, NotFound
    try:
        ps = WorkerPayslip.objects.select_related('payroll_run', 'payroll_run__period', 'worker', 'worker__primary_department', 'worker__user').get(id=payslip_id)
    except WorkerPayslip.DoesNotExist:
        raise NotFound('Payslip not found.')

    is_self = (ps.worker.user == actor)
    has_perm = access.holds(actor, 'hr.view_compensation')
    if not (is_self or has_perm):
        raise PermissionDenied('Access denied: You cannot view this payslip.')

    return serialize_worker_payslip(ps)


def get_payroll_overview(actor):
    access.require(actor, 'hr.view_compensation')

    active_structures = WorkerSalaryStructure.objects.filter(is_active=True).count()
    draft_runs = PayrollRun.objects.filter(status=PayrollRunStatus.DRAFT).count()
    reviewed_runs = PayrollRun.objects.filter(status=PayrollRunStatus.REVIEWED).count()
    posted_runs = PayrollRun.objects.filter(status=PayrollRunStatus.POSTED_TO_GL).count()

    total_disbursed_ytd = PayrollRun.objects.filter(status=PayrollRunStatus.POSTED_TO_GL).aggregate(models.Sum('total_net_payable'))['total_net_payable__sum'] or Decimal('0.00')

    latest_period = PayrollPeriod.objects.order_by('-year', '-month').first()
    recent_runs = PayrollRun.objects.select_related('period', 'prepared_by', 'reviewed_by', 'approved_by', 'posted_journal').order_by('-created_at')[:8]

    return {
        'kpis': {
            'activeStructures': active_structures,
            'draftRuns': draft_runs,
            'reviewedRuns': reviewed_runs,
            'postedRuns': posted_runs,
            'totalDisbursedYtd': str(total_disbursed_ytd),
            'latestPeriod': f"{latest_period.year}-{latest_period.month:02d}" if latest_period else None,
        },
        'recentRuns': [serialize_payroll_run(r) for r in recent_runs],
    }


# ---------------------------------------------------------------- Phase 9: Performance Appraisal & Training Services

def serialize_appraisal_cycle(cycle):
    return {
        'id': str(cycle.id),
        'code': cycle.code,
        'title': cycle.title,
        'cycleType': cycle.cycle_type,
        'startDate': str(cycle.start_date),
        'endDate': str(cycle.end_date),
        'selfAppraisalDeadline': str(cycle.self_appraisal_deadline),
        'managerReviewDeadline': str(cycle.manager_review_deadline),
        'status': cycle.status,
        'description': cycle.description,
        'totalAppraisals': cycle.appraisals.count(),
        'finalizedAppraisals': cycle.appraisals.filter(status=AppraisalStatus.FINALIZED).count(),
        'createdAt': cycle.created_at.isoformat(),
    }


def serialize_worker_appraisal(a):
    return {
        'id': str(a.id),
        'cycleId': str(a.cycle_id),
        'cycleCode': a.cycle.code,
        'cycleTitle': a.cycle.title,
        'cycleStatus': a.cycle.status,
        'workerId': str(a.worker_id),
        'workerName': a.worker.full_name,
        'workerCode': a.worker.worker_code,
        'department': a.worker.primary_department.name if a.worker.primary_department else None,
        'managerId': str(a.manager_id) if a.manager_id else None,
        'managerName': a.manager.full_name if a.manager else None,
        'status': a.status,
        'selfRating': float(a.self_rating) if a.self_rating is not None else None,
        'managerRating': float(a.manager_rating) if a.manager_rating is not None else None,
        'finalRating': float(a.final_rating) if a.final_rating is not None else None,
        'selfComments': a.self_comments,
        'managerComments': a.manager_comments,
        'committeeComments': a.committee_comments,
        'competencies': a.competencies or [],
        'goalsReview': a.goals_review or [],
        'developmentPlan': a.development_plan,
        'submittedSelfAt': a.submitted_self_at.isoformat() if a.submitted_self_at else None,
        'reviewedByManagerAt': a.reviewed_by_manager_at.isoformat() if a.reviewed_by_manager_at else None,
        'finalizedAt': a.finalized_at.isoformat() if a.finalized_at else None,
        'finalizedBy': (a.finalized_by.get_full_name() or a.finalized_by.username) if a.finalized_by else None,
    }


def serialize_training_program(p):
    return {
        'id': str(p.id),
        'code': p.code,
        'title': p.title,
        'category': p.category,
        'description': p.description,
        'targetRoles': p.target_roles or [],
        'isMandatory': p.is_mandatory,
        'validityMonths': p.validity_months,
        'creditHours': float(p.credit_hours),
        'passingScore': float(p.passing_score),
        'linkedCredentialTypeId': str(p.linked_credential_type_id) if p.linked_credential_type_id else None,
        'linkedCredentialTypeName': p.linked_credential_type.name if p.linked_credential_type else None,
        'isActive': p.is_active,
        'totalSessions': p.sessions.count(),
        'createdAt': p.created_at.isoformat(),
    }


def _to_iso(dt):
    if not dt:
        return None
    if hasattr(dt, 'isoformat'):
        return dt.isoformat()
    return str(dt)


def serialize_training_session(s):
    enrolled = s.enrollments.count()
    return {
        'id': str(s.id),
        'programId': str(s.program_id),
        'programCode': s.program.code,
        'programTitle': s.program.title,
        'programCategory': s.program.category,
        'sessionCode': s.session_code,
        'trainerName': s.trainer_name,
        'startDatetime': _to_iso(s.start_datetime),
        'endDatetime': _to_iso(s.end_datetime),
        'venue': s.venue,
        'maxSeats': s.max_seats,
        'status': s.status,
        'notes': s.notes,
        'enrolledCount': enrolled,
        'availableSeats': max(0, s.max_seats - enrolled),
        'createdAt': _to_iso(s.created_at),
    }


def serialize_training_enrollment(e):
    return {
        'id': str(e.id),
        'sessionId': str(e.session_id),
        'sessionCode': e.session.session_code,
        'programId': str(e.session.program_id),
        'programTitle': e.session.program.title,
        'programCategory': e.session.program.category,
        'startDatetime': _to_iso(e.session.start_datetime),
        'endDatetime': _to_iso(e.session.end_datetime),
        'venue': e.session.venue,
        'workerId': str(e.worker_id),
        'workerName': e.worker.full_name,
        'workerCode': e.worker.worker_code,
        'department': e.worker.primary_department.name if e.worker.primary_department else None,
        'status': e.status,
        'preScore': float(e.pre_score) if e.pre_score is not None else None,
        'postScore': float(e.post_score) if e.post_score is not None else None,
        'certificateNumber': e.certificate_number,
        'certificateIssuedAt': _to_iso(e.certificate_issued_at),
        'remarks': e.remarks,
        'creditHours': float(e.session.program.credit_hours) if (e.status == EnrollmentStatus.PASSED) else 0.0,
        'createdAt': _to_iso(e.created_at),
    }


# --- Appraisal Cycle Services

def list_appraisal_cycles(actor):
    cycles = AppraisalCycle.objects.prefetch_related('appraisals').order_by('-start_date')
    return [serialize_appraisal_cycle(c) for c in cycles]


def create_appraisal_cycle(actor, payload):
    from rest_framework.exceptions import ValidationError
    access.require(actor, 'hr.manage_appraisals')

    title = payload.get('title', '').strip()
    if not title:
        raise ValidationError({'title': 'Appraisal cycle title is required.'})

    cycle_type = payload.get('cycleType', AppraisalCycleType.ANNUAL)
    code = payload.get('code', '').strip().upper()
    if not code:
        today = timezone.localdate()
        code = f"CYC-{today.year}-{today.month:02d}-{AppraisalCycle.objects.count() + 1}"

    start_date = payload.get('startDate')
    end_date = payload.get('endDate')
    self_deadline = payload.get('selfAppraisalDeadline') or end_date
    mgr_deadline = payload.get('managerReviewDeadline') or end_date

    if not (start_date and end_date):
        raise ValidationError({'dates': 'Start date and end date are required.'})

    cycle = AppraisalCycle.objects.create(
        code=code,
        title=title,
        cycle_type=cycle_type,
        start_date=start_date,
        end_date=end_date,
        self_appraisal_deadline=self_deadline,
        manager_review_deadline=mgr_deadline,
        description=payload.get('description', ''),
        status=AppraisalCycleStatus.ACTIVE if payload.get('activateImmediately') else AppraisalCycleStatus.DRAFT,
        created_by=actor,
    )

    _audit(actor, 'APPRAISAL_CYCLE_CREATED', None, cycle_code=cycle.code, title=cycle.title)
    return serialize_appraisal_cycle(cycle)


def update_appraisal_cycle_status(actor, cycle_id, new_status):
    from rest_framework.exceptions import NotFound, ValidationError
    access.require(actor, 'hr.manage_appraisals')

    try:
        cycle = AppraisalCycle.objects.get(id=cycle_id)
    except AppraisalCycle.DoesNotExist:
        raise NotFound('Appraisal cycle not found.')

    if new_status not in AppraisalCycleStatus.values:
        raise ValidationError({'status': f'Invalid status. Allowed: {AppraisalCycleStatus.values}'})

    cycle.status = new_status
    cycle.save(update_fields=['status', 'updated_at'])
    _audit(actor, 'APPRAISAL_CYCLE_STATUS_CHANGED', None, cycle_code=cycle.code, status=new_status)
    return serialize_appraisal_cycle(cycle)


def initialize_cycle_appraisals(actor, cycle_id, department_id=None):
    from rest_framework.exceptions import NotFound
    access.require(actor, 'hr.manage_appraisals')

    try:
        cycle = AppraisalCycle.objects.get(id=cycle_id)
    except AppraisalCycle.DoesNotExist:
        raise NotFound('Appraisal cycle not found.')

    worker_qs = WorkerRecord.objects.filter(employment_status=EmploymentStatus.ACTIVE)
    if department_id:
        worker_qs = worker_qs.filter(primary_department_id=department_id)

    default_competencies = [
        {'name': 'Clinical Quality & Patient Care', 'weight': 25, 'description': 'Follows clinical protocols, care pathways, and patient safety.'},
        {'name': 'NABH Compliance & Infection Control', 'weight': 25, 'description': 'Hand hygiene, bio-medical waste segregation, and statutory audit readiness.'},
        {'name': 'Teamwork & Interprofessional Communication', 'weight': 25, 'description': 'Collaborates with nurses, consultants, and administrative teams.'},
        {'name': 'Work Ethic, Shift Discipline & Punctuality', 'weight': 25, 'description': 'Attendance reliability, shift handovers, and policy adherence.'},
    ]

    created_count = 0
    for w in worker_qs:
        appraisal, created = WorkerAppraisal.objects.get_or_create(
            cycle=cycle,
            worker=w,
            defaults={
                'status': AppraisalStatus.PENDING_SELF,
                'competencies': default_competencies,
                'goals_review': [],
            }
        )
        if created:
            created_count += 1

    _audit(actor, 'APPRAISALS_INITIALIZED', None, cycle_code=cycle.code, count=created_count)
    return {'createdCount': created_count, 'totalCycleAppraisals': cycle.appraisals.count()}


# --- Worker Appraisal Services

def list_worker_appraisals(actor, cycle_id=None, worker_id=None, department_id=None, status=None):
    qs = WorkerAppraisal.objects.select_related('cycle', 'worker', 'worker__primary_department', 'manager', 'finalized_by')

    dept_codes = access.department_scope(actor)
    has_hr = access.holds(actor, 'hr.view_appraisals')

    if dept_codes and not access.holds(actor, 'hr.manage_appraisals'):
        qs = qs.filter(Q(worker__primary_department__code__in=dept_codes) | Q(worker__user=actor) | Q(manager__user=actor))
    elif not has_hr:
        qs = qs.filter(Q(worker__user=actor) | Q(manager__user=actor))

    if cycle_id:
        qs = qs.filter(cycle_id=cycle_id)
    if worker_id:
        qs = qs.filter(worker_id=worker_id)
    if department_id:
        qs = qs.filter(worker__primary_department_id=department_id)
    if status:
        qs = qs.filter(status=status)

    return [serialize_worker_appraisal(a) for a in qs.order_by('worker__full_name')]


def get_worker_appraisal_detail(actor, appraisal_id):
    from rest_framework.exceptions import NotFound, PermissionDenied
    try:
        a = WorkerAppraisal.objects.select_related('cycle', 'worker', 'worker__primary_department', 'manager', 'finalized_by').get(id=appraisal_id)
    except WorkerAppraisal.DoesNotExist:
        raise NotFound('Appraisal record not found.')

    dept_codes = access.department_scope(actor)
    is_self = (a.worker.user == actor)
    is_manager = (a.manager and a.manager.user == actor)
    has_admin = access.holds(actor, 'hr.view_appraisals')
    in_dept = dept_codes and a.worker.primary_department and (a.worker.primary_department.code in dept_codes)

    if not (is_self or is_manager or has_admin or in_dept):
        raise PermissionDenied('Access denied: You cannot view this appraisal.')

    return serialize_worker_appraisal(a)


def submit_self_appraisal(actor, appraisal_id, payload):
    from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
    try:
        a = WorkerAppraisal.objects.select_related('cycle', 'worker').get(id=appraisal_id)
    except WorkerAppraisal.DoesNotExist:
        raise NotFound('Appraisal record not found.')

    is_self = (a.worker.user == actor)
    has_hr = access.holds(actor, 'hr.manage_appraisals')
    if not (is_self or has_hr):
        raise PermissionDenied('Only the employee may submit their self-appraisal.')

    if a.status == AppraisalStatus.FINALIZED:
        raise ValidationError('This appraisal has already been finalized.')

    self_rating = payload.get('selfRating')
    if self_rating is not None:
        try:
            a.self_rating = Decimal(str(self_rating))
        except Exception:
            raise ValidationError({'selfRating': 'Invalid rating number.'})

    a.self_comments = payload.get('selfComments', a.self_comments)
    if 'competencies' in payload and isinstance(payload['competencies'], list):
        a.competencies = payload['competencies']
    if 'goalsReview' in payload and isinstance(payload['goalsReview'], list):
        a.goals_review = payload['goalsReview']

    a.status = AppraisalStatus.SUBMITTED_SELF
    a.submitted_self_at = timezone.now()
    a.save()

    _audit(actor, 'APPRAISAL_SELF_SUBMITTED', str(a.worker_id), appraisal_id=str(a.id), rating=str(a.self_rating))
    return serialize_worker_appraisal(a)


def submit_manager_review(actor, appraisal_id, payload):
    from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
    try:
        a = WorkerAppraisal.objects.select_related('cycle', 'worker', 'worker__primary_department', 'manager').get(id=appraisal_id)
    except WorkerAppraisal.DoesNotExist:
        raise NotFound('Appraisal record not found.')

    is_manager = (a.manager and a.manager.user == actor)
    dept_codes = access.department_scope(actor)
    in_dept = dept_codes and a.worker.primary_department and (a.worker.primary_department.code in dept_codes)
    has_hr = access.holds(actor, 'hr.manage_appraisals')

    if not (is_manager or in_dept or has_hr):
        raise PermissionDenied('You are not authorized to submit a manager review for this staff member.')

    if a.status == AppraisalStatus.FINALIZED:
        raise ValidationError('This appraisal has already been finalized.')

    mgr_rating = payload.get('managerRating')
    if mgr_rating is not None:
        try:
            a.manager_rating = Decimal(str(mgr_rating))
        except Exception:
            raise ValidationError({'managerRating': 'Invalid rating number.'})

    a.manager_comments = payload.get('managerComments', a.manager_comments)
    a.development_plan = payload.get('developmentPlan', a.development_plan)
    if 'competencies' in payload and isinstance(payload['competencies'], list):
        a.competencies = payload['competencies']

    a.status = AppraisalStatus.REVIEWED
    a.reviewed_by_manager_at = timezone.now()
    if not a.manager and hasattr(actor, 'worker_record'):
        a.manager = actor.worker_record
    a.save()

    _audit(actor, 'APPRAISAL_MANAGER_REVIEWED', str(a.worker_id), appraisal_id=str(a.id), rating=str(a.manager_rating))
    return serialize_worker_appraisal(a)


def finalize_appraisal(actor, appraisal_id, payload):
    from rest_framework.exceptions import NotFound, ValidationError
    access.require(actor, 'hr.manage_appraisals')

    try:
        a = WorkerAppraisal.objects.select_related('cycle', 'worker', 'worker__primary_department').get(id=appraisal_id)
    except WorkerAppraisal.DoesNotExist:
        raise NotFound('Appraisal record not found.')

    final_rating = payload.get('finalRating') or a.manager_rating or a.self_rating
    if final_rating is None:
        raise ValidationError({'finalRating': 'A final rating (1.0 - 5.0) is required for normalization.'})

    try:
        a.final_rating = Decimal(str(final_rating))
    except Exception:
        raise ValidationError({'finalRating': 'Invalid rating number.'})

    a.committee_comments = payload.get('committeeComments', a.committee_comments)
    a.status = AppraisalStatus.FINALIZED
    a.finalized_at = timezone.now()
    a.finalized_by = actor
    a.save()

    _audit(actor, 'APPRAISAL_FINALIZED', str(a.worker_id), appraisal_id=str(a.id), final_rating=str(a.final_rating))
    return serialize_worker_appraisal(a)


def get_my_appraisals(actor):
    try:
        w = WorkerRecord.objects.get(user=actor)
    except WorkerRecord.DoesNotExist:
        return []

    appraisals = WorkerAppraisal.objects.filter(worker=w).select_related('cycle', 'worker', 'manager').order_by('-cycle__start_date')
    return [serialize_worker_appraisal(a) for a in appraisals]


# --- Hospital Training Programs & Sessions Services

def list_training_programs(actor, category=None, is_mandatory=None):
    qs = TrainingProgram.objects.select_related('linked_credential_type').prefetch_related('sessions')
    if category:
        qs = qs.filter(category=category)
    if is_mandatory is not None:
        qs = qs.filter(is_mandatory=is_mandatory)
    return [serialize_training_program(p) for p in qs.order_by('category', 'title')]


def create_training_program(actor, payload):
    from rest_framework.exceptions import ValidationError
    access.require(actor, 'hr.manage_training')

    title = payload.get('title', '').strip()
    if not title:
        raise ValidationError({'title': 'Training program title is required.'})

    code = payload.get('code', '').strip().upper()
    if not code:
        code = f"TRN-{re.sub(r'[^A-Z0-9]', '', title.upper())[:6]}-{TrainingProgram.objects.count() + 1}"

    category = payload.get('category', TrainingCategory.CLINICAL_CME)
    credit_hours = Decimal(str(payload.get('creditHours', '1.0')))
    validity_months = int(payload.get('validityMonths', 12))
    passing_score = Decimal(str(payload.get('passingScore', '70.00')))
    is_mandatory = bool(payload.get('isMandatory', False))
    target_roles = payload.get('targetRoles', [])
    description = payload.get('description', '')

    linked_type_id = payload.get('linkedCredentialTypeId')
    linked_type = None
    if linked_type_id:
        try:
            linked_type = CredentialType.objects.get(id=linked_type_id)
        except CredentialType.DoesNotExist:
            raise ValidationError({'linkedCredentialTypeId': 'Specified CredentialType not found.'})

    program = TrainingProgram.objects.create(
        code=code,
        title=title,
        category=category,
        description=description,
        target_roles=target_roles,
        is_mandatory=is_mandatory,
        validity_months=validity_months,
        credit_hours=credit_hours,
        passing_score=passing_score,
        linked_credential_type=linked_type,
        is_active=True,
    )

    _audit(actor, 'TRAINING_PROGRAM_CREATED', None, program_code=program.code, title=program.title)
    return serialize_training_program(program)


def list_training_sessions(actor, program_id=None, status=None):
    qs = TrainingSession.objects.select_related('program', 'created_by').prefetch_related('enrollments')
    if program_id:
        qs = qs.filter(program_id=program_id)
    if status:
        qs = qs.filter(status=status)
    return [serialize_training_session(s) for s in qs.order_by('-start_datetime')]


def schedule_training_session(actor, payload):
    from rest_framework.exceptions import NotFound, ValidationError
    access.require(actor, 'hr.manage_training')

    program_id = payload.get('programId')
    try:
        program = TrainingProgram.objects.get(id=program_id)
    except TrainingProgram.DoesNotExist:
        raise NotFound('Training program not found.')

    session_code = payload.get('sessionCode', '').strip().upper()
    if not session_code:
        today = timezone.localdate()
        session_code = f"SESS-{today.year}-{program.code[:6]}-{TrainingSession.objects.count() + 1}"

    trainer_name = payload.get('trainerName', '').strip()
    if not trainer_name:
        raise ValidationError({'trainerName': 'Trainer name is required.'})

    start_datetime = payload.get('startDatetime')
    end_datetime = payload.get('endDatetime')
    if not (start_datetime and end_datetime):
        raise ValidationError({'dates': 'Start and end datetimes are required.'})

    session = TrainingSession.objects.create(
        program=program,
        session_code=session_code,
        trainer_name=trainer_name,
        start_datetime=start_datetime,
        end_datetime=end_datetime,
        venue=(payload.get('venue') or '').strip(),
        max_seats=int(payload.get('maxSeats', 30)),
        notes=payload.get('notes', ''),
        created_by=actor,
    )

    _audit(actor, 'TRAINING_SESSION_SCHEDULED', None, session_code=session.session_code, program=program.title)
    return serialize_training_session(session)


def list_training_enrollments(actor, session_id=None, worker_id=None, status=None):
    qs = TrainingEnrollment.objects.select_related('session', 'session__program', 'worker', 'worker__primary_department')
    if session_id:
        qs = qs.filter(session_id=session_id)
    if worker_id:
        qs = qs.filter(worker_id=worker_id)
    if status:
        qs = qs.filter(status=status)

    dept_codes = access.department_scope(actor)
    has_hr = access.holds(actor, 'hr.view_training')
    if dept_codes and not access.holds(actor, 'hr.manage_training'):
        qs = qs.filter(Q(worker__primary_department__code__in=dept_codes) | Q(worker__user=actor))
    elif not has_hr:
        qs = qs.filter(worker__user=actor)

    return [serialize_training_enrollment(e) for e in qs.order_by('-created_at')]


def enroll_worker_in_session(actor, session_id, worker_id=None):
    from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
    try:
        session = TrainingSession.objects.select_related('program').get(id=session_id)
    except TrainingSession.DoesNotExist:
        raise NotFound('Training session not found.')

    if session.status != TrainingSessionStatus.SCHEDULED:
        raise ValidationError({'session': 'Only sessions in SCHEDULED status accept enrollments.'})

    if worker_id:
        try:
            worker = WorkerRecord.objects.get(id=worker_id)
        except WorkerRecord.DoesNotExist:
            raise NotFound('Worker record not found.')

        dept_codes = access.department_scope(actor)
        is_self = (worker.user == actor)
        has_perm = access.holds(actor, 'hr.manage_training')
        in_dept = dept_codes and worker.primary_department and (worker.primary_department.code in dept_codes)
        if not (is_self or has_perm or in_dept):
            raise PermissionDenied('Access denied: You cannot enroll this worker.')
    else:
        try:
            worker = WorkerRecord.objects.get(user=actor)
        except WorkerRecord.DoesNotExist:
            raise ValidationError({'worker': 'No worker record linked to your user account.'})

    if session.enrollments.count() >= session.max_seats:
        raise ValidationError({'seats': 'This session has reached its maximum seat capacity.'})

    enrollment, created = TrainingEnrollment.objects.get_or_create(
        session=session,
        worker=worker,
        defaults={'status': EnrollmentStatus.ENROLLED}
    )

    _audit(actor, 'TRAINING_WORKER_ENROLLED', str(worker.id), session=session.session_code, program=session.program.title)
    return serialize_training_enrollment(enrollment)


def record_training_completion_and_certification(actor, enrollment_id, payload):
    from rest_framework.exceptions import NotFound, ValidationError
    from apps.organization.models import StaffCredential
    import datetime

    access.require(actor, 'hr.manage_training')

    try:
        enrollment = TrainingEnrollment.objects.select_related(
            'session', 'session__program', 'session__program__linked_credential_type', 'worker', 'worker__user'
        ).get(id=enrollment_id)
    except TrainingEnrollment.DoesNotExist:
        raise NotFound('Training enrollment not found.')

    status = payload.get('status', enrollment.status)
    if status not in EnrollmentStatus.values:
        raise ValidationError({'status': f'Invalid enrollment status. Allowed: {EnrollmentStatus.values}'})

    pre_score = payload.get('preScore')
    if pre_score is not None:
        enrollment.pre_score = Decimal(str(pre_score))

    post_score = payload.get('postScore')
    if post_score is not None:
        enrollment.post_score = Decimal(str(post_score))

    enrollment.status = status
    enrollment.remarks = payload.get('remarks', enrollment.remarks)

    # Certification generation & Phase 5 Credential linkage
    if status == EnrollmentStatus.PASSED:
        if not enrollment.certificate_number:
            enrollment.certificate_number = f"CERT-{enrollment.session.session_code}-{enrollment.worker.worker_code}"
        enrollment.certificate_issued_at = timezone.now()

        # Link to Phase 5 Statutory Credentials
        program = enrollment.session.program
        if program.linked_credential_type:
            cred_type = program.linked_credential_type
            validity_days = program.validity_months * 30
            new_expiry = timezone.localdate() + datetime.timedelta(days=validity_days)

            existing_cred = StaffCredential.objects.filter(
                Q(worker=enrollment.worker) | Q(user=enrollment.worker.user),
                credential_type=cred_type,
                is_active=True
            ).first()

            if existing_cred:
                existing_cred.issued_date = timezone.localdate()
                existing_cred.expires_on = new_expiry
                existing_cred.verification_status = 'VERIFIED'
                existing_cred.verified_by = actor
                existing_cred.verified_at = timezone.now()
                existing_cred.verification_note = f'Auto-renewed via passing {program.title} ({enrollment.session.session_code})'
                existing_cred.number = enrollment.certificate_number
                existing_cred.save()
            else:
                StaffCredential.objects.create(
                    worker=enrollment.worker,
                    user=enrollment.worker.user,
                    credential_type=cred_type,
                    kind=cred_type.name,
                    number=enrollment.certificate_number,
                    issuing_authority=f'{hospital_name()} Training Academy / CME Board',
                    issued_date=timezone.localdate(),
                    expires_on=new_expiry,
                    verification_status='VERIFIED',
                    verified_by=actor,
                    verified_at=timezone.now(),
                    verification_note=f'Certified via passing {program.title} ({enrollment.session.session_code})',
                    recorded_by=actor,
                    is_active=True,
                )

    enrollment.save()
    _audit(actor, 'TRAINING_COMPLETION_RECORDED', str(enrollment.worker_id), session=enrollment.session.session_code, status=status)
    return serialize_training_enrollment(enrollment)


def get_my_trainings(actor):
    try:
        w = WorkerRecord.objects.get(user=actor)
    except WorkerRecord.DoesNotExist:
        return {'enrollments': [], 'totalCmeCredits': 0.0, 'completedCount': 0}

    enrollments = TrainingEnrollment.objects.filter(worker=w).select_related(
        'session', 'session__program', 'worker', 'worker__primary_department'
    ).order_by('-session__start_datetime')

    cme_credits = 0.0
    completed = 0
    serialized = []
    for enr in enrollments:
        data = serialize_training_enrollment(enr)
        if enr.status == EnrollmentStatus.PASSED:
            cme_credits += float(enr.session.program.credit_hours)
            completed += 1
        serialized.append(data)

    return {
        'enrollments': serialized,
        'totalCmeCredits': round(cme_credits, 1),
        'completedCount': completed,
    }


# --- Workforce Analytics & Strategic Trends

def get_workforce_analytics(actor, department_id=None):
    from apps.organization.models import StaffCredential
    import datetime
    from django.db.models import Avg

    access.require(actor, 'hr.view_analytics')

    dept_codes = access.department_scope(actor)
    w_qs = WorkerRecord.objects.all()
    if dept_codes:
        w_qs = w_qs.filter(primary_department__code__in=dept_codes)
    elif department_id:
        w_qs = w_qs.filter(primary_department_id=department_id)

    total_active = w_qs.filter(employment_status=EmploymentStatus.ACTIVE).count()
    total_workers = w_qs.count()

    by_engagement = {
        'permanent': w_qs.filter(employment_status=EmploymentStatus.ACTIVE, engagement_type=EngagementType.PERMANENT).count(),
        'contract': w_qs.filter(employment_status=EmploymentStatus.ACTIVE, engagement_type=EngagementType.CONTRACT).count(),
        'visiting': w_qs.filter(employment_status=EmploymentStatus.ACTIVE, engagement_type=EngagementType.VISITING_CONSULTANT).count(),
        'to_confirm': w_qs.filter(employment_status=EmploymentStatus.ACTIVE, engagement_type=EngagementType.TO_CONFIRM).count(),
    }

    dept_distribution = list(
        w_qs.filter(employment_status=EmploymentStatus.ACTIVE, primary_department__isnull=False)
        .values(name=F('primary_department__name'), code=F('primary_department__code'))
        .annotate(headcount=Count('id'))
        .order_by('-headcount')[:10]
    )

    one_year_ago = timezone.now() - datetime.timedelta(days=365)
    exit_qs = WorkerExitRecord.objects.filter(
        status__in=[ExitStatus.REVOKED_AND_CLOSED, ExitStatus.CLEARANCE_COMPLETED],
        created_at__gte=one_year_ago
    )
    if dept_codes:
        exit_qs = exit_qs.filter(worker__primary_department__code__in=dept_codes)
    elif department_id:
        exit_qs = exit_qs.filter(worker__primary_department_id=department_id)

    exits_count = exit_qs.count()
    avg_headcount = max(total_active, 1)
    attrition_rate = round((exits_count / avg_headcount) * 100, 1)
    retention_rate = max(0.0, round(100.0 - attrition_rate, 1))

    exit_reasons = list(
        exit_qs.values(reason=F('exit_reason'))
        .annotate(count=Count('id'))
        .order_by('-count')[:5]
    )

    thirty_days_ago = timezone.localdate() - datetime.timedelta(days=30)
    att_qs = AttendanceRecord.objects.filter(date__gte=thirty_days_ago)
    if dept_codes:
        att_qs = att_qs.filter(worker__primary_department__code__in=dept_codes)
    elif department_id:
        att_qs = att_qs.filter(worker__primary_department_id=department_id)

    total_punches = att_qs.count()
    absent_punches = att_qs.filter(status=AttendanceStatus.ABSENT).count()
    absenteeism_rate = round((absent_punches / max(total_punches, 1)) * 100, 1) if total_punches else 0.0

    latest_payslips = WorkerPayslip.objects.filter(
        payroll_run__status__in=[PayrollRunStatus.POSTED_TO_GL, PayrollRunStatus.FINANCE_APPROVED]
    )
    if dept_codes:
        latest_payslips = latest_payslips.filter(worker__primary_department__code__in=dept_codes)
    elif department_id:
        latest_payslips = latest_payslips.filter(worker__primary_department_id=department_id)
    total_lop_days = float(latest_payslips.aggregate(models.Sum('lop_days'))['lop_days__sum'] or Decimal('0.0'))

    training_enrollments = TrainingEnrollment.objects.all()
    if dept_codes:
        training_enrollments = training_enrollments.filter(worker__primary_department__code__in=dept_codes)
    elif department_id:
        training_enrollments = training_enrollments.filter(worker__primary_department_id=department_id)

    certified_enrollments = training_enrollments.filter(status=EnrollmentStatus.PASSED)
    total_cme_credits = 0.0
    for enr in certified_enrollments.select_related('session__program'):
        total_cme_credits += float(enr.session.program.credit_hours)
    total_cme_credits = round(total_cme_credits, 1)

    cred_qs = StaffCredential.objects.filter(is_active=True)
    if dept_codes:
        cred_qs = cred_qs.filter(worker__primary_department__code__in=dept_codes)
    elif department_id:
        cred_qs = cred_qs.filter(worker__primary_department_id=department_id)

    verified_creds = cred_qs.filter(verification_status='VERIFIED').count()
    expired_creds = cred_qs.filter(expires_on__lt=timezone.localdate()).count()
    pending_verification_creds = cred_qs.filter(verification_status='PENDING').count()

    appraisal_qs = WorkerAppraisal.objects.all()
    if dept_codes:
        appraisal_qs = appraisal_qs.filter(worker__primary_department__code__in=dept_codes)
    elif department_id:
        appraisal_qs = appraisal_qs.filter(worker__primary_department_id=department_id)

    finalized_appraisals = appraisal_qs.filter(status=AppraisalStatus.FINALIZED, final_rating__isnull=False)
    avg_rating = finalized_appraisals.aggregate(Avg('final_rating'))['final_rating__avg']
    avg_rating = round(float(avg_rating), 2) if avg_rating is not None else None

    rating_distribution = {
        'outstanding': finalized_appraisals.filter(final_rating__gte=Decimal('4.5')).count(),
        'exceeds': finalized_appraisals.filter(final_rating__gte=Decimal('3.8'), final_rating__lt=Decimal('4.5')).count(),
        'meets': finalized_appraisals.filter(final_rating__gte=Decimal('3.0'), final_rating__lt=Decimal('3.8')).count(),
        'developing': finalized_appraisals.filter(final_rating__gte=Decimal('2.0'), final_rating__lt=Decimal('3.0')).count(),
        'needs_improvement': finalized_appraisals.filter(final_rating__lt=Decimal('2.0')).count(),
    }

    total_appraisals_count = appraisal_qs.count()
    finalized_count = finalized_appraisals.count()
    completion_rate = round((finalized_count / max(total_appraisals_count, 1)) * 100, 1) if total_appraisals_count else 0.0

    return {
        'headcount': {
            'totalActive': total_active,
            'totalWorkers': total_workers,
            'byEngagement': by_engagement,
            'departments': dept_distribution,
        },
        'retention': {
            'retentionRate': retention_rate,
            'attritionRate': attrition_rate,
            'annualExits': exits_count,
            'exitReasons': exit_reasons,
        },
        'attendance': {
            'absenteeismRate': absenteeism_rate,
            'totalLopDays': total_lop_days,
            'evaluatedRecords': total_punches,
        },
        'trainingCompliance': {
            'cmeCreditsDelivered': total_cme_credits,
            'certifiedEnrollments': certified_enrollments.count(),
            'totalEnrollments': training_enrollments.count(),
            'verifiedCredentials': verified_creds,
            'expiredCredentials': expired_creds,
            'pendingVerifications': pending_verification_creds,
        },
        'performance': {
            'averageRating': avg_rating,
            'totalEvaluations': total_appraisals_count,
            'finalizedCount': finalized_count,
            'completionRate': completion_rate,
            'ratingDistribution': rating_distribution,
        }
    }



# ---------------------------------------------------------------- Batch A Task 7: finance and payroll login passwords

def _require_password_handover(actor):
    from apps.organization.staff_admin import PASSWORD_HANDOVER_ROLES
    if getattr(actor, 'role', None) not in PASSWORD_HANDOVER_ROLES:
        raise PermissionError('Only the HR Admin or a Super Admin issues finance and payroll login passwords.')


def finance_logins_waiting(actor):
    """Finance and payroll logins that are switched on but have never signed in: their password still has to be issued."""
    from apps.organization.staff_admin import FINANCE_LOGIN_ROLES
    _require_password_handover(actor)
    rows = User.objects.filter(role__in=FINANCE_LOGIN_ROLES, is_active=True, last_login__isnull=True).order_by('first_name', 'last_name')
    return [{'id': str(u.id), 'name': u.get_full_name() or u.username, 'email': u.email, 'role': u.role,
             'roleLabel': u.get_role_display()} for u in rows]


@transaction.atomic
def issue_finance_password(actor, user_id):
    """A new temporary password for a finance or payroll login, shown once to the HR Admin (or Super Admin) to hand over."""
    from apps.organization.staff_admin import FINANCE_LOGIN_ROLES, reset_password
    _require_password_handover(actor)
    u = User.objects.filter(id=user_id).first()
    if not u or u.role not in FINANCE_LOGIN_ROLES:
        raise ValueError('Only Payroll Officer, CFO and Finance Controller logins get their password here.')
    _data, temp = reset_password(u.id, 'Temporary password issued by HR for hand-over', actor)
    AuditLog.objects.create(action='FINANCE_PASSWORD_ISSUED', entity_name='User', entity_id=str(u.id), performed_by=actor,
                            details={'department': 'HR', 'login': u.email or u.username, 'role': u.role})
    return temp
