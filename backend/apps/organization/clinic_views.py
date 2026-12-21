"""Template departments (clinics.py): the department workspace, its services and Billing's price approvals, and the
login-screen cards."""
from django.conf import settings
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import clinics


def _run(fn, created=False):
    try:
        return Response(fn(), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
    except PermissionError as e:
        return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class ClinicView(APIView):
    """GET /clinics/{code}: the department workspace (staff, today's patients, services) · PATCH: Hospital Admin only."""
    permission_classes = [IsAuthenticated]

    def get(self, request, code):
        return _run(lambda: clinics.state(request.user, code))

    def patch(self, request, code):
        return _run(lambda: (clinics.update(request.user, code, request.data), clinics.state(request.user, code))[1])


class ClinicActionView(APIView):
    """POST /clinics/{code}/services {code?, name, price} (proposed, waits for Billing) ·
    POST /clinics/{code}/charge {visitId, serviceId, qty} (an approved service to today's visit)."""
    permission_classes = [IsAuthenticated]

    def post(self, request, code, action):
        if action == 'services':
            return _run(lambda: clinics.service_dict(clinics.propose_service(request.user, code, request.data)), created=True)
        if action == 'rooms':   # Phase 7 (G2): seat a doctor in one of the department's campus rooms
            return _run(lambda: clinics.seat_doctor(request.user, code, request.data))
        return _run(lambda: clinics.charge_service(request.user, code, request.data), created=True)


class ClinicServicesView(APIView):
    """GET /clinic-services?status=PENDING: Billing's list of department prices to approve ·
    POST /clinic-services/{id}/decide {approve, price?, note}."""
    permission_classes = [IsAuthenticated]

    def get(self, request, pk=None):
        from apps.accounts.models import RoleType
        if request.user.role not in clinics.SERVICE_DECIDERS + (RoleType.HOSPITAL_ADMIN,):
            return Response({'error': 'Department prices are approved by Billing.'}, status=status.HTTP_403_FORBIDDEN)
        return Response({'services': clinics.services(request.query_params.get('status'))})

    def post(self, request, pk=None):
        return _run(lambda: clinics.service_dict(clinics.decide_service(request.user, pk, request.data)))


class LoginDepartmentsView(APIView):
    """GET /login-departments: the template departments shown on the login screen (staff only on demo builds)."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        from apps.onboarding.brand import show_demo_logins   # Job 3: per hospital
        show = settings.DEBUG or show_demo_logins()
        return Response({'departments': clinics.login_cards(show_staff=show), 'staff': clinics.login_staff() if show else {}})
