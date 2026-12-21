from rest_framework import status

from apps.organization.staff_admin import FINANCE_LOGIN_ROLES
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsHospitalStaff
from . import services
from .models import HrAuthorityGrant, WorkerRecord


def _run(fn):
    try:
        return fn()
    except (WorkerRecord.DoesNotExist, HrAuthorityGrant.DoesNotExist):
        raise NotFound('Not found.')
    except PermissionError as e:
        raise PermissionDenied(str(e))
    except ValueError as e:
        raise ValidationError({'detail': str(e)})


def _required(d, key, message):
    """A value the person must choose; never assumed (gap §30.10)."""
    v = d.get(key)
    if v in (None, ''):
        raise ValidationError({key: message})
    return v


def _decision(v, key='approved'):
    """An explicit yes / no; a missing or non-boolean decision is refused, never read as approval or rejection
    (gap §30.10 H7)."""
    if not isinstance(v, bool):
        raise ValidationError({key: 'Choose approve or reject.'})
    return v


class OverviewView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.overview(request.user)))


class WorkersView(APIView):
    """GET the directory (?q=&status=&engagement=&department=&login=yes|no); POST a worker without a login."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        q = request.query_params
        return Response(_run(lambda: services.directory(request.user, q.get('q', ''), q.get('status', ''), q.get('engagement', ''),
                                                        q.get('department', ''), q.get('login', ''))))

    def post(self, request):
        w = _run(lambda: services.create_worker(request.user, request.data))
        return Response(_run(lambda: services.get_worker(request.user, w.id)), status=status.HTTP_201_CREATED)


class WorkerDetailView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request, pk):
        return Response(_run(lambda: services.get_worker(request.user, pk)))

    def put(self, request, pk):
        _run(lambda: services.update_general(request.user, pk, request.data))
        return Response(_run(lambda: services.get_worker(request.user, pk)))


class WorkerActionView(APIView):
    """POST confirm · link-login {userId}."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk, action):
        fns = {'confirm': lambda: services.confirm(request.user, pk),
               'link-login': lambda: services.link_login(request.user, pk, request.data.get('userId'))}
        if action not in fns:
            raise NotFound('Unknown action.')
        _run(fns[action])
        return Response(_run(lambda: services.get_worker(request.user, pk)))


class IdentityView(APIView):
    """Restricted: identity details (every read is audited)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, pk):
        return Response(_run(lambda: services.identity(request.user, pk)))

    def put(self, request, pk):
        return Response(_run(lambda: services.set_identity(request.user, pk, request.data)))


class BankView(APIView):
    """Restricted: bank details (every read is audited)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, pk):
        return Response(_run(lambda: services.bank(request.user, pk)))

    def put(self, request, pk):
        return Response(_run(lambda: services.set_bank(request.user, pk, request.data)))


class AuthorityView(APIView):
    """GET holders and grants; POST {action: grant {userId, capabilities, reason, interim} | end {grantId, reason} | handover {userId}}."""
    permission_classes = [IsHospitalStaff]   # staff only: a patient login is refused at the door

    def get(self, request):
        return Response(_run(lambda: services.authority(request.user)))

    def post(self, request):
        d, u = request.data, request.user
        fns = {'grant': lambda: services.grant(u, d.get('userId'), d.get('capabilities'), d.get('reason', ''), bool(d.get('interim'))),
               'end': lambda: services.end_grant(u, d.get('grantId'), d.get('reason', '')),
               'handover': lambda: services.handover(u, d.get('userId'))}
        if d.get('action') not in fns:
            raise ValidationError({'detail': 'Unknown action.'})
        _run(fns[d['action']])
        return Response(_run(lambda: services.authority(u)))


class LoginsView(APIView):
    """Staff logins to link or to grant to (HR only)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from . import access
        if not (access.holds(request.user, 'hr.view_general') or services.is_super(request.user)):
            raise PermissionDenied('Only HR searches staff logins here.')
        return Response(services.staff_logins(request.query_params.get('q', '')))


class MissingView(APIView):
    """Staff logins without a worker record (the drift check)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from . import access
        if not access.holds(request.user, 'hr.view_general'):
            raise PermissionDenied('Only HR sees this list.')
        return Response(services.logins_without_worker())


# ---------------------------------------------------------------- Phase 2 Views (hr-plan §11)

class WorkerDocumentsView(APIView):
    """Worker documents: GET lists, POST (multipart: file, kind, note) uploads."""
    permission_classes = [IsHospitalStaff]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request, pk):
        return Response(_run(lambda: services.list_worker_documents(request.user, pk)))

    def post(self, request, pk):
        upload = request.FILES.get('file')
        if not upload:
            raise ValidationError({'detail': 'Choose a file to upload.'})
        d = request.data
        from apps.documents import services as doc_services
        f = _run(lambda: services.upload_worker_document(request.user, pk, upload, kind=d.get('kind', 'DOCUMENT'),
                                                         note=d.get('note', ''), replaces=d.get('replaces') or None))
        return Response(doc_services.as_dict(f), status=status.HTTP_201_CREATED)


class WorkerDocumentWithdrawView(APIView):
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from apps.documents import services as doc_services
        f = _run(lambda: services.withdraw_worker_document(request.user, pk, request.data.get('reason', '')))
        return Response(doc_services.as_dict(f))


class WorkerOnboardingView(APIView):
    """GET checklist & progress; POST initiate onboarding."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, pk):
        return Response(_run(lambda: services.get_onboarding(request.user, pk)))

    def post(self, request, pk):
        _run(lambda: services.initiate_onboarding(request.user, pk))
        return Response(_run(lambda: services.get_onboarding(request.user, pk)))


class OnboardingTaskView(APIView):
    """PUT / POST update status, notes, documentRef."""
    permission_classes = [IsHospitalStaff]

    def put(self, request, pk):
        t = _run(lambda: services.update_onboarding_task(request.user, pk, request.data))
        return Response({'id': str(t.id), 'status': t.status, 'notes': t.notes, 'documentRef': t.document_ref})

    def post(self, request, pk):
        return self.put(request, pk)


class OnboardingCompleteView(APIView):
    """POST complete onboarding gate & activate login."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        w, temp = _run(lambda: services.complete_onboarding(request.user, pk))
        data = _run(lambda: services.get_worker(request.user, pk))
        data['temporaryPassword'] = temp
        if temp is None and w.user_id and w.user.role in FINANCE_LOGIN_ROLES:   # Batch A Task 7
            data['passwordHandover'] = 'HR_ADMIN'
        return Response(data)


class OnboardingPipelineView(APIView):
    """GET all workers in the onboarding pipeline."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        q = request.query_params
        return Response(_run(lambda: services.onboarding_pipeline(request.user, q.get('q', ''), q.get('status', ''))))


class JoiningRequestsView(APIView):
    """GET joining requests; POST approve/reject with onboarding."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        st = request.query_params.get('status', 'PENDING')
        return Response(_run(lambda: services.hr_joining_requests(request.user, st)))

    def post(self, request):
        d = request.data
        initiate = d.get('initiateOnboarding', True)
        if isinstance(initiate, str):
            initiate = initiate.lower() in ('true', '1', 'yes')
        j, temp = _run(lambda: services.hr_decide_joining(request.user, d.get('id'), _decision(d.get('approve'), 'approve'),
                                                          note=d.get('note', ''), initiate_onboarding=initiate,
                                                          department_code=d.get('departmentCode'), role=d.get('role'),
                                                          license_number=d.get('licenseNumber')))
        reply = {'id': str(j.id), 'status': j.status, 'temporaryPassword': temp}
        if temp is None and j.role in FINANCE_LOGIN_ROLES and j.status == 'APPROVED':   # Batch A Task 7
            reply['passwordHandover'] = 'HR_ADMIN'
        return Response(reply)


class SyncStaffProfilesView(APIView):
    """POST one-off sync of StaffProfile data into WorkerRecord."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        from . import access
        if not (access.holds(request.user, 'hr.edit_general') or services.is_super(request.user)):
            raise PermissionDenied('Only HR can run staff profile sync.')
        n = _run(lambda: services.sync_staff_profiles(request.user))
        return Response({'synced': n})


# ---------------------------------------------------------------- Phase 3 Views: ESS & Leave Engine

class SelfServiceSummaryView(APIView):
    """GET /api/hr/me/ — Complete self-service profile, balances, holidays, and requests for the caller."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_my_self_service_summary(request.user)))


class SelfServiceLeaveView(APIView):
    """POST /api/hr/me/leave-requests/ — Apply for leave or shift swap."""
    permission_classes = [IsHospitalStaff]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        d = request.data
        file_obj = request.FILES.get('document') or request.FILES.get('file')
        is_exc = d.get('isException', False)
        if isinstance(is_exc, str):
            is_exc = is_exc.lower() in ('true', '1', 'yes')
        req = _run(lambda: services.apply_leave_self_service(
            user=request.user,
            leave_type_code=d.get('leaveTypeCode'),
            start=d.get('start'),
            end=d.get('end'),
            reason=d.get('reason'),
            swap_with_id=d.get('swapWithId') or None,
            is_exception=is_exc,
            document_file=file_obj,
        ))
        return Response({
            'id': str(req.id),
            'status': req.status,
            'daysCount': float(req.days_count),
            'isPolicyException': req.is_policy_exception,
            'hrEscalated': req.hr_escalated,
            'message': 'Leave application submitted successfully.',
        }, status=status.HTTP_201_CREATED)


class SelfServiceLeaveWithdrawView(APIView):
    """POST /api/hr/me/leave-requests/<uuid:pk>/withdraw/ — Cancel pending leave."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        r = _run(lambda: services.withdraw_leave_self_service(request.user, pk))
        return Response({'id': str(r.id), 'status': r.status, 'message': 'Leave request withdrawn.'})


class SelfServiceDocumentView(APIView):
    """POST /api/hr/me/documents/ — Self-service upload of permitted qualification or medical documents."""
    permission_classes = [IsHospitalStaff]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        file_obj = request.FILES.get('file') or request.FILES.get('document')
        if not file_obj:
            raise ParseError('Provide a file to upload.')
        kind = request.data.get('kind', 'OTHER')
        note = request.data.get('note', '')
        from apps.documents import services as doc_services
        saved = _run(lambda: services.upload_my_permitted_document(request.user, file_obj, kind=kind, note=note))
        return Response(doc_services.as_dict(saved), status=status.HTTP_201_CREATED)


class LeaveTypesView(APIView):
    """GET /api/hr/leave/types/ — Available leave types and policy settings."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        types = services.seed_default_leave_types()
        return Response([{
            'code': t.code,
            'name': t.name,
            'description': t.description,
            'annualQuota': float(t.annual_quota),
            'accrualMode': t.accrual_mode,
            'isPaid': t.is_paid,
            'requiresDocument': t.requires_document,
            'carryForwardMax': t.carry_forward_max,
        } for t in types])


class HospitalHolidaysView(APIView):
    """GET/POST /api/hr/leave/holidays/ — Hospital holidays calendar."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        y = request.query_params.get('year')
        year = int(y) if y and y.isdigit() else None
        return Response(_run(lambda: services.get_holidays(year)))

    def post(self, request):
        d = request.data
        h = _run(lambda: services.create_holiday(
            request.user,
            date_val=d.get('date'),
            name=d.get('name'),
            description=d.get('description', ''),
            is_restricted=bool(d.get('isRestricted', False)),
        ))
        return Response(h, status=status.HTTP_201_CREATED)


class EscalatedLeaveRequestsView(APIView):
    """GET /api/hr/leave/escalations/ — Leave requests requiring HR Admin intervention."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_escalated_leave_requests(request.user)))


class DecideEscalatedLeaveView(APIView):
    """POST /api/hr/leave/escalations/<uuid:pk>/decide/ — HR approval or rejection of escalated leave."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        d = request.data
        approve = _decision(d.get('approve'), 'approve')
        note = d.get('note', '')
        r = _run(lambda: services.decide_escalated_leave_hr(request.user, pk, approve=approve, note=note))
        return Response({'id': str(r.id), 'status': r.status, 'decisionNote': r.decision_note})


class LeaveBalancesOverviewView(APIView):
    """GET /api/hr/leave/balances/ — Hospital-wide staff leave balances ledger."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        q = request.query_params
        dept = q.get('department') or None
        y = q.get('year')
        year = int(y) if y and y.isdigit() else None
        return Response(_run(lambda: services.get_leave_balances_overview(request.user, department_code=dept, year=year)))


# ---------------------------------------------------------------- Phase 4 Views: Attendance & Workforce Tracking

class SelfServiceAttendanceView(APIView):
    """GET /api/hr/me/attendance/ — Personal monthly calendar, today punch state."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        q = request.query_params
        m = q.get('month')
        y = q.get('year')
        return Response(_run(lambda: services.get_my_attendance_summary(request.user, month=m, year=y)))


class SelfServiceCheckInView(APIView):
    """POST /api/hr/me/attendance/check-in/ — Punch in from ESS."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        ip = request.META.get('REMOTE_ADDR', '')
        device = request.META.get('HTTP_USER_AGENT', '')
        res = _run(lambda: services.self_service_check_in(request.user, ip_address=ip, device_info=device))
        return Response(res)


class SelfServiceCheckOutView(APIView):
    """POST /api/hr/me/attendance/check-out/ — Punch out from ESS."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        res = _run(lambda: services.self_service_check_out(request.user))
        return Response(res)


class SelfServiceCorrectionView(APIView):
    """POST /api/hr/me/attendance/corrections/ — Raise regularizations from ESS."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        d = request.data
        res = _run(lambda: services.raise_attendance_correction(
            request.user,
            date_val=d.get('date'),
            requested_shift=_required(d, 'requestedShift', 'Choose the shift.'),
            requested_check_in=d.get('requestedCheckIn'),
            requested_check_out=d.get('requestedCheckOut'),
            reason_category=_required(d, 'reasonCategory', 'Choose the reason.'),
            explanation=d.get('explanation', '')
        ))
        return Response(res)


class DailyAttendanceSheetView(APIView):
    """GET /api/hr/attendance/sheet/ — Daily attendance sheet for department/hospital; POST — supervisor marking."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        q = request.query_params
        d = q.get('date') or None
        dept = q.get('department') or None
        return Response(_run(lambda: services.get_daily_attendance_sheet(request.user, date_val=d, department_code=dept)))

    def post(self, request):
        d = request.data
        dept = d.get('department')
        date_val = d.get('date')
        records = d.get('records', [])
        res = _run(lambda: services.mark_department_attendance(request.user, department_code=dept, date_val=date_val, records=records))
        return Response(res)


class AttendanceCorrectionsView(APIView):
    """GET /api/hr/attendance/corrections/ — Pending regularizations for department/HR."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        dept = request.query_params.get('department') or None
        return Response(_run(lambda: services.get_pending_corrections(request.user, department_code=dept)))


class DecideAttendanceCorrectionView(APIView):
    """POST /api/hr/attendance/corrections/<uuid:pk>/decide/ — Approve or reject correction."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        d = request.data
        approve = _decision(d.get('approve'), 'approve')
        note = d.get('note', '')
        res = _run(lambda: services.decide_attendance_correction(request.user, pk, approved=approve, decision_note=note))
        return Response(res)


class ShiftTimingsView(APIView):
    """GET /api/hr/attendance/shifts/ — Configured shift profiles."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .models import ShiftTiming
        services.seed_default_shift_timings()
        shifts = ShiftTiming.objects.filter(is_active=True).order_by('code')
        return Response([{
            'code': s.code,
            'name': s.name,
            'startTime': s.start_time.strftime('%H:%M'),
            'endTime': s.end_time.strftime('%H:%M'),
            'gracePeriodMinutes': s.grace_period_minutes,
            'halfDayMinHours': float(s.half_day_min_hours),
            'fullDayMinHours': float(s.full_day_min_hours),
        } for s in shifts])


# ---------------------------------------------------------------- Phase 5: Credentials & Compliance Views

class CredentialTypesView(APIView):
    """GET /api/hr/credentials/types/ — Master list of statutory credential types."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.list_credential_types()))


class CredentialComplianceView(APIView):
    """GET /api/hr/credentials/compliance/ — Departmental / hospital-wide credential compliance matrix."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        dept = request.query_params.get('department') or None
        return Response(_run(lambda: services.get_compliance_matrix(request.user, department_code=dept)))


class CredentialVerificationsView(APIView):
    """GET /api/hr/credentials/verifications/ — Pending staff credential verification queue."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        dept = request.query_params.get('department') or None
        return Response(_run(lambda: services.get_pending_credential_verifications(request.user, department_code=dept)))


class DecideCredentialVerificationView(APIView):
    """POST /api/hr/credentials/verifications/<uuid:pk>/decide/ — Verify or reject credential."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        d = request.data
        approve = _decision(d.get('approve'), 'approve')
        note = d.get('note', '')
        return Response(_run(lambda: services.decide_credential_verification(request.user, pk, approved=approve, note=note)))


class StaffCredentialsAdminView(APIView):
    """POST /api/hr/credentials/ — Direct record / update of staff credential by HR or Department Admin."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        d = request.data
        worker_id = d.get('workerId')
        type_code = d.get('typeCode')
        number = d.get('number')
        issuing_authority = d.get('issuingAuthority', '')
        issued_date = d.get('issuedDate')
        expires_on = d.get('expiresOn')
        doc = request.FILES.get('document')
        return Response(_run(lambda: services.submit_staff_credential(
            request.user,
            worker_id=worker_id,
            type_code=type_code,
            number=number,
            issuing_authority=issuing_authority,
            issued_date=issued_date,
            expires_on=expires_on,
            document_file=doc
        )))


class MyCredentialsView(APIView):
    """GET/POST /api/hr/me/credentials/ — Self-service credentials overview and renewal submission."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_my_credentials_summary(request.user)))

    def post(self, request):
        d = request.data
        w = getattr(request.user, 'worker_record', None)
        if not w:
            raise PermissionError('Active worker record not found for user.')
        type_code = d.get('typeCode')
        number = d.get('number')
        issuing_authority = d.get('issuingAuthority', '')
        issued_date = d.get('issuedDate')
        expires_on = d.get('expiresOn')
        doc = request.FILES.get('document')
        return Response(_run(lambda: services.submit_staff_credential(
            request.user,
            worker_id=w.id,
            type_code=type_code,
            number=number,
            issuing_authority=issuing_authority,
            issued_date=issued_date,
            expires_on=expires_on,
            document_file=doc
        )))


# ---------------------------------------------------------------- Phase 6: Recruitment & Workforce Planning

class JobRequisitionsView(APIView):
    """GET/POST /api/hr/recruitment/requisitions/ — List or request vacancy requisitions."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.list_job_requisitions(
            request.user,
            department_code=request.GET.get('department'),
            status=request.GET.get('status'),
            query=request.GET.get('query')
        )))

    def post(self, request):
        d = request.data
        return Response(_run(lambda: services.create_job_requisition(
            request.user,
            department_code=d.get('departmentCode'),
            title=d.get('title'),
            role=_required(d, 'role', 'Choose the role.'),
            engagement_type=_required(d, 'engagementType', 'Choose the engagement type.'),
            openings_count=d.get('openingsCount', 1),
            target_date=d.get('targetDate'),
            min_experience_years=d.get('minExperienceYears', 0),
            qualification=d.get('qualification', ''),
            justification=d.get('justification', ''),
            as_draft=d.get('asDraft', False)
        )))


class SanctionJobRequisitionView(APIView):
    """POST /api/hr/recruitment/requisitions/<uuid:pk>/sanction/ — Headcount sanction by Hospital Admin."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        d = request.data
        return Response(_run(lambda: services.sanction_job_requisition(
            request.user,
            pk,
            approved=_decision(d.get('approved')),
            decision_note=d.get('decisionNote', '')
        )))


class JobCandidatesView(APIView):
    """GET/POST /api/hr/recruitment/candidates/ — Talent pool & application creation."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.list_candidates(
            request.user,
            requisition_id=request.GET.get('requisitionId'),
            stage=request.GET.get('stage'),
            query=request.GET.get('query'),
            department_code=request.GET.get('department')
        )))

    def post(self, request):
        d = request.data
        resume_file = request.FILES.get('resume')
        return Response(_run(lambda: services.create_candidate_application(
            request.user,
            requisition_id=d.get('requisitionId'),
            full_name=d.get('fullName'),
            email=d.get('email'),
            phone=d.get('phone', ''),
            qualification=d.get('qualification', ''),
            total_experience_years=d.get('totalExperienceYears', 0),
            current_employer=d.get('currentEmployer', ''),
            current_designation=d.get('currentDesignation', ''),
            resume_file=resume_file,
            stage_note=d.get('stageNote', '')
        )))


class CandidateStageView(APIView):
    """POST /api/hr/recruitment/applications/<uuid:pk>/stage/ — Transition applicant pipeline stage."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        d = request.data
        return Response(_run(lambda: services.update_application_stage(
            request.user,
            pk,
            stage=d.get('stage'),
            note=d.get('note', ''),
            rating=d.get('rating', 0)
        )))


class InterviewEvaluationView(APIView):
    """POST /api/hr/recruitment/applications/<uuid:pk>/interviews/ — Record interview evaluation."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        d = request.data
        return Response(_run(lambda: services.record_interview_evaluation(
            request.user,
            pk,
            round_name=d.get('roundName') or '',
            recommendation=_required(d, 'recommendation', 'Choose the recommendation.'),
            rating=d.get('rating'),
            feedback=d.get('feedback', ''),
            scheduled_at=d.get('scheduledAt')
        )))


class JobOfferView(APIView):
    """POST /api/hr/recruitment/applications/<uuid:pk>/offer/ — Extend formal job offer."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        d = request.data
        return Response(_run(lambda: services.extend_job_offer(
            request.user,
            pk,
            offered_designation=d.get('offeredDesignation'),
            offered_grade=d.get('offeredGrade', ''),
            proposed_joining_date=d.get('proposedJoiningDate'),
            notes=d.get('notes', '')
        )))


class DecideJobOfferView(APIView):
    """POST /api/hr/recruitment/offers/<uuid:pk>/decide/ — Candidate accept / decline offer."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        d = request.data
        return Response(_run(lambda: services.decide_job_offer(
            request.user,
            pk,
            accepted=d.get('accepted', True),
            decision_note=d.get('decisionNote', '')
        )))


class OnboardCandidateView(APIView):
    """POST /api/hr/recruitment/applications/<uuid:pk>/onboard/ — Transition gate to onboarding pipeline."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.convert_hired_candidate_to_onboarding(
            request.user,
            pk
        )))


class RecruitmentOverviewView(APIView):
    """GET /api/hr/recruitment/overview/ — High-level recruitment KPIs & workforce planning breakdown."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_recruitment_overview(request.user)))


# =====================================================================
# Phase 7 — Exit, clearance and access revocation views (hr-plan §16)
# =====================================================================

class WorkerExitsView(APIView):
    """GET/POST /api/hr/exits/ — List exits or initiate worker departure."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        status = request.query_params.get('status')
        dept = request.query_params.get('department')
        return Response(_run(lambda: services.list_worker_exits(request.user, status=status, department_code=dept)))

    def post(self, request):
        return Response(_run(lambda: services.initiate_worker_exit(request.user, request.data)))


class WorkerExitDetailView(APIView):
    """GET /api/hr/exits/<uuid:pk>/ — Exit record details with clearance checklist."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, pk):
        return Response(_run(lambda: services.get_worker_exit(request.user, pk)))


class DepartmentClearanceView(APIView):
    """POST /api/hr/exits/clearances/<uuid:pk>/ — Sign off or update clearance item."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.sign_department_clearance(request.user, pk, request.data)))


class ExitInterviewView(APIView):
    """POST /api/hr/exits/<uuid:pk>/interview/ — Record exit interview feedback."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.record_exit_interview(request.user, pk, request.data)))


class RevokeAndCloseExitView(APIView):
    """POST /api/hr/exits/<uuid:pk>/revoke/ — Final Revocation Gate: revokes login, archives worker."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.revoke_and_close_exit(request.user, pk, request.data)))


class WithdrawExitView(APIView):
    """POST /api/hr/exits/<uuid:pk>/withdraw/ — Cancel resignation / withdraw exit."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.withdraw_worker_exit(request.user, pk, request.data)))


class ExitOverviewView(APIView):
    """GET /api/hr/exits/overview/ — Exit KPIs, dues summary, and recent departures."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_exit_overview(request.user)))


# =====================================================================
# Phase 8 — Compensation, Payroll Runs, Itemized Payslips & GL Sync (hr-plan §17)
# =====================================================================

class WorkerSalaryStructuresView(APIView):
    """GET /api/hr/compensation/structures/ — List worker compensation profiles."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        search = request.query_params.get('search', '')
        dept = request.query_params.get('department', '')
        return Response(_run(lambda: services.list_worker_salary_structures(request.user, search=search, department=dept)))


class WorkerSalaryStructureDetailView(APIView):
    """GET/POST /api/hr/compensation/structures/<uuid:worker_id>/ — View or configure worker compensation."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, worker_id):
        return Response(_run(lambda: services.get_worker_salary_structure(request.user, worker_id)))

    def post(self, request, worker_id):
        return Response(_run(lambda: services.save_worker_salary_structure(request.user, worker_id, request.data)))


class PayrollPeriodsView(APIView):
    """GET /api/hr/payroll/periods/ — List accounting payroll periods."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.list_payroll_periods(request.user)))


class PayrollRunsView(APIView):
    """GET/POST /api/hr/payroll/runs/ — List runs or generate draft payroll run (Maker)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.list_payroll_runs(request.user)))

    def post(self, request):
        return Response(_run(lambda: services.generate_payroll_run(request.user, request.data)))


class PayrollRunDetailView(APIView):
    """GET /api/hr/payroll/runs/<uuid:pk>/ — Detailed payroll run with itemized payslips."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, pk):
        return Response(_run(lambda: services.get_payroll_run_detail(request.user, pk)))


class ReviewPayrollRunView(APIView):
    """POST /api/hr/payroll/runs/<uuid:pk>/review/ — Review and audit payroll run."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        notes = request.data.get('notes', '')
        return Response(_run(lambda: services.review_payroll_run(request.user, pk, notes=notes)))


class ApproveAndPostPayrollView(APIView):
    """POST /api/hr/payroll/runs/<uuid:pk>/approve-and-post/ — Authorize & post to General Ledger (Checker)."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        notes = request.data.get('notes', '')
        return Response(_run(lambda: services.approve_and_post_payroll(request.user, pk, notes=notes)))


class PayrollOverviewView(APIView):
    """GET /api/hr/payroll/overview/ — Payroll metrics, disbursement totals, and active runs."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_payroll_overview(request.user)))


class MyPayslipsView(APIView):
    """GET /api/hr/me/payslips/ — Self-service payslip history for current employee."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_my_payslips(request.user)))


class PayslipDetailView(APIView):
    """GET /api/hr/payroll/payslips/<uuid:pk>/ — Itemized payslip statement."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, pk):
        return Response(_run(lambda: services.get_payslip_detail(request.user, pk)))


# ---------------------------------------------------------------- Phase 9: Performance Appraisal, Training & Analytics

class AppraisalCyclesView(APIView):
    """GET/POST /api/hr/appraisals/cycles/ — List cycles or create a new cycle."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.list_appraisal_cycles(request.user)))

    def post(self, request):
        return Response(_run(lambda: services.create_appraisal_cycle(request.user, request.data)))


class AppraisalCycleStatusView(APIView):
    """POST /api/hr/appraisals/cycles/<uuid:pk>/status/ — Update cycle status."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        status = request.data.get('status')
        return Response(_run(lambda: services.update_appraisal_cycle_status(request.user, pk, status)))


class AppraisalCycleInitView(APIView):
    """POST /api/hr/appraisals/cycles/<uuid:pk>/initialize/ — Seed/initialize worker appraisals for a cycle."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        department_id = request.data.get('departmentId')
        return Response(_run(lambda: services.initialize_cycle_appraisals(request.user, pk, department_id=department_id)))


class WorkerAppraisalsView(APIView):
    """GET /api/hr/appraisals/ — List worker appraisal records with filters."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        cycle_id = request.query_params.get('cycleId')
        worker_id = request.query_params.get('workerId')
        department_id = request.query_params.get('departmentId')
        status = request.query_params.get('status')
        return Response(_run(lambda: services.list_worker_appraisals(
            request.user, cycle_id=cycle_id, worker_id=worker_id, department_id=department_id, status=status
        )))


class WorkerAppraisalDetailView(APIView):
    """GET /api/hr/appraisals/<uuid:pk>/ — Detailed appraisal view."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, pk):
        return Response(_run(lambda: services.get_worker_appraisal_detail(request.user, pk)))


class SubmitSelfAppraisalView(APIView):
    """POST /api/hr/appraisals/<uuid:pk>/submit-self/ — Employee self-evaluation."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.submit_self_appraisal(request.user, pk, request.data)))


class SubmitManagerReviewView(APIView):
    """POST /api/hr/appraisals/<uuid:pk>/submit-review/ — Manager performance review."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.submit_manager_review(request.user, pk, request.data)))


class FinalizeAppraisalView(APIView):
    """POST /api/hr/appraisals/<uuid:pk>/finalize/ — HR/Committee signoff and normalization."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.finalize_appraisal(request.user, pk, request.data)))


class MyAppraisalsView(APIView):
    """GET /api/hr/me/appraisals/ — Employee Self-Service appraisal list."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_my_appraisals(request.user)))


class TrainingProgramsView(APIView):
    """GET/POST /api/hr/trainings/programs/ — List programs or create new program."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        category = request.query_params.get('category')
        is_mandatory = request.query_params.get('isMandatory')
        is_mandatory_bool = True if is_mandatory == 'true' else False if is_mandatory == 'false' else None
        return Response(_run(lambda: services.list_training_programs(request.user, category=category, is_mandatory=is_mandatory_bool)))

    def post(self, request):
        return Response(_run(lambda: services.create_training_program(request.user, request.data)))


class TrainingSessionsView(APIView):
    """GET/POST /api/hr/trainings/sessions/ — List scheduled sessions or schedule a new session."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        program_id = request.query_params.get('programId')
        status = request.query_params.get('status')
        return Response(_run(lambda: services.list_training_sessions(request.user, program_id=program_id, status=status)))

    def post(self, request):
        return Response(_run(lambda: services.schedule_training_session(request.user, request.data)))


class TrainingEnrollmentsView(APIView):
    """GET/POST /api/hr/trainings/enrollments/ — List enrollments or enroll a worker."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        session_id = request.query_params.get('sessionId')
        worker_id = request.query_params.get('workerId')
        status = request.query_params.get('status')
        return Response(_run(lambda: services.list_training_enrollments(request.user, session_id=session_id, worker_id=worker_id, status=status)))

    def post(self, request):
        session_id = request.data.get('sessionId')
        worker_id = request.data.get('workerId')
        return Response(_run(lambda: services.enroll_worker_in_session(request.user, session_id, worker_id=worker_id)))


class TrainingEnrollmentCertifyView(APIView):
    """POST /api/hr/trainings/enrollments/<uuid:pk>/certify/ — Record test scores, certification and renewal."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response(_run(lambda: services.record_training_completion_and_certification(request.user, pk, request.data)))


class MyTrainingsView(APIView):
    """GET /api/hr/me/trainings/ — Employee Self-Service training history and CME credit summary."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(_run(lambda: services.get_my_trainings(request.user)))


class WorkforceAnalyticsView(APIView):
    """GET /api/hr/analytics/ — Hospital-wide or departmental workforce analytics."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        department_id = request.query_params.get('departmentId')
        return Response(_run(lambda: services.get_workforce_analytics(request.user, department_id=department_id)))




class FinanceLoginsView(APIView):
    """GET /hr/finance-logins/: finance and payroll logins still waiting for their temporary password (HR Admin, Super
    Admin). Batch A Task 7: the Hospital Admin never sees these passwords."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response({'logins': _run(lambda: services.finance_logins_waiting(request.user))})


class FinanceLoginPasswordView(APIView):
    """POST /hr/finance-logins/<id>/issue-password/: a new temporary password, shown once to hand over."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        return Response({'temporaryPassword': _run(lambda: services.issue_finance_password(request.user, pk))})
