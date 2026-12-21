from rest_framework import serializers
from decimal import Decimal
from .models import (
    InpatientAdmission,
    MedicationAdministration,
    BedsideBiomedicalDeviceAllocation,
    AttendantPassRecord,
    InpatientMLCRecord,
    AdmissionReferralAdvice,
    InpatientVitals,
    InpatientRiskAssessment,
    CodeBlueIncident,
    InpatientFluidBalanceRecord,
    InpatientShiftHandover,
    BedTransferHistory,
    InpatientClinicalRound,
    InpatientCpoeDirective,
    InpatientCrossConsultation,
    InpatientMedicationOrder,
    WardMedicationIndent,
    WardMedicationIndentItem,
    InpatientDrugReturn,
    InpatientInvestigationOrder,
    InpatientBloodTransfusion,
    DischargeGateClearance,
    DischargeSummary,
    NonStandardDischargeRecord,
    TerminalBedCleaningTicket,
    MedicalRecordsDossier,
    MARStatus,
    InpatientMedicationRoute,
    InpatientMedicationFrequency,
)


def compute_patient_age(dob_str):
    # D6: one rule everywhere; no age for a blank, future or over-120 birth date (apps/patients/age.py)
    from apps.patients.age import age_from_dob
    return age_from_dob(dob_str)


class MedicationAdministrationSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id', read_only=True)
    medicationOrderId = serializers.UUIDField(source='medication_order_id', required=False, allow_null=True)
    medicationName = serializers.CharField(source='medication_name')
    scheduledSlot = serializers.CharField(source='scheduled_slot', required=False)
    scheduledTime = serializers.CharField(source='scheduled_time')
    administeredTime = serializers.DateTimeField(source='administered_time', required=False, allow_null=True)
    administeredById = serializers.UUIDField(source='administered_by_id', required=False, allow_null=True)
    administeredByName = serializers.SerializerMethodField()
    isGiven = serializers.BooleanField(source='is_given')
    status = serializers.CharField(required=False)
    omissionReason = serializers.CharField(source='omission_reason', required=False, allow_blank=True, allow_null=True)
    siteOfAdministration = serializers.CharField(source='site_of_administration', required=False, allow_blank=True, allow_null=True)
    isHighAlert = serializers.BooleanField(source='is_high_alert', default=False)
    isNarcotic = serializers.BooleanField(source='is_narcotic', default=False)
    dualWitnessNurse = serializers.SerializerMethodField()
    dualWitnessAt = serializers.DateTimeField(source='dual_witness_at', required=False, allow_null=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = MedicationAdministration
        fields = [
            'id', 'admissionId', 'medicationOrderId', 'medicationName', 'dosage', 'route',
            'scheduledSlot', 'scheduledTime', 'administeredTime', 'administeredById', 'administeredByName',
            'isGiven', 'status', 'omissionReason', 'siteOfAdministration',
            'isHighAlert', 'isNarcotic', 'dualWitnessNurse', 'dualWitnessAt',
            'remarks', 'createdAt'
        ]

    def get_administeredByName(self, obj):
        if obj.administered_by:
            return obj.administered_by.get_full_name() or obj.administered_by.username
        return None

    def get_dualWitnessNurse(self, obj):
        if obj.dual_witness_nurse:
            return obj.dual_witness_nurse.get_full_name() or obj.dual_witness_nurse.username
        return None


class AttendantPassSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id', read_only=True)
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    passType = serializers.CharField(source='pass_type')
    passNumber = serializers.CharField(source='pass_number', read_only=True)
    passBarcode = serializers.CharField(source='pass_barcode', read_only=True)
    attendantName = serializers.CharField(source='attendant_name')
    attendantRelationship = serializers.CharField(source='attendant_relationship')
    attendantPhone = serializers.CharField(source='attendant_phone', required=False, allow_blank=True)
    attendantGovtIdType = serializers.CharField(source='attendant_govt_id_type', required=False, default='AADHAAR')
    attendantGovtIdNumber = serializers.CharField(source='attendant_govt_id_number', required=False, allow_blank=True)
    issuedAt = serializers.DateTimeField(source='issued_at', read_only=True)
    validUntil = serializers.DateTimeField(source='valid_until', required=False, allow_null=True)
    isActive = serializers.BooleanField(source='is_active', required=False, default=True)
    securityCheckedIn = serializers.BooleanField(source='security_checked_in', required=False, default=False)
    securityLastCheck = serializers.DateTimeField(source='security_last_check', required=False, allow_null=True)
    issuedBy = serializers.SerializerMethodField()

    class Meta:
        model = AttendantPassRecord
        fields = [
            'id', 'admissionId', 'admissionNumber', 'passType', 'passNumber',
            'passBarcode', 'attendantName', 'attendantRelationship', 'attendantPhone',
            'attendantGovtIdType', 'attendantGovtIdNumber', 'issuedAt', 'validUntil',
            'isActive', 'securityCheckedIn', 'securityLastCheck', 'issuedBy'
        ]

    def get_issuedBy(self, obj):
        if obj.issued_by:
            return obj.issued_by.get_full_name() or obj.issued_by.username
        return None


class InpatientMLCSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id', read_only=True)
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientUhid = serializers.CharField(source='admission.patient.uhid', read_only=True)
    patientName = serializers.SerializerMethodField()
    mlcNumber = serializers.CharField(source='mlc_number', read_only=True)
    incidentType = serializers.CharField(source='incident_type')
    incidentDateTime = serializers.DateTimeField(source='incident_date_time', required=False, allow_null=True)
    incidentLocation = serializers.CharField(source='incident_location', required=False, allow_blank=True)
    broughtBy = serializers.CharField(source='brought_by')
    broughtByName = serializers.CharField(source='brought_by_name', required=False, allow_blank=True)
    broughtByPhone = serializers.CharField(source='brought_by_phone', required=False, allow_blank=True)
    policeStationName = serializers.CharField(source='police_station_name', required=False, allow_blank=True)
    policeStationJurisdiction = serializers.CharField(source='police_station_jurisdiction', required=False, allow_blank=True)
    constableNameBadge = serializers.CharField(source='constable_name_badge', required=False, allow_blank=True)
    intimationSentAt = serializers.DateTimeField(source='intimation_sent_at', required=False, allow_null=True)
    intimationAcknowledgedBy = serializers.CharField(source='intimation_acknowledged_by', required=False, allow_blank=True)
    injuryNature = serializers.CharField(source='injury_nature', required=False, allow_blank=True)
    clinicalNotesSealed = serializers.CharField(source='clinical_notes_sealed', required=False, allow_blank=True)
    evidenceSealed = serializers.BooleanField(source='evidence_sealed', required=False, default=False)
    evidenceDescription = serializers.CharField(source='evidence_description', required=False, allow_blank=True)
    registeredBy = serializers.SerializerMethodField()
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientMLCRecord
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientUhid', 'patientName',
            'mlcNumber', 'incidentType', 'incidentDateTime', 'incidentLocation',
            'broughtBy', 'broughtByName', 'broughtByPhone', 'policeStationName',
            'policeStationJurisdiction', 'constableNameBadge', 'intimationSentAt',
            'intimationAcknowledgedBy', 'injuryNature', 'clinicalNotesSealed',
            'evidenceSealed', 'evidenceDescription', 'registeredBy', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ''

    def get_registeredBy(self, obj):
        if obj.registered_by:
            return obj.registered_by.get_full_name() or obj.registered_by.username
        return None


class AdmissionReferralAdviceSerializer(serializers.ModelSerializer):
    patientId = serializers.UUIDField(source='patient_id')
    patientUhid = serializers.CharField(source='patient.uhid', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientAge = serializers.SerializerMethodField()
    patientGender = serializers.CharField(source='patient.gender', read_only=True)
    referringDoctorId = serializers.UUIDField(source='referring_doctor_id', required=False, allow_null=True)
    referringDoctorName = serializers.SerializerMethodField()
    referralSource = serializers.CharField(source='referral_source', default='OPD')
    recommendedWardType = serializers.CharField(source='recommended_ward_type', default='General Ward')
    priority = serializers.CharField(default='ROUTINE')
    provisionalDiagnosis = serializers.CharField(source='provisional_diagnosis', required=False, allow_blank=True)
    clinicalNotes = serializers.CharField(source='clinical_notes', required=False, allow_blank=True)
    status = serializers.CharField(default='PENDING_ADMISSION')
    admissionId = serializers.UUIDField(source='admission_id', read_only=True, allow_null=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = AdmissionReferralAdvice
        fields = [
            'id', 'patientId', 'patientUhid', 'patientName', 'patientAge', 'patientGender',
            'referringDoctorId', 'referringDoctorName', 'referralSource',
            'recommendedWardType', 'priority', 'provisionalDiagnosis', 'clinicalNotes',
            'status', 'admissionId', 'createdAt'
        ]

    def get_patientName(self, obj):
        return f"{obj.patient.first_name} {obj.patient.last_name}"

    def get_patientAge(self, obj):
        return compute_patient_age(obj.patient.date_of_birth)

    def get_referringDoctorName(self, obj):
        if obj.referring_doctor and obj.referring_doctor.user:
            return f"Dr. {obj.referring_doctor.user.get_full_name()}"
        return "Attending Physician"


class InpatientAdmissionSerializer(serializers.ModelSerializer):
    admissionNumber = serializers.CharField(source='admission_number', read_only=True)
    patientId = serializers.UUIDField(source='patient.id', read_only=True)
    patientName = serializers.SerializerMethodField()
    uhid = serializers.CharField(source='patient.uhid', read_only=True)
    patientAge = serializers.SerializerMethodField()
    patientGender = serializers.CharField(source='patient.gender', read_only=True)
    patientPhone = serializers.CharField(source='patient.phone_number', read_only=True)
    patientBloodGroup = serializers.CharField(source='patient.blood_group', read_only=True)
    patientAllergies = serializers.SerializerMethodField()

    admittingDoctorId = serializers.UUIDField(source='admitting_doctor_id', required=False, allow_null=True)
    doctor = serializers.SerializerMethodField()
    primarySpecialty = serializers.CharField(source='primary_specialty', default='General Medicine')
    referredFrom = serializers.CharField(source='referred_from', default='DIRECT')

    admissionDate = serializers.DateTimeField(source='admission_date', read_only=True)
    dischargeDate = serializers.DateTimeField(source='discharge_date', read_only=True)
    plannedDischargeDate = serializers.DateField(source='planned_discharge_date', required=False, allow_null=True)

    initialWardId = serializers.UUIDField(source='initial_ward_id', required=False, allow_null=True)
    initialWardName = serializers.SerializerMethodField()
    currentWardId = serializers.UUIDField(source='current_ward_id', required=False, allow_null=True)
    wardName = serializers.CharField(source='ward_name')
    wardType = serializers.SerializerMethodField()

    bedId = serializers.UUIDField(source='bed_id', required=False, allow_null=True)
    bedNumber = serializers.SerializerMethodField()
    roomNumber = serializers.SerializerMethodField()
    dailyTariff = serializers.SerializerMethodField()

    status = serializers.CharField(default='ADMITTED')
    admittingDiagnosis = serializers.CharField(source='admitting_diagnosis', required=False, allow_blank=True, default='')
    dischargeSummary = serializers.CharField(source='discharge_summary', required=False, allow_blank=True, default='')

    isMlc = serializers.BooleanField(source='is_mlc', default=False)
    mlcNumber = serializers.CharField(source='mlc_number', read_only=True)
    mlcRecord = InpatientMLCSerializer(source='mlc_record', read_only=True)

    isolationRequired = serializers.BooleanField(source='isolation_required', default=False)
    isolationType = serializers.CharField(source='isolation_type', default='NONE')
    dietCategory = serializers.CharField(source='diet_category', default='REGULAR')

    advanceAmountPaid = serializers.DecimalField(source='advance_amount_paid', max_digits=12, decimal_places=2, default=0.00)
    depositReceiptNumber = serializers.CharField(source='deposit_receipt_number', read_only=True)
    isClinicalEmergencyExemption = serializers.BooleanField(source='is_clinical_emergency_exemption', default=False)
    emergencyExemptionReason = serializers.CharField(source='emergency_exemption_reason', required=False, allow_blank=True)
    emergencyExemptionAuthorizedBy = serializers.SerializerMethodField()

    attendantPasses = AttendantPassSerializer(source='attendant_passes', many=True, read_only=True)
    marRecords = MedicationAdministrationSerializer(source='mar_records', many=True, read_only=True)
    latestMewsScore = serializers.SerializerMethodField()
    latestAlertLevel = serializers.SerializerMethodField()
    fallRiskLevel = serializers.SerializerMethodField()
    bradenRiskLevel = serializers.SerializerMethodField()
    activeDevices = serializers.SerializerMethodField()
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)
    updatedAt = serializers.DateTimeField(source='updated_at', read_only=True)

    class Meta:
        model = InpatientAdmission
        fields = [
            'id', 'admissionNumber', 'patientId', 'patientName', 'uhid', 'patientAge', 'patientGender',
            'patientPhone', 'patientBloodGroup', 'patientAllergies',
            'admittingDoctorId', 'doctor', 'primarySpecialty', 'referredFrom',
            'admissionDate', 'dischargeDate', 'plannedDischargeDate',
            'initialWardId', 'initialWardName', 'currentWardId', 'wardName', 'wardType',
            'bedId', 'bedNumber', 'roomNumber', 'dailyTariff',
            'status', 'admittingDiagnosis', 'dischargeSummary',
            'isMlc', 'mlcNumber', 'mlcRecord',
            'isolationRequired', 'isolationType', 'dietCategory',
            'advanceAmountPaid', 'depositReceiptNumber',
            'isClinicalEmergencyExemption', 'emergencyExemptionReason', 'emergencyExemptionAuthorizedBy',
            'latestMewsScore', 'latestAlertLevel', 'fallRiskLevel', 'bradenRiskLevel', 'activeDevices',
            'attendantPasses', 'marRecords', 'createdAt', 'updatedAt'
        ]

    def get_patientName(self, obj):
        return f"{obj.patient.first_name} {obj.patient.last_name}"

    def get_patientAge(self, obj):
        return compute_patient_age(obj.patient.date_of_birth)

    def get_patientAllergies(self, obj):
        return obj.patient.allergies or []

    def get_bedNumber(self, obj):
        return obj.bed.bed_number if obj.bed else "Unassigned"

    def get_roomNumber(self, obj):
        if obj.bed and obj.bed.room:
            return obj.bed.room.room_number
        return "-"

    def get_dailyTariff(self, obj):
        # Billing's price for the bed (Tariff master, by bed type); null = Billing has not priced it yet
        from apps.billing.services import IPDRunningLedgerService
        tariff = IPDRunningLedgerService.bed_tariff(obj.bed) if obj.bed else None
        return str(tariff.base_price) if tariff else None

    def get_doctor(self, obj):
        # the current primary consultant (care team) once one is recorded; until then the admitting doctor
        primary = obj.care_team.filter(job='PRIMARY', ended_at__isnull=True).select_related('user').first()
        if primary:
            return f"Dr. {primary.user.get_full_name()}"
        if obj.admitting_doctor and obj.admitting_doctor.user:
            return f"Dr. {obj.admitting_doctor.user.get_full_name()}"
        return "Attending Physician"

    def get_initialWardName(self, obj):
        return obj.initial_ward.name if obj.initial_ward else obj.ward_name

    def get_wardType(self, obj):
        ward = obj.current_ward or obj.initial_ward or (obj.bed.ward if obj.bed else None)
        return ward.ward_type if ward else 'GENERAL'

    def get_emergencyExemptionAuthorizedBy(self, obj):
        if obj.emergency_exemption_authorized_by:
            return obj.emergency_exemption_authorized_by.get_full_name() or obj.emergency_exemption_authorized_by.username
        return None

    # The latest-vitals / risk / device fields read from .all(), so a list view that prefetches these relations
    # serializes in a fixed number of queries (a .first() or .filter() here would run one query per admission).
    @staticmethod
    def _latest_vital(obj):
        if not hasattr(obj, '_latest_vital'):
            vitals = list(obj.vitals_records.all())          # model ordering: newest first
            obj._latest_vital = vitals[0] if vitals else None
        return obj._latest_vital

    @staticmethod
    def _latest_risk(obj, kind):
        for r in obj.risk_assessments.all():                 # model ordering: newest first
            if r.assessment_type == kind:
                return r
        return None

    def get_latestMewsScore(self, obj):
        v = self._latest_vital(obj)
        return v.mews_score if v else 0

    def get_latestAlertLevel(self, obj):
        v = self._latest_vital(obj)
        return v.alert_level if v else 'NORMAL'

    def get_fallRiskLevel(self, obj):
        r = self._latest_risk(obj, 'MORSE_FALL')
        return r.risk_level if r else None

    def get_bradenRiskLevel(self, obj):
        r = self._latest_risk(obj, 'BRADEN_PRESSURE_ULCER')
        return r.risk_level if r else None

    def get_activeDevices(self, obj):
        if not obj.bed:
            return []
        return [{'id': str(d.id), 'deviceType': d.device_type, 'deviceName': d.device_name, 'assetCode': d.asset_code}
                for d in obj.bed.device_allocations.all() if d.status == 'ACTIVE']


class BedsideBiomedicalDeviceAllocationSerializer(serializers.ModelSerializer):
    deviceType = serializers.CharField(source='device_type')
    deviceName = serializers.CharField(source='device_name')
    assetCode = serializers.CharField(source='asset_code', required=False, allow_blank=True)
    allocatedAt = serializers.DateTimeField(source='allocated_at', read_only=True)
    releasedAt = serializers.DateTimeField(source='released_at', read_only=True)
    allocatedBy = serializers.SerializerMethodField()
    dailyTariff = serializers.DecimalField(source='daily_tariff', max_digits=10, decimal_places=2, required=False, default=0.00)
    hourlyTariff = serializers.DecimalField(source='hourly_tariff', max_digits=10, decimal_places=2, required=False, default=0.00)
    tariffCode = serializers.CharField(source='tariff_code', required=False, allow_blank=True)
    isBillable = serializers.BooleanField(source='is_billable', required=False, default=True)
    bedId = serializers.UUIDField(source='bed_id')
    bedNumber = serializers.CharField(source='bed.bed_number', read_only=True)
    admissionId = serializers.UUIDField(source='admission_id', required=False, allow_null=True)
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True, allow_null=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()

    class Meta:
        model = BedsideBiomedicalDeviceAllocation
        fields = [
            'id', 'bedId', 'bedNumber', 'admissionId', 'admissionNumber',
            'patientName', 'patientUhid', 'deviceType', 'deviceName',
            'assetCode', 'allocatedAt', 'releasedAt', 'allocatedBy',
            'dailyTariff', 'hourlyTariff', 'tariffCode', 'isBillable',
            'status', 'notes'
        ]

    def get_allocatedBy(self, obj):
        if obj.allocated_by:
            return obj.allocated_by.get_full_name() or obj.allocated_by.username
        return None

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        if obj.bed and obj.bed.current_patient_name:
            return obj.bed.current_patient_name
        return None

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        if obj.bed and obj.bed.current_patient_uhid:
            return obj.bed.current_patient_uhid
        return None


class InpatientVitalsSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    recordedAt = serializers.DateTimeField(source='recorded_at', required=False)
    nurseId = serializers.UUIDField(source='nurse_id', required=False, allow_null=True)
    nurseName = serializers.SerializerMethodField()
    systolicBp = serializers.IntegerField(source='systolic_bp')
    diastolicBp = serializers.IntegerField(source='diastolic_bp')
    pulseBpm = serializers.IntegerField(source='pulse_bpm')
    heartRateBpm = serializers.IntegerField(source='pulse_bpm')
    respiratoryRate = serializers.IntegerField(source='respiratory_rate')
    respiratoryRateBpm = serializers.IntegerField(source='respiratory_rate')
    temperatureF = serializers.DecimalField(source='temperature_f', max_digits=5, decimal_places=2)
    spo2Percent = serializers.IntegerField(source='spo2_percent')
    avpuResponse = serializers.CharField(source='avpu_response', required=False, default='ALERT')
    painScore = serializers.IntegerField(source='pain_score', required=False, default=0)
    gcsScore = serializers.IntegerField(source='gcs_score', required=False, allow_null=True)
    bloodGlucoseRandom = serializers.IntegerField(source='blood_glucose_random', required=False, allow_null=True)
    mewsScore = serializers.IntegerField(source='mews_score', read_only=True)
    alertLevel = serializers.CharField(source='alert_level', read_only=True)
    clinicalNotes = serializers.CharField(source='clinical_notes', required=False, allow_blank=True, default='')
    nurseNotes = serializers.CharField(source='clinical_notes', required=False, allow_blank=True, default='')
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)
    # 21 Nov 2026: taken by a doctor's assistant, waiting for (or signed by) that doctor
    forDoctorName = serializers.SerializerMethodField()
    cosignStatus = serializers.CharField(source='cosign_status', read_only=True)
    cosignedByName = serializers.SerializerMethodField()
    cosignedAt = serializers.DateTimeField(source='cosigned_at', read_only=True)
    cosignNote = serializers.CharField(source='cosign_note', read_only=True)

    class Meta:
        model = InpatientVitals
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'recordedAt', 'nurseId', 'nurseName',
            'systolicBp', 'diastolicBp', 'pulseBpm', 'heartRateBpm',
            'respiratoryRate', 'respiratoryRateBpm',
            'temperatureF', 'spo2Percent', 'avpuResponse',
            'painScore', 'gcsScore', 'bloodGlucoseRandom',
            'mewsScore', 'alertLevel', 'clinicalNotes', 'nurseNotes', 'createdAt',
            'forDoctorName', 'cosignStatus', 'cosignedByName', 'cosignedAt', 'cosignNote',
        ]

    def get_forDoctorName(self, obj):
        d = obj.for_doctor
        return (d.user.get_full_name() or d.user.username) if d else ''

    def get_cosignedByName(self, obj):
        u = obj.cosigned_by
        return (u.get_full_name() or u.username) if u else ''

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_nurseName(self, obj):
        if obj.nurse:
            return obj.nurse.get_full_name() or obj.nurse.username
        return "Staff Nurse"


class InpatientRiskAssessmentSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    assessmentType = serializers.CharField(source='assessment_type')
    score = serializers.IntegerField()
    riskLevel = serializers.CharField(source='risk_level')
    scoringBreakdownJson = serializers.JSONField(source='scoring_breakdown_json', required=False)
    actionPlanInterventionsJson = serializers.JSONField(source='action_plan_interventions_json', required=False)
    assessedBy = serializers.SerializerMethodField()
    assessedAt = serializers.DateTimeField(source='assessed_at', required=False)
    nextReassessmentDue = serializers.DateTimeField(source='next_reassessment_due', required=False, allow_null=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientRiskAssessment
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'assessmentType', 'score', 'riskLevel', 'scoringBreakdownJson',
            'actionPlanInterventionsJson', 'assessedBy', 'assessedAt',
            'nextReassessmentDue', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_assessedBy(self, obj):
        if obj.assessed_by:
            return obj.assessed_by.get_full_name() or obj.assessed_by.username
        return "Assessing Clinician"


class CodeBlueIncidentSerializer(serializers.ModelSerializer):
    incidentNumber = serializers.CharField(source='incident_number', read_only=True)
    wardId = serializers.UUIDField(source='ward_id')
    wardName = serializers.CharField(source='ward.name', read_only=True)
    bedId = serializers.UUIDField(source='bed_id', required=False, allow_null=True)
    bedNumber = serializers.SerializerMethodField()
    roomNumber = serializers.SerializerMethodField()
    admissionId = serializers.UUIDField(source='admission_id', required=False, allow_null=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    triggeredAt = serializers.DateTimeField(source='triggered_at', read_only=True)
    triggeredBy = serializers.SerializerMethodField()
    responderArrivalAt = serializers.DateTimeField(source='responder_arrival_at', required=False, allow_null=True)
    cprDurationMinutes = serializers.IntegerField(source='cpr_duration_minutes', required=False, default=0)
    defibrillatorShocksCount = serializers.IntegerField(source='defibrillator_shocks_count', required=False, default=0)
    leadAnesthetistId = serializers.UUIDField(source='lead_anesthetist_id', required=False, allow_null=True)
    leadAnesthetistName = serializers.SerializerMethodField()
    status = serializers.CharField(default='ACTIVE')
    resuscitationNotes = serializers.CharField(source='resuscitation_notes', required=False, allow_blank=True, default='')
    resolvedAt = serializers.DateTimeField(source='resolved_at', required=False, allow_null=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = CodeBlueIncident
        fields = [
            'id', 'incidentNumber', 'wardId', 'wardName', 'bedId', 'bedNumber', 'roomNumber',
            'admissionId', 'patientName', 'patientUhid', 'triggeredAt', 'triggeredBy',
            'responderArrivalAt', 'cprDurationMinutes', 'defibrillatorShocksCount',
            'leadAnesthetistId', 'leadAnesthetistName', 'status', 'resuscitationNotes',
            'resolvedAt', 'createdAt'
        ]

    def get_bedNumber(self, obj):
        return obj.bed.bed_number if obj.bed else "General Ward Area"

    def get_roomNumber(self, obj):
        if obj.bed and obj.bed.room:
            return obj.bed.room.room_number
        return "-"

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return "Unknown / Unassigned"

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return "-"

    def get_triggeredBy(self, obj):
        if obj.triggered_by:
            return obj.triggered_by.get_full_name() or obj.triggered_by.username
        return "Ward Staff"

    def get_leadAnesthetistName(self, obj):
        if obj.lead_anesthetist and obj.lead_anesthetist.user:
            return f"Dr. {obj.lead_anesthetist.user.get_full_name()}"
        return None


class InpatientFluidBalanceRecordSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    recordedAt = serializers.DateTimeField(source='recorded_at', required=False)
    nurseName = serializers.SerializerMethodField()
    intakeOralMl = serializers.DecimalField(source='intake_oral_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    intakeIvMl = serializers.DecimalField(source='intake_iv_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    intakeTubeMl = serializers.DecimalField(source='intake_tube_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    intakeBloodMl = serializers.DecimalField(source='intake_blood_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    outputUrineMl = serializers.DecimalField(source='output_urine_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    outputDrainMl = serializers.DecimalField(source='output_drain_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    outputVomitusMl = serializers.DecimalField(source='output_vomitus_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    outputStoolMl = serializers.DecimalField(source='output_stool_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    outputAspirateMl = serializers.DecimalField(source='output_aspirate_ml', max_digits=8, decimal_places=2, required=False, default=0.00)
    totalIntakeMl = serializers.DecimalField(source='total_intake_ml', max_digits=10, decimal_places=2, read_only=True)
    totalOutputMl = serializers.DecimalField(source='total_output_ml', max_digits=10, decimal_places=2, read_only=True)
    netBalanceMl = serializers.DecimalField(source='net_balance_ml', max_digits=10, decimal_places=2, read_only=True)
    remarks = serializers.CharField(required=False, allow_blank=True, default='')
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientFluidBalanceRecord
        fields = [
            'id', 'admissionId', 'recordedAt', 'nurseName',
            'intakeOralMl', 'intakeIvMl', 'intakeTubeMl', 'intakeBloodMl',
            'outputUrineMl', 'outputDrainMl', 'outputVomitusMl', 'outputStoolMl', 'outputAspirateMl',
            'totalIntakeMl', 'totalOutputMl', 'netBalanceMl', 'remarks', 'createdAt'
        ]

    def get_nurseName(self, obj):
        if obj.nurse:
            return obj.nurse.get_full_name() or obj.nurse.username
        return "Staff Nurse"


class InpatientShiftHandoverSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    bedNumber = serializers.SerializerMethodField()
    wardId = serializers.UUIDField(source='ward_id')
    wardName = serializers.CharField(source='ward.name', read_only=True)
    shiftDate = serializers.DateField(source='shift_date', required=False)
    shiftCode = serializers.CharField(source='shift_code', default='MORNING')
    outgoingNurseId = serializers.UUIDField(source='outgoing_nurse_id', required=False)
    outgoingNurseName = serializers.SerializerMethodField()
    incomingNurseId = serializers.UUIDField(source='incoming_nurse_id', required=False, allow_null=True)
    incomingNurseName = serializers.SerializerMethodField()
    situation = serializers.CharField()
    background = serializers.CharField()
    assessment = serializers.CharField()
    recommendation = serializers.CharField()
    acknowledgedAt = serializers.DateTimeField(source='acknowledged_at', read_only=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientShiftHandover
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid', 'bedNumber',
            'wardId', 'wardName', 'shiftDate', 'shiftCode',
            'outgoingNurseId', 'outgoingNurseName', 'incomingNurseId', 'incomingNurseName',
            'situation', 'background', 'assessment', 'recommendation', 'acknowledgedAt', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_bedNumber(self, obj):
        if obj.admission and obj.admission.bed:
            return obj.admission.bed.bed_number
        return "-"

    def get_outgoingNurseName(self, obj):
        if obj.outgoing_nurse:
            return obj.outgoing_nurse.get_full_name() or obj.outgoing_nurse.username
        return "Outgoing Nurse"

    def get_incomingNurseName(self, obj):
        if obj.incoming_nurse:
            return obj.incoming_nurse.get_full_name() or obj.incoming_nurse.username
        return None


class BedTransferHistorySerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    fromWardId = serializers.UUIDField(source='from_ward_id', read_only=True, allow_null=True)
    fromWardName = serializers.SerializerMethodField()
    toWardId = serializers.UUIDField(source='to_ward_id', read_only=True)
    toWardName = serializers.CharField(source='to_ward.name', read_only=True)
    fromBedId = serializers.UUIDField(source='from_bed_id', read_only=True, allow_null=True)
    fromBedNumber = serializers.SerializerMethodField()
    toBedId = serializers.UUIDField(source='to_bed_id', read_only=True)
    toBedNumber = serializers.CharField(source='to_bed.bed_number', read_only=True)
    transferReason = serializers.CharField(source='transfer_reason')
    transferredAt = serializers.DateTimeField(source='transferred_at', read_only=True)
    transferredBy = serializers.SerializerMethodField()
    fromBedDailyTariff = serializers.DecimalField(source='from_bed_daily_tariff', max_digits=10, decimal_places=2, read_only=True)
    toBedDailyTariff = serializers.DecimalField(source='to_bed_daily_tariff', max_digits=10, decimal_places=2, read_only=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = BedTransferHistory
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'fromWardId', 'fromWardName', 'toWardId', 'toWardName',
            'fromBedId', 'fromBedNumber', 'toBedId', 'toBedNumber',
            'transferReason', 'transferredAt', 'transferredBy',
            'fromBedDailyTariff', 'toBedDailyTariff', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_fromWardName(self, obj):
        return obj.from_ward.name if obj.from_ward else "-"

    def get_fromBedNumber(self, obj):
        return obj.from_bed.bed_number if obj.from_bed else "-"

    def get_transferredBy(self, obj):
        if obj.transferred_by:
            return obj.transferred_by.get_full_name() or obj.transferred_by.username
        return "Ward Staff"


class CosignFieldsMixin(serializers.Serializer):
    """Doctor-access Phase 6: who typed the entry and its co-sign, on round notes and CPOE orders."""
    enteredByName = serializers.SerializerMethodField()
    entryMode = serializers.CharField(source='entry_mode', read_only=True)
    cosignStatus = serializers.CharField(source='cosign_status', read_only=True)
    cosignedByName = serializers.SerializerMethodField()
    cosignedAt = serializers.DateTimeField(source='cosigned_at', read_only=True)
    cosignNote = serializers.CharField(source='cosign_note', read_only=True)

    def get_enteredByName(self, obj):
        u = obj.entered_by
        return (u.get_full_name() or u.username) if u else ''

    def get_cosignedByName(self, obj):
        u = obj.cosigned_by
        return (u.get_full_name() or u.username) if u else ''


COSIGN_FIELDS = ['enteredByName', 'entryMode', 'cosignStatus', 'cosignedByName', 'cosignedAt', 'cosignNote']


class InpatientCpoeDirectiveSerializer(CosignFieldsMixin, serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    clinicalRoundId = serializers.UUIDField(source='clinical_round_id', required=False, allow_null=True)
    orderedById = serializers.UUIDField(source='ordered_by_id', required=False, allow_null=True)
    orderedByName = serializers.SerializerMethodField()
    orderedBySpecialty = serializers.SerializerMethodField()
    orderType = serializers.CharField(source='order_type')
    directiveText = serializers.CharField(source='directive_text')
    dietCategory = serializers.CharField(source='diet_category', required=False, allow_null=True)
    oxygenDevice = serializers.CharField(source='oxygen_device', required=False)
    oxygenFlowLpm = serializers.DecimalField(source='oxygen_flow_lpm', max_digits=4, decimal_places=1, required=False)
    targetSpo2Percent = serializers.IntegerField(source='target_spo2_percent', required=False)
    activityLimit = serializers.CharField(source='activity_limit', required=False)
    isActive = serializers.BooleanField(source='is_active', default=True)
    startTime = serializers.DateTimeField(source='start_time', required=False)
    endTime = serializers.DateTimeField(source='end_time', required=False, allow_null=True)
    discontinuedAt = serializers.DateTimeField(source='discontinued_at', required=False, allow_null=True)
    discontinuedBy = serializers.SerializerMethodField()
    discontinuationReason = serializers.CharField(source='discontinuation_reason', required=False, allow_blank=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientCpoeDirective
        fields = [
            'id', 'admissionId', 'clinicalRoundId', 'orderedById', 'orderedByName', 'orderedBySpecialty',
            'orderType', 'directiveText', 'dietCategory', 'oxygenDevice', 'oxygenFlowLpm',
            'targetSpo2Percent', 'activityLimit', 'isActive', 'startTime', 'endTime',
            'discontinuedAt', 'discontinuedBy', 'discontinuationReason', 'createdAt'
        ] + COSIGN_FIELDS

    def get_orderedByName(self, obj):
        if obj.ordered_by and obj.ordered_by.user:
            return f"Dr. {obj.ordered_by.user.get_full_name()}"
        return "Attending Physician"

    def get_orderedBySpecialty(self, obj):
        return obj.ordered_by.department if obj.ordered_by else ""

    def get_discontinuedBy(self, obj):
        if obj.discontinued_by:
            return obj.discontinued_by.get_full_name() or obj.discontinued_by.username
        return None


class InpatientClinicalRoundSerializer(CosignFieldsMixin, serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    bedNumber = serializers.SerializerMethodField()
    wardName = serializers.SerializerMethodField()
    doctorId = serializers.UUIDField(source='doctor_id')
    doctorName = serializers.SerializerMethodField()
    doctorSpecialty = serializers.SerializerMethodField()
    roundType = serializers.CharField(source='round_type')
    roundTimestamp = serializers.DateTimeField(source='round_timestamp', required=False)
    subjectiveNotes = serializers.CharField(source='subjective_notes')
    objectiveFindings = serializers.CharField(source='objective_findings')
    assessment = serializers.CharField(required=False, allow_blank=True)
    planOfCare = serializers.CharField(source='plan_of_care')
    codeStatus = serializers.CharField(source='code_status', default='FULL_CODE')
    codeStatusDiscussionNotes = serializers.CharField(source='code_status_discussion_notes', required=False, allow_blank=True)
    codeStatusConfirmedWith = serializers.CharField(source='code_status_confirmed_with', required=False, allow_blank=True)
    isBillable = serializers.BooleanField(source='is_billable', default=True)
    visitFee = serializers.DecimalField(source='visit_fee', max_digits=10, decimal_places=2, required=False)
    billedChargeId = serializers.CharField(source='billed_charge_id', required=False, allow_blank=True)
    directives = InpatientCpoeDirectiveSerializer(many=True, read_only=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientClinicalRound
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid', 'bedNumber', 'wardName',
            'doctorId', 'doctorName', 'doctorSpecialty', 'roundType', 'roundTimestamp',
            'subjectiveNotes', 'objectiveFindings', 'assessment', 'planOfCare',
            'codeStatus', 'codeStatusDiscussionNotes', 'codeStatusConfirmedWith',
            'isBillable', 'visitFee', 'billedChargeId', 'directives', 'createdAt'
        ] + COSIGN_FIELDS

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_bedNumber(self, obj):
        return obj.admission.bed.bed_number if obj.admission and obj.admission.bed else "-"

    def get_wardName(self, obj):
        return obj.admission.ward_name if obj.admission else "-"

    def get_doctorName(self, obj):
        if obj.doctor and obj.doctor.user:
            return f"Dr. {obj.doctor.user.get_full_name()}"
        return "Attending Physician"

    def get_doctorSpecialty(self, obj):
        return obj.doctor.department if obj.doctor else ""


class InpatientCrossConsultationSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    bedNumber = serializers.SerializerMethodField()
    wardName = serializers.SerializerMethodField()
    requestingDoctorId = serializers.UUIDField(source='requesting_doctor_id')
    requestingDoctorName = serializers.SerializerMethodField()
    requestingDoctorSpecialty = serializers.SerializerMethodField()
    targetSpecialty = serializers.CharField(source='target_specialty')
    targetDoctorId = serializers.UUIDField(source='target_doctor_id', required=False, allow_null=True)
    targetDoctorName = serializers.SerializerMethodField()
    priority = serializers.CharField(default='ROUTINE')
    clinicalQuestion = serializers.CharField(source='clinical_question')
    status = serializers.CharField(default='REQUESTED')
    specialistFindings = serializers.CharField(source='specialist_findings', required=False, allow_blank=True)
    specialistRecommendations = serializers.CharField(source='specialist_recommendations', required=False, allow_blank=True)
    consultationFee = serializers.DecimalField(source='consultation_fee', max_digits=10, decimal_places=2, required=False)
    seenAt = serializers.DateTimeField(source='seen_at', required=False, allow_null=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientCrossConsultation
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid', 'bedNumber', 'wardName',
            'requestingDoctorId', 'requestingDoctorName', 'requestingDoctorSpecialty',
            'targetSpecialty', 'targetDoctorId', 'targetDoctorName',
            'priority', 'clinicalQuestion', 'status',
            'specialistFindings', 'specialistRecommendations', 'consultationFee',
            'seenAt', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_bedNumber(self, obj):
        return obj.admission.bed.bed_number if obj.admission and obj.admission.bed else "-"

    def get_wardName(self, obj):
        return obj.admission.ward_name if obj.admission else "-"

    def get_requestingDoctorName(self, obj):
        if obj.requesting_doctor and obj.requesting_doctor.user:
            return f"Dr. {obj.requesting_doctor.user.get_full_name()}"
        return "Requesting Physician"

    def get_requestingDoctorSpecialty(self, obj):
        return obj.requesting_doctor.department if obj.requesting_doctor else ""

    def get_targetDoctorName(self, obj):
        if obj.target_doctor and obj.target_doctor.user:
            return f"Dr. {obj.target_doctor.user.get_full_name()}"
        return None


class InpatientMedicationOrderSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    bedNumber = serializers.SerializerMethodField()
    wardName = serializers.SerializerMethodField()
    prescribedById = serializers.UUIDField(source='prescribed_by_id', required=False, allow_null=True)
    prescribedByName = serializers.SerializerMethodField()
    prescribedBySpecialty = serializers.SerializerMethodField()
    medicineId = serializers.UUIDField(source='medicine_id', required=False, allow_null=True)
    medicineName = serializers.CharField(source='medicine_name')
    genericName = serializers.CharField(source='generic_name', required=False, allow_blank=True)
    dosage = serializers.CharField()
    route = serializers.CharField(default='ORAL')
    frequency = serializers.CharField(default='OD')
    scheduledTimes = serializers.JSONField(source='scheduled_times', required=False)
    instructions = serializers.CharField(required=False, allow_blank=True)
    startDate = serializers.DateField(source='start_date', required=False)
    endDate = serializers.DateField(source='end_date', required=False, allow_null=True)
    isHighAlert = serializers.BooleanField(source='is_high_alert', default=False)
    isNarcotic = serializers.BooleanField(source='is_narcotic', default=False)
    status = serializers.CharField(default='ACTIVE')
    discontinuedAt = serializers.DateTimeField(source='discontinued_at', read_only=True)
    discontinuedBy = serializers.SerializerMethodField()
    discontinuationReason = serializers.CharField(source='discontinuation_reason', required=False, allow_blank=True)
    hasAllergyConflict = serializers.BooleanField(source='has_allergy_conflict', default=False)
    allergyConflictDetails = serializers.CharField(source='allergy_conflict_details', required=False, allow_blank=True)
    allergyOverrideAuthorized = serializers.BooleanField(source='allergy_override_authorized', default=False)
    allergyOverrideReason = serializers.CharField(source='allergy_override_reason', required=False, allow_blank=True)
    allergyOverriddenBy = serializers.SerializerMethodField()
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientMedicationOrder
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid', 'bedNumber', 'wardName',
            'prescribedById', 'prescribedByName', 'prescribedBySpecialty',
            'medicineId', 'medicineName', 'genericName', 'dosage', 'route', 'frequency',
            'scheduledTimes', 'instructions', 'startDate', 'endDate',
            'isHighAlert', 'isNarcotic', 'status', 'discontinuedAt', 'discontinuedBy', 'discontinuationReason',
            'hasAllergyConflict', 'allergyConflictDetails', 'allergyOverrideAuthorized', 'allergyOverrideReason',
            'allergyOverriddenBy', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_bedNumber(self, obj):
        return obj.admission.bed.bed_number if obj.admission and obj.admission.bed else "-"

    def get_wardName(self, obj):
        return obj.admission.ward_name if obj.admission else "-"

    def get_prescribedByName(self, obj):
        if obj.prescribed_by and obj.prescribed_by.user:
            return f"Dr. {obj.prescribed_by.user.get_full_name()}"
        return "Attending Physician"

    def get_prescribedBySpecialty(self, obj):
        return obj.prescribed_by.department if obj.prescribed_by else ""

    def get_discontinuedBy(self, obj):
        if obj.discontinued_by:
            return obj.discontinued_by.get_full_name() or obj.discontinued_by.username
        return None

    def get_allergyOverriddenBy(self, obj):
        if obj.allergy_overridden_by:
            return obj.allergy_overridden_by.get_full_name() or obj.allergy_overridden_by.username
        return None


class WardMedicationIndentItemSerializer(serializers.ModelSerializer):
    medicationOrderId = serializers.UUIDField(source='medication_order_id', required=False, allow_null=True)
    medicineId = serializers.UUIDField(source='medicine_id', required=False, allow_null=True)
    medicineName = serializers.CharField(source='medicine_name')
    quantityRequested = serializers.IntegerField(source='quantity_requested', default=1)
    quantityDispensed = serializers.IntegerField(source='quantity_dispensed', default=0)
    unitPrice = serializers.DecimalField(source='unit_price', max_digits=10, decimal_places=2, default=Decimal('0.00'))
    lineTotal = serializers.DecimalField(source='line_total', max_digits=10, decimal_places=2, default=Decimal('0.00'))

    class Meta:
        model = WardMedicationIndentItem
        fields = [
            'id', 'medicationOrderId', 'medicineId', 'medicineName', 'dosage', 'route',
            'quantityRequested', 'quantityDispensed', 'unitPrice', 'lineTotal', 'status'
        ]


class WardMedicationIndentSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    wardId = serializers.UUIDField(source='ward_id')
    wardName = serializers.CharField(source='ward.name', read_only=True)
    bedNumber = serializers.SerializerMethodField()
    indentNumber = serializers.CharField(source='indent_number', read_only=True)
    requestedById = serializers.UUIDField(source='requested_by_id', read_only=True)
    requestedByName = serializers.SerializerMethodField()
    dispensedBy = serializers.SerializerMethodField()
    dispensedAt = serializers.DateTimeField(source='dispensed_at', read_only=True)
    totalCost = serializers.DecimalField(source='total_cost', max_digits=10, decimal_places=2, required=False)
    items = WardMedicationIndentItemSerializer(many=True, read_only=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = WardMedicationIndent
        fields = [
            'id', 'indentNumber', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'wardId', 'wardName', 'bedNumber', 'requestedById', 'requestedByName',
            'priority', 'status', 'notes', 'totalCost', 'dispensedAt', 'dispensedBy',
            'items', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_bedNumber(self, obj):
        return obj.admission.bed.bed_number if obj.admission and obj.admission.bed else "-"

    def get_requestedByName(self, obj):
        if obj.requested_by:
            return obj.requested_by.get_full_name() or obj.requested_by.username
        return ""

    def get_dispensedBy(self, obj):
        if obj.dispensed_by:
            return obj.dispensed_by.get_full_name() or obj.dispensed_by.username
        return None


class InpatientDrugReturnSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    wardId = serializers.UUIDField(source='ward_id')
    wardName = serializers.CharField(source='ward.name', read_only=True)
    bedNumber = serializers.SerializerMethodField()
    returnNumber = serializers.CharField(source='return_number', read_only=True)
    returnedById = serializers.UUIDField(source='returned_by_id', read_only=True)
    returnedByName = serializers.SerializerMethodField()
    medicineId = serializers.UUIDField(source='medicine_id', required=False, allow_null=True)
    medicineName = serializers.CharField(source='medicine_name')
    quantityReturned = serializers.IntegerField(source='quantity_returned', default=1)
    unitPrice = serializers.DecimalField(source='unit_price', max_digits=10, decimal_places=2, default=Decimal('0.00'))
    creditAmount = serializers.DecimalField(source='credit_amount', max_digits=10, decimal_places=2, default=Decimal('0.00'))
    returnReason = serializers.CharField(source='return_reason', default='MEDICATION_CHANGED')
    conditionVerified = serializers.BooleanField(source='condition_verified', default=True)
    creditNoteReference = serializers.CharField(source='credit_note_reference', read_only=True)
    receivedByPharmacist = serializers.SerializerMethodField()
    creditedAt = serializers.DateTimeField(source='credited_at', read_only=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientDrugReturn
        fields = [
            'id', 'returnNumber', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'wardId', 'wardName', 'bedNumber', 'returnedById', 'returnedByName',
            'medicineId', 'medicineName', 'quantityReturned', 'unitPrice', 'creditAmount',
            'returnReason', 'conditionVerified', 'status', 'creditNoteReference',
            'receivedByPharmacist', 'creditedAt', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_bedNumber(self, obj):
        return obj.admission.bed.bed_number if obj.admission and obj.admission.bed else "-"

    def get_returnedByName(self, obj):
        if obj.returned_by:
            return obj.returned_by.get_full_name() or obj.returned_by.username
        return ""

    def get_receivedByPharmacist(self, obj):
        if obj.received_by_pharmacist:
            return obj.received_by_pharmacist.get_full_name() or obj.received_by_pharmacist.username
        return None


class InpatientInvestigationOrderSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    wardId = serializers.UUIDField(source='ward_id')
    wardName = serializers.CharField(source='ward.name', read_only=True)
    bedNumber = serializers.SerializerMethodField()
    orderNumber = serializers.CharField(source='order_number', read_only=True)
    orderType = serializers.CharField(source='order_type')
    isBedsidePortable = serializers.BooleanField(source='is_bedside_portable', default=False)
    testName = serializers.CharField(source='test_name')
    clinicalIndication = serializers.CharField(source='clinical_indication', required=False, allow_blank=True)
    orderedById = serializers.UUIDField(source='ordered_by_id', read_only=True)
    orderedByName = serializers.SerializerMethodField()
    orderedDoctorId = serializers.UUIDField(source='ordered_doctor_id', required=False, allow_null=True)
    orderedDoctorName = serializers.SerializerMethodField()
    orderedAt = serializers.DateTimeField(source='ordered_at', read_only=True)
    sampleBarcode = serializers.CharField(source='sample_barcode', required=False, allow_blank=True)
    sampleCollectedAt = serializers.DateTimeField(source='sample_collected_at', read_only=True)
    sampleCollectedByName = serializers.SerializerMethodField()
    wristbandScannedVerified = serializers.BooleanField(source='wristband_scanned_verified', default=False)
    isCritical = serializers.BooleanField(source='is_critical', default=False)
    criticalAlertDetails = serializers.CharField(source='critical_alert_details', required=False, allow_blank=True)
    criticalAlertedAt = serializers.DateTimeField(source='critical_alerted_at', read_only=True)
    criticalAcknowledgedAt = serializers.DateTimeField(source='critical_acknowledged_at', read_only=True)
    criticalAcknowledgedByName = serializers.SerializerMethodField()
    criticalReadBackConfirmed = serializers.BooleanField(source='critical_read_back_confirmed', default=False)
    criticalDoctorNotified = serializers.CharField(source='critical_doctor_notified', required=False, allow_blank=True)
    resultsSummary = serializers.CharField(source='results_summary', required=False, allow_blank=True)
    findingsJson = serializers.JSONField(source='findings_json', required=False)
    technologistNotes = serializers.CharField(source='technologist_notes', required=False, allow_blank=True)
    radiologistPathologistRemarks = serializers.CharField(source='radiologist_pathologist_remarks', required=False, allow_blank=True)
    reportSignedAt = serializers.DateTimeField(source='report_signed_at', read_only=True)
    reportSignedByName = serializers.SerializerMethodField()
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientInvestigationOrder
        fields = [
            'id', 'orderNumber', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'wardId', 'wardName', 'bedNumber', 'orderType', 'priority', 'isBedsidePortable',
            'testName', 'clinicalIndication', 'orderedById', 'orderedByName',
            'orderedDoctorId', 'orderedDoctorName', 'orderedAt', 'status',
            'sampleBarcode', 'sampleCollectedAt', 'sampleCollectedByName', 'wristbandScannedVerified',
            'isCritical', 'criticalAlertDetails', 'criticalAlertedAt',
            'criticalAcknowledgedAt', 'criticalAcknowledgedByName', 'criticalReadBackConfirmed',
            'criticalDoctorNotified', 'resultsSummary', 'findingsJson', 'technologistNotes',
            'radiologistPathologistRemarks', 'reportSignedAt', 'reportSignedByName', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_bedNumber(self, obj):
        return obj.admission.bed.bed_number if obj.admission and obj.admission.bed else "-"

    def get_orderedByName(self, obj):
        if obj.ordered_by:
            return obj.ordered_by.get_full_name() or obj.ordered_by.username
        return ""

    def get_orderedDoctorName(self, obj):
        if obj.ordered_doctor and obj.ordered_doctor.user:
            return f"Dr. {obj.ordered_doctor.user.get_full_name() or obj.ordered_doctor.user.username}"
        return ""

    def get_sampleCollectedByName(self, obj):
        if obj.sample_collected_by:
            return obj.sample_collected_by.get_full_name() or obj.sample_collected_by.username
        return ""

    def get_criticalAcknowledgedByName(self, obj):
        if obj.critical_acknowledged_by:
            return obj.critical_acknowledged_by.get_full_name() or obj.critical_acknowledged_by.username
        return ""

    def get_reportSignedByName(self, obj):
        if obj.report_signed_by:
            return obj.report_signed_by.get_full_name() or obj.report_signed_by.username
        return ""


class InpatientBloodTransfusionSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    wardId = serializers.UUIDField(source='ward_id')
    wardName = serializers.CharField(source='ward.name', read_only=True)
    bedNumber = serializers.SerializerMethodField()
    transfusionNumber = serializers.CharField(source='transfusion_number', read_only=True)
    prescribedById = serializers.UUIDField(source='prescribed_by_id', required=False, allow_null=True)
    prescribedByName = serializers.SerializerMethodField()
    bloodComponent = serializers.CharField(source='blood_component')
    unitsRequested = serializers.IntegerField(source='units_requested', default=1)
    bagSerialNumber = serializers.CharField(source='bag_serial_number', required=False, allow_blank=True)
    donorBloodGroup = serializers.CharField(source='donor_blood_group', required=False, allow_blank=True)
    patientBloodGroup = serializers.CharField(source='patient_blood_group', required=False, allow_blank=True)
    crossMatchReference = serializers.CharField(source='cross_match_reference', required=False, allow_blank=True)
    clinicalIndication = serializers.CharField(source='clinical_indication', required=False, allow_blank=True)
    nursePrimaryId = serializers.UUIDField(source='nurse_primary_id', required=False, allow_null=True)
    nursePrimaryName = serializers.SerializerMethodField()
    nurseWitnessId = serializers.UUIDField(source='nurse_witness_id', required=False, allow_null=True)
    nurseWitnessName = serializers.SerializerMethodField()
    dualVerificationConfirmed = serializers.BooleanField(source='dual_verification_confirmed', default=False)
    verifiedAt = serializers.DateTimeField(source='verified_at', read_only=True)
    baselineVitalsJson = serializers.JSONField(source='baseline_vitals_json', required=False)
    vitals15minJson = serializers.JSONField(source='vitals_15min_json', required=False)
    vitalsHourlyJson = serializers.JSONField(source='vitals_hourly_json', required=False)
    postTransfusionVitalsJson = serializers.JSONField(source='post_transfusion_vitals_json', required=False)
    startedAt = serializers.DateTimeField(source='started_at', read_only=True)
    completedAt = serializers.DateTimeField(source='completed_at', read_only=True)
    reactionObserved = serializers.BooleanField(source='reaction_observed', default=False)
    reactionType = serializers.CharField(source='reaction_type', default='NONE')
    reactionSymptoms = serializers.CharField(source='reaction_symptoms', required=False, allow_blank=True)
    reactionStoppedAt = serializers.DateTimeField(source='reaction_stopped_at', read_only=True)
    emergencyInterventions = serializers.CharField(source='emergency_interventions', required=False, allow_blank=True)
    bloodBankNotified = serializers.BooleanField(source='blood_bank_notified', default=False)
    unitReturnedForInvestigation = serializers.BooleanField(source='unit_returned_for_investigation', default=False)
    remarks = serializers.CharField(required=False, allow_blank=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = InpatientBloodTransfusion
        fields = [
            'id', 'transfusionNumber', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'wardId', 'wardName', 'bedNumber', 'prescribedById', 'prescribedByName',
            'bloodComponent', 'unitsRequested', 'bagSerialNumber', 'donorBloodGroup',
            'patientBloodGroup', 'crossMatchReference', 'clinicalIndication', 'status',
            'nursePrimaryId', 'nursePrimaryName', 'nurseWitnessId', 'nurseWitnessName',
            'dualVerificationConfirmed', 'verifiedAt', 'baselineVitalsJson', 'vitals15minJson',
            'vitalsHourlyJson', 'postTransfusionVitalsJson', 'startedAt', 'completedAt',
            'reactionObserved', 'reactionType', 'reactionSymptoms', 'reactionStoppedAt',
            'emergencyInterventions', 'bloodBankNotified', 'unitReturnedForInvestigation',
            'remarks', 'createdAt'
        ]

    def get_patientName(self, obj):
        if obj.admission and obj.admission.patient:
            return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}"
        return ""

    def get_patientUhid(self, obj):
        if obj.admission and obj.admission.patient:
            return obj.admission.patient.uhid
        return ""

    def get_bedNumber(self, obj):
        return obj.admission.bed.bed_number if obj.admission and obj.admission.bed else "-"

    def get_prescribedByName(self, obj):
        if obj.prescribed_by and obj.prescribed_by.user:
            return f"Dr. {obj.prescribed_by.user.get_full_name() or obj.prescribed_by.user.username}"
        return ""

    def get_nursePrimaryName(self, obj):
        if obj.nurse_primary:
            return obj.nurse_primary.get_full_name() or obj.nurse_primary.username
        return ""

    def get_nurseWitnessName(self, obj):
        if obj.nurse_witness:
            return obj.nurse_witness.get_full_name() or obj.nurse_witness.username
        return ""


# -------------------------------------------------------------------------
# Phase 8: Multi-Gate Discharge, Non-Standard Discharges, Terminal Bed Cleaning & MRD
# -------------------------------------------------------------------------

class DischargeGateClearanceSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    uhid = serializers.SerializerMethodField()
    wardName = serializers.SerializerMethodField()
    bedNumber = serializers.SerializerMethodField()
    dischargeType = serializers.CharField(source='discharge_type')
    initiatedAt = serializers.DateTimeField(source='initiated_at', read_only=True)
    initialNotes = serializers.CharField(source='initial_notes', required=False, allow_blank=True)
    isAllGatesCleared = serializers.SerializerMethodField()

    # Gate 1
    clinicalCleared = serializers.BooleanField(source='clinical_cleared')
    clinicalClearedAt = serializers.DateTimeField(source='clinical_cleared_at', required=False, allow_null=True)
    dischargeSummarySigned = serializers.BooleanField(source='discharge_summary_signed')
    clinicalNotes = serializers.CharField(source='clinical_notes', required=False, allow_blank=True)

    # Gate 2
    pharmacyCleared = serializers.BooleanField(source='pharmacy_cleared')
    pharmacyClearedAt = serializers.DateTimeField(source='pharmacy_cleared_at', required=False, allow_null=True)
    pharmacyUnconsumedMedsReturned = serializers.BooleanField(source='pharmacy_unconsumed_meds_returned')
    pharmacyNotes = serializers.CharField(source='pharmacy_notes', required=False, allow_blank=True)

    labCleared = serializers.BooleanField(source='lab_cleared')
    labClearedAt = serializers.DateTimeField(source='lab_cleared_at', required=False, allow_null=True)
    labPendingTestsResolved = serializers.BooleanField(source='lab_pending_tests_resolved')
    labNotes = serializers.CharField(source='lab_notes', required=False, allow_blank=True)

    radiologyCleared = serializers.BooleanField(source='radiology_cleared')
    radiologyClearedAt = serializers.DateTimeField(source='radiology_cleared_at', required=False, allow_null=True)
    radiologyNotes = serializers.CharField(source='radiology_notes', required=False, allow_blank=True)

    nursingCleared = serializers.BooleanField(source='nursing_cleared')
    nursingClearedAt = serializers.DateTimeField(source='nursing_cleared_at', required=False, allow_null=True)
    cannulaRemoved = serializers.BooleanField(source='cannula_removed')
    linenAndBadgesCollected = serializers.BooleanField(source='linen_and_badges_collected')
    dischargeSummaryHandedOver = serializers.BooleanField(source='discharge_summary_handed_over')
    dischargeVitalsStable = serializers.BooleanField(source='discharge_vitals_stable')
    nursingNotes = serializers.CharField(source='nursing_notes', required=False, allow_blank=True)

    bloodBankCleared = serializers.BooleanField(source='blood_bank_cleared')
    bloodBankClearedAt = serializers.DateTimeField(source='blood_bank_cleared_at', required=False, allow_null=True)

    # Gate 3
    billingCleared = serializers.BooleanField(source='billing_cleared')
    billingClearedAt = serializers.DateTimeField(source='billing_cleared_at', required=False, allow_null=True)
    finalBillAmount = serializers.DecimalField(source='final_bill_amount', max_digits=12, decimal_places=2, required=False)
    depositApplied = serializers.DecimalField(source='deposit_applied', max_digits=12, decimal_places=2, required=False)
    tpaSettled = serializers.DecimalField(source='tpa_settled', max_digits=12, decimal_places=2, required=False)
    patientPaid = serializers.DecimalField(source='patient_paid', max_digits=12, decimal_places=2, required=False)
    billingNotes = serializers.CharField(source='billing_notes', required=False, allow_blank=True)

    # Gate Pass & Physical Exit
    gatePassIssued = serializers.BooleanField(source='gate_pass_issued')
    gatePassNumber = serializers.CharField(source='gate_pass_number', required=False, allow_null=True)
    gatePassIssuedAt = serializers.DateTimeField(source='gate_pass_issued_at', required=False, allow_null=True)
    physicalExitConfirmed = serializers.BooleanField(source='physical_exit_confirmed')
    physicalExitAt = serializers.DateTimeField(source='physical_exit_at', required=False, allow_null=True)
    securityGuardName = serializers.CharField(source='security_guard_name', required=False, allow_blank=True)
    securityExitGate = serializers.CharField(source='security_exit_gate', required=False, allow_blank=True)

    class Meta:
        model = DischargeGateClearance
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'uhid', 'wardName', 'bedNumber',
            'dischargeType', 'initiatedAt', 'initialNotes', 'isAllGatesCleared',
            'clinicalCleared', 'clinicalClearedAt', 'dischargeSummarySigned', 'clinicalNotes',
            'pharmacyCleared', 'pharmacyClearedAt', 'pharmacyUnconsumedMedsReturned', 'pharmacyNotes',
            'labCleared', 'labClearedAt', 'labPendingTestsResolved', 'labNotes',
            'radiologyCleared', 'radiologyClearedAt', 'radiologyNotes',
            'nursingCleared', 'nursingClearedAt', 'cannulaRemoved', 'linenAndBadgesCollected',
            'dischargeSummaryHandedOver', 'dischargeVitalsStable', 'nursingNotes',
            'bloodBankCleared', 'bloodBankClearedAt',
            'billingCleared', 'billingClearedAt', 'finalBillAmount', 'depositApplied', 'tpaSettled', 'patientPaid', 'billingNotes',
            'gatePassIssued', 'gatePassNumber', 'gatePassIssuedAt',
            'physicalExitConfirmed', 'physicalExitAt', 'securityGuardName', 'securityExitGate'
        ]

    def get_patientName(self, obj):
        return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}".strip() if obj.admission and obj.admission.patient else ""

    def get_uhid(self, obj):
        return obj.admission.patient.uhid if obj.admission and obj.admission.patient else ""

    def get_wardName(self, obj):
        return obj.admission.ward_name if obj.admission else ""

    def get_bedNumber(self, obj):
        return obj.admission.bed.bed_number if obj.admission and obj.admission.bed else "-"

    def get_isAllGatesCleared(self, obj):
        return obj.is_all_gates_cleared()


class DischargeSummarySerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    patientAge = serializers.SerializerMethodField()
    patientGender = serializers.SerializerMethodField()
    consultantId = serializers.UUIDField(source='consultant_id')
    consultantName = serializers.SerializerMethodField()
    summaryNumber = serializers.CharField(source='summary_number', read_only=True)
    dischargeType = serializers.CharField(source='discharge_type')
    dischargeCondition = serializers.CharField(source='discharge_condition')
    admittingDiagnosis = serializers.CharField(source='admitting_diagnosis', required=False, allow_blank=True)
    finalDiagnosis = serializers.CharField(source='final_diagnosis')
    icd10Codes = serializers.ListField(source='icd10_codes_json', required=False)
    hospitalCourse = serializers.CharField(source='hospital_course')
    proceduresSummary = serializers.CharField(source='procedures_performed_summary', required=False, allow_blank=True)
    investigationsSummary = serializers.CharField(source='investigation_findings_summary', required=False, allow_blank=True)
    dischargeMedications = serializers.ListField(source='discharge_medications_json', required=False)
    dietaryAdvice = serializers.CharField(source='dietary_advice', required=False, allow_blank=True)
    activityRestrictions = serializers.CharField(source='activity_restrictions', required=False, allow_blank=True)
    emergencyRedFlags = serializers.CharField(source='emergency_red_flags', required=False, allow_blank=True)
    followUpDate = serializers.DateField(source='follow_up_date', required=False, allow_null=True)
    followUpInstructions = serializers.CharField(source='follow_up_instructions', required=False, allow_blank=True)
    isDigitallySigned = serializers.BooleanField(source='is_digitally_signed', required=False)
    signedAt = serializers.DateTimeField(source='signed_at', required=False, allow_null=True)
    signedByName = serializers.SerializerMethodField()
    draftedBy = serializers.SerializerMethodField()
    draftedAt = serializers.DateTimeField(source='drafted_at', read_only=True)
    editedBy = serializers.SerializerMethodField()
    editedAt = serializers.DateTimeField(source='edited_at', read_only=True)

    class Meta:
        model = DischargeSummary
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid', 'patientAge', 'patientGender',
            'consultantId', 'consultantName', 'summaryNumber', 'dischargeType', 'dischargeCondition',
            'admittingDiagnosis', 'finalDiagnosis', 'icd10Codes',
            'hospitalCourse', 'proceduresSummary', 'investigationsSummary',
            'dischargeMedications', 'dietaryAdvice', 'activityRestrictions', 'emergencyRedFlags',
            'followUpDate', 'followUpInstructions', 'isDigitallySigned', 'signedAt', 'signedByName',
            'draftedBy', 'draftedAt', 'editedBy', 'editedAt',
        ]

    @staticmethod
    def _who(u):
        # name and role, so the doctor sees who wrote it (e.g. "Sunita Rao · Nurse")
        return f"{u.get_full_name() or u.username} · {u.get_role_display()}" if u else ''

    def get_draftedBy(self, obj):
        return self._who(obj.drafted_by)

    def get_editedBy(self, obj):
        return self._who(obj.edited_by)

    def get_patientName(self, obj):
        return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}".strip() if obj.admission and obj.admission.patient else ""

    def get_patientUhid(self, obj):
        return obj.admission.patient.uhid if obj.admission and obj.admission.patient else ""

    def get_patientAge(self, obj):
        return compute_patient_age(getattr(obj.admission.patient, 'date_of_birth', None)) if obj.admission and obj.admission.patient else None

    def get_patientGender(self, obj):
        return obj.admission.patient.gender if obj.admission and obj.admission.patient else ""

    def get_consultantName(self, obj):
        if obj.consultant and obj.consultant.user:
            return f"Dr. {obj.consultant.user.get_full_name() or obj.consultant.user.username}"
        return ""

    def get_signedByName(self, obj):
        if obj.signed_by:
            return obj.signed_by.get_full_name() or obj.signed_by.username
        return ""


class NonStandardDischargeRecordSerializer(serializers.ModelSerializer):
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    dischargeType = serializers.CharField(source='discharge_type')
    incidentTimestamp = serializers.DateTimeField(source='incident_timestamp', read_only=True)
    loggedByName = serializers.SerializerMethodField()

    class Meta:
        model = NonStandardDischargeRecord
        fields = [
            'id', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'dischargeType', 'incidentTimestamp', 'loggedByName',
            'lama_reason', 'clinical_risks_explained', 'potential_consequences_warned',
            'refusal_declaration_acknowledged', 'attendant_name', 'attendant_relationship',
            'attendant_contact', 'witness_nurse_name', 'consultant_notified', 'against_advice',
            'last_seen_time', 'last_seen_location', 'security_officer_notified',
            'security_broadcast_time', 'police_report_filed', 'police_station', 'police_dd_number',
            'patient_belongings_inventory',
            'pronouncement_timestamp', 'immediate_cause_of_death', 'antecedent_cause_of_death',
            'underlying_cause_of_death', 'contributory_conditions', 'mccd_form_number',
            'death_registration_slip_issued', 'body_tagged', 'body_tag_number',
            'mortuary_freezer_allotted', 'police_handover_required', 'belongings_handed_over_to',
            'pronounced_by', 'mccd_issued', 'body_handed_over_to',
            'receiving_hospital_name', 'receiving_doctor_contact', 'reason_for_transfer',
            'ambulance_type', 'paramedic_in_charge', 'clinical_summary_enclosed',
            'en_route_critical_instructions'
        ]

    def get_patientName(self, obj):
        return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}".strip() if obj.admission and obj.admission.patient else ""

    def get_patientUhid(self, obj):
        return obj.admission.patient.uhid if obj.admission and obj.admission.patient else ""

    def get_loggedByName(self, obj):
        return obj.logged_by.get_full_name() or obj.logged_by.username if obj.logged_by else ""


class TerminalBedCleaningTicketSerializer(serializers.ModelSerializer):
    ticketNumber = serializers.CharField(source='ticket_number', read_only=True)
    bedId = serializers.UUIDField(source='bed_id')
    bedNumber = serializers.CharField(source='bed.bed_number', read_only=True)
    wardName = serializers.CharField(source='ward.name', read_only=True)
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True, allow_null=True)
    vacatedAt = serializers.DateTimeField(source='vacated_at', read_only=True)
    status = serializers.CharField()
    cleaningType = serializers.CharField(source='cleaning_type')
    mattressSanitized = serializers.BooleanField(source='mattress_sanitized')
    linenChanged = serializers.BooleanField(source='linen_changed')
    sideRailsAndMonitorsDisinfected = serializers.BooleanField(source='side_rails_and_monitors_disinfected')
    bathroomSanitized = serializers.BooleanField(source='bathroom_sanitized')
    curtainsChanged = serializers.BooleanField(source='curtains_changed')
    uvGermicidalCycleRun = serializers.BooleanField(source='uv_germicidal_cycle_run')
    housekeeperName = serializers.CharField(source='housekeeper_name', required=False, allow_blank=True)
    startedAt = serializers.DateTimeField(source='started_at', required=False, allow_null=True)
    completedAt = serializers.DateTimeField(source='completed_at', required=False, allow_null=True)
    verifiedByName = serializers.SerializerMethodField()
    notes = serializers.CharField(required=False, allow_blank=True)

    class Meta:
        model = TerminalBedCleaningTicket
        fields = [
            'id', 'ticketNumber', 'bedId', 'bedNumber', 'wardName', 'admissionNumber',
            'vacatedAt', 'status', 'cleaningType',
            'mattressSanitized', 'linenChanged', 'sideRailsAndMonitorsDisinfected',
            'bathroomSanitized', 'curtainsChanged', 'uvGermicidalCycleRun',
            'housekeeperName', 'startedAt', 'completedAt', 'verifiedByName', 'notes'
        ]

    def get_verifiedByName(self, obj):
        return obj.verified_by.get_full_name() or obj.verified_by.username if obj.verified_by else ""


class MedicalRecordsDossierSerializer(serializers.ModelSerializer):
    dossierNumber = serializers.CharField(source='dossier_number', read_only=True)
    admissionId = serializers.UUIDField(source='admission_id')
    admissionNumber = serializers.CharField(source='admission.admission_number', read_only=True)
    patientName = serializers.SerializerMethodField()
    patientUhid = serializers.SerializerMethodField()
    dossierStatus = serializers.CharField(source='dossier_status')
    primaryIcd10Code = serializers.CharField(source='primary_icd10_code', required=False, allow_blank=True)
    primaryIcd10Description = serializers.CharField(source='primary_icd10_description', required=False, allow_blank=True)
    secondaryIcd10Codes = serializers.ListField(source='secondary_icd10_codes_json', required=False)
    cptProcedureCodes = serializers.ListField(source='cpt_procedure_codes_json', required=False)
    drgCode = serializers.CharField(source='drg_code', required=False, allow_blank=True)
    codedByName = serializers.SerializerMethodField()
    codedAt = serializers.DateTimeField(source='coded_at', required=False, allow_null=True)
    physicalLocationBox = serializers.CharField(source='physical_location_box', required=False, allow_blank=True)
    digitalSealHash = serializers.CharField(source='digital_seal_hash', read_only=True)
    archivedAt = serializers.DateTimeField(source='archived_at', required=False, allow_null=True)
    archivedByName = serializers.SerializerMethodField()
    statutoryRetentionUntil = serializers.DateField(source='statutory_retention_until', required=False, allow_null=True)

    class Meta:
        model = MedicalRecordsDossier
        fields = [
            'id', 'dossierNumber', 'admissionId', 'admissionNumber', 'patientName', 'patientUhid',
            'dossierStatus', 'primaryIcd10Code', 'primaryIcd10Description', 'secondaryIcd10Codes',
            'cptProcedureCodes', 'drgCode', 'codedByName', 'codedAt',
            'physicalLocationBox', 'digitalSealHash', 'archivedAt', 'archivedByName', 'statutoryRetentionUntil'
        ]

    def get_patientName(self, obj):
        return f"{obj.admission.patient.first_name} {obj.admission.patient.last_name}".strip() if obj.admission and obj.admission.patient else ""

    def get_patientUhid(self, obj):
        return obj.admission.patient.uhid if obj.admission and obj.admission.patient else ""

    def get_codedByName(self, obj):
        return obj.coded_by.get_full_name() or obj.coded_by.username if obj.coded_by else ""

    def get_archivedByName(self, obj):
        return obj.archived_by.get_full_name() or obj.archived_by.username if obj.archived_by else ""





