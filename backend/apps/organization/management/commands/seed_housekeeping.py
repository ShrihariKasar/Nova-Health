"""Local demo logins for the Housekeeping department (bed-management Phase 2, 10 Nov 2026), on the shared demo password.
LOCAL ONLY: refuses to run against Supabase. Safe to run again.

- Santosh Kumar (clean.ipd@): was a Ward Manager posted to IPD standing in for housekeeping; becomes a Housekeeping
  staff member posted to HOUSEKEEPING, working the IPD wards.
- Meena Iyer (housekeeping.admin@): Housekeeping department admin, assigns housekeeping staff to areas.
"""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType, User
from apps.organization.models import Department, HousekeepingAssignment, StaffDepartmentAssignment


class Command(BaseCommand):
    help = 'Make the Housekeeping demo logins in the LOCAL database (password Password123!).'

    def handle(self, *args, **options):
        if settings.DATABASES['default']['ENGINE'] != 'django.db.backends.sqlite3':
            raise CommandError('seed_housekeeping is for the local SQLite database only.')
        dept, _ = Department.objects.get_or_create(code='HOUSEKEEPING', defaults={'name': 'Housekeeping', 'department_type': 'SUPPORT'})
        admin = User.objects.filter(email='admin@northhospital.com').first()
        with transaction.atomic():
            staff = User.objects.filter(email='clean.ipd@northhospital.com').first() or User.objects.create_user(
                username='ipd_clean', email='clean.ipd@northhospital.com', password='Password123!', first_name='Santosh', last_name='Kumar')
            if staff.role != RoleType.HOUSEKEEPING:
                staff.role = RoleType.HOUSEKEEPING
                staff.save(update_fields=['role'])
            StaffDepartmentAssignment.objects.filter(user=staff, is_active=True).exclude(department=dept).update(
                is_active=False, ended_at=timezone.now(), ended_by=admin or staff, reason='Moved to the Housekeeping department')
            StaffDepartmentAssignment.objects.get_or_create(user=staff, department=dept, is_active=True,
                                                            defaults={'assigned_by': admin or staff, 'reason': 'Local housekeeping demo login'})
            boss = User.objects.filter(email='housekeeping.admin@northhospital.com').first() or User.objects.create_user(
                username='hk_admin', email='housekeeping.admin@northhospital.com', password='Password123!', first_name='Meena',
                last_name='Iyer', role=RoleType.DEPARTMENT_ADMIN)
            StaffDepartmentAssignment.objects.get_or_create(user=boss, department=dept, is_active=True,
                                                            defaults={'assigned_by': admin or boss, 'reason': 'Local housekeeping demo login'})
            HousekeepingAssignment.objects.get_or_create(user=staff, area='IPD', ward=None, is_active=True, defaults={'assigned_by': boss})
        self.stdout.write(f'  {staff.email} -> HOUSEKEEPING (IPD wards); {boss.email} -> Housekeeping admin')
