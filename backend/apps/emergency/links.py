"""ED → other departments, STAT (emergency plan phase 4, rules E8 and §9.3).

An ED lab order becomes a STAT Lab order and an ED drug order a STAT main-Pharmacy issue, on those departments' own
queues. Only the payment gate is skipped (Billing knows an ED encounter, `ed_visit_for_encounter`); the Lab's sample,
validation and critical call-back steps and the Pharmacy's allergy, stock and controlled-drug checks all stay. Charges
are still raised: lab charges as usual, pharmacy issues as a pending charge tagged with the ED visit, for the ED bill.

Whatever cannot be linked (not in the Lab catalog / formulary; imaging until Radiology is live) stays an ED task, and
`link_note` says why. Results are read live from the linked orders (`link_json`), nothing is copied back."""
import uuid
from decimal import Decimal

from django.utils import timezone

from apps.audit.models import AuditLog

from .models import OPEN_STATES, EdOrder, OrderKind

ED_LOCATION = 'Emergency'


def ed_visit_for_encounter(encounter_id):
    """The open ED visit a Lab order's encounter_id points at (Billing's payment-gate exemption), or None."""
    from .models import EdVisit
    try:
        pk = uuid.UUID(str(encounter_id))
    except (TypeError, ValueError):
        return None
    return EdVisit.objects.filter(pk=pk, state__in=OPEN_STATES).first()


def _where(visit):
    return f"{ED_LOCATION} · bed {visit.bed.code if visit.bed_id else 'arrival'} · {visit.ed_number}"


def _audit(visit, by, action, **details):
    AuditLog.objects.create(action=action, entity_name='EdVisit', entity_id=str(visit.id), performed_by=by,
                            details={'ed_number': visit.ed_number, **details})


def link_orders(visit, by, doctor, orders):
    """Send the new ED orders on: each lab test to the Lab, the drugs together as one Pharmacy issue."""
    drugs = []
    for o in orders:
        if o.kind == OrderKind.LAB:
            _link_lab(visit, by, doctor, o)
        elif o.kind == OrderKind.DRUG:
            drugs.append(o)
        elif o.kind == OrderKind.IMAGING:
            o.link_note = 'Radiology is not linked yet: arrange the scan directly.'
            o.save(update_fields=['link_note'])
    if drugs:
        _link_pharmacy(visit, by, doctor, drugs)


def _link_lab(visit, by, doctor, o):
    from apps.lab.views import resolve_test

    test = resolve_test({'testName': o.name})
    if not test:
        # not a lab order and no charge until the Lab maps it to a catalogue test (decision 9 Nov 2026)
        o.lab_review = 'NEEDS_REVIEW'
        o.link_note = 'Not in the Lab catalog: not confirmed, waiting for Lab review.'
        o.save(update_fields=['link_note', 'lab_review'])
        _audit(visit, by, 'ED_LAB_NEEDS_REVIEW', order=str(o.id), name=o.name)
        return
    make_lab_order(visit, by, doctor, o, test)


def make_lab_order(visit, by, doctor, o, test):
    """The Lab order (and its charge) for one ED test, once the test is a catalogue item."""
    from apps.billing.services import DepartmentChargeIntegrationService
    from apps.lab.models import LabOrder, LabOrderItem, LabOrderStatus
    from apps.lab.views import next_number
    lab = LabOrder.objects.create(
        order_number=next_number(LabOrder, 'order_number', f"LAB-{timezone.now():%y%m}-"), patient=visit.patient,
        test=test, doctor=getattr(doctor, 'doctor_profile', None), encounter_id=str(visit.id), priority='STAT',
        status=LabOrderStatus.ORDERED, clinical_notes=(o.instructions or visit.chief_complaint or 'Emergency')[:500],
        ordering_location=_where(visit)[:150], barcode=f"SPM-{uuid.uuid4().hex[:8].upper()}", ordered_at=timezone.now())
    LabOrderItem.objects.create(order=lab, test=test, status='ORDERED')
    DepartmentChargeIntegrationService.emit_lab_test_charges(lab)
    o.lab_order = lab
    o.save(update_fields=['lab_order'])
    _audit(visit, by, 'ED_LAB_STAT', order=str(o.id), lab_order=lab.order_number, test=test.name, payment_gate='skipped')


def _medicine(name):
    """The formulary medicine an ED drug order names (never creates one: an unknown drug stays an ED task)."""
    from apps.pharmacy.models import PharmacyMedicine
    qs = PharmacyMedicine.objects.filter(is_active=True)
    med = qs.filter(name__iexact=name).first() or qs.filter(name__istartswith=name).first()
    if med:
        return med
    first = name.split()[0] if name.split() else ''
    if len(first) < 4:
        return None
    return qs.filter(name__icontains=first).first() or qs.filter(generic_name__icontains=first).first()


def _link_pharmacy(visit, by, doctor, drugs):
    from apps.organization.numbering import next_doc
    from apps.pharmacy.models import (DispenseOrderStatus, DispensePaymentStatus, EncounterType, PharmacyDispenseOrder,
                                      PharmacyDispenseOrderItem, SettlementMode)
    from apps.pharmacy.services import PharmacyAllergyService

    lines = []
    for o in drugs:
        med = _medicine(o.name)
        if med:
            lines.append((o, med))
        else:
            o.link_note = 'Not in the pharmacy formulary: use ED stock or call the pharmacy.'
            o.save(update_fields=['link_note'])
    if not lines:
        return
    who = lambda u: (u.get_full_name() or u.email) if u else ''  # noqa: E731
    order = PharmacyDispenseOrder.objects.create(
        order_number=next_doc(PharmacyDispenseOrder, 'order_number', f"PH-ED-{timezone.localtime():%y%m%d}-", 4),
        patient=visit.patient, encounter_type=EncounterType.EMERGENCY, ward_name=ED_LOCATION,
        bed_number=visit.bed.code if visit.bed_id else 'Arrival', nurse_name=who(by), is_emergency=True,
        emergency_reason=f'ED STAT · {visit.ed_number}', settlement_mode=SettlementMode.ED_ENCOUNTER_BILL,
        payment_status=DispensePaymentStatus.UNPAID, status=DispenseOrderStatus.PENDING, priority='STAT',
        doctor_name=f'Dr. {who(doctor)}', diagnosis=visit.chief_complaint or 'Emergency', total_amount=Decimal('0.00'),
        ipd_data={'ed_visit': str(visit.id), 'ed_number': visit.ed_number})
    total, warnings = Decimal('0.00'), []
    for o, med in lines:
        allergy = PharmacyAllergyService.check_allergy(visit.patient, med)
        if allergy['has_conflict']:
            warnings.append({'medicine_name': med.name, 'matched_allergen': allergy['matched_allergen'],
                             'severity': allergy['severity'], 'warning': allergy['clinical_warning']})
        PharmacyDispenseOrderItem.objects.create(
            dispense_order=order, medicine=med, prescribed_quantity=1, unit_price=med.unit_price, line_total=med.unit_price,
            dosage_instruction=f'{o.name} · {o.instructions}'.strip(' ·')[:255], has_allergy_conflict=allergy['has_conflict'],
            allergy_conflict_note=allergy['clinical_warning'] if allergy['has_conflict'] else None)
        total += med.unit_price
        o.dispense_order = order
        o.save(update_fields=['dispense_order'])
    order.total_amount, order.has_allergy_warning, order.allergy_warning_details = total, bool(warnings), warnings
    order.save(update_fields=['total_amount', 'has_allergy_warning', 'allergy_warning_details'])
    _audit(visit, by, 'ED_PHARMACY_STAT', dispense_order=order.order_number, items=[m.name for _, m in lines],
           payment_gate='skipped')


def cancel_lab(o, reason, by=None):
    """The ED order is stopped: an undrawn Lab order is dropped. Its charge is released if still pending; if the patient
    already paid for it, a refund request goes to Billing for approval (the Lab's own cancel rule, F56). Phase 4 finding:
    a paid test used to be cancelled with no refund."""
    from apps.billing.models import BillableChargeItem, ChargeItemStatus, InvoiceItem
    from apps.billing.services import DepartmentChargeIntegrationService, RefundWorkflowService
    if not o.lab_order_id or o.lab_order.status != 'ORDERED':
        return
    o.lab_order.status = 'CANCELLED'
    o.lab_order.save(update_fields=['status', 'updated_at'])
    charge = BillableChargeItem.objects.select_for_update().filter(department='LAB', source_reference_id=str(o.lab_order_id)).first()
    if charge and charge.status == ChargeItemStatus.PENDING:
        DepartmentChargeIntegrationService.cancel_charge_event(str(o.lab_order_id), 'LAB', reason)
    elif charge and charge.invoice_id and charge.invoice.paid > 0:
        line = InvoiceItem.objects.filter(invoice_id=charge.invoice_id, source_reference_id=str(o.lab_order_id)).first()
        RefundWorkflowService.initiate_refund_request(
            invoice_id=charge.invoice_id, amount=min(line.total if line else charge.total_amount, charge.invoice.paid),
            reason=f'ED lab test not done: {reason}'[:255], requested_by=by, item_ids=[str(line.id)] if line else None)


def collect_sample(o, by):
    """The ED nurse sent the sample: the Lab order moves to Sample Collected, as the ward's bedside draw does."""
    from apps.billing.services import DepartmentChargeIntegrationService
    from apps.lab.models import LabOrder, LabOrderStatus
    if not o.lab_order_id:
        return
    lab = LabOrder.objects.select_for_update().get(pk=o.lab_order_id)
    if lab.status != LabOrderStatus.ORDERED:
        return  # the Lab already has it
    if not DepartmentChargeIntegrationService.is_lab_sample_collection_allowed(lab.id).get('allowed', False):
        return  # never expected for an open ED visit; the Lab collects as usual
    lab.status, lab.collected_at, lab.sample_collector = LabOrderStatus.SAMPLE_COLLECTED, timezone.now(), by
    lab.save(update_fields=['status', 'collected_at', 'sample_collector', 'updated_at'])


REPORTED = ('REPORT_APPROVED', 'REPORT_GENERATED')


def link_json(o):
    """Where the order is in the other department, read live; with the results once the Lab has signed them."""
    if o.lab_review in ('NEEDS_REVIEW', 'CATALOGUE_REQUESTED'):
        return {'department': 'LAB', 'number': '', 'status': o.lab_review, 'critical': False,
                'statusLabel': 'Not confirmed · Lab review' if o.lab_review == 'NEEDS_REVIEW' else 'Not confirmed · catalogue item requested'}
    if o.lab_order_id:
        lab = o.lab_order
        out = {'department': 'LAB', 'number': lab.order_number, 'status': lab.status,
               'statusLabel': lab.get_status_display(), 'critical': lab.is_flagged_critical and lab.status in REPORTED}
        if lab.status in REPORTED:
            out['results'] = [{'name': r.parameter_name, 'value': r.observed_value, 'unit': r.unit,
                               'range': r.reference_range, 'flag': r.flag} for r in lab.results.all()]
        return out
    if o.dispense_order_id:
        d = o.dispense_order
        return {'department': 'PHARMACY', 'number': d.order_number, 'status': d.status,
                'statusLabel': 'Issued' if d.status == 'DISPENSED' else 'Cancelled' if d.is_cancelled else 'With pharmacy',
                'critical': False}
    return None


def unacked_critical(visit_ids):
    """{visit id: count} of signed critical lab results the ED doctor has not acknowledged."""
    out = {}
    for o in EdOrder.objects.filter(visit_id__in=visit_ids, critical_ack_at__isnull=True, lab_order__is_flagged_critical=True,
                                    lab_order__status__in=REPORTED).only('visit_id'):
        out[o.visit_id] = out.get(o.visit_id, 0) + 1
    return out
