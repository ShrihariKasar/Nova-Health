from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from .models import HospitalProfile, Department, Bed, Ward, BedStatus, BED_TYPE_TARIFF
from django.db.models import Q
from .serializers import HospitalProfileSerializer, DepartmentSerializer, BedSerializer, WardSerializer
from rest_framework.permissions import BasePermission
from apps.accounts.permissions import HOSPITAL_ADMINS, CanOperateBeds, CanWriteBedMaster, IsHospitalStaff, IsHospitalStaffReadAdminWrite
from core.http_files import content_disposition

class ProfileView(APIView):
    permission_classes = [IsHospitalStaffReadAdminWrite]  # F28: was AllowAny

    def get(self, request):
        profile = HospitalProfile.objects.first()
        if not profile:
            profile = HospitalProfile.objects.create()
        return Response(HospitalProfileSerializer(profile).data)

    def put(self, request):
        profile = HospitalProfile.objects.first()
        if not profile:
            profile = HospitalProfile.objects.create()
        serializer = HospitalProfileSerializer(profile, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

class BedsListView(APIView):
    permission_classes = [CanWriteBedMaster]  # F28 + F44: staff read, named roles write

    def get(self, request):
        qs = Bed.objects.select_related('ward', 'room', 'room__ward', 'room__floor', 'ward__floor').all()

        # Query filters
        status_filter = request.query_params.get('status')
        if status_filter and status_filter.upper() != 'ALL':
            norm_status = status_filter.upper()
            if norm_status in ('CLEANING_REQUIRED', 'INSPECTION', 'DIRTY'):
                norm_status = BedStatus.DIRTY_CLEANING
            elif norm_status == 'BLOCKED':
                norm_status = BedStatus.MAINTENANCE
            qs = qs.filter(status=norm_status)

        ward_filter = request.query_params.get('ward') or request.query_params.get('ward_id')
        if ward_filter:
            qs = qs.filter(
                Q(ward_id=ward_filter) |
                Q(ward__code__iexact=ward_filter) |
                Q(room__ward_id=ward_filter) |
                Q(room__ward__code__iexact=ward_filter)
            )

        bed_type = request.query_params.get('bed_type')
        if bed_type:
            qs = qs.filter(bed_type__iexact=bed_type)

        # Machinery capability filters
        if request.query_params.get('has_ventilator') in ('true', '1', True):
            qs = qs.filter(has_ventilator=True)
        if request.query_params.get('has_multipara_monitor') in ('true', '1', True):
            qs = qs.filter(has_multipara_monitor=True)
        if request.query_params.get('has_piped_o2') in ('true', '1', True):
            qs = qs.filter(has_piped_o2=True)
        if request.query_params.get('has_suction') in ('true', '1', True):
            qs = qs.filter(has_suction=True)
        if request.query_params.get('has_air_mattress') in ('true', '1', True):
            qs = qs.filter(has_air_mattress=True)
        if request.query_params.get('has_electric_fowler') in ('true', '1', True):
            qs = qs.filter(has_electric_fowler=True)

        search = request.query_params.get('search')
        if search:
            search = search.strip()
            qs = qs.filter(
                Q(bed_number__icontains=search) |
                Q(current_patient_name__icontains=search) |
                Q(current_patient_uhid__icontains=search) |
                Q(ward__name__icontains=search) |
                Q(ward__code__icontains=search)
            )

        beds = qs.order_by('bed_number')
        return Response(BedSerializer(beds, many=True).data)

    def post(self, request):
        data = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
        bed_number = data.get('bedNumber') or data.get('bed_number')
        if not bed_number:
            return Response({'error': 'Bed number is required'}, status=status.HTTP_400_BAD_REQUEST)
        if Bed.objects.filter(bed_number=bed_number).exists():
            return Response({'error': f'Bed {bed_number} already exists'}, status=status.HTTP_400_BAD_REQUEST)

        ward_id = data.get('wardId') or data.get('ward_id')
        ward = Ward.objects.filter(id=ward_id).first() if ward_id else None
        if ward:   # same rule as the campus screen's Add beds (decision 10 Nov 2026): never past the ward's planned beds
            from django.db.models import Q
            have = Bed.objects.filter(Q(ward=ward) | Q(room__ward=ward)).count()
            if have >= ward.planned_beds:
                return Response({'error': f'{ward.code} is planned for {ward.planned_beds} beds and has {have}. '
                                          f'Raise planned beds on the ward (Campus Hierarchy → edit the ward) first.'},
                                status=status.HTTP_400_BAD_REQUEST)

        # bed-management Phase 1: a new bed is structure only. Available and empty, priced from Billing's tariff for its
        # type (no typed price); status and equipment are set later by the ward team.
        from apps.billing.models import TariffMaster
        bed_type = str(data.get('bedType') or data.get('bed_type') or 'STANDARD').upper()
        code = BED_TYPE_TARIFF.get(bed_type) or data.get('tariffCode') or data.get('tariff_code') or ''
        tariff = TariffMaster.objects.filter(code=code, is_active=True).first() if code else None
        bed = Bed.objects.create(bed_number=bed_number, bed_type=bed_type, ward=ward, status=BedStatus.AVAILABLE, tariff_code=code,
                                 daily_tariff=tariff.base_price if tariff else 1500, notes=data.get('notes', ''))
        return Response(BedSerializer(bed).data, status=status.HTTP_201_CREATED)


class BedStatusView(APIView):
    """Retired (bed-management Phase 3, 10 Nov 2026): a bed's status and equipment are changed only on the IPD bed status
    board (POST /ipd/bed-status/{id}), which keeps patients' beds safe and audits every change. One path, one set of rules."""
    permission_classes = [CanOperateBeds]

    def patch(self, request, pk):
        return Response({'error': 'Bed status and equipment are changed on the IPD bed status board (IPD → Wards → Bed status).'},
                        status=status.HTTP_410_GONE)


class WardsListView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        qs = Ward.objects.select_related('floor', 'floor__building', 'department').filter(is_active=True)
        building = request.query_params.get('building')
        if building:
            qs = qs.filter(floor__building__code__iexact=building)
        floor = request.query_params.get('floor')
        if floor:
            qs = qs.filter(floor__code__iexact=floor)
        acuity = request.query_params.get('acuity')
        if acuity:
            qs = qs.filter(acuity_level__iexact=acuity)
        return Response(WardSerializer(qs.order_by('code'), many=True, context={'bed_counts': WardSerializer.counts_for_all_wards()}).data)


class DepartmentsListView(APIView):
    permission_classes = [IsHospitalStaff]  # F28: was AllowAny

    def get(self, request):
        deps = Department.objects.all().order_by('name')
        return Response(DepartmentSerializer(deps, many=True).data)


class IsHospitalAdmin(BasePermission):
    """Hospital Admin / Super Admin only (hospital-wide oversight)."""
    message = 'Only a Hospital Admin can see the hospital overview.'

    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and u.is_active and (u.is_superuser or u.role in HOSPITAL_ADMINS))


class AdminOverviewView(APIView):
    """Live hospital-wide figures for the Hospital Admin workspace (read-only)."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from .admin_overview import build
        return Response(build())


def _staff_call(fn, *args, created=False):
    from django.core.exceptions import ObjectDoesNotExist
    from .staff_admin import FINANCE_LOGIN_ROLES, StaffError
    try:
        result = fn(*args)
    except StaffError as e:
        return Response({'error': str(e)}, status=e.status)
    except PermissionError as e:
        return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ObjectDoesNotExist:
        return Response({'error': 'Staff login not found.'}, status=status.HTTP_404_NOT_FOUND)
    if isinstance(result, tuple):  # (staff, temporary password) — the password is shown once and never stored
        staff, temp = result
        reply = {'staff': staff, 'temporaryPassword': temp}
        if temp is None and staff.get('role') in FINANCE_LOGIN_ROLES:   # Batch A Task 7: HR Admin hands it over
            reply['passwordHandover'] = 'HR_ADMIN'
        return Response(reply, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
    return Response({'staff': result})


class StaffListView(APIView):
    """Hospital Admin: staff logins (list, add)."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from .staff_admin import list_staff
        return Response(list_staff())

    def post(self, request):
        from .staff_admin import create
        return _staff_call(create, request.data, request.user, created=True)


class StaffDetailView(APIView):
    permission_classes = [IsHospitalAdmin]

    def patch(self, request, pk):
        from .staff_admin import update
        return _staff_call(update, pk, request.data, request.user)


class StaffActionView(APIView):
    """deactivate · reactivate · reset-password · assign · end-assignment"""
    permission_classes = [IsHospitalAdmin]

    def post(self, request, pk, action):
        from . import staff_admin as sa
        reason = request.data.get('reason', '')
        if action == 'deactivate':
            return _staff_call(sa.set_active, pk, False, reason, request.user)
        if action == 'reactivate':
            return _staff_call(sa.set_active, pk, True, reason, request.user)
        if action == 'reset-password':
            return _staff_call(sa.reset_password, pk, reason, request.user)
        if action == 'assign':
            return _staff_call(sa.assign_department, pk, str(request.data.get('department', '')), reason, request.user,
                               request.data.get('job') or None)
        if action == 'set-job':
            return _staff_call(sa.set_department_job, pk, str(request.data.get('department', '')), request.data.get('job'),
                               reason, request.user)
        if action == 'end-assignment':
            return _staff_call(sa.end_department, pk, str(request.data.get('department', '')), reason, request.user)
        if action == 'link-doctor':      # 20 Nov 2026: Doctor Assistant -> the doctors they work for
            return _staff_call(sa.link_doctor, pk, str(request.data.get('doctor', '')), reason, request.user)
        if action == 'end-doctor-link':
            return _staff_call(sa.end_doctor_link, pk, str(request.data.get('doctor', '')), reason, request.user)
        return Response({'error': f'Unknown action {action}.'}, status=status.HTTP_404_NOT_FOUND)


class ApprovalsInboxView(APIView):
    """Hospital Admin approvals inbox: every open request across departments (GET) and the decision (POST), each
    through that department's own service and rules (organization/approvals.py)."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from .approvals import inbox
        return Response(inbox(request.user))

    def post(self, request):
        from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
        from .approvals import decide
        d = request.data
        if not isinstance(d.get('approve'), bool):   # gap §30.11 HA2: never read "false" or a missing answer as a decision
            return Response({'error': 'Say approve or reject (true or false).'}, status=400)
        try:
            out = decide(request.user, d.get('kind'), d.get('id'), d.get('approve'), d.get('note') or '',
                         department_code=d.get('department_code'), role=d.get('role'), license_number=d.get('license_number'))
        except PermissionError as e:
            return Response({'error': str(e)}, status=403)
        except ObjectDoesNotExist:
            return Response({'error': 'That request no longer exists.'}, status=404)
        except (ValueError, DjangoValidationError) as e:
            msg = e.messages[0] if hasattr(e, 'messages') else str(e)
            return Response({'error': msg}, status=400)
        return Response({'ok': True, **out})


class DepartmentsAdminView(APIView):
    """Hospital Admin · Departments (phase 3): GET the list with admins, staff, today's duty and requests waiting;
    POST {action: create | update | deactivate | reactivate | set-admin | end-admin, ...}. Audited."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from .departments_admin import listing
        return Response(listing(request.user))

    def post(self, request):
        from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
        from . import departments_admin as D
        d, u, act = request.data, request.user, request.data.get('action')
        try:
            if act == 'create':
                dept = D.create(u, d)
            elif act == 'update':
                dept = D.update(u, d.get('id'), d)
            elif act in ('deactivate', 'reactivate'):
                dept = D.set_active(u, d.get('id'), act == 'reactivate', d.get('reason') or '')
            elif act == 'set-admin':
                D.set_admin(u, d.get('id'), d.get('user_id'), d.get('reason') or '')
                dept = Department.objects.get(id=d.get('id'))
            elif act == 'end-admin':
                D.end_admin(u, d.get('id'), d.get('user_id'), d.get('reason') or '')
                dept = Department.objects.get(id=d.get('id'))
            else:
                return Response({'error': 'Unknown action.'}, status=400)
        except PermissionError as e:
            return Response({'error': str(e)}, status=403)
        except ObjectDoesNotExist:
            return Response({'error': 'That department or person no longer exists.'}, status=404)
        except (ValueError, DjangoValidationError) as e:
            return Response({'error': e.messages[0] if hasattr(e, 'messages') else str(e)}, status=400)
        return Response(D.row(dept))


class StaffBoardView(APIView):
    """Hospital Admin · Staff board (phase 4): every department's staff, today's duty, leave and credentials (read-only)."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from .staff_board import board
        return Response(board())


class LimitsRegisterView(APIView):
    """Approval limits register (phase 5): GET every money limit with its approval state; POST
    {action: propose | approve | reject | withdraw}. Who may propose or approve: organization/authority.py."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from . import authority
        from .limits import register
        if not (authority.holds(request.user, 'propose_financial_limit') or authority.holds(request.user, 'approve_financial_limit')):
            return Response({'error': 'Only hospital management or Finance sees the approval limits register.'}, status=403)
        out = register(request.user)
        out['authorities'] = authority.listing()
        return Response(out)

    def post(self, request):
        from django.core.exceptions import ObjectDoesNotExist
        from . import limits as L
        d, u, act = request.data, request.user, request.data.get('action')
        try:
            if act == 'propose':
                L.propose(u, d.get('source'), d.get('key'), d.get('value'), d.get('reason') or '')
            elif act in ('approve', 'reject'):
                L.decide(u, d.get('id'), act == 'approve', d.get('note') or '', d.get('consulted_with') or '')
            elif act == 'withdraw':
                L.withdraw(u, d.get('id'))
            else:
                return Response({'error': 'Unknown action.'}, status=400)
        except PermissionError as e:
            return Response({'error': str(e)}, status=403)
        except ObjectDoesNotExist:
            return Response({'error': 'That proposal no longer exists.'}, status=404)
        except ValueError as e:
            return Response({'error': str(e)}, status=400)
        return Response(L.register(u))


class AuditTrailView(APIView):
    """Hospital Admin · Audit trail (phase 6): GET search over every audit log (?from&to&department&actor&q&sensitive&source),
    ?integrity=1 adds the hash-chain checks, ?export=csv downloads (the export itself is audited). Read-only."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from django.http import HttpResponse
        from . import audit_search as A
        p = request.query_params
        try:
            if p.get('export') == 'csv':
                body, data = A.export_csv(p, request.user)
                resp = HttpResponse(body, content_type='text/csv; charset=utf-8')
                resp['Content-Disposition'] = content_disposition(f'audit-{data["from"]}-to-{data["to"]}.csv')
                return resp
            out = A.search(p)
        except ValueError as e:
            return Response({'error': str(e)}, status=400)
        if p.get('integrity'):
            out['integrity'] = A.integrity()
        return Response(out)


class CampusView(APIView):
    """Hospital Admin · Campus structure (phase 7): GET the building → floor → ward / room tree with beds; POST
    {action: building | floor | ward | room | add-beds | place-bed | deactivate | reactivate | import, ...}. Physical
    structure only: inpatient operations wait for the IPD department."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from .campus import tree
        return Response(tree())

    def post(self, request):
        from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
        from . import campus as C
        d, u, act = request.data, request.user, request.data.get('action')
        try:
            if act == 'building':
                C.save_building(u, d, d.get('id'))
            elif act == 'floor':
                C.save_floor(u, d, d.get('id'))
            elif act == 'ward':
                C.save_ward(u, d, d.get('id'))
            elif act == 'room':
                C.save_room(u, d, d.get('id'))
            elif act == 'add-beds':
                C.add_beds(u, d.get('ward_id'), d.get('count'), d.get('room_id'), d.get('bed_type'))
            elif act == 'remove-bed':
                C.remove_bed(u, d.get('bed_id'), d.get('reason') or '')
            elif act == 'ward-setup':
                C.add_ward(u, d)
            elif act == 'provision':
                made = C.provision(u, d)
                return Response({**C.tree(), 'provisioned': made})
            elif act == 'place-bed':
                C.place_bed(u, d.get('bed_id'), d.get('ward_id'), d.get('room_id'))
            elif act in ('deactivate', 'reactivate'):
                C.set_active(u, d.get('kind'), d.get('id'), act == 'reactivate', d.get('reason') or '')
            elif act == 'import':
                imported = C.import_browser(u, d.get('buildings') or [])
                return Response({**C.tree(), 'imported': imported})
            else:
                return Response({'error': 'Unknown action.'}, status=400)
        except PermissionError as e:
            return Response({'error': str(e)}, status=403)
        except ObjectDoesNotExist:
            return Response({'error': 'That building, floor, ward, room or bed no longer exists (or is inactive).'}, status=404)
        except (ValueError, DjangoValidationError) as e:
            return Response({'error': e.messages[0] if hasattr(e, 'messages') else str(e)}, status=400)
        return Response(C.tree())


class HospitalFinanceView(APIView):
    """Hospital Admin · Finance summary (phase 8, read-only): ?month=YYYY-MM."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from .hospital_reports import finance
        try:
            return Response(finance(request.query_params.get('month')))
        except ValueError as e:
            return Response({'error': str(e)}, status=400)


class MonthlyReportView(APIView):
    """Hospital Admin · Monthly report across departments (phase 8, read-only): ?month=YYYY-MM, &export=csv (audited)."""
    permission_classes = [IsHospitalAdmin]

    def get(self, request):
        from django.http import HttpResponse
        from .hospital_reports import monthly, monthly_csv
        p = request.query_params
        try:
            if p.get('export') == 'csv':
                body, data = monthly_csv(p.get('month'), request.user)
                resp = HttpResponse(body, content_type='text/csv; charset=utf-8')
                from .hospital_reports import file_code
                resp['Content-Disposition'] = content_disposition(f'{file_code()}-{data["month"]}.csv')
                return resp
            return Response(monthly(p.get('month')))
        except ValueError as e:
            return Response({'error': str(e)}, status=400)


class AccessRequestsView(APIView):
    """Posting requests (doctor-access Phase 5, organization/access_requests.py).
    GET ?status=PENDING: HR and the Hospital Admin see all, a department admin their own department's.
    POST {kind, userId, department, job?, effectiveFrom?, reason}: HR raises (a department admin: a new posting in their
    own department). The Hospital Admin decides in the approvals inbox."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from . import access_requests as ar
        try:
            return Response({'requests': ar.listing(request.user, request.query_params.get('status')),
                             'options': ar.form_options(request.user)})
        except ar.RequestError as e:
            return Response({'error': str(e)}, status=e.status)

    def post(self, request):
        from . import access_requests as ar
        try:
            return Response(ar.row(ar.raise_request(request.user, request.data)), status=status.HTTP_201_CREATED)
        except ar.RequestError as e:
            return Response({'error': str(e)}, status=e.status)


class AccessRequestWithdrawView(APIView):
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from . import access_requests as ar
        try:
            return Response(ar.row(ar.withdraw(request.user, pk)))
        except ar.RequestError as e:
            return Response({'error': str(e)}, status=e.status)
        except ar.StaffAccessRequest.DoesNotExist:
            return Response({'error': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
