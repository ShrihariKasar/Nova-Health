from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from django.db.models import Q
from .models import Patient
from .serializers import PatientSerializer
from apps.accounts.permissions import IsHospitalStaff

class PatientListCreateView(APIView):
    permission_classes = [IsHospitalStaff]  # F28: was AllowAny

    def get(self, request):
        query = (request.query_params.get('q') or request.query_params.get('search') or '').strip()
        uhid = request.query_params.get('uhid', '').strip()
        phone = request.query_params.get('phone', '').strip()

        qs = Patient.objects.filter(is_deleted=False)

        if uhid:
            qs = qs.filter(uhid__icontains=uhid)
        elif phone:
            qs = qs.filter(phone_number__icontains=phone)
        elif query:
            for part in query.split():
                qs = qs.filter(
                    Q(uhid__icontains=part) |
                    Q(first_name__icontains=part) |
                    Q(last_name__icontains=part) |
                    Q(phone_number__icontains=part)
                )

        serializer = PatientSerializer(qs[:30], many=True)
        return Response(serializer.data)

    def post(self, request):
        uhid = request.data.get('uhid')
        if uhid:
            existing = Patient.objects.filter(uhid=uhid).first()
            if existing:
                serializer = PatientSerializer(existing, data=request.data, partial=True)
                if serializer.is_valid():
                    patient = serializer.save()
                    return Response(PatientSerializer(patient).data, status=status.HTTP_200_OK)
                return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        serializer = PatientSerializer(data=request.data)
        if serializer.is_valid():
            patient = serializer.save()
            return Response(PatientSerializer(patient).data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class PatientsOnMobileView(APIView):
    """GET /patients/mobile/?phone= — who uses this mobile (family mobile, 18 Dec 2026): {limit, count, patients}. The
    limit and the count come from the server (family.py), so the front desk keeps no copy of either. Read only."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .family import FAMILY_MAX, last_ten, patients_on_mobile
        phone = request.query_params.get('phone', '')
        if not last_ten(phone):
            return Response({'error': 'Enter a 10-digit mobile number.'}, status=status.HTTP_400_BAD_REQUEST)
        rows = patients_on_mobile(phone)
        return Response({'limit': FAMILY_MAX, 'count': len(rows), 'patients': PatientSerializer(rows, many=True).data})


def _by_id_or_uhid(pk):
    """The patient for a record id or a UHID, or None (18 Dec 2026). A UHID such as UHID-202612-00001 is not a UUID, so
    the id is compared only when the value is one; before, every UHID was refused with "… is not a valid UUID"."""
    import uuid
    try:
        match = Q(id=uuid.UUID(str(pk))) | Q(uhid=pk)
    except ValueError:
        match = Q(uhid=pk)
    return Patient.objects.filter(match, is_deleted=False).first()


class PatientDetailView(APIView):
    permission_classes = [IsHospitalStaff]  # F28: was AllowAny

    def get(self, request, pk):
        patient = _by_id_or_uhid(pk)
        if patient is None:
            return Response({'error': 'Patient not found'}, status=status.HTTP_404_NOT_FOUND)
        return Response(PatientSerializer(patient).data)

    def put(self, request, pk):
        patient = _by_id_or_uhid(pk)
        if patient is None:
            return Response({'error': 'Patient not found'}, status=status.HTTP_404_NOT_FOUND)

        serializer = PatientSerializer(patient, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
