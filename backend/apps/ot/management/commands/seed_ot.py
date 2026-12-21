"""Local OT set-up (ot plan Phase 1): theatres OT-1..OT-3 (OT-3 emergency-reserved, D1), a starter procedure catalogue
(prices then belong to Billing), and demo OT logins on the shared demo password, all assigned to the SURGERY department
(D5). LOCAL ONLY: refuses to run against Supabase. Safe to run again."""
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.organization.models import Department, StaffDepartmentAssignment
from apps.ot.models import Procedure, Theatre

THEATRES = [('OT-1', 'Theatre 1 · General', False), ('OT-2', 'Theatre 2 · Orthopaedics', False), ('OT-3', 'Theatre 3 · Emergency', True)]
PROCEDURES = [
    ('OT-LAP-CHOLE', 'Laparoscopic cholecystectomy', 'General Surgery', 90, 'GENERAL', '45000'),
    ('OT-LAP-APPX', 'Laparoscopic appendicectomy', 'General Surgery', 60, 'GENERAL', '35000'),
    ('OT-HERNIA', 'Inguinal hernia repair (mesh)', 'General Surgery', 75, 'SPINAL', '30000'),
    ('OT-LSCS', 'Lower segment caesarean section', 'Obstetrics', 60, 'SPINAL', '40000'),
    ('OT-ORIF-FEM', 'ORIF femur fracture', 'Orthopaedics', 120, 'SPINAL', '65000'),
    ('OT-EXPLAP', 'Exploratory laparotomy', 'General Surgery', 150, 'GENERAL', '60000'),
]
LOGINS = [  # (username, email, first, last, role)
    ('ot_manager', 'ot.manager@northhospital.com', 'Lata', 'Menon', RoleType.OT_MANAGER),
    ('ot_anaesthetist', 'anaesthetist@northhospital.com', 'Vivek', 'Rao', RoleType.ANESTHETIST),
    ('ot_nurse', 'ot.nurse@northhospital.com', 'Meera', 'Pillai', RoleType.NURSE),
    ('ot_recovery', 'recovery@northhospital.com', 'Asha', 'Thomas', RoleType.NURSE),
    ('ot_admin', 'ot.admin@northhospital.com', 'Suresh', 'Nair', RoleType.DEPARTMENT_ADMIN),
]


class Command(BaseCommand):
    help = 'Create local OT theatres, procedures and demo logins (password Password123!).'

    def handle(self, *args, **options):
        if settings.DATABASES['default']['ENGINE'] != 'django.db.backends.sqlite3':
            raise CommandError('seed_ot is for the local SQLite database only.')
        dept, _ = Department.objects.get_or_create(code='SURGERY', defaults={'name': 'General Surgery'})
        boss = User.objects.filter(email='admin@northhospital.com').first()
        with transaction.atomic():
            for code, name, reserved in THEATRES:
                _, made = Theatre.objects.get_or_create(code=code, defaults={'name': name, 'emergency_reserved': reserved})
                self.stdout.write(f"  {'created' if made else 'exists '} theatre {code}")
            for code, name, spec, mins, anaes, price in PROCEDURES:
                _, made = Procedure.objects.get_or_create(code=code, defaults={'name': name, 'specialty': spec, 'expected_minutes': mins,
                                                                               'default_anaesthesia': anaes, 'price': Decimal(price)})
                self.stdout.write(f"  {'created' if made else 'exists '} procedure {code}")
            people = []
            for username, email, first, last, role in LOGINS:
                u = User.objects.filter(email=email).first()
                if not u:
                    u = User.objects.create_user(username=username, email=email, password='Password123!', first_name=first, last_name=last, role=role)
                    self.stdout.write(f'  created {email} ({role})')
                people.append(u)
            surgeon = User.objects.filter(email='surgeon@northhospital.com').first()
            if surgeon:
                people.append(surgeon)
                if not DoctorProfile.objects.filter(user=surgeon).exists():
                    DoctorProfile.objects.create(user=surgeon, license_number='MS-DEMO-1', department='Surgery', qualification='MS')
            for u in people:
                if not StaffDepartmentAssignment.objects.filter(user=u, department=dept, is_active=True).exists():
                    StaffDepartmentAssignment.objects.create(user=u, department=dept, assigned_by=boss or u, reason='Local OT demo login')
                    self.stdout.write(f'  posted {u.email} to SURGERY')
