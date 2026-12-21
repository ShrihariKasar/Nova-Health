"""Test helper: make users ED staff the way the hospital does it, by an active EMERGENCY department assignment."""
from apps.accounts.models import RoleType, User
from apps.organization.models import Department, StaffDepartmentAssignment

from .permissions import ED_DEPARTMENT


def assign_ed(*users):
    dept, _ = Department.objects.get_or_create(code=ED_DEPARTMENT, defaults={'name': 'Emergency Department'})
    by = User.objects.filter(role=RoleType.HOSPITAL_ADMIN).first() or users[0]
    for u in users:
        StaffDepartmentAssignment.objects.get_or_create(user=u, department=dept, is_active=True, defaults={'assigned_by': by})
