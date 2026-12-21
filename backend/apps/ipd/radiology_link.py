"""IPD → Radiology (review checkpoint B, step 3b). A ward imaging request becomes a Radiology order (source IPD,
radiology/orders.order_from_ward): a catalogue study, Radiology's accession number and its Billing charge, which an
admitted patient's running bill carries (Radiology shows the payment as IPD, so check-in is not held for payment).
Radiology checks in, scans, reports and signs; every change to the order comes back to the ward order through
sync_from_radiology (a post_save receiver, connected in IpdConfig.ready). A critical finding's call-back goes to the
patient's IPD doctor."""
from django.db import transaction
from django.utils import timezone

from .models import InpatientInvestigationOrder, InvestigationPriority, InvestigationStatus, InvestigationType

RAD_PRIORITY = {InvestigationPriority.STAT_EMERGENCY: 'STAT', InvestigationPriority.URGENT: 'URGENT'}


class RadiologyLinkError(ValueError):
    pass


def create_radiology_investigation(admission, user, data, doctor):
    from apps.radiology.orders import order_from_ward
    priority = (data.get('priority') or InvestigationPriority.ROUTINE).upper()
    if priority not in InvestigationPriority.values:
        raise RadiologyLinkError(f"Priority must be one of {', '.join(InvestigationPriority.values)}.")
    portable = str(data.get('isBedsidePortable', data.get('is_bedside_portable', False))).lower() in ('true', '1', 'yes')
    indication = (data.get('clinicalIndication') or data.get('clinical_indication') or '').strip()
    with transaction.atomic():
        try:
            rad = order_from_ward(user, admission, data.get('studyId') or data.get('studyCode') or data.get('testName') or '',
                                  RAD_PRIORITY.get(priority, 'ROUTINE'), indication, portable, doctor)
        except ValueError as e:
            raise RadiologyLinkError(str(e))
        return InpatientInvestigationOrder.objects.create(
            admission=admission, ward=admission.current_ward, order_type=InvestigationType.RADIOLOGY, priority=priority,
            is_bedside_portable=portable, test_name=rad.study.name, clinical_indication=indication, ordered_by=user,
            ordered_doctor=doctor, status=InvestigationStatus.ORDERED, radiology_order=rad)


# Radiology status -> ward status
_STATUS = {
    'ORDERED': InvestigationStatus.ORDERED, 'SCHEDULED': InvestigationStatus.ORDERED, 'QUEUED': InvestigationStatus.ORDERED,
    'ARRIVED': InvestigationStatus.SAMPLE_COLLECTED,      # "Mobile unit dispatched / patient at the department"
    'SCANNING': InvestigationStatus.IN_ANALYSIS, 'SCANNED': InvestigationStatus.IN_ANALYSIS,
    'REPORTED': InvestigationStatus.COMPLETED, 'CANCELLED': InvestigationStatus.CANCELLED,
}


def sync_from_radiology(rad):
    invs = list(InpatientInvestigationOrder.objects.filter(radiology_order=rad))
    if not invs:
        return
    from apps.radiology.models import CriticalFinding, RadiologyReport, ReportStatus
    report = RadiologyReport.objects.filter(order=rad, status=ReportStatus.SIGNED).first() if rad.status == 'REPORTED' else None
    for inv in invs:
        inv.status = _STATUS.get(rad.status, inv.status)
        if report:
            sections = [s for s in (report.sections or []) if str(s.get('text') or '').strip()]
            inv.findings_json = {'accession': rad.accession_number,
                                 'sections': [{'label': s.get('label') or s.get('key'), 'text': s.get('text')} for s in sections]}
            impression = next((s for s in sections if str(s.get('key') or s.get('label') or '').lower().startswith('impression')), None)
            inv.results_summary = str((impression or (sections[-1] if sections else {})).get('text') or 'Report signed in Radiology')[:4000]
            inv.report_signed_at, inv.report_signed_by = report.signed_at, report.signed_by
            if report.critical and not inv.is_critical:
                cf = CriticalFinding.objects.filter(order=rad).first()
                inv.is_critical, inv.critical_alerted_at = True, timezone.now()
                inv.critical_alert_details = f'Critical imaging finding: {(cf.finding if cf else report.critical_finding)}'[:2000]
        inv.save()


def on_radiology_order_saved(sender, instance, **kwargs):
    try:
        sync_from_radiology(instance)
    except Exception:  # the ward copy never blocks Radiology
        import logging
        logging.getLogger(__name__).exception('IPD hand-back failed for %s', instance.accession_number)
