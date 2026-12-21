"""The running ED bill (emergency plan phase 6, decision 2: flat facility charge by triage + itemised charges).

Nothing new in Billing: every ED charge is an ordinary PENDING `BillableChargeItem`, traced to the visit (facility
charge), to an ED order (procedure), or to the Lab / Pharmacy order an ED order became (phase 4). The bill is read from
those rows; invoices, payments, deposits, discount approvals and receivables are Billing's own.

- Facility charge: raised at the first triage from the ED tariff of the category (`ED-FAC-*`); if a re-triage goes
  more urgent before the bill is raised, the pending one is replaced. Brought dead and left-before-triage: none.
- Procedure charge: when the nurse ticks a procedure that has an ED tariff of the same name (`ED-PROC-*`).
- Never blocks care (rule E2): the cashier takes a deposit or settles whenever the patient or relative is at the desk.
- Waiver / free care / scheme: a Billing discount approval (the supervisor's existing queue); settling then uses it.
- Leaving: admitted → the charges stay pending and the IPD running bill picks them up with the deposits (Billing's
  `get_running_bill_summary` reads the patient's pending charges); any other exit with charges left → an UNPAID
  Emergency invoice, which is a receivable in Billing's collections / aging reports."""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import Disposition, OrderKind, OrderStatus
from .services import EdError, _audit

COUNTER = 'ED-COUNTER'
FACILITY = {'IMMEDIATE': 'ED-FAC-RED', 'VERY_URGENT': 'ED-FAC-ORANGE', 'URGENT': 'ED-FAC-YELLOW',
            'STANDARD': 'ED-FAC-GREEN', 'NON_URGENT': 'ED-FAC-BLUE'}
URGENCY = list(FACILITY)                # most urgent first
WAIVERS = {'MLC': 'MLC free care', 'SCHEME': 'Government scheme', 'CHARITY': 'Charity / free care',
           'STAFF': 'Staff concession'}
TENDERS = ('CASH', 'CARD', 'UPI', 'NETBANKING', 'CHEQUE', 'DEPOSIT_DEDUCTION')


def _money(v):
    try:
        return Decimal(str(v or '0')).quantize(Decimal('0.01'))
    except Exception:
        raise EdError('Enter the amount as a number.')


def _tariff(code=None, name=None):
    from apps.billing.models import TariffMaster
    qs = TariffMaster.objects.filter(is_active=True, department='EMERGENCY')
    return qs.filter(code=code).first() if code else qs.filter(code__startswith='ED-PROC-', name__iexact=name).first()


def _charge(patient, tariff, ref):
    from apps.billing.services import CashierWorkspaceService
    c = CashierWorkspaceService._charge_from_tariff(patient, tariff, 1, ref)   # priced from the tariff, never the client
    c.priority = 'STAT'
    c.save(update_fields=['priority', 'updated_at'])
    return c


def raise_facility_charge(visit, by):
    """After a triage: one facility charge per visit, at the most urgent category seen while still unbilled."""
    from apps.billing.models import BillableChargeItem, ChargeItemStatus
    code = FACILITY.get(visit.triage_category)
    if not code:
        return None
    current = BillableChargeItem.objects.filter(source_reference_id=str(visit.id), department='EMERGENCY',
                                                service_code__startswith='ED-FAC-').exclude(status=ChargeItemStatus.CANCELLED).first()
    if current:
        old = next((k for k, v in FACILITY.items() if v == current.service_code), None)
        if current.status != ChargeItemStatus.PENDING or URGENCY.index(visit.triage_category) >= URGENCY.index(old or 'NON_URGENT'):
            return current      # already billed, or not more urgent
    tariff = _tariff(code=code)
    if not tariff:
        _audit('ED_TARIFF_MISSING', visit, by, code=code)
        return current
    if current:
        current.status = ChargeItemStatus.CANCELLED
        current.save(update_fields=['status', 'updated_at'])
    charge = _charge(visit.patient, tariff, str(visit.id))
    _audit('ED_FACILITY_CHARGE', visit, by, code=code, amount=str(charge.total_amount),
           replaced=current.service_code if current else None)
    return charge


def charge_procedure(order, by):
    """The nurse ticked a procedure: its ED tariff, if it has one, goes on the bill."""
    if order.kind not in (OrderKind.PROCEDURE, OrderKind.NURSING):
        return None
    tariff = _tariff(name=order.name)
    if not tariff:
        return None
    charge = _charge(order.visit.patient, tariff, str(order.id))
    _audit('ED_PROCEDURE_CHARGE', order.visit, by, order=str(order.id), code=tariff.code, amount=str(charge.total_amount))
    return charge


# ---------------------------------------------------------------- reading the bill

def _refs(visit, orders):
    refs = {str(visit.id)} | {str(o.id) for o in orders}
    refs |= {str(o.lab_order_id) for o in orders if o.lab_order_id}
    refs |= {str(o.dispense_order_id) for o in orders if o.dispense_order_id}
    return refs


def charges(visit, orders=None):
    from apps.billing.models import BillableChargeItem
    orders = orders if orders is not None else list(visit.orders.all())
    return BillableChargeItem.objects.filter(patient=visit.patient, source_reference_id__in=_refs(visit, orders))


def invoices(visit, qs=None):
    from apps.billing.models import Invoice
    qs = qs if qs is not None else charges(visit)
    return Invoice.objects.filter(charge_items__in=qs).exclude(status__in=['DRAFT', 'CANCELLED']).distinct().order_by('created_at')


def deposits(visit):
    from apps.billing.models import PatientDeposit
    return PatientDeposit.objects.filter(patient=visit.patient, ipd_admission__isnull=True, notes__startswith=f'ED {visit.ed_number}')


def _order_line(o, by_ref):
    c = by_ref.get(str(o.id)) or by_ref.get(str(o.lab_order_id)) or by_ref.get(str(o.dispense_order_id))
    if c:
        note = c.service_name
    elif o.kind == OrderKind.DRUG and o.dispense_order_id:
        note = 'Charged when the pharmacy issues it'
    elif o.kind in (OrderKind.PROCEDURE, OrderKind.NURSING):
        note = 'Charged when done' if o.status == OrderStatus.ORDERED and _tariff(name=o.name) else 'No ED tariff: not charged'
    else:
        note = o.link_note or 'Not charged'
    return {'id': str(o.id), 'name': o.name, 'kind': o.kind, 'status': o.status,
            'amount': f'{c.total_amount:.2f}' if c else None, 'note': note}


def bill_json(visit):
    from apps.billing.models import ChargeItemStatus
    from .disposition import disposition_of
    orders = list(visit.orders.exclude(status=OrderStatus.CANCELLED))
    rows = list(charges(visit, list(visit.orders.all())).exclude(status=ChargeItemStatus.CANCELLED).order_by('created_at'))
    by_ref = {c.source_reference_id: c for c in rows}
    invs = list(invoices(visit, charges(visit, list(visit.orders.all()))))
    deps = list(deposits(visit))
    gross = sum((c.total_amount for c in rows), Decimal('0'))
    pending = sum((c.total_amount for c in rows if c.status == ChargeItemStatus.PENDING), Decimal('0'))
    billed = sum((i.total for i in invs), Decimal('0'))
    paid = sum((i.paid for i in invs), Decimal('0'))
    due = sum((i.balance for i in invs), Decimal('0'))
    held = sum((d.available_balance for d in deps), Decimal('0'))
    d = disposition_of(visit)
    admitted = bool(d and d.kind == Disposition.ADMITTED)
    status = ('TO_IPD' if admitted and pending else 'OUTSTANDING' if due > 0
              else 'OPEN' if pending else 'SETTLED' if invs else 'NO_CHARGES')
    return {
        'visitId': str(visit.id), 'edNumber': visit.ed_number, 'state': visit.state, 'status': status,
        'patient': {'name': f'{visit.patient.first_name} {visit.patient.last_name}'.strip(), 'uhid': visit.patient.uhid},
        'lines': [{'id': str(c.id), 'department': c.department, 'name': c.service_name, 'code': c.service_code,
                   'amount': f'{c.total_amount:.2f}', 'status': c.status,
                   'invoice': c.invoice.invoice_number if c.invoice_id else None, 'at': c.created_at} for c in rows],
        'orders': [_order_line(o, by_ref) for o in orders],
        'invoices': [{'id': str(i.id), 'number': i.invoice_number, 'total': f'{i.total:.2f}', 'discount': f'{i.discount:.2f}',
                      'paid': f'{i.paid:.2f}', 'balance': f'{i.balance:.2f}', 'status': i.status} for i in invs],
        'deposits': [{'number': x.deposit_number, 'amount': f'{x.deposit_amount:.2f}', 'available': f'{x.available_balance:.2f}',
                      'tender': x.tender_mode, 'at': x.created_at} for x in deps],
        'waivers': [{'id': str(w.id), 'number': w.request_number, 'status': w.status, 'amount': f'{w.discount_amount:.2f}',
                     'reason': w.reason, 'used': w.invoice_id is not None} for w in _waivers(visit)],
        'totals': {'gross': f'{gross:.2f}', 'pending': f'{pending:.2f}', 'billed': f'{billed:.2f}', 'paid': f'{paid:.2f}',
                   'due': f'{due + (pending if not admitted else 0):.2f}', 'depositHeld': f'{held:.2f}'},
    }


def _waivers(visit):
    from apps.billing.models import SupervisorApprovalRequest
    return SupervisorApprovalRequest.objects.filter(patient=visit.patient, request_type='DISCOUNT',
                                                    notes__startswith=f'ED {visit.ed_number}').order_by('created_at')


def bills(due_only=True):
    """Visits for the ED cashier: every open visit, and closed ones from the last week with money still due."""
    from .models import EdVisit
    since = timezone.now() - timedelta(days=7)
    out = []
    for v in EdVisit.objects.filter(Q(closed_at__isnull=True) | Q(closed_at__gte=since)).select_related('patient').order_by('-arrived_at')[:200]:
        b = bill_json(v)
        if due_only and b['totals']['due'] == '0.00' and b['totals']['pending'] == '0.00':
            continue
        out.append({k: b[k] for k in ('visitId', 'edNumber', 'state', 'status', 'patient', 'totals')})
    return out


# ---------------------------------------------------------------- the cashier

def _shift(cashier):
    from apps.billing.services import CounterShiftControlService, NoActiveShift
    try:
        return CounterShiftControlService.validate_active_shift(cashier)
    except NoActiveShift as e:
        raise EdError(str(e))


def shift_json(cashier):
    from apps.billing.services import CounterShiftControlService
    s = CounterShiftControlService.get_open_shift(cashier)
    return {'open': bool(s), 'counter': s.counter.code if s else None, 'openedAt': s.opening_time if s else None}


def open_shift(cashier, opening_float):
    from apps.billing.services import CounterShiftControlService
    try:
        CounterShiftControlService.open_shift(cashier, COUNTER, opening_float=opening_float)
    except (ValueError, PermissionError) as e:
        raise EdError(str(e))
    return shift_json(cashier)


@transaction.atomic
def take_deposit(visit, cashier, amount, tender='CASH', reference=''):
    from apps.billing.services import BillingCoreService
    if tender not in TENDERS or tender == 'DEPOSIT_DEDUCTION':
        raise EdError('Choose how the deposit is paid.')
    shift = _shift(cashier)
    try:
        dep = BillingCoreService.create_patient_deposit(visit.patient, _money(amount), tender_mode=tender, cashier=cashier,
                                                        counter=shift.counter, notes=f'ED {visit.ed_number}',
                                                        transaction_reference=reference or None, shift=shift)
    except ValueError as e:
        raise EdError(str(e))
    _audit('ED_DEPOSIT', visit, cashier, deposit=dep.deposit_number, amount=str(dep.deposit_amount), tender=tender)
    return dep


def request_waiver(visit, by, kind, reason, percent=None, amount=None):
    """Free care / scheme / MLC / staff concession on the unbilled charges: a Billing discount approval request."""
    from apps.billing.models import ChargeItemStatus
    from apps.billing.services import CashierWorkspaceService, CounterShiftControlService
    if kind not in WAIVERS:
        raise EdError('Choose the kind of waiver.')
    reason = (reason or '').strip()
    if len(reason) < 5:
        raise EdError('Give the reason for the waiver.')
    gross = sum((c.unit_price * c.quantity for c in charges(visit).filter(status=ChargeItemStatus.PENDING)), Decimal('0'))
    if gross <= 0:
        raise EdError('There are no unbilled charges to waive.')
    try:
        req = CashierWorkspaceService.request_discount_approval(
            by, visit.patient, gross, discount_percent=percent if percent not in (None, '') else None,
            discount_amount=_money(amount) if amount not in (None, '') else None,
            reason=f'{WAIVERS[kind]}: {reason}', notes=f'ED {visit.ed_number} · {kind}',
            shift=CounterShiftControlService.get_open_shift(by))
    except ValueError as e:
        raise EdError(str(e))
    _audit('ED_WAIVER_REQUESTED', visit, by, request=req.request_number, kind=kind, amount=str(req.discount_amount))
    return req


def _approved_waiver(visit):
    return _waivers(visit).filter(status='APPROVED', invoice__isnull=True).first()


@transaction.atomic
def settle(visit, cashier, payments, discount_amount=None, discount_reason=''):
    """Raise the ED invoice for what is unbilled (with an approved waiver, if any) and take the payments against
    everything due. Payment is never required: an empty `payments` just raises the bill."""
    from apps.billing.models import ChargeItemStatus
    from apps.billing.services import BillingCoreService, CashierWorkspaceService, DiscountApprovalRequired
    from .disposition import disposition_of
    d = disposition_of(visit)
    if d and d.kind == Disposition.ADMITTED:
        raise EdError('This patient is being admitted: the ED charges go on the IPD bill.')
    shift = _shift(cashier)
    splits = []
    for p in payments or []:
        tender, amt = p.get('tenderMode') or p.get('tender_mode') or 'CASH', _money(p.get('amount'))
        if tender not in TENDERS:
            raise EdError(f'Unknown payment mode {tender}.')
        if amt > 0:
            splits.append({'tender_mode': tender, 'amount': amt, 'reference': p.get('reference') or ''})
    pending = list(charges(visit).filter(status=ChargeItemStatus.PENDING).values_list('id', flat=True))
    raised = None
    if pending:
        waiver = _approved_waiver(visit)
        try:
            raised = CashierWorkspaceService.consolidate_with_guard(
                cashier, visit.patient, pending,
                discount_amount=waiver.discount_amount if waiver else (_money(discount_amount) if discount_amount else None),
                discount_reason=waiver.reason if waiver else (discount_reason or ''),
                approval_request_id=str(waiver.id) if waiver else None, counter=shift.counter, shift=shift,
                category='EMERGENCY', encounter_type='EMERGENCY')
        except DiscountApprovalRequired:
            raise EdError('This discount needs a billing supervisor: request a waiver instead.')
        except ValueError as e:
            raise EdError(str(e))
    due = [i for i in invoices(visit) if i.balance > 0]
    total_due = sum((i.balance for i in due), Decimal('0'))
    paying = sum((s['amount'] for s in splits), Decimal('0'))
    if paying > total_due:
        raise EdError(f'Only ₹{total_due:,.2f} is due.')
    for inv in due:                                   # oldest bill first, tender by tender
        take, remaining = [], inv.balance
        for s in splits:
            if remaining <= 0:
                break
            part = min(s['amount'], remaining)
            if part > 0:
                take.append({**s, 'amount': part})
                s['amount'] -= part
                remaining -= part
        if take:
            try:
                BillingCoreService.process_multi_tender_payment(str(inv.id), cashier, take, counter=shift.counter, shift=shift)
            except ValueError as e:
                raise EdError(str(e))
    _audit('ED_BILL_SETTLED', visit, cashier, invoice=raised.invoice_number if raised else None, paid=str(paying))
    return visit


def on_close(visit, by, admitted):
    """The patient has left ED. Admitted: the IPD bill takes the pending charges. Otherwise what is still unbilled
    becomes an UNPAID Emergency invoice — a receivable in Billing's collections (rule: unpaid discharges reach
    collections). An approved waiver not yet used is applied to it."""
    from apps.billing.models import ChargeItemStatus, SupervisorApprovalRequest
    from apps.billing.services import BillingCoreService
    qs = charges(visit).filter(status=ChargeItemStatus.PENDING)
    total = sum((c.total_amount for c in qs), Decimal('0'))
    if not total and not qs.exists():
        return None
    if admitted:
        _audit('ED_BILL_TO_IPD', visit, by, pending=str(total), items=qs.count())
        return None
    waiver = _approved_waiver(visit)
    inv = BillingCoreService.consolidate_charges_to_invoice(
        visit.patient, list(qs.values_list('id', flat=True)), discount=waiver.discount_amount if waiver else Decimal('0'),
        discount_reason=waiver.reason if waiver else '', category='EMERGENCY', encounter_type='EMERGENCY')
    if waiver:
        SupervisorApprovalRequest.objects.filter(pk=waiver.pk).update(invoice=inv)
        if waiver.approved_by_id:
            inv.discount_approved_by_id = waiver.approved_by_id
            inv.save(update_fields=['discount_approved_by', 'updated_at'])
    _audit('ED_BILL_UNPAID' if inv.balance > 0 else 'ED_BILL_WAIVED', visit, by, invoice=inv.invoice_number,
           balance=str(inv.balance))
    return inv

