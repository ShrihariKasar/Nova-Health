"""Who may use the OT API (ot plan D5: the OT team is the SURGERY department).

An OT member is an active staff login that is a Hospital / Super Admin, an OT Manager, or actively assigned to the
SURGERY department (organization.access.is_assigned). The theatre and procedure masters are changed by the OT Manager,
the Surgery Department Admin or an admin. IPD and ED members may read the procedure catalogue (to request surgery)."""
from rest_framework.permissions import SAFE_METHODS, BasePermission

from apps.accounts.models import RoleType
from apps.accounts.permissions import HOSPITAL_ADMINS, is_hospital_staff
from apps.organization.access import is_assigned

OT_DEPARTMENT = 'SURGERY'
OT_ALWAYS = HOSPITAL_ADMINS | {RoleType.OT_MANAGER}


def is_ot_member(user) -> bool:
    # the surgeons of a surgical template department operate here too (organization/clinics.py)
    return is_hospital_staff(user) and (user.role in OT_ALWAYS or is_assigned(user, OT_DEPARTMENT) or is_surgical_clinic_doctor(user))


def ot_role(user) -> str:
    """The role this person acts as in the OT: their own, or Surgeon for a Doctor posted here as Operating surgeon
    (doctor-access Phase 3, organization/jobs.py). Every OT role check reads this, never user.role directly."""
    from apps.organization.jobs import acts_as
    return acts_as(user, OT_DEPARTMENT)


def surgeon_user_ids():
    """Doctors posted to the OT as Operating surgeon: chosen as the operating surgeon like a Surgeon."""
    from apps.organization.jobs import OPERATING_SURGEON, holders
    return holders(OT_DEPARTMENT, OPERATING_SURGEON)


def is_surgical_clinic_doctor(user) -> bool:
    """A doctor of a surgical template department (organization/clinics.py): requests surgery and reads the catalogue."""
    from apps.organization.clinics import surgical_doctor_ids
    return is_hospital_staff(user) and user.id in surgical_doctor_ids()


def can_manage_masters(user) -> bool:
    if not is_hospital_staff(user):
        return False
    return user.role in OT_ALWAYS or (user.role == RoleType.DEPARTMENT_ADMIN and is_assigned(user, OT_DEPARTMENT))


class IsOtMember(BasePermission):
    message = 'OT records are for the OT team (Surgery department).'

    def has_permission(self, request, view):
        if getattr(view, 'billing_may_act', False) and view.kwargs.get('action') == 'billing':
            from .charges import BILLING_ROLES
            return is_ot_member(request.user) or getattr(request.user, 'role', None) in BILLING_ROLES   # Phase 7: D2 mode
        return is_ot_member(request.user)


class OtMasters(BasePermission):
    """Theatres and procedures: the OT team (and, for procedures, IPD staff) read; managers change."""
    message = 'Only the OT Manager or the Surgery Department Admin changes the OT masters.'

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS:
            if is_ot_member(request.user):
                return True
            from apps.emergency.permissions import is_ed_member
            from apps.ipd.permissions import is_ipd_member
            # the ward and the ED read the catalogue and surgeons to request surgery
            return getattr(view, 'ipd_may_read', False) and (is_ipd_member(request.user) or is_ed_member(request.user)
                                                             or is_surgical_clinic_doctor(request.user))
        return can_manage_masters(request.user)
