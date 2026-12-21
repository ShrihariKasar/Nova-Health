"""IPD → Lab (review checkpoint B, step 3). A ward laboratory investigation becomes a Lab order, the same way OPD
orders tests (apps/opd/services._create_lab_orders): checked against the Lab catalog, the Lab's own numbering and
barcode, and its Billing charge, which an admitted patient's running bill includes. The ward may collect the sample at
the bedside; results, sign-off and critical callbacks happen only in the Lab, and come back to the ward order through
sync_from_lab (called by the Lab when it collects, signs or cancels).

Radiology investigations are not linked yet (checkpoint B, next step)."""
import uuid

from django.db import transaction
from django.utils import timezone

from .models import InpatientInvestigationOrder, InvestigationPriority, InvestigationStatus, InvestigationType

LAB_PRIORITY = {InvestigationPriority.STAT_EMERGENCY: 'STAT', InvestigationPriority.URGENT: 'URGENT'}


class LabLinkError(ValueError):
    pass


def create_lab_investigation(admission, user, data, doctor):
    from apps.billing.services import DepartmentChargeIntegrationService
    from apps.lab.models import LabOrder, LabOrderItem, LabOrderStatus
    from apps.lab.views import next_number, resolve_test

    name = (data.get('testName') or data.get('test_name') or '').strip()
    test = resolve_test({'testId': data.get('labTestId') or data.get('testId'), 'testCode': data.get('testCode') or '', 'testName': name})
    if not test:
        raise LabLinkError(f'"{name or data.get("testCode")}" is not in the lab catalog. Choose a catalog test.')
    if LabOrder.objects.filter(encounter_id=str(admission.id), test=test).exclude(
            status__in=[LabOrderStatus.CANCELLED, LabOrderStatus.REPORT_APPROVED]).exists():
        raise LabLinkError(f'{test.name} is already ordered and not yet reported for this admission.')
    priority = (data.get('priority') or InvestigationPriority.ROUTINE).upper()
    if priority not in InvestigationPriority.values:
        raise LabLinkError(f"Priority must be one of {', '.join(InvestigationPriority.values)}.")
    bed = admission.bed.bed_number if admission.bed else '—'
    ward = admission.current_ward
    with transaction.atomic():
        lab = LabOrder.objects.create(
            order_number=next_number(LabOrder, 'order_number', f"LAB-{timezone.now():%y%m}-"), patient=admission.patient,
            test=test, doctor=doctor, encounter_id=str(admission.id), priority=LAB_PRIORITY.get(priority, 'ROUTINE'),
            status=LabOrderStatus.ORDERED, clinical_notes=data.get('clinicalIndication') or data.get('clinical_indication') or '',
            ordering_location=f"IPD · {ward.name if ward else 'ward'} · bed {bed} · {admission.admission_number}"[:150],
            barcode=f"SPM-{uuid.uuid4().hex[:8].upper()}", ordered_at=timezone.now())
        LabOrderItem.objects.create(order=lab, test=test, status='ORDERED')
        DepartmentChargeIntegrationService.emit_lab_test_charges(lab)
        inv = InpatientInvestigationOrder.objects.create(
            admission=admission, ward=ward, order_type=InvestigationType.LAB, priority=priority,
            is_bedside_portable=bool(data.get('isBedsidePortable', data.get('is_bedside_portable', False))),
            test_name=test.name, clinical_indication=lab.clinical_notes, ordered_by=user, ordered_doctor=doctor,
            status=InvestigationStatus.ORDERED, sample_barcode=lab.barcode, lab_order=lab)
    return inv


def collect_at_bedside(inv, user, wristband_verified, barcode=None):
    """The ward draws the sample: the Lab order moves to Sample Collected, as if the Lab had collected it."""
    from apps.billing.services import DepartmentChargeIntegrationService
    from apps.lab.models import LabOrder, LabOrderStatus
    if not wristband_verified:
        raise LabLinkError('Scan the patient wristband before drawing the sample.')
    with transaction.atomic():
        if inv.lab_order_id:
            lab = LabOrder.objects.select_for_update().get(pk=inv.lab_order_id)
            if lab.status != LabOrderStatus.ORDERED:
                raise LabLinkError(f'The sample for {lab.order_number} is already {lab.get_status_display().lower()}.')
            if not DepartmentChargeIntegrationService.is_lab_sample_collection_allowed(lab.id).get('allowed', False):
                raise LabLinkError('Billing has not cleared sample collection for this order.')
            lab.status, lab.collected_at, lab.sample_collector = LabOrderStatus.SAMPLE_COLLECTED, timezone.now(), user
            lab.save(update_fields=['status', 'collected_at', 'sample_collector', 'updated_at'])
        elif barcode:
            inv.sample_barcode = barcode
        inv.status = InvestigationStatus.SAMPLE_COLLECTED
        inv.sample_collected_at, inv.sample_collected_by, inv.wristband_scanned_verified = timezone.now(), user, True
        inv.save()
    return inv


# Lab status -> ward status
_STATUS = {
    'ORDERED': InvestigationStatus.ORDERED, 'SAMPLE_COLLECTED': InvestigationStatus.SAMPLE_COLLECTED,
    'COLLECTED': InvestigationStatus.SAMPLE_COLLECTED, 'SAMPLE_RECEIVED': InvestigationStatus.IN_ANALYSIS,
    'IN_ANALYSIS': InvestigationStatus.IN_ANALYSIS, 'PROCESSING': InvestigationStatus.IN_ANALYSIS,
    'RESULTS_ENTERED': InvestigationStatus.IN_ANALYSIS, 'RESULT_ENTERED': InvestigationStatus.IN_ANALYSIS,
    'VALIDATED': InvestigationStatus.IN_ANALYSIS, 'REPORT_APPROVED': InvestigationStatus.COMPLETED,
    'REPORT_GENERATED': InvestigationStatus.COMPLETED, 'CANCELLED': InvestigationStatus.CANCELLED,
}


def sync_from_lab(lab_order):
    """Lab → ward: the ward order shows the Lab's status; a signed report brings its results, signer and any critical
    values (the ward then acknowledges with read-back)."""
    for inv in InpatientInvestigationOrder.objects.filter(lab_order=lab_order):
        inv.status = _STATUS.get(lab_order.status, inv.status)
        if lab_order.collected_at and not inv.sample_collected_at:
            inv.sample_collected_at, inv.sample_collected_by = lab_order.collected_at, lab_order.sample_collector
        if inv.status == InvestigationStatus.COMPLETED:
            from apps.lab.models import LabReport
            report = LabReport.objects.filter(order=lab_order).first()
            results = list(lab_order.results.all())
            inv.findings_json = {'labOrder': lab_order.order_number,
                                 'results': [{'name': r.parameter_name, 'value': r.observed_value, 'unit': r.unit,
                                              'range': r.reference_range, 'flag': r.flag} for r in results]}
            inv.results_summary = '; '.join(f'{r.parameter_name} {r.observed_value} {r.unit}'.strip() for r in results) or 'Report signed in the Lab'
            inv.radiologist_pathologist_remarks = lab_order.pathologist_remarks or ''
            if report is not None:
                inv.report_signed_at, inv.report_signed_by = report.approved_at, report.approved_by
            if lab_order.is_flagged_critical and not inv.is_critical:
                crit = [r for r in results if 'CRITICAL' in str(r.flag)]
                inv.is_critical, inv.critical_alerted_at = True, timezone.now()
                inv.critical_alert_details = 'Critical: ' + ', '.join(f'{r.parameter_name} {r.observed_value} {r.unit}'.strip() for r in crit) if crit else 'Critical result: see the Lab report'
        inv.save()
