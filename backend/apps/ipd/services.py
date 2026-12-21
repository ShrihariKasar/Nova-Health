import hashlib
import json
import uuid
from datetime import timedelta
from decimal import Decimal
from django.db import models, transaction
from django.utils import timezone

from apps.accounts.models import DoctorProfile, User
from apps.organization.models import Bed, BedStatus, Ward
from apps.ipd.models import (
    InpatientAdmission,
    AdmissionStatus,
    DischargeType,
    DischargeCondition,
    DischargeGateClearance,
    DischargeSummary,
    NonStandardDischargeRecord,
    TerminalBedCleaningTicket,
    TerminalCleaningStatus,
    MedicalRecordsDossier,
    MRDDossierStatus,
    generate_discharge_summary_number,
    generate_discharge_gate_pass_number,
    generate_terminal_cleaning_ticket_number,
    generate_mrd_dossier_number,
)


def _yes(v):
    return str(v).lower() in ('true', '1', 'yes')


def _noc_roles():
    from apps.accounts.models import RoleType as R
    return {
        'PHARMACY': {R.PHARMACIST},
        'LAB': {R.LAB_TECH, R.PATHOLOGIST},
        'RADIOLOGY': {R.RADIOLOGIST, R.RADIOGRAPHER, R.RADIOLOGY_FRONT_DESK},
        'NURSING': {R.NURSE, R.WARD_MANAGER},
        'BLOOD_BANK': {R.LAB_TECH, R.PATHOLOGIST},
    }


def noc_authority(user, dept):
    """Each department signs its own discharge NOC (Hospital / Super Admin may sign any)."""
    from apps.accounts.models import RoleType as R
    roles = _noc_roles()
    if dept not in roles:
        raise ValueError(f"Unknown department NOC '{dept}'. Valid: {', '.join(roles)}.")
    role = getattr(user, 'role', None)
    if role not in roles[dept] and role not in (R.HOSPITAL_ADMIN, R.SUPER_ADMIN):
        raise PermissionError(f'The {dept.title()} discharge clearance is signed by {dept.title()} staff.')


def ed_visit_ids(adm):
    """The Emergency visit(s) that led to this stay: sent to OT, admitted from ED, or seen in ED within 2 days before."""
    from datetime import timedelta
    from apps.emergency.models import EdVisit
    ids = {str(v) for v in adm.surgeries.exclude(ed_visit_id=None).values_list('ed_visit_id', flat=True)}
    if adm.admission_date:
        ids |= {str(v) for v in EdVisit.objects.filter(patient=adm.patient, arrived_at__lte=adm.admission_date,
                                                     arrived_at__gte=adm.admission_date - timedelta(days=2)).values_list('id', flat=True)}
    return ids


LAB_DONE = ('REPORT_APPROVED', 'REPORT_GENERATED', 'CANCELLED')


def stay_lab_orders(adm, open_only=False):
    """Every lab order of this stay: the ward's, and the Emergency visit's that came with the patient (decision
    9 Nov 2026: moving department never makes an outstanding test disappear). The same orders, never copies."""
    from django.db.models import Q
    from apps.lab.models import LabOrder
    ed = ed_visit_ids(adm)
    qs = LabOrder.objects.filter(Q(encounter_id=str(adm.id)) | Q(encounter_id__in=ed))
    return qs.exclude(status__in=LAB_DONE) if open_only else qs


def noc_blockers(adm, dept, checklist):
    """What still stops this department clearing the patient (empty = may clear)."""
    out = []
    if dept == 'PHARMACY':
        from apps.pharmacy.models import PharmacyDispenseOrder
        from .models import DrugReturnStatus, InpatientDrugReturn
        n = PharmacyDispenseOrder.objects.filter(admission=adm, encounter_type='IPD', is_cancelled=False).exclude(status='DISPENSED').count()
        if n:
            out.append(f'{n} ward medicine order(s) not yet issued or cancelled')
        r = InpatientDrugReturn.objects.filter(admission=adm, status=DrugReturnStatus.SUBMITTED).count()
        if r:
            out.append(f'{r} drug return(s) waiting for Pharmacy')
    elif dept == 'LAB':
        n = stay_lab_orders(adm, open_only=True).count()
        if n:
            out.append(f'{n} lab test(s) not yet reported or cancelled')
    elif dept == 'RADIOLOGY':
        from apps.radiology.models import RadiologyOrder
        n = RadiologyOrder.objects.filter(ipd_investigations__admission=adm).exclude(status__in=['REPORTED', 'CANCELLED']).distinct().count()
        if n:
            out.append(f'{n} imaging stud(ies) not yet reported or cancelled')
    elif dept == 'NURSING':
        if not _yes(checklist.get('cannulaRemoved')):
            out.append('confirm the cannula is removed')
        if not _yes(checklist.get('linenAndBadgesCollected')):
            out.append('confirm linen and badges are collected')
    return out


def pending_results(adm):
    """Lab tests and imaging of this stay without a result yet (names), for the warnings and the discharge summary."""
    names = []
    for o in stay_lab_orders(adm, open_only=True).prefetch_related('items__test'):
        tests = ', '.join(i.test.name for i in o.items.all()) or o.order_number
        names.append(f"{tests} (ordered {timezone.localtime(o.created_at).strftime('%d %b')})")
    from apps.radiology.models import RadiologyOrder
    for r in (RadiologyOrder.objects.filter(ipd_investigations__admission=adm).exclude(status__in=['REPORTED', 'CANCELLED'])
              .select_related('study').distinct()):
        names.append(f"{r.study.name if r.study_id else r.accession_number} (imaging)")
    return names


def discharge_warnings(adm):
    """Simplified discharge (24 Nov 2026): no department approves a discharge any more; the system finds what is still
    pending and shows it as a warning (it never blocks). Kinds: RESULT (lab / imaging without a result), RETURN (a drug
    return Pharmacy has not credited yet), UNISSUED (a ward medicine order never issued or cancelled)."""
    from decimal import Decimal
    from apps.pharmacy.models import PharmacyDispenseOrder
    from .models import DrugReturnStatus, InpatientDrugReturn
    out = [{'kind': 'RESULT', 'text': f'Result pending: {n}', 'amount': 0} for n in pending_results(adm)]
    returns = list(InpatientDrugReturn.objects.filter(admission=adm, status=DrugReturnStatus.SUBMITTED))
    if returns:
        value = sum((r.credit_amount or Decimal('0') for r in returns), Decimal('0'))
        items = ', '.join(f'{r.medicine_name} × {r.quantity_returned}' for r in returns)
        out.append({'kind': 'RETURN', 'text': f'{len(returns)} medicine return(s) waiting for Pharmacy to credit ({items})',
                    'amount': float(value)})
    n = PharmacyDispenseOrder.objects.filter(admission=adm, encounter_type='IPD', is_cancelled=False).exclude(status='DISPENSED').count()
    if n:
        out.append({'kind': 'UNISSUED', 'text': f'{n} ward medicine order(s) never issued (Pharmacy cancels them, or they stay off the bill)',
                    'amount': 0})
    return out


def _open_surgeries(adm):
    """Surgeries of this stay that went to theatre and are not closed, with the step each waits for."""
    from apps.ot.charges import next_step, unclosed_for_admission
    out = []
    for s in unclosed_for_admission(adm):
        out.append({'bookingNumber': s.booking_number, 'procedure': s.procedure_name, 'status': s.get_status_display(),
                    'waiting': next_step(s)[0].upper() + next_step(s)[1:]})
    return out


class InpatientDischargeService:
    """Enterprise 3-Gate Inpatient Discharge, Non-Standard Discharges,
    Terminal Bed Cleaning, and Medical Records Department (MRD) Archival Service."""

    @staticmethod
    def _resolve_admission(admission_id_or_number) -> InpatientAdmission:
        """Helper to resolve admission from UUID or admission number."""
        if isinstance(admission_id_or_number, InpatientAdmission):
            return admission_id_or_number
        try:
            val_uuid = uuid.UUID(str(admission_id_or_number))
            adm = InpatientAdmission.objects.filter(id=val_uuid).first()
            if adm:
                return adm
        except (ValueError, TypeError):
            pass
        adm = InpatientAdmission.objects.filter(admission_number=str(admission_id_or_number)).first()
        if not adm:
            raise InpatientAdmission.DoesNotExist(f"Admission '{admission_id_or_number}' not found.")
        return adm

    @classmethod
    def initiate_discharge(cls, admission_id_or_number, discharge_type=DischargeType.STANDARD, user=None, initial_notes=''):
        """Initiates the discharge process, advancing admission status to DISCHARGE_INITIATED
        and creating the 3-Gate Discharge Clearance tracker."""
        adm = cls._resolve_admission(admission_id_or_number)
        if adm.status in [AdmissionStatus.DISCHARGED, AdmissionStatus.LAMA, AdmissionStatus.ABSCONDED, AdmissionStatus.DECEASED]:
            raise ValueError(f"Admission '{adm.admission_number}' is already closed with status '{adm.status}'.")
        if discharge_type == DischargeType.STANDARD and not getattr(adm, 'gate_clearance', None):
            # caught at the start, not at the exit gate: the surgery's charges must reach the bill first
            from apps.ot.charges import discharge_blocker
            ot_open = discharge_blocker(adm)
            if ot_open:
                raise ValueError(ot_open)

        with transaction.atomic():
            adm.status = AdmissionStatus.DISCHARGE_INITIATED
            adm.save(update_fields=['status', 'updated_at'])

            clearance, created = DischargeGateClearance.objects.get_or_create(
                admission=adm,
                defaults={
                    'discharge_type': discharge_type,
                    'initiated_by': user,
                    'initial_notes': initial_notes,
                }
            )
            if created:
                # simplified discharge (24 Nov 2026): Pharmacy, Lab, Radiology and Blood Bank no longer approve a
                # discharge; anything still pending there is shown as a warning (discharge_warnings) instead
                now = timezone.now()
                for flag in ('pharmacy', 'lab', 'radiology', 'blood_bank'):
                    setattr(clearance, f'{flag}_cleared', True)
                    setattr(clearance, f'{flag}_cleared_at', now)
                clearance.pharmacy_notes = clearance.lab_notes = clearance.radiology_notes = 'Automatic: no department approval needed'
                clearance.save()
            if not created and discharge_type:
                clearance.discharge_type = discharge_type
                if initial_notes:
                    clearance.initial_notes = initial_notes
                clearance.save(update_fields=['discharge_type', 'initial_notes', 'updated_at'])
            # Decision D2: the bill the cashier sees from now on has every bed-day (the financial gate checks again)
            from apps.billing.services import IPDRunningLedgerService
            IPDRunningLedgerService.accrue_missing_bed_days(adm, user=user)

        return clearance

    @classmethod
    def update_clinical_gate(cls, admission_id_or_number, user, data=None):
        """Gate 1: Consultant Doctor signs clinical clearance and authors / signs the Discharge Summary."""
        adm = cls._resolve_admission(admission_id_or_number)
        # Decision D1: a doctor signs the clinical discharge: an IPD doctor, or the treating consultant of any department
        from .permissions import CLINICAL_SIGNERS, treating_consultant
        data = data or {}
        sign_now = bool(data.get('signNow', True))
        # ward staff may write and save the draft; only a doctor signs it (and so clears the clinical gate)
        is_doctor = getattr(user, 'role', None) in CLINICAL_SIGNERS
        if sign_now and not is_doctor:
            raise PermissionError('The clinical discharge is signed by a doctor (the treating consultant or an IPD doctor). '
                                  'Save the draft; the doctor signs it.')
        basis = 'TREATING_CONSULTANT' if treating_consultant(user, adm) else 'IPD_DOCTOR' if is_doctor else 'DRAFT_BY_WARD'
        clearance = getattr(adm, 'gate_clearance', None)
        if not clearance:
            clearance = cls.initiate_discharge(adm, user=user)

        consultant = adm.admitting_doctor
        if basis == 'TREATING_CONSULTANT' and hasattr(user, 'doctor_profile'):
            consultant = user.doctor_profile
        doctor_id = data.get('consultantId') or data.get('consultant_id')
        if doctor_id:
            c = DoctorProfile.objects.filter(id=doctor_id).first()
            if c:
                consultant = c

        with transaction.atomic():
            # 1. Author or update DischargeSummary
            summary, _ = DischargeSummary.objects.get_or_create(
                admission=adm,
                defaults={
                    'consultant': consultant or DoctorProfile.objects.first(),
                    'discharge_type': data.get('dischargeType', clearance.discharge_type),
                    'discharge_condition': data.get('dischargeCondition', DischargeCondition.STABLE),
                    'admitting_diagnosis': data.get('admittingDiagnosis') or adm.admitting_diagnosis or '',
                    'final_diagnosis': data.get('finalDiagnosis') or adm.admitting_diagnosis or '',
                    'icd10_codes_json': data.get('icd10Codes') or [],
                    # 9 Dec 2026 (gap §30.6 I2): only what the doctor wrote; nothing is filled in for them
                    'hospital_course': data.get('hospitalCourse') or '',
                    'procedures_performed_summary': data.get('proceduresSummary') or '',
                    'investigation_findings_summary': data.get('investigationsSummary') or '',
                    'discharge_medications_json': data.get('dischargeMedications') or [],
                    'dietary_advice': data.get('dietaryAdvice') or '',
                    'activity_restrictions': data.get('activityRestrictions') or '',
                    'emergency_red_flags': data.get('emergencyRedFlags') or '',
                    'follow_up_date': data.get('followUpDate'),
                    'follow_up_instructions': data.get('followUpInstructions') or '',
                    'is_digitally_signed': sign_now,
                    'signed_at': timezone.now() if sign_now else None,
                    'signed_by': user if sign_now else None,
                    'drafted_by': user, 'drafted_at': timezone.now(),
                    'edited_by': user, 'edited_at': timezone.now(),
                }
            )

            if not _:
                # Update existing summary fields
                if 'finalDiagnosis' in data:
                    summary.final_diagnosis = data['finalDiagnosis']
                if 'hospitalCourse' in data:
                    summary.hospital_course = data['hospitalCourse']
                if 'proceduresSummary' in data:
                    summary.procedures_performed_summary = data['proceduresSummary']
                if 'investigationsSummary' in data:
                    summary.investigation_findings_summary = data['investigationsSummary']
                if 'dietaryAdvice' in data:
                    summary.dietary_advice = data['dietaryAdvice']
                if 'activityRestrictions' in data:
                    summary.activity_restrictions = data['activityRestrictions']
                if 'dischargeCondition' in data:
                    summary.discharge_condition = data['dischargeCondition']
                if 'dischargeMedications' in data:
                    summary.discharge_medications_json = data['dischargeMedications']
                if 'emergencyRedFlags' in data:
                    summary.emergency_red_flags = data['emergencyRedFlags']
                if 'followUpDate' in data:
                    summary.follow_up_date = data['followUpDate']
                if 'followUpInstructions' in data:
                    summary.follow_up_instructions = data['followUpInstructions']
                if sign_now:
                    summary.is_digitally_signed = True
                    summary.signed_at = timezone.now()
                    summary.signed_by = user
                else:
                    summary.edited_by, summary.edited_at = user, timezone.now()
                    if not summary.drafted_by_id:
                        summary.drafted_by, summary.drafted_at = user, summary.edited_at
                summary.save()

            # results still pending go on the signed summary, so the patient knows (24 Nov 2026)
            if sign_now:
                pending = pending_results(adm)
                if pending and 'Results pending' not in (summary.follow_up_instructions or ''):
                    summary.follow_up_instructions = ' '.join(filter(None, [summary.follow_up_instructions or '',
                        f"Results pending: {'; '.join(pending)}. You will be informed; bring them to your follow-up."]))
                    summary.save(update_fields=['follow_up_instructions'])

            # 2. Gate 1 clears only when a doctor has signed the summary; a draft leaves it open
            if summary.is_digitally_signed:
                clearance.clinical_cleared = True
                clearance.clinical_cleared_by = summary.signed_by or user
                clearance.clinical_cleared_at = summary.signed_at or timezone.now()
                clearance.clinical_notes = data.get('clinicalNotes') or f"Clinically cleared by {getattr(user, 'get_full_name', lambda: 'Consultant')()}."
            clearance.discharge_summary_signed = summary.is_digitally_signed
            clearance.save()

            # Mirror to admission discharge_summary text
            adm.discharge_summary = summary.hospital_course
            adm.save(update_fields=['discharge_summary', 'updated_at'])

            # D1: who authorised the clinical discharge, when, and on what basis (the other gates are unchanged)
            from apps.audit.models import AuditLog
            AuditLog.objects.create(action='IPD_CLINICAL_DISCHARGE_AUTHORISED' if summary.is_digitally_signed else 'IPD_DISCHARGE_SUMMARY_DRAFTED',
                                    entity_name='InpatientAdmission', entity_id=str(adm.id),
                                    performed_by=user, details={'admission': adm.admission_number, 'basis': basis,
                                                                'consultant': user.get_full_name() or user.username, 'role': user.role,
                                                                'signed': summary.is_digitally_signed,
                                                                'at': timezone.now().isoformat()})

        return clearance

    @classmethod
    def update_department_noc(cls, admission_id_or_number, department: str, user, cleared: bool = True, notes: str = '', checklist: dict = None):
        # Gate 2 sign-offs belong to each department (noc_authority) and are checked against real records (noc_blockers)
        """Gate 2: Department NOC Checklist update (PHARMACY, LAB, RADIOLOGY, NURSING, BLOOD_BANK)."""
        adm = cls._resolve_admission(admission_id_or_number)
        clearance = getattr(adm, 'gate_clearance', None)
        if not clearance:
            clearance = cls.initiate_discharge(adm, user=user)

        checklist = checklist or {}
        dept_upper = department.upper()
        now = timezone.now()
        if dept_upper == 'WARD':
            dept_upper = 'NURSING'
        noc_authority(user, dept_upper)
        if cleared:
            blockers = noc_blockers(adm, dept_upper, checklist)
            if blockers:
                raise ValueError(f"{dept_upper.title()} cannot clear {adm.admission_number} yet: {'; '.join(blockers)}.")

        with transaction.atomic():
            if dept_upper == 'PHARMACY':
                clearance.pharmacy_cleared = cleared
                clearance.pharmacy_cleared_by = user
                clearance.pharmacy_cleared_at = now if cleared else None
                clearance.pharmacy_unconsumed_meds_returned = cleared    # checked: nothing unissued, no return waiting
                if notes:
                    clearance.pharmacy_notes = notes

            elif dept_upper == 'LAB':
                clearance.lab_cleared = cleared
                clearance.lab_cleared_by = user
                clearance.lab_cleared_at = now if cleared else None
                clearance.lab_pending_tests_resolved = cleared          # checked: every ward lab test reported or cancelled
                if notes:
                    clearance.lab_notes = notes

            elif dept_upper == 'RADIOLOGY':
                clearance.radiology_cleared = cleared
                clearance.radiology_cleared_by = user
                clearance.radiology_cleared_at = now if cleared else None
                if notes:
                    clearance.radiology_notes = notes

            elif dept_upper in ['NURSING', 'WARD']:
                clearance.nursing_cleared = cleared
                clearance.nursing_cleared_by = user
                clearance.nursing_cleared_at = now if cleared else None
                # what the nurse confirmed, never assumed
                clearance.cannula_removed = _yes(checklist.get('cannulaRemoved'))
                clearance.linen_and_badges_collected = _yes(checklist.get('linenAndBadgesCollected'))
                clearance.discharge_summary_handed_over = _yes(checklist.get('dischargeSummaryHandedOver'))
                clearance.discharge_vitals_stable = _yes(checklist.get('dischargeVitalsStable'))
                if notes:
                    clearance.nursing_notes = notes

            elif dept_upper == 'BLOOD_BANK':
                clearance.blood_bank_cleared = cleared
                clearance.blood_bank_cleared_by = user
                clearance.blood_bank_cleared_at = now if cleared else None

            else:
                raise ValueError(f"Unknown department NOC '{department}'. Valid: PHARMACY, LAB, RADIOLOGY, NURSING, BLOOD_BANK.")

            clearance.save()

        return clearance

    @classmethod
    def update_financial_gate(cls, admission_id_or_number, user, notes: str = '', override: bool = False,
                              override_reason: str = '', balance_override_reason: str = ''):
        """Gate 3: the Billing & Cashier gate. The money decision is Billing's alone: Billing's financial discharge
        clearance (billing.IPDRunningLedgerService.issue_financial_discharge_clearance) requires a zero balance, or a
        billing supervisor's override with a reason, and is audited there. IPD only records Billing's result.

        * Only Billing's cashier roles (and Hospital / Super Admin) may clear this gate.
        * `override` skips Gates 1-2 only (never the balance): Hospital / Super Admin with a reason, audited. (A patient
          leaving against advice goes through the non-standard discharge route instead.)"""
        from apps.accounts.models import RoleType
        from apps.billing.permissions import CASHIER_OR_ABOVE_ROLES
        from apps.billing.services import IPDRunningLedgerService

        role = getattr(user, 'role', None)
        if role not in set(CASHIER_OR_ABOVE_ROLES) | {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}:
            raise PermissionError('The financial gate is cleared by Billing (a cashier or billing supervisor).')

        adm = cls._resolve_admission(admission_id_or_number)
        clearance = getattr(adm, 'gate_clearance', None)
        if not clearance:
            clearance = cls.initiate_discharge(adm, user=user)

        missing_gates = []
        if not clearance.clinical_cleared:
            missing_gates.append('Clinical Gate (Gate 1)')
        if not clearance.pharmacy_cleared:
            missing_gates.append('Pharmacy NOC')
        if not clearance.lab_cleared:
            missing_gates.append('Lab NOC')
        if not clearance.nursing_cleared:
            missing_gates.append('Nursing NOC')
        from apps.ot.models import SurgeryBooking   # OT plan phase 7: Surgery NOC = every surgery closed (charges posted)
        open_ot = list(SurgeryBooking.objects.filter(admission=adm).exclude(status__in=('CLOSED', 'CANCELLED', 'ABANDONED'))
                       .values_list('booking_number', flat=True))
        if open_ot:
            missing_gates.append(f"Surgery NOC ({', '.join(open_ot)} not closed)")
        if missing_gates and override:
            if role not in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN):
                raise PermissionError('Only the Hospital Admin can skip the clinical and department gates.')
            if len((override_reason or '').strip()) < 5:
                raise ValueError('Give the reason for skipping the clinical and department gates (at least 5 characters).')
        elif missing_gates:
            raise ValueError(f"Cannot complete Financial Gate. Outstanding prerequisites: {', '.join(missing_gates)}.")

        # Decision D2: bed-days the daily job has not charged (a same-day stay is one bed-day) go on the bill first, and
        # stay there even if the balance check below refuses, so the cashier collects the right amount the first time.
        IPDRunningLedgerService.accrue_missing_bed_days(adm, user=user)

        with transaction.atomic():
            # Billing decides: raises (nothing saved) unless the balance is zero or a billing supervisor overrides it
            billing = IPDRunningLedgerService.issue_financial_discharge_clearance(
                adm.id, cashier=user, override_reason=balance_override_reason or '', notes=notes or '',
                checklist_confirmed={'clinical_cleared': clearance.clinical_cleared, 'pharmacy_cleared': clearance.pharmacy_cleared,
                                     'lab_cleared': clearance.lab_cleared, 'nursing_cleared': clearance.nursing_cleared})

            clearance.billing_cleared = True
            clearance.billing_cleared_by = user
            clearance.billing_cleared_at = timezone.now()
            clearance.final_bill_amount = billing.net_payable
            clearance.deposit_applied = billing.deposit_applied
            clearance.tpa_settled = billing.insurance_covered
            clearance.patient_paid = billing.patient_paid
            reasons = [f'Billing clearance {billing.qr_verification_token} ({billing.clearance_status})']
            if missing_gates:
                reasons.append(f"Gates skipped by {user.get_full_name() or user.username}: {', '.join(missing_gates)}. Reason: {override_reason.strip()}")
            if notes:
                reasons.append(notes)
            clearance.billing_notes = ' | '.join(reasons)
            clearance.save()

            adm.status = AdmissionStatus.FINANCIALLY_CLEARED
            adm.save(update_fields=['status', 'updated_at'])

            if missing_gates:
                from apps.audit.models import AuditLog
                AuditLog.objects.create(action='IPD_DISCHARGE_GATES_OVERRIDDEN', entity_name='InpatientAdmission', entity_id=str(adm.id),
                                        performed_by=user, details={'admission': adm.admission_number, 'skipped': missing_gates,
                                                                    'reason': override_reason.strip()})

        return clearance

    @classmethod
    def issue_gate_pass(cls, admission_id_or_number, user, override_reason=''):
        """The exit pass. Simplified discharge (24 Nov 2026): it needs the doctor's signed summary and Billing's
        clearance only (no department approvals); the nursing bedside checks are made at "Patient left", which issues
        this pass itself. `override_reason` is no longer used (nothing left to skip); kept for old callers."""
        adm = cls._resolve_admission(admission_id_or_number)
        clearance = getattr(adm, 'gate_clearance', None)
        if not clearance:
            raise ValueError(f"No discharge clearance initiated for admission '{adm.admission_number}'.")
        from apps.ot.charges import discharge_blocker
        ot_open = discharge_blocker(adm)
        if ot_open:
            raise ValueError(ot_open)
        # Billing's clearance is checked against the bill as it is now: charges posted after it (a surgery closed
        # later, a late lab or pharmacy charge) are collected before the patient leaves
        from apps.billing.models import DischargeClearanceStatus, FinancialDischargeClearance
        from apps.billing.services import IPDRunningLedgerService
        due = IPDRunningLedgerService.get_running_bill_summary(adm)['net_balance']
        overridden = FinancialDischargeClearance.objects.filter(admission=adm, clearance_status=DischargeClearanceStatus.OVERRIDDEN).exists()
        if due > 0 and not overridden:
            raise ValueError(f'Rs. {due:,.2f} is still due on this stay (charges posted after Billing cleared it). '
                             'Billing collects it before the gate pass is issued.')

        if not clearance.clinical_cleared:
            raise ValueError('The doctor has not signed the discharge summary yet.')
        if not clearance.billing_cleared:
            raise ValueError('Billing has not cleared this stay yet. The cashier settles it under Discharges to settle.')

        with transaction.atomic():
            if not clearance.gate_pass_number:
                clearance.gate_pass_number = generate_discharge_gate_pass_number()
            clearance.gate_pass_issued = True
            clearance.gate_pass_issued_at = timezone.now()
            clearance.gate_pass_issued_by = user
            clearance.save(update_fields=['gate_pass_number', 'gate_pass_issued', 'gate_pass_issued_at', 'gate_pass_issued_by', 'updated_at'])

        return {
            'gate_pass_number': clearance.gate_pass_number,
            'admission_number': adm.admission_number,
            'uhid': adm.patient.uhid,
            'patient_name': f"{adm.patient.first_name} {adm.patient.last_name}".strip(),
            'issued_at': clearance.gate_pass_issued_at.isoformat(),
            'issued_by': getattr(user, 'username', 'Cashier'),
            'discharge_type': clearance.discharge_type,
            'status': 'AUTHORIZED_FOR_EXIT'
        }

    @classmethod
    def confirm_physical_exit(cls, admission_id_or_number, user=None, security_guard_name='', exit_gate='', security_staff_code='',
                              guard_required=True, checklist=None):
        """Security Guard confirms physical exit of patient through hospital gates.
        Actions:
        1. Confirms physical exit in GateClearance.
        2. Closes admission with final status (DISCHARGED, LAMA, ABSCONDED, DECEASED, TRANSFERRED_OUT).
        3. Vacates bed & generates TerminalBedCleaningTicket (bed status -> DIRTY_CLEANING).
        4. Transports completed medical record to Medical Records Department (MRD) with 10-year statutory lock."""
        adm = cls._resolve_admission(admission_id_or_number)
        clearance = getattr(adm, 'gate_clearance', None)
        if not clearance:
            raise ValueError(f"No discharge clearance initiated for admission '{adm.admission_number}'.")

        # Simplified discharge (24 Nov 2026): for a standard discharge "Patient left" is one step: the nurse's bedside
        # checks, the exit pass (doctor signed + Billing cleared) and the exit itself. Checked before anything is saved.
        standard = clearance.discharge_type == DischargeType.STANDARD
        ticks = checklist or {}
        if standard and not clearance.gate_pass_issued:
            if not clearance.clinical_cleared:
                raise ValueError('The doctor has not signed the discharge summary yet.')
            if not clearance.billing_cleared:
                raise ValueError('Billing has not cleared this stay yet. The cashier settles it under Discharges to settle.')
        if standard and not clearance.nursing_cleared:
            missing = noc_blockers(adm, 'NURSING', ticks)
            if missing:
                raise ValueError(f"Before the patient leaves: {'; '.join(missing)}.")

        # the guard, from the HR staff register (decision 9 Nov 2026): a name alone is not an audit trail
        # A non-standard exit (LAMA, absconded, death, transfer) may have no guard at all: then none is recorded, never a
        # made-up one; whoever recorded it is kept. A guard who is named is always checked against the register.
        name, code = (security_guard_name or '').strip(), (security_staff_code or '').strip()
        worker = None
        if guard_required or name or code:
            if len(name) < 3 or not code:
                raise ValueError("Enter the security guard's full name and staff ID.")
            from apps.hr.models import WorkerRecord
            worker = WorkerRecord.objects.filter(employee_code__iexact=code).first()
            if not worker:
                raise ValueError(f"Staff ID '{code}' is not in the staff register. HR adds the guard to the register; the exit is not recorded against an unknown ID.")

        now = timezone.now()

        with transaction.atomic():
            # 0. the nurse's bedside checks and the exit pass, in the same step (24 Nov 2026)
            if standard and not clearance.nursing_cleared:
                clearance.nursing_cleared, clearance.nursing_cleared_by, clearance.nursing_cleared_at = True, user, now
                clearance.cannula_removed = _yes(ticks.get('cannulaRemoved'))
                clearance.linen_and_badges_collected = _yes(ticks.get('linenAndBadgesCollected'))
                clearance.discharge_summary_handed_over = _yes(ticks.get('dischargeSummaryHandedOver'))
                clearance.discharge_vitals_stable = _yes(ticks.get('dischargeVitalsStable'))
                clearance.save()
            if standard and not clearance.gate_pass_issued:
                cls.issue_gate_pass(adm, user)
                clearance.refresh_from_db()
            # left with something still pending: written on the stay for the record
            pending = discharge_warnings(adm)
            if pending:
                clearance.nursing_notes = ' | '.join(filter(None, [clearance.nursing_notes,
                    'Left with: ' + '; '.join(w['text'] for w in pending)]))
                clearance.save(update_fields=['nursing_notes', 'updated_at'])

            # 1. Update Gate Clearance exit confirmation
            clearance.physical_exit_confirmed = True
            clearance.physical_exit_at = now
            clearance.security_guard_name = name
            clearance.security_exit_gate = exit_gate
            clearance.security_staff_code, clearance.security_worker, clearance.exit_recorded_by = (worker.employee_code if worker else ''), worker, user
            clearance.save(update_fields=['physical_exit_confirmed', 'physical_exit_at', 'security_guard_name', 'security_exit_gate',
                                          'security_staff_code', 'security_worker', 'exit_recorded_by', 'updated_at'])

            # 2. Close Admission
            if clearance.discharge_type == DischargeType.LAMA_DAMA:
                adm.status = AdmissionStatus.LAMA
            elif clearance.discharge_type == DischargeType.ABSCONDED:
                adm.status = AdmissionStatus.ABSCONDED
            elif clearance.discharge_type == DischargeType.DECEASED:
                adm.status = AdmissionStatus.DECEASED
            elif clearance.discharge_type == DischargeType.TRANSFER_OUT:
                adm.status = AdmissionStatus.TRANSFERRED_OUT
            else:
                adm.status = AdmissionStatus.DISCHARGED

            adm.discharge_date = now
            adm.save(update_fields=['status', 'discharge_date', 'updated_at'])

            # 3. Vacate Bed & Create TerminalBedCleaningTicket
            cleaning_ticket = None
            if adm.bed:
                bed = adm.bed
                bed.status = BedStatus.DIRTY_CLEANING
                bed.save(update_fields=['status'])

                cleaning_ticket = TerminalBedCleaningTicket.objects.create(
                    bed=bed,
                    admission=adm,
                    ward=bed.ward or adm.current_ward,
                    vacated_at=now,
                    status=TerminalCleaningStatus.DIRTY_CLEANING,
                    cleaning_type='ISOLATION_UV_DEEP_DISINFECTION' if adm.isolation_required else 'STANDARD_TERMINAL'
                )

            # 4. MRD Dossier Handover
            raw_hash_material = f"{adm.admission_number}:{adm.patient.uhid}:{now.isoformat()}:{clearance.final_bill_amount}"
            seal_hash = hashlib.sha256(raw_hash_material.encode('utf-8')).hexdigest()

            dossier, _ = MedicalRecordsDossier.objects.get_or_create(
                admission=adm,
                defaults={
                    'dossier_status': MRDDossierStatus.TRANSFERRED_FROM_IPD,
                    # the coder enters the ICD-10 code; the description starts as the doctor's final diagnosis, if any
                    'primary_icd10_code': '',
                    'primary_icd10_description': getattr(getattr(adm, 'clinical_discharge_summary', None), 'final_diagnosis', '') or '',
                    'digital_seal_hash': seal_hash,
                    'statutory_retention_until': (now + timedelta(days=3652)).date(),  # 10 years statutory requirement
                }
            )

        return {
            'success': True,
            'admission_number': adm.admission_number,
            'final_status': adm.status,
            'discharge_date': adm.discharge_date.isoformat(),
            'gate_pass_number': clearance.gate_pass_number,
            'exit_confirmed_at': clearance.physical_exit_at.isoformat(),
            'cleaning_ticket_number': cleaning_ticket.ticket_number if cleaning_ticket else None,
            'mrd_dossier_number': dossier.dossier_number,
            'statutory_retention_until': dossier.statutory_retention_until.isoformat() if dossier.statutory_retention_until else None,
        }

    @classmethod
    def record_non_standard_discharge(cls, admission_id_or_number, user, discharge_type, data):
        """Records non-standard discharges: LAMA/DAMA, Absconded / Walkout, Expired / Deceased, Transfer Out."""
        adm = cls._resolve_admission(admission_id_or_number)
        if discharge_type not in DischargeType.values:
            raise ValueError(f"Invalid non-standard discharge type '{discharge_type}'.")
        # 9 Dec 2026 (gap §30.6 I2): the one fact each kind of exit cannot be recorded without; nothing else is filled in
        text = lambda k: str(data.get(k) or '').strip()
        needed = {
            DischargeType.LAMA_DAMA: [('lamaReason', 'Enter the reason the patient is leaving against advice.'),
                                      ('attendantName', 'Enter the name of the attendant taking the patient.')],
            DischargeType.ABSCONDED: [('lastSeenLocation', 'Enter where the patient was last seen.')],
            DischargeType.DECEASED: [('immediateCause', 'Enter the immediate cause of death.')],
            DischargeType.TRANSFER_OUT: [('receivingHospital', 'Enter the receiving hospital.')],
        }.get(discharge_type, [])
        for key, message in needed:
            if not text(key):
                raise ValueError(message)
        against_advice = text('againstAdvice').upper() if discharge_type == DischargeType.LAMA_DAMA else ''
        if against_advice not in ('', 'LAMA', 'DAMA'):
            raise ValueError('Against advice is LAMA or DAMA.')

        now = timezone.now()
        with transaction.atomic():
            # 1. Create NonStandardDischargeRecord
            ns_rec = NonStandardDischargeRecord.objects.create(
                admission=adm,
                discharge_type=discharge_type,
                incident_timestamp=now,
                logged_by=user,
                # LAMA (a declaration or tick is recorded only when staff made it)
                lama_reason=text('lamaReason'),
                clinical_risks_explained=bool(data.get('clinicalRisksExplained', False)),
                potential_consequences_warned=text('consequencesWarned'),
                refusal_declaration_acknowledged=bool(data.get('refusalAcknowledged', False)),
                attendant_name=text('attendantName'),
                attendant_relationship=text('attendantRelationship'),
                attendant_contact=text('attendantContact'),
                witness_nurse_name=text('witnessNurseName'),
                consultant_notified=bool(data.get('consultantNotified', False)),
                against_advice=against_advice,
                # Absconded
                last_seen_time=data.get('lastSeenTime') or None,
                last_seen_location=text('lastSeenLocation'),
                security_officer_notified=text('securityOfficerNotified'),
                security_broadcast_time=now,
                police_report_filed=bool(data.get('policeReportFiled', adm.is_mlc)),
                police_station=text('policeStation'),
                police_dd_number=text('policeDdNumber'),
                patient_belongings_inventory=text('belongingsInventory'),
                # Deceased / Death
                pronouncement_timestamp=data.get('pronouncementTime') or None,
                certifying_doctor=adm.admitting_doctor,
                immediate_cause_of_death=text('immediateCause'),
                antecedent_cause_of_death=text('antecedentCause'),
                underlying_cause_of_death=text('underlyingCause'),
                contributory_conditions=text('contributoryConditions'),
                mccd_form_number=text('mccdFormNumber'),
                death_registration_slip_issued=bool(data.get('deathSlipIssued', False)),
                body_tagged=bool(data.get('bodyTagged', False)),
                body_tag_number=text('bodyTagNumber'),
                mortuary_freezer_allotted=text('mortuaryFreezer'),
                police_handover_required=bool(data.get('policeHandoverRequired', adm.is_mlc)),
                belongings_handed_over_to=text('belongingsHandedOverTo'),
                pronounced_by=text('pronouncedBy'),
                mccd_issued=bool(data.get('mccdIssued', False)),
                body_handed_over_to=text('bodyHandedOverTo'),
                # Transfer Out
                receiving_hospital_name=text('receivingHospital'),
                receiving_doctor_contact=text('receivingDoctorContact'),
                reason_for_transfer=text('reasonForTransfer'),
                ambulance_type=text('ambulanceType'),
                paramedic_in_charge=text('paramedicInCharge'),
                clinical_summary_enclosed=bool(data.get('clinicalSummaryEnclosed', False)),
                en_route_critical_instructions=text('enRouteInstructions'),
            )

            # 2. Update GateClearance
            clearance, _ = DischargeGateClearance.objects.get_or_create(
                admission=adm,
                defaults={
                    'discharge_type': discharge_type,
                    'initiated_by': user,
                    'initial_notes': f"Non-standard discharge: {discharge_type}",
                }
            )
            clearance.discharge_type = discharge_type
            clearance.save(update_fields=['discharge_type', 'updated_at'])

            # If LAMA or Transfer Out or Death, execute terminal exit pipeline
            if data.get('finalizeExit', True):
                cls.confirm_physical_exit(
                    admission_id_or_number=adm,
                    user=user,
                    security_guard_name=data.get('guardName', ''),
                    security_staff_code=data.get('guardStaffId', ''),
                    exit_gate=str(data.get('exitGate') or '').strip(),
                    guard_required=False,
                )

        return ns_rec

    @classmethod
    def process_terminal_bed_cleaning(cls, ticket_id, user, action='COMPLETE', housekeeper_name='', notes='', checklist=None):
        """Processes terminal bed cleaning ticket by Housekeeping / Infection Control.
        When completed: updates bed status from DIRTY_CLEANING back to AVAILABLE."""
        ticket = TerminalBedCleaningTicket.objects.select_related('bed', 'ward').filter(id=ticket_id).first()
        if not ticket:
            ticket = TerminalBedCleaningTicket.objects.select_related('bed', 'ward').filter(ticket_number=str(ticket_id)).first()
        if not ticket:
            raise TerminalBedCleaningTicket.DoesNotExist(f"Cleaning ticket '{ticket_id}' not found.")

        checklist = checklist or {}
        now = timezone.now()

        with transaction.atomic():
            if action == 'START':
                ticket.status = TerminalCleaningStatus.IN_PROGRESS
                ticket.started_at = now
                if housekeeper_name:
                    ticket.housekeeper_name = housekeeper_name
                ticket.save(update_fields=['status', 'started_at', 'housekeeper_name', 'updated_at'])

            elif action == 'COMPLETE':
                ticket.status = TerminalCleaningStatus.SANITIZED_CLEAN
                ticket.completed_at = now
                ticket.verified_by = user
                if housekeeper_name:
                    ticket.housekeeper_name = housekeeper_name
                ticket.mattress_sanitized = bool(checklist.get('mattressSanitized', False))
                ticket.linen_changed = bool(checklist.get('linenChanged', False))
                ticket.side_rails_and_monitors_disinfected = bool(checklist.get('disinfected', False))
                ticket.bathroom_sanitized = bool(checklist.get('bathroomSanitized', False))
                ticket.curtains_changed = bool(checklist.get('curtainsChanged', False))
                ticket.uv_germicidal_cycle_run = bool(checklist.get('uvCycleRun', False))
                if notes:
                    ticket.notes = notes
                ticket.save()

                # Transition Bed back to AVAILABLE clean inventory
                bed = ticket.bed
                bed.status = BedStatus.AVAILABLE
                bed.save(update_fields=['status'])

            elif action == 'FAIL':
                ticket.status = TerminalCleaningStatus.INSPECTION_FAILED
                ticket.notes = notes or 'Infection control swab or visual inspection failed.'
                ticket.save(update_fields=['status', 'notes', 'updated_at'])

        return ticket

    @classmethod
    def code_and_seal_mrd_dossier(cls, dossier_id_or_admission_id, user, data):
        """Medical Records Department (MRD) coding and digital seal archival."""
        dossier = MedicalRecordsDossier.objects.filter(id=dossier_id_or_admission_id).first()
        if not dossier:
            dossier = MedicalRecordsDossier.objects.filter(dossier_number=str(dossier_id_or_admission_id)).first()
        if not dossier:
            adm = cls._resolve_admission(dossier_id_or_admission_id)
            dossier = getattr(adm, 'mrd_dossier', None)
        if not dossier:
            raise MedicalRecordsDossier.DoesNotExist(f"MRD Dossier for '{dossier_id_or_admission_id}' not found.")

        now = timezone.now()
        seal = bool(data.get('sealArchive', False))

        with transaction.atomic():
            if 'primaryIcd10Code' in data:
                dossier.primary_icd10_code = data['primaryIcd10Code']
            if 'primaryIcd10Desc' in data:
                dossier.primary_icd10_description = data['primaryIcd10Desc']
            if 'secondaryIcd10Codes' in data:
                dossier.secondary_icd10_codes_json = data['secondaryIcd10Codes']
            if 'cptCodes' in data:
                dossier.cpt_procedure_codes_json = data['cptCodes']
            if 'drgCode' in data:
                dossier.drg_code = data['drgCode']
            if 'physicalBox' in data:
                dossier.physical_location_box = data['physicalBox']

            dossier.coded_by = user
            dossier.coded_at = now
            dossier.dossier_status = MRDDossierStatus.CODED_IN_REVIEW

            if seal:
                dossier.dossier_status = MRDDossierStatus.SEALED_ARCHIVED
                dossier.archived_at = now
                dossier.archived_by = user
                raw_hash = f"SEAL:{dossier.dossier_number}:{dossier.primary_icd10_code}:{dossier.admission.admission_number}:{now.isoformat()}"
                dossier.digital_seal_hash = hashlib.sha256(raw_hash.encode('utf-8')).hexdigest()

            dossier.save()

        return dossier

    @classmethod
    def get_discharge_dossier_bundle(cls, admission_id_or_number):
        """Assembles comprehensive discharge dossier payload for print, UI inspection, and audit."""
        adm = cls._resolve_admission(admission_id_or_number)
        clearance = getattr(adm, 'gate_clearance', None)
        summary = getattr(adm, 'clinical_discharge_summary', None)
        ns_records = list(adm.non_standard_discharges.all())
        cleaning_tickets = list(adm.cleaning_tickets.all())
        mrd = getattr(adm, 'mrd_dossier', None)

        from apps.billing.services import IPDRunningLedgerService
        financial_summary = IPDRunningLedgerService.get_running_bill_summary(adm.id)
        if clearance is not None:
            clearance.refresh_from_db()   # the summary may have just ticked Gate 3 to match Billing (23 Nov 2026)

        return {
            'surgery_open': financial_summary.get('surgery_open') or '',
            'open_surgeries': _open_surgeries(adm),
            'warnings': discharge_warnings(adm),   # what is still pending (never blocks), 24 Nov 2026
            'admission': {
                'id': str(adm.id),
                'admission_number': adm.admission_number,
                'status': adm.status,
                'admission_date': adm.admission_date.isoformat(),
                'discharge_date': adm.discharge_date.isoformat() if adm.discharge_date else None,
                'ward': adm.ward_name,
                'bed': getattr(adm.bed, 'bed_number', 'Unassigned'),
                'is_mlc': adm.is_mlc,
                'mlc_number': adm.mlc_number,
            },
            'patient': {
                'id': str(adm.patient.id),
                'uhid': adm.patient.uhid,
                'name': f"{adm.patient.first_name} {adm.patient.last_name}".strip(),
                'age': adm.patient.age if hasattr(adm.patient, 'age') else None,
                'gender': adm.patient.gender,
                'phone': getattr(adm.patient, 'phone_number', '') or '',
            },
            'consultant': {
                'id': str(adm.admitting_doctor.id) if adm.admitting_doctor else None,
                'name': adm.admitting_doctor.user.get_full_name() if adm.admitting_doctor and adm.admitting_doctor.user else 'Consultant',
                'specialty': adm.primary_specialty,
            },
            'gate_clearance': {
                'id': str(clearance.id) if clearance else None,
                'discharge_type': clearance.discharge_type if clearance else DischargeType.STANDARD,
                'initiated_at': clearance.initiated_at.isoformat() if clearance else None,
                'is_all_gates_cleared': clearance.is_all_gates_cleared() if clearance else False,
                'gate1_clinical': {
                    'cleared': clearance.clinical_cleared if clearance else False,
                    'cleared_at': clearance.clinical_cleared_at.isoformat() if clearance and clearance.clinical_cleared_at else None,
                    'summary_signed': clearance.discharge_summary_signed if clearance else False,
                    'notes': clearance.clinical_notes if clearance else '',
                },
                'gate2_department_nocs': {
                    'pharmacy': {
                        'cleared': clearance.pharmacy_cleared if clearance else False,
                        'cleared_at': clearance.pharmacy_cleared_at.isoformat() if clearance and clearance.pharmacy_cleared_at else None,
                        'unconsumed_meds_returned': clearance.pharmacy_unconsumed_meds_returned if clearance else False,
                        'notes': clearance.pharmacy_notes if clearance else '',
                    },
                    'lab': {
                        'cleared': clearance.lab_cleared if clearance else False,
                        'cleared_at': clearance.lab_cleared_at.isoformat() if clearance and clearance.lab_cleared_at else None,
                        'pending_tests_resolved': clearance.lab_pending_tests_resolved if clearance else False,
                        'notes': clearance.lab_notes if clearance else '',
                    },
                    'radiology': {
                        'cleared': clearance.radiology_cleared if clearance else False,
                        'cleared_at': clearance.radiology_cleared_at.isoformat() if clearance and clearance.radiology_cleared_at else None,
                        'notes': clearance.radiology_notes if clearance else '',
                    },
                    'nursing': {
                        'cleared': clearance.nursing_cleared if clearance else False,
                        'cleared_at': clearance.nursing_cleared_at.isoformat() if clearance and clearance.nursing_cleared_at else None,
                        'cannula_removed': clearance.cannula_removed if clearance else False,
                        'linen_and_badges_collected': clearance.linen_and_badges_collected if clearance else False,
                        'discharge_summary_handed_over': clearance.discharge_summary_handed_over if clearance else False,
                        'discharge_vitals_stable': clearance.discharge_vitals_stable if clearance else False,
                        'notes': clearance.nursing_notes if clearance else '',
                    },
                    'blood_bank': {
                        'cleared': clearance.blood_bank_cleared if clearance else True,
                        'cleared_at': clearance.blood_bank_cleared_at.isoformat() if clearance and clearance.blood_bank_cleared_at else None,
                    }
                },
                'gate3_financial': {
                    'cleared': clearance.billing_cleared if clearance else False,
                    'cleared_at': clearance.billing_cleared_at.isoformat() if clearance and clearance.billing_cleared_at else None,
                    'bill_amount': float(clearance.final_bill_amount) if clearance else float(financial_summary['bill_total']),
                    'deposit_applied': float(clearance.deposit_applied) if clearance else float(financial_summary['total_deposit_balance']),
                    'tpa_settled': float(clearance.tpa_settled) if clearance else float(financial_summary['tpa_preauth_amount']),
                    'patient_paid': float(clearance.patient_paid) if clearance else float(financial_summary['net_balance']),
                    'notes': clearance.billing_notes if clearance else '',
                    # 23 Nov 2026: the ward sees who cleared it and Billing's receipt
                    'cleared_by': (clearance.billing_cleared_by.get_full_name() or clearance.billing_cleared_by.username)
                                  if clearance and clearance.billing_cleared_by else '',
                    'receipt': financial_summary.get('gate_pass_token') or '',
                    'with_balance_due': financial_summary.get('clearance_status') == 'OVERRIDDEN',
                },
                'exit_gate_pass': {
                    'gate_pass_issued': clearance.gate_pass_issued if clearance else False,
                    'gate_pass_number': clearance.gate_pass_number if clearance else None,
                    'issued_at': clearance.gate_pass_issued_at.isoformat() if clearance and clearance.gate_pass_issued_at else None,
                    'physical_exit_confirmed': clearance.physical_exit_confirmed if clearance else False,
                    'exit_confirmed_at': clearance.physical_exit_at.isoformat() if clearance and clearance.physical_exit_at else None,
                    'guard_name': clearance.security_guard_name if clearance else '',
                    'exit_gate': clearance.security_exit_gate if clearance else '',
                }
            },
            'discharge_summary': {
                'id': str(summary.id) if summary else None,
                'summary_number': summary.summary_number if summary else None,
                'discharge_condition': summary.discharge_condition if summary else DischargeCondition.STABLE,
                'admitting_diagnosis': summary.admitting_diagnosis if summary else adm.admitting_diagnosis,
                'final_diagnosis': summary.final_diagnosis if summary else adm.admitting_diagnosis,
                'icd10_codes': summary.icd10_codes_json if summary else [],
                'hospital_course': summary.hospital_course if summary else '',
                'procedures_performed': summary.procedures_performed_summary if summary else '',
                'investigations_summary': summary.investigation_findings_summary if summary else '',
                'discharge_medications': summary.discharge_medications_json if summary else [],
                'dietary_advice': summary.dietary_advice if summary else '',
                'activity_restrictions': summary.activity_restrictions if summary else '',
                'emergency_red_flags': summary.emergency_red_flags if summary else '',
                'follow_up_date': summary.follow_up_date.isoformat() if summary and summary.follow_up_date else None,
                'follow_up_instructions': summary.follow_up_instructions if summary else '',
                'is_signed': summary.is_digitally_signed if summary else False,
                'signed_at': summary.signed_at.isoformat() if summary and summary.signed_at else None,
            } if summary else None,
            'non_standard_discharges': [
                {
                    'id': str(r.id),
                    'type': r.discharge_type,
                    'timestamp': r.incident_timestamp.isoformat(),
                    'lama_reason': r.lama_reason,
                    'risks_explained': r.clinical_risks_explained,
                    'refusal_acknowledged': r.refusal_declaration_acknowledged,
                    'last_seen': r.last_seen_time.isoformat() if r.last_seen_time else None,
                    'police_filed': r.police_report_filed,
                    'police_station': r.police_station,
                    'cause_of_death': r.immediate_cause_of_death,
                    'mccd_number': r.mccd_form_number,
                    'body_tag': r.body_tag_number,
                    'mortuary_freezer': r.mortuary_freezer_allotted,
                    'receiving_hospital': r.receiving_hospital_name,
                    'ambulance_type': r.ambulance_type,
                } for r in ns_records
            ],
            'cleaning_tickets': [
                {
                    'id': str(t.id),
                    'ticket_number': t.ticket_number,
                    'bed_number': t.bed.bed_number,
                    'status': t.status,
                    'cleaning_type': t.cleaning_type,
                    'vacated_at': t.vacated_at.isoformat(),
                    'completed_at': t.completed_at.isoformat() if t.completed_at else None,
                    'housekeeper_name': t.housekeeper_name,
                } for t in cleaning_tickets
            ],
            'mrd_dossier': {
                'id': str(mrd.id),
                'dossier_number': mrd.dossier_number,
                'status': mrd.dossier_status,
                'primary_icd10': mrd.primary_icd10_code,
                'primary_desc': mrd.primary_icd10_description,
                'cpt_codes': mrd.cpt_procedure_codes_json,
                'physical_box': mrd.physical_location_box,
                'seal_hash': mrd.digital_seal_hash,
                'retention_until': mrd.statutory_retention_until.isoformat() if mrd.statutory_retention_until else None,
            } if mrd else None
        }
