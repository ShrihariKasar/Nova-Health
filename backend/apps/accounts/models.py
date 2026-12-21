import uuid
from django.db import models
from django.contrib.auth.models import AbstractUser

class RoleType(models.TextChoices):
    SUPER_ADMIN = 'SUPER_ADMIN', 'Super Admin'
    HOSPITAL_ADMIN = 'HOSPITAL_ADMIN', 'Hospital Admin'
    DEPARTMENT_ADMIN = 'DEPARTMENT_ADMIN', 'Department Admin'
    RECEPTIONIST = 'RECEPTIONIST', 'Receptionist'
    RECEPTION_SUPERVISOR = 'RECEPTION_SUPERVISOR', 'Reception Supervisor'
    DOCTOR = 'DOCTOR', 'Doctor'
    DOCTOR_ASSISTANT = 'DOCTOR_ASSISTANT', 'Doctor Assistant'
    NURSE = 'NURSE', 'Nurse'
    LAB_TECH = 'LAB_TECH', 'Lab Technician'
    PATHOLOGIST = 'PATHOLOGIST', 'Pathologist'
    RADIOLOGIST = 'RADIOLOGIST', 'Radiologist'
    RADIOGRAPHER = 'RADIOGRAPHER', 'Radiographer / Technologist'
    RADIOLOGY_FRONT_DESK = 'RADIOLOGY_FRONT_DESK', 'Radiology Front Desk'
    HR_ADMIN = 'HR_ADMIN', 'HR Admin'
    HR_EXECUTIVE = 'HR_EXECUTIVE', 'HR Executive'
    PAYROLL_OFFICER = 'PAYROLL_OFFICER', 'Payroll Officer'
    SURGEON = 'SURGEON', 'Surgeon'
    ANESTHETIST = 'ANESTHETIST', 'Anesthetist'
    OT_MANAGER = 'OT_MANAGER', 'OT Manager'
    WARD_MANAGER = 'WARD_MANAGER', 'Ward Manager'
    HOUSEKEEPING = 'HOUSEKEEPING', 'Housekeeping'   # bed-management Phase 2 (decision 10 Nov 2026)
    PHARMACIST = 'PHARMACIST', 'Pharmacist'
    INVENTORY_MANAGER = 'INVENTORY_MANAGER', 'Inventory Manager'
    STOREKEEPER = 'STOREKEEPER', 'Storekeeper'
    PROCUREMENT_OFFICER = 'PROCUREMENT_OFFICER', 'Procurement Officer'
    STOCK_CONTROLLER = 'STOCK_CONTROLLER', 'Stock Controller'
    CASHIER = 'CASHIER', 'Cashier'
    BILLING_SUPERVISOR = 'BILLING_SUPERVISOR', 'Billing Supervisor'
    BILLING_ADMIN = 'BILLING_ADMIN', 'Billing Admin'
    BILLING_MANAGER = 'BILLING_MANAGER', 'Billing Manager'
    FINANCE_MANAGER = 'FINANCE_MANAGER', 'Finance Manager'
    INTERNAL_AUDITOR = 'INTERNAL_AUDITOR', 'Internal Auditor'
    ACCOUNTS_EXECUTIVE = 'ACCOUNTS_EXECUTIVE', 'Accounts Executive'
    ACCOUNTS_SUPERVISOR = 'ACCOUNTS_SUPERVISOR', 'Accounts Supervisor'
    ACCOUNTS_MANAGER = 'ACCOUNTS_MANAGER', 'Accounts Manager'
    FINANCE_CONTROLLER = 'FINANCE_CONTROLLER', 'Finance Controller'
    CFO = 'CFO', 'Chief Financial Officer'
    AUDITOR = 'AUDITOR', 'Auditor'
    INSURANCE_COORDINATOR = 'INSURANCE_COORDINATOR', 'Insurance Coordinator'
    PATIENT = 'PATIENT', 'Patient'

class User(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    role = models.CharField(max_length=50, choices=RoleType.choices, default=RoleType.RECEPTIONIST)
    phone_number = models.CharField(max_length=20, blank=True, null=True)
    # set when a Hospital Admin creates the login or resets its password: the user must choose their own password
    must_change_password = models.BooleanField(default=False)
    password_changed_at = models.DateTimeField(null=True, blank=True)
    # set on sign-out and on an admin password reset: login tokens issued before it stop working (security item 1)
    signed_out_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'users'

    def __str__(self):
        return f"{self.username} ({self.role})"

class DoctorProfile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='doctor_profile')
    license_number = models.CharField(max_length=50)
    department = models.CharField(max_length=100)
    qualification = models.CharField(max_length=100)
    consultation_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    follow_up_fee = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)  # OPD fee master
    emergency_fee = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # Links the server doctor to the OPD master (staff id, e.g. 'stf-1') used by the department fee/roster screens
    staff_ref = models.CharField(max_length=40, blank=True, default='', db_index=True)
    # TDS on the doctor's fees (194J): 10% when the PAN is linked with Aadhaar, 20% when not (s.206AA). None = not
    # recorded yet: the fee posting is refused until the OPD admin records it (remaining work D9a, 12 Dec 2026)
    pan_aadhaar_linked = models.BooleanField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'doctor_profiles'

    def __str__(self):
        return f"Dr. {self.user.get_full_name()} ({self.department})"
