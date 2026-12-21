"""Who may use the ED API (emergency plan §2, §8).

An ED member is an active hospital staff login that is a Hospital / Super Admin or actively assigned to the EMERGENCY
department. The ED roles are existing role types posted to ED: Receptionist (registration), Nurse (triage / ED nurse),
Doctor, Cashier, and Department Admin (ED in-charge). Every ED endpoint needs membership; some also need a role."""
from rest_framework.permissions import BasePermission

from apps.accounts.models import RoleType
from apps.accounts.permissions import HOSPITAL_ADMINS, is_hospital_staff
from apps.organization.access import is_assigned

ED_DEPARTMENT = 'EMERGENCY'

# decision 1: registration desk, but nurses and doctors may start an unknown patient when the desk is unstaffed
CAN_REGISTER = {RoleType.RECEPTIONIST, RoleType.NURSE, RoleType.DOCTOR, RoleType.DEPARTMENT_ADMIN} | HOSPITAL_ADMINS
CAN_MERGE = {RoleType.RECEPTIONIST, RoleType.DEPARTMENT_ADMIN} | HOSPITAL_ADMINS
IN_CHARGE = {RoleType.DEPARTMENT_ADMIN} | HOSPITAL_ADMINS
CLINICAL = {RoleType.NURSE, RoleType.DOCTOR, RoleType.DEPARTMENT_ADMIN} | HOSPITAL_ADMINS     # triage, beds
CODE_BLUE = CAN_REGISTER                                                                     # anyone at the bedside


def is_ed_member(user) -> bool:
    if not is_hospital_staff(user):
        return False
    return user.role in HOSPITAL_ADMINS or is_assigned(user, ED_DEPARTMENT)


class IsEdMember(BasePermission):
    message = 'Emergency records are for the Emergency department: you are not assigned to it.'

    def has_permission(self, request, view):
        return is_ed_member(request.user)


def ed_roles(roles, name, read_open=False):
    """ED membership, then one of `roles` (for every method, or only for writes when `read_open`)."""
    class _Perm(BasePermission):
        message = IsEdMember.message

        def has_permission(self, request, view):
            if not is_ed_member(request.user):
                return False
            if read_open and request.method in ('GET', 'HEAD', 'OPTIONS'):
                return True
            if request.user.role not in roles:
                self.message = 'Your role cannot do this in the Emergency department.'
                return False
            return True

    _Perm.__name__ = name
    return _Perm


EdBedsPermission = ed_roles(IN_CHARGE, 'EdBedsPermission', read_open=True)
EdCanRegister = ed_roles(CAN_REGISTER, 'EdCanRegister')
EdCanMerge = ed_roles(CAN_MERGE, 'EdCanMerge')
EdInCharge = ed_roles(IN_CHARGE, 'EdInCharge')
EdClinical = ed_roles(CLINICAL, 'EdClinical')
EdDoctor = ed_roles({RoleType.DOCTOR}, 'EdDoctor')
EdCodeBlue = ed_roles(CODE_BLUE, 'EdCodeBlue')
EdRegisterOrRead = ed_roles(CAN_REGISTER, 'EdRegisterOrRead', read_open=True)
EdOrderSetsPermission = ed_roles(IN_CHARGE, 'EdOrderSetsPermission', read_open=True)
EdCosign = ed_roles({RoleType.DOCTOR} | IN_CHARGE, 'EdCosign')
# phase 6: the ED cash desk (money moves only on the cashier's own open shift); waivers may also be asked by the in-charge
CASHIER = {RoleType.CASHIER} | HOSPITAL_ADMINS
EdCashier = ed_roles(CASHIER, 'EdCashier')
EdBillsDesk = ed_roles(CASHIER | IN_CHARGE, 'EdBillsDesk')


class CanTransferFromOpd(BasePermission):
    """OPD clinicians send a patient to ED (plan §4, OPD row); they need not be posted to Emergency."""
    message = 'Only OPD doctors and nurses can send a patient to Emergency.'

    def has_permission(self, request, view):
        u = request.user
        return is_hospital_staff(u) and (u.role in {RoleType.DOCTOR, RoleType.NURSE, RoleType.DOCTOR_ASSISTANT}
                                         or u.role in HOSPITAL_ADMINS)
