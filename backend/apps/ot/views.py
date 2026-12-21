from rest_framework import status
from rest_framework.permissions import BasePermission
from rest_framework.views import APIView
from rest_framework.response import Response
from django.utils.dateparse import parse_date
from .models import SurgeryBooking
from . import charges, links, masters, preop, recovery, reports, services, theatre
from .permissions import IsOtMember, OtMasters, is_ot_member


def _act(fn, created=False):
    try:
        return Response(fn(), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
    except services.OtDenied as e:
        return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
    except services.OtError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class OtOrWard(BasePermission):
    """The OT team reads everything; IPD members read their patient's surgeries (?admissionId=) and request surgery."""
    message = 'OT records are for the OT team (Surgery department).'

    def has_permission(self, request, view):
        if request.method == 'POST':
            from apps.ipd.permissions import is_ipd_member
            from .permissions import is_surgical_clinic_doctor
            return is_ot_member(request.user) or is_ipd_member(request.user) or is_surgical_clinic_doctor(request.user)
        return services.can_read(request.user, request.query_params.get('admissionId'))


class SurgeryListCreateView(APIView):
    """GET ?status= &admissionId= · POST a request from an admission {admissionId, procedureId, urgency, surgeonId,
    anaesthesiaType, bloodRequired, preOpDiagnosis} (Phase 2)."""
    permission_classes = [OtOrWard]

    def get(self, request):
        return Response(services.surgeries(request.query_params.get('status'), request.query_params.get('admissionId')))

    def post(self, request):
        return _act(lambda: services.surgery_dict(services.request_surgery(request.user, request.data)), created=True)


class SurgeryDetailView(APIView):
    permission_classes = [IsOtMember]

    def get(self, request, pk):
        return _act(lambda: services.surgery_detail(pk))


class SurgeryStatusView(APIView):
    """Kept so old callers get a clear answer: status changes go through the workflow actions only (spec §2.1)."""
    permission_classes = [IsOtMember]

    def patch(self, request, pk):
        return Response({'error': 'Status is changed only by the workflow actions (schedule, reschedule, cancel, receive, abandon, start, recovery, handover, close).'},
                        status=status.HTTP_400_BAD_REQUEST)


class SurgeryActionView(APIView):
    """POST /surgeries/{id}/schedule {theatreId, start, end?, anaesthetistId?} · /reschedule {... , reason} · /cancel {reason}."""
    permission_classes = [IsOtMember]
    billing_may_act = True
    actions = {'schedule': services.schedule, 'reschedule': services.reschedule, 'cancel': services.cancel,
               'receive': services.receive, 'abandon': services.abandon, 'start': theatre.start_surgery,
               'recovery': theatre.to_recovery, 'handover': recovery.to_ward, 'close': recovery.close,
               'accept': links.accept, 'billing': charges.set_billing}

    def post(self, request, pk, action):
        fn = self.actions[action]
        return _act(lambda: services.surgery_dict(fn(request.user, pk, request.data)))


class SurgeryNotesView(APIView):
    permission_classes = [IsOtMember]

    def patch(self, request, pk):
        booking = SurgeryBooking.objects.filter(pk=pk).first()
        if not booking:
            return Response({'error': 'Surgery not found'}, status=status.HTTP_404_NOT_FOUND)
        if 'postOpNotes' in request.data:
            booking.post_op_notes = request.data['postOpNotes']
            booking.save(update_fields=['post_op_notes', 'updated_at'])
        return Response(services.surgery_dict(booking))


class BoardView(APIView):
    """GET ?date=YYYY-MM-DD: the theatre list (theatres with their cases, the request queue, releases in force)."""
    permission_classes = [IsOtMember]

    def get(self, request):
        day = parse_date(request.query_params.get('date') or '') if request.query_params.get('date') else None
        return Response(services.board(day))


class StaffView(APIView):
    """GET the surgeons and anaesthetists to choose from (the ward needs the surgeons to request surgery)."""
    permission_classes = [OtMasters]
    ipd_may_read = True

    def get(self, request):
        return Response(services.staff())


class TheatreReleaseView(APIView):
    """POST /theatres/{id}/releases {start, end, reason} (D1) · DELETE /releases/{id} ends it early."""
    permission_classes = [IsOtMember]

    def post(self, request, pk):
        return _act(lambda: services.release_dict(services.release_theatre(request.user, pk, request.data)), created=True)

    def delete(self, request, pk):
        return _act(lambda: services.release_dict(services.revoke_release(request.user, pk)))


# ---------------------------------------------------------------- Phase 1 masters (theatres, procedure catalogue)

def _run(fn, created=False):
    try:
        return Response(fn(), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
    except masters.MasterError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class TheatresView(APIView):
    """GET the theatres · POST {code, name, emergencyReserved, isActive, notes} (OT Manager / Surgery admin)."""
    permission_classes = [OtMasters]

    def get(self, request):
        return Response(masters.theatres())

    def post(self, request):
        return _run(lambda: masters.theatre_dict(masters.save_theatre(request.user, request.data)), created=True)


class TheatreDetailView(APIView):
    permission_classes = [OtMasters]

    def patch(self, request, pk):
        return _run(lambda: masters.theatre_dict(masters.save_theatre(request.user, request.data, pk)))


class ProceduresView(APIView):
    """GET the procedure catalogue (?active=1) · POST a procedure (its price then belongs to Billing)."""
    permission_classes = [OtMasters]
    ipd_may_read = True          # the ward reads the catalogue to request surgery

    def get(self, request):
        return Response(masters.procedures(active_only=request.query_params.get('active') in ('1', 'true')))

    def post(self, request):
        return _run(lambda: masters.procedure_dict(masters.save_procedure(request.user, request.data)), created=True)


class ProcedureDetailView(APIView):
    permission_classes = [OtMasters]

    def patch(self, request, pk):
        return _run(lambda: masters.procedure_dict(masters.save_procedure(request.user, request.data, pk)))


# ---------------------------------------------------------------- Phase 3 pre-op checklist (D4, D6)

class PreOpAccess(BasePermission):
    message = 'The pre-op checklist is for the OT team and the ward.'

    def has_permission(self, request, view):
        return preop.can_access(request.user)


class PreOpView(APIView):
    """GET /surgeries/{id}/preop: the checklist (current values, history, what is missing, system checks) ·
    POST /surgeries/{id}/preop/{item}: record one item (by the role spec §6.1 names)."""
    permission_classes = [PreOpAccess]

    def get(self, request, pk, item=None):
        return _act(lambda: preop.checklist(services._get(pk, lock=False)))

    def post(self, request, pk, item=None):
        def run():
            preop.record(request.user, pk, item, request.data)
            return preop.checklist(services._get(pk, lock=False))
        return _act(run, created=True)


class ConsentReviewView(APIView):
    """GET /consent-reviews: D4 emergency consent exceptions not yet reviewed · POST /consent-reviews/{id} {note}."""
    permission_classes = [IsOtMember]

    def get(self, request, pk=None):
        return Response(preop.reviews())

    def post(self, request, pk=None):
        return _act(lambda: preop.record_dict(preop.review(request.user, pk, request.data)))


# ---------------------------------------------------------------- Phase 4 in theatre (case card)

class IntraOpView(APIView):
    """GET /surgeries/{id}/intraop: the case card · POST /surgeries/{id}/intraop/{kind}: one entry (WHO step, time
    stamp, count, X-ray, drug, vitals, consumable, implant) · POST /intraop/{entryId}/void {reason}."""
    permission_classes = [IsOtMember]

    def get(self, request, pk, kind=None):
        return _act(lambda: theatre.card(services._get(pk, lock=False)))

    def post(self, request, pk, kind=None):
        def run():
            if kind is None:
                s = theatre.void(request.user, pk, request.data)
            else:
                s = theatre.record(request.user, pk, kind, request.data).surgery
            return theatre.card(services._get(s.id, lock=False))
        return _act(run, created=kind is not None)


# ---------------------------------------------------------------- Phase 7 OT store

class OtStoreView(APIView):
    """GET /store: items in the OT store now (consumables and implants the nurse picks; picking takes them from stock)."""
    permission_classes = [IsOtMember]

    def get(self, request):
        return Response(charges.store_items())


# ---------------------------------------------------------------- Phase 8 command view and reports

class OtReportView(APIView):
    """GET /reports/command?from=&to= (utilisation, on-time start, cancellations, safety, emergencies, notes, charges) ·
    GET /reports/register?date= (the daily OT register). OT in-charge / OT Manager; Hospital Admin reads."""
    permission_classes = [IsOtMember]

    def get(self, request, report):
        fn = {'command': reports.command, 'register': reports.register}[report]
        return _act(lambda: fn(request.user, request.query_params))
