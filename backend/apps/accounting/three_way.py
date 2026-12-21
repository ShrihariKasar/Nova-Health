"""F21: a vendor bill is matched against the real Pharmacy purchase order and goods receipts, not just against typed numbers.

For every bill line (by item code): the item must be on the PO, the billed quantity must not exceed what the named goods
receipts actually received, and the billed rate must be within the price tolerance of the PO's agreed price. A bill that
does not match cannot be approved for payment unless a Finance Controller or CFO approves the variance with a reason.
The price tolerance is an Accounts delegation limit (F9), 1% by default.
"""
from decimal import Decimal

from django.utils import timezone

VARIANCE_APPROVERS = ('FINANCE_CONTROLLER', 'CFO', 'SUPER_ADMIN')


class MatchBlocked(Exception):
    """The bill does not match its PO / goods receipts and the variance has not been approved."""


def price_tolerance_pct() -> Decimal:
    from .models import DelegationLimit
    row, _ = DelegationLimit.objects.get_or_create(role='three_way_match', document_type='vendor_bill_price_tolerance_pct',
                                                   defaults={'max_amount': Decimal('1.00')})
    return row.max_amount if row.max_amount is not None else Decimal('1.00')


def run(bill):
    """(Re)match `bill` and store the result on its ThreeWayMatch row. Returns the row."""
    from apps.pharmacy.models import PharmacyGoodsReceipt, PharmacyPurchaseOrder
    from .models import ThreeWayMatch
    grn_nos = [str(g).strip() for g in (bill.grn_nos or []) if str(g).strip()]
    tol = price_tolerance_pct()
    result, lines, variance = 'matched', [], Decimal('0.00')
    po = PharmacyPurchaseOrder.objects.filter(po_number=(bill.po_no or '').strip()).prefetch_related('items__medicine').first() if bill.po_no else None
    grns = list(PharmacyGoodsReceipt.objects.filter(grn_number__in=grn_nos).prefetch_related('lines__medicine')) if grn_nos else []

    if not bill.po_no:
        result = 'missing_po'
    elif po is None:
        result = 'po_not_found'
    elif not grn_nos:
        result = 'missing_grn'
    elif len(grns) != len(set(grn_nos)) or any(g.purchase_order_id != po.id for g in grns):
        result = 'grn_not_found'
    else:
        ordered = {i.medicine.item_code: i for i in po.items.all()}
        received = {}
        for g in grns:
            for ln in g.lines.all():
                received[ln.medicine.item_code] = received.get(ln.medicine.item_code, 0) + ln.received_quantity
        problems = []
        for it in bill.items.all():
            code = (it.item_code or '').strip()
            po_line = ordered.get(code)
            row = {'item': code or it.description, 'billed_qty': float(it.qty), 'billed_rate': float(it.rate)}
            if not po_line:
                row['issue'] = 'not on the PO'
                problems.append('not_on_po')
                variance += it.taxable
            else:
                got = received.get(code, 0)
                row.update({'received_qty': got, 'po_rate': float(po_line.agreed_unit_price)})
                if it.qty > got:
                    row['issue'] = f'billed {it.qty} but {got} received'
                    problems.append('qty_variance')
                    variance += (it.qty - got) * it.rate
                limit = po_line.agreed_unit_price * (1 + tol / 100)
                if it.rate > limit:
                    row['issue'] = (row.get('issue', '') + ' · ' if row.get('issue') else '') + f'rate {it.rate} above PO {po_line.agreed_unit_price}'
                    problems.append('price_variance')
                    variance += (it.rate - po_line.agreed_unit_price) * min(it.qty, got or it.qty)
            lines.append(row)
        if not lines:
            problems.append('no_lines')
        if problems:
            result = 'qty_variance' if 'qty_variance' in problems else 'price_variance' if 'price_variance' in problems else 'not_on_po' if 'not_on_po' in problems else 'no_lines'

    m, _ = ThreeWayMatch.objects.get_or_create(bill=bill)
    old = m.details or {}
    m.po_no, m.grn_no = bill.po_no or '', ', '.join(grn_nos)[:50]
    m.result = result
    m.variance_amount = variance.quantize(Decimal('0.01'))
    m.variance_pct = (variance / bill.taxable_amount * 100).quantize(Decimal('0.01')) if bill.taxable_amount else Decimal('0.00')
    # a variance approval stands only for the same result and amount it was given for
    keep = old.get('variance_approved') if old.get('approved_for') == [result, str(m.variance_amount)] else None
    m.details = {'lines': lines, 'price_tolerance_pct': str(tol), 'checked_at': timezone.now().isoformat(),
                 'variance_approved': keep, 'approved_for': old.get('approved_for') if keep else None}
    m.save()
    return m


def assert_payable(bill, user, comment: str = ''):
    """Approving a bill for payment: matched, or a Finance Controller / CFO approves the variance now with a reason."""
    m = run(bill)
    if m.result == 'matched' or (m.details or {}).get('variance_approved'):
        return m
    role = getattr(user, 'role', '')
    if role not in VARIANCE_APPROVERS and not getattr(user, 'is_superuser', False):
        raise MatchBlocked(f'{bill.reference_no} does not match its PO / goods receipt ({m.result.replace("_", " ")}, '
                           f'variance ₹{m.variance_amount:,.2f}). Only a Finance Controller or CFO can approve the variance.')
    if len((comment or '').strip()) < 10:
        raise MatchBlocked(f'Approving a {m.result.replace("_", " ")} of ₹{m.variance_amount:,.2f} needs a reason (at least 10 characters).')
    m.details = {**(m.details or {}), 'variance_approved': {'by': str(user.id), 'name': user.get_full_name() or user.username,
                                                            'reason': comment.strip(), 'at': timezone.now().isoformat()},
                 'approved_for': [m.result, str(m.variance_amount)]}
    m.save(update_fields=['details'])
    return m
