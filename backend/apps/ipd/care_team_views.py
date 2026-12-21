"""Care team API (doctor-access plan, Phase 1). Rules live in care_team.py.

GET    /ipd/admissions/{pk}/care-team                 the team, past members, primary changes, what you may do
GET    /ipd/care-team/candidates?admission=&job=     who may hold that job on this team
POST   /ipd/admissions/{pk}/care-team                 {userId, job, reason}            add a member
POST   /ipd/care-team/{id}/end                         {reason}                         end a membership
POST   /ipd/admissions/{pk}/care-team/primary         {userId, reason}                 IPD Admin changes the primary
POST   /ipd/admissions/{pk}/care-team/handover        {userId, reason}                 primary starts a handover
POST   /ipd/primary-handovers/{id}/(accept|decline|cancel) {note}
"""
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import RoleType, User
from apps.accounts.permissions import is_hospital_staff

from . import care_team as ct
from .models import CareTeamMember, HandoverStatus, PrimaryConsultantChange
from .permissions import IpdOrCosigningDoctor, IpdOrDoctorOrAssistant, IpdOrIncomingConsultant, IsIpdMember, _admission, is_ipd_member


def _may_see(user, adm):
    """IPD staff, anyone on this patient's care team, or the consultant a handover is waiting for."""
    if not adm or not is_hospital_staff(user):
        return False
    if is_ipd_member(user):
        return True
    ct.sync(adm)   # the admitting doctor / operating surgeon are members before anyone opened the team
    return (False or ct.is_member(user, adm)
            or adm.primary_changes.filter(status=HandoverStatus.PENDING, to_user=user).exists())


def _gate(user, adm):
    """(admission, None) when the user may see it; otherwise an error. "Not found" is told only to IPD staff, so an
    outsider cannot tell a missing admission from one they may not open."""
    if adm and _may_see(user, adm):
        return adm, None
    if not adm and is_ipd_member(user):
        return None, Response({'error': 'Not found.'}, status=404)
    return None, Response({'error': "This patient's care team is for IPD staff and the patient's own doctors."}, status=403)


def _run(fn, adm, user, created=False):
    try:
        fn()
    except ct.CareTeamError as e:
        return Response({'error': str(e)}, status=e.status)
    return Response(ct.view(adm, user), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


def _user(request):
    uid = request.data.get('userId') or request.data.get('user_id')
    return User.objects.filter(id=uid).first() if uid else None


class _StaffOnly(IsAuthenticated):
    """Refuse non-staff (patients) before anything is looked up, so nothing about an admission leaks."""
    message = "This patient's care team is for IPD staff and the patient's own doctors."

    def has_permission(self, request, view):
        return is_hospital_staff(request.user)


class _Base(APIView):
    permission_classes = [_StaffOnly]

    def adm_or_403(self, request, pk):
        return _gate(request.user, _admission(pk))


class CareTeamView(_Base):
    def get(self, request, pk):
        adm, err = self.adm_or_403(request, pk)
        if err and getattr(request.user, 'role', None) == RoleType.DOCTOR_ASSISTANT:
            # 21 Nov 2026: a doctor's assistant reads (never changes) the team of their linked doctor's patient,
            # to choose that doctor on the round note
            from . import cosign
            adm = _admission(pk)
            try:
                if adm:
                    cosign.vitals_doctor(request.user, adm)
                    return Response(ct.view(adm, request.user))
            except cosign.CosignError:
                pass
        return err or Response(ct.view(adm, request.user))

    def post(self, request, pk):
        adm, err = self.adm_or_403(request, pk)
        if err:
            return err
        who = _user(request)
        if not who:
            return Response({'error': 'Choose a person.'}, status=400)
        job = str(request.data.get('job') or '')
        return _run(lambda: ct.add(request.user, adm, who, job, request.data.get('reason')), adm, request.user, created=True)


class CareTeamCandidatesView(_Base):
    def get(self, request):
        # for choosing members of one admission's team: only someone who may see that team gets the list
        _adm, err = _gate(request.user, _admission(request.query_params.get('admission') or ''))
        if err:
            return err
        job = str(request.query_params.get('job') or 'CONSULTANT')
        if job not in ct.ELIGIBLE:
            return Response({'error': 'Unknown job.'}, status=400)
        return Response(ct.candidates(job))


class CareTeamEndView(_Base):
    def post(self, request, pk):
        m = CareTeamMember.objects.select_related('admission').filter(id=pk).first()
        _adm, err = _gate(request.user, m.admission if m else None)
        if err:
            return err
        return _run(lambda: ct.end(request.user, pk, request.data.get('reason')), m.admission, request.user)


class PrimaryChangeView(_Base):
    """action 'primary' (IPD Admin, direct) or 'handover' (the current primary, waits for acceptance)."""
    def post(self, request, pk, action):
        adm, err = self.adm_or_403(request, pk)
        if err:
            return err
        who = _user(request)
        if not who:
            return Response({'error': 'Choose the consultant.'}, status=400)
        fn = ct.admin_change_primary if action == 'primary' else ct.start_handover
        return _run(lambda: fn(request.user, adm, who, request.data.get('reason')), adm, request.user)


class PrimaryHandoverDecisionView(_Base):
    def post(self, request, pk, decision):
        c = PrimaryConsultantChange.objects.select_related('admission').filter(id=pk).first()
        _adm, err = _gate(request.user, c.admission if c else None)
        if err:
            return err
        return _run(lambda: ct.decide(request.user, pk, decision, request.data.get('note')), c.admission, request.user)


class MyHandoversView(_Base):
    """Handovers waiting for me to accept (shown to the incoming consultant wherever they are logged in)."""
    permission_classes = [IpdOrIncomingConsultant]

    def get(self, request):
        rows = (PrimaryConsultantChange.objects.filter(status=HandoverStatus.PENDING, to_user=request.user)
                .select_related('admission__patient', 'from_user', 'to_user', 'initiated_by', 'decided_by'))
        return Response([{**ct.change_dict(c), 'admissionId': str(c.admission_id), 'admissionNumber': c.admission.admission_number,
                          'patient': f'{c.admission.patient.first_name} {c.admission.patient.last_name}'.strip(),
                          'ward': c.admission.ward_name} for c in rows])


class MyPatientsView(_Base):
    """GET my patients (doctor-access plan, Phase 2): today's OPD clinic, my surgeries, my inpatients. Doctors (and,
    Phase 6, a doctor's assistant: their doctors' inpatients); only their own patients."""
    permission_classes = [IpdOrDoctorOrAssistant]

    def get(self, request):
        from .my_patients import my_patients
        return Response(my_patients(request.user))


# ---------------------------------------------------------------- Phase 6: entered for a doctor, and the co-sign

class CosignMineView(_Base):
    """GET what waits for my co-sign (round notes and orders entered for me), oldest first; overdue after 24 h."""
    permission_classes = [IpdOrCosigningDoctor]

    def get(self, request):
        from .cosign import queue
        return Response({'items': queue(request.user)})


class CosignDecideView(_Base):
    """POST /ipd/cosign/{round|cpoe}/{id}/{sign|reject} {note}: only the doctor it was entered for."""
    permission_classes = [IpdOrCosigningDoctor]

    def post(self, request, kind, pk, decision):
        from . import cosign
        try:
            cosign.decide(request.user, kind, pk, decision == 'sign', request.data.get('note'))
        except cosign.CosignError as e:
            return Response({'error': str(e)}, status=e.status)
        return Response({'items': cosign.queue(request.user)})


class CosignOverdueView(_Base):
    """GET entries waiting more than 24 hours for any doctor's co-sign (the ward's list; IPD staff)."""
    permission_classes = [IsIpdMember]

    def get(self, request):
        from .cosign import ward_overdue
        return Response({'items': ward_overdue()})
