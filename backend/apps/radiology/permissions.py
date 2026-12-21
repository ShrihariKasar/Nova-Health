"""Who may do what in Radiology. A DEPARTMENT_ADMIN is the Radiology Admin only while assigned to RADIOLOGY."""
from rest_framework.permissions import SAFE_METHODS, BasePermission

from apps.accounts.models import RoleType
from apps.organization.access import scoped_role

ADMINS = {RoleType.DEPARTMENT_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}
STAFF = {RoleType.RADIOLOGIST, RoleType.RADIOGRAPHER, RoleType.RADIOLOGY_FRONT_DESK} | ADMINS
# machine files (licence copies, QA certificates): the admin and the people who run the machines
UPLOADERS = {RoleType.RADIOGRAPHER, RoleType.RADIOLOGIST} | ADMINS


def role(user):
    if not user or not user.is_authenticated:
        return ''
    return 'SUPER_ADMIN' if user.is_superuser else scoped_role(user, 'RADIOLOGY')


def is_admin(user):
    return role(user) in ADMINS


def is_staff(user):
    return role(user) in STAFF


class IsRadiologyStaff(BasePermission):
    message = 'Only Radiology staff can open this.'

    def has_permission(self, request, view):
        return is_staff(request.user)


class IsRadiologyAdminOrReadOnly(BasePermission):
    message = 'Only the Radiology Admin can make this change.'

    def has_permission(self, request, view):
        return is_staff(request.user) if request.method in SAFE_METHODS else is_admin(request.user)
