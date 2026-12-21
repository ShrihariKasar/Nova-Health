"""Hospital-wide consistency report for one day (plan §16.4, L5). Runs the OPD checks and adds the trial balance,
lab, pharmacy, controlled-drug, counter-shift and double-billing checks. Known gaps print as GAP and do not fail.

    python manage.py dept_consistency_check                 # today
    python manage.py dept_consistency_check --date 2026-10-20
"""
from collections import defaultdict
from datetime import date as date_cls
from decimal import Decimal

from django.core.management.base import CommandError
from django.db.models import Count, F, Sum
from django.utils import timezone

from apps.opd.management.commands import opd_consistency_check as opd

ZERO = Decimal('0.00')


class Command(opd.Command):
    help = 'Check that every department, Billing and Accounts agree for a day (L5).'

    def handle(self, *args, **opts):
        day = date_cls.fromisoformat(opts['date']) if opts['date'] else timezone.localdate()
        self.failed, self.gaps = 0, 0
        self.stdout.write(f'\nHospital consistency check (L5) · {day}\n')
        self.check_trial_balance(day)
        self.check_charges(day)
        self.check_money(day)
        self.check_revenue(day)
        self.check_gates(day)
        self.check_lab(day)
        self.check_pharmacy(day)
        self.check_controlled_drugs(day)
        self.check_stock_ledger(day)
        self.check_transfers(day)
        self.check_shifts(day)
        self.check_double_billing(day)
        self.check_clinical(day)
        self.check_audit(day)
        if self.failed:
            raise CommandError(f'{self.failed} check(s) failed · {self.gaps} known gap(s)')
        self.stdout.write(self.style.SUCCESS(f'\nAll checks passed · {self.gaps} known gap(s)'))

    def gap(self, name, note):
        self.gaps += 1
        self.stdout.write(self.style.WARNING(f'  GAP   {name}') + f'  — {note}')

    def check_trial_balance(self, day):
        from apps.accounting.models import JournalLine
        posted = JournalLine.objects.filter(journal__status='posted')
        tot = posted.aggregate(d=Sum('debit'), c=Sum('credit'))
        bad = [] if (tot['d'] or ZERO) == (tot['c'] or ZERO) else [f"all posted: debits {tot['d']} ≠ credits {tot['c']}"]
        rows = (posted.filter(journal__journal_date=day).values('journal__reference_no')
                .annotate(d=Sum('debit'), c=Sum('credit')))
        bad += [f"{r['journal__reference_no']}: debits {r['d']} ≠ credits {r['c']}" for r in rows if r['d'] != r['c']]
        self.report('trial balance: posted debits = posted credits', bad, f"{tot['d'] or 0} both sides · {len(rows)} journal(s) today")

    def check_lab(self, day):
        from apps.billing.models import BillableChargeItem, RefundRequest
        from apps.lab.models import LabOrder
        problems = []
        orders = {str(o.id): o for o in LabOrder.objects.filter(ordered_at__date=day)}
        manual = []
        for ch in BillableChargeItem.objects.filter(department='LAB', created_at__date=day):
            if not ch.source_reference_id:
                if ch.is_manual and (ch.decided_by_id or ch.status == 'AWAITING_APPROVAL'):
                    manual.append(ch)  # F58 exception: reason recorded, supervisor decided or deciding
                elif ch.status != 'CANCELLED':
                    problems.append(f'lab charge {ch.service_name} {ch.total_amount} has no order and no supervisor approval (F58)')
            elif ch.source_reference_id not in orders and not LabOrder.objects.filter(id__in=[ch.source_reference_id] if len(ch.source_reference_id) == 36 else [])                    .exists() and not LabOrder.objects.filter(order_number=ch.source_reference_id).exists():
                problems.append(f'lab charge {ch.service_code} {ch.total_amount} points to a missing lab order {ch.source_reference_id}')
        for o in orders.values():
            if o.status != 'CANCELLED':
                continue
            ch = BillableChargeItem.objects.filter(department='LAB', source_reference_id=str(o.id)).first()
            if ch and ch.status != 'CANCELLED' and not (ch.invoice_id and RefundRequest.objects.filter(invoice_id=ch.invoice_id).exists()):
                problems.append(f'cancelled {o.order_number}: charge {ch.status} with no release or refund (F56)')
        self.report('lab: every lab charge has an order; cancelled tests released or refunded', problems, f'{len(orders)} order(s)')
        if manual:
            self.stdout.write(f'          · {len(manual)} manual lab charge(s) worth {sum(c.total_amount for c in manual)} with a reason and '
                              f'supervisor decision (F58 exception)')

    def check_pharmacy(self, day):
        from apps.billing.models import BillableChargeItem, IPDRunningLedger
        from apps.pharmacy.models import PharmacyDispenseOrder, PharmacyOTCSale
        problems = []
        orders = PharmacyDispenseOrder.objects.filter(dispensed_at__date=day, status__in=['DISPENSED', 'PARTIALLY_DISPENSED'])
        opd_n = ipd_n = 0
        for o in orders:
            given = sum((it.line_total for it in o.items.all() if it.is_dispensed or (it.dispensed_quantity or 0) > 0), ZERO)
            if o.admission_id:
                ipd_n += 1
                led = IPDRunningLedger.objects.filter(admission_id=o.admission_id, item_type='PHARMACY_ISSUE',
                                                      description__contains=o.order_number).aggregate(s=Sum('amount'))['s'] or ZERO
                if led != given:
                    problems.append(f'IPD {o.order_number}: issued {given} but the running bill shows {led}')
            else:
                opd_n += 1
                # invoiced charges only: an unpaid token for medicines not yet handed over is not a sale (rule E)
                billed = BillableChargeItem.objects.filter(department='PHARMACY', source_reference_id=str(o.id), status='INVOICED') \
                    .aggregate(s=Sum('total_amount'))['s'] or ZERO
                if billed != given:
                    problems.append(f'OPD {o.order_number}: dispensed {given} but Billing charged {billed}')
        self.report('pharmacy: dispensed = billed (OPD charges, IPD running bill)', problems, f'{opd_n} OPD · {ipd_n} IPD order(s)')
        bad = []
        otc = PharmacyOTCSale.objects.filter(created_at__date=day).select_related('billing_invoice')
        for sale in otc:
            inv = sale.billing_invoice
            if not inv or inv.status != 'PAID' or inv.total.quantize(ZERO) != sale.total_amount.quantize(ZERO):
                bad.append(f'OTC {sale.sale_number} {sale.total_amount}: Billing invoice {inv and inv.invoice_number} {inv and inv.status} {inv and inv.total}')
        self.report('pharmacy: every OTC sale is a paid Billing invoice (F32)', bad, f'{otc.count()} OTC sale(s)')

    def check_controlled_drugs(self, day):
        from apps.pharmacy.models import PharmacyControlledDrugRegister
        problems, n = [], 0
        latest = {}
        for e in PharmacyControlledDrugRegister.objects.select_related('batch', 'medicine').order_by('created_at'):
            latest[e.batch_id] = e
        for e in latest.values():
            n += 1
            if e.balance_stock_after != e.batch.available_quantity:
                problems.append(f'{e.medicine.name} batch {e.batch.batch_number}: register says {e.balance_stock_after}, '
                                f'stock is {e.batch.available_quantity} (last entry {e.entry_number})')
        self.report('controlled drugs: register balance = batch stock', problems, f'{n} batch(es)')

    def check_stock_ledger(self, day):
        """Phase 1: one authoritative balance. Balance = opening + movements at every location; batch total = balances."""
        from apps.inventory.models import StockBalance
        from apps.inventory.stock import check_balances
        self.report('stock: balance = opening + movements; batch total = its balances', check_balances(),
                    f'{StockBalance.objects.count()} balance(s)')

    def check_transfers(self, day):
        """Central inventory L5: a transfer moves stock, never creates or loses it (its own movements net to zero; a
        written-off difference is a separate, named movement); nothing is received above what was sent or ordered;
        no transfer ever creates a patient charge."""
        from apps.billing.models import BillableChargeItem
        from apps.inventory.models import PharmacyPurchaseOrderItem, PharmacyStockTransaction, StockTransfer, StockTransferLine
        problems = []
        for t in StockTransfer.objects.all():
            net = PharmacyStockTransaction.all_movements.filter(reference_type='STOCK_TRANSFER', reference_id=t.id).aggregate(s=Sum('quantity_delta'))['s'] or 0
            if net:
                problems.append(f'{t.transfer_number}: its movements add up to {net}, not 0')
        for ln in StockTransferLine.objects.filter(quantity_received__gt=F('quantity_sent')).select_related('transfer'):
            problems.append(f'{ln.transfer.transfer_number}: received {ln.quantity_received} of {ln.quantity_sent} sent')
        for it in PharmacyPurchaseOrderItem.objects.filter(received_quantity__gt=F('ordered_quantity')).select_related('purchase_order'):
            problems.append(f'{it.purchase_order.po_number}: received {it.received_quantity} of {it.ordered_quantity} ordered')
        ids = [str(i) for i in StockTransfer.objects.values_list('id', flat=True)]
        if ids and BillableChargeItem.objects.filter(source_reference_id__in=ids).exists():
            problems.append('a transfer created a patient charge')
        self.report('transfers: totals unchanged, nothing received above sent / ordered, no charges', problems,
                    f'{StockTransfer.objects.count()} transfer(s)')

    def check_shifts(self, day):
        from apps.billing.models import CounterShift
        from apps.billing.services import CounterShiftControlService
        problems, n = [], 0
        for sh in CounterShift.objects.filter(closing_submitted_at__date=day).exclude(system_expected_cash=None):
            n += 1
            reg = CounterShiftControlService.compute_register(sh)
            for k in ('cash', 'card', 'upi'):
                stored = getattr(sh, f'system_expected_{k}')
                if stored is not None and stored != reg[f'expected_{k}']:
                    problems.append(f'shift {sh.id} ({sh.counter}): closed with {k} {stored}, its payments now total {reg[f"expected_{k}"]}')
        self.report('cash counter shifts (Billing and pharmacy): closed totals = their payments', problems, f'{n} closed shift(s)')

    def check_double_billing(self, day):
        from apps.billing.models import BillableChargeItem, InvoiceItem
        problems = []
        dup = (BillableChargeItem.objects.filter(created_at__date=day).exclude(status='CANCELLED').exclude(source_reference_id='')
               .exclude(source_reference_id=None).values('department', 'service_code', 'source_reference_id')
               .annotate(n=Count('id')).filter(n__gt=1))
        problems += [f"{d['department']} {d['service_code']} for {d['source_reference_id']} charged {d['n']} times" for d in dup]
        lines = (InvoiceItem.objects.filter(invoice__created_at__date=day).exclude(invoice__status='CANCELLED')
                 .exclude(source_reference_id='').exclude(source_reference_id=None)
                 .values('department', 'service_code', 'source_reference_id').annotate(n=Count('id')).filter(n__gt=1))
        problems += [f"{d['department']} {d['service_code']} for {d['source_reference_id']} on {d['n']} invoice lines" for d in lines]
        self.report('nothing billed twice', problems)
