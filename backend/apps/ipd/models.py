import uuid
from decimal import Decimal
from django.db import models
from django.utils import timezone
from apps.patients.models import Patient
from apps.accounts.models import DoctorProfile, User
from apps.organization.models import Bed, Ward


class AdmissionStatus(models.TextChoices):
    ADMITTED = 'ADMITTED', 'Admitted'
    OBSERVATION = 'OBSERVATION', 'Observation'
    PRE_OP = 'PRE_OP', 'Pre-Op'
    IN_OT = 'IN_OT', 'In Operation Theatre'
    POST_OP = 'POST_OP', 'Post-Op'
    DISCHARGE_INITIATED = 'DISCHARGE_INITIATED', 'Discharge Initiated'
    FINANCIALLY_CLEARED = 'FINANCIALLY_CLEARED', 'Financially Cleared'
    DISCHARGED = 'DISCHARGED', 'Discharged'
    LAMA = 'LAMA', 'Left Against Medical Advice (LAMA)'
    ABSCONDED = 'ABSCONDED', 'Absconded / Walkout'
    TRANSFERRED_OUT = 'TRANSFERRED_OUT', 'Transferred to Higher Center'
    DECEASED = 'DECEASED', 'Expired / Deceased'


# In hospital with the running bill still open: departments charge it instead of asking for payment first.
# FINANCIALLY_CLEARED is excluded (the bill is settled); a discharge that has only started is still in hospital.
IN_HOSPITAL_STATUSES = ('ADMITTED', 'OBSERVATION', 'PRE_OP', 'IN_OT', 'POST_OP', 'DISCHARGE_INITIATED')


class AdmissionReferralSource(models.TextChoices):
    OPD = 'OPD', 'OPD Doctor Consultation'
    EMERGENCY = 'EMERGENCY', 'Emergency & Trauma Triage'
    DIRECT = 'DIRECT', 'Direct / Walk-In Admission'
    TRANSFER_IN = 'TRANSFER_IN', 'External Transfer In'


class IsolationType(models.TextChoices):
    NONE = 'NONE', 'No Isolation Required'
    CONTACT = 'CONTACT', 'Contact Precautions'
    DROPLET = 'DROPLET', 'Droplet Precautions'
    AIRBORNE = 'AIRBORNE', 'Airborne Negative Pressure'
    PROTECTIVE = 'PROTECTIVE', 'Protective Isolation (Immunocompromised)'


class DietCategory(models.TextChoices):
    REGULAR = 'REGULAR', 'Regular Normal Diet'
    SOFT = 'SOFT', 'Soft / Low Residue Diet'
    DIABETIC = 'DIABETIC', 'Diabetic Diet'
    RENAL = 'RENAL', 'Renal Diet (Low Protein/Low Potassium)'
    NPO_FASTING = 'NPO_FASTING', 'Nil Per Os (NPO / Fasting)'
    HIGH_PROTEIN = 'HIGH_PROTEIN', 'High Protein Diet'
    CLEAR_LIQUID = 'CLEAR_LIQUID', 'Clear Liquid Diet'


class InpatientAdmission(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission_number = models.CharField(max_length=50, unique=True, db_index=True)
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name='admissions')
    admitting_doctor = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True)
    primary_specialty = models.CharField(max_length=100, default='General Medicine')
    referred_from = models.CharField(max_length=30, choices=AdmissionReferralSource.choices, default=AdmissionReferralSource.DIRECT)

    admission_date = models.DateTimeField(default=timezone.now)
    discharge_date = models.DateTimeField(null=True, blank=True)
    planned_discharge_date = models.DateField(null=True, blank=True)

    initial_ward = models.ForeignKey(Ward, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    current_ward = models.ForeignKey(Ward, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    ward_name = models.CharField(max_length=120, default='General Ward')
    bed = models.ForeignKey(Bed, on_delete=models.SET_NULL, null=True, blank=True, related_name='admissions')

    status = models.CharField(max_length=50, choices=AdmissionStatus.choices, default=AdmissionStatus.ADMITTED)
    admitting_diagnosis = models.TextField(blank=True, default='')

    # Medico-Legal Case (MLC)
    is_mlc = models.BooleanField(default=False)
    mlc_number = models.CharField(max_length=50, blank=True, default='')

    # Clinical Care Flags
    isolation_required = models.BooleanField(default=False)
    isolation_type = models.CharField(max_length=30, choices=IsolationType.choices, default=IsolationType.NONE)
    diet_category = models.CharField(max_length=30, choices=DietCategory.choices, default=DietCategory.REGULAR)

    # Financial / Advance Deposit Tracking
    advance_amount_paid = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    deposit_receipt_number = models.CharField(max_length=60, blank=True, default='')
    is_clinical_emergency_exemption = models.BooleanField(default=False)
    emergency_exemption_authorized_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    emergency_exemption_reason = models.CharField(max_length=255, blank=True, default='')

    discharge_summary = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inpatient_admissions'
        ordering = ['-admission_date']

    def __str__(self):
        return f"Admission {self.admission_number} - {self.patient.first_name} {self.patient.last_name}"


class AttendantPassType(models.TextChoices):
    PRIMARY_ATTENDANT = 'PRIMARY_ATTENDANT', 'Primary Attendant (24x7 Bedside Stay)'
    VISITOR = 'VISITOR', 'Visitor Pass (Visiting Hours Only)'


class AttendantPassRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='attendant_passes')
    pass_type = models.CharField(max_length=40, choices=AttendantPassType.choices, default=AttendantPassType.PRIMARY_ATTENDANT)
    pass_number = models.CharField(max_length=50, unique=True, db_index=True)
    pass_barcode = models.CharField(max_length=60, unique=True, db_index=True)
    attendant_name = models.CharField(max_length=120)
    attendant_relationship = models.CharField(max_length=60, default='Next of Kin')
    attendant_phone = models.CharField(max_length=30, blank=True, default='')
    attendant_govt_id_type = models.CharField(max_length=30, default='AADHAAR')
    attendant_govt_id_number = models.CharField(max_length=60, blank=True, default='')
    issued_at = models.DateTimeField(default=timezone.now)
    valid_until = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    security_checked_in = models.BooleanField(default=False)
    security_last_check = models.DateTimeField(null=True, blank=True)
    issued_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'attendant_pass_records'
        ordering = ['-issued_at']

    def __str__(self):
        return f"{self.pass_number} ({self.pass_type}) - {self.attendant_name}"


class InpatientMLCRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.OneToOneField(InpatientAdmission, on_delete=models.CASCADE, related_name='mlc_record')
    mlc_number = models.CharField(max_length=50, unique=True, db_index=True)
    incident_type = models.CharField(max_length=60, default='RTA_ROAD_ACCIDENT')
    incident_date_time = models.DateTimeField(null=True, blank=True)
    incident_location = models.CharField(max_length=200, blank=True, default='')
    brought_by = models.CharField(max_length=60, default='POLICE')
    brought_by_name = models.CharField(max_length=120, blank=True, default='')
    brought_by_phone = models.CharField(max_length=30, blank=True, default='')
    police_station_name = models.CharField(max_length=120, blank=True, default='')
    police_station_jurisdiction = models.CharField(max_length=120, blank=True, default='')
    constable_name_badge = models.CharField(max_length=120, blank=True, default='')
    intimation_sent_at = models.DateTimeField(null=True, blank=True)
    intimation_acknowledged_by = models.CharField(max_length=120, blank=True, default='')
    injury_nature = models.TextField(blank=True, default='')
    clinical_notes_sealed = models.TextField(blank=True, default='')
    evidence_sealed = models.BooleanField(default=False)
    evidence_description = models.TextField(blank=True, default='')
    registered_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_mlc_records'

    def __str__(self):
        return f"MLC {self.mlc_number} - {self.incident_type}"


class AdmissionReferralAdvice(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name='admission_referrals')
    referring_doctor = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='admission_referrals')
    referral_source = models.CharField(max_length=30, choices=AdmissionReferralSource.choices, default=AdmissionReferralSource.OPD)
    recommended_ward_type = models.CharField(max_length=60, default='General Ward')
    priority = models.CharField(max_length=30, default='ROUTINE')  # ROUTINE | URGENT | STAT_EMERGENCY
    provisional_diagnosis = models.TextField(blank=True, default='')
    clinical_notes = models.TextField(blank=True, default='')
    status = models.CharField(max_length=30, default='PENDING_ADMISSION')  # PENDING_ADMISSION | ADMITTED | CANCELLED
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.SET_NULL, null=True, blank=True, related_name='referral_source_record')
    # the OPD visit whose consultation advised the admission (apps/ipd/referrals.py)
    opd_visit_id = models.CharField(max_length=64, blank=True, default='', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'admission_referral_advices'
        ordering = ['-created_at']

    def __str__(self):
        return f"Referral for {self.patient.uhid} from {self.referral_source} ({self.status})"


class MARStatus(models.TextChoices):
    SCHEDULED = 'SCHEDULED', 'Scheduled'
    GIVEN = 'GIVEN', 'Given'
    MISSED = 'MISSED', 'Missed'
    PATIENT_REFUSED = 'PATIENT_REFUSED', 'Patient Refused'
    HELD_BY_DOCTOR = 'HELD_BY_DOCTOR', 'Held by Doctor'


class InpatientMedicationRoute(models.TextChoices):
    ORAL = 'ORAL', 'Oral (PO)'
    IV_BOLUS = 'IV_BOLUS', 'Intravenous Bolus (IV)'
    IV_INFUSION = 'IV_INFUSION', 'Intravenous Infusion'
    IM = 'IM', 'Intramuscular (IM)'
    SC = 'SC', 'Subcutaneous (SC)'
    INHALATION = 'INHALATION', 'Inhalation / Nebulization'
    TOPICAL = 'TOPICAL', 'Topical Application'
    SUBLINGUAL = 'SUBLINGUAL', 'Sublingual (SL)'
    RECTAL = 'RECTAL', 'Rectal (PR)'
    OPHTHALMIC = 'OPHTHALMIC', 'Ophthalmic (Eye)'
    OTIC = 'OTIC', 'Otic (Ear)'
    NASAL = 'NASAL', 'Nasal'


class InpatientMedicationFrequency(models.TextChoices):
    STAT = 'STAT', 'STAT (Once immediately)'
    OD = 'OD', 'Once daily (OD)'
    BD = 'BD', 'Twice daily (BD)'
    TID = 'TID', 'Three times daily (TID)'
    QID = 'QID', 'Four times daily (QID)'
    Q4H = 'Q4H', 'Every 4 hours'
    Q6H = 'Q6H', 'Every 6 hours'
    Q8H = 'Q8H', 'Every 8 hours'
    Q12H = 'Q12H', 'Every 12 hours'
    HS = 'HS', 'At bedtime (HS)'
    PRN = 'PRN', 'As needed (PRN / SOS)'


class InpatientMedicationOrderStatus(models.TextChoices):
    ACTIVE = 'ACTIVE', 'Active'
    HELD = 'HELD', 'Held'
    DISCONTINUED = 'DISCONTINUED', 'Discontinued'
    COMPLETED = 'COMPLETED', 'Completed'


class MedicationAdministration(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='mar_records')
    medication_order = models.ForeignKey('InpatientMedicationOrder', on_delete=models.SET_NULL, null=True, blank=True, related_name='administrations')
    medication_name = models.CharField(max_length=200)
    dosage = models.CharField(max_length=100)
    route = models.CharField(max_length=50, choices=InpatientMedicationRoute.choices, default=InpatientMedicationRoute.ORAL)
    scheduled_slot = models.CharField(max_length=50, default='08:00_MORNING')
    scheduled_time = models.CharField(max_length=50)
    administered_time = models.DateTimeField(null=True, blank=True)
    administered_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='ipd_administered_medications')
    is_given = models.BooleanField(default=False)
    status = models.CharField(max_length=30, choices=MARStatus.choices, default=MARStatus.SCHEDULED)
    omission_reason = models.TextField(blank=True, null=True)
    site_of_administration = models.CharField(max_length=100, blank=True, null=True)
    is_high_alert = models.BooleanField(default=False)
    is_narcotic = models.BooleanField(default=False)
    dual_witness_nurse = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='ipd_witnessed_medications')
    dual_witness_at = models.DateTimeField(null=True, blank=True)
    remarks = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'medication_administrations'
        ordering = ['scheduled_time', 'created_at']

    def __str__(self):
        return f"{self.medication_name} ({self.status})"



class DeviceType(models.TextChoices):
    MULTIPARA_MONITOR = 'MULTIPARA_MONITOR', 'Multipara Patient Monitor'
    MECHANICAL_VENTILATOR = 'MECHANICAL_VENTILATOR', 'Mechanical Ventilator'
    BIPAP_CPAP = 'BIPAP_CPAP', 'BiPAP / CPAP Machine'
    SYRINGE_PUMP = 'SYRINGE_PUMP', 'Syringe Infusion Pump'
    INFUSION_PUMP = 'INFUSION_PUMP', 'Volumetric Infusion Pump'
    AIR_MATTRESS = 'AIR_MATTRESS', 'Alternating Pressure Air Mattress'
    DEFIBRILLATOR = 'DEFIBRILLATOR', 'Defibrillator / Crash Cart'
    PORTABLE_SUCTION = 'PORTABLE_SUCTION', 'Portable Suction Machine'


class DeviceAllocationStatus(models.TextChoices):
    ACTIVE = 'ACTIVE', 'Active / In Use'
    RELEASED = 'RELEASED', 'Released / Returned'
    MAINTENANCE = 'MAINTENANCE', 'Faulty / Maintenance'


class BedsideBiomedicalDeviceAllocation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, null=True, blank=True, related_name='device_allocations')
    bed = models.ForeignKey(Bed, on_delete=models.CASCADE, related_name='device_allocations')
    device_type = models.CharField(max_length=60, choices=DeviceType.choices, default=DeviceType.MULTIPARA_MONITOR)
    device_name = models.CharField(max_length=150)
    asset_code = models.CharField(max_length=80, blank=True, default='')
    allocated_at = models.DateTimeField(auto_now_add=True)
    released_at = models.DateTimeField(null=True, blank=True)
    allocated_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    daily_tariff = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    hourly_tariff = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    tariff_code = models.CharField(max_length=50, blank=True, default='')
    is_billable = models.BooleanField(default=True)
    status = models.CharField(max_length=30, choices=DeviceAllocationStatus.choices, default=DeviceAllocationStatus.ACTIVE)
    last_accrued_at = models.DateTimeField(null=True, blank=True)
    total_accrued_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'bedside_device_allocations'
        ordering = ['-allocated_at']

    def __str__(self):
        return f"{self.device_name} on Bed {self.bed.bed_number} ({self.status})"


# -------------------------------------------------------------------------
# Phase 3: Ward Operations, Nursing Station, Vitals & Safety Scores
# -------------------------------------------------------------------------

class MewsAlertLevel(models.TextChoices):
    NORMAL = 'NORMAL', 'Normal (0-1)'
    YELLOW_WATCH = 'YELLOW_WATCH', 'Yellow Watch (2-3)'
    ORANGE_URGENT = 'ORANGE_URGENT', 'Orange Urgent (4-5)'
    RED_CRITICAL = 'RED_CRITICAL', 'Red Critical (>= 6)'


class AvpuResponse(models.TextChoices):
    ALERT = 'ALERT', 'Alert (A)'
    VOICE = 'VOICE', 'Responds to Voice (V)'
    PAIN = 'PAIN', 'Responds to Pain (P)'
    UNRESPONSIVE = 'UNRESPONSIVE', 'Unresponsive (U)'


class InpatientVitals(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='vitals_records')
    recorded_at = models.DateTimeField(default=timezone.now)
    nurse = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    pulse_bpm = models.IntegerField(help_text='Heart rate in beats per minute')
    systolic_bp = models.IntegerField(help_text='Systolic blood pressure in mmHg')
    diastolic_bp = models.IntegerField(help_text='Diastolic blood pressure in mmHg')
    respiratory_rate = models.IntegerField(help_text='Breaths per minute')
    temperature_f = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('98.60'))
    spo2_percent = models.IntegerField(default=98, help_text='Oxygen saturation percentage')
    avpu_response = models.CharField(max_length=20, choices=AvpuResponse.choices, default=AvpuResponse.ALERT)

    pain_score = models.IntegerField(default=0, help_text='Numeric rating 0-10')
    gcs_score = models.IntegerField(null=True, blank=True, help_text='Glasgow Coma Scale 3-15')
    blood_glucose_random = models.IntegerField(null=True, blank=True, help_text='mg/dL')

    mews_score = models.IntegerField(default=0)
    alert_level = models.CharField(max_length=30, choices=MewsAlertLevel.choices, default=MewsAlertLevel.NORMAL)
    clinical_notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    # 21 Nov 2026: vitals taken by a doctor's assistant wait for that doctor's sign (`nurse` holds who took them)
    for_doctor = models.ForeignKey('accounts.DoctorProfile', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    cosign_status = models.CharField(max_length=10, blank=True, default='')     # '' none needed · PENDING · SIGNED · REJECTED
    cosigned_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    cosigned_at = models.DateTimeField(null=True, blank=True)
    cosign_note = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'inpatient_vitals'
        ordering = ['-recorded_at']

    def calculate_mews(self):
        score = 0
        sbp = self.systolic_bp
        if sbp <= 70:
            score += 3
        elif 71 <= sbp <= 80:
            score += 2
        elif 81 <= sbp <= 100:
            score += 1
        elif 101 <= sbp <= 199:
            score += 0
        else:
            score += 2

        hr = self.pulse_bpm
        if hr < 40:
            score += 2
        elif 40 <= hr <= 50:
            score += 1
        elif 51 <= hr <= 100:
            score += 0
        elif 101 <= hr <= 110:
            score += 1
        elif 111 <= hr <= 129:
            score += 2
        else:
            score += 3

        rr = self.respiratory_rate
        if rr < 9:
            score += 2
        elif 9 <= rr <= 14:
            score += 0
        elif 15 <= rr <= 20:
            score += 1
        elif 21 <= rr <= 29:
            score += 2
        else:
            score += 3

        temp = float(self.temperature_f)
        if temp < 95.0:
            score += 2
        elif 95.0 <= temp <= 100.4:
            score += 0
        elif 100.5 <= temp <= 101.2:
            score += 1
        else:
            score += 2

        if self.avpu_response == AvpuResponse.VOICE:
            score += 1
        elif self.avpu_response == AvpuResponse.PAIN:
            score += 2
        elif self.avpu_response == AvpuResponse.UNRESPONSIVE:
            score += 3

        self.mews_score = score
        if score >= 6:
            self.alert_level = MewsAlertLevel.RED_CRITICAL
        elif score >= 4:
            self.alert_level = MewsAlertLevel.ORANGE_URGENT
        elif score >= 2:
            self.alert_level = MewsAlertLevel.YELLOW_WATCH
        else:
            self.alert_level = MewsAlertLevel.NORMAL
        return score

    def save(self, *args, **kwargs):
        self.calculate_mews()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.admission.patient.uhid} Vitals MEWS={self.mews_score} ({self.alert_level})"


class RiskAssessmentType(models.TextChoices):
    MORSE_FALL = 'MORSE_FALL', 'Morse Fall Risk Assessment'
    BRADEN_PRESSURE_ULCER = 'BRADEN_PRESSURE_ULCER', 'Braden Pressure Ulcer Risk Assessment'


class RiskLevel(models.TextChoices):
    NO_RISK = 'NO_RISK', 'No Identified Risk'
    LOW = 'LOW', 'Low Risk'
    MODERATE = 'MODERATE', 'Moderate Risk'
    HIGH = 'HIGH', 'High Risk'


class InpatientRiskAssessment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='risk_assessments')
    assessment_type = models.CharField(max_length=40, choices=RiskAssessmentType.choices)
    score = models.IntegerField()
    risk_level = models.CharField(max_length=30, choices=RiskLevel.choices)
    scoring_breakdown_json = models.JSONField(default=dict, blank=True)
    action_plan_interventions_json = models.JSONField(default=list, blank=True)
    assessed_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    assessed_at = models.DateTimeField(default=timezone.now)
    next_reassessment_due = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_risk_assessments'
        ordering = ['-assessed_at']

    def __str__(self):
        return f"{self.assessment_type} for {self.admission.patient.uhid}: Score={self.score} ({self.risk_level})"


class CodeBlueStatus(models.TextChoices):
    ACTIVE = 'ACTIVE', 'Active / Siren Broadcasting'
    ROSC_ACHIEVED = 'ROSC_ACHIEVED', 'Return of Spontaneous Circulation (ROSC)'
    DECLARED_DECEASED = 'DECLARED_DECEASED', 'Declared Deceased / Expired'
    FALSE_ALARM = 'FALSE_ALARM', 'False Alarm / Stood Down'
    RESOLVED = 'RESOLVED', 'Resolved & Patient Stabilized'


class CodeBlueIncident(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    incident_number = models.CharField(max_length=50, unique=True, db_index=True)
    ward = models.ForeignKey(Ward, on_delete=models.CASCADE, related_name='code_blue_incidents')
    bed = models.ForeignKey(Bed, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.SET_NULL, null=True, blank=True, related_name='code_blue_incidents')
    triggered_at = models.DateTimeField(default=timezone.now)
    triggered_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    responder_arrival_at = models.DateTimeField(null=True, blank=True)
    cpr_duration_minutes = models.IntegerField(default=0)
    defibrillator_shocks_count = models.IntegerField(default=0)
    lead_anesthetist = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    status = models.CharField(max_length=40, choices=CodeBlueStatus.choices, default=CodeBlueStatus.ACTIVE)
    resuscitation_notes = models.TextField(blank=True, default='')
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'code_blue_incidents'
        ordering = ['-triggered_at']

    def __str__(self):
        return f"Code Blue {self.incident_number} in {self.ward.name} ({self.status})"


class InpatientFluidBalanceRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='fluid_records')
    recorded_at = models.DateTimeField(default=timezone.now)
    nurse = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    intake_oral_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    intake_iv_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    intake_tube_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    intake_blood_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))

    output_urine_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    output_drain_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    output_vomitus_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    output_stool_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    output_aspirate_ml = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))

    total_intake_ml = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    total_output_ml = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    net_balance_ml = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))

    remarks = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_fluid_balance_records'
        ordering = ['-recorded_at']

    def save(self, *args, **kwargs):
        self.total_intake_ml = (self.intake_oral_ml or Decimal('0.00')) + (self.intake_iv_ml or Decimal('0.00')) + (self.intake_tube_ml or Decimal('0.00')) + (self.intake_blood_ml or Decimal('0.00'))
        self.total_output_ml = (self.output_urine_ml or Decimal('0.00')) + (self.output_drain_ml or Decimal('0.00')) + (self.output_vomitus_ml or Decimal('0.00')) + (self.output_stool_ml or Decimal('0.00')) + (self.output_aspirate_ml or Decimal('0.00'))
        self.net_balance_ml = self.total_intake_ml - self.total_output_ml
        super().save(*args, **kwargs)

    def __str__(self):
        return f"Fluid Balance for {self.admission.patient.uhid}: Net {self.net_balance_ml} mL at {self.recorded_at}"


class InpatientShiftHandover(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='shift_handovers')
    ward = models.ForeignKey(Ward, on_delete=models.CASCADE, related_name='+')
    shift_date = models.DateField(default=timezone.now)
    shift_code = models.CharField(max_length=20, default='MORNING')
    outgoing_nurse = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    incoming_nurse = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    situation = models.TextField(help_text='Situation: Current patient state, diagnosis, day of stay')
    background = models.TextField(help_text='Background: Medical history, surgical interventions, comorbidities')
    assessment = models.TextField(help_text='Assessment: Vital stability, MEWS trend, IV cannula, drains, fall risk')
    recommendation = models.TextField(help_text='Recommendation: Next shift tasks, pending labs, doctor reviews')

    acknowledged_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_shift_handovers'
        ordering = ['-created_at']

    def __str__(self):
        return f"SBAR Handover for {self.admission.patient.uhid} on {self.shift_date} ({self.shift_code})"


class BedTransferHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='bed_transfers')
    from_ward = models.ForeignKey(Ward, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    to_ward = models.ForeignKey(Ward, on_delete=models.CASCADE, related_name='+')
    from_bed = models.ForeignKey(Bed, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    to_bed = models.ForeignKey(Bed, on_delete=models.CASCADE, related_name='+')
    transfer_reason = models.TextField()
    transferred_at = models.DateTimeField(default=timezone.now)
    transferred_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    from_bed_daily_tariff = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    to_bed_daily_tariff = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'bed_transfer_histories'
        ordering = ['-transferred_at']

    def __str__(self):
        return f"Transfer of {self.admission.patient.uhid} from {self.from_bed} to {self.to_bed}"


# -------------------------------------------------------------------------
# Phase 4: Clinical Rounds (SOAP), CPOE Directives, Code Status & Consults
# -------------------------------------------------------------------------

class RoundType(models.TextChoices):
    CHIEF_CONSULTANT = 'CHIEF_CONSULTANT', 'Chief Consultant Morning Round'
    REGULAR_VISIT = 'REGULAR_VISIT', 'Attending Physician Daily Round'
    EMERGENCY_CALL = 'EMERGENCY_CALL', 'Emergency / SOS Call'
    CROSS_REFERENCE = 'CROSS_REFERENCE', 'Specialist Cross-Consultation Round'
    RMO_NIGHT_ROUND = 'RMO_NIGHT_ROUND', 'Resident Medical Officer (RMO) Night Round'


class ResuscitationCodeStatus(models.TextChoices):
    FULL_CODE = 'FULL_CODE', 'Full Code — All ACLS Resuscitation Measures'
    DNR = 'DNR', 'Do Not Resuscitate (DNR) — No CPR / No Shocks'
    DNI = 'DNI', 'Do Not Intubate (DNI) — Non-invasive Ventilation & Meds Only'


class InpatientClinicalRound(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='clinical_rounds')
    doctor = models.ForeignKey(DoctorProfile, on_delete=models.PROTECT, related_name='inpatient_rounds')
    round_type = models.CharField(max_length=40, choices=RoundType.choices, default=RoundType.REGULAR_VISIT)
    round_timestamp = models.DateTimeField(default=timezone.now)

    # SOAP Progress Notes
    subjective_notes = models.TextField(help_text='Subjective: Patient symptoms, complaints, overnight events, pain scale')
    objective_findings = models.TextField(help_text='Objective: Physical examination, systemic findings (CVS/RS/PA/CNS), surgical dressing, drains')
    assessment = models.TextField(help_text='Assessment: Clinical impression, recovery trajectory, complication risk, MEWS review')
    plan_of_care = models.TextField(help_text='Plan: Next 24-hr action plan, planned procedures, lab orders, discharge readiness')

    # Resuscitation Code Status
    code_status = models.CharField(max_length=20, choices=ResuscitationCodeStatus.choices, default=ResuscitationCodeStatus.FULL_CODE)
    code_status_discussion_notes = models.TextField(blank=True, default='', help_text='Discussion with patient / attendant regarding goals of care')
    code_status_confirmed_with = models.CharField(max_length=150, blank=True, default='')

    # Auto-charge & Accounts Integration
    is_billable = models.BooleanField(default=True)
    visit_fee = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    billed_charge_id = models.CharField(max_length=100, blank=True, default='')
    # doctor-access Phase 6: who typed it, and the co-sign when it was entered for the doctor above by someone else
    entered_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    entry_mode = models.CharField(max_length=12, blank=True, default='')        # '' own · ON_BEHALF · VERBAL (nurse)
    cosign_status = models.CharField(max_length=10, blank=True, default='')     # '' none needed · PENDING · SIGNED · REJECTED
    cosigned_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    cosigned_at = models.DateTimeField(null=True, blank=True)
    cosign_note = models.CharField(max_length=255, blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_clinical_rounds'
        ordering = ['-round_timestamp']

    def save(self, *args, **kwargs):
        # I4 (9 Dec 2026): the doctor's own fee; a doctor with no fee set charges nothing (no made-up amount)
        if self.is_billable and (self.visit_fee is None or self.visit_fee == Decimal('0.00')):
            self.visit_fee = (self.doctor.consultation_fee if self.doctor and self.doctor.consultation_fee else None) or Decimal('0.00')
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.round_type} by Dr. {self.doctor.user.last_name if self.doctor and self.doctor.user else 'Unknown'} for {self.admission.patient.uhid} at {self.round_timestamp}"


class CpoeOrderType(models.TextChoices):
    DIET = 'DIET', 'Dietary Order'
    OXYGEN_THERAPY = 'OXYGEN_THERAPY', 'Oxygen & Respiratory Support'
    ACTIVITY = 'ACTIVITY', 'Activity & Mobility Restriction'
    NURSING_CARE = 'NURSING_CARE', 'Nursing & Bedside Care Protocol'
    PHYSIOTHERAPY = 'PHYSIOTHERAPY', 'Chest & Limb Physiotherapy'
    DRAIN_CARE = 'DRAIN_CARE', 'Surgical Drain & Line Care'
    SPECIALIST_CONSULT = 'SPECIALIST_CONSULT', 'Specialist Cross-Consultation'


class CpoeActivityLimit(models.TextChoices):
    STRICT_BED_REST = 'STRICT_BED_REST', 'Strict Bed Rest (No bathroom privileges)'
    BED_REST_WITH_COMMODE = 'BED_REST_WITH_COMMODE', 'Bed Rest with Bedside Commode'
    UP_IN_CHAIR = 'UP_IN_CHAIR', 'Up in Chair as tolerated'
    ASSISTED_AMBULATION = 'ASSISTED_AMBULATION', 'Assisted Ambulation with Nurse/Aide'
    AMBULATE_AS_TOLERATED = 'AMBULATE_AS_TOLERATED', 'Ambulate as Tolerated / Full Activity'


class CpoeOxygenDevice(models.TextChoices):
    ROOM_AIR = 'ROOM_AIR', 'Room Air (Ambient)'
    NASAL_CANNULA = 'NASAL_CANNULA', 'Nasal Prongs / Cannula (1-4 L/min)'
    SIMPLE_FACE_MASK = 'SIMPLE_FACE_MASK', 'Simple Face Mask (5-8 L/min)'
    NON_REBREATHER_MASK = 'NON_REBREATHER_MASK', 'Non-Rebreather Mask with Reservoir (10-15 L/min)'
    VENTURI_MASK = 'VENTURI_MASK', 'Venturi Mask (Fixed FiO2 24-50%)'
    HIGH_FLOW_NASAL_CANNULA = 'HIGH_FLOW_NASAL_CANNULA', 'High-Flow Nasal Cannula (HFNC)'
    BIPAP_NIV = 'BIPAP_NIV', 'Non-Invasive Positive Pressure (BiPAP/CPAP)'
    MECHANICAL_VENTILATOR = 'MECHANICAL_VENTILATOR', 'Invasive Mechanical Ventilator'


class InpatientCpoeDirective(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='cpoe_directives')
    clinical_round = models.ForeignKey(InpatientClinicalRound, on_delete=models.SET_NULL, null=True, blank=True, related_name='directives')
    ordered_by = models.ForeignKey(DoctorProfile, on_delete=models.PROTECT, related_name='+')
    order_type = models.CharField(max_length=30, choices=CpoeOrderType.choices)
    directive_text = models.TextField(help_text='Specific clinical instruction for nursing / dietary staff')

    # Diet specific
    diet_category = models.CharField(max_length=30, choices=DietCategory.choices, null=True, blank=True)

    # Oxygen specific
    oxygen_device = models.CharField(max_length=40, choices=CpoeOxygenDevice.choices, default=CpoeOxygenDevice.ROOM_AIR)
    oxygen_flow_lpm = models.DecimalField(max_digits=4, decimal_places=1, default=Decimal('0.0'))
    target_spo2_percent = models.IntegerField(default=95)

    # Activity specific
    activity_limit = models.CharField(max_length=40, choices=CpoeActivityLimit.choices, default=CpoeActivityLimit.AMBULATE_AS_TOLERATED)

    is_active = models.BooleanField(default=True)
    start_time = models.DateTimeField(default=timezone.now)
    end_time = models.DateTimeField(null=True, blank=True)
    discontinued_at = models.DateTimeField(null=True, blank=True)
    discontinued_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    discontinuation_reason = models.CharField(max_length=255, blank=True, default='')
    # doctor-access Phase 6: who typed it, and the co-sign when it was entered for the doctor above by someone else
    entered_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    entry_mode = models.CharField(max_length=12, blank=True, default='')        # '' own · ON_BEHALF · VERBAL (nurse)
    cosign_status = models.CharField(max_length=10, blank=True, default='')     # '' none needed · PENDING · SIGNED · REJECTED
    cosigned_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    cosigned_at = models.DateTimeField(null=True, blank=True)
    cosign_note = models.CharField(max_length=255, blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_cpoe_directives'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.order_type} for {self.admission.patient.uhid}: {self.directive_text[:40]}"


class ConsultationPriority(models.TextChoices):
    ROUTINE = 'ROUTINE', 'Routine (Within 24 Hours)'
    URGENT = 'URGENT', 'Urgent (Within 4 Hours)'
    STAT_EMERGENCY = 'STAT_EMERGENCY', 'STAT Emergency (Immediate Bedside Review)'


class CrossConsultationStatus(models.TextChoices):
    REQUESTED = 'REQUESTED', 'Requested & Pending Review'
    ACKNOWLEDGED = 'ACKNOWLEDGED', 'Acknowledged by Specialist'
    SEEN_COMPLETED = 'SEEN_COMPLETED', 'Seen & Notes Documented'
    CANCELLED = 'CANCELLED', 'Cancelled by Attending Doctor'


class InpatientCrossConsultation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='cross_consultations')
    requesting_doctor = models.ForeignKey(DoctorProfile, on_delete=models.PROTECT, related_name='+')
    target_specialty = models.CharField(max_length=100, help_text='Department requested: Cardiology, Neurology, Nephrology, etc.')
    target_doctor = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='assigned_cross_consults')

    priority = models.CharField(max_length=20, choices=ConsultationPriority.choices, default=ConsultationPriority.ROUTINE)
    clinical_question = models.TextField(help_text='Specific clinical reason or diagnosis question for consultation')

    status = models.CharField(max_length=25, choices=CrossConsultationStatus.choices, default=CrossConsultationStatus.REQUESTED)
    specialist_findings = models.TextField(blank=True, default='', help_text='Reviewing specialist evaluation notes')
    specialist_recommendations = models.TextField(blank=True, default='', help_text='Recommendations, diagnostic tests, therapy adjustments')

    consultation_fee = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    seen_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_cross_consultations'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if (self.consultation_fee is None or self.consultation_fee == Decimal('0.00')) and self.target_doctor and self.target_doctor.consultation_fee:
            self.consultation_fee = self.target_doctor.consultation_fee
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.priority} {self.target_specialty} consult for {self.admission.patient.uhid} ({self.status})"


class InpatientMedicationOrder(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='medication_orders')
    prescribed_by = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='ipd_prescribed_orders')
    medicine = models.ForeignKey('inventory.PharmacyMedicine', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    medicine_name = models.CharField(max_length=200)
    generic_name = models.CharField(max_length=200, blank=True, default='')
    dosage = models.CharField(max_length=100, help_text='e.g. 500mg, 1 ampoule, 10 units')
    route = models.CharField(max_length=50, choices=InpatientMedicationRoute.choices, default=InpatientMedicationRoute.ORAL)
    frequency = models.CharField(max_length=50, choices=InpatientMedicationFrequency.choices, default=InpatientMedicationFrequency.OD)
    scheduled_times = models.JSONField(default=list, blank=True, help_text='Slots e.g. ["08:00", "20:00"]')
    instructions = models.TextField(blank=True, default='', help_text='e.g. Give with meals; slow IV push over 5 mins')
    start_date = models.DateField(default=timezone.now)
    end_date = models.DateField(null=True, blank=True)
    is_high_alert = models.BooleanField(default=False, help_text='Insulin, Heparin, Inotropes, Chemotherapy')
    is_narcotic = models.BooleanField(default=False, help_text='Controlled substances requiring dual-witness verification')
    status = models.CharField(max_length=30, choices=InpatientMedicationOrderStatus.choices, default=InpatientMedicationOrderStatus.ACTIVE)
    discontinued_at = models.DateTimeField(null=True, blank=True)
    discontinued_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    discontinuation_reason = models.TextField(blank=True, default='')

    # Hard-Stop Allergy Enforcement
    has_allergy_conflict = models.BooleanField(default=False)
    allergy_conflict_details = models.TextField(blank=True, default='')
    allergy_override_authorized = models.BooleanField(default=False)
    allergy_override_reason = models.TextField(blank=True, default='')
    allergy_overridden_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inpatient_medication_orders'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.medicine_name} {self.dosage} {self.route} {self.frequency} ({self.status})"


class IndentPriority(models.TextChoices):
    ROUTINE = 'ROUTINE', 'Routine (Daily Ward Supply)'
    URGENT = 'URGENT', 'Urgent (Within 2 Hours)'
    STAT_EMERGENCY = 'STAT_EMERGENCY', 'STAT (Emergency Bedside)'


class IndentStatus(models.TextChoices):
    DRAFT = 'DRAFT', 'Draft'
    SUBMITTED = 'SUBMITTED', 'Submitted to Pharmacy'
    VERIFIED = 'VERIFIED', 'Verified by Pharmacist'
    DISPENSED = 'DISPENSED', 'Dispensed to Ward'
    PARTIALLY_DISPENSED = 'PARTIALLY_DISPENSED', 'Partially Dispensed'
    REJECTED = 'REJECTED', 'Rejected / Out of Stock'
    CANCELLED = 'CANCELLED', 'Cancelled'


def generate_indent_number():
    date_str = timezone.localtime().strftime('%Y%m%d')
    prefix = f"IND-{date_str}-"
    last_record = WardMedicationIndent.objects.filter(indent_number__startswith=prefix).order_by('-indent_number').first()
    if last_record:
        try:
            seq = int(last_record.indent_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


class WardMedicationIndent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    indent_number = models.CharField(max_length=50, unique=True, db_index=True)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='pharmacy_indents')
    ward = models.ForeignKey(Ward, on_delete=models.PROTECT, related_name='pharmacy_indents')
    requested_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='ipd_requested_indents')
    priority = models.CharField(max_length=25, choices=IndentPriority.choices, default=IndentPriority.ROUTINE)
    status = models.CharField(max_length=30, choices=IndentStatus.choices, default=IndentStatus.SUBMITTED)
    notes = models.TextField(blank=True, default='')
    total_cost = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    dispensed_at = models.DateTimeField(null=True, blank=True)
    dispensed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='ipd_dispensed_indents')
    # the Pharmacy IPD order this indent raised (apps/ipd/pharmacy_link.py): Pharmacy issues against it
    pharmacy_order = models.ForeignKey('pharmacy.PharmacyDispenseOrder', on_delete=models.SET_NULL, null=True, blank=True,
                                       related_name='ward_indents')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'ward_medication_indents'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if not self.indent_number:
            self.indent_number = generate_indent_number()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.indent_number} - {self.ward.name} ({self.status})"


class WardMedicationIndentItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    indent = models.ForeignKey(WardMedicationIndent, on_delete=models.CASCADE, related_name='items')
    medication_order = models.ForeignKey(InpatientMedicationOrder, on_delete=models.SET_NULL, null=True, blank=True, related_name='indent_items')
    medicine = models.ForeignKey('inventory.PharmacyMedicine', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    medicine_name = models.CharField(max_length=200)
    dosage = models.CharField(max_length=100)
    route = models.CharField(max_length=50, default='ORAL')
    quantity_requested = models.IntegerField(default=1)
    quantity_dispensed = models.IntegerField(default=0)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    line_total = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    status = models.CharField(max_length=30, default='PENDING')

    class Meta:
        db_table = 'ward_medication_indent_items'

    def save(self, *args, **kwargs):
        self.line_total = self.unit_price * Decimal(str(self.quantity_dispensed or self.quantity_requested))
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.medicine_name} ({self.quantity_requested} req / {self.quantity_dispensed} disp)"


class DrugReturnReason(models.TextChoices):
    MEDICATION_CHANGED = 'MEDICATION_CHANGED', 'Medication Stopped / Changed by Doctor'
    DISCHARGED = 'DISCHARGED', 'Patient Discharged'
    PATIENT_REFUSED = 'PATIENT_REFUSED', 'Patient Refused Dose'
    ADVERSE_REACTION = 'ADVERSE_REACTION', 'Adverse Reaction / Allergy'
    UNUSED_EXCESS = 'UNUSED_EXCESS', 'Unused Excess Ward Stock'


class DrugReturnStatus(models.TextChoices):
    SUBMITTED = 'SUBMITTED', 'Submitted to Pharmacy'
    ACCEPTED_CREDITED = 'ACCEPTED_CREDITED', 'Accepted & Credited to Bill'
    REJECTED_DESTROYED = 'REJECTED_DESTROYED', 'Rejected / Destroyed (Non-Returnable)'


def generate_drug_return_number():
    date_str = timezone.localtime().strftime('%Y%m%d')
    prefix = f"RET-{date_str}-"
    last_record = InpatientDrugReturn.objects.filter(return_number__startswith=prefix).order_by('-return_number').first()
    if last_record:
        try:
            seq = int(last_record.return_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


class InpatientDrugReturn(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    return_number = models.CharField(max_length=50, unique=True, db_index=True)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='drug_returns')
    ward = models.ForeignKey(Ward, on_delete=models.PROTECT, related_name='drug_returns')
    returned_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='returned_ipd_drugs')
    medicine = models.ForeignKey('inventory.PharmacyMedicine', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    medicine_name = models.CharField(max_length=200)
    quantity_returned = models.IntegerField(default=1)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    credit_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    return_reason = models.CharField(max_length=50, choices=DrugReturnReason.choices, default=DrugReturnReason.MEDICATION_CHANGED)
    condition_verified = models.BooleanField(default=True, help_text='Unopened strip / blister pack verified intact')
    status = models.CharField(max_length=30, choices=DrugReturnStatus.choices, default=DrugReturnStatus.SUBMITTED)
    credit_note_reference = models.CharField(max_length=80, blank=True, default='')
    received_by_pharmacist = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='received_ipd_drug_returns')
    credited_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_drug_returns'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if not self.return_number:
            self.return_number = generate_drug_return_number()
        self.credit_amount = self.unit_price * Decimal(str(self.quantity_returned))
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.return_number} - {self.medicine_name} x {self.quantity_returned} ({self.status})"


# ==============================================================================
# PHASE 6: INPATIENT INVESTIGATIONS (LAB & RADIOLOGY) & BLOOD TRANSFUSIONS
# ==============================================================================

class InvestigationType(models.TextChoices):
    LAB = 'LAB', 'Laboratory Pathology'
    RADIOLOGY = 'RADIOLOGY', 'Radiology & Imaging'


class InvestigationPriority(models.TextChoices):
    ROUTINE = 'ROUTINE', 'Routine'
    URGENT = 'URGENT', 'Urgent'
    STAT_EMERGENCY = 'STAT_EMERGENCY', 'STAT Emergency'


class InvestigationStatus(models.TextChoices):
    ORDERED = 'ORDERED', 'Ordered / Pending Draw or Scan'
    SAMPLE_COLLECTED = 'SAMPLE_COLLECTED', 'Sample Collected / Mobile Unit Dispatched'
    IN_ANALYSIS = 'IN_ANALYSIS', 'In Analysis / Scanning'
    COMPLETED = 'COMPLETED', 'Report Completed & Signed'
    CANCELLED = 'CANCELLED', 'Cancelled'


def generate_investigation_order_number():
    date_str = timezone.localtime().strftime('%Y%m%d')
    prefix = f"INV-{date_str}-"
    last_record = InpatientInvestigationOrder.objects.filter(order_number__startswith=prefix).order_by('-order_number').first()
    if last_record:
        try:
            seq = int(last_record.order_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


class InpatientInvestigationOrder(models.Model):
    """Inpatient Doctor order for Lab or Radiology with Bedside/Portable & STAT flags,
    phlebotomy barcode verification, and critical value escalation with mandatory read-back."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_number = models.CharField(max_length=50, unique=True, db_index=True)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='investigation_orders')
    ward = models.ForeignKey(Ward, on_delete=models.PROTECT, related_name='+')
    order_type = models.CharField(max_length=20, choices=InvestigationType.choices, default=InvestigationType.LAB)
    priority = models.CharField(max_length=30, choices=InvestigationPriority.choices, default=InvestigationPriority.ROUTINE)
    is_bedside_portable = models.BooleanField(
        default=False,
        help_text='Portable Bedside X-Ray / Bedside Ultrasound / Bedside Phlebotomy draw'
    )
    test_name = models.CharField(max_length=200, help_text='Name of investigation, e.g. CBC, Serum Electrolytes, Chest X-Ray Portable')
    clinical_indication = models.TextField(blank=True, default='')

    ordered_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    ordered_doctor = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    ordered_at = models.DateTimeField(default=timezone.now)

    status = models.CharField(max_length=30, choices=InvestigationStatus.choices, default=InvestigationStatus.ORDERED)

    # Bedside Sample Collection / Phlebotomy verification
    sample_barcode = models.CharField(max_length=60, blank=True, default='')
    sample_collected_at = models.DateTimeField(null=True, blank=True)
    sample_collected_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='collected_ipd_investigations')
    wristband_scanned_verified = models.BooleanField(
        default=False,
        help_text='Confirmed patient UHID wristband verification before sample collection'
    )

    # Critical Value Escalation (NABH / JCI compliance)
    is_critical = models.BooleanField(default=False)
    critical_alert_details = models.TextField(blank=True, default='')
    critical_alerted_at = models.DateTimeField(null=True, blank=True)
    critical_acknowledged_at = models.DateTimeField(null=True, blank=True)
    critical_acknowledged_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='acknowledged_ipd_critical_alerts')
    critical_read_back_confirmed = models.BooleanField(
        default=False,
        help_text='Nurse confirmed verbal telephone read-back of critical value'
    )
    critical_doctor_notified = models.CharField(max_length=150, blank=True, default='')

    # Findings & Reports
    results_summary = models.TextField(blank=True, default='')
    findings_json = models.JSONField(default=dict, blank=True)
    technologist_notes = models.TextField(blank=True, default='')
    radiologist_pathologist_remarks = models.TextField(blank=True, default='')
    report_signed_at = models.DateTimeField(null=True, blank=True)
    report_signed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # the Lab order this ward investigation became (apps/ipd/lab_link.py): the Lab collects, reports and signs it
    lab_order = models.ForeignKey('lab.LabOrder', on_delete=models.SET_NULL, null=True, blank=True, related_name='ipd_investigations')
    # the Radiology order a ward imaging request became (apps/ipd/radiology_link.py): Radiology scans, reports and signs it
    radiology_order = models.ForeignKey('radiology.RadiologyOrder', on_delete=models.SET_NULL, null=True, blank=True,
                                        related_name='ipd_investigations')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inpatient_investigation_orders'
        ordering = ['-ordered_at']

    def save(self, *args, **kwargs):
        if not self.order_number:
            self.order_number = generate_investigation_order_number()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.order_number} ({self.order_type}) - {self.test_name} [{self.priority}] - {self.status}"


class BloodComponent(models.TextChoices):
    PRBC = 'PRBC', 'Packed Red Blood Cells (PRBC)'
    FFP = 'FFP', 'Fresh Frozen Plasma (FFP)'
    PLATELETS = 'PLATELETS', 'Platelet Concentrate / RDP / SDP'
    CRYOPRECIPITATE = 'CRYOPRECIPITATE', 'Cryoprecipitate'
    WHOLE_BLOOD = 'WHOLE_BLOOD', 'Whole Human Blood'


class TransfusionStatus(models.TextChoices):
    ORDERED = 'ORDERED', 'Requisitioned from Blood Bank'
    CROSS_MATCHED = 'CROSS_MATCHED', 'Cross-Matched & Released to Ward'
    IN_TRANSFUSION = 'IN_TRANSFUSION', 'Active Bedside Transfusion'
    COMPLETED = 'COMPLETED', 'Transfusion Completed Successfully'
    STOPPED_REACTION = 'STOPPED_REACTION', 'Stopped Immediately: Adverse Reaction'
    CANCELLED = 'CANCELLED', 'Cancelled'


class TransfusionReactionType(models.TextChoices):
    NONE = 'NONE', 'No Adverse Reaction'
    FEBRILE_NON_HEMOLYTIC = 'FEBRILE_NON_HEMOLYTIC', 'Febrile Non-Hemolytic Reaction (FNHTR)'
    ALLERGIC_URTICARIAL = 'ALLERGIC_URTICARIAL', 'Allergic / Urticarial Reaction'
    ACUTE_HEMOLYTIC = 'ACUTE_HEMOLYTIC', 'Acute Hemolytic Reaction (AHTR - ABO Incompatibility)'
    ANAPHYLACTIC = 'ANAPHYLACTIC', 'Anaphylactic Reaction'
    TRALI = 'TRALI', 'Transfusion-Related Acute Lung Injury (TRALI)'
    TACO = 'TACO', 'Transfusion-Associated Circulatory Overload (TACO)'
    SEPTIC_BACTERIAL = 'SEPTIC_BACTERIAL', 'Septic / Bacterial Contamination'


def generate_blood_transfusion_number():
    date_str = timezone.localtime().strftime('%Y%m%d')
    prefix = f"BT-{date_str}-"
    last_record = InpatientBloodTransfusion.objects.filter(transfusion_number__startswith=prefix).order_by('-transfusion_number').first()
    if last_record:
        try:
            seq = int(last_record.transfusion_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


class InpatientBloodTransfusion(models.Model):
    """Inpatient Blood Bank component requisition and bedside transfusion monitoring
    with two-nurse bedside verification, 0/15/60 min vitals, and reaction stop protocol."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    transfusion_number = models.CharField(max_length=50, unique=True, db_index=True)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='blood_transfusions')
    ward = models.ForeignKey(Ward, on_delete=models.PROTECT, related_name='+')
    prescribed_by = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    blood_component = models.CharField(max_length=40, choices=BloodComponent.choices, default=BloodComponent.PRBC)
    units_requested = models.IntegerField(default=1)
    bag_serial_number = models.CharField(max_length=60, blank=True, default='')
    donor_blood_group = models.CharField(max_length=20, blank=True, default='')
    patient_blood_group = models.CharField(max_length=20, blank=True, default='')
    cross_match_reference = models.CharField(max_length=60, blank=True, default='')
    clinical_indication = models.CharField(max_length=255, default='Severe anemia / low Hb')

    status = models.CharField(max_length=30, choices=TransfusionStatus.choices, default=TransfusionStatus.ORDERED)

    # Two-Nurse Bedside Pre-Transfusion Verification (NABH standard)
    nurse_primary = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    nurse_witness = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    dual_verification_confirmed = models.BooleanField(
        default=False,
        help_text='Primary & Witness nurses independently verified patient wristband, blood bag serial, and cross-match slip'
    )
    verified_at = models.DateTimeField(null=True, blank=True)

    # Vitals Schedule
    baseline_vitals_json = models.JSONField(default=dict, blank=True, help_text='Pre-transfusion vitals at 0 min')
    vitals_15min_json = models.JSONField(default=dict, blank=True, help_text='Vitals at 15 min (critical reaction window)')
    vitals_hourly_json = models.JSONField(default=dict, blank=True, help_text='Vitals at 60 min')
    post_transfusion_vitals_json = models.JSONField(default=dict, blank=True, help_text='Vitals upon transfusion completion')

    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    # Adverse Transfusion Reaction Management
    reaction_observed = models.BooleanField(default=False)
    reaction_type = models.CharField(max_length=40, choices=TransfusionReactionType.choices, default=TransfusionReactionType.NONE)
    reaction_symptoms = models.TextField(blank=True, default='')
    reaction_stopped_at = models.DateTimeField(null=True, blank=True)
    emergency_interventions = models.TextField(blank=True, default='')
    blood_bank_notified = models.BooleanField(default=False)
    unit_returned_for_investigation = models.BooleanField(default=False)

    remarks = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inpatient_blood_transfusions'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if not self.transfusion_number:
            self.transfusion_number = generate_blood_transfusion_number()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.transfusion_number} - {self.blood_component} (Bag: {self.bag_serial_number or 'PENDING'}) - {self.status}"


# -------------------------------------------------------------------------
# Phase 8: Multi-Gate Discharge, Non-Standard Discharges, Terminal Bed Cleaning & MRD
# -------------------------------------------------------------------------

class DischargeType(models.TextChoices):
    STANDARD = 'STANDARD', 'Standard Clinical Discharge'
    LAMA_DAMA = 'LAMA_DAMA', 'Left Against Medical Advice (LAMA / DAMA)'
    ABSCONDED = 'ABSCONDED', 'Absconded / Walkout'
    DECEASED = 'DECEASED', 'Expired / Clinical Death'
    TRANSFER_OUT = 'TRANSFER_OUT', 'Transferred to Higher Tertiary Center'


class DischargeCondition(models.TextChoices):
    STABLE = 'STABLE', 'Clinically Stable / Improved'
    RECOVERED = 'RECOVERED', 'Fully Recovered'
    CRITICAL = 'CRITICAL', 'Guarded / Critical Prognosis'
    TRANSFERRED = 'TRANSFERRED', 'Transferred with En-Route Stabilization'
    DECEASED = 'DECEASED', 'Expired in Hospital'


class TerminalCleaningStatus(models.TextChoices):
    DIRTY_CLEANING = 'DIRTY_CLEANING', 'Dirty / Pending Sanitization'
    IN_PROGRESS = 'IN_PROGRESS', 'Housekeeping Disinfection In Progress'
    AWAITING_CHECK = 'AWAITING_CHECK', 'Cleaned, waiting for the Ward Manager to check'   # bed-management Phase 5
    SANITIZED_CLEAN = 'SANITIZED_CLEAN', 'Terminal Cleaning Completed & Verified'
    INSPECTION_FAILED = 'INSPECTION_FAILED', 'Infection Control Inspection Failed'


class MRDDossierStatus(models.TextChoices):
    TRANSFERRED_FROM_IPD = 'TRANSFERRED_FROM_IPD', 'Transferred from IPD Ward'
    CODED_IN_REVIEW = 'CODED_IN_REVIEW', 'ICD-10 / CPT Coded in Review'
    SEALED_ARCHIVED = 'SEALED_ARCHIVED', 'Sealed & Digitally Signed Archive'
    RECORD_RETRIEVED = 'RECORD_RETRIEVED', 'Retrieved for Audit / Court / Re-Admission'


def generate_discharge_summary_number():
    date_str = timezone.localtime().strftime('%Y%m%d')
    prefix = f"DS-{date_str}-"
    last_record = DischargeSummary.objects.filter(summary_number__startswith=prefix).order_by('-summary_number').first()
    if last_record:
        try:
            seq = int(last_record.summary_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


def generate_discharge_gate_pass_number():
    date_str = timezone.localtime().strftime('%Y%m%d')
    prefix = f"GP-{date_str}-"
    last_record = DischargeGateClearance.objects.filter(gate_pass_number__startswith=prefix).order_by('-gate_pass_number').first()
    if last_record:
        try:
            seq = int(last_record.gate_pass_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


def generate_terminal_cleaning_ticket_number():
    date_str = timezone.localtime().strftime('%Y%m%d')
    prefix = f"TC-{date_str}-"
    last_record = TerminalBedCleaningTicket.objects.filter(ticket_number__startswith=prefix).order_by('-ticket_number').first()
    if last_record:
        try:
            seq = int(last_record.ticket_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


def generate_mrd_dossier_number():
    year_str = timezone.localtime().strftime('%Y')
    prefix = f"MRD-{year_str}-"
    last_record = MedicalRecordsDossier.objects.filter(dossier_number__startswith=prefix).order_by('-dossier_number').first()
    if last_record:
        try:
            seq = int(last_record.dossier_number.split('-')[-1]) + 1
        except (ValueError, IndexError):
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:05d}"


class DischargeGateClearance(models.Model):
    """3-Gate Multi-Department Inpatient Discharge Clearance Orchestrator.
    Gate 1: Clinical Gate (Consultant Doctor & Summary Sign-off)
    Gate 2: Department NOCs (Pharmacy, Lab, Radiology, Ward Nursing, Blood Bank)
    Gate 3: Financial Gate (Billing Settlement & Deposit/TPA Adjustment)
    Exit Gate: Security Gate Pass Verification & Physical Exit Confirmation."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.OneToOneField(InpatientAdmission, on_delete=models.CASCADE, related_name='gate_clearance')
    discharge_type = models.CharField(max_length=40, choices=DischargeType.choices, default=DischargeType.STANDARD)
    initiated_at = models.DateTimeField(default=timezone.now)
    initiated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    initial_notes = models.TextField(blank=True, default='')

    # Gate 1: Clinical Gate
    clinical_cleared = models.BooleanField(default=False)
    clinical_cleared_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    clinical_cleared_at = models.DateTimeField(null=True, blank=True)
    discharge_summary_signed = models.BooleanField(default=False)
    clinical_notes = models.TextField(blank=True, default='')

    # Gate 2: Department NOCs
    # 2.1 Pharmacy NOC
    pharmacy_cleared = models.BooleanField(default=False)
    pharmacy_cleared_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    pharmacy_cleared_at = models.DateTimeField(null=True, blank=True)
    pharmacy_unconsumed_meds_returned = models.BooleanField(default=False)
    pharmacy_notes = models.TextField(blank=True, default='')

    # 2.2 Lab NOC
    lab_cleared = models.BooleanField(default=False)
    lab_cleared_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    lab_cleared_at = models.DateTimeField(null=True, blank=True)
    lab_pending_tests_resolved = models.BooleanField(default=False)
    lab_notes = models.TextField(blank=True, default='')

    # 2.3 Radiology NOC
    radiology_cleared = models.BooleanField(default=True)
    radiology_cleared_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    radiology_cleared_at = models.DateTimeField(null=True, blank=True)
    radiology_notes = models.TextField(blank=True, default='')

    # 2.4 Ward Nursing NOC
    nursing_cleared = models.BooleanField(default=False)
    nursing_cleared_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    nursing_cleared_at = models.DateTimeField(null=True, blank=True)
    cannula_removed = models.BooleanField(default=False)
    linen_and_badges_collected = models.BooleanField(default=False)
    discharge_summary_handed_over = models.BooleanField(default=False)
    discharge_vitals_stable = models.BooleanField(default=False)
    nursing_notes = models.TextField(blank=True, default='')

    # 2.5 Blood Bank NOC
    blood_bank_cleared = models.BooleanField(default=True)
    blood_bank_cleared_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    blood_bank_cleared_at = models.DateTimeField(null=True, blank=True)

    # Gate 3: Financial Gate
    billing_cleared = models.BooleanField(default=False)
    billing_cleared_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    billing_cleared_at = models.DateTimeField(null=True, blank=True)
    final_bill_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    deposit_applied = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    tpa_settled = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    patient_paid = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    final_invoice_id = models.CharField(max_length=100, blank=True, default='')
    billing_notes = models.TextField(blank=True, default='')

    # Exit Gate: Security Gate Pass & Physical Exit
    gate_pass_issued = models.BooleanField(default=False)
    gate_pass_number = models.CharField(max_length=60, unique=True, null=True, blank=True, db_index=True)
    gate_pass_issued_at = models.DateTimeField(null=True, blank=True)
    gate_pass_issued_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    physical_exit_confirmed = models.BooleanField(default=False)
    physical_exit_at = models.DateTimeField(null=True, blank=True)
    security_guard_name = models.CharField(max_length=120, blank=True, default='')
    security_exit_gate = models.CharField(max_length=60, default='Main Hospital Exit Gate 1')
    # decision 9 Nov 2026: the guard is identified from the HR staff register (guards may have no login), and the
    # signed-in person who recorded the exit is kept; nobody pretends the guard authenticated
    security_staff_code = models.CharField(max_length=30, blank=True, default='')
    security_worker = models.ForeignKey('hr.WorkerRecord', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    exit_recorded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inpatient_discharge_gate_clearances'
        ordering = ['-initiated_at']

    def is_all_gates_cleared(self):
        """Returns True if Gate 1, all Gate 2 NOCs, and Gate 3 are cleared."""
        return (
            self.clinical_cleared and
            self.pharmacy_cleared and
            self.lab_cleared and
            self.radiology_cleared and
            self.nursing_cleared and
            self.blood_bank_cleared and
            self.billing_cleared
        )

    def __str__(self):
        return f"Gate Clearance for {self.admission.admission_number} ({self.discharge_type})"


class DischargeSummary(models.Model):
    """Doctor Clinical Inpatient Discharge Summary with medications, warning signs, and consultant sign-off."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    summary_number = models.CharField(max_length=50, unique=True, db_index=True)
    admission = models.OneToOneField(InpatientAdmission, on_delete=models.CASCADE, related_name='clinical_discharge_summary')
    consultant = models.ForeignKey(DoctorProfile, on_delete=models.PROTECT, related_name='+')
    discharge_type = models.CharField(max_length=40, choices=DischargeType.choices, default=DischargeType.STANDARD)
    discharge_condition = models.CharField(max_length=40, choices=DischargeCondition.choices, default=DischargeCondition.STABLE)

    admitting_diagnosis = models.TextField(blank=True, default='')
    final_diagnosis = models.TextField(blank=True, default='')
    icd10_codes_json = models.JSONField(default=list, blank=True)

    hospital_course = models.TextField(
        blank=True,
        default='Patient admitted and evaluated. Treatment administered as per protocol. Patient improved symptomatically and is hemodynamically stable for discharge.'
    )
    procedures_performed_summary = models.TextField(blank=True, default='')
    investigation_findings_summary = models.TextField(blank=True, default='')

    # Discharge Medications: list of { medicineName, dosage, route, frequency, durationDays, instructions }
    discharge_medications_json = models.JSONField(default=list, blank=True)

    dietary_advice = models.TextField(blank=True, default='Normal nutritious diet. Low salt, avoid heavy spices.')
    activity_restrictions = models.TextField(blank=True, default='Normal ambulation as tolerated. Avoid strenuous lifting > 5kg.')
    emergency_red_flags = models.TextField(
        blank=True,
        default='Visit Emergency immediately if: High fever > 101°F, chest pain or acute shortness of breath, sudden wound bleeding or discharge, severe persistent vomiting, altered sensorium.'
    )

    follow_up_date = models.DateField(null=True, blank=True)
    follow_up_instructions = models.TextField(blank=True, default='Review in OPD with treating consultant in 5 to 7 days.')

    is_digitally_signed = models.BooleanField(default=False)
    signed_at = models.DateTimeField(null=True, blank=True)
    signed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # who wrote it before the doctor signed: the first draft and the latest edit (ward staff or a doctor)
    drafted_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    drafted_at = models.DateTimeField(null=True, blank=True)
    edited_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    edited_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inpatient_discharge_summaries'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if not self.summary_number:
            self.summary_number = generate_discharge_summary_number()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.summary_number} - {self.admission.patient.first_name} {self.admission.patient.last_name} ({self.discharge_condition})"


class NonStandardDischargeRecord(models.Model):
    """Logs non-standard discharges: LAMA/DAMA, Absconded / Walkout, Expired / Deceased, Transfer to Higher Center."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='non_standard_discharges')
    discharge_type = models.CharField(max_length=40, choices=DischargeType.choices)
    incident_timestamp = models.DateTimeField(default=timezone.now)
    logged_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    # LAMA / DAMA
    lama_reason = models.TextField(blank=True, default='')
    clinical_risks_explained = models.BooleanField(default=False)
    potential_consequences_warned = models.TextField(blank=True, default='')
    refusal_declaration_acknowledged = models.BooleanField(default=False)
    attendant_name = models.CharField(max_length=120, blank=True, default='')
    attendant_relationship = models.CharField(max_length=60, blank=True, default='')
    attendant_contact = models.CharField(max_length=30, blank=True, default='')
    witness_nurse_name = models.CharField(max_length=120, blank=True, default='')
    consultant_notified = models.BooleanField(default=True)
    # 9 Dec 2026: a LAMA_DAMA record says which of the two it was ('' on older records)
    against_advice = models.CharField(max_length=4, blank=True, default='', choices=[('LAMA', 'Left against medical advice'), ('DAMA', 'Discharged against medical advice')])

    # Absconded / Walkout
    last_seen_time = models.DateTimeField(null=True, blank=True)
    last_seen_location = models.CharField(max_length=150, blank=True, default='')
    security_officer_notified = models.CharField(max_length=120, blank=True, default='')
    security_broadcast_time = models.DateTimeField(null=True, blank=True)
    police_report_filed = models.BooleanField(default=False)
    police_station = models.CharField(max_length=120, blank=True, default='')
    police_dd_number = models.CharField(max_length=60, blank=True, default='')
    patient_belongings_inventory = models.TextField(blank=True, default='')

    # Deceased / Clinical Death
    pronouncement_timestamp = models.DateTimeField(null=True, blank=True)
    certifying_doctor = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    immediate_cause_of_death = models.CharField(max_length=255, blank=True, default='')
    antecedent_cause_of_death = models.CharField(max_length=255, blank=True, default='')
    underlying_cause_of_death = models.CharField(max_length=255, blank=True, default='')
    contributory_conditions = models.CharField(max_length=255, blank=True, default='')
    mccd_form_number = models.CharField(max_length=60, blank=True, default='')
    death_registration_slip_issued = models.BooleanField(default=False)
    body_tagged = models.BooleanField(default=False)
    body_tag_number = models.CharField(max_length=60, blank=True, default='')
    mortuary_freezer_allotted = models.CharField(max_length=60, blank=True, default='')
    police_handover_required = models.BooleanField(default=False)
    belongings_handed_over_to = models.CharField(max_length=120, blank=True, default='')
    # 9 Dec 2026: who pronounced death, whether the MCCD was issued, who took the body (as entered by staff)
    pronounced_by = models.CharField(max_length=120, blank=True, default='')
    mccd_issued = models.BooleanField(default=False)
    body_handed_over_to = models.CharField(max_length=120, blank=True, default='')

    # Transfer to Higher Center
    receiving_hospital_name = models.CharField(max_length=150, blank=True, default='')
    receiving_doctor_contact = models.CharField(max_length=120, blank=True, default='')
    reason_for_transfer = models.TextField(blank=True, default='')
    ambulance_type = models.CharField(max_length=40, default='ACLS_AMBULANCE')
    paramedic_in_charge = models.CharField(max_length=120, blank=True, default='')
    clinical_summary_enclosed = models.BooleanField(default=True)
    en_route_critical_instructions = models.TextField(blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inpatient_non_standard_discharges'
        ordering = ['-incident_timestamp']

    def __str__(self):
        return f"{self.discharge_type} for {self.admission.admission_number}"


class TerminalBedCleaningTicket(models.Model):
    """Housekeeping terminal bed disinfection ticket generated when patient vacates bed."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket_number = models.CharField(max_length=50, unique=True, db_index=True)
    bed = models.ForeignKey(Bed, on_delete=models.CASCADE, related_name='cleaning_tickets')
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.SET_NULL, null=True, blank=True, related_name='cleaning_tickets')
    ward = models.ForeignKey(Ward, on_delete=models.PROTECT, related_name='+')

    vacated_at = models.DateTimeField(default=timezone.now)
    status = models.CharField(max_length=30, choices=TerminalCleaningStatus.choices, default=TerminalCleaningStatus.DIRTY_CLEANING)
    cleaning_type = models.CharField(max_length=50, default='STANDARD_TERMINAL')

    # Infection Control Checklist
    mattress_sanitized = models.BooleanField(default=False)
    linen_changed = models.BooleanField(default=False)
    side_rails_and_monitors_disinfected = models.BooleanField(default=False)
    bathroom_sanitized = models.BooleanField(default=False)
    curtains_changed = models.BooleanField(default=False)
    uv_germicidal_cycle_run = models.BooleanField(default=False)

    housekeeper_name = models.CharField(max_length=120, blank=True, default='')
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    verified_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # bed-management Phase 5: who did each step (Housekeeping starts and finishes, the Ward Manager verifies)
    started_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    finished_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    verified_at = models.DateTimeField(null=True, blank=True)
    rejections = models.JSONField(default=list, blank=True)   # [{by, at, reason}] each "send back for re-cleaning"
    notes = models.TextField(blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'terminal_bed_cleaning_tickets'
        ordering = ['-vacated_at']

    def save(self, *args, **kwargs):
        if not self.ticket_number:
            self.ticket_number = generate_terminal_cleaning_ticket_number()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.ticket_number} - Bed {self.bed.bed_number} ({self.status})"


class MedicalRecordsDossier(models.Model):
    """Medical Records Department (MRD) inpatient dossier for ICD-10 coding and 10-year statutory archival."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    dossier_number = models.CharField(max_length=50, unique=True, db_index=True)
    admission = models.OneToOneField(InpatientAdmission, on_delete=models.CASCADE, related_name='mrd_dossier')
    dossier_status = models.CharField(max_length=40, choices=MRDDossierStatus.choices, default=MRDDossierStatus.TRANSFERRED_FROM_IPD)

    primary_icd10_code = models.CharField(max_length=50, blank=True, default='')
    primary_icd10_description = models.CharField(max_length=255, blank=True, default='')
    secondary_icd10_codes_json = models.JSONField(default=list, blank=True)
    cpt_procedure_codes_json = models.JSONField(default=list, blank=True)
    drg_code = models.CharField(max_length=50, blank=True, default='')

    coded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    coded_at = models.DateTimeField(null=True, blank=True)

    physical_location_box = models.CharField(max_length=100, blank=True, default='MRD-BAY-1-INBOX')
    digital_seal_hash = models.CharField(max_length=128, blank=True, default='')
    archived_at = models.DateTimeField(null=True, blank=True)
    archived_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    statutory_retention_until = models.DateField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'medical_records_dossiers'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if not self.dossier_number:
            self.dossier_number = generate_mrd_dossier_number()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.dossier_number} - {self.admission.admission_number} [{self.dossier_status}]"







# ---------------------------------------------------------------- care team (doctor-access plan, Phase 1)

class CareTeamJob(models.TextChoices):
    PRIMARY = 'PRIMARY', 'Primary consultant'
    SURGEON = 'SURGEON', 'Operating surgeon'
    CONSULTANT = 'CONSULTANT', 'Consultant'
    RESIDENT = 'RESIDENT', 'Resident doctor'
    NURSE_IN_CHARGE = 'NURSE_IN_CHARGE', 'Nurse in charge'


class CareTeamMember(models.Model):
    """Who is responsible for one admission, and as what. Rows are never deleted: a member leaves by `ended_at`,
    so the record shows who was accountable at any moment. One active primary consultant per admission."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='care_team')
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='care_team_memberships')
    job = models.CharField(max_length=20, choices=CareTeamJob.choices)
    started_at = models.DateTimeField(default=timezone.now)
    added_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    reason = models.CharField(max_length=255, blank=True, default='')
    ended_at = models.DateTimeField(null=True, blank=True)
    ended_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    end_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'ipd_care_team_members'
        ordering = ['started_at']
        constraints = [
            models.UniqueConstraint(fields=['admission'], condition=models.Q(job='PRIMARY', ended_at__isnull=True),
                                    name='one_active_primary_per_admission'),
            models.UniqueConstraint(fields=['admission', 'user', 'job'], condition=models.Q(ended_at__isnull=True),
                                    name='one_active_care_team_job_per_person'),
        ]


class HandoverStatus(models.TextChoices):
    PENDING = 'PENDING', 'Waiting for the incoming consultant'
    ACCEPTED = 'ACCEPTED', 'Accepted'
    DECLINED = 'DECLINED', 'Declined'
    CANCELLED = 'CANCELLED', 'Cancelled'


class PrimaryConsultantChange(models.Model):
    """Every change of primary consultant. A handover by the current primary waits for the incoming consultant to
    accept; a change by the IPD Admin is recorded as accepted at once (kind ADMIN)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.CASCADE, related_name='primary_changes')
    kind = models.CharField(max_length=10, choices=[('HANDOVER', 'Handover by the primary consultant'), ('ADMIN', 'Changed by the IPD Admin')])
    from_user = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    to_user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    initiated_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    reason = models.CharField(max_length=500)
    status = models.CharField(max_length=10, choices=HandoverStatus.choices, default=HandoverStatus.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=500, blank=True, default='')

    class Meta:
        db_table = 'ipd_primary_consultant_changes'
        ordering = ['-created_at']
        constraints = [models.UniqueConstraint(fields=['admission'], condition=models.Q(status='PENDING'),
                                               name='one_pending_primary_handover')]



class WardManagerAssignment(models.Model):
    """Bed-management Phase 2 (decision 10 Nov 2026): the wards a Ward Manager runs. A Ward Manager manages beds only in
    these wards; the IPD Department Admin manages every ward and makes these assignments. Ended, never deleted."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ward = models.ForeignKey(Ward, on_delete=models.PROTECT, related_name='manager_assignments')
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='ward_assignments')
    is_active = models.BooleanField(default=True)
    assigned_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    assigned_at = models.DateTimeField(auto_now_add=True)
    ended_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    ended_at = models.DateTimeField(null=True, blank=True)
    reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'ipd_ward_manager_assignments'
        ordering = ['ward__code', 'assigned_at']
        constraints = [models.UniqueConstraint(fields=['ward', 'user'], condition=models.Q(is_active=True),
                                               name='one_active_ward_manager_assignment')]

    def __str__(self):
        return f"{self.user} -> {self.ward.code}{'' if self.is_active else ' (ended)'}"


class BedRequestStatus(models.TextChoices):
    OPEN = 'OPEN', 'Waiting for a bed'
    RESERVED = 'RESERVED', 'Bed reserved'
    USED = 'USED', 'Admitted'
    CANCELLED = 'CANCELLED', 'Cancelled'
    EXPIRED = 'EXPIRED', 'Reservation expired'


class BedRequest(models.Model):
    """Bed-management Phase 4 (decisions 10 Nov 2026). The admission desk asks for a bed; the Ward Manager reserves a
    suitable free bed (4 hours, extendable with a reason); the admission uses that reservation. An ED emergency
    admission straight into a free bed is recorded here too (is_emergency_override) for the Ward Manager to confirm."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    request_number = models.CharField(max_length=30, unique=True)
    patient = models.ForeignKey(Patient, on_delete=models.PROTECT, related_name='bed_requests')
    referral = models.ForeignKey(AdmissionReferralAdvice, on_delete=models.SET_NULL, null=True, blank=True, related_name='bed_requests')
    wanted_ward_type = models.CharField(max_length=60, blank=True, default='')
    wanted_bed_type = models.CharField(max_length=50, blank=True, default='')
    urgency = models.CharField(max_length=20, default='ROUTINE')   # ROUTINE | URGENT | STAT_EMERGENCY
    notes = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(max_length=20, choices=BedRequestStatus.choices, default=BedRequestStatus.OPEN)
    requested_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    bed = models.ForeignKey(Bed, on_delete=models.PROTECT, null=True, blank=True, related_name='bed_requests')
    reserved_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    reserved_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    extensions = models.JSONField(default=list, blank=True)        # [{by, at, until, reason}]
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.SET_NULL, null=True, blank=True, related_name='bed_requests')
    used_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    closed_at = models.DateTimeField(null=True, blank=True)
    close_reason = models.CharField(max_length=255, blank=True, default='')
    is_emergency_override = models.BooleanField(default=False)
    override_reason = models.CharField(max_length=255, blank=True, default='')
    receiving_staff = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    handover_confirmed_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    handover_confirmed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'ipd_bed_requests'
        ordering = ['-created_at']
        constraints = [models.UniqueConstraint(fields=['patient'], condition=models.Q(status__in=['OPEN', 'RESERVED']),
                                               name='one_live_bed_request_per_patient')]

    def __str__(self):
        return f'{self.request_number} {self.patient} ({self.status})'
