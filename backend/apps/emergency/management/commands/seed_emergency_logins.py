"""Local demo logins and bays for the Emergency department, on the shared demo password (emergency plan phase 1).
LOCAL ONLY: refuses to run against Supabase. Safe to run again; existing logins and bays are left as they are."""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import RoleType, User
from apps.emergency.models import BayType, EdBed
from apps.emergency.permissions import ED_DEPARTMENT
from apps.organization.models import Department, StaffDepartmentAssignment

LOGINS = [
    ('ed_reception', 'reception.ed@northhospital.com', 'Neha', 'Sharma', RoleType.RECEPTIONIST),
    ('ed_triage', 'triage.ed@northhospital.com', 'Priya', 'Nair', RoleType.NURSE),
    ('ed_nurse', 'nurse.ed@northhospital.com', 'Arjun', 'Menon', RoleType.NURSE),
    ('ed_doctor', 'doctor.ed@northhospital.com', 'Vikram', 'Singh', RoleType.DOCTOR),
    ('ed_cashier', 'billing.ed@northhospital.com', 'Rahul', 'Bose', RoleType.CASHIER),
    ('ed_admin', 'admin.ed@northhospital.com', 'Meera', 'Iyer', RoleType.DEPARTMENT_ADMIN),
]

# (prefix, bay type, name, how many)
BAYS = [
    ('R', BayType.RESUS, 'Resus', 2),
    ('M', BayType.MAJORS, 'Majors', 6),
    ('N', BayType.MINORS, 'Minors', 4),
    ('O', BayType.OBSERVATION, 'Observation', 4),
    ('I', BayType.ISOLATION, 'Isolation', 1),
]


class Command(BaseCommand):
    help = 'Create the 6 Emergency demo logins and the ED bays in the LOCAL database (password Password123!).'

    def handle(self, *args, **options):
        if settings.DATABASES['default']['ENGINE'] != 'django.db.backends.sqlite3':
            raise CommandError('seed_emergency_logins is for the local SQLite database only.')
        dept, _ = Department.objects.get_or_create(code=ED_DEPARTMENT, defaults={'name': 'Emergency Department'})
        admin = User.objects.filter(email='admin@northhospital.com').first()
        with transaction.atomic():
            for username, email, first, last, role in LOGINS:
                if User.objects.filter(email=email).exists():
                    self.stdout.write(f'  exists  {email}')
                    continue
                u = User.objects.create_user(username=username, email=email, password='Password123!', first_name=first, last_name=last, role=role)
                StaffDepartmentAssignment.objects.create(user=u, department=dept, assigned_by=admin or u, reason='Local ED demo login')
                self.stdout.write(f'  created {email} ({role})')
            order = 0
            for prefix, bay, name, count in BAYS:
                for n in range(1, count + 1):
                    order += 1
                    _, made = EdBed.objects.get_or_create(code=f'{prefix}{n}', defaults={
                        'name': f'{name} {n}', 'bay_type': bay, 'sort_order': order})
                    if made:
                        self.stdout.write(f'  bay     {prefix}{n}')
            from apps.emergency.command import ensure_locations
            for code in ensure_locations(dept):
                self.stdout.write(f'  stock   {code}')
