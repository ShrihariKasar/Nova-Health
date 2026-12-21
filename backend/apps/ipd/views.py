import uuid
from decimal import Decimal
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction, models
from django.utils import timezone
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response

from .models import (
    AdmissionStatus,
    InpatientAdmission,
    MedicationAdministration,
    BedsideBiomedicalDeviceAllocation,
    AttendantPassRecord,
    AttendantPassType,
    InpatientMLCRecord,
    AdmissionReferralAdvice,
    DeviceType,
    DeviceAllocationStatus,
    IsolationType,
    DietCategory,
    InpatientVitals,
    InpatientRiskAssessment,
    RiskAssessmentType,
    RiskLevel,
    CodeBlueIncident,
    CodeBlueStatus,
    InpatientFluidBalanceRecord,
    InpatientShiftHandover,
    BedTransferHistory,
    InpatientClinicalRound,
    RoundType,
    ResuscitationCodeStatus,
    InpatientCpoeDirective,
    CpoeOrderType,
    CpoeActivityLimit,
    CpoeOxygenDevice,
    InpatientCrossConsultation,
    ConsultationPriority,
    CrossConsultationStatus,
    InpatientMedicationOrder,
    InpatientMedicationRoute,
    InpatientMedicationFrequency,
    InpatientMedicationOrderStatus,
    MARStatus,
    WardMedicationIndent,
    WardMedicationIndentItem,
    IndentPriority,
    IndentStatus,
    InpatientDrugReturn,
    DrugReturnReason,
    DrugReturnStatus,
    InpatientInvestigationOrder,
    InvestigationType,
    InvestigationPriority,
    InvestigationStatus,
    InpatientBloodTransfusion,
    BloodComponent,
    TransfusionStatus,
    TransfusionReactionType,
    DischargeType,
    DischargeCondition,
    TerminalCleaningStatus,
    MRDDossierStatus,
    DischargeGateClearance,
    DischargeSummary,
    NonStandardDischargeRecord,
    TerminalBedCleaningTicket,
    MedicalRecordsDossier,
)
from .serializers import (
    InpatientAdmissionSerializer,
    MedicationAdministrationSerializer,
    BedsideBiomedicalDeviceAllocationSerializer,
    AttendantPassSerializer,
    InpatientMLCSerializer,
    AdmissionReferralAdviceSerializer,
    InpatientVitalsSerializer,
    InpatientRiskAssessmentSerializer,
    CodeBlueIncidentSerializer,
    InpatientFluidBalanceRecordSerializer,
    InpatientShiftHandoverSerializer,
    BedTransferHistorySerializer,
    InpatientClinicalRoundSerializer,
    InpatientCpoeDirectiveSerializer,
    InpatientCrossConsultationSerializer,
    InpatientMedicationOrderSerializer,
    WardMedicationIndentSerializer,
    WardMedicationIndentItemSerializer,
    InpatientDrugReturnSerializer,
    InpatientInvestigationOrderSerializer,
    InpatientBloodTransfusionSerializer,
    DischargeGateClearanceSerializer,
    DischargeSummarySerializer,
    NonStandardDischargeRecordSerializer,
    TerminalBedCleaningTicketSerializer,
    MedicalRecordsDossierSerializer,
)
from apps.patients.models import Patient
from apps.accounts.models import DoctorProfile, RoleType, User
from apps.pharmacy.services import PharmacyAllergyService
from apps.organization.models import Bed, Ward, BedStatus
from .permissions import (
    IpdOrTreatingConsultant,
    IpdAdmissionsOrReception, IpdCanWriteAdmissions, IpdCanWriteBedStatus, IpdCanWriteMAR, IpdOrLab, IpdOrPharmacy, IpdOrReception,
    IpdOrNocDepartment, IpdOrReferringDoctor, IpdReferralQueue, IsIpdMember,
)
from apps.organization.numbering import next_doc


def admissions_for_list():
    """Admissions with everything InpatientAdmissionSerializer reads, loaded in a fixed number of queries
    (not one set of queries per admission)."""
    from django.db.models import Prefetch
    from .models import AttendantPassRecord, MedicationAdministration
    return (InpatientAdmission.objects
            .select_related('patient', 'bed', 'bed__ward', 'bed__room', 'admitting_doctor__user', 'initial_ward', 'current_ward',
                            'emergency_exemption_authorized_by', 'mlc_record')
            .prefetch_related('vitals_records', 'risk_assessments', 'bed__device_allocations',
                              Prefetch('attendant_passes', AttendantPassRecord.objects.select_related('issued_by')),
                              Prefetch('mar_records', MedicationAdministration.objects.select_related('administered_by', 'dual_witness_nurse'))))



class _AdmissionAccess(IpdAdmissionsOrReception):
    """The usual admission roles; and (bed-management D8) authorized ED staff, who may only admit as an emergency
    override (checked in post)."""
    def has_permission(self, request, view):
        from .bed_requests import can_emergency_admit
        return super().has_permission(request, view) or (request.method == 'POST' and can_emergency_admit(request.user))


class AdmissionListCreateView(APIView):
    permission_classes = [_AdmissionAccess]

    def get(self, request):
        qs = admissions_for_list()
        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())

        ward_id = request.query_params.get('ward_id')
        if ward_id:
            qs = qs.filter(current_ward_id=ward_id)

        is_mlc = request.query_params.get('is_mlc')
        if is_mlc is not None:
            qs = qs.filter(is_mlc=is_mlc.lower() in ('true', '1'))

        search = request.query_params.get('search')
        if search:
            qs = qs.filter(
                models.Q(admission_number__icontains=search)
                | models.Q(patient__first_name__icontains=search)
                | models.Q(patient__last_name__icontains=search)
                | models.Q(patient__uhid__icontains=search)
            )

        return Response(InpatientAdmissionSerializer(qs, many=True).data)

    def post(self, request):
        data = request.data
        patient_id = data.get('patientId') or data.get('patient_id')
        patient = Patient.objects.filter(id=patient_id).first() if patient_id else None
        if not patient:
            return Response({'error': 'A valid patientId is required.'}, status=status.HTTP_400_BAD_REQUEST)

        bed_id = data.get('bedId') or data.get('bed_id')
        bed = Bed.objects.filter(id=bed_id).first() if bed_id else None
        if not bed:
            return Response({'error': 'A valid bedId is required.'}, status=status.HTTP_400_BAD_REQUEST)

        # Bed-management Phase 4 (decisions D2, D8, D9; 10 Nov 2026): a patient goes into a bed the Ward Manager reserved
        # for them, or (ED emergency, authorized ED staff) straight into a free bed with a reason and the receiving staff.
        # Never into an occupied, dirty, maintenance or someone else's reserved bed.
        from .bed_requests import (BedRequestError, bed_patient, can_emergency_admit, expire_due, mark_used, patient_in_hospital,
                                   record_override, reservation_for)
        from .permissions import is_ipd_member as _is_ipd_member
        expire_due()
        held = patient_in_hospital(patient)
        if held:
            return Response({'error': f'{patient.first_name} {patient.last_name} is already admitted ({held.admission_number}).'},
                            status=status.HTTP_400_BAD_REQUEST)
        override = data.get('emergencyOverride') or data.get('emergency_override') or None
        request_id = data.get('bedRequestId') or data.get('bed_request_id')
        receiving = None
        if override:
            if not can_emergency_admit(request.user):
                return Response({'error': 'Only ED doctors, nurses and the ED admin admit as an emergency.'}, status=status.HTTP_403_FORBIDDEN)
            override_reason = str(override.get('reason') or '').strip()
            if len(override_reason) < 5:
                return Response({'error': 'Give the clinical reason for the emergency admission (at least 5 characters).'},
                                status=status.HTTP_400_BAD_REQUEST)
            receiving = User.objects.filter(id=override.get('receivingStaffId') or override.get('receiving_staff_id'), is_active=True).first()
            if not receiving or not _is_ipd_member(receiving) or receiving.role not in (RoleType.WARD_MANAGER, RoleType.NURSE, RoleType.DEPARTMENT_ADMIN):
                return Response({'error': 'Name the IPD nurse or Ward Manager receiving the patient.'}, status=status.HTTP_400_BAD_REQUEST)
            if bed.status != BedStatus.AVAILABLE or bed_patient(bed):
                return Response({'error': f'Bed {bed.bed_number} is {bed.get_status_display().lower()}. An emergency admission takes a free bed only.'},
                                status=status.HTTP_400_BAD_REQUEST)
            expected = BedStatus.AVAILABLE
        else:
            if not IpdAdmissionsOrReception().has_permission(request, self):
                return Response({'error': 'Admit as an emergency: give the reason and the receiving staff.'}, status=status.HTTP_403_FORBIDDEN)
            if bed.status != BedStatus.RESERVED:
                return Response({'error': f'Bed {bed.bed_number} is {bed.get_status_display().lower()}. Request a bed: the Ward Manager '
                                          'reserves one for this patient, then admit into it.'}, status=status.HTTP_400_BAD_REQUEST)
            expected = BedStatus.RESERVED

        doctor_id = data.get('admittingDoctorId') or data.get('admitting_doctor_id')
        doctor = DoctorProfile.objects.filter(id=doctor_id).first() if doctor_id else None

        ward = bed.ward
        if not ward:   # every ward screen, order and charge hangs off the ward: an old room-only bed can't take a patient
            return Response({'error': f'Bed {bed.bed_number} is not in any ward. Put it in a ward (Campus) before admitting to it.'},
                            status=status.HTTP_400_BAD_REQUEST)
        # a client hospital has no default bed price: Billing Admin sets every bed type's rate in Tariff master, and a bed
        # whose type has no price cannot take a patient (nobody is billed a made-up rate). The demo keeps its prices.
        from apps.onboarding.brand import is_client
        if is_client():
            from apps.billing.services import IPDRunningLedgerService
            if IPDRunningLedgerService.bed_tariff(bed) is None:
                return Response({'error': f'Bed {bed.bed_number} has no price yet. The Billing Admin sets the price for '
                                          f'"{(bed.bed_type or "standard").replace("_", " ").lower()}" beds in Billing → Tariff master; then admit.'},
                                status=status.HTTP_400_BAD_REQUEST)
        ward_name = ward.name

        today_str = timezone.localtime().strftime('%Y%m%d')
        today_year = timezone.localtime().strftime('%Y')

        advance_amount = Decimal(str(data.get('advanceAmountPaid') or data.get('advance_amount_paid') or 0.00))
        is_exemption = bool(data.get('isClinicalEmergencyExemption') or data.get('is_clinical_emergency_exemption', False))
        exemption_reason = data.get('emergencyExemptionReason') or data.get('emergency_exemption_reason', '')

        # an Emergency patient admitted from the ED referral: keeps the ED's MLC flag and leaves the ED board
        from apps.emergency.disposition import ed_visit_for_referral, on_admitted
        ed_visit = ed_visit_for_referral(data.get('referralAdviceId') or data.get('referral_advice_id'), patient)
        # a post-op patient from OT (OT Phase 6: an ED case had no admission): the surgery joins this admission
        from apps.ot.links import on_admitted as ot_on_admitted, surgery_for_referral
        ot_case = surgery_for_referral(data.get('referralAdviceId') or data.get('referral_advice_id'), patient)
        ot_mlc = bool(ot_case and ot_case.ed_visit_id and ot_case.ed_visit.is_mlc)

        with transaction.atomic():
            reservation = None
            if not override:
                try:
                    reservation = reservation_for(patient, bed, request_id)
                except BedRequestError as e:
                    return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
            # Claim the bed in one conditional update, so two admissions at the same instant cannot both take it
            # (Phase 5 race finding: the check above ran outside the transaction and both requests passed it).
            if not Bed.objects.filter(id=bed.id, status=expected).update(status=BedStatus.OCCUPIED):
                return Response({'error': f'Bed {bed.bed_number} was just taken by another admission. Choose another bed.'},
                                status=status.HTTP_409_CONFLICT)
            adm_num = next_doc(InpatientAdmission, 'admission_number', f"IPD-{today_str}-", 4)

            deposit_receipt = ''
            if advance_amount > Decimal('0.00'):
                deposit_receipt = next_doc(InpatientAdmission, 'deposit_receipt_number', f"REC-{today_str}-", 4)

            admission = InpatientAdmission.objects.create(
                admission_number=adm_num,
                patient=patient,
                admitting_doctor=doctor,
                primary_specialty=data.get('primarySpecialty', getattr(doctor, 'specialization', 'General Medicine')),
                referred_from=data.get('referredFrom', 'DIRECT'),
                initial_ward=ward,
                current_ward=ward,
                ward_name=ward_name,
                bed=bed,
                status='ADMITTED',
                admitting_diagnosis=data.get('admittingDiagnosis') or '',
                planned_discharge_date=data.get('plannedDischargeDate') or None,
                is_mlc=bool(data.get('isMlc', False)) or bool(ed_visit and ed_visit.is_mlc) or ot_mlc,
                isolation_required=bool(data.get('isolationRequired', False)),
                isolation_type=data.get('isolationType', IsolationType.NONE),
                diet_category=data.get('dietCategory', DietCategory.REGULAR),
                advance_amount_paid=advance_amount,
                deposit_receipt_number=deposit_receipt,
                is_clinical_emergency_exemption=is_exemption,
                emergency_exemption_authorized_by=request.user if (is_exemption and request.user.is_authenticated) else None,
                emergency_exemption_reason=exemption_reason,
            )

            # Lock bed to OCCUPIED
            bed.status = BedStatus.OCCUPIED
            bed.current_patient_uhid = patient.uhid
            bed.current_patient_name = f"{patient.first_name} {patient.last_name}"
            bed.save()
            if reservation:
                mark_used(reservation, admission)
            else:   # D8: recorded for the Ward Manager to confirm the handover
                record_override(request.user, patient, bed, admission, override_reason, receiving)

            # Link Referral Advice if provided
            referral_id = data.get('referralAdviceId') or data.get('referral_advice_id')
            if referral_id:
                # only this patient's own pending referral is closed by the admission
                referral = AdmissionReferralAdvice.objects.filter(id=referral_id, patient=admission.patient, status='PENDING_ADMISSION').first()
                if referral:
                    referral.status = 'ADMITTED'
                    referral.admission = admission
                    referral.save()

            # Medico-Legal Case (MLC) Protocol
            if admission.is_mlc:
                mlc_num = next_doc(InpatientMLCRecord, 'mlc_number', f"MLC-{today_year}-", 4)
                admission.mlc_number = mlc_num
                admission.save()

                InpatientMLCRecord.objects.create(
                    admission=admission,
                    mlc_number=mlc_num,
                    incident_type=data.get('mlcIncidentType') or '',
                    incident_date_time=data.get('mlcIncidentDateTime') or timezone.now(),
                    incident_location=data.get('mlcIncidentLocation', ''),
                    brought_by=data.get('mlcBroughtBy') or '',
                    brought_by_name=data.get('mlcBroughtByName', ''),
                    brought_by_phone=data.get('mlcBroughtByPhone', ''),
                    police_station_name=data.get('policeStationName', ''),
                    police_station_jurisdiction=data.get('policeStationJurisdiction', ''),
                    constable_name_badge=data.get('constableNameBadge', ''),
                    injury_nature=data.get('injuryNature', ''),
                    evidence_sealed=bool(data.get('evidenceSealed', False)),
                    evidence_description=data.get('evidenceDescription', ''),
                    registered_by=request.user if request.user.is_authenticated else None,
                )

            if ed_visit:   # after the MLC record exists, so the ED register can fill it
                on_admitted(ed_visit, admission, request.user)
            if ot_case:
                ot_on_admitted(ot_case, admission, request.user)

            # Generate Primary Attendant Pass
            attendant_name = data.get('attendantName')
            if attendant_name:
                pass_num = next_doc(AttendantPassRecord, 'pass_number', f"PASS-{today_str}-", 4)
                AttendantPassRecord.objects.create(
                    admission=admission,
                    pass_type=AttendantPassType.PRIMARY_ATTENDANT,
                    pass_number=pass_num,
                    pass_barcode=f"BAR-{pass_num}",
                    attendant_name=attendant_name,
                    attendant_relationship=data.get('attendantRelationship') or '',
                    attendant_phone=data.get('attendantPhone', ''),
                    attendant_govt_id_type=data.get('attendantGovtIdType') or '',
                    attendant_govt_id_number=data.get('attendantGovtIdNumber', ''),
                    issued_by=request.user if request.user.is_authenticated else None,
                )

                # Optional Visitor Pass
                if data.get('issueVisitorPass', True):
                    vis_pass_num = next_doc(AttendantPassRecord, 'pass_number', f"PASS-{today_str}-", 4)
                    AttendantPassRecord.objects.create(
                        admission=admission,
                        pass_type=AttendantPassType.VISITOR,
                        pass_number=vis_pass_num,
                        pass_barcode=f"BAR-{vis_pass_num}",
                        attendant_name=f"Visitor of {patient.first_name}",
                        attendant_relationship='Family / Visitor',
                        attendant_phone=data.get('attendantPhone', ''),
                        attendant_govt_id_type='OTHER',
                        issued_by=request.user if request.user.is_authenticated else None,
                    )

        refreshed = (
            InpatientAdmission.objects.select_related(
                'patient', 'bed', 'bed__ward', 'admitting_doctor__user',
                'initial_ward', 'current_ward', 'emergency_exemption_authorized_by', 'mlc_record'
            )
            .prefetch_related('attendant_passes', 'mar_records')
            .get(id=admission.id)
        )
        return Response(InpatientAdmissionSerializer(refreshed).data, status=status.HTTP_201_CREATED)


class AdmissionDetailView(APIView):
    permission_classes = [IpdAdmissionsOrReception]
    care_team_methods = {'GET'}   # a care-team doctor, for this admission only (doctor-access Phase 2)
    care_team_assistant_methods = {'GET'}   # the doctor's assistant (doctor-access Phase 6)

    def get(self, request, pk):
        try:
            adm = (
                InpatientAdmission.objects.select_related(
                    'patient', 'bed', 'bed__ward', 'admitting_doctor__user',
                    'initial_ward', 'current_ward', 'emergency_exemption_authorized_by', 'mlc_record'
                )
                .prefetch_related('attendant_passes', 'mar_records')
                .get(pk=pk)
            )
        except InpatientAdmission.DoesNotExist:
            return Response({'error': 'Admission not found'}, status=status.HTTP_404_NOT_FOUND)
        return Response(InpatientAdmissionSerializer(adm).data)


class AdmissionStatusView(APIView):
    permission_classes = [IpdCanWriteAdmissions]

    def patch(self, request, pk):
        try:
            adm = InpatientAdmission.objects.get(pk=pk)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': 'Admission not found'}, status=status.HTTP_404_NOT_FOUND)

        # Only ADMITTED <-> OBSERVATION are set by hand. Discharge statuses come from the discharge gates, LAMA /
        # absconded / deceased / transfer out from the non-standard discharge route, PRE_OP / IN_OT / POST_OP from the
        # surgery workflow: setting them here would bypass those checks.
        new = str(request.data.get('status') or '').upper()
        manual = (AdmissionStatus.ADMITTED, AdmissionStatus.OBSERVATION)
        if new not in manual:
            return Response({'error': f"Only {' or '.join(manual)} can be set here; other statuses come from their own workflow (discharge, non-standard discharge, surgery)."},
                            status=status.HTTP_400_BAD_REQUEST)
        if adm.status not in manual:
            return Response({'error': f'{adm.admission_number} is {adm.get_status_display()}: its status is managed by that workflow.'},
                            status=status.HTTP_409_CONFLICT)
        if adm.status != new:
            from apps.audit.models import AuditLog
            old, adm.status = adm.status, new
            adm.save(update_fields=['status', 'updated_at'])
            AuditLog.objects.create(action='IPD_ADMISSION_STATUS_CHANGED', entity_name='InpatientAdmission', entity_id=str(adm.id),
                                    performed_by=request.user, details={'admission': adm.admission_number, 'from': old, 'to': new})
        return Response(InpatientAdmissionSerializer(adm).data)


class AdmissionDischargeView(APIView):
    permission_classes = [IpdCanWriteAdmissions]

    def post(self, request, pk):
        try:
            adm = InpatientAdmission.objects.get(pk=pk)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': 'Admission not found'}, status=status.HTTP_404_NOT_FOUND)

        adm.status = 'DISCHARGED'
        adm.discharge_date = timezone.now()
        adm.discharge_summary = request.data.get('dischargeSummary') or ''
        adm.save()

        if adm.bed:
            adm.bed.status = BedStatus.DIRTY_CLEANING
            adm.bed.current_patient_uhid = None
            adm.bed.current_patient_name = None
            adm.bed.save()

        return Response(InpatientAdmissionSerializer(adm).data)


class AdmissionReferralListView(APIView):
    """OPD and Emergency triage referral advices waiting for inpatient bed allocation."""
    permission_classes = [IpdReferralQueue]

    def get(self, request):
        qs = AdmissionReferralAdvice.objects.select_related('patient', 'referring_doctor__user', 'admission').all()
        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())
        else:
            # Default to pending referrals
            qs = qs.filter(status='PENDING_ADMISSION')

        source_param = request.query_params.get('source')
        if source_param:
            qs = qs.filter(referral_source=source_param.upper())

        return Response(AdmissionReferralAdviceSerializer(qs, many=True).data)

    def post(self, request):
        data = request.data
        patient_id = data.get('patientId') or data.get('patient_id')
        patient = Patient.objects.filter(id=patient_id).first() if patient_id else None
        if not patient:
            return Response({'error': 'Valid patientId is required.'}, status=status.HTTP_400_BAD_REQUEST)

        doctor_id = data.get('referringDoctorId') or data.get('referring_doctor_id')
        doctor = DoctorProfile.objects.filter(id=doctor_id).first() if doctor_id else None

        referral = AdmissionReferralAdvice.objects.create(
            patient=patient,
            referring_doctor=doctor,
            referral_source=data.get('referralSource', 'OPD'),
            recommended_ward_type=data.get('recommendedWardType', 'General Ward'),
            priority=data.get('priority', 'ROUTINE'),
            provisional_diagnosis=data.get('provisionalDiagnosis', ''),
            clinical_notes=data.get('clinicalNotes', ''),
            status='PENDING_ADMISSION',
        )
        return Response(AdmissionReferralAdviceSerializer(referral).data, status=status.HTTP_201_CREATED)


class AttendantPassListCreateView(APIView):
    """Barcoded Attendant Passes for an Inpatient Admission."""
    permission_classes = [IpdOrReception]

    def get(self, request, pk):
        try:
            admission = InpatientAdmission.objects.get(pk=pk)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': 'Admission not found.'}, status=status.HTTP_404_NOT_FOUND)

        passes = admission.attendant_passes.all()
        return Response(AttendantPassSerializer(passes, many=True).data)

    def post(self, request, pk):
        try:
            admission = InpatientAdmission.objects.get(pk=pk)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': 'Admission not found.'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        # 9 Dec 2026 (gap §30.6 I2): a pass names the person it is for
        attendant_name = str(data.get('attendantName') or '').strip()
        if not attendant_name:
            return Response({'error': "Enter the attendant's name."}, status=status.HTTP_400_BAD_REQUEST)
        today_str = timezone.localtime().strftime('%Y%m%d')
        pass_num = next_doc(AttendantPassRecord, 'pass_number', f"PASS-{today_str}-", 4)

        pass_record = AttendantPassRecord.objects.create(
            admission=admission,
            pass_type=data.get('passType', AttendantPassType.VISITOR),
            pass_number=pass_num,
            pass_barcode=f"BAR-{pass_num}",
            attendant_name=attendant_name,
            attendant_relationship=data.get('attendantRelationship') or '',
            attendant_phone=data.get('attendantPhone', ''),
            attendant_govt_id_type=data.get('attendantGovtIdType') or '',
            attendant_govt_id_number=data.get('attendantGovtIdNumber', ''),
            valid_until=data.get('validUntil') or None,
            issued_by=request.user if request.user.is_authenticated else None,
        )
        return Response(AttendantPassSerializer(pass_record).data, status=status.HTTP_201_CREATED)


class AttendantPassActionView(APIView):
    """Security check-in scan or deactivation of attendant/visitor passes."""
    permission_classes = [IpdOrReception]

    def patch(self, request, pk):
        try:
            pass_record = AttendantPassRecord.objects.get(pk=pk)
        except AttendantPassRecord.DoesNotExist:
            return Response({'error': 'Attendant pass not found.'}, status=status.HTTP_404_NOT_FOUND)

        action = request.data.get('action')
        if action == 'TOGGLE_SECURITY_CHECKIN':
            pass_record.security_checked_in = not pass_record.security_checked_in
            pass_record.security_last_check = timezone.now() if pass_record.security_checked_in else None
            pass_record.save()
        elif action == 'DEACTIVATE':
            pass_record.is_active = False
            pass_record.save()
        elif 'isActive' in request.data:
            pass_record.is_active = bool(request.data['isActive'])
            pass_record.save()

        return Response(AttendantPassSerializer(pass_record).data)


class InpatientMLCView(APIView):
    """Medico-Legal Case Record & Police Intimation Slip metadata."""
    permission_classes = [IpdAdmissionsOrReception]

    def get(self, request, pk):
        try:
            admission = InpatientAdmission.objects.select_related('patient', 'mlc_record').get(pk=pk)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': 'Admission not found.'}, status=status.HTTP_404_NOT_FOUND)

        if not hasattr(admission, 'mlc_record'):
            return Response({'error': 'This admission is not tagged as a Medico-Legal Case (MLC).'}, status=status.HTTP_404_NOT_FOUND)

        return Response(InpatientMLCSerializer(admission.mlc_record).data)

    def patch(self, request, pk):
        try:
            admission = InpatientAdmission.objects.get(pk=pk)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': 'Admission not found.'}, status=status.HTTP_404_NOT_FOUND)

        mlc_record = getattr(admission, 'mlc_record', None)
        if not mlc_record:
            return Response({'error': 'No MLC record associated with this admission.'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        if 'intimationAcknowledgedBy' in data:
            mlc_record.intimation_acknowledged_by = data['intimationAcknowledgedBy']
            mlc_record.intimation_sent_at = timezone.now()
        if 'policeStationName' in data:
            mlc_record.police_station_name = data['policeStationName']
        if 'constableNameBadge' in data:
            mlc_record.constable_name_badge = data['constableNameBadge']
        if 'evidenceSealed' in data:
            mlc_record.evidence_sealed = bool(data['evidenceSealed'])
        if 'evidenceDescription' in data:
            mlc_record.evidence_description = data['evidenceDescription']
        if 'clinicalNotesSealed' in data:
            mlc_record.clinical_notes_sealed = data['clinicalNotesSealed']

        mlc_record.save()
        return Response(InpatientMLCSerializer(mlc_record).data)


class PatientWristbandView(APIView):
    """Generates thermal patient identification wristband printable payload."""
    permission_classes = [IpdOrReception]

    def get(self, request, pk):
        try:
            adm = InpatientAdmission.objects.select_related('patient', 'bed', 'bed__ward', 'admitting_doctor__user').get(pk=pk)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': 'Admission not found.'}, status=status.HTTP_404_NOT_FOUND)

        patient = adm.patient
        bed = adm.bed
        allergies = patient.allergies if isinstance(patient.allergies, list) else []

        payload = {
            'hospitalName': 'NORTH HOSPITAL & MEDICAL RESEARCH CENTER',
            'admissionNumber': adm.admission_number,
            'admissionBarcode': f"*{adm.admission_number}*",
            'uhid': patient.uhid,
            'uhidBarcode': f"*{patient.uhid}*",
            'patientName': f"{patient.first_name} {patient.last_name}".upper(),
            'gender': patient.gender,
            'dateOfBirth': patient.date_of_birth,
            'bloodGroup': patient.blood_group or 'Unknown',
            'ward': adm.ward_name,
            'bedNumber': bed.bed_number if bed else 'Unassigned',
            'admittingDoctor': f"Dr. {adm.admitting_doctor.user.get_full_name()}" if (adm.admitting_doctor and adm.admitting_doctor.user) else "Attending Physician",
            'admissionTimestamp': adm.admission_date.strftime('%d-%b-%Y %I:%M %p'),
            'allergies': allergies,
            'hasSevereAllergies': len(allergies) > 0,
            'isMlc': adm.is_mlc,
            'mlcNumber': adm.mlc_number,
            'isolationRequired': adm.isolation_required,
            'isolationType': adm.isolation_type,
        }
        return Response(payload)


class MARListView(APIView):
    permission_classes = [IpdCanWriteMAR]
    care_team_methods = {'GET'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk=None):
        # /mar (no admission in the path) is the create route; a GET there names the admission in ?admissionId=
        pk = pk or request.query_params.get('admissionId')
        if not pk:
            return Response({'error': 'admissionId is required'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            adm = InpatientAdmission.objects.get(pk=pk)
        except (InpatientAdmission.DoesNotExist, DjangoValidationError, ValueError):
            return Response({'error': 'Admission not found'}, status=status.HTTP_404_NOT_FOUND)
        return Response(MedicationAdministrationSerializer(adm.mar_records.all(), many=True).data)

    def post(self, request, pk=None):
        data = request.data
        admission_id = pk or data.get('admissionId')
        adm = InpatientAdmission.objects.filter(id=admission_id).first() if admission_id else None
        if not adm:
            return Response(
                {'error': 'Admission not found.' if admission_id else 'admissionId is required.'},
                status=status.HTTP_404_NOT_FOUND if admission_id else status.HTTP_400_BAD_REQUEST
            )
        # 9 Dec 2026 (gap §30.6 I2): a medicine record names the medicine; no drug, dose or time is filled in
        medication_name = str(data.get('medicationName') or '').strip()
        if not medication_name:
            return Response({'error': 'Enter the medicine.'}, status=status.HTTP_400_BAD_REQUEST)
        record = MedicationAdministration.objects.create(
            admission=adm,
            medication_name=medication_name,
            dosage=data.get('dosage') or '',
            scheduled_time=data.get('scheduledTime') or '',
            is_given=data.get('isGiven', False),
            remarks=data.get('remarks', ''),
        )
        return Response(MedicationAdministrationSerializer(record).data, status=status.HTTP_201_CREATED)


class MARToggleView(APIView):
    permission_classes = [IpdCanWriteMAR]

    def patch(self, request, pk):
        try:
            record = MedicationAdministration.objects.get(pk=pk)
        except MedicationAdministration.DoesNotExist:
            return Response({'error': 'MAR Record not found'}, status=status.HTTP_404_NOT_FOUND)

        record.is_given = not record.is_given
        record.administered_time = timezone.now() if record.is_given else None
        record.save()
        return Response(MedicationAdministrationSerializer(record).data)


class BedSanitizeView(APIView):
    """Terminal cleaning & sanitization sign-off: turns DIRTY_CLEANING bed into AVAILABLE."""
    permission_classes = [IpdCanWriteBedStatus]

    def post(self, request, pk):
        # Retired (bed-management Phase 5, 10 Nov 2026): a bed is freed only when Housekeeping has cleaned it and the
        # Ward Manager has checked it (POST /ipd/cleaning/{ticket}).
        return Response({'error': 'Housekeeping cleans the bed and the Ward Manager checks it (IPD → Bed status).'},
                        status=status.HTTP_410_GONE)


class DeviceAllocationListCreateView(APIView):
    """Movable biomedical equipment allocations (e.g. Infusion pumps, Ventilators, BiPAP, Air Mattresses)."""
    permission_classes = [IsIpdMember]

    def get(self, request):
        qs = BedsideBiomedicalDeviceAllocation.objects.select_related('bed', 'admission', 'admission__patient', 'allocated_by').all()
        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())
        device_type = request.query_params.get('device_type')
        if device_type:
            qs = qs.filter(device_type=device_type)
        bed_id = request.query_params.get('bed_id')
        if bed_id:
            qs = qs.filter(bed_id=bed_id)
        admission_id = request.query_params.get('admission_id')
        if admission_id:
            qs = qs.filter(admission_id=admission_id)
        return Response(BedsideBiomedicalDeviceAllocationSerializer(qs.order_by('-allocated_at'), many=True).data)

    def post(self, request):
        data = request.data
        bed_id = data.get('bedId') or data.get('bed_id')
        if not bed_id:
            return Response({'error': 'bedId is required'}, status=status.HTTP_400_BAD_REQUEST)
        bed = Bed.objects.filter(id=bed_id).first()
        if not bed:
            return Response({'error': 'Bed not found'}, status=status.HTTP_404_NOT_FOUND)

        admission_id = data.get('admissionId') or data.get('admission_id')
        admission = None
        if admission_id:
            admission = InpatientAdmission.objects.filter(id=admission_id).first()
        elif bed.status == BedStatus.OCCUPIED:
            admission = InpatientAdmission.objects.filter(bed=bed, status='ADMITTED').first()

        device_type = data.get('deviceType') or data.get('device_type', DeviceType.MULTIPARA_MONITOR)
        device_name = data.get('deviceName') or data.get('device_name') or dict(DeviceType.choices).get(device_type, 'Biomedical Device')

        allocation = BedsideBiomedicalDeviceAllocation.objects.create(
            bed=bed,
            admission=admission,
            device_type=device_type,
            device_name=device_name,
            asset_code=data.get('assetCode') or data.get('asset_code', ''),
            allocated_by=request.user if request.user.is_authenticated else None,
            daily_tariff=data.get('dailyTariff') or data.get('daily_tariff', 0.00),
            hourly_tariff=data.get('hourlyTariff') or data.get('hourly_tariff', 0.00),
            tariff_code=data.get('tariffCode') or data.get('tariff_code', ''),
            is_billable=data.get('isBillable', data.get('is_billable', True)),
            notes=data.get('notes', '')
        )
        return Response(BedsideBiomedicalDeviceAllocationSerializer(allocation).data, status=status.HTTP_201_CREATED)


class DeviceAllocationReleaseView(APIView):
    """Release a movable biomedical equipment back to central biomedical engineering / inventory."""
    permission_classes = [IpdCanWriteBedStatus]

    def post(self, request, pk):
        try:
            alloc = BedsideBiomedicalDeviceAllocation.objects.get(pk=pk)
        except BedsideBiomedicalDeviceAllocation.DoesNotExist:
            return Response({'error': 'Device allocation record not found'}, status=status.HTTP_404_NOT_FOUND)

        alloc.status = DeviceAllocationStatus.RELEASED
        alloc.released_at = timezone.now()
        alloc.notes = f"{alloc.notes}\nReleased by {request.user.get_full_name() or request.user.username} at {timezone.now()}".strip()
        alloc.save()
        return Response(BedsideBiomedicalDeviceAllocationSerializer(alloc).data)


def generate_code_blue_number():
    date_str = timezone.localtime().strftime('%Y%m%d')
    prefix = f"CB-{date_str}-"
    last_record = CodeBlueIncident.objects.filter(incident_number__startswith=prefix).order_by('-incident_number').first()
    if last_record:
        try:
            seq = int(last_record.incident_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


class _VitalsAccess(IpdCanWriteMAR):
    """Nurses and ward staff as before; and (21 Nov 2026) a doctor's assistant records vitals for their doctor's patient,
    which then wait for that doctor's sign."""
    def has_permission(self, request, view):
        from .permissions import care_team_access
        if request.method == 'POST' and getattr(request.user, 'role', None) == RoleType.DOCTOR_ASSISTANT:
            return care_team_access(request, view)
        return super().has_permission(request, view)


class InpatientVitalsListCreateView(APIView):
    """List & record bedside vitals with auto-calculated MEWS & deterioration risk categorization."""
    permission_classes = [_VitalsAccess]
    care_team_methods = {'GET'}   # a care-team doctor, for this admission only (doctor-access Phase 2)
    care_team_assistant_methods = {'GET', 'POST'}   # the doctor's assistant; POST waits for the doctor's sign (21 Nov 2026)

    def get(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)
        vitals = InpatientVitals.objects.filter(admission=admission).order_by('-recorded_at')
        return Response(InpatientVitalsSerializer(vitals, many=True).data)

    def post(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        # 9 Dec 2026 (gap §30.6 follow-up): every reading is one the nurse took; a missing one is asked for, not filled in
        reading = lambda *keys: next((str(data.get(k)).strip() for k in keys if str(data.get(k) or '').strip()), '')
        r = {'systolic': reading('systolicBp', 'systolic_bp'), 'diastolic': reading('diastolicBp', 'diastolic_bp'),
             'pulse': reading('pulseBpm', 'heartRateBpm', 'heart_rate_bpm'),
             'rr': reading('respiratoryRate', 'respiratoryRateBpm', 'respiratory_rate_bpm'),
             'temp': reading('temperatureF', 'temperature_f'), 'spo2': reading('spo2Percent', 'spo2_percent')}
        missing = [name for name, keys in (('blood pressure', ('systolic', 'diastolic')), ('pulse', ('pulse',)), ('breathing rate', ('rr',)),
                                           ('temperature', ('temp',)), ('SpO2', ('spo2',))) if any(not r[k] for k in keys)]
        if missing:
            return Response({'error': f"Enter the {', '.join(missing)} reading{'s' if len(missing) > 1 else ''}."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            vital = InpatientVitals(
                admission=admission,
                nurse=request.user if request.user.is_authenticated else None,
                systolic_bp=int(r['systolic']),
                diastolic_bp=int(r['diastolic']),
                pulse_bpm=int(r['pulse']),
                respiratory_rate=int(r['rr']),
                temperature_f=Decimal(r['temp']),
                spo2_percent=int(r['spo2']),
                avpu_response=data.get('avpuResponse') or data.get('avpu_response', 'ALERT'),
                pain_score=int(data.get('painScore') or data.get('pain_score', 0)),
                clinical_notes=data.get('clinicalNotes') or data.get('nurseNotes') or data.get('nurse_notes', '')
            )
            if request.user.role == RoleType.DOCTOR_ASSISTANT:
                from . import cosign
                try:
                    vital.for_doctor = cosign.vitals_doctor(request.user, admission)
                except cosign.CosignError as e:
                    return Response({'error': str(e)}, status=e.status)
                vital.cosign_status = 'PENDING'
            vital.save()
            if vital.cosign_status == 'PENDING':
                from apps.audit.models import AuditLog
                AuditLog.objects.create(action='IPD_ENTERED_FOR_DOCTOR', entity_name='InpatientVitals', entity_id=str(vital.id),
                                        performed_by=request.user, details={'kind': 'vitals', 'mode': 'ON_BEHALF',
                                                                            'for': vital.for_doctor.user.get_full_name(),
                                                                            'admission': admission.admission_number})
            return Response(InpatientVitalsSerializer(vital).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': f'Failed to record vitals: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)


class DeterioratingPatientsView(APIView):
    """Returns active inpatients with high MEWS scores (MEWS >= 4, Yellow Watch / Orange Urgent / Red Critical)."""
    permission_classes = [IsIpdMember]

    def get(self, request):
        qs = admissions_for_list().filter(status='ADMITTED')

        ward_id = request.query_params.get('ward_id')
        if ward_id:
            qs = qs.filter(current_ward_id=ward_id)

        min_mews = int(request.query_params.get('min_mews', 4))
        deteriorating = []
        for adm in qs:
            latest_vital = InpatientAdmissionSerializer._latest_vital(adm)
            if latest_vital and latest_vital.mews_score >= min_mews:
                deteriorating.append(adm)

        return Response(InpatientAdmissionSerializer(deteriorating, many=True).data)


class InpatientRiskAssessmentListCreateView(APIView):
    """Clinical Risk Assessments: Morse Fall Scale & Braden Pressure Ulcer Score."""
    permission_classes = [IpdCanWriteMAR]
    care_team_methods = {'GET'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        qs = InpatientRiskAssessment.objects.filter(admission=admission)
        assessment_type = request.query_params.get('type')
        if assessment_type:
            qs = qs.filter(assessment_type=assessment_type)

        return Response(InpatientRiskAssessmentSerializer(qs.order_by('-assessed_at'), many=True).data)

    def post(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        assessment_type = data.get('assessmentType') or data.get('assessment_type')
        if assessment_type not in (RiskAssessmentType.MORSE_FALL, RiskAssessmentType.BRADEN_PRESSURE_ULCER):
            return Response(
                {'error': f"Invalid assessment type. Must be {RiskAssessmentType.MORSE_FALL} or {RiskAssessmentType.BRADEN_PRESSURE_ULCER}"},
                status=status.HTTP_400_BAD_REQUEST
            )

        score = int(data.get('score', 0))
        breakdown = data.get('scoringBreakdownJson') or data.get('scoring_breakdown_json', {})
        interventions = data.get('actionPlanInterventionsJson') or data.get('action_plan_interventions_json', [])

        # Auto-compute risk level if not explicitly provided
        if assessment_type == RiskAssessmentType.MORSE_FALL:
            if score >= 51:
                risk_level = RiskLevel.HIGH
                if not interventions:
                    interventions = ["Bed side-rails up at all times", "Yellow fall risk wristband applied", "Low bed height activated", "Assisted ambulation only"]
            elif score >= 25:
                risk_level = RiskLevel.MODERATE
            else:
                risk_level = RiskLevel.LOW
        else:  # Braden Scale: Score <= 12 is High Risk
            if score <= 12:
                risk_level = RiskLevel.HIGH
                if not interventions:
                    interventions = ["2-hourly turning and repositioning schedule", "Alpha alternating air mattress requisition", "Moisture barrier cream application"]
            elif score <= 14:
                risk_level = RiskLevel.MODERATE
            elif score <= 18:
                risk_level = RiskLevel.LOW
            else:
                risk_level = RiskLevel.NO_RISK

        risk_level = data.get('riskLevel') or data.get('risk_level') or risk_level

        assessment = InpatientRiskAssessment.objects.create(
            admission=admission,
            assessment_type=assessment_type,
            score=score,
            risk_level=risk_level,
            scoring_breakdown_json=breakdown,
            action_plan_interventions_json=interventions,
            assessed_by=request.user if request.user.is_authenticated else None,
            next_reassessment_due=data.get('nextReassessmentDue') or data.get('next_reassessment_due')
        )
        return Response(InpatientRiskAssessmentSerializer(assessment).data, status=status.HTTP_201_CREATED)


class CodeBlueListCreateView(APIView):
    """Trigger or list active Code Blue Emergency Resuscitation Incidents."""
    permission_classes = [IsIpdMember]

    def get(self, request):
        qs = CodeBlueIncident.objects.select_related(
            'ward', 'bed', 'admission', 'admission__patient', 'triggered_by', 'lead_anesthetist__user'
        ).all()
        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())
        return Response(CodeBlueIncidentSerializer(qs.order_by('-triggered_at')[:50], many=True).data)

    def post(self, request):
        data = request.data
        ward_id = data.get('wardId') or data.get('ward_id')
        bed_id = data.get('bedId') or data.get('bed_id')
        admission_id = data.get('admissionId') or data.get('admission_id')

        ward = Ward.objects.filter(id=ward_id).first() if ward_id else None
        bed = Bed.objects.filter(id=bed_id).first() if bed_id else None
        admission = InpatientAdmission.objects.filter(id=admission_id).first() if admission_id else None

        if not ward and bed:
            ward = bed.ward
        if not ward and admission and admission.bed:
            ward = admission.bed.ward
        if not ward:
            # Fallback to first active ward
            ward = Ward.objects.first()

        if not bed and admission:
            bed = admission.bed
        if not admission and bed:
            admission = InpatientAdmission.objects.filter(bed=bed, status='ADMITTED').first()

        incident = CodeBlueIncident.objects.create(
            incident_number=generate_code_blue_number(),
            ward=ward,
            bed=bed,
            admission=admission,
            triggered_by=request.user if request.user.is_authenticated else None,
            status=CodeBlueStatus.ACTIVE,
            resuscitation_notes=data.get('resuscitationNotes') or data.get('resuscitation_notes', 'Code Blue crash broadcast triggered.')
        )
        return Response(CodeBlueIncidentSerializer(incident).data, status=status.HTTP_201_CREATED)


class CodeBlueActionView(APIView):
    """Update status, CPR metrics, defibrillator shocks, and resolution for a Code Blue incident."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        incident = CodeBlueIncident.objects.filter(pk=pk).first()
        if not incident:
            return Response({'error': 'Code Blue incident not found'}, status=status.HTTP_404_NOT_FOUND)
        return Response(CodeBlueIncidentSerializer(incident).data)

    def patch(self, request, pk):
        incident = CodeBlueIncident.objects.filter(pk=pk).first()
        if not incident:
            return Response({'error': 'Code Blue incident not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        if 'status' in data:
            incident.status = data['status']
            if data['status'] != CodeBlueStatus.ACTIVE and not incident.resolved_at:
                incident.resolved_at = timezone.now()

        if 'cprDurationMinutes' in data or 'cpr_duration_minutes' in data:
            incident.cpr_duration_minutes = int(data.get('cprDurationMinutes') or data.get('cpr_duration_minutes', 0))

        if 'defibrillatorShocksCount' in data or 'defibrillator_shocks_count' in data:
            incident.defibrillator_shocks_count = int(data.get('defibrillatorShocksCount') or data.get('defibrillator_shocks_count', 0))

        if 'leadAnesthetistId' in data or 'lead_anesthetist_id' in data:
            anesthetist_id = data.get('leadAnesthetistId') or data.get('lead_anesthetist_id')
            incident.lead_anesthetist = DoctorProfile.objects.filter(id=anesthetist_id).first()

        if 'responderArrivalAt' in data or 'responder_arrival_at' in data:
            incident.responder_arrival_at = data.get('responderArrivalAt') or data.get('responder_arrival_at')

        if 'resuscitationNotes' in data or 'resuscitation_notes' in data:
            notes = data.get('resuscitationNotes') or data.get('resuscitation_notes')
            incident.resuscitation_notes = f"{incident.resuscitation_notes}\n{notes}".strip()

        incident.save()
        return Response(CodeBlueIncidentSerializer(incident).data)


class InpatientFluidBalanceView(APIView):
    """Record and list 24-hour Intake and Output fluid records."""
    permission_classes = [IpdCanWriteMAR]
    care_team_methods = {'GET'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)
        records = InpatientFluidBalanceRecord.objects.filter(admission=admission).order_by('-recorded_at')
        return Response(InpatientFluidBalanceRecordSerializer(records, many=True).data)

    def post(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        record = InpatientFluidBalanceRecord(
            admission=admission,
            nurse=request.user if request.user.is_authenticated else None,
            intake_oral_ml=Decimal(str(data.get('intakeOralMl') or data.get('intake_oral_ml', '0.00'))),
            intake_iv_ml=Decimal(str(data.get('intakeIvMl') or data.get('intake_iv_ml', '0.00'))),
            intake_tube_ml=Decimal(str(data.get('intakeTubeMl') or data.get('intake_tube_ml', '0.00'))),
            intake_blood_ml=Decimal(str(data.get('intakeBloodMl') or data.get('intake_blood_ml', '0.00'))),
            output_urine_ml=Decimal(str(data.get('outputUrineMl') or data.get('output_urine_ml', '0.00'))),
            output_drain_ml=Decimal(str(data.get('outputDrainMl') or data.get('output_drain_ml', '0.00'))),
            output_vomitus_ml=Decimal(str(data.get('outputVomitusMl') or data.get('output_vomitus_ml', '0.00'))),
            output_stool_ml=Decimal(str(data.get('outputStoolMl') or data.get('output_stool_ml', '0.00'))),
            output_aspirate_ml=Decimal(str(data.get('outputAspirateMl') or data.get('output_aspirate_ml', '0.00'))),
            remarks=data.get('remarks', '')
        )
        record.save()
        return Response(InpatientFluidBalanceRecordSerializer(record).data, status=status.HTTP_201_CREATED)


class InpatientShiftHandoverListCreateView(APIView):
    """SBAR (Situation, Background, Assessment, Recommendation) structured shift handovers."""
    permission_classes = [IpdCanWriteMAR]

    def get(self, request):
        qs = InpatientShiftHandover.objects.select_related(
            'admission', 'admission__patient', 'admission__bed', 'ward', 'outgoing_nurse', 'incoming_nurse'
        ).all()
        ward_id = request.query_params.get('ward_id')
        if ward_id:
            qs = qs.filter(ward_id=ward_id)
        admission_id = request.query_params.get('admission_id')
        if admission_id:
            qs = qs.filter(admission_id=admission_id)
        shift_date = request.query_params.get('shift_date')
        if shift_date:
            qs = qs.filter(shift_date=shift_date)
        return Response(InpatientShiftHandoverSerializer(qs.order_by('-created_at')[:50], many=True).data)

    def post(self, request):
        data = request.data
        admission_id = data.get('admissionId') or data.get('admission_id')
        admission = InpatientAdmission.objects.filter(id=admission_id).first()
        if not admission:
            return Response({'error': 'A valid admissionId is required'}, status=status.HTTP_400_BAD_REQUEST)

        ward = admission.current_ward or (admission.bed.ward if admission.bed else None) or Ward.objects.first()

        handover = InpatientShiftHandover.objects.create(
            admission=admission,
            ward=ward,
            shift_date=data.get('shiftDate') or data.get('shift_date') or timezone.localdate(),
            shift_code=data.get('shiftCode') or data.get('shift_code', 'MORNING'),
            outgoing_nurse=request.user if request.user.is_authenticated else admission.admitting_doctor.user,
            situation=data.get('situation', ''),
            background=data.get('background', ''),
            assessment=data.get('assessment', ''),
            recommendation=data.get('recommendation', '')
        )
        return Response(InpatientShiftHandoverSerializer(handover).data, status=status.HTTP_201_CREATED)


class InpatientShiftHandoverAcknowledgeView(APIView):
    """Digital receipt signature by incoming shift nurse."""
    permission_classes = [IpdCanWriteMAR]

    def post(self, request, pk):
        handover = InpatientShiftHandover.objects.filter(pk=pk).first()
        if not handover:
            return Response({'error': 'Handover record not found'}, status=status.HTTP_404_NOT_FOUND)

        handover.incoming_nurse = request.user if request.user.is_authenticated else None
        handover.acknowledged_at = timezone.now()
        handover.save()
        return Response(InpatientShiftHandoverSerializer(handover).data)


class BedTransferView(APIView):
    """Bed transfer with proration snapshot and dirty bed status flip."""
    permission_classes = [IpdCanWriteBedStatus]

    def post(self, request, pk):
        admission = InpatientAdmission.objects.select_related('bed', 'bed__ward', 'current_ward').filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission not found'}, status=status.HTTP_404_NOT_FOUND)

        # a patient on a ward bed may move (post-op step-down from ICU is the common case); not while in theatre, and
        # not once the discharge has started
        if admission.status not in ('ADMITTED', 'OBSERVATION', 'PRE_OP', 'POST_OP'):
            return Response({'error': f'Patient admission status is {admission.get_status_display()}. A bed move is for a patient on the ward '
                                      '(not in theatre, not once the discharge has started).'}, status=status.HTTP_400_BAD_REQUEST)

        data = request.data
        to_bed_id = data.get('toBedId') or data.get('to_bed_id')
        if not to_bed_id:
            return Response({'error': 'Target toBedId is required'}, status=status.HTTP_400_BAD_REQUEST)

        to_bed = Bed.objects.select_related('ward').filter(id=to_bed_id).first()
        if not to_bed:
            return Response({'error': 'Target bed not found'}, status=status.HTTP_404_NOT_FOUND)

        if to_bed.status == BedStatus.OCCUPIED:
            return Response({'error': f'Bed {to_bed.bed_number} is already OCCUPIED.'}, status=status.HTTP_400_BAD_REQUEST)
        if not to_bed.ward:
            return Response({'error': f'Bed {to_bed.bed_number} is not in any ward. Put it in a ward (Campus) first.'},
                            status=status.HTTP_400_BAD_REQUEST)
        # the same rule as admitting (review fix, 8 Dec 2026): a client hospital moves nobody to a bed Billing has not priced
        from apps.onboarding.brand import is_client
        if is_client():
            from apps.billing.services import IPDRunningLedgerService
            if IPDRunningLedgerService.bed_tariff(to_bed) is None:
                return Response({'error': f'Bed {to_bed.bed_number} has no price yet. The Billing Admin sets the price for '
                                          f'"{(to_bed.bed_type or "standard").replace("_", " ").lower()}" beds in Billing → Tariff master; then move the patient.'},
                                status=status.HTTP_400_BAD_REQUEST)

        transfer_reason = data.get('transferReason') or data.get('transfer_reason') or ''

        with transaction.atomic():
            # claim the target bed atomically (the same race as admitting: two transfers into one bed)
            # bed-management: a move takes a free bed only (never dirty, maintenance or someone's reserved bed)
            if not Bed.objects.filter(id=to_bed.id, status=BedStatus.AVAILABLE).update(status=BedStatus.OCCUPIED):
                return Response({'error': f'Bed {to_bed.bed_number} is not free ({Bed.objects.get(id=to_bed.id).get_status_display().lower()}). '
                                          'Choose a free bed.'}, status=status.HTTP_409_CONFLICT)
            from_bed = admission.bed
            from_ward = admission.current_ward or (from_bed.ward if from_bed else None)

            # Mark old bed as DIRTY_CLEANING
            if from_bed:
                from_bed.status = BedStatus.DIRTY_CLEANING
                from_bed.current_patient_name = None
                from_bed.current_patient_uhid = None
                from_bed.current_admission_number = None
                from_bed.occupied_since = None
                from_bed.save()
                from .cleaning import open_ticket   # Housekeeping sees the vacated bed (Phase 5)
                open_ticket(from_bed, admission, note=f'Patient moved to {to_bed.bed_number}')

            # Mark target bed as OCCUPIED
            to_bed.status = BedStatus.OCCUPIED
            to_bed.current_patient_name = f"{admission.patient.first_name} {admission.patient.last_name}"
            to_bed.current_patient_uhid = admission.patient.uhid
            to_bed.current_admission_number = admission.admission_number
            to_bed.occupied_since = timezone.now()
            to_bed.save()

            # Record transfer history
            transfer_record = BedTransferHistory.objects.create(
                admission=admission,
                from_ward=from_ward,
                to_ward=to_bed.ward,
                from_bed=from_bed,
                to_bed=to_bed,
                transfer_reason=transfer_reason,
                transferred_at=timezone.now(),
                transferred_by=request.user if request.user.is_authenticated else None,
                from_bed_daily_tariff=from_bed.daily_tariff if from_bed else Decimal('0.00'),
                to_bed_daily_tariff=to_bed.daily_tariff
            )

            # Update admission
            admission.bed = to_bed
            admission.current_ward = to_bed.ward
            admission.ward_name = to_bed.ward.name
            admission.save()

        return Response({
            'message': f"Patient successfully transferred to {to_bed.ward.name} Bed {to_bed.bed_number}. Previous bed marked DIRTY_CLEANING.",
            'admission': InpatientAdmissionSerializer(admission).data,
            'transferHistory': BedTransferHistorySerializer(transfer_record).data
        }, status=status.HTTP_200_OK)


# -------------------------------------------------------------------------
# Phase 4 Views: Clinical Rounds (SOAP), CPOE Directives & Cross-Consults
# -------------------------------------------------------------------------

class ClinicalRoundListCreateView(APIView):
    """Doctor Daily Inpatient Rounds with structured SOAP progress notes and CPOE directives."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET', 'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)
    care_team_assistant_methods = {'GET', 'POST'}   # the doctor's assistant (doctor-access Phase 6)

    def get(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        rounds = InpatientClinicalRound.objects.filter(admission=admission).select_related(
            'doctor__user', 'admission__patient', 'admission__bed'
        ).prefetch_related('directives', 'directives__ordered_by__user').order_by('-round_timestamp')

        return Response(InpatientClinicalRoundSerializer(rounds, many=True).data)

    def post(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data

        # Whose note it is (doctor-access Phase 6): the doctor's own, or entered for a care-team doctor by a doctor or
        # by that doctor's assistant, waiting for the co-sign. Never put under a doctor's name silently.
        from . import cosign
        try:
            doctor, mode = cosign.author(request.user, admission, cosign.ROUND, data.get('doctorId') or data.get('doctor_id'))
        except cosign.CosignError as e:
            return Response({'error': str(e)}, status=e.status)
        if data.get('directives') and request.user.role == 'DOCTOR_ASSISTANT':
            return Response({'error': 'An assistant writes the note; orders are entered by a doctor or as a nurse\'s verbal order.'},
                            status=status.HTTP_403_FORBIDDEN)

        round_type = data.get('roundType') or data.get('round_type', RoundType.REGULAR_VISIT)
        subjective = data.get('subjectiveNotes') or data.get('subjective_notes', '')
        objective = data.get('objectiveFindings') or data.get('objective_findings', '')
        assessment = data.get('assessment', '')
        plan = data.get('planOfCare') or data.get('plan_of_care', '')

        code_status = data.get('codeStatus') or data.get('code_status', ResuscitationCodeStatus.FULL_CODE)
        code_notes = data.get('codeStatusDiscussionNotes') or data.get('code_status_discussion_notes', '')
        code_confirmed = data.get('codeStatusConfirmedWith') or data.get('code_status_confirmed_with', '')

        is_billable = bool(data.get('isBillable', data.get('is_billable', True)))
        # I4: the doctor's own fee, else none (never a made-up amount)
        visit_fee = Decimal(str(data.get('visitFee') or data.get('visit_fee') or (doctor.consultation_fee if doctor else '0.00')))

        with transaction.atomic():
            round_obj = InpatientClinicalRound(
                admission=admission,
                doctor=doctor,
                round_type=round_type,
                round_timestamp=data.get('roundTimestamp') or data.get('round_timestamp') or timezone.now(),
                subjective_notes=subjective,
                objective_findings=objective,
                assessment=assessment,
                plan_of_care=plan,
                code_status=code_status,
                code_status_discussion_notes=code_notes,
                code_status_confirmed_with=code_confirmed,
                is_billable=is_billable,
                visit_fee=visit_fee,
                billed_charge_id=data.get('billedChargeId') or data.get('billed_charge_id', '')
            )
            cosign.stamp(round_obj, request.user, mode)
            round_obj.save()
            cosign.audit_entry(round_obj, cosign.ROUND, request.user)

            # CPOE Directives embedded in the round
            directives_data = data.get('directives', [])
            for d in directives_data:
                order_type = d.get('orderType') or d.get('order_type', CpoeOrderType.NURSING_CARE)
                directive_text = d.get('directiveText') or d.get('directive_text', '')
                diet_cat = d.get('dietCategory') or d.get('diet_category')
                oxygen_device = d.get('oxygenDevice') or d.get('oxygen_device', CpoeOxygenDevice.ROOM_AIR)
                oxygen_flow = Decimal(str(d.get('oxygenFlowLpm') or d.get('oxygen_flow_lpm', '0.0')))
                target_spo2 = int(d.get('targetSpo2Percent') or d.get('target_spo2_percent', 95))
                activity_limit = d.get('activityLimit') or d.get('activity_limit', CpoeActivityLimit.AMBULATE_AS_TOLERATED)

                directive = InpatientCpoeDirective(
                    admission=admission,
                    clinical_round=round_obj,
                    ordered_by=doctor,
                    order_type=order_type,
                    directive_text=directive_text,
                    diet_category=diet_cat,
                    oxygen_device=oxygen_device,
                    oxygen_flow_lpm=oxygen_flow,
                    target_spo2_percent=target_spo2,
                    activity_limit=activity_limit,
                    is_active=True,
                    start_time=timezone.now()
                )
                cosign.stamp(directive, request.user, mode)   # an order inside the note shares the note's co-sign
                directive.save()

                # Auto-sync diet category to admission if diet directive
                if order_type == CpoeOrderType.DIET and diet_cat and diet_cat in dict(DietCategory.choices):
                    admission.diet_category = diet_cat
                    admission.save(update_fields=['diet_category'])

        return Response(InpatientClinicalRoundSerializer(round_obj).data, status=status.HTTP_201_CREATED)


class ClinicalRoundDetailView(APIView):
    """Retrieve detail of a specific clinical progress round note."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET'}   # a care-team doctor, for this admission only (doctor-access Phase 2)
    care_team_model = InpatientClinicalRound

    def get(self, request, pk):
        round_obj = InpatientClinicalRound.objects.filter(pk=pk).select_related(
            'doctor__user', 'admission__patient', 'admission__bed'
        ).prefetch_related('directives', 'directives__ordered_by__user').first()

        if not round_obj:
            return Response({'error': 'Clinical round not found'}, status=status.HTTP_404_NOT_FOUND)

        return Response(InpatientClinicalRoundSerializer(round_obj).data)


class CpoeDirectiveListCreateView(APIView):
    """Inpatient CPOE Directives (Diet Orders, Oxygen Therapy, Activity, Nursing Protocols)."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET', 'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        qs = InpatientCpoeDirective.objects.filter(admission=admission).select_related(
            'ordered_by__user', 'discontinued_by'
        )

        active_only = request.query_params.get('active_only')
        if active_only and active_only.lower() in ('true', '1'):
            qs = qs.filter(is_active=True)

        order_type = request.query_params.get('type')
        if order_type:
            qs = qs.filter(order_type=order_type)

        return Response(InpatientCpoeDirectiveSerializer(qs.order_by('-created_at'), many=True).data)

    def post(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        # Whose order it is (doctor-access Phase 6): the doctor's own; a doctor's for a care-team doctor; or a nurse's
        # verbal order after reading it back. In force at once, waiting for the doctor's co-sign.
        from . import cosign
        try:
            doctor, mode = cosign.author(request.user, admission, cosign.CPOE, data.get('orderedById') or data.get('ordered_by_id'),
                                         verbal=bool(data.get('verbalOrder')), read_back=bool(data.get('readBack')))
        except cosign.CosignError as e:
            return Response({'error': str(e)}, status=e.status)

        order_type = data.get('orderType') or data.get('order_type', CpoeOrderType.NURSING_CARE)
        directive_text = data.get('directiveText') or data.get('directive_text', '')
        diet_cat = data.get('dietCategory') or data.get('diet_category')
        oxygen_device = data.get('oxygenDevice') or data.get('oxygen_device', CpoeOxygenDevice.ROOM_AIR)
        oxygen_flow = Decimal(str(data.get('oxygenFlowLpm') or data.get('oxygen_flow_lpm', '0.0')))
        target_spo2 = int(data.get('targetSpo2Percent') or data.get('target_spo2_percent', 95))
        activity_limit = data.get('activityLimit') or data.get('activity_limit', CpoeActivityLimit.AMBULATE_AS_TOLERATED)

        with transaction.atomic():
            directive = InpatientCpoeDirective(
                admission=admission,
                ordered_by=doctor,
                order_type=order_type,
                directive_text=directive_text,
                diet_category=diet_cat,
                oxygen_device=oxygen_device,
                oxygen_flow_lpm=oxygen_flow,
                target_spo2_percent=target_spo2,
                activity_limit=activity_limit,
                is_active=True,
                start_time=timezone.now()
            )
            cosign.stamp(directive, request.user, mode)
            directive.save()
            cosign.audit_entry(directive, cosign.CPOE, request.user)

            # Auto-sync diet category to admission
            if order_type == CpoeOrderType.DIET and diet_cat and diet_cat in dict(DietCategory.choices):
                admission.diet_category = diet_cat
                admission.save(update_fields=['diet_category'])

        return Response(InpatientCpoeDirectiveSerializer(directive).data, status=status.HTTP_201_CREATED)


class CpoeDirectiveDiscontinueView(APIView):
    """Discontinue an active CPOE clinical directive."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)
    care_team_model = InpatientCpoeDirective

    def post(self, request, pk):
        directive = InpatientCpoeDirective.objects.filter(pk=pk).first()
        if not directive:
            return Response({'error': 'CPOE directive not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        directive.is_active = False
        directive.discontinued_at = timezone.now()
        directive.discontinued_by = request.user if request.user.is_authenticated else None
        directive.discontinuation_reason = data.get('reason', 'Discontinued by clinician')
        directive.save()

        return Response(InpatientCpoeDirectiveSerializer(directive).data)


class CrossConsultationListCreateView(APIView):
    """Specialist Cross-Consultation Requests (e.g. Cardiology consult for post-op surgical patient)."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET', 'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk=None):
        if pk:
            admission = InpatientAdmission.objects.filter(pk=pk).first()
            if not admission:
                return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)
            qs = InpatientCrossConsultation.objects.filter(admission=admission)
        else:
            qs = InpatientCrossConsultation.objects.all()

        specialty = request.query_params.get('specialty')
        if specialty:
            qs = qs.filter(target_specialty__icontains=specialty)

        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())

        priority = request.query_params.get('priority')
        if priority:
            qs = qs.filter(priority=priority.upper())

        qs = qs.select_related(
            'admission__patient', 'admission__bed', 'requesting_doctor__user', 'target_doctor__user'
        ).order_by('-created_at')

        return Response(InpatientCrossConsultationSerializer(qs[:50], many=True).data)

    def post(self, request, pk=None):
        data = request.data
        admission_id = pk or data.get('admissionId') or data.get('admission_id')
        admission = InpatientAdmission.objects.filter(id=admission_id).first()
        if not admission:
            return Response({'error': 'A valid admissionId is required'}, status=status.HTTP_400_BAD_REQUEST)

        requesting_doctor_id = data.get('requestingDoctorId') or data.get('requesting_doctor_id')
        req_doc = None
        if requesting_doctor_id:
            req_doc = DoctorProfile.objects.filter(id=requesting_doctor_id).first()
        elif hasattr(request.user, 'doctor_profile'):
            req_doc = request.user.doctor_profile
        elif admission.admitting_doctor:
            req_doc = admission.admitting_doctor
        else:
            req_doc = DoctorProfile.objects.first()

        target_specialty = str(data.get('targetSpecialty') or data.get('target_specialty') or '').strip()
        if not target_specialty:
            return Response({'error': 'Choose the specialty to consult.'}, status=status.HTTP_400_BAD_REQUEST)
        target_doc_id = data.get('targetDoctorId') or data.get('target_doctor_id')
        target_doc = DoctorProfile.objects.filter(id=target_doc_id).first() if target_doc_id else None

        priority = data.get('priority', ConsultationPriority.ROUTINE)
        clinical_question = data.get('clinicalQuestion') or data.get('clinical_question', '')
        consult_fee = Decimal(str(data.get('consultationFee') or data.get('consultation_fee') or (target_doc.consultation_fee if target_doc else '0.00')))

        consult = InpatientCrossConsultation.objects.create(
            admission=admission,
            requesting_doctor=req_doc,
            target_specialty=target_specialty,
            target_doctor=target_doc,
            priority=priority,
            clinical_question=clinical_question,
            consultation_fee=consult_fee,
            status=CrossConsultationStatus.REQUESTED
        )
        return Response(InpatientCrossConsultationSerializer(consult).data, status=status.HTTP_201_CREATED)


class CrossConsultationActionView(APIView):
    """Specialist acknowledges, completes findings & directives, or cancels cross-consult."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        consult = InpatientCrossConsultation.objects.filter(pk=pk).select_related(
            'admission__patient', 'admission__bed', 'requesting_doctor__user', 'target_doctor__user'
        ).first()
        if not consult:
            return Response({'error': 'Cross consultation record not found'}, status=status.HTTP_404_NOT_FOUND)

        return Response(InpatientCrossConsultationSerializer(consult).data)

    def patch(self, request, pk):
        consult = InpatientCrossConsultation.objects.filter(pk=pk).first()
        if not consult:
            return Response({'error': 'Cross consultation record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        if 'status' in data:
            consult.status = data['status']
            if data['status'] == CrossConsultationStatus.SEEN_COMPLETED and not consult.seen_at:
                consult.seen_at = timezone.now()

        if 'specialistFindings' in data or 'specialist_findings' in data:
            consult.specialist_findings = data.get('specialistFindings') or data.get('specialist_findings', '')

        if 'specialistRecommendations' in data or 'specialist_recommendations' in data:
            consult.specialist_recommendations = data.get('specialistRecommendations') or data.get('specialist_recommendations', '')

        if 'targetDoctorId' in data or 'target_doctor_id' in data:
            doc_id = data.get('targetDoctorId') or data.get('target_doctor_id')
            consult.target_doctor = DoctorProfile.objects.filter(id=doc_id).first()

        consult.save()
        return Response(InpatientCrossConsultationSerializer(consult).data)


def check_inpatient_allergy(patient, medicine_name):
    """
    Checks if patient has a documented allergy matching medicine_name or its cross-reactive drug class.
    Returns (has_conflict, matched_allergen, details)
    """
    if not patient or not hasattr(patient, 'allergies') or not patient.allergies:
        return False, None, ""

    patient_allergies = []
    for a in patient.allergies:
        if isinstance(a, str) and a.strip():
            patient_allergies.append(a.strip())
        elif isinstance(a, dict):
            val = a.get('allergen') or a.get('name') or ''
            if val.strip():
                patient_allergies.append(val.strip())

    if not patient_allergies:
        return False, None, ""

    med_lower = medicine_name.lower().strip()
    cross_map = getattr(PharmacyAllergyService, 'CROSS_REACTIVITY_MAP', {})

    for allergen in patient_allergies:
        al_lower = allergen.lower().strip()
        # Direct substring match
        if al_lower in med_lower or med_lower in al_lower:
            return True, allergen, f"Documented allergy match: Patient has a recorded allergy to '{allergen}'."

        # Cross-reactivity mapping
        related_drugs = cross_map.get(al_lower, [])
        for related in related_drugs:
            if related in med_lower:
                return True, allergen, f"Pharmacological cross-reactivity: Known allergy to '{allergen}' cross-reacts with prescribed medication ('{related}')."

    return False, None, ""


class InpatientMedicationOrderListCreateView(APIView):
    """Inpatient Doctor Prescription Orders with Hard Allergy Stop Enforcement."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET', 'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        qs = InpatientMedicationOrder.objects.filter(admission=admission).select_related(
            'prescribed_by__user', 'discontinued_by', 'allergy_overridden_by'
        )
        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())

        return Response(InpatientMedicationOrderSerializer(qs.order_by('-created_at'), many=True).data)

    def post(self, request, pk):
        admission = InpatientAdmission.objects.filter(pk=pk).select_related('patient', 'bed', 'admitting_doctor').first()
        if not admission:
            return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        doctor_id = data.get('prescribedById') or data.get('prescribed_by_id')
        doctor = None
        if doctor_id:
            doctor = DoctorProfile.objects.filter(id=doctor_id).first()
        elif hasattr(request.user, 'doctor_profile'):
            doctor = request.user.doctor_profile
        elif admission.admitting_doctor:
            doctor = admission.admitting_doctor
        else:
            doctor = DoctorProfile.objects.first()

        medicine_name = (data.get('medicineName') or data.get('medicine_name', '')).strip()
        # strict formulary: the medicine is picked from the pharmacy's own list (inventory.PharmacyMedicine). Its name is
        # the list's name, the order is linked to the item, and the item's controlled / high-risk flags always apply.
        # A client hospital refuses a typed name; the demo still accepts one (its data has no item ids).
        medicine = None
        medicine_id = str(data.get('medicineId') or data.get('medicine_id') or '').strip()
        if medicine_id:
            import uuid as _uuid
            from apps.inventory.models import PharmacyMedicine
            try:
                medicine = PharmacyMedicine.objects.filter(id=_uuid.UUID(medicine_id), is_active=True).first()
            except ValueError:
                medicine = None
            if medicine is None:
                return Response({'error': 'That medicine is not in the pharmacy list (or was archived). Choose it again from the list.'},
                                status=status.HTTP_400_BAD_REQUEST)
            medicine_name = medicine.name
        else:
            from apps.onboarding.brand import is_client
            if is_client():
                return Response({'error': 'Choose the medicine from the pharmacy list. A medicine that is not in the list '
                                          'is added by the Pharmacy Admin first.'}, status=status.HTTP_400_BAD_REQUEST)
        if not medicine_name:
            return Response({'error': 'medicineName is required.'}, status=status.HTTP_400_BAD_REQUEST)

        dosage = data.get('dosage', '1 dose')
        route = data.get('route', InpatientMedicationRoute.ORAL)
        frequency = data.get('frequency', InpatientMedicationFrequency.OD)
        instructions = data.get('instructions', '')
        start_date = data.get('startDate') or data.get('start_date') or timezone.now().date()
        end_date = data.get('endDate') or data.get('end_date')

        is_high_alert = bool(data.get('isHighAlert', data.get('is_high_alert', False))) or bool(medicine and medicine.is_high_risk)
        is_narcotic = bool(data.get('isNarcotic', data.get('is_narcotic', False))) or bool(medicine and medicine.is_narcotic)

        # Scheduled dose times
        scheduled_times = data.get('scheduledTimes') or data.get('scheduled_times')
        if not scheduled_times:
            if frequency == InpatientMedicationFrequency.STAT:
                scheduled_times = [timezone.localtime().strftime('%H:%M')]
            elif frequency == InpatientMedicationFrequency.OD:
                scheduled_times = ['08:00']
            elif frequency == InpatientMedicationFrequency.BD:
                scheduled_times = ['08:00', '20:00']
            elif frequency == InpatientMedicationFrequency.TID:
                scheduled_times = ['08:00', '14:00', '20:00']
            elif frequency == InpatientMedicationFrequency.QID:
                scheduled_times = ['06:00', '12:00', '18:00', '24:00']
            elif frequency == InpatientMedicationFrequency.HS:
                scheduled_times = ['21:00']
            elif frequency == InpatientMedicationFrequency.PRN:
                scheduled_times = ['PRN']
            else:
                scheduled_times = ['08:00', '20:00']

        # HARD-STOP ALLERGY CHECK
        has_conflict, matched_allergen, conflict_details = check_inpatient_allergy(admission.patient, medicine_name)
        override_authorized = bool(data.get('allergyOverrideAuthorized', data.get('allergy_override_authorized', False)))
        override_reason = (data.get('allergyOverrideReason') or data.get('allergy_override_reason', '')).strip()

        if has_conflict:
            patient_full_name = f"{admission.patient.first_name} {admission.patient.last_name}".strip()
            if not override_authorized or not override_reason:
                return Response({
                    'error': f"ALLERGY HARD STOP: Patient {patient_full_name} has a documented allergy to '{matched_allergen}'. {conflict_details} Prescribing is blocked. Consultant clinical override justification is required to proceed.",
                    'hasAllergyConflict': True,
                    'matchedAllergen': matched_allergen,
                    'conflictDetails': conflict_details,
                }, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            order = InpatientMedicationOrder.objects.create(
                admission=admission,
                prescribed_by=doctor,
                medicine=medicine,
                medicine_name=medicine_name,
                generic_name=data.get('genericName') or data.get('generic_name', '') or (medicine.generic_name if medicine else '') or '',
                dosage=dosage,
                route=route,
                frequency=frequency,
                scheduled_times=scheduled_times,
                instructions=instructions,
                start_date=start_date,
                end_date=end_date,
                is_high_alert=is_high_alert,
                is_narcotic=is_narcotic,
                status=InpatientMedicationOrderStatus.ACTIVE,
                has_allergy_conflict=has_conflict,
                allergy_conflict_details=conflict_details,
                allergy_override_authorized=override_authorized if has_conflict else False,
                allergy_override_reason=override_reason if has_conflict else '',
                allergy_overridden_by=request.user if (has_conflict and override_authorized and request.user.is_authenticated) else None,
            )

            # Automatically schedule e-MAR slots for today
            for time_slot in scheduled_times:
                MedicationAdministration.objects.create(
                    admission=admission,
                    medication_order=order,
                    medication_name=medicine_name,
                    dosage=dosage,
                    route=route,
                    scheduled_slot=f"{time_slot} DOSE",
                    scheduled_time=time_slot,
                    status=MARStatus.SCHEDULED,
                    is_given=False,
                    is_high_alert=is_high_alert,
                    is_narcotic=is_narcotic,
                    remarks=f"Generated from Rx: {frequency} ({instructions})" if instructions else f"Generated from Rx: {frequency}"
                )

        return Response(InpatientMedicationOrderSerializer(order).data, status=status.HTTP_201_CREATED)


class InpatientMedicationOrderDiscontinueView(APIView):
    """Discontinue an active inpatient prescription order."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)
    care_team_model = InpatientMedicationOrder

    def post(self, request, pk):
        order = InpatientMedicationOrder.objects.filter(pk=pk).first()
        if not order:
            return Response({'error': 'Medication order not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        order.status = InpatientMedicationOrderStatus.DISCONTINUED
        order.discontinued_at = timezone.now()
        order.discontinued_by = request.user if request.user.is_authenticated else None
        order.discontinuation_reason = data.get('reason', 'Discontinued by clinician')
        order.save()

        # Update remaining scheduled MAR records for this order to HELD_BY_DOCTOR
        order.administrations.filter(status=MARStatus.SCHEDULED).update(
            status=MARStatus.HELD_BY_DOCTOR,
            omission_reason=f"Order discontinued: {order.discontinuation_reason}"
        )

        return Response(InpatientMedicationOrderSerializer(order).data)


class MARRecordActionView(APIView):
    """e-MAR Bedside Administration: Nurse records dose given, missed, held, or patient refused."""
    permission_classes = [IpdCanWriteMAR]

    def post(self, request, pk):
        record = MedicationAdministration.objects.filter(pk=pk).select_related('admission__patient').first()
        if not record:
            return Response({'error': 'MAR administration record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        action = (data.get('action') or data.get('status', 'GIVEN')).upper()
        if action not in dict(MARStatus.choices):
            return Response({'error': f"Invalid action. Choices: {list(dict(MARStatus.choices).keys())}"}, status=status.HTTP_400_BAD_REQUEST)

        omission_reason = data.get('omissionReason') or data.get('omission_reason', '')
        if action in (MARStatus.MISSED, MARStatus.PATIENT_REFUSED, MARStatus.HELD_BY_DOCTOR) and not omission_reason.strip():
            return Response({'error': 'An omission reason is required when a dose is omitted, refused, or held.'}, status=status.HTTP_400_BAD_REQUEST)

        # High-Alert or Narcotic dual-witness check. 9 Dec 2026 (gap §30.6): a dose given needs the second IPD nurse
        # staff chose (not the giver); a typed name is never matched to someone
        witness_user = None
        if (record.is_high_alert or record.is_narcotic) and action == MARStatus.GIVEN:
            witness_user = _chosen_witness_nurse(data.get('dualWitnessNurseId') or data.get('dual_witness_nurse_id'))
            problem = _witness_problem(request.user, witness_user, 'Choose the second nurse who checked this dose with you.')
            if problem:
                return Response({'error': problem}, status=status.HTTP_400_BAD_REQUEST)

        record.status = action
        record.is_given = (action == MARStatus.GIVEN)
        record.administered_time = timezone.now()
        record.administered_by = request.user if request.user.is_authenticated else None
        record.omission_reason = omission_reason
        record.site_of_administration = data.get('siteOfAdministration') or data.get('site_of_administration', '')
        if data.get('remarks'):
            record.remarks = data.get('remarks')

        if witness_user:
            record.dual_witness_nurse = witness_user
            record.dual_witness_at = timezone.now()

        record.save()
        return Response(MedicationAdministrationSerializer(record).data)


class WardMedicationIndentListCreateView(APIView):
    """Ward to Pharmacy Drug Indents (Requisitions)."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk=None):
        if pk:
            admission = InpatientAdmission.objects.filter(pk=pk).first()
            if not admission:
                return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)
            qs = WardMedicationIndent.objects.filter(admission=admission)
        else:
            qs = WardMedicationIndent.objects.all()

        ward_id = request.query_params.get('ward_id')
        if ward_id:
            qs = qs.filter(ward_id=ward_id)

        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())

        qs = qs.select_related('admission__patient', 'admission__bed', 'ward', 'requested_by', 'dispensed_by').prefetch_related('items')
        return Response(WardMedicationIndentSerializer(qs[:50], many=True).data)

    def post(self, request, pk=None):
        data = request.data
        admission_id = pk or data.get('admissionId') or data.get('admission_id')
        admission = InpatientAdmission.objects.filter(id=admission_id).select_related('current_ward', 'bed').first()
        if not admission:
            return Response({'error': 'Valid admissionId is required.'}, status=status.HTTP_400_BAD_REQUEST)

        from .pharmacy_link import IndentError, create_indent
        try:
            indent = create_indent(admission, request.user, data.get('items', []), priority=data.get('priority', IndentPriority.ROUTINE),
                                   notes=data.get('notes', ''))
        except IndentError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(WardMedicationIndentSerializer(indent).data, status=status.HTTP_201_CREATED)


class WardMedicationIndentDispenseView(APIView):
    """IPD Pharmacy staff dispenses medications against a ward indent."""
    permission_classes = [IpdOrPharmacy]

    def post(self, request, pk):
        indent = WardMedicationIndent.objects.filter(pk=pk).prefetch_related('items').first()
        if not indent:
            return Response({'error': 'Ward medication indent not found'}, status=status.HTTP_404_NOT_FOUND)

        # Medicines leave the store only through Pharmacy's issue (stock by expiry, the admission's running bill)
        from .pharmacy_link import IndentError, dispense_indent
        try:
            indent = dispense_indent(indent, request.user, request.data)
        except (IndentError, ValueError) as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(WardMedicationIndentSerializer(indent).data)


class InpatientDrugReturnListCreateView(APIView):
    """Ward Nurse returns unused medication to Pharmacy for credit."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk=None):
        if pk:
            admission = InpatientAdmission.objects.filter(pk=pk).first()
            if not admission:
                return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)
            qs = InpatientDrugReturn.objects.filter(admission=admission)
        else:
            qs = InpatientDrugReturn.objects.all()

        qs = qs.select_related('admission__patient', 'ward', 'returned_by', 'received_by_pharmacist')
        return Response(InpatientDrugReturnSerializer(qs[:50], many=True).data)

    def post(self, request, pk=None):
        data = request.data
        admission_id = pk or data.get('admissionId') or data.get('admission_id')
        admission = InpatientAdmission.objects.filter(id=admission_id).select_related('current_ward').first()
        if not admission:
            return Response({'error': 'Valid admissionId is required.'}, status=status.HTTP_400_BAD_REQUEST)

        # only medicine Pharmacy issued to this admission, at the price charged (apps/ipd/pharmacy_link.py)
        from .pharmacy_link import IndentError, create_return
        try:
            drug_return = create_return(admission, request.user, data)
        except IndentError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(InpatientDrugReturnSerializer(drug_return).data, status=status.HTTP_201_CREATED)


class InpatientDrugReturnAcceptView(APIView):
    """Pharmacist accepts drug return and issues bill credit note."""
    permission_classes = [IpdOrPharmacy]

    def post(self, request, pk):
        drug_return = InpatientDrugReturn.objects.filter(pk=pk).first()
        if not drug_return:
            return Response({'error': 'Drug return record not found'}, status=status.HTTP_404_NOT_FOUND)

        # Pharmacy restocks the issuing batch and credits the running bill, once (apps/ipd/pharmacy_link.py)
        from .pharmacy_link import IndentError, accept_return
        try:
            drug_return = accept_return(drug_return, request.user)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except IndentError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(InpatientDrugReturnSerializer(drug_return).data)


# ==============================================================================
# PHASE 6: INPATIENT INVESTIGATIONS (LAB & RADIOLOGY) & BLOOD TRANSFUSIONS
# ==============================================================================

class InpatientInvestigationOrderListCreateView(APIView):
    """Order and list inpatient laboratory and radiology investigations."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET', 'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk=None):
        if pk:
            admission = InpatientAdmission.objects.filter(pk=pk).first()
            if not admission:
                return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)
            qs = InpatientInvestigationOrder.objects.filter(admission=admission)
        else:
            qs = InpatientInvestigationOrder.objects.all()

        order_type = request.query_params.get('type')
        if order_type:
            qs = qs.filter(order_type=order_type.upper())

        priority = request.query_params.get('priority')
        if priority:
            qs = qs.filter(priority=priority.upper())

        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())

        is_critical = request.query_params.get('critical')
        if is_critical is not None:
            qs = qs.filter(is_critical=(is_critical.lower() == 'true'))

        qs = qs.select_related(
            'admission__patient', 'admission__bed', 'ward', 'ordered_by',
            'ordered_doctor__user', 'sample_collected_by', 'critical_acknowledged_by', 'report_signed_by'
        )
        return Response(InpatientInvestigationOrderSerializer(qs[:100], many=True).data)

    def post(self, request, pk=None):
        data = request.data
        admission_id = pk or data.get('admissionId') or data.get('admission_id')
        admission = InpatientAdmission.objects.filter(id=admission_id).select_related('patient', 'current_ward', 'admitting_doctor').first()
        if not admission:
            return Response({'error': 'Valid admissionId is required.'}, status=status.HTTP_400_BAD_REQUEST)

        if not any(data.get(k) for k in ('testName', 'test_name', 'testCode', 'labTestId', 'testId', 'studyCode', 'studyId')):
            return Response({'error': 'Choose a catalog test or study.'}, status=status.HTTP_400_BAD_REQUEST)
        order_type = (data.get('orderType') or data.get('order_type', InvestigationType.LAB)).upper()

        doctor = None
        doc_id = data.get('orderedDoctorId') or data.get('ordered_doctor_id')
        if doc_id:
            doctor = DoctorProfile.objects.filter(id=doc_id).first()
        elif hasattr(request.user, 'doctor_profile'):
            doctor = request.user.doctor_profile
        else:
            doctor = admission.admitting_doctor

        if order_type == InvestigationType.LAB:
            # a ward lab test is a real Lab order: catalog test, Lab numbering, Billing charge (apps/ipd/lab_link.py)
            from .lab_link import LabLinkError, create_lab_investigation
            try:
                order = create_lab_investigation(admission, request.user, data, doctor)
            except LabLinkError as e:
                return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
            return Response(InpatientInvestigationOrderSerializer(order).data, status=status.HTTP_201_CREATED)
        if order_type == InvestigationType.RADIOLOGY:
            # ward imaging is a Radiology order: catalogue study, accession, charge (apps/ipd/radiology_link.py)
            from .radiology_link import RadiologyLinkError, create_radiology_investigation
            try:
                order = create_radiology_investigation(admission, request.user, data, doctor)
            except RadiologyLinkError as e:
                return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
            return Response(InpatientInvestigationOrderSerializer(order).data, status=status.HTTP_201_CREATED)
        return Response({'error': 'orderType must be LAB or RADIOLOGY.'}, status=status.HTTP_400_BAD_REQUEST)


class InpatientInvestigationCollectSampleView(APIView):
    """Phlebotomist or nurse records bedside specimen collection with wristband barcode scan."""
    permission_classes = [IpdOrLab]

    def post(self, request, pk):
        order = InpatientInvestigationOrder.objects.filter(pk=pk).select_related('admission__patient').first()
        if not order:
            return Response({'error': 'Investigation order not found'}, status=status.HTTP_404_NOT_FOUND)
        if order.radiology_order_id:
            return Response({'error': 'This study is reported and signed in Radiology ({}); its report and any critical finding come back to the ward from there.'.format(order.radiology_order.accession_number)},
                            status=status.HTTP_409_CONFLICT)

        data = request.data
        wristband_verified = str(data.get('wristbandScannedVerified', data.get('wristband_scanned_verified', True))).lower() in ('true', '1', 'yes')
        from .lab_link import LabLinkError, collect_at_bedside
        try:
            order = collect_at_bedside(order, request.user, wristband_verified, data.get('sampleBarcode') or data.get('sample_barcode'))
        except LabLinkError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(InpatientInvestigationOrderSerializer(order).data)


class InpatientInvestigationCriticalAlertView(APIView):
    """Lab technician or Pathologist flags critical value requiring urgent read-back escalation."""
    permission_classes = [IpdOrLab]

    def post(self, request, pk):
        order = InpatientInvestigationOrder.objects.filter(pk=pk).first()
        if not order:
            return Response({'error': 'Investigation order not found'}, status=status.HTTP_404_NOT_FOUND)
        if order.radiology_order_id:
            return Response({'error': 'This study is reported and signed in Radiology ({}); its report and any critical finding come back to the ward from there.'.format(order.radiology_order.accession_number)},
                            status=status.HTTP_409_CONFLICT)
        if order.lab_order_id:
            return Response({'error': 'This test is reported and signed in the Lab ({}); its result and any critical value come back to the ward from there.'.format(order.lab_order.order_number)},
                            status=status.HTTP_409_CONFLICT)

        data = request.data
        alert_details = data.get('criticalAlertDetails') or data.get('critical_alert_details') or 'CRITICAL VALUE ALERT'

        order.is_critical = True
        order.critical_alert_details = alert_details
        order.critical_alerted_at = timezone.now()
        order.status = InvestigationStatus.IN_ANALYSIS
        order.save()

        return Response(InpatientInvestigationOrderSerializer(order).data)


class InpatientInvestigationAcknowledgeCriticalView(APIView):
    """Ward nurse acknowledges critical telephone alert with mandatory verbal read-back."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        order = InpatientInvestigationOrder.objects.filter(pk=pk).first()
        if not order:
            return Response({'error': 'Investigation order not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        read_back = bool(data.get('criticalReadBackConfirmed', data.get('critical_read_back_confirmed', False)))
        doc_notified = (data.get('criticalDoctorNotified') or data.get('critical_doctor_notified', '')).strip()

        if not read_back:
            return Response({'error': 'NABH Compliance: Verbal read-back confirmation is mandatory for critical lab values.'}, status=status.HTTP_400_BAD_REQUEST)

        order.critical_acknowledged_at = timezone.now()
        order.critical_acknowledged_by = request.user if request.user.is_authenticated else None
        order.critical_read_back_confirmed = True
        order.critical_doctor_notified = doc_notified
        order.save()

        return Response(InpatientInvestigationOrderSerializer(order).data)


class InpatientInvestigationCompleteView(APIView):
    """Pathologist or Radiologist completes report and signs findings."""
    permission_classes = [IpdOrLab]

    def post(self, request, pk):
        order = InpatientInvestigationOrder.objects.filter(pk=pk).first()
        if not order:
            return Response({'error': 'Investigation order not found'}, status=status.HTTP_404_NOT_FOUND)
        if order.radiology_order_id:
            return Response({'error': 'This study is reported and signed in Radiology ({}); its report and any critical finding come back to the ward from there.'.format(order.radiology_order.accession_number)},
                            status=status.HTTP_409_CONFLICT)
        if order.lab_order_id:
            return Response({'error': 'This test is reported and signed in the Lab ({}); its result and any critical value come back to the ward from there.'.format(order.lab_order.order_number)},
                            status=status.HTTP_409_CONFLICT)

        data = request.data
        # 9 Dec 2026 (gap §30.6 I2): a test is completed with its result; a missing result is never recorded as normal
        results_summary = str(data.get('resultsSummary') or data.get('results_summary') or '').strip()
        if not results_summary:
            return Response({'error': 'Enter the result before completing the test.'}, status=status.HTTP_400_BAD_REQUEST)
        order.status = InvestigationStatus.COMPLETED
        order.results_summary = results_summary
        if data.get('findingsJson') or data.get('findings_json'):
            order.findings_json = data.get('findingsJson') or data.get('findings_json')
        if data.get('radiologistPathologistRemarks') or data.get('radiologist_pathologist_remarks'):
            order.radiologist_pathologist_remarks = data.get('radiologistPathologistRemarks') or data.get('radiologist_pathologist_remarks')

        order.report_signed_at = timezone.now()
        order.report_signed_by = request.user if request.user.is_authenticated else None
        order.save()

        return Response(InpatientInvestigationOrderSerializer(order).data)


class InpatientBloodTransfusionListCreateView(APIView):
    """Blood component requisition and monitoring."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET', 'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk=None):
        if pk:
            admission = InpatientAdmission.objects.filter(pk=pk).first()
            if not admission:
                return Response({'error': 'Admission record not found'}, status=status.HTTP_404_NOT_FOUND)
            qs = InpatientBloodTransfusion.objects.filter(admission=admission)
        else:
            qs = InpatientBloodTransfusion.objects.all()

        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())

        qs = qs.select_related(
            'admission__patient', 'admission__bed', 'ward', 'prescribed_by__user',
            'nurse_primary', 'nurse_witness'
        )
        return Response(InpatientBloodTransfusionSerializer(qs[:50], many=True).data)

    def post(self, request, pk=None):
        data = request.data
        admission_id = pk or data.get('admissionId') or data.get('admission_id')
        admission = InpatientAdmission.objects.filter(id=admission_id).select_related('patient', 'current_ward', 'admitting_doctor').first()
        if not admission:
            return Response({'error': 'Valid admissionId is required.'}, status=status.HTTP_400_BAD_REQUEST)

        blood_component = data.get('bloodComponent', BloodComponent.PRBC)
        units = int(data.get('unitsRequested', 1))
        indication = str(data.get('clinicalIndication') or data.get('clinical_indication') or '').strip()
        if not indication:
            return Response({'error': 'Enter the reason for the transfusion.'}, status=status.HTTP_400_BAD_REQUEST)

        doctor = None
        doc_id = data.get('prescribedById') or data.get('prescribed_by_id')
        if doc_id:
            doctor = DoctorProfile.objects.filter(id=doc_id).first()
        elif hasattr(request.user, 'doctor_profile'):
            doctor = request.user.doctor_profile
        else:
            doctor = admission.admitting_doctor

        transfusion = InpatientBloodTransfusion.objects.create(
            admission=admission,
            ward=admission.current_ward or Ward.objects.first(),
            prescribed_by=doctor,
            blood_component=blood_component,
            units_requested=units,
            patient_blood_group=admission.patient.blood_group or '',
            clinical_indication=indication,
            status=TransfusionStatus.ORDERED,
        )

        return Response(InpatientBloodTransfusionSerializer(transfusion).data, status=status.HTTP_201_CREATED)


def _chosen_witness_nurse(witness_id):
    """The active user staff chose as the second nurse, or None (nothing chosen, or not a real user)."""
    try:
        wid = uuid.UUID(str(witness_id or '').strip())
    except ValueError:
        return None
    return User.objects.filter(id=wid, is_active=True).first()


def _witness_problem(actor, witness, none_chosen):
    """Why `witness` cannot be the second nurse for `actor`, or None when they can."""
    from .permissions import is_ipd_member
    if not witness:
        return none_chosen
    if witness.id == getattr(actor, 'id', None):
        return 'The second check is done by another nurse, not by you.'
    if witness.role != RoleType.NURSE or not is_ipd_member(witness):
        return 'The second nurse must be a nurse working on the IPD wards.'
    return None


class IpdNurseListView(APIView):
    """The IPD ward nurses a nurse can name as the second nurse at the bedside (not themselves)."""
    permission_classes = [IsIpdMember]

    def get(self, request):
        from .permissions import IPD_DEPARTMENT
        users = (User.objects.filter(is_active=True, role=RoleType.NURSE,
                                     department_assignments__department__code=IPD_DEPARTMENT, department_assignments__is_active=True)
                 .exclude(id=request.user.id).distinct())
        rows = [{'id': str(u.id), 'name': u.get_full_name() or u.username} for u in users]
        return Response(sorted(rows, key=lambda r: r['name'].lower()))


class InpatientBloodTransfusionVerifyStartView(APIView):
    """Two-nurse independent bedside pre-transfusion verification and commencement."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        transfusion = InpatientBloodTransfusion.objects.filter(pk=pk).select_related('admission__patient').first()
        if not transfusion:
            return Response({'error': 'Blood transfusion record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        bag_serial = (data.get('bagSerialNumber') or data.get('bag_serial_number', '')).strip()
        donor_blood_group = (data.get('donorBloodGroup') or data.get('donor_blood_group', '')).strip()
        patient_blood_group = (data.get('patientBloodGroup') or data.get('patient_blood_group', '')).strip()
        cross_match = (data.get('crossMatchReference') or data.get('cross_match_reference', '')).strip()
        dual_confirmed = bool(data.get('dualVerificationConfirmed', data.get('dual_verification_confirmed', False)))

        if not bag_serial:
            return Response({'error': 'Donor Blood Bag Serial Number is mandatory.'}, status=status.HTTP_400_BAD_REQUEST)
        if not dual_confirmed:
            return Response({'error': 'NABH Mandate: Independent two-nurse bedside verification confirmation is required.'}, status=status.HTTP_400_BAD_REQUEST)

        # Primary and witness nurses. 9 Dec 2026 (gap §30.6 follow-up): the second nurse is the one staff chose, another
        # IPD nurse; the server never picks one
        nurse_primary = request.user if request.user.is_authenticated else None
        nurse_witness = _chosen_witness_nurse(data.get('nurseWitnessId') or data.get('nurse_witness_id'))
        problem = _witness_problem(request.user, nurse_witness, 'Choose the second nurse who checked the bag and the patient with you.')
        if problem:
            return Response({'error': problem}, status=status.HTTP_400_BAD_REQUEST)

        # 9 Dec 2026 (gap §30.6 follow-up): the readings the nurse took before hanging the bag; none are filled in
        baseline_vitals = data.get('baselineVitalsJson') or data.get('baseline_vitals_json')
        missing = _missing_transfusion_readings(baseline_vitals)
        if missing:
            return Response({'error': f"Enter the readings taken before the transfusion: {', '.join(missing)}."}, status=status.HTTP_400_BAD_REQUEST)

        transfusion.bag_serial_number = bag_serial
        transfusion.donor_blood_group = donor_blood_group
        transfusion.patient_blood_group = patient_blood_group
        transfusion.cross_match_reference = cross_match
        transfusion.nurse_primary = nurse_primary
        transfusion.nurse_witness = nurse_witness
        transfusion.dual_verification_confirmed = True
        transfusion.verified_at = timezone.now()
        transfusion.baseline_vitals_json = baseline_vitals
        transfusion.started_at = timezone.now()
        transfusion.status = TransfusionStatus.IN_TRANSFUSION
        with transaction.atomic():
            transfusion.save()
            _charge_transfusion(transfusion, request.user)

        return Response(InpatientBloodTransfusionSerializer(transfusion).data)


TRANSFUSION_READINGS = (('temp', 'temperature'), ('pulse', 'pulse'), ('bp', 'blood pressure'), ('rr', 'breathing rate'), ('spo2', 'SpO2'))


def _missing_transfusion_readings(vitals):
    """The readings a transfusion vitals entry lacks (all five are taken each time)."""
    if not isinstance(vitals, dict):
        vitals = {}
    return [name for key, name in TRANSFUSION_READINGS if not str(vitals.get(key) if vitals.get(key) is not None else '').strip()]


def _charge_transfusion(t, user):
    """Once per transfusion, when the bag is hung (a bag opened is billed even if a reaction stops it):
    one BLOOD_TRANSFUSION line per unit on the running bill, priced from tariff BB-<component>.
    With no tariff the line goes on at Rs 0, marked for Billing to price."""
    from apps.billing.models import IPDRunningLedger, IPDRunningLedgerItemType, TariffMaster
    from apps.billing.services import IPDRunningLedgerService
    ref = f'TX:{t.id}'
    if IPDRunningLedger.objects.filter(admission=t.admission, reference_id=ref).exists():
        return
    code = f'BB-{t.blood_component}'
    tariff = TariffMaster.objects.filter(code=code, is_active=True).first()
    units = max(int(t.units_requested or 1), 1)
    price = tariff.base_price if tariff else Decimal('0.00')
    desc = f'Blood {t.transfusion_number}: {t.get_blood_component_display()} x{units}' + ('' if tariff else ' (price to be set by Billing)')
    e = IPDRunningLedgerService.add_running_charge(t.admission_id, IPDRunningLedgerItemType.BLOOD_TRANSFUSION, desc[:255],
                                                   price * units, service_code=code, quantity=units, unit_price=price, user=user)
    e.reference_id = ref
    e.save(update_fields=['reference_id'])


class InpatientBloodTransfusionLogVitalsView(APIView):
    """Nurse records 15-minute or hourly transfusion vitals."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        transfusion = InpatientBloodTransfusion.objects.filter(pk=pk).first()
        if not transfusion:
            return Response({'error': 'Blood transfusion record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        vitals_type = data.get('vitalsType', '15MIN')
        vitals_payload = data.get('vitals')
        missing = _missing_transfusion_readings(vitals_payload)
        if missing:
            return Response({'error': f"Enter the readings taken now: {', '.join(missing)}."}, status=status.HTTP_400_BAD_REQUEST)

        if vitals_type == '15MIN':
            transfusion.vitals_15min_json = vitals_payload
        else:
            transfusion.vitals_hourly_json = vitals_payload

        transfusion.save()
        return Response(InpatientBloodTransfusionSerializer(transfusion).data)


class InpatientBloodTransfusionReactionStopView(APIView):
    """Emergency protocol: Immediate stop of transfusion upon adverse reaction."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        transfusion = InpatientBloodTransfusion.objects.filter(pk=pk).first()
        if not transfusion:
            return Response({'error': 'Blood transfusion record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        reaction_type = data.get('reactionType') or data.get('reaction_type', TransfusionReactionType.FEBRILE_NON_HEMOLYTIC)
        reaction_symptoms = (data.get('reactionSymptoms') or data.get('reaction_symptoms', '')).strip()
        emergency_interventions = (data.get('emergencyInterventions') or data.get('emergency_interventions', '')).strip()

        # 9 Dec 2026 (gap §30.6 I2): the symptoms seen; what was done and who was told only as staff record it
        if not reaction_symptoms:
            return Response({'error': 'Enter the reaction symptoms seen.'}, status=status.HTTP_400_BAD_REQUEST)
        transfusion.status = TransfusionStatus.STOPPED_REACTION
        transfusion.reaction_observed = True
        transfusion.reaction_type = reaction_type
        transfusion.reaction_symptoms = reaction_symptoms
        transfusion.emergency_interventions = emergency_interventions
        transfusion.reaction_stopped_at = timezone.now()
        transfusion.blood_bank_notified = bool(data.get('bloodBankNotified', False))
        transfusion.unit_returned_for_investigation = bool(data.get('unitReturned', False))
        transfusion.save()

        return Response(InpatientBloodTransfusionSerializer(transfusion).data)


class InpatientBloodTransfusionCompleteView(APIView):
    """Mark transfusion completed with post-transfusion vitals."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        transfusion = InpatientBloodTransfusion.objects.filter(pk=pk).first()
        if not transfusion:
            return Response({'error': 'Blood transfusion record not found'}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        # 9 Dec 2026 (gap §30.6 I2): the vitals the nurse took after the transfusion; none are filled in
        post_vitals = data.get('postVitals') or data.get('post_vitals')
        missing = _missing_transfusion_readings(post_vitals)
        if missing:
            return Response({'error': f"Enter the vitals taken after the transfusion: {', '.join(missing)}."}, status=status.HTTP_400_BAD_REQUEST)

        transfusion.status = TransfusionStatus.COMPLETED
        transfusion.post_transfusion_vitals_json = post_vitals
        transfusion.completed_at = timezone.now()
        transfusion.save()

        return Response(InpatientBloodTransfusionSerializer(transfusion).data)


# ==============================================================================
# PHASE 7: RUNNING LEDGER, 24-HOUR BED ACCRUAL, EQUIPMENT RENTALS & TPA CLAIMS
# ==============================================================================

class InpatientRunningLedgerView(APIView):
    """Detailed IPD running ledger summary, itemized stream, and manual charge entry."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk):
        from apps.billing.services import IPDRunningLedgerService
        from apps.billing.serializers import IPDRunningLedgerSerializer
        from apps.billing.models import IPDRunningLedger
        try:
            summary = IPDRunningLedgerService.get_running_bill_summary(pk)
            adm = IPDRunningLedgerService._resolve_admission(pk)
            entries = IPDRunningLedger.objects.filter(admission=adm).order_by('-date', '-created_at')
            summary['entries'] = IPDRunningLedgerSerializer(entries, many=True).data
            return Response(summary, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)

    def post(self, request, pk):
        from apps.billing.services import IPDRunningLedgerService
        from apps.billing.serializers import IPDRunningLedgerSerializer
        data = request.data
        try:
            item_type = data.get('itemType') or data.get('item_type', 'OT_PROCEDURE')
            desc = data.get('description', '')
            amt = Decimal(str(data.get('amount', 0)))
            srv_code = data.get('serviceCode') or data.get('service_code', '')
            qty = int(data.get('quantity', 1))
            u_price = data.get('unitPrice') or data.get('unit_price')
            u_price = Decimal(str(u_price)) if u_price is not None else None

            entry = IPDRunningLedgerService.add_running_charge(
                admission_id_or_number=pk,
                item_type=item_type,
                description=desc,
                amount=amt,
                service_code=srv_code,
                quantity=qty,
                unit_price=u_price,
                user=request.user
            )
            return Response(IPDRunningLedgerSerializer(entry).data, status=status.HTTP_201_CREATED)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class InpatientAccrueBedCyclesView(APIView):
    """Trigger 24-hour bed charge accrual from exact bed assignment timestamp."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk=None):
        from apps.billing.services import IPDRunningLedgerService
        try:
            res = IPDRunningLedgerService.accrue_24h_bed_cycles(
                admission_id_or_number=pk,
                user=request.user
            )
            return Response(res, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class InpatientAccrueEquipmentView(APIView):
    """Trigger bedside biomedical machinery rental accrual (hourly/daily)."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk=None):
        from apps.billing.services import IPDRunningLedgerService
        try:
            res = IPDRunningLedgerService.accrue_biomedical_equipment_rentals(
                admission_id_or_number=pk,
                user=request.user
            )
            return Response(res, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class InpatientAttendantChargeView(APIView):
    """Post attendant extra cot/bed or canteen meal diet charge to running ledger."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        from apps.billing.services import IPDRunningLedgerService
        from apps.billing.serializers import IPDRunningLedgerSerializer
        data = request.data
        try:
            charge_type = data.get('chargeType') or data.get('charge_type', 'EXTRA_BED')
            desc = data.get('description', '')
            amt = Decimal(str(data.get('amount', 500)))
            qty = int(data.get('quantity', 1))
            u_price = data.get('unitPrice') or data.get('unit_price')
            u_price = Decimal(str(u_price)) if u_price is not None else None

            entry = IPDRunningLedgerService.post_attendant_charge(
                admission_id_or_number=pk,
                charge_type=charge_type,
                description=desc,
                amount=amt,
                quantity=qty,
                unit_price=u_price,
                user=request.user
            )
            return Response(IPDRunningLedgerSerializer(entry).data, status=status.HTTP_201_CREATED)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class InpatientTpaClaimView(APIView):
    """View TPA cashless claim pre-auth status and submit mid-stay enhancement requests."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        from apps.billing.services import IPDRunningLedgerService
        try:
            adm = IPDRunningLedgerService._resolve_admission(pk)
            claim = IPDRunningLedgerService._active_claim(adm)
            if not claim:
                return Response({'has_tpa': False, 'claim': None}, status=status.HTTP_200_OK)

            total_approved = claim.pre_auth_amount
            copay_pct = claim.copay_percent or Decimal('0.00')
            patient_copay_est = (total_approved * copay_pct / Decimal('100.0')).quantize(Decimal('0.01'))
            insurer_net_est = total_approved - patient_copay_est

            return Response({
                'has_tpa': True,
                'claim': {
                    'claim_id': str(claim.id),
                    'claim_number': claim.claim_number,
                    'corporate_name': claim.corporate_account.name,
                    'policy_number': claim.policy_number,
                    'tpa_member_id': claim.tpa_member_id,
                    'pre_auth_status': claim.pre_auth_status,
                    'claim_status': claim.claim_status,
                    'base_preauth_amount': float(claim.pre_auth_amount - (claim.enhancement_amount or Decimal('0.00'))),
                    'enhancement_amount': float(claim.enhancement_amount or Decimal('0.00')),
                    'total_preauth_approved': float(claim.pre_auth_amount),
                    'copay_percent': float(copay_pct),
                    'patient_copay_responsibility': float(patient_copay_est),
                    'insurer_payable_estimate': float(insurer_net_est),
                    'tracking_notes': claim.tracking_notes
                }
            }, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)

    def post(self, request, pk):
        from apps.billing.services import IPDRunningLedgerService
        data = request.data
        try:
            # 9 Dec 2026 (gap §30.6 I2): the amount and reason are the doctor's; none is filled in
            req_amt = Decimal(str(data.get('requestedAmount') or data.get('requested_amount') or '0'))
            reason = str(data.get('reason') or '').strip()
            if req_amt <= 0:
                return Response({'error': 'Enter the amount to request.'}, status=status.HTTP_400_BAD_REQUEST)
            if not reason:
                return Response({'error': 'Enter the reason for the extra amount.'}, status=status.HTTP_400_BAD_REQUEST)
            justification = data.get('doctorJustification') or data.get('doctor_justification', '')
            auto_approve = bool(data.get('autoApprove') or data.get('auto_approve', False))

            res = IPDRunningLedgerService.request_tpa_enhancement(
                admission_id_or_number=pk,
                requested_amount=req_amt,
                reason=reason,
                doctor_justification=justification,
                auto_approve=auto_approve,
                user=request.user
            )
            return Response(res, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class InpatientInterimBillDocumentView(APIView):
    """Generate structured printable interim bill document for attendants and cashier."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        from apps.billing.services import IPDRunningLedgerService
        try:
            doc = IPDRunningLedgerService.get_interim_bill_document(pk)
            return Response(doc, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class InpatientGlSyncView(APIView):
    """Sync IPD running ledger departmental revenue breakdown to Accounts GL."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        from apps.billing.services import IPDRunningLedgerService
        try:
            res = IPDRunningLedgerService.post_ipd_accruals_to_gl(pk, user=request.user)
            return Response(res, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# -------------------------------------------------------------------------
# Phase 8: Multi-Gate Discharge, Non-Standard Discharges, Terminal Bed Cleaning & MRD
# -------------------------------------------------------------------------

class DischargeGateClearanceView(APIView):
    """3-Gate Multi-Department Inpatient Discharge Clearance view."""
    permission_classes = [IsIpdMember]
    care_team_methods = {'GET'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk):
        from .services import InpatientDischargeService
        try:
            bundle = InpatientDischargeService.get_discharge_dossier_bundle(pk)
            return Response(bundle, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    def post(self, request, pk):
        from .services import InpatientDischargeService
        data = request.data
        discharge_type = data.get('dischargeType') or DischargeType.STANDARD
        initial_notes = data.get('initialNotes') or ''
        try:
            clearance = InpatientDischargeService.initiate_discharge(
                admission_id_or_number=pk,
                discharge_type=discharge_type,
                user=request.user,
                initial_notes=initial_notes
            )
            return Response(DischargeGateClearanceSerializer(clearance).data, status=status.HTTP_201_CREATED)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DischargeClinicalGateView(APIView):
    """Gate 1: Consultant Doctor Clinical Clearance and Discharge Summary authoring / sign-off."""
    permission_classes = [IpdOrTreatingConsultant]

    def post(self, request, pk):
        from .services import InpatientDischargeService
        try:
            clearance = InpatientDischargeService.update_clinical_gate(
                admission_id_or_number=pk,
                user=request.user,
                data=request.data
            )
            return Response(DischargeGateClearanceSerializer(clearance).data, status=status.HTTP_200_OK)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DischargeDepartmentNocView(APIView):
    """Gate 2: Department NOC Checklist update (PHARMACY, LAB, RADIOLOGY, NURSING, BLOOD_BANK)."""
    permission_classes = [IpdOrNocDepartment]

    def post(self, request, pk):
        from .services import InpatientDischargeService
        data = request.data
        department = data.get('department')
        if not department:
            return Response({'error': 'department parameter is required.'}, status=status.HTTP_400_BAD_REQUEST)
        cleared = str(data.get('cleared', True)).lower() in ('true', '1', 'yes')
        notes = data.get('notes', '')
        checklist = data.get('checklist', {})

        try:
            clearance = InpatientDischargeService.update_department_noc(
                admission_id_or_number=pk,
                department=department,
                user=request.user,
                cleared=cleared,
                notes=notes,
                checklist=checklist
            )
            return Response(DischargeGateClearanceSerializer(clearance).data, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DischargeFinancialGateView(APIView):
    """Gate 3: Cashier & Billing Financial Clearance."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        from .services import InpatientDischargeService
        data = request.data
        notes = data.get('notes', '')
        override = str(data.get('override', '')).lower() in ('true', '1', 'yes')

        try:
            clearance = InpatientDischargeService.update_financial_gate(
                admission_id_or_number=pk,
                user=request.user,
                notes=notes,
                override=override,
                override_reason=data.get('overrideReason', ''),
                balance_override_reason=data.get('balanceOverrideReason', ''),
            )
            return Response(DischargeGateClearanceSerializer(clearance).data, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DischargeGatePassView(APIView):
    """Official Barcoded Security Exit Gate Pass issuance and retrieval."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        try:
            adm = InpatientAdmission.objects.get(pk=pk)
            clearance = getattr(adm, 'gate_clearance', None)
            if not clearance or not clearance.gate_pass_issued:
                return Response({'has_gate_pass': False, 'message': 'Gate Pass not issued yet.'}, status=status.HTTP_200_OK)
            return Response({
                'has_gate_pass': True,
                'gate_pass_number': clearance.gate_pass_number,
                'admission_number': adm.admission_number,
                'uhid': adm.patient.uhid,
                'patient_name': f"{adm.patient.first_name} {adm.patient.last_name}".strip(),
                'issued_at': clearance.gate_pass_issued_at.isoformat() if clearance.gate_pass_issued_at else None,
                'discharge_type': clearance.discharge_type,
                'status': 'AUTHORIZED_FOR_EXIT'
            }, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)

    def post(self, request, pk):
        from .services import InpatientDischargeService
        try:
            gate_pass = InpatientDischargeService.issue_gate_pass(
                admission_id_or_number=pk,
                user=request.user,
            )
            return Response(gate_pass, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DischargePhysicalExitView(APIView):
    """Security Guard confirms physical exit, vacates bed, and sends file to MRD."""
    permission_classes = [IsIpdMember]

    def post(self, request, pk):
        from .services import InpatientDischargeService
        data = request.data
        guard_name = data.get('guardName', '')
        exit_gate = str(data.get('exitGate') or '').strip()
        staff_code = data.get('guardStaffId', '')

        try:
            res = InpatientDischargeService.confirm_physical_exit(
                admission_id_or_number=pk,
                user=request.user,
                security_guard_name=guard_name,
                exit_gate=exit_gate,
                security_staff_code=staff_code,
                checklist=data.get('checklist') or {},   # the nurse's bedside checks, made at "Patient left" (24 Nov 2026)
            )
            return Response(res, status=status.HTTP_200_OK)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DischargeSummaryView(APIView):
    """Doctor Clinical Inpatient Discharge Summary authoring, inspection, and print view."""
    permission_classes = [IpdOrTreatingConsultant]
    care_team_methods = {'GET', 'POST'}   # a care-team doctor, for this admission only (doctor-access Phase 2)

    def get(self, request, pk):
        try:
            summary = DischargeSummary.objects.select_related('admission__patient', 'consultant__user').get(admission_id=pk)
            return Response(DischargeSummarySerializer(summary).data, status=status.HTTP_200_OK)
        except DischargeSummary.DoesNotExist:
            return Response({'error': f"No discharge summary found for admission '{pk}'."}, status=status.HTTP_404_NOT_FOUND)

    def post(self, request, pk):
        from .services import InpatientDischargeService
        try:
            clearance = InpatientDischargeService.update_clinical_gate(
                admission_id_or_number=pk,
                user=request.user,
                data=request.data
            )
            summary = getattr(clearance.admission, 'clinical_discharge_summary', None)
            return Response(DischargeSummarySerializer(summary).data, status=status.HTTP_200_OK)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class NonStandardDischargeView(APIView):
    """Execute non-standard discharges: LAMA/DAMA, Absconded / Walkout, Expired / Deceased, Transfer Out."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        records = NonStandardDischargeRecord.objects.filter(admission_id=pk).order_by('-incident_timestamp')
        return Response(NonStandardDischargeRecordSerializer(records, many=True).data, status=status.HTTP_200_OK)

    def post(self, request, pk):
        from .services import InpatientDischargeService
        data = request.data
        discharge_type = data.get('dischargeType')
        if not discharge_type:
            return Response({'error': 'dischargeType is required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            rec = InpatientDischargeService.record_non_standard_discharge(
                admission_id_or_number=pk,
                user=request.user,
                discharge_type=discharge_type,
                data=data
            )
            return Response(NonStandardDischargeRecordSerializer(rec).data, status=status.HTTP_201_CREATED)
        except InpatientAdmission.DoesNotExist:
            return Response({'error': f"Admission '{pk}' not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class TerminalBedCleaningTicketListView(APIView):
    """Housekeeping Terminal Bed Disinfection worklist."""
    permission_classes = [IsIpdMember]

    def get(self, request):
        qs = TerminalBedCleaningTicket.objects.select_related('bed', 'ward', 'admission__patient').all()
        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(status=status_param.upper())
        ward_id = request.query_params.get('ward')
        if ward_id:
            qs = qs.filter(ward_id=ward_id)
        return Response(TerminalBedCleaningTicketSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class TerminalBedCleaningTicketActionView(APIView):
    """Older address for the cleaning steps: START / COMPLETE / VERIFY go through the same rules as /ipd/cleaning
    (bed-management Phase 5): Housekeeping starts and finishes, the Ward Manager verifies and frees the bed."""
    from .cleaning import CleaningAccess as _CleaningAccess
    permission_classes = [_CleaningAccess]

    def post(self, request, pk):
        from .cleaning import CleaningError, act
        action = {'START': 'start', 'COMPLETE': 'finish', 'VERIFY': 'verify', 'REJECT': 'reject'}.get(str(request.data.get('action', '')).upper())
        if not action:
            return Response({'error': 'Action is START, COMPLETE, VERIFY or REJECT.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            ticket = act(request.user, pk, {**request.data, 'action': action})
        except CleaningError as e:
            return Response({'error': str(e)}, status=e.status)
        return Response(TerminalBedCleaningTicketSerializer(ticket).data, status=status.HTTP_200_OK)


class MedicalRecordsDossierListView(APIView):
    """MRD Inpatient Dossier register for ICD-10/CPT coding and archival."""
    permission_classes = [IsIpdMember]

    def get(self, request):
        qs = MedicalRecordsDossier.objects.select_related('admission__patient').all()
        status_param = request.query_params.get('status')
        if status_param and status_param.upper() != 'ALL':
            qs = qs.filter(dossier_status=status_param.upper())
        search = request.query_params.get('search')
        if search:
            qs = qs.filter(
                models.Q(dossier_number__icontains=search) |
                models.Q(admission__admission_number__icontains=search) |
                models.Q(admission__patient__uhid__icontains=search) |
                models.Q(admission__patient__first_name__icontains=search) |
                models.Q(admission__patient__last_name__icontains=search) |
                models.Q(primary_icd10_code__icontains=search)
            )
        return Response(MedicalRecordsDossierSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class MedicalRecordsDossierDetailView(APIView):
    """MRD Dossier detail, ICD-10 coding, and digital seal archival."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        try:
            dossier = MedicalRecordsDossier.objects.select_related('admission__patient').get(pk=pk)
            return Response(MedicalRecordsDossierSerializer(dossier).data, status=status.HTTP_200_OK)
        except MedicalRecordsDossier.DoesNotExist:
            return Response({'error': f"MRD dossier '{pk}' not found."}, status=status.HTTP_404_NOT_FOUND)

    def post(self, request, pk):
        from .services import InpatientDischargeService
        try:
            dossier = InpatientDischargeService.code_and_seal_mrd_dossier(
                dossier_id_or_admission_id=pk,
                user=request.user,
                data=request.data
            )
            return Response(MedicalRecordsDossierSerializer(dossier).data, status=status.HTTP_200_OK)
        except MedicalRecordsDossier.DoesNotExist:
            return Response({'error': f"MRD dossier '{pk}' not found."}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class AdmissionMrdDossierView(APIView):
    """Retrieve MRD dossier associated with a specific admission."""
    permission_classes = [IsIpdMember]

    def get(self, request, pk):
        dossier = MedicalRecordsDossier.objects.select_related('admission__patient').filter(admission_id=pk).first()
        if not dossier:
            return Response({'has_dossier': False, 'message': 'No MRD dossier generated yet.'}, status=status.HTTP_200_OK)
        return Response({
            'has_dossier': True,
            'dossier': MedicalRecordsDossierSerializer(dossier).data
        }, status=status.HTTP_200_OK)





