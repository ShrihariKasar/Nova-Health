import uuid
from django.db import models

class HospitalProfile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200, default='North Hospital Clinical Enterprise')
    tagline = models.CharField(max_length=255, default='Excellence in Tertiary Patient Care & Research')
    email = models.EmailField(default='contact@northhospital.com')
    phone = models.CharField(max_length=50, default='+1 (555) 019-2834')
    emergency_phone = models.CharField(max_length=50, default='+1 (555) 911-0000')
    address = models.TextField(default='100 Medical Center Way')
    city = models.CharField(max_length=100, default='Metropolis')
    state = models.CharField(max_length=100, default='NY')
    postal_code = models.CharField(max_length=20, default='10001')
    country = models.CharField(max_length=100, default='USA')
    tax_id = models.CharField(max_length=100, default='TX-998822-US')
    accreditation = models.CharField(max_length=100, default='JCI Accredited, Level 1 Trauma Center')
    currency = models.CharField(max_length=10, default='USD')
    timezone = models.CharField(max_length=50, default='America/New_York')
    logo_url = models.CharField(max_length=500, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'hospital_profile'

class Department(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=50, unique=True)
    name = models.CharField(max_length=100)
    department_type = models.CharField(max_length=50, default='CLINICAL')
    head_of_department = models.CharField(max_length=100, blank=True, null=True)
    room_number = models.CharField(max_length=50, blank=True, null=True)
    floor_number = models.IntegerField(default=1)
    is_active = models.BooleanField(default=True)
    # Template department (clinics.py): '' = a built-in department; 'CLINIC' = created by the Hospital Admin from the
    # OPD-style template. role_labels renames the template roles ({'DOCTOR': 'ENT Surgeon', ...}).
    template = models.CharField(max_length=20, blank=True, default='')
    is_surgical = models.BooleanField(default=False)
    role_labels = models.JSONField(default=dict, blank=True)
    # Department roles (11 Nov 2026): template roles this department does not use (never the admin or the doctor), and its
    # head picked from the staff posted here (head_of_department keeps the name; old typed names stay until one is picked)
    roles_off = models.JSONField(default=list, blank=True)
    # OPD fees (12 Nov 2026): a follow-up is allowed within this many days of an earlier visit in the same department
    follow_up_days = models.PositiveIntegerField(default=15)
    head_user = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='headed_departments')
    description = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'departments'

    def __str__(self):
        return f"{self.name} ({self.code})"


class DepartmentService(models.Model):
    """A service a template department charges for. It stays PENDING until Billing approves the price; approval creates
    the Billing tariff, and only APPROVED services can be charged to a patient."""
    STATUSES = [('PENDING', 'Waiting for Billing'), ('APPROVED', 'Approved'), ('REJECTED', 'Rejected')]
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='services')
    code = models.CharField(max_length=50, unique=True)
    name = models.CharField(max_length=150)
    price = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=10, choices=STATUSES, default='PENDING')
    requested_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'department_services'
        ordering = ['department', 'name']

class Room(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    room_number = models.CharField(max_length=50, unique=True)
    department = models.ForeignKey(Department, on_delete=models.SET_NULL, null=True, related_name='rooms')
    room_type = models.CharField(max_length=50, default='GENERAL_WARD')
    floor = models.ForeignKey('Floor', on_delete=models.SET_NULL, null=True, blank=True, related_name='rooms')   # phase 7
    ward = models.ForeignKey('Ward', on_delete=models.SET_NULL, null=True, blank=True, related_name='rooms')
    max_occupancy = models.IntegerField(default=4)
    current_occupancy = models.IntegerField(default=0)
    # bed-management Phase 7 (G2, 11 Nov 2026): the doctor whose chamber this is; the front desk shows it next to the doctor
    doctor = models.ForeignKey('accounts.DoctorProfile', on_delete=models.SET_NULL, null=True, blank=True, related_name='chambers')
    is_clean = models.BooleanField(default=True)
    is_operational = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'rooms'

    def __str__(self):
        return f"Room {self.room_number}"


# ---------------------------------------------------------------- campus structure (hospital-admin plan, phase 7)
# Physical structure only: buildings, floors, wards and where rooms and beds are. Inpatient operations (admitting to
# a bed, ward nursing rosters, bed cleaning, bed tariffs) belong to the IPD department, which is built later.

class Building(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=120)
    building_type = models.CharField(max_length=60, blank=True, default='')
    total_floors = models.PositiveSmallIntegerField(default=1)
    basements = models.PositiveSmallIntegerField(default=0)
    fire_noc_status = models.CharField(max_length=20, default='INSPECTION_PENDING')   # APPROVED | RENEWAL_DUE | INSPECTION_PENDING
    fire_noc_valid_until = models.DateField(null=True, blank=True)
    power_backup_kva = models.PositiveIntegerField(default=0)
    central_oxygen = models.BooleanField(default=False)
    stretcher_lifts = models.PositiveSmallIntegerField(default=0)
    intercom = models.CharField(max_length=30, blank=True, default='')
    notes = models.CharField(max_length=255, blank=True, default='')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'campus_buildings'
        ordering = ['code']


class Floor(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    building = models.ForeignKey(Building, on_delete=models.PROTECT, related_name='floors')
    code = models.CharField(max_length=20)            # F0, F1, B1 …
    level = models.SmallIntegerField(default=0)       # 0 ground, negative basements
    label = models.CharField(max_length=60, blank=True, default='')
    wing = models.CharField(max_length=60, blank=True, default='')
    access_zone = models.CharField(max_length=60, blank=True, default='')
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'campus_floors'
        ordering = ['building__code', 'level']
        constraints = [models.UniqueConstraint(fields=['building', 'code'], name='one_floor_code_per_building')]


class Ward(models.Model):
    """A ward's place and size. Its nursing, admissions and bed board come with the IPD department."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    floor = models.ForeignKey(Floor, on_delete=models.PROTECT, related_name='wards')
    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=120)
    ward_type = models.CharField(max_length=60, default='General Ward')
    department = models.ForeignKey(Department, on_delete=models.SET_NULL, null=True, blank=True, related_name='wards')
    planned_beds = models.PositiveSmallIntegerField(default=0)
    gender_allocation = models.CharField(max_length=20, default='ALL')  # ALL | MALE_ONLY | FEMALE_ONLY | PEDIATRIC
    nurse_in_charge = models.CharField(max_length=120, blank=True, default='')
    nurse_ratio = models.CharField(max_length=20, blank=True, default='1:5')
    acuity_level = models.CharField(max_length=40, blank=True, default='STANDARD')  # STANDARD | INTERMEDIATE | CRITICAL | ISOLATION
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'campus_wards'
        ordering = ['code']

class BedStatus(models.TextChoices):
    AVAILABLE = 'AVAILABLE', 'Available'
    OCCUPIED = 'OCCUPIED', 'Occupied'
    RESERVED = 'RESERVED', 'Reserved'
    DIRTY_CLEANING = 'DIRTY_CLEANING', 'Dirty / Housekeeping'
    MAINTENANCE = 'MAINTENANCE', 'Maintenance'

# Each bed type's Tariff Master code: the daily rate a bed of that type bills at (Billing Admin sets the price there)
BED_TYPE_TARIFF = {
    'STANDARD': 'BED-GEN-01', 'GENERAL': 'BED-GEN-01', 'SEMI_PRIVATE': 'BED-SEMI-01', 'DELUXE_SUITE': 'BED-DLX-01',
    'ICU': 'BED-ICU-02', 'ICU_VENTILATOR': 'BED-ICU-01', 'HDU_MONITORED': 'BED-HDU-01', 'INCUBATOR_WARMER': 'BED-NICU-01',
    'ISOLATION_BARRIER': 'BED-ISO-01', 'DAYCARE_CHAIR': 'BED-DAY-01',
    'VIP_SUITE': 'BED-VIP-01', 'CCU': 'BED-CCU-01', 'PICU': 'BED-PICU-01',   # own bed types, 14 Dec 2026
}

# F14 (14 Dec 2026): the daily nursing care is priced by bed type (one Tariff master line per care level, never by the
# ward's name), and the resident doctor's daily rounds by one line
BED_TYPE_NURSING_TARIFF = {
    'STANDARD': 'NUR-CARE-GEN', 'GENERAL': 'NUR-CARE-GEN', 'ISOLATION_BARRIER': 'NUR-CARE-GEN', 'DAYCARE_CHAIR': 'NUR-CARE-GEN',
    'SEMI_PRIVATE': 'NUR-CARE-PVT', 'DELUXE_SUITE': 'NUR-CARE-PVT', 'VIP_SUITE': 'NUR-CARE-PVT',
    'ICU': 'NUR-CARE-ICU', 'ICU_VENTILATOR': 'NUR-CARE-ICU', 'HDU_MONITORED': 'NUR-CARE-ICU', 'INCUBATOR_WARMER': 'NUR-CARE-ICU',
    'CCU': 'NUR-CARE-ICU', 'PICU': 'NUR-CARE-ICU',
}
ROUNDS_TARIFF = 'DOC-RND-DAILY'
# F9 + F14: the one list of IPD price lines Billing may add (code, name, kind); Billing's form and its "missing prices"
# warning read it from the server, so Campus, Billing and the bill use the same codes and names
IPD_PRICE_LINES = [
    ('BED-GEN-01', 'Standard ward bed (per day)', 'BED'), ('BED-SEMI-01', 'Semi-private bed (per day)', 'BED'),
    ('BED-DLX-01', 'Deluxe suite (per day)', 'BED'), ('BED-HDU-01', 'HDU bed, monitored (per day)', 'BED'),
    ('BED-ICU-01', 'ICU bed with ventilator (per day)', 'BED'), ('BED-ICU-02', 'ICU bed (per day)', 'BED'),   # split 14 Dec 2026
    ('BED-NICU-01', 'Neonatal incubator / warmer (per day)', 'BED'),
    ('BED-ISO-01', 'Isolation bed (per day)', 'BED'), ('BED-DAY-01', 'Day-care chair (per day)', 'BED'),
    ('BED-VIP-01', 'VIP suite (per day)', 'BED'), ('BED-CCU-01', 'CCU bed, cardiac care (per day)', 'BED'),
    ('BED-PICU-01', 'PICU bed, paediatric ICU (per day)', 'BED'),
    ('NUR-CARE-GEN', 'Nursing care: general ward (per day)', 'CARE'), ('NUR-CARE-PVT', 'Nursing care: private / deluxe (per day)', 'CARE'),
    ('NUR-CARE-ICU', 'Nursing care: ICU / HDU / NICU (per day)', 'CARE'), (ROUNDS_TARIFF, "Resident doctor's rounds (per day)", 'CARE'),
]
IPD_PRICE_PREFIXES = ('BED-', 'NUR-CARE-', 'DOC-RND-')

class Bed(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    bed_number = models.CharField(max_length=50, unique=True)
    room = models.ForeignKey(Room, on_delete=models.SET_NULL, null=True, blank=True, related_name='beds')
    ward = models.ForeignKey('Ward', on_delete=models.SET_NULL, null=True, blank=True, related_name='beds')   # phase 7: open bays
    bed_type = models.CharField(max_length=50, default='STANDARD')
    status = models.CharField(max_length=50, choices=BedStatus.choices, default=BedStatus.AVAILABLE)
    daily_tariff = models.DecimalField(max_digits=10, decimal_places=2, default=150.00)
    tariff_code = models.CharField(max_length=50, blank=True, default='')

    # Biomedical machinery & life-support capability flags
    has_multipara_monitor = models.BooleanField(default=False)
    has_ventilator = models.BooleanField(default=False)
    has_piped_o2 = models.BooleanField(default=True)
    has_suction = models.BooleanField(default=True)
    has_air_mattress = models.BooleanField(default=False)
    has_electric_fowler = models.BooleanField(default=False)
    oxygen_flow_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0.00)

    current_patient_uhid = models.CharField(max_length=50, blank=True, null=True)
    current_patient_name = models.CharField(max_length=100, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'beds'

    def __str__(self):
        return f"Bed {self.bed_number} ({self.status})"


class StaffDepartmentAssignment(models.Model):
    """Server-side record of which department a staff member belongs to. Department-scoped permissions
    (e.g. a Department Admin acting as Lab Admin) are granted only through an active assignment."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='department_assignments')
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='staff_assignments')
    is_active = models.BooleanField(default=True)
    assigned_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    assigned_at = models.DateTimeField(auto_now_add=True)
    ended_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    ended_at = models.DateTimeField(null=True, blank=True)
    reason = models.CharField(max_length=255, blank=True, default='')
    # doctor-access plan, Phase 3: what the person does in this department (organization/jobs.py); '' for departments
    # and roles without jobs
    job = models.CharField(max_length=30, blank=True, default='')

    class Meta:
        db_table = 'staff_department_assignments'
        constraints = [models.UniqueConstraint(fields=['user', 'department'], condition=models.Q(is_active=True),
                                               name='one_active_assignment_per_user_department')]


class DocumentSequence(models.Model):
    """One counter per document series (F49). Taking the next number is a single atomic increment of this row, so two
    requests at the same moment can never draw the same number (the old "count + 1" did)."""
    key = models.CharField(max_length=150, unique=True)
    value = models.PositiveBigIntegerField(default=0)

    class Meta:
        db_table = 'document_sequences'

    def __str__(self):
        return f'{self.key} = {self.value}'


# ---------------------------------------------------------------- staff & roster (shared by every department admin)

class ShiftCode(models.TextChoices):
    MORNING = 'M', 'Morning'
    EVENING = 'E', 'Evening'
    NIGHT = 'N', 'Night'
    GENERAL = 'G', 'General (day)'
    OFF = 'O', 'Off'
    LEAVE = 'L', 'Leave'


class DutyRoster(models.Model):
    """One department's roster for one week (Monday to Sunday). Edited as a draft, then published."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='rosters')
    week_start = models.DateField()
    published = models.BooleanField(default=False)
    published_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    published_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'duty_rosters'
        constraints = [models.UniqueConstraint(fields=['department', 'week_start'], name='one_roster_per_department_week')]


class RosterShift(models.Model):
    """Who works which shift on which day of a roster week."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    roster = models.ForeignKey(DutyRoster, on_delete=models.CASCADE, related_name='shifts')
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='roster_shifts')
    day = models.DateField()
    code = models.CharField(max_length=2, choices=ShiftCode.choices)
    set_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    set_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'roster_shifts'
        constraints = [models.UniqueConstraint(fields=['roster', 'user', 'day'], name='one_shift_per_person_day')]


class StaffRequestStatus(models.TextChoices):
    PENDING = 'PENDING', 'Pending'
    APPROVED = 'APPROVED', 'Approved'
    REJECTED = 'REJECTED', 'Rejected'
    WITHDRAWN = 'WITHDRAWN', 'Withdrawn'


class StaffLeaveRequest(models.Model):
    """Leave, or a shift swap with a colleague, decided by the department's admin (never by the requester)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='leave_requests')
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='leave_requests')
    kind = models.CharField(max_length=10, choices=[('LEAVE', 'Leave'), ('SWAP', 'Shift swap')])
    start = models.DateField()
    end = models.DateField()
    swap_with = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    reason = models.CharField(max_length=255)
    status = models.CharField(max_length=12, choices=StaffRequestStatus.choices, default=StaffRequestStatus.PENDING)
    raised_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    raised_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')

    # Phase 3 Leave Engine & ESS additions
    leave_type = models.ForeignKey('hr.LeaveType', on_delete=models.SET_NULL, null=True, blank=True, related_name='leave_requests')
    days_count = models.DecimalField(max_digits=4, decimal_places=1, default=1.0)
    document_ref = models.CharField(max_length=64, blank=True, default='')
    is_policy_exception = models.BooleanField(default=False)
    hr_escalated = models.BooleanField(default=False)
    escalation_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'staff_leave_requests'
        ordering = ['-raised_at']


class StaffCredential(models.Model):
    """A licence, registration or mandatory training a staff member holds, with its expiry."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='credentials', null=True, blank=True)
    worker = models.ForeignKey('hr.WorkerRecord', null=True, blank=True, on_delete=models.SET_NULL, related_name='credentials')
    credential_type = models.ForeignKey('hr.CredentialType', null=True, blank=True, on_delete=models.SET_NULL, related_name='staff_credentials')
    kind = models.CharField(max_length=60)
    number = models.CharField(max_length=80, blank=True, default='')
    issuing_authority = models.CharField(max_length=150, blank=True, default='')
    issued_date = models.DateField(null=True, blank=True)
    expires_on = models.DateField(null=True, blank=True)
    verification_status = models.CharField(max_length=25, default='VERIFIED')
    verified_by = models.ForeignKey('accounts.User', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    verified_at = models.DateTimeField(null=True, blank=True)
    verification_note = models.CharField(max_length=255, blank=True, default='')
    document_ref = models.CharField(max_length=64, blank=True, default='')
    recorded_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    recorded_at = models.DateTimeField(auto_now=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'staff_credentials'
        ordering = ['expires_on', '-recorded_at']


class StaffProfile(models.Model):
    """What a department admin keeps about a staff member beyond their login (phone stays on the user): employee code,
    designation, qualification, registration, joining date, emergency contact, default shift, work area, duty status."""
    user = models.OneToOneField('accounts.User', on_delete=models.CASCADE, primary_key=True, related_name='staff_profile')
    employee_code = models.CharField(max_length=30, blank=True, default='')
    designation = models.CharField(max_length=100, blank=True, default='')
    qualification = models.CharField(max_length=150, blank=True, default='')
    registration_no = models.CharField(max_length=80, blank=True, default='')
    joining_date = models.DateField(null=True, blank=True)
    emergency_contact = models.CharField(max_length=150, blank=True, default='')
    default_shift = models.CharField(max_length=2, choices=ShiftCode.choices, blank=True, default='')
    work_area = models.CharField(max_length=100, blank=True, default='')   # counter, desk, store…
    on_leave = models.BooleanField(default=False)
    updated_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        # client onboarding: HR may type a code (it must not belong to someone else); left blank, the system gives the
        # next one of the hospital's series, e.g. HRH01-EMP-0001
        from apps.onboarding.brand import doc_code, is_client
        if is_client():
            self.employee_code = (self.employee_code or '').strip().upper()
            if self.employee_code:
                if StaffProfile.objects.filter(employee_code__iexact=self.employee_code).exclude(pk=self.pk).exists():
                    raise ValueError(f'Employee code {self.employee_code} already belongs to someone else.')
            else:
                from .numbering import next_doc
                c = doc_code()
                self.employee_code = next_doc(StaffProfile, 'employee_code', f'{c}-EMP-' if c else 'EMP-', 4)
            if kwargs.get('update_fields') is not None:
                kwargs['update_fields'] = list(set(kwargs['update_fields']) | {'employee_code'})
        super().save(*args, **kwargs)

    class Meta:
        db_table = 'staff_profiles'


class JoiningSource(models.TextChoices):
    DEPT = 'DEPT', 'Asked by a department'
    SELF = 'SELF', 'Asked by themselves'


class StaffJoiningRequest(models.Model):
    """A department admin asks for a new joiner's login (option B): the Hospital Admin approves, which creates the login
    (temporary password, changed at first sign-in), posts them to the department and carries the details over.
    A SELF request comes from "Request access" on the sign-in page (gap doc 27.1 S5-S7): no department, raiser or role
    yet; the Hospital Admin chooses the department and role when approving."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    source = models.CharField(max_length=4, choices=JoiningSource.choices, default=JoiningSource.DEPT)
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='joining_requests', null=True, blank=True)
    first_name = models.CharField(max_length=80)
    last_name = models.CharField(max_length=80, blank=True, default='')
    email = models.CharField(max_length=150)
    phone = models.CharField(max_length=20, blank=True, default='')
    role = models.CharField(max_length=50, blank=True, default='')
    designation = models.CharField(max_length=100, blank=True, default='')
    employee_code = models.CharField(max_length=30, blank=True, default='')
    joining_date = models.DateField(null=True, blank=True)
    default_shift = models.CharField(max_length=2, blank=True, default='')
    work_area = models.CharField(max_length=100, blank=True, default='')
    qualification = models.CharField(max_length=150, blank=True, default='')
    emergency_contact = models.CharField(max_length=150, blank=True, default='')
    license_number = models.CharField(max_length=80, blank=True, default='')   # a doctor's medical licence (required for DOCTOR)
    specialty = models.CharField(max_length=100, blank=True, default='')
    note = models.CharField(max_length=500, blank=True, default='')   # 500: the Request access form allows that much
    status = models.CharField(max_length=12, choices=StaffRequestStatus.choices, default=StaffRequestStatus.PENDING)
    raised_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+', null=True, blank=True)
    raised_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')
    created_user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'staff_joining_requests'
        ordering = ['-raised_at']


# ---------------------------------------------------------------- approval limits register (hospital-admin plan, phase 5)

class LimitApprovalStatus(models.TextChoices):
    PROPOSED = 'PROPOSED', 'Proposed'
    APPROVED = 'APPROVED', 'Approved'
    REJECTED = 'REJECTED', 'Rejected'
    WITHDRAWN = 'WITHDRAWN', 'Withdrawn'
    SUPERSEDED = 'SUPERSEDED', 'Superseded'


class LimitApproval(models.Model):
    """A proposal for one approval limit, and Finance's decision on it. The limit itself stays where its department
    reads it; this records the value Finance approved. A limit is final only while its live value equals the value of
    its APPROVED record: change it anywhere else and it is provisional again."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    source = models.CharField(max_length=30)
    key = models.CharField(max_length=120)
    value = models.JSONField()
    previous_value = models.JSONField(null=True, blank=True)
    status = models.CharField(max_length=12, choices=LimitApprovalStatus.choices, default=LimitApprovalStatus.PROPOSED)
    reason = models.CharField(max_length=255)
    proposed_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    proposed_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')
    consulted_with = models.CharField(max_length=255, blank=True, default='')   # hospital management consulted

    class Meta:
        db_table = 'limit_approvals'
        ordering = ['-proposed_at']
        indexes = [models.Index(fields=['source', 'key', 'status'])]


class DoctorClinic(models.Model):
    """Doctor-access plan, Phase 3B: the clinics (template departments) a doctor works in, each with its own fees.
    Made when the doctor is posted to the clinic and ended with the posting; a doctor can hold several at once, so
    posting to a second clinic no longer overwrites the first. Fees left empty come from the clinic's Billing-approved
    consultation fee, then from the doctor's own fee."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    doctor = models.ForeignKey('accounts.DoctorProfile', on_delete=models.CASCADE, related_name='clinics')
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='doctor_clinics')
    consultation_fee = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    follow_up_fee = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    emergency_fee = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    started_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'doctor_clinics'
        constraints = [models.UniqueConstraint(fields=['doctor', 'department'], condition=models.Q(is_active=True),
                                               name='one_active_clinic_row_per_doctor')]


class AccessRequestKind(models.TextChoices):
    ASSIGN = 'ASSIGN', 'New posting'
    CHANGE_JOB = 'CHANGE_JOB', 'Change of job'
    END = 'END', 'End of posting'


class StaffAccessRequest(models.Model):
    """Doctor-access plan, Phase 5: a change to someone's department posting, raised by HR (or, for a new posting in
    their own department, by its admin) and decided by the Hospital Admin. Approved with a future date, it is applied
    on that day. The Hospital Admin can still post directly (with a reason) when it cannot wait."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='access_requests')
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='access_requests')
    kind = models.CharField(max_length=12, choices=AccessRequestKind.choices)
    job = models.CharField(max_length=30, blank=True, default='')
    effective_from = models.DateField(null=True, blank=True)
    reason = models.CharField(max_length=255)
    status = models.CharField(max_length=12, choices=StaffRequestStatus.choices, default=StaffRequestStatus.PENDING)
    raised_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    raised_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')
    applied_at = models.DateTimeField(null=True, blank=True)
    apply_error = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'staff_access_requests'
        ordering = ['-raised_at']
        constraints = [models.UniqueConstraint(fields=['user', 'department'], condition=models.Q(status='PENDING'),
                                               name='one_pending_access_request_per_posting')]



class HousekeepingAssignment(models.Model):
    """Bed-management Phase 2 (decision 10 Nov 2026): where a Housekeeping staff member works. Housekeeping is its own
    department so it can serve every area; IPD bed cleaning comes first (Phase 5), OT, Emergency and OPD later.
    No ward = the whole area. Made by the Housekeeping department's admin; ended, never deleted."""
    AREAS = [('IPD', 'Inpatient wards'), ('OT', 'Operation theatre'), ('EMERGENCY', 'Emergency'), ('OPD', 'Outpatients')]
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='housekeeping_assignments')
    area = models.CharField(max_length=20, choices=AREAS)
    ward = models.ForeignKey(Ward, on_delete=models.PROTECT, null=True, blank=True, related_name='housekeeping_assignments')
    is_active = models.BooleanField(default=True)
    assigned_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    assigned_at = models.DateTimeField(auto_now_add=True)
    ended_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    ended_at = models.DateTimeField(null=True, blank=True)
    reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'housekeeping_assignments'
        ordering = ['area', 'assigned_at']
