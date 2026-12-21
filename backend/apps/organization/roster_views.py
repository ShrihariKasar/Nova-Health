"""Staff & roster endpoints (shared by department admins). Read: the department's manager or its own staff. Changes:
the department's manager only, checked in roster.py; refusals come back as clear errors."""
from django.core.exceptions import ObjectDoesNotExist
from apps.accounts.permissions import IsHospitalStaff
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import roster as R


def _call(fn, *a, **kw):
    try:
        return fn(*a, **kw), None
    except PermissionError as e:
        return None, Response({'detail': str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ObjectDoesNotExist:
        return None, Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    except ValueError as e:
        return None, Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterOverviewView(APIView):
    """GET ?department=BILLING&week=YYYY-MM-DD: staff, credentials, the week's roster, coverage gaps, requests."""
    permission_classes = [IsHospitalStaff]   # staff only: a patient login is refused at the door

    def get(self, request):
        code = (request.query_params.get('department') or '').upper()
        if code not in R.DEPARTMENTS:
            return Response({'detail': 'Choose a department with a staff roster.'}, status=status.HTTP_400_BAD_REQUEST)
        if not (R.can_manage(request.user, code) or any(s.id == request.user.id for s in R.staff_of(code))):
            return Response({'detail': 'Only this department\'s staff and admin see its roster.'}, status=status.HTTP_403_FORBIDDEN)
        data, err = _call(R.overview, code, request.query_params.get('week'))
        if err:
            return err
        data['can_manage'] = R.can_manage(request.user, code)
        data['me'] = str(request.user.id)
        return Response(data)


class RosterActionView(APIView):
    """POST roster/<action>: shift {department, staff_id, day, shift} · publish {department, week} · copy {department, week}
    · request {department, staff_id, kind, start, end, reason, swap_with} · decide {id, approve, note}
    · credential {department, staff_id, kind, number, expires_on} · end-credential {department, id}"""
    permission_classes = [IsHospitalStaff]   # staff only: a patient login is refused at the door

    def post(self, request, action):
        d, u = request.data, request.user
        code = (d.get('department') or '').upper()
        if action == 'shift':
            out, err = _call(R.set_shift, u, code, d.get('staff_id'), d.get('day'), d.get('shift'))
        elif action == 'publish':
            out, err = _call(R.publish, u, code, d.get('week'))
            if not err:
                return Response({'ok': True, 'gaps': out[1]})
        elif action == 'copy':
            out, err = _call(R.copy_previous, u, code, d.get('week'))
        elif action == 'request':
            out, err = _call(R.raise_request, u, code, d.get('staff_id'), d.get('kind'), d.get('start'), d.get('end'), d.get('reason', ''), d.get('swap_with'))
        elif action == 'decide':
            out, err = _call(R.decide_request, u, d.get('id'), bool(d.get('approve')), d.get('note', ''))
        elif action == 'credential':
            out, err = _call(R.set_credential, u, code, d.get('staff_id'), d.get('kind'), d.get('number', ''), d.get('expires_on'))
        elif action == 'profile':
            out, err = _call(R.update_profile, u, code, d.get('staff_id'), d.get('fields') or {})
        elif action == 'add-staff':
            out, err = _call(R.add_staff, u, code, d.get('staff_id'), d.get('fields') or {})
            if not err and getattr(out, 'posting_requested', False):   # doctor-access Phase 5: sent for approval
                return Response({'ok': True, 'requested': True})
        elif action == 'remove-staff':
            out, err = _call(R.remove_staff, u, code, d.get('staff_id'), d.get('reason', ''))
        elif action == 'joining':
            out, err = _call(R.raise_joining, u, code, d)
        elif action == 'joining-withdraw':
            out, err = _call(R.withdraw_joining, u, d.get('id'))
        elif action == 'end-credential':
            out, err = _call(R.end_credential, u, code, d.get('id'))
        else:
            return Response({'detail': 'Unknown action.'}, status=status.HTTP_400_BAD_REQUEST)
        return err or Response({'ok': True})


class RosterCandidatesView(APIView):
    """GET ?department=: active hospital staff not yet in the department (the department's manager only)."""
    permission_classes = [IsHospitalStaff]   # staff only: a patient login is refused at the door

    def get(self, request):
        code = (request.query_params.get('department') or '').upper()
        if not R.can_manage(request.user, code):
            return Response({'detail': 'Only the department admin adds staff.'}, status=status.HTTP_403_FORBIDDEN)
        out, err = _call(R.candidates, code)
        return err or Response(out)


class JoiningRequestsView(APIView):
    """Hospital Admin: GET every joining request (?status=PENDING); POST {id, approve, note} decides one. On approval
    the response carries the new login's temporary password, once."""
    permission_classes = [IsHospitalStaff]   # staff only: a patient login is refused at the door

    def get(self, request):
        from .models import StaffJoiningRequest
        if not R._is_hospital_admin(request.user):
            return Response({'detail': 'Hospital Admin only.'}, status=status.HTTP_403_FORBIDDEN)
        qs = StaffJoiningRequest.objects.select_related('department', 'raised_by', 'decided_by')
        if request.query_params.get('status'):
            qs = qs.filter(status=request.query_params['status'])
        return Response([R.joining_row(j) for j in qs[:300]])

    def post(self, request):
        d = request.data
        out, err = _call(R.decide_joining, request.user, d.get('id'), bool(d.get('approve')), d.get('note', ''),
                         department_code=d.get('department_code'), role=d.get('role'), license_number=d.get('license_number'))
        if err:
            return err
        j, temp = out
        reply = {**R.joining_row(j), 'temporary_password': temp}
        from .staff_admin import FINANCE_LOGIN_ROLES
        if temp is None and j.role in FINANCE_LOGIN_ROLES and bool(d.get('approve')):   # Batch A Task 7
            reply['passwordHandover'] = 'HR_ADMIN'
        return Response(reply)
