"""Local demo logins for the IPD department (the same 7 people as on the live database), on the shared demo password.
LOCAL ONLY: refuses to run against Supabase. Safe to run again; existing logins are left as they are."""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import RoleType, User
from apps.organization.models import Department, StaffDepartmentAssignment

LOGINS = [
    ('ipd_doctor', 'doctor.ipd@northhospital.com', 'Anand', 'Joshi', RoleType.DOCTOR),
    ('ipd_nurse', 'nurse.ipd@northhospital.com', 'Kavita', 'Verma', RoleType.NURSE),
    ('ipd_billing', 'billing.ipd@northhospital.com', 'David', 'Miller', RoleType.CASHIER),
    ('ipd_mrd', 'mrd.ipd@northhospital.com', 'Pooja', 'Deshmukh', RoleType.DEPARTMENT_ADMIN),
    ('ipd_clean', 'clean.ipd@northhospital.com', 'Santosh', 'Kumar', RoleType.WARD_MANAGER),
    ('ipd_admin', 'admin.ipd@northhospital.com', 'Ramesh', 'Gupta', RoleType.DEPARTMENT_ADMIN),
    ('ipd_discharge', 'discharge.ipd@northhospital.com', 'Sunita', 'Rao', RoleType.WARD_MANAGER),
]


class Command(BaseCommand):
    help = 'Create the 7 IPD demo logins in the LOCAL database (password Password123!).'

    def handle(self, *args, **options):
        if settings.DATABASES['default']['ENGINE'] != 'django.db.backends.sqlite3':
            raise CommandError('seed_ipd_logins is for the local SQLite database only.')
        dept, _ = Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Inpatient Care Wards'})
        admin = User.objects.filter(email='admin@northhospital.com').first()
        with transaction.atomic():
            for username, email, first, last, role in LOGINS:
                if User.objects.filter(email=email).exists():
                    self.stdout.write(f'  exists  {email}')
                    continue
                u = User.objects.create_user(username=username, email=email, password='Password123!', first_name=first, last_name=last, role=role)
                StaffDepartmentAssignment.objects.create(user=u, department=dept, assigned_by=admin or u, reason='Local IPD demo login')
                self.stdout.write(f'  created {email} ({role})')
