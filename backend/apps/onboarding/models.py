"""Client onboarding (branch feature/client-onboarding). Everything this branch adds to the database lives in this app, so
its migrations never collide with the ones on main."""
import uuid

from django.db import models


class SignInThrottle(models.Model):
    """Failed sign-ins for one login (or, when no such login exists, for the ID that was typed). After MAX_TRIES wrong
    passwords the login waits LOCK_MINUTES; a successful sign-in clears it (signin.py)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    key = models.CharField(max_length=300, unique=True)   # 'user:<id>' or 'typed:<lower-cased id>'
    failures = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'onboarding_signin_throttle'


class HospitalSetup(models.Model):
    """What onboarding recorded about this hospital beyond its profile (organization.HospitalProfile): the plan and the
    modules switched on (the one list everything else reads), the campuses, shifts and OPD hours, and the logo.
    One row per copy: a copy holds one hospital."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.OneToOneField('organization.HospitalProfile', on_delete=models.CASCADE, related_name='setup')
    short_name = models.CharField(max_length=60, blank=True, default='')
    hospital_type = models.CharField(max_length=20, default='HOSPITAL')        # HOSPITAL | CLINIC | NURSING_HOME
    registration_no = models.CharField(max_length=80, blank=True, default='')
    pan = models.CharField(max_length=10, blank=True, default='')
    website = models.CharField(max_length=200, blank=True, default='')
    plan = models.CharField(max_length=20)
    modules = models.JSONField(default=list)                                   # module keys that are on (modules.py)
    # 'simulated' = a module is added without payment (testing); 'payment' = only after the payment phase switches it on
    purchase_mode = models.CharField(max_length=20, default='simulated')
    starter_lists = models.BooleanField(default=False)
    shifts = models.JSONField(default=dict)                                    # {'morning': {'from': '08:00', 'to': '14:00'}, ...}
    opd_days = models.JSONField(default=list)                                  # ['MON', ...]
    opd_from = models.CharField(max_length=5, default='09:00')
    opd_to = models.CharField(max_length=5, default='17:00')
    logo = models.BinaryField(null=True, blank=True)
    logo_type = models.CharField(max_length=30, blank=True, default='')        # image/png | image/jpeg | image/svg+xml
    created_via = models.CharField(max_length=20, default='form')              # form | command
    # setup sections the Hospital Admin has confirmed on their setup page (Phase 3b): 'hospital', 'modules', 'shifts' …
    confirmed = models.JSONField(default=list, blank=True)
    live_at = models.DateTimeField(null=True, blank=True)                     # Phase 5: Go live (setup mode until then)
    live_by = models.ForeignKey('accounts.User', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    # Hospital profile (17 Nov 2026): kept here, not on organization.HospitalProfile, so this branch adds no migration to a
    # table it shares with main. The hospital code is required, appears on bills and IDs, and is locked once the hospital is live.
    hospital_code = models.CharField(max_length=20, blank=True, default='')
    legal_name = models.CharField(max_length=200, blank=True, default='')
    state_license = models.CharField(max_length=80, blank=True, default='')
    nabh_no = models.CharField(max_length=80, blank=True, default='')
    established_on = models.DateField(null=True, blank=True)
    secondary_phone = models.CharField(max_length=20, blank=True, default='')
    ambulance_phone = models.CharField(max_length=20, blank=True, default='')
    admin_email = models.CharField(max_length=150, blank=True, default='')
    billing_email = models.CharField(max_length=150, blank=True, default='')
    letterhead = models.CharField(max_length=200, blank=True, default='')      # line printed under the name on bills and reports
    bill_format = models.CharField(max_length=20, default='A4')               # A4 | A5 | THERMAL
    rx_format = models.CharField(max_length=20, default='A4')                 # A4 | A5
    lab_format = models.CharField(max_length=20, default='ONE_COLUMN')        # ONE_COLUMN | TWO_COLUMN
    fy_start_month = models.PositiveSmallIntegerField(default=4)              # April (Indian financial year)
    week_start = models.CharField(max_length=3, default='MON')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'onboarding_hospital_setup'


class Campus(models.Model):
    """A campus of the hospital, named at onboarding. Its buildings, floors, wards and beds are built by the Hospital Admin."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    setup = models.ForeignKey(HospitalSetup, on_delete=models.CASCADE, related_name='campuses')
    name = models.CharField(max_length=120)
    address = models.TextField(blank=True, default='')
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'onboarding_campuses'
        ordering = ['position']


class Licence(models.Model):
    """A licence or registration the hospital must keep valid (fire NOC, biomedical waste, pharmacy, PCB …). The Hospital
    Admin is warned on the overview from 30 days before it expires."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    setup = models.ForeignKey(HospitalSetup, on_delete=models.CASCADE, related_name='licences')
    name = models.CharField(max_length=150)
    number = models.CharField(max_length=80, blank=True, default='')
    valid_till = models.DateField(null=True, blank=True)
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'onboarding_licence'
        ordering = ['position']


class ShiftRule(models.Model):
    """Which departments use a shift (17 Nov 2026). The shift itself (times, grace, hours) is HR's ShiftTiming, the one
    shift table; this adds who uses it without changing HR's table. No row, or departments = [], means hospital-wide."""
    code = models.CharField(max_length=2, primary_key=True)
    departments = models.JSONField(default=list, blank=True)     # department codes; [] = hospital-wide
    created_by = models.ForeignKey('accounts.User', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'onboarding_shift_rule'


class ShiftChange(models.Model):
    """A change to a hospital-wide shift asked for by HR, waiting for the Hospital Admin (department-only shifts need none)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    action = models.CharField(max_length=10)                     # ADD | EDIT | REMOVE
    code = models.CharField(max_length=2, blank=True, default='')
    data = models.JSONField(default=dict, blank=True)
    reason = models.CharField(max_length=300, blank=True, default='')
    status = models.CharField(max_length=10, default='PENDING')  # PENDING | APPROVED | REJECTED
    requested_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    decided_by = models.ForeignKey('accounts.User', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=300, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'onboarding_shift_change'
        ordering = ['-created_at']


class StaffDuty(models.Model):
    """How a staff member's time works (decision 17 Nov 2026), set by HR on the staff record. Kept here so HR's own table
    gets no new column. No row = SHIFT (rostered), which is how everyone worked before.
    SHIFT: rostered on the hospital's shifts; absent when a shift is missed.
    GENERAL: office hours (the General shift), unless a roster says otherwise.
    ON_CALL: on call or visiting; never marked absent for not being rostered, never marked late when they check in."""
    worker = models.OneToOneField('hr.WorkerRecord', on_delete=models.CASCADE, primary_key=True, related_name='+')
    duty_type = models.CharField(max_length=10, default='SHIFT')
    updated_by = models.ForeignKey('accounts.User', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'onboarding_staff_duty'
