"""Shared access rules (F28). Patients may sign themselves up, so "signed in" alone never grants access to hospital
records: clinical and operational data needs a hospital staff role."""
from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import RoleType

HOSPITAL_ADMINS = {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}


def is_hospital_staff(user) -> bool:
    if not user or not user.is_authenticated or not user.is_active:
        return False
    return user.is_superuser or (bool(getattr(user, 'role', '')) and user.role != RoleType.PATIENT)


class IsHospitalStaff(BasePermission):
    """Any signed-in hospital employee; patients and anonymous callers are refused."""
    message = 'Hospital staff only.'

    def has_permission(self, request, view):
        return is_hospital_staff(request.user)


class IsHospitalStaffReadAdminWrite(BasePermission):
    """Hospital staff may read; only a Hospital Admin may change it (hospital profile and other masters)."""
    message = 'Only a Hospital Admin can change this.'

    def has_permission(self, request, view):
        if not is_hospital_staff(request.user):
            return False
        if request.method in SAFE_METHODS:
            return True
        return request.user.is_superuser or request.user.role in HOSPITAL_ADMINS


def staff_read_roles_write(*roles, name='RolesWrite'):
    """Hospital staff may read; only the given roles (plus Hospital / Super Admin) may change records (F44).
    F28 opened these to any staff role, so a cashier could create an IPD admission or a MAR entry."""
    allowed = set(roles) | HOSPITAL_ADMINS

    class _Perm(BasePermission):
        message = 'Your role cannot change these records.'

        def has_permission(self, request, view):
            if not is_hospital_staff(request.user):
                return False
            if request.method in SAFE_METHODS:
                return True
            return request.user.is_superuser or request.user.role in allowed

    _Perm.__name__ = name
    return _Perm


R = RoleType
CanWriteAdmissions = staff_read_roles_write(R.RECEPTIONIST, R.RECEPTION_SUPERVISOR, R.NURSE, R.WARD_MANAGER, R.DOCTOR, R.SURGEON,
                                            name='CanWriteAdmissions')
CanWriteMAR = staff_read_roles_write(R.NURSE, R.WARD_MANAGER, R.DOCTOR, R.SURGEON, name='CanWriteMAR')
CanWriteSurgery = staff_read_roles_write(R.SURGEON, R.DOCTOR, R.NURSE, R.WARD_MANAGER, name='CanWriteSurgery')
CanWriteBedStatus = staff_read_roles_write(R.NURSE, R.WARD_MANAGER, R.RECEPTIONIST, R.RECEPTION_SUPERVISOR, name='CanWriteBedStatus')
CanWriteBedMaster = staff_read_roles_write(name='CanWriteBedMaster')  # adding beds: Hospital Admin only


class CanOperateBeds(BasePermission):
    """Bed-management plan (decisions 10 Nov 2026): a bed's status and equipment belong to the IPD Department Admin
    (every ward) and the Ward Manager (their own wards; the view checks the bed's ward with ipd.bed_access). The
    Hospital Admin builds the beds but does not run them; reception asks for a bed and never sets one. Staff may read."""
    message = 'Bed status and equipment are changed by the IPD Admin or the ward\'s Ward Manager.'
    roles = {R.WARD_MANAGER, R.DEPARTMENT_ADMIN}

    def has_permission(self, request, view):
        if not is_hospital_staff(request.user):
            return False
        if request.method in SAFE_METHODS:
            return True
        return request.user.is_superuser or request.user.role in self.roles
CanWriteConsultation = staff_read_roles_write(R.DOCTOR, R.DOCTOR_ASSISTANT, R.SURGEON, name='CanWriteConsultation')
CanWriteAppointments = staff_read_roles_write(R.RECEPTIONIST, R.RECEPTION_SUPERVISOR, R.NURSE, R.DOCTOR, R.DOCTOR_ASSISTANT,
                                              name='CanWriteAppointments')
CanWriteVitals = staff_read_roles_write(R.NURSE, R.DOCTOR, R.DOCTOR_ASSISTANT, name='CanWriteVitals')
