"""Rule E: pharmacy money goes through Billing, and medicines leave the counter only once paid for (or covered by an
approved corporate / TPA account).

- The pharmacist collects at a Billing counter located in the pharmacy (station PHARMACY), on their own Billing
  counter shift. That shift closes with Billing's cash count, variance reason and supervisor sign-off (F31).
- Every OPD purchase and OTC sale is a Billing charge -> invoice -> payment, so it posts to Accounts (F32).
- A patient may buy only some of the prescribed medicines; each purchase is its own charge, recording the items.
- Corporate and TPA cover need an active, in-date account within its credit limit (TPA also a pre-authorisation, and
  the patient's co-pay is paid first). "Hospital credit" on a PIN is gone (F30).
"""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

ZERO = Decimal('0.00')
WALKIN_UHID = 'WALKIN-PHARMACY'


class PayFirstError(ValueError):
    """A pay-first rule refused the action (the view answers 400 with the message)."""


class NoPharmacyShift(PayFirstError):
    pass


def pharmacy_shift(user):
    """The caller's open Billing counter shift at a pharmacy cash counter."""
    from apps.billing.models import CounterShift, CounterStationLocation, ShiftStatus
    shift = CounterShift.objects.select_related('counter').filter(
        cashier=user, status=ShiftStatus.OPEN, counter__station_location=CounterStationLocation.PHARMACY).first()
    if not shift:
        raise NoPharmacyShift('Open your shift at the pharmacy cash counter before taking payment.')
    return shift


def open_test_shift(user, code='PHARM-TEST'):
    """Tests and runners: open `user`'s Billing shift at a pharmacy cash counter."""
    from apps.billing.models import BillingCounter
    from apps.billing.services import CounterShiftControlService
    BillingCounter.objects.get_or_create(code=code, defaults={'name': 'Pharmacy Cash Counter', 'station_location': 'PHARMACY'})
    return CounterShiftControlService.open_shift(user, code, Decimal('1000.00'))


def walkin_patient():
    """One system record that carries unregistered OTC buyers on Billing documents (name and phone stay on the sale)."""
    from apps.patients.models import Patient
    patient, _ = Patient.objects.get_or_create(uhid=WALKIN_UHID, defaults={
        'first_name': 'Walk-in', 'last_name': 'Counter customer', 'date_of_birth': '1900-01-01', 'phone_number': '0000000000'})
    return patient


def new_charge(patient, source_id, label, amount, item_ids, routing, meta=None):
    """A Billing charge for one pharmacy purchase. Several purchases on one prescription each get their own charge."""
    from apps.billing.models import (BillableChargeItem, ChargeItemStatus, DepartmentChargeEvent,
                                     DepartmentChargeEventStatus)
    n = BillableChargeItem.objects.filter(department='PHARMACY', source_reference_id=str(source_id)).count() + 1
    code = 'PHARM-DISP' if n == 1 else f'PHARM-DISP-{n}'
    charge = BillableChargeItem.objects.create(
        patient=patient, department='PHARMACY', service_code=code, service_name=label, unit_price=amount, quantity=1,
        total_amount=amount, source_reference_id=str(source_id), status=ChargeItemStatus.PENDING)
    DepartmentChargeEvent.objects.create(
        source_department='PHARMACY', patient=patient, encounter_type='PHARMACY', encounter_id=str(source_id),
        tariff_code=code, service_name=label, quantity=1, unit_price=amount, total_amount=amount,
        status=DepartmentChargeEventStatus.QUEUED, charge_item=charge,
        metadata={'item_ids': [str(i) for i in item_ids], 'routing': routing, **(meta or {})})
    return charge


def charge_items(charge):
    from apps.billing.models import DepartmentChargeEvent
    ev = DepartmentChargeEvent.objects.filter(charge_item=charge).first()
    return set((ev.metadata or {}).get('item_ids') or []) if ev else set()


def invoice_for(patient, charge, user, shift=None):
    from apps.billing.models import InvoiceCategory
    from apps.billing.services import BillingCoreService
    return BillingCoreService.consolidate_charges_to_invoice(
        patient=patient, charge_ids=[str(charge.id)], cashier=user, counter=shift.counter if shift else None, shift=shift,
        category=InvoiceCategory.PHARMACY, encounter_type='PHARMACY')


def pay(invoice, user, shift, tenders, due):
    """Take exactly `due` on the invoice at the pharmacist's Billing shift (cash change is given from the drawer)."""
    from apps.billing.services import BillingCoreService
    splits = []
    for t in tenders or []:
        amt = Decimal(str(t.get('amount') or 0))
        if amt <= ZERO:
            continue
        mode = str(t.get('tender_mode') or t.get('method') or 'CASH').upper()
        ref = str(t.get('reference') or t.get('transaction_reference') or '').strip()
        if mode != 'CASH' and len(ref) < 4:
            raise PayFirstError(f'{mode} payment needs its transaction reference.')
        splits.append({'tender_mode': mode, 'amount': amt, 'transaction_reference': ref})
    if sum((s['amount'] for s in splits), ZERO) != due:
        raise PayFirstError(f'Payment must equal the amount due ({due}); give any change from the drawer.')
    res = BillingCoreService.process_multi_tender_payment(
        invoice_id=str(invoice.id), cashier=user, split_payments=splits, counter=shift.counter, shift=shift)
    return res['invoice'], res.get('payments') or []


def collect(patient, charge, user, shift, tenders):
    """Invoice the charge and take full payment on the pharmacist's Billing shift. Posts to Accounts (Billing does)."""
    return pay(invoice_for(patient, charge, user, shift), user, shift, tenders, charge.total_amount)


def payer_account(account_id, kind):
    """An active, in-date corporate (kind CORPORATE) or TPA (kind TPA_INSURANCE) account."""
    from apps.billing.models import CorporateAccount
    from django.db.models import Q
    if not account_id:
        raise PayFirstError('Choose the approved corporate or insurance account.')
    q = Q(code=str(account_id))
    try:
        import uuid
        uuid.UUID(str(account_id))
        q |= Q(id=account_id)
    except ValueError:
        pass
    acct = CorporateAccount.objects.filter(q).first()
    if not acct or acct.account_type != kind:
        raise PayFirstError(f'{account_id} is not an approved {"insurance / TPA" if kind == "TPA_INSURANCE" else "corporate"} account.')
    if not acct.is_active or (acct.valid_until and acct.valid_until < timezone.localdate()):
        raise PayFirstError(f'{acct.name} is not active (or its contract has expired); the patient pays at the counter.')
    return acct


def bill_on_account(invoice, acct, user, reference, covered):
    """Leave `covered` of the invoice on the corporate / TPA account (its receivable), within the credit limit."""
    from apps.billing.models import InvoiceStatus
    from apps.billing.services import TPACorporateBillingService
    if covered > ZERO:
        try:
            TPACorporateBillingService.record_corporate_credit_charge(acct, covered, reference=reference, user=user)
        except Exception as exc:  # over the credit limit: the patient pays at the counter instead
            if exc.__class__.__name__ == 'CorporateCreditLimitExceeded':
                raise PayFirstError(str(exc)) from exc
            raise
    tpa = acct.account_type == 'TPA_INSURANCE'
    invoice.settlement_mode = 'INSURANCE' if tpa else 'CORPORATE'
    invoice.corporate_reference = f'{acct.code} · {reference}'[:100]
    if tpa:
        invoice.tpa_claim_reference = reference[:100]
    if invoice.balance > ZERO:
        invoice.status = InvoiceStatus.INSURANCE_PENDING if tpa else InvoiceStatus.CORPORATE_PENDING
    invoice.save()
    if tpa and covered > ZERO:
        # F18: the insurer's share is a filed claim; Accounts moves it to the insurer receivable, the claims desk settles it
        from django.db import transaction
        from apps.billing.accounts_bridge import publish_claim_receivable
        from apps.billing.models import ClaimLifecycleStatus, PreAuthStatus, TPAClaimRecord
        from apps.billing.services import next_sequence_number
        claim = TPAClaimRecord.objects.create(
            claim_number=next_sequence_number(TPAClaimRecord, 'claim_number', 'CLM'), patient=invoice.patient, corporate_account=acct,
            policy_number=reference, tpa_member_id=reference, requested_amount=covered, pre_auth_amount=covered,
            pre_auth_status=PreAuthStatus.APPROVED, gop_letter_number=reference, claim_status=ClaimLifecycleStatus.CLAIM_FILED,
            source='PHARMACY',
            tracking_notes=[{'t': timezone.localtime().strftime('%d %b %H:%M'), 'by': user.get_full_name() or user.username,
                             'text': f'Pharmacy {invoice.invoice_number}: insurer share {covered} on pre-auth {reference}'}])
        invoice.tpa_claim_reference = claim.claim_number
        invoice.save(update_fields=['tpa_claim_reference'])
        transaction.on_commit(lambda: publish_claim_receivable(claim, invoice, covered, key=invoice.invoice_number))
    return invoice
