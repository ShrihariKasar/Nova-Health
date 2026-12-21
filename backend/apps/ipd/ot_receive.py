"""The ward receives a patient the OT still shows in recovery (decision 9 Nov 2026).

GET  /ipd/admissions/{pk}/receive-from-ot  the cases of this stay still "in recovery" in the OT
POST /ipd/admissions/{pk}/receive-from-ot  {surgeryId, note}: the ward nurse receives the patient (ot.recovery.ward_receive)
"""
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import IsIpdMember


def _row(s):
    surgeon = s.primary_surgeon.user.get_full_name() if s.primary_surgeon and s.primary_surgeon.user else ''
    return {'surgeryId': str(s.id), 'bookingNumber': s.booking_number, 'procedure': s.procedure_name, 'surgeon': surgeon,
            'inRecoverySince': s.updated_at.isoformat() if s.updated_at else None}


class ReceiveFromOtView(APIView):
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        from apps.ot.recovery import in_recovery_for_admission
        from .models import InpatientAdmission
        a = InpatientAdmission.objects.filter(pk=pk).first()
        if not a:
            return Response({'error': 'Admission not found.'}, status=404)
        return Response({'cases': [_row(s) for s in in_recovery_for_admission(a)]})

    def post(self, request, pk):
        from apps.ot.recovery import ward_receive
        from apps.ot.services import OtDenied, OtError
        sid = request.data.get('surgeryId')
        from apps.ot.models import SurgeryBooking
        if not sid or not SurgeryBooking.objects.filter(pk=sid, admission_id=pk).exists():
            return Response({'error': 'That surgery is not part of this stay.'}, status=400)
        try:
            s = ward_receive(request.user, sid, request.data)
        except OtDenied as e:
            return Response({'error': str(e)}, status=403)
        except OtError as e:
            return Response({'error': str(e)}, status=400)
        return Response({'bookingNumber': s.booking_number, 'status': s.status})
