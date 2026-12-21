"""Who may use the IPD API: the same rule as the /ipd screen (frontend ProtectedRoute department="IPD_WARD").

An IPD member is an active hospital staff login that is a Hospital / Super Admin, a Ward Manager, or actively assigned
to the IPD_WARD department (organization.access.is_assigned: active assignment to an active department). Every IPD
endpoint, read or write, needs membership; the existing role rules for writes (F44) still apply on top of it."""
from rest_framework.permissions import BasePermission

from apps.accounts.models import RoleType
from apps.accounts.permissions import (
    HOSPITAL_ADMINS, CanWriteAdmissions, CanWriteBedStatus, CanWriteMAR, is_hospital_staff,
)
from apps.organization.access import is_assigned

IPD_DEPARTMENT = 'IPD_WARD'
# open to these roles without an assignment (agreed exceptions, matching the /ipd route)
IPD_ALWAYS = HOSPITAL_ADMINS | {RoleType.WARD_MANAGER}


def is_ipd_member(user) -> bool:
    if not is_hospital_staff(user):
        return False
    if user.role in IPD_ALWAYS:
        return True
    # doctor-access Phase 3: a Visiting consultant is posted to IPD but is not a ward member; they work only on the
    # patients whose care team they are on (care_team_access)
    from apps.organization.jobs import VISITING_CONSULTANT, job_of
    return is_assigned(user, IPD_DEPARTMENT) and job_of(user, IPD_DEPARTMENT) != VISITING_CONSULTANT


def care_team_access(request, view) -> bool:
    """Doctor-access plan, Phase 2: a doctor on this patient's care team uses the IPD endpoints for that one admission,
    without an IPD posting. Only views that name the methods they open this way (`care_team_methods`) take part, and
    only for the admission in the URL (`/admissions/{pk}/...`) or the admission of the object in it (`care_team_model`).
    The role rule of each write (F44) still applies on top, so a doctor never gives an e-MAR dose this way."""
    user = request.user
    assistant = getattr(user, 'role', None) == RoleType.DOCTOR_ASSISTANT
    # Phase 6: a doctor's assistant reaches only the views that name `care_team_assistant_methods` (the round note,
    # the patient's basics), for a patient of a doctor they are assigned to
    methods = getattr(view, 'care_team_assistant_methods' if assistant else 'care_team_methods', None)
    if not methods or request.method not in methods or not is_hospital_staff(user) or not (assistant or user.role in CLINICAL_SIGNERS):
        return False
    pk = view.kwargs.get('pk')
    if not pk:
        return False
    model = getattr(view, 'care_team_model', None)
    if model is not None:
        adm_id = model.objects.filter(id=pk).values_list('admission_id', flat=True).first() if len(str(pk)) == 36 else None
        adm = _admission(adm_id) if adm_id else None
    else:
        adm = _admission(pk)
    if not adm:
        return False
    from .care_team import sync
    sync(adm)   # the admitting doctor / operating surgeon are members before anyone opened the team
    if assistant:
        from apps.opd.models import AssistantAssignment
        doctors = AssistantAssignment.objects.filter(assistant=user, active=True).values_list('doctor__user_id', flat=True)
        return adm.care_team.filter(user_id__in=list(doctors), ended_at__isnull=True).exclude(job='NURSE_IN_CHARGE').exists()
    return adm.care_team.filter(user=user, ended_at__isnull=True).exclude(job='NURSE_IN_CHARGE').exists()


class IsIpdMember(BasePermission):
    message = 'IPD records are for the IPD department: you are not assigned to it.'

    def has_permission(self, request, view):
        return is_ipd_member(request.user) or care_team_access(request, view)


def ipd_scoped(role_rule, name):
    """IPD membership first, then the existing role rule for the method (writes stay limited to the same roles)."""
    class _Perm(BasePermission):
        message = IsIpdMember.message

        def has_permission(self, request, view):
            if not (is_ipd_member(request.user) or care_team_access(request, view)):
                return False
            check = role_rule()
            if not check.has_permission(request, view):
                self.message = check.message
                return False
            return True

    _Perm.__name__ = name
    return _Perm


IpdCanWriteAdmissions = ipd_scoped(CanWriteAdmissions, 'IpdCanWriteAdmissions')
IpdCanWriteMAR = ipd_scoped(CanWriteMAR, 'IpdCanWriteMAR')
IpdCanWriteBedStatus = ipd_scoped(CanWriteBedStatus, 'IpdCanWriteBedStatus')


def ipd_or(*roles, role_rule=None, methods=None, name):
    """IPD members, plus the named roles from other departments for this one endpoint (and only for `methods`, if
    given). These are the agreed cross-department steps of IPD workflows; each is listed below.
    `role_rule` (an F44 write rule) still applies to everyone."""
    outside = set(roles)

    class _Perm(BasePermission):
        message = IsIpdMember.message

        def has_permission(self, request, view):
            if not is_hospital_staff(request.user):
                return False
            allowed = is_ipd_member(request.user) or care_team_access(request, view) or (
                request.user.role in outside and (methods is None or request.method in methods))
            if not allowed:
                return False
            if role_rule:
                check = role_rule()
                if not check.has_permission(request, view):
                    self.message = check.message
                    return False
            return True

    _Perm.__name__ = name
    return _Perm


R = RoleType
RECEPTION = (R.RECEPTIONIST, R.RECEPTION_SUPERVISOR)
# Cross-department exceptions (everything else in IPD needs membership):
#   Reception admits patients and records the medico-legal (MLC) details (F44 already names Reception for admission
#   writes), issues attendant passes, prints wristbands.
#   OPD / Emergency doctors raise admission advice (referral POST only).
#   Pharmacy dispenses ward indents and accepts drug returns.  Lab collects bedside samples and reports critical values.
IpdAdmissionsOrReception = ipd_or(*RECEPTION, role_rule=CanWriteAdmissions, name='IpdAdmissionsOrReception')
IpdOrReception = ipd_or(*RECEPTION, name='IpdOrReception')
IpdOrReferringDoctor = ipd_or(R.DOCTOR, R.SURGEON, methods={'POST'}, name='IpdOrReferringDoctor')
_ReceptionReferrals = ipd_or(*RECEPTION, name='_ReceptionReferrals')


class IpdReferralQueue(BasePermission):
    """The admission referral queue: IPD members; OPD / Emergency doctors raise advice (POST only); Reception, which
    admits patients, reads the queue it admits from."""
    message = IsIpdMember.message

    def has_permission(self, request, view):
        return IpdOrReferringDoctor().has_permission(request, view) or _ReceptionReferrals().has_permission(request, view)
# care team: a doctor outside IPD reads their own lists: handovers waiting for them, and My patients (Phase 2)
IpdOrIncomingConsultant = ipd_or(R.DOCTOR, R.SURGEON, methods={'GET'}, name='IpdOrIncomingConsultant')
# Phase 6: a doctor signs or rejects what was entered for them (only their own entries; checked in cosign.decide)
IpdOrCosigningDoctor = ipd_or(R.DOCTOR, R.SURGEON, name='IpdOrCosigningDoctor')
# Phase 6: My patients for doctors, and for a doctor's assistant (their doctors' care-team patients)
IpdOrDoctorOrAssistant = ipd_or(R.DOCTOR, R.SURGEON, R.DOCTOR_ASSISTANT, methods={'GET'}, name='IpdOrDoctorOrAssistant')
IpdOrPharmacy = ipd_or(R.PHARMACIST, methods={'POST'}, name='IpdOrPharmacy')
IpdOrLab = ipd_or(R.LAB_TECH, R.PATHOLOGIST, methods={'POST'}, name='IpdOrLab')
# discharge NOCs: each department signs its own (which one is checked in ipd/services.noc_authority)
IpdOrNocDepartment = ipd_or(R.PHARMACIST, R.LAB_TECH, R.PATHOLOGIST, R.RADIOLOGIST, R.RADIOGRAPHER, R.RADIOLOGY_FRONT_DESK,
                            methods={'POST'}, name='IpdOrNocDepartment')


# ---------------------------------------------------------------- Decision D1 (5 Nov 2026): treating consultant
CLINICAL_SIGNERS = {RoleType.DOCTOR, RoleType.SURGEON}


def treating_consultant(user, admission) -> bool:
    """The doctor caring for this admission, whatever their department: the admitting consultant, or the operating surgeon
    of one of its surgeries."""
    if not (is_hospital_staff(user) and user.role in CLINICAL_SIGNERS and admission):
        return False
    if admission.admitting_doctor_id and admission.admitting_doctor.user_id == user.id:
        return True
    # Phase 1 care team: an active doctor member (primary, surgeon, consultant, resident) cares for the patient too
    if admission.care_team.filter(user=user, ended_at__isnull=True).exclude(job='NURSE_IN_CHARGE').exists():
        return True
    from apps.ot.models import SurgeryBooking
    return SurgeryBooking.objects.filter(admission=admission, primary_surgeon__user=user).exclude(status='CANCELLED').exists()


def _admission(pk):
    from .models import InpatientAdmission
    return (InpatientAdmission.objects.select_related('admitting_doctor').filter(id=pk).first() if len(str(pk)) == 36 else None)         or InpatientAdmission.objects.select_related('admitting_doctor').filter(admission_number=pk).first()


class IpdOrTreatingConsultant(BasePermission):
    """Clinical discharge (gate 1 and the discharge summary): IPD members, or the treating consultant of this admission
    without an IPD posting (D1). Who may actually sign is then checked in the service (doctors only)."""
    message = IsIpdMember.message

    def has_permission(self, request, view):
        if is_ipd_member(request.user) or care_team_access(request, view):
            return True
        return request.method != 'GET' and treating_consultant(request.user, _admission(view.kwargs.get('pk')))
