"""OPD → IPD (review checkpoint B, step 4). The OPD doctor advises admission while completing the consultation
(apps/opd/services.complete_visit, `admission` in the body); that creates the IPD referral the ward station admits
from. One pending referral per patient; a patient already admitted is refused."""
from .models import IN_HOSPITAL_STATUSES as ACTIVE, AdmissionReferralAdvice, AdmissionReferralSource, InpatientAdmission

PRIORITIES = ('ROUTINE', 'URGENT', 'STAT_EMERGENCY')


class ReferralError(ValueError):
    pass


def advise_admission_from_visit(visit, data, diagnosis):
    """`data` = {wardType, priority, notes}. Returns the referral."""
    priority = str(data.get('priority') or 'ROUTINE').upper()
    if priority not in PRIORITIES:
        raise ReferralError(f"Admission priority must be one of {', '.join(PRIORITIES)}.")
    ward_type = str(data.get('wardType') or data.get('ward_type') or 'General Ward').strip()[:60]
    notes = str(data.get('notes') or '').strip()
    if len(notes) < 5:
        raise ReferralError('Give the reason for admission (at least 5 characters).')
    if InpatientAdmission.objects.filter(patient=visit.patient, status__in=ACTIVE).exists():
        raise ReferralError(f'{visit.patient.first_name} is already admitted.')
    pending = AdmissionReferralAdvice.objects.filter(patient=visit.patient, status='PENDING_ADMISSION').first()
    if pending:
        raise ReferralError('This patient already has an admission advice waiting for a bed.')
    return AdmissionReferralAdvice.objects.create(
        patient=visit.patient, referring_doctor=visit.doctor, referral_source=AdmissionReferralSource.OPD,
        recommended_ward_type=ward_type, priority=priority, provisional_diagnosis=diagnosis,
        clinical_notes=notes, status='PENDING_ADMISSION', opd_visit_id=str(visit.id))
