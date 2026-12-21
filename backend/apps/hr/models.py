"""HR Phase 1 (hr-plan §10): one worker record per person, linked to the existing staff login when there is one, with
restricted identity and bank data kept in separate tables so a worker query can never carry them by accident.

Phase 1 adds; it does not move ownership. StaffProfile stays the owner of employee code, designation, qualification,
registration, joining date and emergency contact (HR shows them, never copies them). Joiners, leave, rosters,
credentials and logins keep working exactly as before. No salary fields: payroll is a later phase."""
import uuid
from decimal import Decimal

from django.db import models


class EngagementType(models.TextChoices):
    TO_CONFIRM = 'TO_CONFIRM', 'To confirm'
    PERMANENT = 'PERMANENT', 'Permanent'
    CONTRACT = 'CONTRACT', 'Contract'
    VISITING_CONSULTANT = 'VISITING_CONSULTANT', 'Visiting consultant'


class RecordStatus(models.TextChoices):
    DRAFT = 'DRAFT', 'Draft'          # created automatically; HR has not confirmed it
    ACTIVE = 'ACTIVE', 'Confirmed'
    ARCHIVED = 'ARCHIVED', 'Archived'


class EmploymentStatus(models.TextChoices):
    UNKNOWN = 'UNKNOWN', 'Unknown'    # never inferred from the login being on or off
    ACTIVE = 'ACTIVE', 'Working'
    ON_NOTICE = 'ON_NOTICE', 'On notice'
    EXITED = 'EXITED', 'Exited'


class Source(models.TextChoices):
    BACKFILL = 'BACKFILL', 'Created from an existing login'
    LOGIN_CREATED = 'LOGIN_CREATED', 'Created with a new login'
    HR_CREATED = 'HR_CREATED', 'Created by HR'


class OnboardingStatus(models.TextChoices):
    NOT_APPLICABLE = 'NOT_APPLICABLE', 'Not applicable'
    PENDING = 'PENDING', 'Pending initiation'
    IN_PROGRESS = 'IN_PROGRESS', 'In progress'
    COMPLETED = 'COMPLETED', 'Completed'


class OnboardingCategory(models.TextChoices):
    DOCUMENTS = 'DOCUMENTS', 'Documents'
    CREDENTIALS = 'CREDENTIALS', 'Credentials'
    INDUCTION = 'INDUCTION', 'Induction'
    TRAINING = 'TRAINING', 'Training'
    EQUIPMENT = 'EQUIPMENT', 'Assets & Access'


class OnboardingTaskStatus(models.TextChoices):
    PENDING = 'PENDING', 'Pending'
    COMPLETED = 'COMPLETED', 'Completed'
    WAIVED = 'WAIVED', 'Waived'


class LeaveTypeCode(models.TextChoices):
    CASUAL = 'CASUAL', 'Casual Leave (CL)'
    SICK = 'SICK', 'Sick / Medical Leave (SL)'
    EARNED = 'EARNED', 'Earned / Privilege Leave (EL)'
    MATERNITY = 'MATERNITY', 'Maternity Leave (ML)'
    PATERNITY = 'PATERNITY', 'Paternity Leave (PL)'
    COMPENSATORY = 'COMPENSATORY', 'Compensatory Off (CO)'
    UNPAID = 'UNPAID', 'Loss of Pay (LOP)'


class AccrualMode(models.TextChoices):
    ANNUAL_UPFRONT = 'ANNUAL_UPFRONT', 'Annual Upfront'
    MONTHLY_PRORATA = 'MONTHLY_PRORATA', 'Monthly Pro-rata'


class WorkerRecord(models.Model):
    """General HR data. A worker may have no login (e.g. a visiting consultant paid per case)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    worker_code = models.CharField(max_length=20, unique=True)
    user = models.OneToOneField('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='worker_record')
    full_name = models.CharField(max_length=150)
    # Phase 2 Employee Master fields (authoritative source in HR, synced with StaffProfile)
    employee_code = models.CharField(max_length=30, blank=True, default='')
    designation = models.CharField(max_length=100, blank=True, default='')
    qualification = models.CharField(max_length=150, blank=True, default='')
    joining_date = models.DateField(null=True, blank=True)
    emergency_contact = models.CharField(max_length=150, blank=True, default='')
    onboarding_status = models.CharField(max_length=20, choices=OnboardingStatus.choices, default=OnboardingStatus.NOT_APPLICABLE)

    engagement_type = models.CharField(max_length=24, choices=EngagementType.choices, default=EngagementType.TO_CONFIRM)
    record_status = models.CharField(max_length=10, choices=RecordStatus.choices, default=RecordStatus.DRAFT)
    employment_status = models.CharField(max_length=10, choices=EmploymentStatus.choices, default=EmploymentStatus.UNKNOWN)
    reporting_manager = models.ForeignKey('self', on_delete=models.SET_NULL, null=True, blank=True, related_name='reports')
    grade = models.CharField(max_length=40, blank=True, default='')
    primary_department = models.ForeignKey('organization.Department', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    work_phone = models.CharField(max_length=20, blank=True, default='')   # for workers without a login
    work_email = models.CharField(max_length=150, blank=True, default='')
    notes = models.CharField(max_length=500, blank=True, default='')
    source = models.CharField(max_length=14, choices=Source.choices)
    backfill_batch = models.CharField(max_length=40, blank=True, default='', db_index=True)
    created_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    edited = models.BooleanField(default=False)          # touched by a person since it was created (undo never removes it)
    updated_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)
    confirmed_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    confirmed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'hr_worker_records'
        ordering = ['full_name']


class OnboardingTask(models.Model):
    """An onboarding task/checklist item for a worker."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    worker = models.ForeignKey(WorkerRecord, on_delete=models.CASCADE, related_name='onboarding_tasks')
    category = models.CharField(max_length=20, choices=OnboardingCategory.choices)
    title = models.CharField(max_length=150)
    description = models.CharField(max_length=255, blank=True, default='')
    is_mandatory = models.BooleanField(default=True)
    status = models.CharField(max_length=12, choices=OnboardingTaskStatus.choices, default=OnboardingTaskStatus.PENDING)
    completed_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    completed_at = models.DateTimeField(null=True, blank=True)
    notes = models.CharField(max_length=255, blank=True, default='')
    document_ref = models.CharField(max_length=64, blank=True, default='')
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_onboarding_tasks'
        ordering = ['sort_order', 'created_at']


class WorkerIdentity(models.Model):
    """Restricted category IDENTITY. Aadhaar: only the last 4 digits are ever stored (a full number needs an approved
    Aadhaar data vault under UIDAI rules)."""
    worker = models.OneToOneField(WorkerRecord, on_delete=models.CASCADE, primary_key=True, related_name='identity')
    date_of_birth = models.DateField(null=True, blank=True)
    gender = models.CharField(max_length=20, blank=True, default='')
    address = models.TextField(blank=True, default='')
    pan = models.CharField(max_length=10, blank=True, default='')
    aadhaar_last4 = models.CharField(max_length=4, blank=True, default='')
    personal_phone = models.CharField(max_length=20, blank=True, default='')
    personal_email = models.CharField(max_length=150, blank=True, default='')
    updated_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_worker_identity'


class WorkerBank(models.Model):
    """Restricted category BANK."""
    worker = models.OneToOneField(WorkerRecord, on_delete=models.CASCADE, primary_key=True, related_name='bank')
    account_holder = models.CharField(max_length=150, blank=True, default='')
    bank_name = models.CharField(max_length=100, blank=True, default='')
    branch = models.CharField(max_length=100, blank=True, default='')
    ifsc = models.CharField(max_length=11, blank=True, default='')
    account_number = models.CharField(max_length=20, blank=True, default='')
    verified_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    verified_at = models.DateTimeField(null=True, blank=True)
    updated_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_worker_bank'


class HrAuthorityGrant(models.Model):
    """A named person holding an HR capability (e.g. the interim HR Admin). Never deleted: ending keeps the history."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='hr_grants')
    capability = models.CharField(max_length=40)
    reason = models.CharField(max_length=255)
    interim = models.BooleanField(default=False)
    granted_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    granted_at = models.DateTimeField(auto_now_add=True)
    ended_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    ended_at = models.DateTimeField(null=True, blank=True)
    end_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'hr_authority_grants'
        ordering = ['-granted_at']
        constraints = [models.UniqueConstraint(fields=['user', 'capability'], condition=models.Q(ended_at__isnull=True),
                                               name='hr_one_active_grant_per_user_capability')]


class LeaveType(models.Model):
    """Hospital leave category and policy configuration."""
    code = models.CharField(max_length=20, unique=True, choices=LeaveTypeCode.choices)
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=255, blank=True, default='')
    annual_quota = models.DecimalField(max_digits=5, decimal_places=1, default=12.0)
    accrual_mode = models.CharField(max_length=20, choices=AccrualMode.choices, default=AccrualMode.ANNUAL_UPFRONT)
    is_paid = models.BooleanField(default=True)
    requires_document = models.BooleanField(default=False)
    carry_forward_max = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'hr_leave_types'
        ordering = ['code']

    def __str__(self):
        return f"{self.name} ({self.code})"


class LeaveBalance(models.Model):
    """Leave quota, usage and pending ledger per worker and calendar year."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    worker = models.ForeignKey(WorkerRecord, on_delete=models.CASCADE, related_name='leave_balances')
    leave_type = models.ForeignKey(LeaveType, on_delete=models.PROTECT, related_name='balances')
    year = models.PositiveIntegerField(default=2026)
    allocated = models.DecimalField(max_digits=5, decimal_places=1, default=0.0)
    used = models.DecimalField(max_digits=5, decimal_places=1, default=0.0)
    pending = models.DecimalField(max_digits=5, decimal_places=1, default=0.0)
    carry_forward = models.DecimalField(max_digits=5, decimal_places=1, default=0.0)

    class Meta:
        db_table = 'hr_leave_balances'
        constraints = [
            models.UniqueConstraint(fields=['worker', 'leave_type', 'year'], name='hr_unique_worker_leave_balance_year')
        ]
        ordering = ['leave_type__code']

    @property
    def available(self):
        return max(0.0, float(self.allocated + self.carry_forward - self.used - self.pending))


class HospitalHoliday(models.Model):
    """Official hospital calendar holiday."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    date = models.DateField(unique=True)
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=255, blank=True, default='')
    is_restricted = models.BooleanField(default=False)

    class Meta:
        db_table = 'hr_hospital_holidays'
        ordering = ['date']

    def __str__(self):
        return f"{self.date} · {self.name}"


# ---------------------------------------------------------------- Phase 4: Attendance & Workforce Tracking

class AttendanceStatus(models.TextChoices):
    PRESENT = 'PRESENT', 'Present'
    LATE = 'LATE', 'Late Arrival'
    HALF_DAY = 'HALF_DAY', 'Half Day'
    ABSENT = 'ABSENT', 'Absent'
    ON_LEAVE = 'ON_LEAVE', 'On Approved Leave'
    HOLIDAY = 'HOLIDAY', 'Hospital Holiday'
    OFF = 'OFF', 'Scheduled Off'
    MISSED_CHECKOUT = 'MISSED_CHECKOUT', 'Missed Check-Out'


class AttendanceSource(models.TextChoices):
    SELF_SERVICE = 'SELF_SERVICE', 'Self-Service Check-In'
    DEPARTMENT_ADMIN = 'DEPARTMENT_ADMIN', 'Department Supervisor Marking'
    SYSTEM_SYNC = 'SYSTEM_SYNC', 'System Roster / Leave Sync'
    CORRECTION = 'CORRECTION', 'Approved Regularization'


class CorrectionReasonCategory(models.TextChoices):
    PUNCH_FORGOTTEN = 'PUNCH_FORGOTTEN', 'Punch In/Out Forgotten'
    EMERGENCY_DUTY = 'EMERGENCY_DUTY', 'Emergency / On-Call Duty'
    TECHNICAL_GLITCH = 'TECHNICAL_GLITCH', 'System / Network Issue'
    OFFSITE_TRAINING = 'OFFSITE_TRAINING', 'Off-site Assignment or Training'
    OTHER = 'OTHER', 'Other Justified Reason'


class ShiftTiming(models.Model):
    """Configured hospital shift profiles and thresholds."""
    code = models.CharField(max_length=2, unique=True)  # M, E, N, G
    name = models.CharField(max_length=60)
    start_time = models.TimeField()
    end_time = models.TimeField()
    grace_period_minutes = models.PositiveIntegerField(default=15)
    half_day_min_hours = models.DecimalField(max_digits=4, decimal_places=2, default=4.00)
    full_day_min_hours = models.DecimalField(max_digits=4, decimal_places=2, default=7.50)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'hr_shift_timings'
        ordering = ['code']

    def __str__(self):
        return f"{self.code} · {self.name} ({self.start_time.strftime('%H:%M')} - {self.end_time.strftime('%H:%M')})"


class AttendanceRecord(models.Model):
    """Daily shift attendance tracking ledger per worker."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    worker = models.ForeignKey(WorkerRecord, on_delete=models.CASCADE, related_name='attendance_records')
    date = models.DateField()
    shift_code = models.CharField(max_length=2, default='G')
    roster_shift = models.ForeignKey('organization.RosterShift', null=True, blank=True, on_delete=models.SET_NULL, related_name='attendance_records')
    check_in = models.DateTimeField(null=True, blank=True)
    check_out = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=AttendanceStatus.choices, default=AttendanceStatus.ABSENT)
    late_minutes = models.PositiveIntegerField(default=0)
    worked_hours = models.DecimalField(max_digits=4, decimal_places=2, default=Decimal('0.00'))
    overtime_hours = models.DecimalField(max_digits=4, decimal_places=2, default=Decimal('0.00'))
    is_overtime_approved = models.BooleanField(default=False)
    overtime_approved_by = models.ForeignKey('accounts.User', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    source = models.CharField(max_length=20, choices=AttendanceSource.choices, default=AttendanceSource.SYSTEM_SYNC)
    notes = models.CharField(max_length=255, blank=True, default='')
    ip_address = models.CharField(max_length=45, blank=True, default='')
    device_info = models.CharField(max_length=150, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_attendance_records'
        constraints = [
            models.UniqueConstraint(fields=['worker', 'date'], name='hr_unique_worker_attendance_date')
        ]
        ordering = ['-date', 'worker__full_name']

    def __str__(self):
        return f"{self.date} · {self.worker.worker_code} · {self.status}"


class AttendanceCorrectionRequest(models.Model):
    """Regularization request raised by an employee for missing punches or duty corrections."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    worker = models.ForeignKey(WorkerRecord, on_delete=models.CASCADE, related_name='attendance_corrections')
    attendance_record = models.ForeignKey(AttendanceRecord, null=True, blank=True, on_delete=models.SET_NULL, related_name='correction_requests')
    date = models.DateField()
    requested_shift_code = models.CharField(max_length=2, default='G')
    requested_check_in = models.DateTimeField(null=True, blank=True)
    requested_check_out = models.DateTimeField(null=True, blank=True)
    reason_category = models.CharField(max_length=30, choices=CorrectionReasonCategory.choices, default=CorrectionReasonCategory.PUNCH_FORGOTTEN)
    explanation = models.CharField(max_length=255)
    status = models.CharField(max_length=12, default='PENDING')  # PENDING, APPROVED, REJECTED, WITHDRAWN
    department = models.ForeignKey('organization.Department', on_delete=models.PROTECT, related_name='attendance_corrections')
    raised_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    raised_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey('accounts.User', null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')
    hr_escalated = models.BooleanField(default=False)
    escalation_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'hr_attendance_corrections'
        ordering = ['-raised_at']

    def __str__(self):
        return f"{self.date} · {self.worker.worker_code} · {self.status}"


class CredentialCategory(models.TextChoices):
    REGISTRATION = 'REGISTRATION', 'Statutory Council Registration'
    STATUTORY_COMPLIANCE = 'STATUTORY_COMPLIANCE', 'Statutory / Regulatory Clearance'
    CLINICAL_CERTIFICATION = 'CLINICAL_CERTIFICATION', 'Clinical / Life Support Certification'
    SAFETY_TRAINING = 'SAFETY_TRAINING', 'Hospital Safety & Environmental Training'


class CredentialVerificationStatus(models.TextChoices):
    PENDING = 'PENDING', 'Pending Verification'
    VERIFIED = 'VERIFIED', 'Verified & Approved'
    REJECTED = 'REJECTED', 'Rejected'
    EXPIRED = 'EXPIRED', 'Expired'


class CredentialType(models.Model):
    """Hospital master catalogue of recognized statutory credentials and role mandates."""
    code = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=100)
    category = models.CharField(max_length=30, choices=CredentialCategory.choices, default=CredentialCategory.REGISTRATION)
    description = models.CharField(max_length=255, blank=True, default='')
    issuing_body_default = models.CharField(max_length=150, blank=True, default='')
    validity_years = models.PositiveIntegerField(default=5)
    requires_document = models.BooleanField(default=True)
    mandatory_roles = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_credential_types'
        ordering = ['category', 'name']

    def __str__(self):
        return f"{self.name} [{self.code}]"


# ---------------------------------------------------------------- Phase 6: Recruitment & Workforce Planning

class RequisitionStatus(models.TextChoices):
    DRAFT = 'DRAFT', 'Draft'
    PENDING_APPROVAL = 'PENDING_APPROVAL', 'Pending Sanction'
    APPROVED = 'APPROVED', 'Sanctioned / Active'
    REJECTED = 'REJECTED', 'Sanction Rejected'
    FILLED = 'FILLED', 'Positions Filled'
    CLOSED = 'CLOSED', 'Closed'


class CandidateStage(models.TextChoices):
    APPLIED = 'APPLIED', 'Application Received'
    SHORTLISTED = 'SHORTLISTED', 'Screened & Shortlisted'
    INTERVIEW_SCHEDULED = 'INTERVIEW_SCHEDULED', 'Interview Scheduled'
    INTERVIEW_PASSED = 'INTERVIEW_PASSED', 'Interview Recommended'
    OFFER_EXTENDED = 'OFFER_EXTENDED', 'Offer Extended'
    OFFER_ACCEPTED = 'OFFER_ACCEPTED', 'Offer Accepted'
    JOINED = 'JOINED', 'Joined & Onboarding Initiated'
    REJECTED = 'REJECTED', 'Rejected'
    WITHDRAWN = 'WITHDRAWN', 'Candidate Withdrawn'


class InterviewRecommendation(models.TextChoices):
    PENDING = 'PENDING', 'Evaluation Pending'
    RECOMMEND_HIRE = 'RECOMMEND_HIRE', 'Strong Hire / Recommend'
    HOLD = 'HOLD', 'On Hold'
    REJECT = 'REJECT', 'Do Not Recommend'


class OfferStatus(models.TextChoices):
    EXTENDED = 'EXTENDED', 'Offer Extended'
    ACCEPTED = 'ACCEPTED', 'Offer Accepted'
    DECLINED = 'DECLINED', 'Offer Declined'
    EXPIRED = 'EXPIRED', 'Offer Expired'


class JobRequisition(models.Model):
    """A departmental vacancy requisition requiring Hospital Admin headcount sanction."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    requisition_code = models.CharField(max_length=40, unique=True)
    title = models.CharField(max_length=120)
    department = models.ForeignKey('organization.Department', on_delete=models.PROTECT, related_name='job_requisitions')
    role = models.CharField(max_length=50)
    engagement_type = models.CharField(max_length=30, choices=EngagementType.choices, default=EngagementType.PERMANENT)
    openings_count = models.PositiveIntegerField(default=1)
    filled_count = models.PositiveIntegerField(default=0)
    target_date = models.DateField(null=True, blank=True)
    min_experience_years = models.DecimalField(max_digits=4, decimal_places=1, default=Decimal('0.0'))
    qualification = models.CharField(max_length=150, blank=True, default='')
    justification = models.TextField(blank=True, default='')
    status = models.CharField(max_length=25, choices=RequisitionStatus.choices, default=RequisitionStatus.DRAFT)
    requested_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='requested_requisitions')
    requested_at = models.DateTimeField(auto_now_add=True)
    sanctioned_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    sanctioned_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_job_requisitions'
        ordering = ['-requested_at']

    def __str__(self):
        return f"{self.requisition_code} · {self.title} ({self.department.code}) [{self.status}]"


class JobCandidate(models.Model):
    """Master record of applicants entering the hospital recruitment talent pool."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    candidate_code = models.CharField(max_length=40, unique=True)
    full_name = models.CharField(max_length=120)
    email = models.EmailField()
    phone = models.CharField(max_length=25, blank=True, default='')
    highest_qualification = models.CharField(max_length=150, blank=True, default='')
    total_experience_years = models.DecimalField(max_digits=4, decimal_places=1, default=Decimal('0.0'))
    current_employer = models.CharField(max_length=120, blank=True, default='')
    current_designation = models.CharField(max_length=120, blank=True, default='')
    resume_document_ref = models.CharField(max_length=64, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'hr_job_candidates'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.candidate_code} · {self.full_name}"


class JobApplication(models.Model):
    """An applicant's candidacy tied to a specific approved JobRequisition."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    candidate = models.ForeignKey(JobCandidate, on_delete=models.CASCADE, related_name='applications')
    requisition = models.ForeignKey(JobRequisition, on_delete=models.CASCADE, related_name='applications')
    stage = models.CharField(max_length=30, choices=CandidateStage.choices, default=CandidateStage.APPLIED)
    stage_updated_at = models.DateTimeField(auto_now=True)
    rating = models.PositiveSmallIntegerField(default=0)  # 0 to 5
    stage_note = models.TextField(blank=True, default='')
    hired_worker = models.ForeignKey(WorkerRecord, on_delete=models.SET_NULL, null=True, blank=True, related_name='recruitment_application')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'hr_job_applications'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.candidate.full_name} -> {self.requisition.title} ({self.stage})"


class InterviewEvaluation(models.Model):
    """Structured assessment from clinical or departmental interview rounds."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    application = models.ForeignKey(JobApplication, on_delete=models.CASCADE, related_name='interviews')
    round_name = models.CharField(max_length=100)
    scheduled_at = models.DateTimeField(null=True, blank=True)
    interviewer = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    recommendation = models.CharField(max_length=20, choices=InterviewRecommendation.choices, default=InterviewRecommendation.PENDING)
    rating = models.PositiveSmallIntegerField(default=0)  # 1 to 5
    feedback = models.TextField(blank=True, default='')
    conducted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'hr_interview_evaluations'
        ordering = ['scheduled_at', 'conducted_at']

    def __str__(self):
        return f"{self.round_name} · {self.interviewer.username} [{self.recommendation}]"


class JobOffer(models.Model):
    """Formal employment offer extended to a successful candidate."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    application = models.OneToOneField(JobApplication, on_delete=models.CASCADE, related_name='offer')
    offered_designation = models.CharField(max_length=120)
    offered_grade = models.CharField(max_length=50, blank=True, default='')
    proposed_joining_date = models.DateField()
    status = models.CharField(max_length=20, choices=OfferStatus.choices, default=OfferStatus.EXTENDED)
    notes = models.TextField(blank=True, default='')
    extended_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    extended_at = models.DateTimeField(auto_now_add=True)
    accepted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'hr_job_offers'
        ordering = ['-extended_at']

    def __str__(self):
        return f"Offer for {self.application.candidate.full_name} ({self.offered_designation}) [{self.status}]"


# =====================================================================
# Phase 7 — Exit, clearance and access revocation models (hr-plan §16)
# =====================================================================

class ExitInitiationType(models.TextChoices):
    RESIGNATION = 'RESIGNATION', 'Employee Resignation'
    TERMINATION = 'TERMINATION', 'Administrative Termination'
    CONTRACT_END = 'CONTRACT_END', 'Contract Completion'
    RETIREMENT = 'RETIREMENT', 'Superannuation / Retirement'
    MUTUAL_SEPARATION = 'MUTUAL_SEPARATION', 'Mutual Separation'


class ExitStatus(models.TextChoices):
    INITIATED = 'INITIATED', 'Initiated'
    NOTICE_PERIOD = 'NOTICE_PERIOD', 'Notice Period Active'
    CLEARANCE_PENDING = 'CLEARANCE_PENDING', 'Clearances In Progress'
    CLEARANCE_COMPLETED = 'CLEARANCE_COMPLETED', 'All Clearances Obtained'
    REVOKED_AND_CLOSED = 'REVOKED_AND_CLOSED', 'Access Revoked & Exit Finalized'
    WITHDRAWN = 'WITHDRAWN', 'Resignation Withdrawn'


class ClearanceCategory(models.TextChoices):
    DEPARTMENT_HOD = 'DEPARTMENT_HOD', 'Department HOD / Clinical Handover'
    INVENTORY = 'INVENTORY', 'Central Inventory & Asset Custody'
    PHARMACY = 'PHARMACY', 'Pharmacy & Drug Register Handover'
    BILLING_CASHIER = 'BILLING_CASHIER', 'Billing Counter & Cashier Settlement'
    IT_SECURITY = 'IT_SECURITY', 'IT Security & System Access'
    ADMIN_SECURITY = 'ADMIN_SECURITY', 'Facilities, ID Badge & Locker'
    FINANCE = 'FINANCE', 'Finance & Advance Settlement'


class ClearanceStatus(models.TextChoices):
    PENDING = 'PENDING', 'Pending Sign-off'
    CLEARED = 'CLEARED', 'Cleared'
    REJECTED = 'REJECTED', 'Clearance Flagged / Blocked'
    WAIVED = 'WAIVED', 'Waived by Authority'


class FnfStatus(models.TextChoices):
    NOT_APPLICABLE = 'NOT_APPLICABLE', 'Not Applicable'
    PENDING = 'PENDING', 'Pending Settlement Calculation'
    READY_FOR_SETTLEMENT = 'READY_FOR_SETTLEMENT', 'Ready for Final Settlement'
    SETTLED = 'SETTLED', 'Settled & Paid'


class WorkerExitRecord(models.Model):
    """Authoritative exit lifecycle record for departing workers."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    worker = models.OneToOneField(WorkerRecord, on_delete=models.CASCADE, related_name='exit_record')
    initiation_type = models.CharField(max_length=24, choices=ExitInitiationType.choices, default=ExitInitiationType.RESIGNATION)
    initiated_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    initiated_at = models.DateTimeField(auto_now_add=True)
    resignation_date = models.DateField()
    notice_period_days = models.PositiveSmallIntegerField(default=30)
    proposed_last_working_day = models.DateField()
    actual_last_working_day = models.DateField(null=True, blank=True)
    exit_reason = models.CharField(max_length=80, blank=True, default='')  # General classification
    reason_detail = models.TextField(blank=True, default='')  # Confidential: only visible to hr.view_exit_restricted
    exit_interview_feedback = models.TextField(blank=True, default='')  # Confidential
    status = models.CharField(max_length=24, choices=ExitStatus.choices, default=ExitStatus.INITIATED)
    fnf_status = models.CharField(max_length=24, choices=FnfStatus.choices, default=FnfStatus.PENDING)
    approved_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    approved_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    revoked_at = models.DateTimeField(null=True, blank=True)
    withdrawal_reason = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_worker_exits'
        ordering = ['-initiated_at']

    def __str__(self):
        return f"Exit: {self.worker.full_name} ({self.worker.worker_code}) [{self.status}]"


class DepartmentClearanceItem(models.Model):
    """Custodial and operational clearance item across hospital departments."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    exit_record = models.ForeignKey(WorkerExitRecord, on_delete=models.CASCADE, related_name='clearances')
    category = models.CharField(max_length=24, choices=ClearanceCategory.choices)
    title = models.CharField(max_length=140)
    description = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(max_length=12, choices=ClearanceStatus.choices, default=ClearanceStatus.PENDING)
    due_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    remarks = models.TextField(blank=True, default='')
    cleared_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    cleared_at = models.DateTimeField(null=True, blank=True)
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_department_clearance_items'
        ordering = ['sort_order', 'created_at']

    def __str__(self):
        return f"{self.get_category_display()}: {self.title} [{self.status}]"


# =============================================================================
# Phase 8 (hr-plan §17): Compensation, Payroll Runs, Itemized Payslips & GL Sync
# =============================================================================

class PayrollRunStatus(models.TextChoices):
    DRAFT = 'DRAFT', 'Draft Calculation'
    REVIEWED = 'REVIEWED', 'Reviewed & Audited'
    FINANCE_APPROVED = 'FINANCE_APPROVED', 'Finance Authorized'
    POSTED_TO_GL = 'POSTED_TO_GL', 'Posted to General Ledger'
    PAID = 'PAID', 'Disbursed / Paid'
    REVERSED = 'REVERSED', 'Reversed'


class PayslipPaymentStatus(models.TextChoices):
    PENDING = 'PENDING', 'Pending'
    DISBURSED = 'DISBURSED', 'Disbursed'
    FAILED = 'FAILED', 'Payment Failed'


class WorkerSalaryStructure(models.Model):
    """Configured compensation breakdown and statutory profile for a hospital worker."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    worker = models.OneToOneField(WorkerRecord, on_delete=models.CASCADE, related_name='salary_structure')
    effective_from = models.DateField()
    basic_pay = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    hra = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    special_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    conveyance_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    medical_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    consultant_fee_share_pct = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('0.00'))
    pf_applicable = models.BooleanField(default=True)
    esi_applicable = models.BooleanField(default=False)
    pt_applicable = models.BooleanField(default=True)
    tds_monthly_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    gross_salary = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    ctc_annual = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_worker_salary_structures'

    def recalculate_totals(self):
        self.gross_salary = (
            self.basic_pay +
            self.hra +
            self.special_allowance +
            self.conveyance_allowance +
            self.medical_allowance
        )
        # Approximate employer costs (EPF 12% of basic + approx insurance/gratuity)
        employer_pf = (self.basic_pay * Decimal('0.12')) if self.pf_applicable else Decimal('0.00')
        employer_esi = (self.gross_salary * Decimal('0.0325')) if self.esi_applicable else Decimal('0.00')
        monthly_cost = self.gross_salary + employer_pf + employer_esi
        self.ctc_annual = monthly_cost * Decimal('12.00')

    def save(self, *args, **kwargs):
        self.recalculate_totals()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"Salary: {self.worker.full_name} (Gross: ₹{self.gross_salary})"


class PayrollPeriod(models.Model):
    """Calendar accounting month for payroll processing."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    month = models.PositiveSmallIntegerField()  # 1 - 12
    year = models.PositiveSmallIntegerField()   # e.g. 2026
    start_date = models.DateField()
    end_date = models.DateField()
    working_days_count = models.PositiveSmallIntegerField(default=30)
    is_closed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_payroll_periods'
        unique_together = ('year', 'month')
        ordering = ['-year', '-month']

    def __str__(self):
        return f"{self.year}-{self.month:02d} ({self.working_days_count} days)"


class PayrollRun(models.Model):
    """Monthly batch execution of wage calculations and statutory deductions."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    run_code = models.CharField(max_length=40, unique=True, db_index=True)
    period = models.ForeignKey(PayrollPeriod, on_delete=models.PROTECT, related_name='runs')
    status = models.CharField(max_length=24, choices=PayrollRunStatus.choices, default=PayrollRunStatus.DRAFT)
    total_gross = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal('0.00'))
    total_deductions = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal('0.00'))
    total_net_payable = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal('0.00'))
    total_employer_cost = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal('0.00'))
    payslips_count = models.PositiveIntegerField(default=0)
    prepared_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='prepared_payroll_runs')
    reviewed_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='reviewed_payroll_runs')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_notes = models.TextField(blank=True, default='')
    approved_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='approved_payroll_runs')
    approved_at = models.DateTimeField(null=True, blank=True)
    approval_notes = models.TextField(blank=True, default='')
    posted_journal = models.ForeignKey('accounting.Journal', on_delete=models.SET_NULL, null=True, blank=True, related_name='hr_payroll_runs')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_payroll_runs'
        ordering = ['-period__year', '-period__month', '-created_at']

    def __str__(self):
        return f"PayrollRun {self.run_code} [{self.status}] Period {self.period}"


class WorkerPayslip(models.Model):
    """Itemized salary slip for a worker in a specific payroll cycle."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payroll_run = models.ForeignKey(PayrollRun, on_delete=models.CASCADE, related_name='payslips')
    worker = models.ForeignKey(WorkerRecord, on_delete=models.PROTECT, related_name='payslips')
    payslip_number = models.CharField(max_length=40, unique=True, db_index=True)
    working_days = models.PositiveSmallIntegerField(default=30)
    attended_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal('0.0'))
    paid_leave_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal('0.0'))
    lop_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal('0.0'))
    gross_earnings = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    total_deductions = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    net_salary = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    earnings_breakdown = models.JSONField(default=dict)
    deductions_breakdown = models.JSONField(default=dict)
    employer_contributions = models.JSONField(default=dict)
    payment_status = models.CharField(max_length=20, choices=PayslipPaymentStatus.choices, default=PayslipPaymentStatus.PENDING)
    payment_reference = models.CharField(max_length=100, blank=True, default='')
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_worker_payslips'
        ordering = ['-payroll_run__period__year', '-payroll_run__period__month', 'worker__full_name']

    def __str__(self):
        return f"Payslip {self.payslip_number} - {self.worker.full_name} (Net: ₹{self.net_salary})"


# ---------------------------------------------------------------- Phase 9: Performance Appraisal & Training

class AppraisalCycleType(models.TextChoices):
    ANNUAL = 'ANNUAL', 'Annual Review'
    BI_ANNUAL = 'BI_ANNUAL', 'Bi-Annual / Mid-Year Review'
    PROBATION = 'PROBATION', 'Probation Confirmation Review'
    QUARTERLY = 'QUARTERLY', 'Quarterly Milestone Review'


class AppraisalCycleStatus(models.TextChoices):
    DRAFT = 'DRAFT', 'Draft'
    ACTIVE = 'ACTIVE', 'Active (Self-Appraisal Open)'
    MANAGER_REVIEW = 'MANAGER_REVIEW', 'Manager Review Open'
    NORMALIZATION = 'NORMALIZATION', 'Normalization & Committee Review'
    CLOSED = 'CLOSED', 'Closed & Archived'


class AppraisalStatus(models.TextChoices):
    PENDING_SELF = 'PENDING_SELF', 'Pending Self-Appraisal'
    SUBMITTED_SELF = 'SUBMITTED_SELF', 'Submitted by Employee'
    REVIEWED = 'REVIEWED', 'Reviewed by Manager'
    FINALIZED = 'FINALIZED', 'Finalized & Signed Off'


class TrainingCategory(models.TextChoices):
    CLINICAL_CME = 'CLINICAL_CME', 'Clinical & CME Credits'
    NABH_COMPLIANCE = 'NABH_COMPLIANCE', 'NABH & Statutory Accreditation'
    SAFETY_INFECTION = 'SAFETY_INFECTION', 'Infection Control & Bio-Medical Waste'
    EMERGENCY_CODES = 'EMERGENCY_CODES', 'Emergency Codes & Life Support (BLS/ACLS)'
    SOFT_SKILLS = 'SOFT_SKILLS', 'Patient Communication & Soft Skills'
    EQUIPMENT = 'EQUIPMENT', 'Biomedical Equipment & Technical Operation'


class TrainingSessionStatus(models.TextChoices):
    SCHEDULED = 'SCHEDULED', 'Scheduled'
    IN_PROGRESS = 'IN_PROGRESS', 'In Progress'
    COMPLETED = 'COMPLETED', 'Completed'
    CANCELLED = 'CANCELLED', 'Cancelled'


class EnrollmentStatus(models.TextChoices):
    ENROLLED = 'ENROLLED', 'Enrolled'
    ATTENDED = 'ATTENDED', 'Attended'
    PASSED = 'PASSED', 'Passed & Certified'
    FAILED = 'FAILED', 'Failed / Retake Required'
    ABSENT = 'ABSENT', 'Absent'
    CANCELLED = 'CANCELLED', 'Cancelled'


class AppraisalCycle(models.Model):
    """Hospital performance review cycles with scheduled milestone windows."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=40, unique=True, db_index=True)
    title = models.CharField(max_length=120)
    cycle_type = models.CharField(max_length=30, choices=AppraisalCycleType.choices, default=AppraisalCycleType.ANNUAL)
    start_date = models.DateField()
    end_date = models.DateField()
    self_appraisal_deadline = models.DateField()
    manager_review_deadline = models.DateField()
    status = models.CharField(max_length=24, choices=AppraisalCycleStatus.choices, default=AppraisalCycleStatus.DRAFT)
    description = models.TextField(blank=True, default='')
    created_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_appraisal_cycles'
        ordering = ['-start_date', 'code']

    def __str__(self):
        return f"{self.title} [{self.code}] ({self.status})"


class WorkerAppraisal(models.Model):
    """Performance evaluation record combining self-reflection, manager review and HR final signoff."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    cycle = models.ForeignKey(AppraisalCycle, on_delete=models.CASCADE, related_name='appraisals')
    worker = models.ForeignKey(WorkerRecord, on_delete=models.PROTECT, related_name='appraisals')
    manager = models.ForeignKey(WorkerRecord, on_delete=models.SET_NULL, null=True, blank=True, related_name='reviewed_appraisals')
    status = models.CharField(max_length=24, choices=AppraisalStatus.choices, default=AppraisalStatus.PENDING_SELF)
    self_rating = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True)
    manager_rating = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True)
    final_rating = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True)
    self_comments = models.TextField(blank=True, default='')
    manager_comments = models.TextField(blank=True, default='')
    committee_comments = models.TextField(blank=True, default='')
    competencies = models.JSONField(default=list, blank=True)
    goals_review = models.JSONField(default=list, blank=True)
    development_plan = models.TextField(blank=True, default='')
    submitted_self_at = models.DateTimeField(null=True, blank=True)
    reviewed_by_manager_at = models.DateTimeField(null=True, blank=True)
    finalized_at = models.DateTimeField(null=True, blank=True)
    finalized_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_worker_appraisals'
        unique_together = [('cycle', 'worker')]
        ordering = ['-cycle__start_date', 'worker__full_name']

    def __str__(self):
        return f"Appraisal {self.cycle.code} - {self.worker.full_name} [{self.status}]"


class TrainingProgram(models.Model):
    """Catalog of hospital clinical, statutory, and CME programs."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=40, unique=True, db_index=True)
    title = models.CharField(max_length=150)
    category = models.CharField(max_length=30, choices=TrainingCategory.choices, default=TrainingCategory.CLINICAL_CME)
    description = models.TextField(blank=True, default='')
    target_roles = models.JSONField(default=list, blank=True)
    is_mandatory = models.BooleanField(default=False)
    validity_months = models.PositiveIntegerField(default=12)
    credit_hours = models.DecimalField(max_digits=4, decimal_places=1, default=Decimal('1.0'))
    passing_score = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('70.00'))
    linked_credential_type = models.ForeignKey(CredentialType, on_delete=models.SET_NULL, null=True, blank=True, related_name='training_programs')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_training_programs'
        ordering = ['category', 'title']

    def __str__(self):
        return f"{self.title} [{self.code}]"


class TrainingSession(models.Model):
    """Specific scheduled instance of a training program with seats and trainer."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    program = models.ForeignKey(TrainingProgram, on_delete=models.PROTECT, related_name='sessions')
    session_code = models.CharField(max_length=40, unique=True, db_index=True)
    trainer_name = models.CharField(max_length=120)
    start_datetime = models.DateTimeField()
    end_datetime = models.DateTimeField()
    venue = models.CharField(max_length=150, blank=True, default='')
    max_seats = models.PositiveIntegerField(default=30)
    status = models.CharField(max_length=20, choices=TrainingSessionStatus.choices, default=TrainingSessionStatus.SCHEDULED)
    notes = models.TextField(blank=True, default='')
    created_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_training_sessions'
        ordering = ['-start_datetime']

    def __str__(self):
        return f"Session {self.session_code} - {self.program.title} [{self.status}]"


class TrainingEnrollment(models.Model):
    """Worker enrollment, attendance, assessment scores, and certification."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(TrainingSession, on_delete=models.CASCADE, related_name='enrollments')
    worker = models.ForeignKey(WorkerRecord, on_delete=models.PROTECT, related_name='training_enrollments')
    status = models.CharField(max_length=20, choices=EnrollmentStatus.choices, default=EnrollmentStatus.ENROLLED)
    pre_score = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    post_score = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    certificate_number = models.CharField(max_length=80, blank=True, default='')
    certificate_issued_at = models.DateTimeField(null=True, blank=True)
    remarks = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hr_training_enrollments'
        unique_together = [('session', 'worker')]
        ordering = ['-created_at']

    def __str__(self):
        return f"Enrollment {self.worker.full_name} in {self.session.session_code} [{self.status}]"


