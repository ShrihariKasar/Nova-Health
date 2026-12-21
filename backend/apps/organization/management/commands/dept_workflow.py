"""Department golden-path runner (plan §11, §15.3). Same rules as `opd_workflow`: drives the LIVE server over HTTP
with the real logins, one actor per step, and checks the database after every step. Rows are left in place for
inspection, so back up the database first and restore it afterwards.

    python manage.py dept_workflow --dept billing --level L2
    python manage.py dept_workflow --dept accounts --level L2
    python manage.py dept_workflow --dept lab --level L2
    python manage.py dept_workflow --dept pharmacy --level L2
    python manage.py dept_workflow --dept access --level L4      # L4 group 1: access matrix
"""
import time
from decimal import Decimal

from django.core.management.base import CommandError
from django.db.models import Count, F, Sum
from django.utils import timezone

from apps.opd.management.commands import opd_workflow as base

LOGINS = {
    **base.LOGINS,
    'billing_admin': 'billing.admin@northhospital.com',
    'finance_mgr': 'accounts.admin@northhospital.com',
    'cashier2': 'billing@northhospital.com',
    'hospital_admin': 'admin@northhospital.com',
    'accounts_exec': 'priya.nair@northhospital.com', 'accounts_sup': 'rahul.menon@northhospital.com',
    'accounts_mgr': 'kavita.shah@northhospital.com', 'finance_ctrl': 'anil.verma@northhospital.com',
    'cfo': 'meera.rao@northhospital.com', 'auditor': 'auditor@northhospital.com',
    'lab_admin': 'lab.admin@northhospital.com',
    'pharmacist2': 'arjun.varma@northhospital.com', 'inventory_mgr': 'rajesh.kumar@northhospital.com',
}
TEST_COUNTER = 'TEST-BL'
Fail = base.Fail


class Gap(Exception):
    """The step's own work passed, but it reached a known, recorded gap (a finding or an unbuilt feature)."""


class Command(base.Command):
    help = 'Run a department golden path against the live server and check the database.'

    def add_arguments(self, parser):
        parser.add_argument('--dept', required=True, choices=['billing', 'accounts', 'lab', 'pharmacy', 'access', 'concurrency', 'money', 'clinical'])
        parser.add_argument('--level', default='L2', choices=['L2', 'L4'])
        parser.add_argument('--base', default='http://127.0.0.1:8000/api/v1')  # not localhost: on Windows it tries IPv6 first, +2s per request

    def token(self, who):
        base.LOGINS.update(LOGINS)
        return super().token(who)

    def step(self, n, actor, action, fn):
        def run():
            try:
                return fn()
            except Gap as g:
                self.gaps.append((n, str(g)))
                return f'GAP — {g}'
        return super().step(n, actor, action, run)

    def pharmacy_shift(self, who, counter):
        """Rule E / F31: `who` works on a Billing shift at pharmacy cash counter `counter` (reuses an open one)."""
        from apps.billing.models import CounterShift
        if not CounterShift.objects.filter(cashier__email=LOGINS[who], status='OPEN', counter__station_location='PHARMACY').exists():
            self.api(who, 'POST', '/pharmacy/billing/shift-drawer/', {'action': 'open', 'counter_code': counter, 'opening_float': '1000'})

    def manual_charge(self, who, body):
        """F58: a counter charge with no department order: the cashier gives a reason, a supervisor approves it."""
        r = self.api(who, 'POST', '/billing/charges/', {**body, 'manual_reason': 'Test runner: service recorded at the counter'})
        if r.get('status') == 'AWAITING_APPROVAL':
            r = self.api('supervisor', 'POST', f"/billing/charges/manual/{r['id']}/decide/", {'action': 'APPROVE', 'note': 'Runner approval'})
        return r

    def handle(self, *args, **opts):
        self.gaps = []
        self.base, self._tokens, self.rows, self.ctx = opts['base'].rstrip('/'), {}, [], {}
        name = f"{opts['dept'].upper()} {opts['level']}"
        self.stdout.write(f"\n{name} — " + ("golden path" if opts["level"] == "L2" else "failure and abuse cases") + "\n")
        try:
            getattr(self, f"run_{opts['dept']}_{opts['level'].lower()}")()
        except Fail:
            self.stdout.write(self.style.ERROR(f"\n{name} FAILED"))
            raise CommandError('workflow failed')
        self.stdout.write(self.style.SUCCESS(f"\n{name} PASSED — all {len(self.rows)} steps")
                          + (f" · {len(self.gaps)} known gap(s): {', '.join(n for n, _ in self.gaps)}" if self.gaps else ''))

    # ------------------------------------------------------------------ billing
    def run_billing_l2(self):
        from apps.patients.models import Patient
        from apps.billing.models import (BillableChargeItem, CounterShift, Invoice, Payment, PatientDeposit,
                                         RefundRequest, SupervisorApprovalRequest)
        from apps.accounting.models import FinancialEvent
        c = self.ctx
        stamp = timezone.localtime().strftime('%H%M%S')
        c['start'] = timezone.now()

        def patient(tag):
            p = self.api('reception', 'POST', '/patients/', {
                'firstName': 'Bl', 'lastName': f'{tag}{stamp}', 'dateOfBirth': '1984-06-09', 'gender': 'FEMALE',
                'phoneNumber': f'96{stamp}{len(tag) % 10}0', 'allergies': [], 'chronicConditions': []})
            return Patient.objects.get(uhid=p['uhid'])

        def charge(pat, dept, name, price):
            r = self.manual_charge('cashier', {
                'patient': pat.uhid, 'department': dept, 'service_code': f'BL-{dept}', 'service_name': name, 'unit_price': str(price)})
            return BillableChargeItem.objects.get(id=r['id'])

        def collect(pat, charges, splits, **extra):
            return self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [str(ch.id) for ch in charges], 'encounter_type': 'OPD',
                'split_payments': splits, **extra})

        def posted(inv):
            evs = FinancialEvent.objects.filter(correlation_id=inv.invoice_number)
            self.expect(evs.exists() and not evs.exclude(status='posted').exists(),
                        f'{inv.invoice_number}: Accounts events {list(evs.values_list("event_type", "status"))}')
            for e in evs:
                lines = list(e.journal.lines.all())
                self.expect(sum(l.debit for l in lines) == sum(l.credit for l in lines), f'{e.event_type} journal unbalanced')
            return evs.count()

        def bl1():
            held = CounterShift.objects.filter(cashier__email=LOGINS['cashier'], status='OPEN').select_related('counter').first()
            counter = held.counter.code if held else TEST_COUNTER  # reuse a shift already open in the live data
            self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': counter, 'opening_float': '5000.00'})
            self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': counter, 'opening_float': '5000.00'})
            other = self.api('supervisor', 'POST', '/billing/shifts/open/', {'counter_code': counter, 'opening_float': '1000.00'},
                             expect=(400, 403))
            self.expect('already open' in other.get('error', ''), f"refused for the wrong reason: {other.get('error')}")
            open_here = CounterShift.objects.filter(counter__code=counter, status='OPEN')
            self.expect(open_here.count() == 1, f'{open_here.count()} open shifts on {counter} (re-open must not add one)')
            c['shift'] = open_here.first()
            self.expect(c['shift'].cashier.email == LOGINS['cashier'], 'shift owned by the wrong cashier')
            return f"{counter} open · re-open idempotent · a second person can't open it ({other.get('error', '')[:60]})"
        self.step('BL1', 'cashier', 'open shift with float', bl1)

        def bl2():
            pat = c['pat'] = patient('Split')
            chs = [charge(pat, 'OPD', 'Consultation', 500), charge(pat, 'LAB', 'CBC', 350), charge(pat, 'PHARMACY', 'Paracetamol strip', 150)]
            r = collect(pat, chs, [{'tender_mode': 'CASH', 'amount': '400'}, {'tender_mode': 'CARD', 'amount': '300', 'reference': f'CARD{stamp}'},
                                   {'tender_mode': 'UPI', 'amount': '300', 'reference': f'UPI{stamp}'}])
            inv = c['inv'] = Invoice.objects.get(id=r['invoice']['id'])
            self.expect(inv.status == 'PAID' and inv.balance == 0, f'{inv.invoice_number} {inv.status} balance {inv.balance}')
            pays = Payment.objects.filter(invoice=inv)
            self.expect(pays.count() == 3 and pays.aggregate(s=Sum('amount'))['s'] == Decimal('1000'), f'{pays.count()} payments')
            for ch in chs:
                ch.refresh_from_db()
                self.expect(ch.status != 'PENDING' and ch.invoice_id == inv.id, f'charge {ch.service_name} {ch.status}')
            n = posted(inv)
            return f"{inv.invoice_number} PAID 1000 (cash 400 · card 300 · UPI 300) · {n} Accounts events posted"
        self.step('BL2', 'cashier', 'bill OPD + lab + pharmacy, split tender', bl2)

        def bl3():
            pat = patient('Disc')
            ch1 = charge(pat, 'OPD', 'Consultation', 1000)
            r = collect(pat, [ch1], [{'tender_mode': 'CASH', 'amount': '960'}], discount_percent='4', discount_reason='Staff family')
            inv = Invoice.objects.get(id=r['invoice']['id'])
            self.expect(inv.discount == Decimal('40') and inv.status == 'PAID', f'within-limit discount {inv.discount} {inv.status}')
            ch2 = charge(pat, 'LAB', 'Lipid profile', 1000)
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [str(ch2.id)], 'discount_percent': '15', 'discount_reason': 'Hardship'}, expect=(400, 403))
            ch2.refresh_from_db()
            self.expect(ch2.status == 'PENDING', 'charge billed although the discount was above the cashier limit')
            req = self.api('cashier', 'POST', '/billing/approvals/', {'uhid': pat.uhid, 'bill_gross': '1000', 'discount_percent': '15',
                                                                      'reason': 'Hardship case'})
            self.api('cashier', 'POST', f"/billing/supervisor/approvals/{req['id']}/action/", {'action': 'APPROVE'}, expect=403)
            self.expect(SupervisorApprovalRequest.objects.get(id=req['id']).status == 'PENDING', 'request not waiting for the supervisor')
            self.api('supervisor', 'POST', f"/billing/supervisor/approvals/{req['id']}/action/", {'action': 'APPROVE'})
            r2 = collect(pat, [ch2], [{'tender_mode': 'CASH', 'amount': '850'}], discount_percent='15', discount_reason='Hardship',
                         approval_request_id=req['id'])
            inv2 = Invoice.objects.get(id=r2['invoice']['id'])
            self.expect(inv2.discount == Decimal('150') and inv2.status == 'PAID', f'approved discount {inv2.discount} {inv2.status}')
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [str(charge(pat, 'LAB', 'TSH', 1000).id)], 'discount_percent': '15',
                'discount_reason': 'reuse', 'approval_request_id': req['id']}, expect=(400, 403))
            return '4% applied by the cashier · 15% refused, approved by the supervisor, used once'
        self.step('BL3', 'cashier', 'discount within limit; above limit to supervisor', bl3)

        def bl4():
            pat = c['dep_pat'] = patient('Dep')
            d = self.api('cashier', 'POST', '/billing/deposits/', {'patient': pat.uhid, 'amount': '2000', 'tender_mode': 'CASH'})
            dep = PatientDeposit.objects.get(id=d['id'])
            self.expect(dep.available_balance == Decimal('2000'), f'deposit balance {dep.available_balance}')
            ch = charge(pat, 'OPD', 'Consultation', 1200)
            r = collect(pat, [ch], [{'tender_mode': 'DEPOSIT_DEDUCTION', 'amount': '1200'}])
            inv = Invoice.objects.get(id=r['invoice']['id'])
            dep.refresh_from_db()
            self.expect(inv.status == 'PAID', f'{inv.invoice_number} {inv.status}')
            self.expect((dep.utilized_amount, dep.available_balance) == (Decimal('1200'), Decimal('800')),
                        f'deposit used {dep.utilized_amount} left {dep.available_balance}')
            big = charge(pat, 'LAB', 'MRI contrast', 1000)
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [str(big.id)], 'split_payments': [{'tender_mode': 'DEPOSIT_DEDUCTION', 'amount': '1000'}]},
                expect=(400,))
            dep.refresh_from_db()
            self.expect(dep.available_balance == Decimal('800'), f'over-deduction moved the balance to {dep.available_balance}')
            return f"deposit 2000 → bill 1200 deducted → balance 800 · over-deduction refused"
        self.step('BL4', 'cashier', 'advance deposit, deduct from a later bill', bl4)

        def bl5():
            inv, pat = c['inv'], c['pat']
            cash = Payment.objects.filter(invoice=inv, tender_mode='CASH').first()
            self.api('cashier', 'POST', '/billing/refunds/request/', {'invoice_id': str(inv.id), 'amount': '1500', 'reason': 'Too much'},
                     expect=400)
            r = self.api('cashier', 'POST', '/billing/refunds/request/', {
                'invoice_id': str(inv.id), 'amount': '350', 'reason': 'Lab test not done', 'payment_id': str(cash.id)})
            ref = RefundRequest.objects.get(id=r['id'])
            self.api('cashier', 'POST', f'/billing/refunds/{ref.id}/disburse-cash/', {}, expect=(400, 403, 409))
            self.api('cashier', 'POST', f'/billing/supervisor/refunds/{ref.id}/action/', {'action': 'APPROVE'}, expect=403)
            self.api('supervisor', 'POST', f'/billing/supervisor/refunds/{ref.id}/action/', {'action': 'APPROVE'})
            ref.refresh_from_db()
            self.expect(ref.status == 'APPROVED', f'refund {ref.status} after approval (cash waits for the drawer)')
            self.api('cashier', 'POST', f'/billing/refunds/{ref.id}/disburse-cash/', {})
            ref.refresh_from_db()
            self.expect(ref.status == 'DISBURSED', f'refund {ref.status} after payout')
            ev = dict(FinancialEvent.objects.filter(correlation_id=ref.refund_number).values_list('event_type', 'status'))
            self.expect(ev.get('billing.refund.paid') == 'posted' and 'billing.refund.requested' in ev, f'refund Accounts events {ev}')
            paid = FinancialEvent.objects.get(correlation_id=ref.refund_number, event_type='billing.refund.paid')
            lines = list(paid.journal.lines.all())
            self.expect(sum(l.debit for l in lines) == sum(l.credit for l in lines) == ref.requested_amount, 'refund journal wrong')
            return f"{ref.refund_number}: over-refund refused · pay before approval refused · approved → paid from drawer · posted"
        self.step('BL5', 'cashier', 'refund request → supervisor → cash payout', bl5)

        def bl6():
            inv = c['inv']
            rc = self.api('cashier', 'GET', f'/billing/invoices/{inv.id}/receipt/')
            self.expect(rc, 'empty receipt')
            pat = patient('Void')
            ch = charge(pat, 'OPD', 'Consultation', 700)
            r = self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {'uhid': pat.uhid, 'charge_ids': [str(ch.id)]})
            unpaid = Invoice.objects.get(id=r['invoice']['id'])
            self.expect(unpaid.status == 'UNPAID', f'{unpaid.status}')
            self.api('cashier', 'POST', f'/billing/invoices/{unpaid.id}/void-request/', {'reason': ''}, expect=(400, 422))
            self.api('cashier', 'POST', f'/billing/invoices/{inv.id}/void-request/', {'reason': 'paid one'}, expect=(400, 409, 422))
            req = self.api('cashier', 'POST', f'/billing/invoices/{unpaid.id}/void-request/', {'reason': 'Wrong patient selected'})
            self.api('cashier', 'POST', f"/billing/supervisor/approvals/{req['id']}/action/", {'action': 'APPROVE'}, expect=403)
            self.api('supervisor', 'POST', f"/billing/supervisor/approvals/{req['id']}/action/", {'action': 'APPROVE'})
            unpaid.refresh_from_db()
            ch.refresh_from_db()
            self.expect(unpaid.status == 'CANCELLED', f'voided invoice {unpaid.status}')
            self.expect(ch.status == 'PENDING' and ch.invoice_id is None, f'charge {ch.status} after void')
            return f"receipt reprinted · {unpaid.invoice_number} void needs reason + supervisor → cancelled, charge back in queue · paid invoice can't be voided"
        self.step('BL6', 'cashier', 'reprint receipt; void an invoice', bl6)

        def bl9():
            from apps.billing.models import InvoiceItem, TariffChangeRequest, TariffMaster
            code = 'HEM-CBC-01'
            tariff = TariffMaster.objects.get(code=code)
            old_price = tariff.base_price
            old_items = dict(InvoiceItem.objects.filter(service_code=code).values_list('id', 'unit_price'))
            new_price = (old_price * Decimal('1.08')).quantize(Decimal('1'))
            today = timezone.localdate().isoformat()
            r = self.api('lab_tech', 'POST', '/billing/tariffs/change-requests/', {
                'service_code': code, 'proposed_price': str(new_price), 'effective_from': today,
                'justification': 'Reagent cost increase from the new supplier contract'})
            req = TariffChangeRequest.objects.get(id=r['id'])
            self.api('lab_tech', 'POST', f'/billing/tariffs/change-requests/{req.id}/decide/', {'action': 'APPROVE'}, expect=403)
            tariff.refresh_from_db()
            self.expect(tariff.base_price == old_price, 'price changed before approval')
            self.api('billing_admin', 'POST', f'/billing/tariffs/change-requests/{req.id}/decide/', {'action': 'APPROVE', 'note': 'Approved per contract'})
            tariff.refresh_from_db()
            self.expect(tariff.base_price == new_price, f'tariff {tariff.base_price} after approval, expected {new_price}')
            now_items = dict(InvoiceItem.objects.filter(id__in=old_items).values_list('id', 'unit_price'))
            self.expect(now_items == old_items, 'old invoice lines changed with the tariff')
            own = self.api('billing_admin', 'POST', '/billing/tariffs/change-requests/', {
                'service_code': code, 'proposed_price': str(old_price), 'effective_from': today,
                'justification': 'Revert to the earlier contract price'})
            self.api('billing_admin', 'POST', f"/billing/tariffs/change-requests/{own['id']}/decide/", {'action': 'APPROVE', 'note': 'self'}, expect=403)
            self.api('billing_admin', 'POST', f"/billing/tariffs/change-requests/{own['id']}/decide/",
                     {'action': 'REJECT', 'note': 'Proposer may not decide'}, expect=403)
            self.api('hospital_admin', 'POST', f"/billing/tariffs/change-requests/{own['id']}/decide/",
                     {'action': 'REJECT', 'note': 'Keep the new contract price'})
            self.expect(TariffChangeRequest.objects.get(id=own['id']).status == 'REJECTED', 'another admin could not decide it')
            return (f"{code} {old_price} → {new_price}: lab proposes, billing admin approves · {len(old_items)} old invoice lines unchanged "
                    f"· proposer can't decide their own, another admin can")
        self.step('BL9', 'billing_admin', 'tariff change → approval → takes effect', bl9)

        def bl10():
            from apps.billing.models import CorporateAccount, TPAClaimRecord
            pat = patient('Tpa')
            payer = CorporateAccount.objects.filter(code='star').first() or CorporateAccount.objects.filter(account_type='TPA_INSURANCE').first()
            self.expect(payer, 'no insurance payer in the master data')
            r = self.api('cashier', 'POST', '/billing/insurance/claims/', {
                'patient': str(pat.id), 'corporate_account': str(payer.id), 'policy_number': f'POL{stamp}',
                'tpa_member_id': f'MEM{stamp}', 'requested_amount': '50000', 'source': 'OPD'})
            claim = TPAClaimRecord.objects.get(id=r['id'])
            self.api('cashier', 'POST', f'/billing/insurance/claims/{claim.id}/settle/', {'settled_amount': '1', 'reference': 'X'}, expect=400)
            self.api('cashier', 'PATCH', f'/billing/insurance/claims/{claim.id}/pre-auth/', {
                'status': 'APPROVED', 'approved_amount': '45000', 'gop_letter_number': f'GOP{stamp}'})
            self.api('cashier', 'POST', f'/billing/insurance/claims/{claim.id}/dossier/', {})
            claim.refresh_from_db()
            self.expect(claim.claim_status == 'CLAIM_FILED', f'claim {claim.claim_status} after the dossier')
            self.api('cashier', 'POST', f'/billing/insurance/claims/{claim.id}/settle/', {'settled_amount': '46000', 'reference': f'UTR{stamp}'}, expect=400)
            self.api('cashier', 'POST', f'/billing/insurance/claims/{claim.id}/settle/', {'settled_amount': '42000', 'reference': f'UTR{stamp}'},
                     expect=400)  # F18: the 3000 shortfall needs a decision
            self.api('cashier', 'POST', f'/billing/insurance/claims/{claim.id}/settle/', {
                'settled_amount': '42000', 'reference': f'UTR{stamp}', 'shortfall_to': 'write_off'})
            claim.refresh_from_db()
            self.expect((claim.claim_status, claim.settled_amount, claim.deduction_amount) == ('SETTLED', Decimal('42000'), Decimal('3000')),
                        f'{claim.claim_status} settled {claim.settled_amount} deduction {claim.deduction_amount}')
            ev = FinancialEvent.objects.filter(correlation_id=claim.claim_number, event_type='insurance.settlement.received').first()
            self.expect(ev and ev.status == 'posted', f'settlement event {ev and ev.status}')
            from apps.accounting.models import WriteOffRequest
            wo = WriteOffRequest.objects.filter(amount=Decimal('3000'), reason__icontains=claim.claim_number).first()
            self.expect(wo and wo.status == 'pending' and not wo.journal_id, 'shortfall written off before approval')
            return (f'{claim.claim_number}: pre-auth 50000 → GOP 45000 → filed → settled 42000 · shortfall 3000 needed a decision → '
                    f'write-off {wo.reference_no} waiting for Accounts approval (nothing expensed yet) · settlement posted to Accounts (F18)')
        self.step('BL10', 'cashier', 'insurance pre-auth, claim, settlement, short payment', bl10)

        def bl11():
            from apps.ipd.models import InpatientAdmission
            from apps.billing.models import IPDRunningLedger, InvoiceItem
            adm = (InpatientAdmission.objects.filter(status='ADMITTED').exclude(discharge_clearance__final_invoice__isnull=False)
                   .order_by('admission_date').first())
            self.expect(adm, 'no admitted patient without a final bill')
            for desc, amt in (('Bed charges · 2 days', '4000'), ('Dressing set', '650')):
                self.api('cashier', 'POST', f'/billing/ipd/admissions/{adm.id}/ledger/add/', {'item_type': 'OT_PROCEDURE', 'description': desc, 'amount': amt})
            bill = self.api('cashier', 'GET', f'/billing/ipd/admissions/{adm.id}/running-bill/')
            entries = list(IPDRunningLedger.objects.filter(admission=adm, is_interim_billed=False))
            pending = list(BillableChargeItem.objects.filter(patient=adm.patient, status='PENDING'))
            self.api('cashier', 'POST', '/billing/ipd/interim-demand/', {'admission': str(adm.id), 'demanded_amount': '2000', 'notes': 'Interim'})
            res = self.api('cashier', 'POST', '/billing/ipd/final-bill/consolidate/', {'admission': str(adm.id)})
            inv = Invoice.objects.filter(patient=adm.patient, category='IPD').order_by('-created_at').first()
            self.expect(inv, 'no final IPD invoice')
            items = InvoiceItem.objects.filter(invoice=inv)
            self.expect(items.count() == len(entries) + len(pending), f'{items.count()} invoice lines for {len(entries)} ledger + {len(pending)} dept charges')
            gross = sum((e.amount for e in entries), Decimal('0')) + sum((p.total_amount for p in pending), Decimal('0'))
            self.expect(inv.subtotal == gross, f'final bill {inv.subtotal} != charges {gross}')
            self.expect(not IPDRunningLedger.objects.filter(admission=adm, is_interim_billed=False).exists(), 'a ledger line left unbilled')
            self.api('cashier', 'POST', '/billing/ipd/final-bill/consolidate/', {'admission': str(adm.id)}, expect=400)
            self.expect(Invoice.objects.filter(patient=adm.patient, category='IPD', created_at__gte=c['start']).count() == 1, 'second final bill')
            return (f"{adm.admission_number}: running bill opens · interim demand · "
                    f"final {inv.invoice_number} = {len(entries)} ledger + {len(pending)} dept lines, each once · second consolidation refused")
        self.step('BL11', 'cashier', 'IPD running bill, interim demand, final bill', bl11)

        def bl12():
            day = timezone.localdate().isoformat()
            rep = self.api('finance_mgr', 'GET', f'/billing/reports/daily-collections/?from={day}&to={day}')
            pays = Payment.objects.filter(payment_date__date=timezone.localdate()).exclude(tender_mode='DEPOSIT_DEDUCTION')
            deps = PatientDeposit.objects.filter(created_at__date=timezone.localdate())
            want = (pays.aggregate(s=Sum('amount'))['s'] or 0) + (deps.aggregate(s=Sum('deposit_amount'))['s'] or 0)
            self.expect(Decimal(str(rep['gross_collected'])) == want, f"report gross {rep['gross_collected']} != rows {want}")
            tenders = sum(Decimal(str(t['amount'])) for t in rep['tenders']).quantize(Decimal('0.01'))   # each row exact, no float drift
            self.expect(tenders == Decimal(str(want)).quantize(Decimal('0.01')), f'tender rows {tenders} do not add up to the total {want}')
            self.api('finance_mgr', 'GET', '/billing/reports/aging-ar/')
            scan = self.api('billing_admin', 'POST', '/billing/integrity/leakages/scan/', {})
            self.api('cashier', 'POST', '/billing/integrity/leakages/scan/', {}, expect=403)
            self.api('finance_mgr', 'POST', '/billing/integrity/leakages/scan/', {}, expect=403)
            return (f"collections {rep['gross_collected']} = {pays.count()} payments + {deps.count()} deposits · aging opens · "
                    f"leakage scan ran ({scan.get('new_alerts', scan.get('count', '?'))} new) · cashier and finance (read-only) can't scan")
        self.step('BL12', 'finance_mgr', 'collections, outstanding, leakage check', bl12)

        def bl8():
            q = self.api('supervisor', 'GET', '/billing/supervisor/approvals/')
            mine = SupervisorApprovalRequest.objects.filter(requested_by__email=LOGINS['cashier'], created_at__gte=c['start'])
            self.expect(mine.exclude(status='PENDING').count() == mine.count(), 'a request from this run is still pending')
            self.api('cashier', 'GET', '/billing/supervisor/approvals/', expect=403)
            return f"queue opens · {mine.count()} requests from this run decided · cashier refused"
        self.step('BL8', 'supervisor', 'approval queue', bl8)

        def bl7():
            from apps.billing.services import CounterShiftControlService
            shift = c['shift']
            reg = CounterShiftControlService.compute_register(shift)
            pays = Payment.objects.filter(shift=shift).exclude(tender_mode='DEPOSIT_DEDUCTION')
            self.api('cashier', 'POST', '/billing/shifts/close', {'shift_id': str(shift.id), 'physical_cash_count': str(reg['expected_cash'])})
            self.api('cashier', 'POST', f'/billing/shifts/{shift.id}/supervisor-signoff', {'action': 'SIGN_OFF'}, expect=(400, 403))
            self.api('supervisor', 'POST', f'/billing/shifts/{shift.id}/supervisor-signoff', {'action': 'SIGN_OFF'})
            shift.refresh_from_db()
            self.expect(shift.variance_status == 'GREEN_MATCH', f'variance {shift.variance_status}')
            self.expect(shift.status not in ('OPEN', 'PENDING_APPROVAL'), f'shift {shift.status}')
            return f"cash {reg['expected_cash']} counted · {pays.count()} payments · four-eyes sign-off · shift {shift.status.lower()}"
        self.step('BL7', 'cashier', 'close shift; supervisor signs off', bl7)

    # ------------------------------------------------------------------ accounts
    def run_accounts_l2(self):
        import io
        from datetime import date, timedelta
        from django.core.management import call_command
        from apps.patients.models import Patient
        from apps.billing.models import CounterShift, Invoice, Payment, RefundRequest
        from apps.accounting.models import (ApprovalRequest, BankAccount, BankTransaction, FinancialEvent, Journal,
                                            JournalLine, PeriodLock, Receivable, ReconciliationMatch, Refund, VendorBill,
                                            VendorMirror)
        c = self.ctx
        stamp = timezone.localtime().strftime('%H%M%S')
        c['start'] = timezone.now()
        today = timezone.localdate()

        def journal(who, amount, dr='5200', cr='5300', on=None, desc='Manual adjustment'):  # an expense reclass: test journals never move cash
            r = self.api(who, 'POST', '/accounts/journals/', {
                'journal_date': (on or today).isoformat(), 'description': f'{desc} {stamp}', 'entry_type': 'revenue_adjustment',
                'lines': [{'account_id': dr, 'debit': str(amount), 'credit': '0', 'narration': desc},
                          {'account_id': cr, 'debit': '0', 'credit': str(amount), 'narration': desc}]})
            return Journal.objects.get(id=r['id'])

        def submit(who, j, expect=(200, 201)):
            j.refresh_from_db()
            r = self.api(who, 'POST', f'/accounts/journals/{j.id}/submit/', {'version': j.version}, expect=expect)
            return ApprovalRequest.objects.filter(id=r.get('approval_request_id')).first()

        def decide(who, req, decision, expect=(200, 201), comment='Checked against the support', **extra):
            req.refresh_from_db()
            return self.api(who, 'POST', f'/accounts/approval-requests/{req.id}/decision/',
                            {'decision': decision, 'comment': comment, 'version': req.version, **extra}, expect=expect)

        def balanced(j):
            lines = list(JournalLine.objects.filter(journal=j))
            return bool(lines) and sum(l.debit for l in lines) == sum(l.credit for l in lines)

        def ac1():
            held = CounterShift.objects.filter(cashier__email=LOGINS['cashier'], status='OPEN').select_related('counter').first()
            self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': held.counter.code if held else TEST_COUNTER, 'opening_float': '5000.00'})
            p = self.api('reception', 'POST', '/patients/', {'firstName': 'Ac', 'lastName': f'Inbox{stamp}', 'dateOfBirth': '1975-03-03',
                                                            'gender': 'MALE', 'phoneNumber': f'95{stamp}10'})
            pat = c['pat'] = Patient.objects.get(uhid=p['uhid'])
            ch = self.manual_charge('cashier', {'patient': pat.uhid, 'department': 'LAB', 'service_name': 'LFT', 'unit_price': '800'})
            r = self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [ch['id']], 'split_payments': [{'tender_mode': 'CASH', 'amount': '800'}]})
            inv = c['inv'] = Invoice.objects.get(id=r['invoice']['id'])
            evs = FinancialEvent.objects.filter(correlation_id=inv.invoice_number)
            self.expect(evs.count() == 2 and not evs.exclude(status='posted').exists(), f'events {list(evs.values_list("event_type", "status"))}')
            self.expect(all(balanced(e.journal) for e in evs), 'an event journal is unbalanced')
            inbox = self.api('accounts_exec', 'GET', '/accounts/events/')
            self.api('accounts_exec', 'POST', '/accounts/events/', {'event_type': 'billing.payment.collected', 'amount': '1'}, expect=(403, 405))
            call_command('accounts_backfill_billing', stdout=io.StringIO())
            self.expect(FinancialEvent.objects.filter(correlation_id=inv.invoice_number).count() == 2, 'backfill re-posted the invoice')
            n = len(inbox) if isinstance(inbox, list) else inbox.get('count', '?')
            return f"{inv.invoice_number}: invoice + receipt posted, balanced · inbox opens ({n}), read-only · backfill replay posts nothing twice"
        self.step('AC1', 'accounts_exec', 'Billing events → inbox → posted; duplicates ignored', ac1)

        def ac2():
            bad = self.api('accounts_exec', 'POST', '/accounts/journals/', {
                'journal_date': today.isoformat(), 'description': f'Unbalanced {stamp}',
                'lines': [{'account_id': '5200', 'debit': '100', 'credit': '0'}, {'account_id': '1010', 'debit': '0', 'credit': '90'}]},
                expect=(201, 400, 422))
            if bad.get('id'):
                submit('accounts_exec', Journal.objects.get(id=bad['id']), expect=(400, 422))
            j = c['j'] = journal('accounts_exec', 1500)
            req = submit('accounts_exec', j)
            self.expect(req and Journal.objects.get(id=j.id).status != 'posted', 'journal posted before approval')
            decide('accounts_exec', req, 'approve', expect=403)
            decide('accounts_sup', req, 'approve')
            j.refresh_from_db()
            self.expect(j.status == 'posted' and balanced(j), f'journal {j.status} after approval')
            return f"unbalanced refused · {j.reference_no} 1,500 submitted → maker refused → supervisor approved → posted, balanced"
        self.step('AC2', 'accounts_exec', 'manual journal → supervisor → posted', ac2)

        def ac3():
            from apps.pharmacy.models import PharmacyGoodsReceipt
            vendor = VendorMirror.objects.filter(bank_change_pending=False).first()
            self.expect(vendor, 'no vendor in the master data')
            # F21: bills are matched against a real Pharmacy PO and goods receipt (Pharmacy L2 PH7 creates them)
            grn = (PharmacyGoodsReceipt.objects.filter(purchase_order__isnull=False, lines__isnull=False)
                   .select_related('purchase_order').prefetch_related('lines__medicine').order_by('-received_at').first())
            self.expect(grn, 'no goods receipt against a purchase order to bill (run Pharmacy L2 first)')
            line = grn.lines.first()
            po_item = grn.purchase_order.items.get(medicine=line.medicine)
            rate, got = po_item.agreed_unit_price, line.received_quantity
            off = int(stamp)  # unique amounts per run, so earlier runs never look like duplicates

            def bill(tag, po, grns, qty, r=rate):
                r_ = self.api('accounts_exec', 'POST', '/accounts/vendor-bills/', {
                    'vendor_id': str(vendor.id), 'invoice_no': f'{tag}-{stamp}', 'invoice_date': today.isoformat(),
                    'po_no': po, 'grn_nos': grns, 'taxable_amount': str(Decimal(qty) * r), 'cgst': '0', 'sgst': '0',
                    'items': [{'item_code': line.medicine.item_code, 'description': line.medicine.name, 'qty': qty, 'rate': str(r)}]})
                return VendorBill.objects.get(id=r_['id'])

            q = 1 + off % max(got, 1)
            good = bill('VB-OK', grn.purchase_order.po_number, [grn.grn_number], q)
            self.expect(good.three_way_match.result == 'matched', f'matched bill {good.three_way_match.result}')
            self.api('accounts_exec', 'POST', f'/accounts/vendor-bills/{good.id}/submit/', {'version': good.version})
            req = ApprovalRequest.objects.get(document_id=good.id)
            decide('accounts_exec', req, 'approve', expect=403)
            decide('accounts_sup', req, 'approve')
            good.refresh_from_db()
            notes = [f"{good.reference_no}: {q} × {line.medicine.name} against {grn.purchase_order.po_number} / {grn.grn_number} matched → "
                     f"maker refused → supervisor approved ({good.status})"]

            over = bill('VB-OVER', grn.purchase_order.po_number, [grn.grn_number], got + 5)
            m = over.three_way_match
            self.expect(m.result == 'qty_variance', f'over-billing not detected: {m.result}')
            self.api('accounts_exec', 'POST', f'/accounts/vendor-bills/{over.id}/submit/', {'version': over.version})
            breq = ApprovalRequest.objects.get(document_id=over.id)
            code = self.api_raw('accounts_sup', 'POST', f'/accounts/approval-requests/{breq.id}/decision/', {
                'decision': 'approve', 'comment': 'risk seen', 'version': breq.version,
                'acknowledgements': ['three_way_mismatch', 'missing_documents', 'duplicate_risk']})[0]
            self.expect(code == 409, f'supervisor approved an over-billed bill ({code})')
            breq.refresh_from_db()
            ok = self.api_raw('finance_ctrl', 'POST', f'/accounts/approval-requests/{breq.id}/decision/', {
                'decision': 'approve', 'comment': 'Balance quantity confirmed by stores; approve the variance', 'version': breq.version,
                'acknowledgements': ['three_way_mismatch', 'missing_documents', 'duplicate_risk']})[0]
            over.refresh_from_db()
            self.expect(ok == 200 and over.three_way_match.details.get('variance_approved'), f'controller variance approval {ok}')
            notes.append(f"{over.reference_no}: billed {got + 5}, received {got} → qty variance ₹{m.variance_amount:,.0f} → "
                         f"supervisor refused even with the risk acknowledged → Finance Controller approved the variance with a reason (F21)")

            third = bill('VB-DESK', f'PO3-{stamp}', [f'GRN3-{stamp}'], 1)
            self.api('accounts_exec', 'POST', f'/accounts/vendor-bills/{third.id}/decision/', {'decision': 'approve', 'comment': 'desk'}, expect=403)
            self.api('accounts_mgr', 'POST', f'/accounts/vendor-bills/{third.id}/decision/', {'decision': 'approve', 'comment': 'desk'}, expect=409)
            third.refresh_from_db()
            self.expect(third.status == 'draft', f'desk decision changed a draft bill to {third.status}')
            notes.append("payables desk: maker refused, a draft can't be decided (F22 fixed)")
            return ' · '.join(notes)
        self.step('AC3', 'accounts_exec', 'vendor bill three-way match → approval', ac3)

        def ac4():
            bank = BankAccount.objects.filter(frozen=False).first()
            pay = Payment.objects.filter(invoice=c['inv']).first()
            from apps.accounting.models import Receipt
            rec = Receipt.objects.get(receipt_no=pay.payment_number)
            d = today.strftime('%d-%m-%Y')
            csv_ = '\n'.join(['date,reference,narration,debit,credit',
                              f"{d},NEFT{stamp},NEFT {c['inv'].invoice_number} {rec.receipt_no},,{pay.amount}",
                              f"{d},UNK{stamp},UNKNOWN CREDIT {stamp},,4321.00",
                              f"{d},CHG{stamp},BANK CHARGES {stamp},118.00,"]) + '\n'
            closing = Decimal('1000.00') + pay.amount + Decimal('4321.00') - Decimal('118.00')
            body = {'bank_account_id': str(bank.id), 'csv': csv_, 'file_name': f'stmt-{stamp}.csv', 'period_from': today.isoformat(),
                    'period_to': today.isoformat(), 'opening_balance': '1000.00', 'closing_balance': str(closing)}
            bad = self.api_raw('accounts_exec', 'POST', '/accounts/bank-statements/import', {**body, 'closing_balance': str(closing + 1)})[0]
            self.expect(bad == 422, f'a statement whose totals do not tie was accepted ({bad})')
            r = self.api('accounts_exec', 'POST', '/accounts/bank-statements/import', body)
            self.expect((r['lines_imported'], r['auto_proposed'], r['unmatched']) == (3, 1, 2), f'import result {r}')
            again = self.api_raw('accounts_exec', 'POST', '/accounts/bank-statements/import', body)[0]
            self.expect(again == 409, f'the same statement imported twice ({again})')
            line = BankTransaction.objects.get(bank_reference=f'NEFT{stamp}')
            m = ReconciliationMatch.objects.get(bank_transaction=line, method='auto')
            self.expect((m.matched_id, m.status) == (rec.receipt_no, 'proposed'), f'auto-match {m.matched_id} {m.status}')
            self.api('accounts_exec', 'POST', f"/accounts/reconciliation/matches/{m.id}/decision/", {'decision': 'approve'}, expect=403)
            self.api('accounts_sup', 'POST', f"/accounts/reconciliation/matches/{m.id}/decision/", {'decision': 'approve'})
            m.refresh_from_db()
            self.expect(m.status == 'confirmed', 'match not confirmed')
            unk = BankTransaction.objects.get(bank_reference=f'UNK{stamp}')
            twice = self.api_raw('accounts_exec', 'POST', '/accounts/reconciliation/matches/', {
                'bank_transaction_id': str(unk.id), 'matched_type': 'receipt', 'matched_id': rec.receipt_no})[0]
            self.expect(twice in (409, 422), f'one receipt matched to a second line ({twice})')
            unk.refresh_from_db()
            self.expect(unk.match_status == 'unmatched', f'unknown line {unk.match_status}')
            return (f"import refused when totals don't tie · 3 lines imported · {rec.receipt_no} auto-proposed (named in the narration) → "
                    f"importer refused, supervisor confirmed · same file again refused (409) · receipt can't match a second line · "
                    f"unknown credit and bank charges left as exceptions · statement vs ledger difference "
                    f"{r['difference_to_ledger']} reported")
        self.step('AC4', 'accounts_exec', 'bank statement → auto/manual match → exceptions', ac4)

        def ac5():
            rows = Receivable.objects.exclude(status__in=['settled', 'written_off'])
            real = sum((r.outstanding_amount for r in rows), Decimal('0'))
            groups = self.api('accounts_mgr', 'GET', '/accounts/receivables/summary/?group_by=aging')
            groups = groups.get('groups', groups) if isinstance(groups, dict) else groups
            shown = sum(Decimal(str(g['amt'])) for g in groups)
            rec = rows.first()
            if rec:
                self.api('accounts_exec', 'POST', f'/accounts/receivables/{rec.id}/followups/', {
                    'channel': 'phone', 'contact_person': 'TPA desk', 'outcome': 'promised', 'notes': 'Will pay by Friday',
                    'next_action_on': (today + timedelta(days=3)).isoformat()})
            if abs(shown - real) > 1:
                raise Gap(f"follow-up note saved · ageing screen shows {shown:,.0f} but open receivables in the ledger total {real:,.0f}: "
                          'the summary is built from a fixed demo list, not from receivables (F24)')
            return f'ageing total {shown:,.0f} = ledger · follow-up saved'
        self.step('AC5', 'accounts_mgr', 'receivables follow-up, ageing buckets', ac5)

        def ac6():
            j = journal('accounts_exec', 60000, desc='Above supervisor limit')
            req = submit('accounts_exec', j)
            ack = {'acknowledgements': req.risk_flags}  # over 50,000 with no document attached is flagged
            r = decide('accounts_sup', req, 'approve', expect=(400, 403, 422), **ack)
            self.expect('limit' in str(r).lower(), f'supervisor refused for another reason: {r}')
            decide('accounts_sup', req, 'forward', comment='Above my limit, to the manager', **ack)
            decide('accounts_mgr', req, 'approve', **ack)
            j.refresh_from_db()
            self.expect(j.status == 'posted', f'60,000 journal {j.status} after the manager approved')
            notes = [f'{j.reference_no} 60,000: supervisor refused above 50,000 → forwarded → manager approved → posted']

            # AC6 timer: an approval left waiting past the supervisor's time limit escalates to the manager by itself, once
            from django.core.management import call_command
            from io import StringIO
            from apps.accounting.models import AccountTask, ApprovalStep, Escalation
            late = journal('accounts_exec', 4000, desc='Left waiting')
            lreq = submit('accounts_exec', late)
            self.expect(lreq.due_at is not None, 'no time limit set on submission')
            limit_h = (lreq.due_at - lreq.submitted_at).total_seconds() / 3600
            ApprovalRequest.objects.filter(id=lreq.id).update(due_at=timezone.now() - timedelta(hours=1))  # the limit has run out
            v0 = lreq.version
            out = StringIO()
            call_command('run_approval_escalation', stdout=out)
            lreq.refresh_from_db()
            self.expect((lreq.status, lreq.current_level) == ('escalated', 'manager'),
                        f'overdue approval {lreq.status} at {lreq.current_level}: {out.getvalue()[-300:]}')
            esc = Escalation.objects.filter(entity_id=lreq.document_id, reason='sla_breach')
            step = ApprovalStep.objects.filter(approval_request=lreq, decision='escalate').first()
            tasks = AccountTask.objects.filter(entity_id=str(lreq.id), assignee__role='ACCOUNTS_MANAGER').count()
            self.expect(esc.count() == 1 and step and tasks, f'escalation {esc.count()}, step {step}, manager tasks {tasks}')
            call_command('run_approval_escalation', stdout=StringIO())  # the next hourly run
            self.expect(esc.count() == 1 and ApprovalStep.objects.filter(approval_request=lreq, decision='escalate').count() == 1,
                        'a second timer run escalated it again')
            code = self.api_raw('accounts_sup', 'POST', f'/accounts/approval-requests/{lreq.id}/decision/',
                                {'decision': 'approve', 'comment': 'late', 'version': v0, 'acknowledgements': lreq.risk_flags})[0]
            self.expect(code == 409, f"supervisor's stale screen decided an escalated approval ({code})")
            decide('accounts_mgr', lreq, 'approve', acknowledgements=lreq.risk_flags)
            late.refresh_from_db()
            self.expect(late.status == 'posted', f'escalated journal {late.status} after the manager approved')
            notes.append(f'{late.reference_no}: {limit_h:.0f}h supervisor limit ran out → timer escalated it to the manager '
                         f'({esc.first().reference_no}, manager notified) · a second run did nothing · the stale supervisor decision refused '
                         f'({code}) · manager approved → posted')
            return ' · '.join(notes)
        self.step('AC6', 'accounts_sup', 'approval tiers; overdue escalation to the manager', ac6)

        def ac7():
            r = self.api('cashier', 'POST', '/billing/refunds/request/', {'invoice_id': str(c['inv'].id), 'amount': '200', 'reason': 'Test cancelled'})
            self.api('supervisor', 'POST', f"/billing/supervisor/refunds/{r['id']}/action/", {'action': 'APPROVE'})
            self.api('cashier', 'POST', f"/billing/refunds/{r['id']}/disburse-cash/", {})
            ref = RefundRequest.objects.get(id=r['id'])
            acc = Refund.objects.filter(source_bill_no=ref.refund_number).first()
            self.expect(acc, 'refund never reached Accounts')
            self.expect(acc.status == 'paid', f'Accounts refund {acc.status}')
            # F25: within the Accounts limit the supervisor's approval stands, so Accounts records it with no approval step
            self.expect(acc.approval_request is None, f'Accounts opened an approval for a refund within its limit ({acc.approval_request})')
            return (f"{ref.refund_number} ₹200: supervisor approved → cashier paid (F6) → Accounts recorded it, no extra approval "
                    "(within the ₹10,000 Accounts limit, F25); larger refunds wait for Accounts (unit-tested)")
        self.step('AC7', 'accounts_mgr', 'refund approval from Billing', ac7)

        def ac8():
            day = today.isoformat()
            submit('accounts_exec', journal('accounts_exec', 700, desc='Pending at close'))
            self.api('accounts_mgr', 'GET', f'/accounts/close/daily/{day}')
            run = self.api('accounts_mgr', 'POST', f'/accounts/close/daily/{day}/run', {}, expect=(200, 201, 422))
            err = run.get('error') or {}
            self.expect(err.get('code') == 'BLOCKED_BY_DEPENDENCY', f'day close ran with an approval pending: {str(run)[:300]}')
            self.expect(self.api_raw('accounts_mgr', 'POST', f'/accounts/close/daily/{day}/lock', {})[0] != 200, 'day locked while blocked')
            return f"day close blocked ({'; '.join(err.get('details', []))[:200]}) · lock refused while blocked"
        self.step('AC8', 'accounts_mgr', 'daily close: blockers, checklist, lock', ac8)

        def ac9():
            code, body = self.api_raw('accounts_exec', 'POST', '/accounts/journals/', {
                'journal_date': date(2026, 9, 15).isoformat(), 'description': f'Into locked period {stamp}',
                'lines': [{'account_id': '5200', 'debit': '100', 'credit': '0'}, {'account_id': '1010', 'debit': '0', 'credit': '100'}]})
            if code in (200, 201):
                submit('accounts_exec', Journal.objects.get(id=body['id']), expect=(400, 409, 422, 423))
            self.api('finance_ctrl', 'GET', '/accounts/gst/batches/')
            self.api('finance_ctrl', 'GET', f'/accounts/close/monthly/{today:%Y-%m}/readiness')
            self.api('accounts_mgr', 'POST', '/accounts/periods/2026-12/lock', {}, expect=403)
            self.api('finance_ctrl', 'POST', '/accounts/periods/2027-03/lock', {}, expect=422)
            p = PeriodLock.objects.filter(period_key='2027-03').first()
            self.expect(p.status != 'locked', '2027-03 locked without an approved close')
            return ("posting into locked 2026-09 refused · GST batches and month-end readiness open · manager can't lock · "
                    "Controller can't lock a period whose close isn't approved (F26 fixed)")
        self.step('AC9', 'finance_ctrl', 'month-end, period lock, GST', ac9)

        def ac10():
            self.api('cfo', 'GET', '/accounts/cfo/dashboard/')
            self.api('cfo', 'GET', '/accounts/cfo/pl/')
            self.api('cfo', 'GET', '/accounts/cfo/cash-flow/')
            tb = JournalLine.objects.filter(journal__status='posted').aggregate(d=Sum('debit'), c=Sum('credit'))
            self.expect(tb['d'] == tb['c'], f"trial balance off: debit {tb['d']} credit {tb['c']}")
            self.api('accounts_mgr', 'GET', '/accounts/cfo/pl/', expect=403)
            # F24: what the CFO sees equals the ledger
            month_start = today.replace(day=1)
            inc = JournalLine.objects.filter(journal__status='posted', account__code__startswith='4',
                                             journal__journal_date__gte=month_start).aggregate(d=Sum('debit'), c=Sum('credit'))
            ledger_rev = ((inc['c'] or 0) - (inc['d'] or 0)) / Decimal('10000000')
            cash = JournalLine.objects.filter(journal__status='posted', account__code__in=['1000', '1010', '1020']).aggregate(d=Sum('debit'), c=Sum('credit'))
            ledger_cash = ((cash['d'] or 0) - (cash['c'] or 0)) / Decimal('10000000')
            pl = self.api('cfo', 'GET', '/accounts/cfo/pl/?period=Month')
            pl_rev = Decimal(str(next(l['current'] for l in pl['lines'] if l['label'] == 'Revenue')))
            dash = self.api('cfo', 'GET', '/accounts/cfo/dashboard/')
            trend_rev = Decimal(str(dash['revenue_trend'][-1]['revenue']))
            bs = self.api('cfo', 'GET', '/accounts/cfo/balance-sheet/')
            bs_cash = Decimal(str(next(a['amount'] for a in bs['assets'] if a['name'] == 'Cash & bank')))
            tol = Decimal('0.0001')
            self.expect(abs(pl_rev - ledger_rev) <= tol and abs(trend_rev - ledger_rev) <= tol,
                        f'revenue: P&L {pl_rev} / dashboard {trend_rev} vs ledger {ledger_rev:.4f} Cr')
            self.expect(abs(bs_cash - ledger_cash) <= tol, f'cash: balance sheet {bs_cash} vs ledger {ledger_cash:.4f} Cr')
            return (f"manager refused · trial balance {tb['d']:,.0f} each side · this month's revenue ₹ {ledger_rev * 10000000:,.0f} "
                    f"and cash ₹ {ledger_cash * 10000000:,.0f} equal the ledger on the P&L, dashboard and balance sheet (F24)")
        self.step('AC10', 'cfo', 'dashboard, P&L, cash position', ac10)

        def ac11():
            from apps.accounting.models import AuditorAccessGrant
            live_grant = AuditorAccessGrant.objects.filter(auditor__email=LOGINS['auditor'], revoked_at__isnull=True,
                                                           valid_until__gt=timezone.now()).exists()
            if not live_grant:
                self.api('auditor', 'GET', '/accounts/auditor/logs', expect=403)  # no access until a grant exists
            engs = self.api('finance_ctrl', 'GET', '/accounts/audit/engagements/')
            engs = engs.get('engagements', engs) if isinstance(engs, dict) else engs
            live = [e for e in engs if e.get('status') not in ('closed', 'completed')] or engs
            self.expect(live, 'no audit engagement to grant access under')
            self.api('accounts_mgr', 'POST', f"/accounts/audit/engagements/{live[0]['engagement_no']}/grants/",
                     {'auditor_username': 'internal_auditor', 'days': 1}, expect=403)
            self.api('finance_ctrl', 'POST', f"/accounts/audit/engagements/{live[0]['engagement_no']}/grants/",
                     {'auditor_username': 'internal_auditor', 'days': 1})
            for path in ('/accounts/auditor/logs', '/accounts/auditor/ledger'):
                self.api('auditor', 'GET', path)
            self.api('auditor', 'GET', '/accounts/journals/', expect=403)  # auditors stay in the auditor workspace
            j = c['j']
            eng = live[0]
            inside = Journal.objects.filter(status='posted', journal_date__range=[eng['period_from'], eng['period_to']]).first()
            if inside:
                self.api('auditor', 'GET', f'/accounts/auditor/trace/{inside.id}')
            self.api('auditor', 'GET', f'/accounts/auditor/trace/{j.id}', expect=404)  # outside the audit period
            self.api('auditor', 'POST', '/accounts/journals/', {'journal_date': today.isoformat(), 'lines': []}, expect=403)
            self.api('auditor', 'POST', f'/accounts/journals/{j.id}/reverse/', {'reason': 'audit'}, expect=403)
            req = ApprovalRequest.objects.filter(status='pending').first()
            if req:
                self.api('auditor', 'POST', f'/accounts/approval-requests/{req.id}/decision/', {'decision': 'approve', 'version': req.version}, expect=403)
            return f"no access before a grant · manager can't grant · Controller grants 1 day on {live[0]['engagement_no']} · audit log, ledger, in-period trace open · journals outside the audit period hidden · other Accounts screens, create, reverse, approve refused"
        self.step('AC11', 'auditor', 'read-only audit trail', ac11)

    # ------------------------------------------------------------------ lab
    def run_lab_l2(self):
        from apps.patients.models import Patient
        from apps.opd.models import OpdVisit
        from apps.billing.models import BillableChargeItem, CounterShift
        from apps.accounting.models import FinancialEvent
        from apps.lab.models import (CriticalCallback, Equipment, LabOrder, LabReport, LabResult, LabStockItem,
                                     LabPurchaseRequest, LabTest, SampleRejection)
        c = self.ctx
        stamp = timezone.localtime().strftime('%H%M%S')
        tests = {t['code']: t for t in base.LAB_TESTS}
        CBC, LFT = 'HEM-CBC-01', 'BIO-LFT-01'

        def order(code):
            return LabOrder.objects.get(id=c['orders'][code])

        def analyzer(code):
            return Equipment.objects.get(name=tests[code]['analyzer'])

        def qc(code, passed):
            self.api('lab_tech', 'POST', f'/lab/equipment/{analyzer(code).id}/qc/',
                     {'level': 'Level 1 (normal)', 'lot': f'QC-{stamp}', 'passed': passed, 'note': '' if passed else 'Shift > 2SD'})

        def results(code, values=None):
            vals = values or tests[code]['values']
            return self.api('lab_tech', 'POST', f"/lab/orders/{c['orders'][code]}/results/", {
                'submit': True, 'parameters': [{'paramName': k, 'observedValue': v} for k, v in vals.items()]})

        def lb1():
            held = CounterShift.objects.filter(cashier__email=LOGINS['cashier'], status='OPEN').select_related('counter').first()
            self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': held.counter.code if held else TEST_COUNTER, 'opening_float': '5000.00'})
            p = self.api('reception', 'POST', '/patients/', {'firstName': 'Lb', 'lastName': f'Patient{stamp}', 'dateOfBirth': '1981-07-21',
                                                            'gender': 'FEMALE', 'phoneNumber': f'94{stamp}20'})
            pat = c['pat'] = Patient.objects.get(uhid=p['uhid'])
            v = self.api('reception', 'POST', '/opd/visits/', {'uhid': pat.uhid, 'doctor': 'stf-1', 'visit_type': 'NEW'})
            vid = c['vid'] = v['id']
            fee = BillableChargeItem.objects.get(department='OPD', source_reference_id=str(OpdVisit.objects.get(id=vid).appointment_id))
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {'uhid': pat.uhid, 'charge_ids': [str(fee.id)],
                     'split_payments': [{'tender_mode': 'CASH', 'amount': str(fee.total_amount)}]})
            for a in ('call_triage', 'start_triage'):
                self.api('nurse', 'POST', f'/opd/visits/{vid}/transition/', {'action': a})
            self.api('nurse', 'POST', f'/opd/visits/{vid}/triage/submit/', {
                'chief_complaint': 'Fever with jaundice', 'pain_score': 2, 'triage_category': 'STANDARD', 'allergies': ['NKDA'], 'conditions': [],
                'vitals': {'bpSys': 118, 'bpDia': 76, 'pulse': 92, 'temp': 100.4, 'spo2': 98, 'rr': 18, 'height': 158, 'weight': 55}})
            for a in ('call_in', 'seat'):
                self.api('doctor', 'POST', f'/opd/visits/{vid}/transition/', {'action': a})
            self.api('doctor', 'POST', f'/opd/visits/{vid}/send-for-tests/', {
                'tests': [{'code': code, 'priority': 'ROUTINE', 'notes': 'Fever, icterus'} for code in (CBC, LFT)],
                'draft': {'diagnosis': 'Fever with jaundice, ? hepatitis'}})
            orders = list(LabOrder.objects.filter(encounter_id=str(vid)).select_related('test'))
            self.expect(len(orders) == 2 and all(o.status == 'ORDERED' for o in orders), f'{len(orders)} orders')
            c['orders'] = {o.test.test_code: str(o.id) for o in orders}
            charges = c['charges'] = list(BillableChargeItem.objects.filter(patient=pat, department='LAB', status='PENDING'))
            self.expect(len(charges) == 2, f'{len(charges)} lab charges sent to Billing')
            self.expect(OpdVisit.objects.get(id=vid).status == 'AWAITING_REPORTS', 'visit not waiting for reports')
            return f"{' + '.join(o.order_number for o in orders)} on the visit · 2 charges ({sum(ch.total_amount for ch in charges)}) to Billing"
        self.step('LB1', 'doctor', 'order CBC + LFT from an OPD visit', lb1)

        def lb2():
            self.api('nurse', 'POST', f"/lab/orders/{c['orders'][CBC]}/collect-sample/", {}, expect=402)
            self.expect(order(CBC).status == 'ORDERED', 'unpaid order moved')
            total = sum(ch.total_amount for ch in c['charges'])
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': c['pat'].uhid, 'charge_ids': [str(ch.id) for ch in c['charges']], 'category': 'LAB',
                'split_payments': [{'tender_mode': 'UPI', 'amount': str(total), 'reference': f'UPI{stamp}'}]})
            ch = c['charges'][0]
            ch.refresh_from_db()
            inv = ch.invoice
            self.expect(inv.status == 'PAID', f'lab invoice {inv.status}')
            evs = FinancialEvent.objects.filter(correlation_id=inv.invoice_number)
            self.expect(evs.count() == 2 and not evs.exclude(status='posted').exists(), 'lab invoice not posted to Accounts')
            c['lab_invoice'] = inv
            return f"unpaid collection refused (402) · {inv.invoice_number} PAID {inv.total} · posted to Accounts"
        self.step('LB2', 'cashier', 'collect the lab bill', lb2)

        def lb3():
            for code in (CBC, LFT):
                self.api('nurse', 'POST', f"/lab/orders/{c['orders'][code]}/collect-sample/", {})
            a, b = order(CBC), order(LFT)
            self.expect(a.status == b.status == 'SAMPLE_COLLECTED', f'{a.status}/{b.status}')
            self.expect(a.barcode and b.barcode and a.barcode != b.barcode, 'barcodes missing or equal')
            self.expect(LabOrder.objects.filter(barcode=a.barcode).count() == 1, 'barcode not unique')
            self.expect(a.sample_collector.email == LOGINS['nurse'], 'collector not recorded')
            return f'collected after payment · barcodes {a.barcode}, {b.barcode} unique · collector recorded'
        self.step('LB3', 'nurse', 'collect samples, barcode labels', lb3)

        def lb4():
            for code in (CBC, LFT):
                self.api('lab_tech', 'POST', f"/lab/orders/{c['orders'][code]}/receive-sample/", {})
            self.api('lab_tech', 'POST', f"/lab/orders/{c['orders'][CBC]}/receive-sample/", {}, expect=(400, 409))
            self.api('lab_tech', 'POST', f"/lab/orders/{c['orders'][LFT]}/reject-sample/", {'reason': ''}, expect=400)
            self.api('lab_tech', 'POST', f"/lab/orders/{c['orders'][LFT]}/reject-sample/", {'reason': 'Haemolysed sample', 'reasonCode': 'HAEMOLYSED'})
            lft = order(LFT)
            rej = SampleRejection.objects.filter(order=lft).first()
            self.expect(lft.status == 'ORDERED' and rej and rej.reason_code == 'HAEMOLYSED' and rej.rejected_by.email == LOGINS['lab_tech'], f'after rejection {lft.status}')
            self.api('nurse', 'POST', f"/lab/orders/{lft.id}/collect-sample/", {})  # recollection, no second payment
            self.api('lab_tech', 'POST', f"/lab/orders/{lft.id}/receive-sample/", {})
            self.expect(order(LFT).status == 'SAMPLE_RECEIVED', 'recollected sample not received')
            return f'both received · second receive refused · rejection needs a reason · LFT rejected ({rej.reason_code}) → recollected → received'
        self.step('LB4', 'lab_tech', 'receive; reject haemolysed sample, recollect', lb4)

        def lb11():
            eq = analyzer(CBC)
            qc(CBC, True)
            self.api('lab_tech', 'POST', f'/lab/equipment/{eq.id}/report-fault/', {'description': 'Aspiration error', 'errorCode': 'E-204'})
            self.api('lab_tech', 'POST', f"/lab/orders/{c['orders'][CBC]}/start-analysis/", {'analyzerName': eq.name}, expect=(400, 409))
            self.api('lab_admin', 'POST', f'/lab/equipment/{eq.id}/log-maintenance/', {'logType': 'repair', 'notes': 'Probe cleaned'})
            self.api('lab_admin', 'POST', f'/lab/equipment/{eq.id}/return-to-service/', {})
            eq.refresh_from_db()
            qc(CBC, True)
            return f'{eq.name}: fault → sample refused → maintenance logged → back in service ({eq.status}) → QC passed'
        self.step('LB11', 'lab_admin', 'analyzer fault, maintenance, return to service', lb11)

        def lb5():
            qc(LFT, False)
            self.api('lab_tech', 'POST', f"/lab/orders/{c['orders'][LFT]}/start-analysis/", {'analyzerName': tests[LFT]['analyzer']}, expect=(400, 409))
            self.expect(order(LFT).status == 'SAMPLE_RECEIVED', 'loaded on a failed-QC analyzer')
            qc(LFT, True)
            return f"{tests[LFT]['analyzer']} QC failed → patient sample refused → QC repeated, passed"
        self.step('LB5', 'lab_tech', 'morning QC; failed QC blocks loading', lb5)

        def lb6():
            for code in (CBC, LFT):
                self.api('lab_tech', 'POST', f"/lab/orders/{c['orders'][code]}/start-analysis/", {'analyzerName': tests[code]['analyzer']})
                results(code)
            cbc, lft = order(CBC), order(LFT)
            self.expect(cbc.status == lft.status == 'RESULTS_ENTERED', f'{cbc.status}/{lft.status}')
            wbc = LabResult.objects.get(lab_order=cbc, parameter_name='WBC Count')
            self.expect(cbc.is_flagged_critical and wbc.flag in ('CRITICAL_HIGH', 'CRITICAL_LOW'), f'WBC 32.5 flag {wbc.flag}')
            self.expect(not lft.is_flagged_critical, 'normal LFT flagged critical')
            self.expect(wbc.high is not None, 'reference range not stored with the result')
            return f'results entered · WBC 32.5 flagged {wbc.flag} against {wbc.low}–{wbc.high} · LFT normal'
        self.step('LB6', 'lab_tech', 'load on analyzer, enter results, flags', lb6)

        def lb7():
            self.api('lab_tech', 'POST', '/lab/reports/approve/', {'orderId': c['orders'][LFT], 'remarks': 'ok'}, expect=403)
            self.api('pathologist', 'POST', '/lab/reports/approve/', {'orderId': c['orders'][CBC], 'remarks': ''}, expect=400)
            self.api('pathologist', 'POST', f"/lab/orders/{c['orders'][LFT]}/request-retest/", {'reason': 'Delta check: bilirubin vs. history'})
            self.expect(order(LFT).status == 'IN_ANALYSIS' and order(LFT).is_retest, 'retest did not go back to the bench')
            results(LFT)
            self.api('pathologist', 'POST', '/lab/reports/approve/', {'orderId': c['orders'][LFT], 'remarks': ''})
            self.api('pathologist', 'POST', '/lab/reports/approve/', {'orderId': c['orders'][CBC],
                     'remarks': 'Marked leucocytosis, likely bacterial infection. Clinical correlation advised.'})
            cbc = order(CBC)
            rep = LabReport.objects.get(order=cbc)
            self.expect(cbc.status == 'REPORT_APPROVED' and rep.approved_by.email == LOGINS['pathologist'], 'CBC not signed')
            entered = LabResult.objects.filter(lab_order=cbc).exclude(entered_by=None).first()
            self.expect(entered and entered.entered_by.email == LOGINS['lab_tech'], 'technician who entered the results not recorded')
            return (f"technician can't sign · abnormal needs an interpretation · LFT retest → bench → re-entered → signed · "
                    f"{rep.report_number}: entered by the technician, signed by the pathologist, both recorded")
        self.step('LB7', 'pathologist', 'review, interpret, sign; send back for retest', lb7)

        def lb8():
            cbc = order(CBC)
            cb = CriticalCallback.objects.filter(order=cbc).first()
            self.expect(cb, 'critical result raised no call-back')
            self.api('pathologist', 'POST', f'/lab/orders/{cbc.id}/log-call/', {'outcome': 'no_answer', 'note': 'Chamber line busy'})
            # LB8: the call-back waits past its window → the timer escalates tier 1, once, and the call-back stays open
            from django.core.management import call_command
            from io import StringIO
            from datetime import timedelta
            from apps.lab.models import CriticalCallbackEscalation
            CriticalCallback.objects.filter(id=cb.id).update(released_at=timezone.now() - timedelta(minutes=cb.ack_window_minutes + 1))
            out = StringIO()
            call_command('run_critical_callback_escalation', stdout=out)
            esc = CriticalCallbackEscalation.objects.filter(callback=cb)
            self.expect(list(esc.values_list('tier', flat=True)) == [1], f'escalation tiers {list(esc.values_list("tier", flat=True))}: {out.getvalue()[-300:]}')
            told = [p['name'] for p in esc.get().notified]
            self.expect(told, 'tier 1 told no one')
            call_command('run_critical_callback_escalation', stdout=StringIO())  # the next 5-minute run
            self.expect(esc.count() == 1, 'a second run escalated again')
            cb.refresh_from_db()
            self.expect(cb.status == 'PENDING', f'escalation changed the call-back to {cb.status}')
            self.api('doctor', 'POST', f'/lab/orders/{cbc.id}/acknowledge-critical/', {'readBack': True})
            call_command('run_critical_callback_escalation', stdout=StringIO())
            self.expect(esc.count() == 1, 'an acknowledged call-back was escalated')
            cbc.refresh_from_db()
            self.expect(cbc.critical_acknowledged_at and cbc.critical_acknowledged_by.email == LOGINS['doctor'], 'acknowledgement not stored')
            mins = (cbc.critical_acknowledged_at - cb.created_at).total_seconds() / 60 if getattr(cb, 'created_at', None) else None
            visit = OpdVisit.objects.get(id=c['vid'])
            self.expect(visit.status == 'READY_FOR_DOCTOR', f'visit {visit.status} after both reports signed')
            for a in ('call_in', 'seat'):
                self.api('doctor', 'POST', f"/opd/visits/{c['vid']}/transition/", {'action': a})
            self.api('doctor', 'POST', f"/opd/visits/{c['vid']}/complete/", {'diagnosis': 'Acute viral hepatitis', 'advice': 'Rest, fluids', 'medicines': []})
            return (f"call-back raised · unanswered call logged · window ran out → tier 1 escalation to {', '.join(told)} "
                    f"(once; call-back stayed open) · doctor read back and acknowledged · no escalation after acknowledgement · "
                    f"patient back with the doctor, visit completed")
        self.step('LB8', 'pathologist', 'critical call-back: escalation, read-back, acknowledgement', lb8)

        def lb9():
            cbc = order(CBC)
            rep = LabReport.objects.get(order=cbc)
            signed_at, sig = rep.approved_at, rep.signature_hash
            self.api('pathologist', 'POST', '/lab/reports/amend/', {'orderId': str(cbc.id), 'amendmentReason': 'short'}, expect=400)
            self.api('lab_tech', 'POST', '/lab/reports/amend/', {'orderId': str(cbc.id), 'amendmentReason': 'Platelet comment added after smear'},
                     expect=403)
            self.api('pathologist', 'POST', '/lab/reports/amend/', {'orderId': str(cbc.id), 'amendmentReason': 'Platelet clumps seen on smear; count may be falsely low'})
            rep.refresh_from_db()
            am = rep.amendments.order_by('-number').first()
            self.expect(rep.is_amended and rep.version == 2 and am and am.signature_hash, f'amendment v{rep.version}')
            self.expect(rep.approved_at == signed_at and rep.signature_hash == sig, 'original signature changed')
            self.api('lab_tech', 'POST', f'/lab/orders/{cbc.id}/results/', {'submit': True, 'parameters': [{'paramName': 'WBC Count', 'observedValue': '9.0'}]},
                     expect=(400, 403, 409))
            return f'{rep.report_number}: original signature kept · amendment {am.number} signed (v{rep.version}) · technician refused · signed results locked'
        self.step('LB9', 'pathologist', 'amend a signed report', lb9)

        def lb10():
            from apps.billing.models import TariffChangeRequest, TariffMaster
            code = 'BIO-A1C-01'
            tariff = TariffMaster.objects.get(code=code)
            before = tariff.base_price
            new = (before * Decimal('1.05')).quantize(Decimal('1'))
            self.api('lab_admin', 'POST', '/lab/admin/pricing/draft/', {'code': code, 'basePrice': str(new), 'tpaPrice': str(new - 30)})
            r = self.api('lab_admin', 'POST', '/lab/admin/pricing/submit/', {'codes': [code], 'justification': 'HbA1c reagent price revision'})
            req = TariffChangeRequest.objects.filter(service_code=code, status='PENDING').order_by('-created_at').first()
            tariff.refresh_from_db()
            self.expect(req and tariff.base_price == before, 'lab price changed without Billing approval')
            self.api('billing_admin', 'POST', f'/billing/tariffs/change-requests/{req.id}/decide/', {'action': 'APPROVE', 'note': 'Agreed with lab'})
            tariff.refresh_from_db()
            self.expect(tariff.base_price == new, f'tariff {tariff.base_price} after approval')
            lft_test = LabTest.objects.get(test_code=LFT)
            old_rows = {r.id: (r.low, r.high) for r in LabResult.objects.filter(lab_order_id=c['orders'][LFT])}
            current = self.api('lab_admin', 'GET', f'/lab/tests/{lft_test.id}/range-versions/')
            pub = next((v for v in (current if isinstance(current, list) else current.get('versions', [])) if v.get('status') == 'PUBLISHED'), None)
            self.expect(pub, 'no published range version')
            self.api('nurse', 'POST', f'/lab/tests/{lft_test.id}/publish-ranges/', {'ranges': pub['ranges']}, expect=403)
            # reference ranges are clinical content: the pathologist publishes them, not the Lab Admin (the plan said Lab Admin)
            self.api('lab_admin', 'POST', f'/lab/tests/{lft_test.id}/publish-ranges/', {'ranges': pub['ranges']}, expect=403)
            self.api('pathologist', 'POST', f'/lab/tests/{lft_test.id}/publish-ranges/', {'ranges': pub['ranges']})
            now = self.api('lab_admin', 'GET', f'/lab/tests/{lft_test.id}/range-versions/')
            now = now if isinstance(now, list) else now.get('versions', [])
            newest = max(v['version'] for v in now if v.get('status') == 'PUBLISHED')
            self.expect(newest == pub['version'] + 1, f"published v{newest}, expected v{pub['version'] + 1}")
            self.expect({r.id: (r.low, r.high) for r in LabResult.objects.filter(lab_order_id=c['orders'][LFT])} == old_rows, 'old results changed with the ranges')
            return f"{code} {before} → {new} only after Billing approved ({req.request_number}) · LFT ranges v{pub['version']} → v{newest}, old results unchanged · published by the pathologist; Lab Admin and nurse refused"
        self.step('LB10', 'lab_admin', 'test price change; publish reference ranges', lb10)

        def lb12():
            # phase 3 (central inventory): a new item starts with no stock; Lab buys through Procurement; delivered = a
            # goods receipt inspected and posted at the Lab Store
            self.api('lab_admin', 'POST', '/lab/admin/stock/', {'name': f'ALT reagent {stamp}', 'unit': 'kit', 'onHand': 1,
                                                                 'reorderAt': 3, 'maxLevel': 10}, expect=400)
            item = self.api('lab_admin', 'POST', '/lab/admin/stock/', {'name': f'ALT reagent {stamp}', 'unit': 'kit', 'onHand': 0,
                                                                        'reorderAt': 3, 'maxLevel': 10, 'supplier': 'MedLine Distributors'})
            on_hand = lambda: next(x for x in self.api('lab_admin', 'GET', '/lab/admin/state/')['stock'] if x['id'] == item['id'])['onHand']
            stock = LabStockItem.objects.get(id=item['id'])
            low = on_hand() <= stock.reorder_at
            pr = self.api('lab_admin', 'POST', '/lab/admin/purchases/', {'stockId': str(stock.id), 'qty': 5, 'estCost': 18000})
            self.expect(pr['status'] == 'Awaiting approval', f"{pr['status']}")
            url = f"/lab/admin/purchases/{pr['id']}/status/"
            self.api('lab_admin', 'POST', url, {'status': 'Delivered'}, expect=400)
            self.api('lab_admin', 'POST', url, {'status': 'Ordered'})
            self.api('lab_admin', 'POST', url, {'status': 'Delivered'}, expect=409)  # nothing has arrived yet
            purchase = LabPurchaseRequest.objects.get(id=pr['id']).purchase_request
            from apps.accounts.models import User
            buyer = User.objects.get(email=LOGINS['pharmacist2'])
            self.api('hospital_admin', 'POST', '/inventory/profiles', {'user_id': str(buyer.id), 'profile': 'PROCUREMENT',
                                                                       'reason': 'Runs the purchasing desk (test run)'})
            purl = f'/pharmacy/purchase-requests/{purchase.id}/transition/'
            self.api('lab_admin', 'POST', purl, {'action': 'issue_po'}, expect=403)
            self.api('pharmacist2', 'POST', purl, {'action': 'issue_po'})
            self.api('inventory_mgr', 'POST', purl, {'action': 'record_delivery'})
            self.api('lab_admin', 'POST', url, {'status': 'Delivered'}, expect=400)  # no inspection recorded
            self.api('lab_admin', 'POST', url, {'status': 'Delivered', 'checks': {'quantity': True, 'expiry': True, 'cold_chain': True}})
            self.expect(on_hand() == 5, f'Lab Store stock {on_hand()} after delivery')
            self.expect(LabPurchaseRequest.objects.get(id=pr['id']).status == 'Delivered', 'lab purchase not delivered')
            big = self.api('lab_admin', 'POST', '/lab/admin/purchases/', {'stockId': str(stock.id), 'qty': 50, 'estCost': 90000})
            self.api('lab_admin', 'POST', f"/lab/admin/purchases/{big['id']}/status/", {'status': 'Ordered'}, expect=403)
            self.api('finance_ctrl', 'POST', f"/lab/admin/purchases/{big['id']}/status/", {'status': 'Ordered'})
            self.expect(LabPurchaseRequest.objects.get(id=big['id']).status == 'Ordered', 'finance order not recorded')
            return (f"new item can't start with stock · 0 ≤ reorder 3 ({'low' if low else 'not flagged'}) → {pr['code']} approved → "
                    f"{purchase.pr_number} to Procurement (Lab can't order) → PO → delivery → inspected and posted at the Lab Store → "
                    f"stock 5 in the ledger · "
                    f"{big['code']} over ₹50,000: lab admin refused, Finance ordered (F4)")
        self.step('LB12', 'lab_admin', 'reagent low → purchase → received', lb12)

    # ------------------------------------------------------------------ pharmacy
    def run_pharmacy_l2(self):
        from apps.patients.models import Patient
        from apps.opd.models import OpdVisit
        from apps.billing.models import BillableChargeItem, CounterShift, Invoice
        from apps.accounting.models import FinancialEvent
        from apps.pharmacy.models import (PharmacyBatch, PharmacyControlledDrugRegister, PharmacyCounterShift, PharmacyDispenseOrder,
                                          PharmacyMedicine, PharmacyOTCSale, PharmacyPurchaseRequest, PharmacyReturn,
                                          PharmacyStockAdjustment, PharmacyStockTransaction, PharmacyTransferRequest)
        from apps.pharmacy.services import PharmacyStockService
        c = self.ctx
        stamp = timezone.localtime().strftime('%H%M%S')
        c['start'] = timezone.now()
        stock = lambda m: PharmacyStockService.get_medicine_stock(m.id)
        COUNTER = f'Test Counter {stamp}'

        def lb_visit_with_rx():
            held = CounterShift.objects.filter(cashier__email=LOGINS['cashier'], status='OPEN').select_related('counter').first()
            self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': held.counter.code if held else TEST_COUNTER, 'opening_float': '5000.00'})
            p = self.api('reception', 'POST', '/patients/', {'firstName': 'Ph', 'lastName': f'Patient{stamp}', 'dateOfBirth': '1969-11-02',
                                                            'gender': 'MALE', 'phoneNumber': f'93{stamp}30'})
            pat = c['pat'] = Patient.objects.get(uhid=p['uhid'])
            v = self.api('reception', 'POST', '/opd/visits/', {'uhid': pat.uhid, 'doctor': 'stf-1', 'visit_type': 'NEW'})
            vid = v['id']
            fee = BillableChargeItem.objects.get(department='OPD', source_reference_id=str(OpdVisit.objects.get(id=vid).appointment_id))
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {'uhid': pat.uhid, 'charge_ids': [str(fee.id)],
                     'split_payments': [{'tender_mode': 'CASH', 'amount': str(fee.total_amount)}]})
            for a in ('call_triage', 'start_triage'):
                self.api('nurse', 'POST', f'/opd/visits/{vid}/transition/', {'action': a})
            self.api('nurse', 'POST', f'/opd/visits/{vid}/triage/submit/', {
                'chief_complaint': 'Productive cough', 'pain_score': 1, 'triage_category': 'STANDARD', 'allergies': ['NKDA'], 'conditions': [],
                'vitals': {'bpSys': 124, 'bpDia': 80, 'pulse': 88, 'temp': 99.8, 'spo2': 97, 'rr': 18, 'height': 170, 'weight': 72}})
            for a in ('call_in', 'seat'):
                self.api('doctor', 'POST', f'/opd/visits/{vid}/transition/', {'action': a})
            self.api('doctor', 'POST', f'/opd/visits/{vid}/complete/', {'diagnosis': 'Lower respiratory tract infection',
                                                                        'advice': 'Fluids', 'medicines': base.MEDICINES})
            order = PharmacyDispenseOrder.objects.filter(patient=pat).order_by('-created_at').first()
            self.expect(order and order.items.count() == 2, 'dispense order with 2 items not queued')
            return order

        def ph1():
            from apps.billing.models import CounterShift
            drawer = '/pharmacy/billing/shift-drawer/'
            self.api('pharmacist', 'POST', drawer, {'action': 'open', 'counter_code': 'PHARM-01'}, expect=(400,))  # no float declared
            r = self.api('pharmacist', 'POST', drawer, {'action': 'open', 'counter_code': 'PHARM-01', 'opening_float': '2000'})
            self.api('pharmacist', 'POST', drawer, {'action': 'open', 'counter_code': 'PHARM-01', 'opening_float': '2000'})  # idempotent
            self.api('pharmacist2', 'POST', drawer, {'action': 'open', 'counter_code': 'PHARM-01', 'opening_float': '500'}, expect=(400,))
            n = CounterShift.objects.filter(counter__code='PHARM-01', status='OPEN').count()
            self.expect(n == 1, f'{n} open shifts on PHARM-01')
            sh = CounterShift.objects.get(id=r['shift']['shift_id'])
            c['shift_id'] = str(sh.id)
            return (f'Billing shift on {sh.counter.name} with float {sh.opening_float} (F31: a Billing counter shift) · '
                    're-open idempotent · second pharmacist refused on the same counter')
        self.step('PH1', 'pharmacist', 'open the pharmacy counter shift with a float', ph1)

        def ph2():
            order = c['order'] = lb_visit_with_rx()
            items = list(order.items.select_related('medicine'))
            keep, skip = items[0], items[1]
            med = keep.medicine
            fefo = PharmacyStockService.get_active_batches(med.id).first()
            before = stock(med)
            url = f'/pharmacy/dispense-orders/{order.id}/dispense/'
            body = {'selected_item_ids': [str(keep.id)], 'settlement': {'settlement_mode': 'PAY_AT_RECEPTION'}}
            self.api('pharmacist', 'POST', url, body)  # rule E: bill the chosen medicine only
            order.refresh_from_db()
            self.expect(stock(med) == before and order.status not in ('DISPENSED', 'PARTIALLY_DISPENSED'), 'handed over before payment')
            ch = BillableChargeItem.objects.filter(patient=c['pat'], department='PHARMACY').order_by('-created_at').first()
            self.expect(ch and ch.status == 'PENDING' and ch.total_amount == keep.line_total, f'billed {ch and ch.total_amount}, expected only {keep.line_total}')
            self.api('pharmacist', 'POST', url, body, expect=400)  # still unpaid at the cashier
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': c['pat'].uhid, 'charge_ids': [str(ch.id)], 'category': 'PHARMACY',
                'split_payments': [{'tender_mode': 'CASH', 'amount': str(ch.total_amount)}]})
            self.api('pharmacist', 'POST', url, body)
            order.refresh_from_db(); keep.refresh_from_db(); skip.refresh_from_db()
            self.expect(order.status == 'PARTIALLY_DISPENSED' and order.payment_status == 'PAID', f'order {order.status}/{order.payment_status}')
            self.expect(keep.is_dispensed and not skip.is_dispensed, 'unchosen medicine was dispensed')
            self.expect(before - stock(med) == keep.prescribed_quantity, f'stock moved {before - stock(med)}')
            self.expect(keep.batch_id == fefo.id, f'batch {keep.batch} is not the first-expiring {fefo.batch_number}')
            ch.refresh_from_db()
            posted = FinancialEvent.objects.filter(correlation_id=ch.invoice.invoice_number, status='posted').exists()
            self.expect(posted, 'pharmacy invoice not posted to Accounts')
            c['pharm_charge'] = ch
            return (f"{order.order_number}: patient bought 1 of 2 · token {order.token_slip_number} billed {ch.total_amount} → refused until paid → "
                    f"paid at the cashier → handed over from the first-expiring batch {fefo.batch_number} · posted to Accounts · the other stays open (rule E)")
        self.step('PH2', 'pharmacist', 'OPD prescription: choose, pay first, dispense', ph2)

        def ph3():
            order = lb_visit_with_rx()
            item = order.items.select_related('medicine').first()
            other = PharmacyMedicine.objects.exclude(generic_name__iexact=item.medicine.generic_name).filter(is_narcotic=False).first()
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/substitute-item/', {
                'item_id': str(item.id), 'new_medicine_id': str(other.id), 'reason': 'Out of stock'}, expect=400)  # F34
            # controlled test data: a second brand of the same generic, strength and form (with stock), and one of another strength
            from datetime import timedelta
            from apps.pharmacy.models import PharmacyBatch
            from apps.accounts.models import User
            m = item.medicine
            alt, _ = PharmacyMedicine.objects.get_or_create(item_code=f'{m.item_code}-ALT', defaults=dict(
                name=f'{m.name} (second brand)', generic_name=m.generic_name, category=m.category, strength=m.strength,
                unit_of_measure=m.unit_of_measure, unit_price=m.unit_price, cost_price=m.cost_price, schedule=m.schedule))
            if not alt.batches.filter(available_quantity__gt=0).exists():
                from apps.inventory import stock  # through the stock service, like any receipt
                rcv = User.objects.get(email=LOGINS['pharmacist'])
                stock.receive_new_batch(user=rcv, quantity=100, tx_type='RECEIVE_PO', reference_type='TEST_SETUP', notes='PH3 second brand',
                                        medicine=alt, batch_number=f'ALT-{stamp}', manufacturing_date=timezone.localdate() - timedelta(days=30),
                                        expiry_date=timezone.localdate() + timedelta(days=400), cost_price=m.cost_price or 1,
                                        mrp_price=m.unit_price or 1, received_by=rcv)
            wrong, _ = PharmacyMedicine.objects.get_or_create(item_code=f'{m.item_code}-STR', defaults=dict(
                name=f'{m.name} (other strength)', generic_name=m.generic_name, category=m.category, strength=f'{m.strength or ""} x2',
                unit_price=m.unit_price, cost_price=m.cost_price))
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/substitute-item/', {
                'item_id': str(item.id), 'new_medicine_id': str(wrong.id), 'reason': 'Brand out of stock'}, expect=400)  # PH3: dose kept
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/substitute-item/', {
                'item_id': str(item.id), 'new_medicine_id': str(alt.id), 'reason': ''}, expect=400)
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/substitute-item/', {
                'item_id': str(item.id), 'new_medicine_id': str(alt.id), 'reason': 'Brand out of stock, same generic'})
            item.refresh_from_db()
            self.expect(item.substituted_medicine_id == alt.id and item.substitution_note, 'substitution not recorded')
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/purchased-outside/', {'reason': 'Patient will buy later'}, expect=(200, 400))
            return (f'a different drug refused (F34 fixed) · same generic at another strength refused · same-generic swap needs a reason · '
                    f'{item.medicine.name} → {alt.name} recorded')
        self.step('PH3', 'pharmacist', 'substitute with a reason', ph3)

        def ph4():
            rx = PharmacyMedicine.objects.get(item_code='AZI500')
            self.api('pharmacist', 'POST', '/pharmacy/otc-sales/', {'customer_name': 'Walk-in', 'items': [{'medicine_id': str(rx.id), 'quantity': 1}]},
                     expect=400)
            otc = next((m for m in PharmacyMedicine.objects.filter(requires_prescription=False, is_narcotic=False).order_by('item_code')
                        if stock(m) >= 5), None)
            self.expect(otc, 'no over-the-counter medicine in stock to sell')
            before = stock(otc)
            self.api('pharmacist', 'POST', '/pharmacy/otc-sales/', {'customer_name': f'Walk-in {stamp}', 'payment_mode': 'UPI',
                                                                   'items': [{'medicine_id': str(otc.id), 'quantity': 2}]}, expect=400)  # UPI needs its reference
            r = self.api('pharmacist', 'POST', '/pharmacy/otc-sales/', {'customer_name': f'Walk-in {stamp}', 'payment_mode': 'CASH',
                                                                       'items': [{'medicine_id': str(otc.id), 'quantity': 2}]})
            sale = c['otc'] = PharmacyOTCSale.objects.get(id=r['id'])
            self.expect(before - stock(otc) == 2, f'OTC stock moved {before - stock(otc)}')
            inv = sale.billing_invoice
            self.expect(inv and inv.status == 'PAID' and sale.cashier_settled, f'OTC invoice {inv and inv.status}')
            self.expect(inv.payments.filter(shift_id=c['shift_id']).exists(), "payment not on the pharmacist's counter shift")
            self.expect(FinancialEvent.objects.filter(correlation_id=inv.invoice_number, status='posted').exists(), 'OTC sale not posted to Accounts')
            return (f'prescription-only medicine refused without a prescription · UPI without a reference refused · {sale.sale_number} '
                    f'{otc.name} × 2 → Billing {inv.invoice_number} PAID on the pharmacy shift → posted to Accounts (F32)')
        self.step('PH4', 'pharmacist', 'walk-in OTC sale through Billing', ph4)

        def ph5():
            from apps.billing.models import RefundRequest
            sale = c['otc']
            item = sale.items.first()
            med = item.medicine
            self.api('pharmacist', 'POST', '/pharmacy/returns/', {'otc_sale_id': str(sale.id), 'otc_item_id': str(item.id),
                                                                  'quantity': 50, 'reason': 'Over-return probe'}, expect=400)  # F33
            r = self.api('pharmacist', 'POST', '/pharmacy/returns/', {'otc_sale_id': str(sale.id), 'otc_item_id': str(item.id),
                                                                     'quantity': 1, 'reason': 'Allergic rash, unopened strip'})
            before = stock(med)
            self.api('pharmacist', 'POST', f"/pharmacy/returns/{r['id']}/inspect/", {'checks': {'sealed': True, 'expiry_ok': True}, 'disposition': 'restock'})
            self.api('pharmacist', 'POST', f"/pharmacy/returns/{r['id']}/process-refund/", {})
            self.expect(stock(med) - before == 1, f'resaleable return moved stock by {stock(med) - before}')
            ret = PharmacyReturn.objects.get(id=r['id'])
            ref = RefundRequest.objects.filter(refund_number=ret.billing_refund_number).first()
            self.expect(ret.status == 'Refund requested' and ref and ref.invoice_id == sale.billing_invoice_id,
                        f'return {ret.status}, Billing refund {ref and ref.refund_number}')
            r2 = self.api('pharmacist', 'POST', '/pharmacy/returns/', {'otc_sale_id': str(sale.id), 'otc_item_id': str(item.id),
                                                                      'quantity': 1, 'reason': 'Opened strip'})
            before = stock(med)
            self.api('pharmacist', 'POST', f"/pharmacy/returns/{r2['id']}/inspect/", {'checks': {'sealed': False}, 'disposition': 'quarantine'})
            self.api('pharmacist', 'POST', f"/pharmacy/returns/{r2['id']}/process-refund/", {})
            self.expect(stock(med) == before, 'a quarantined return went back to stock')
            self.api('pharmacist', 'POST', '/pharmacy/returns/', {'otc_sale_id': str(sale.id), 'otc_item_id': str(item.id),
                                                                  'quantity': 1, 'reason': 'One more'}, expect=400)  # 2 sold, 2 returned
            return (f'over-return refused (F33) · resaleable return restocked → Billing refund {ref.refund_number} raised on '
                    f'{sale.billing_invoice.invoice_number} for supervisor approval (F32) · opened strip quarantined, stock unchanged')
        self.step('PH5', 'pharmacist', 'return → Billing refund; restock only if resaleable', ph5)

        def ph6():
            from apps.accounts.models import User
            med = PharmacyMedicine.objects.filter(is_narcotic=True).order_by('item_code').first()
            batch = PharmacyBatch.objects.filter(medicine=med, available_quantity__gt=2, status='Active').order_by('expiry_date').first()
            self.expect(batch, f'no stock of {med.name} to test with')
            nurse = User.objects.get(email=LOGINS['nurse'])
            cashier = User.objects.get(email=LOGINS['cashier'])
            body = {'medicine_id': str(med.id), 'batch_id': str(batch.id), 'quantity': 1, 'prescribing_doctor_name': 'Dr. Sarah Jenkins',
                    'doctor_license_number': 'KMC 1001', 'rx_number': f'RX-{stamp}', 'patient_id': str(c['pat'].id)}
            self.api('pharmacist', 'POST', '/pharmacy/controlled-drug/dispense/', {**body, 'witness_id': str(nurse.id), 'witness_pin': '0000'}, expect=400)
            self.api('pharmacist', 'POST', '/pharmacy/controlled-drug/dispense/', {**body, 'witness_id': str(cashier.id), 'witness_pin': base.PASSWORD}, expect=400)
            before = stock(med)
            e = self.api('pharmacist', 'POST', '/pharmacy/controlled-drug/dispense/', {**body, 'witness_id': str(nurse.id), 'witness_pin': base.PASSWORD})
            entry = PharmacyControlledDrugRegister.objects.get(id=e['id'])
            self.expect(before - stock(med) == 1 and entry.witness_staff_id == nurse.id, 'register entry or stock wrong')
            batch.refresh_from_db()
            self.api('pharmacist', 'POST', '/pharmacy/controlled-drugs/verify-count/', {'batch_id': str(batch.id), 'physical_count': batch.available_quantity})
            return (f"{med.name}: shared PIN refused, cashier can't witness (F29 fixed) · nurse witnessed with her own password · "
                    f"register entry {entry.id.hex[:8]} · count {batch.available_quantity} verified against stock")
        self.step('PH6', 'pharmacist', 'controlled drug: two-person check, register', ph6)

        def ph7():
            med = PharmacyMedicine.objects.get(item_code='ORS21')
            before = stock(med)
            pr = self.api('inventory_mgr', 'POST', '/pharmacy/purchase-requests/', {'medicine_id': str(med.id), 'quantity': 120, 'notes': f'Run {stamp}'})
            url = f"/pharmacy/purchase-requests/{pr['id']}/transition/"
            self.api('inventory_mgr', 'POST', url, {'action': 'submit'})
            self.api('inventory_mgr', 'POST', url, {'action': 'approve'}, expect=403)
            self.api('hospital_admin', 'POST', url, {'action': 'approve'})
            # phase 2b, central purchasing: only a Procurement Officer issues the order, and never receives it
            self.api('inventory_mgr', 'POST', url, {'action': 'issue_po'}, expect=403)
            from apps.accounts.models import User
            buyer = User.objects.get(email=LOGINS['pharmacist2'])
            self.api('hospital_admin', 'POST', '/inventory/profiles', {'user_id': str(buyer.id), 'profile': 'PROCUREMENT',
                                                                       'reason': 'Runs the purchasing desk (test run)'})
            self.api('pharmacist2', 'POST', url, {'action': 'issue_po'})
            self.api('inventory_mgr', 'POST', url, {'action': 'record_delivery'})
            from apps.pharmacy.models import PharmacyGoodsReceipt
            grn = PharmacyGoodsReceipt.objects.filter(purchase_request_id=pr['id']).first()
            self.expect(grn, 'no goods receipt')
            self.api('inventory_mgr', 'POST', f'/pharmacy/goods-receipts/{grn.id}/post/', {'checks': {'qty': True, 'expiry': True, 'cold_chain': True}})
            grn.refresh_from_db()
            line = grn.lines.first()
            new_batch = PharmacyBatch.objects.filter(medicine=med, batch_number=line.batch_number).first()
            self.expect(grn.status == 'Posted' and new_batch and new_batch.expiry_date and new_batch.mrp_price, 'batch not created with expiry and MRP')
            self.expect(stock(med) - before == line.received_quantity, f'stock rose {stock(med) - before}, received {line.received_quantity}')
            self.expect(PharmacyPurchaseRequest.objects.get(id=pr['id']).status == 'Closed', 'requisition not closed')
            return (f"{pr['pr_number']}: requester can't approve (F7) → admin approved → Inventory Manager can't issue the PO, "
                    f"Procurement does (central purchasing) → delivery → {grn.grn_number} inspected and posted · "
                    f"batch {new_batch.batch_number} exp {new_batch.expiry_date} MRP {new_batch.mrp_price} · stock +{line.received_quantity}")
        self.step('PH7', 'inventory_mgr', 'purchase request → PO → goods receipt', ph7)

        def ph8():
            med = PharmacyMedicine.objects.get(item_code='ORS21')
            batch = PharmacyStockService.get_active_batches(med.id).first()
            small = self.api('inventory_mgr', 'POST', '/pharmacy/stock-adjustments/', {'medicine_id': str(med.id), 'batch_id': str(batch.id),
                                                                                     'quantity_delta': -1, 'reason': 'Physical count', 'note': 'Torn sachet'})
            self.expect(small['status'] == 'Posted', f"small adjustment {small['status']}")
            big_qty = max(1, int(Decimal('6000') / max(med.unit_price, Decimal('1'))) + 1)
            big_qty = min(big_qty, batch.available_quantity - 1)
            big = self.api('inventory_mgr', 'POST', '/pharmacy/stock-adjustments/', {'medicine_id': str(med.id), 'batch_id': str(batch.id),
                                                                                   'quantity_delta': -big_qty, 'reason': 'Damaged', 'note': 'Water damage'})
            if big['status'] != 'Pending approval':
                return f"small adjustment posted · large adjustment {big['status']} (value {big_qty * med.unit_price} below the approval limit)"
            self.api('inventory_mgr', 'POST', f"/pharmacy/stock-adjustments/{big['id']}/approve/", {}, expect=403)
            self.api('hospital_admin', 'POST', f"/pharmacy/stock-adjustments/{big['id']}/approve/", {})
            self.expect(PharmacyStockAdjustment.objects.get(id=big['id']).status == 'Posted', 'approved adjustment not posted')
            return f'small adjustment posted with a reason · large one waited, maker refused (F3), admin approved → posted'
        self.step('PH8', 'inventory_mgr', 'stock count and adjustment', ph8)

        def ph9():
            med = PharmacyMedicine.objects.get(item_code='ORS21')
            before = stock(med)
            from django.db.models import Sum
            from apps.inventory.models import StockBalance
            at = lambda code: StockBalance.objects.filter(batch__medicine=med, location__code=code).aggregate(q=Sum('quantity'))['q'] or 0
            everywhere = lambda: StockBalance.objects.filter(batch__medicine=med).aggregate(q=Sum('quantity'))['q'] or 0
            ward0, total0 = at('WARD-4B'), everywhere()
            # phase 2 (P8): a transfer names a real stock location; free text is refused
            self.api('inventory_mgr', 'POST', '/pharmacy/transfers/', {'medicine_id': str(med.id), 'quantity': 10, 'destination': 'Ward 3B'}, expect=400)
            t = self.api('inventory_mgr', 'POST', '/pharmacy/transfers/', {'medicine_id': str(med.id), 'quantity': 10, 'destination': 'IPD Ward 4B'})
            self.api('inventory_mgr', 'POST', f"/pharmacy/transfers/{t['id']}/dispatch/", {})
            self.expect(before - stock(med) == 10, f'sending store moved {before - stock(med)}')
            tr = PharmacyTransferRequest.objects.get(id=t['id'])
            self.expect(at('TRANSIT') >= 10, 'the 10 are not in transit')
            self.api('nurse', 'POST', f"/pharmacy/transfers/{t['id']}/receive/", {}, expect=403)   # Pharmacy's screen
            self.api('inventory_mgr', 'POST', f"/pharmacy/transfers/{t['id']}/receive/", {}, expect=403)  # the sender
            self.api('nurse', 'POST', f'/inventory/transfers/{tr.stock_transfer_id}/receive', {})  # the ward confirms
            tr.refresh_from_db()
            self.expect(tr.stock_transfer.status == 'RECEIVED', f'stock transfer {tr.stock_transfer.status}')
            self.expect(at('WARD-4B') - ward0 == 10, f'receiving store moved {at("WARD-4B") - ward0}')
            self.expect(everywhere() == total0, f'hospital total changed {total0} → {everywhere()}')
            return (f'{tr.transfer_number} / {tr.stock_transfer.transfer_number}: free-text destination refused · Pharmacy −10 '
                    f'→ in transit → IPD Ward 4B +10 (received by the ward, not the sender) · hospital total unchanged')
        self.step('PH9', 'inventory_mgr', 'transfer to the ward', ph9)

        def ph10():
            self.api('pharmacist', 'GET', '/pharmacy/ipd/queue/')
            o = (PharmacyDispenseOrder.objects.filter(encounter_type='IPD', admission__isnull=False)
                 .exclude(status__in=['DISPENSED', 'CANCELLED']).order_by('created_at').first())
            self.expect(o, 'no IPD order waiting')
            from apps.billing.models import IPDRunningLedger
            adm = o.admission if hasattr(o, 'admission') else None
            before = IPDRunningLedger.objects.filter(admission=adm).count() if adm else 0
            self.api('pharmacist', 'POST', f'/pharmacy/ipd/issue/{o.id}/', {})
            o.refresh_from_db()
            after = IPDRunningLedger.objects.filter(admission=adm).count() if adm else 0
            charged = after > before or BillableChargeItem.objects.filter(source_reference_id__in=[str(o.id), o.order_number]).exists()
            self.expect(charged, f'{o.order_number} issued but nothing charged to the admission')
            return f'{o.order_number} issued to {getattr(o, "ward_name", "ward")} · charged to the admission running bill'
        self.step('PH10', 'pharmacist', 'IPD indent to the ward, charged to the admission', ph10)

        def ph11():
            from apps.billing.models import CounterShift
            drawer = '/pharmacy/billing/shift-drawer/'
            summary = self.api('pharmacist', 'GET', drawer)
            expected = Decimal(str(summary['expected_cash_in_drawer']))
            self.api('pharmacist', 'POST', drawer, {'action': 'close'}, expect=(400,))  # no count
            self.api('pharmacist', 'POST', drawer, {'action': 'close', 'physical_cash_count': str(expected - 10), 'notes': 'Short by 10, recounting'})
            sh = CounterShift.objects.get(id=c['shift_id'])
            self.expect(sh.status in ('PENDING_APPROVAL', 'UNDER_INVESTIGATION') and sh.cash_variance == Decimal('-10.00'),
                        f'shift {sh.status} variance {sh.cash_variance}')
            self.api('pharmacist', 'POST', f'/billing/shifts/{sh.id}/supervisor-signoff', {'action': 'SIGN_OFF'}, expect=(400, 403))
            self.api('supervisor', 'POST', f'/billing/shifts/{sh.id}/supervisor-signoff', {'action': 'SIGN_OFF', 'finding': 'Counted again, short 10 noted'},
                     expect=(200, 400))
            sh.refresh_from_db()
            return (f'closing needed a cash count · expected {expected}, counted {expected - 10} → variance {sh.cash_variance} recorded with a reason · '
                    f'the pharmacist cannot sign off; Billing supervisor review → {sh.status} (F31)')
        self.step('PH11', 'pharmacist', 'close the counter shift: count, variance, supervisor', ph11)

        def ph12():
            med = PharmacyMedicine.objects.get(item_code='ANT170')
            old = med.unit_price
            new = (old * Decimal('1.04')).quantize(Decimal('0.01'))
            self.api('pharmacist', 'PATCH', f'/pharmacy/medicines/{med.id}/pricing/', {'unit_price': str(new)}, expect=(403,))
            self.api('hospital_admin', 'PATCH', f'/pharmacy/medicines/{med.id}/pricing/', {'unit_price': str(new)})
            med.refresh_from_db()
            from apps.pharmacy.models import PharmacyGovernanceAuditLog
            log = PharmacyGovernanceAuditLog.objects.filter(action='Formulary Price Update', entity_reference__icontains=med.item_code).order_by('-timestamp').first()
            self.expect(med.unit_price == new and log, f'price {med.unit_price}, audit {bool(log)}')
            alerts = self.api('inventory_mgr', 'GET', '/pharmacy/inventory/alerts/')
            return f"{med.name} {old} → {new} by the admin, audited · pharmacist refused · reorder alerts open ({len(alerts) if isinstance(alerts, list) else 'ok'})"
        self.step('PH12', 'pharmacy admin', 'price change audited; reorder alert', ph12)

    # ------------------------------------------------------------------ L4 group 1: access matrix
    # Every API route, read from Django's URL configuration, called as an anonymous caller, a self-registered patient and
    # a staff role from another department. DRF checks permissions before looking anything up, so a dummy id still shows
    # whether the role check holds. 401/403 (or 404/405 from routing) is a refusal; 2xx or 400 means the call got past
    # authentication and permissions.
    OUTSIDERS = {'accounts': 'cashier', 'integration': 'cashier', 'billing': 'nurse', 'lab': 'pharmacist',
                 'pharmacy': 'cashier', 'opd': 'pharmacist', 'ipd': 'cashier', 'ot': 'cashier',
                 'appointments': 'pharmacist', 'clinical': 'cashier', 'patients': 'cashier', 'organization': 'cashier'}
    OPEN_ROUTES = {'/auth/login', '/auth/register',  # public on purpose (register makes patients only, F28)
                   '/health',                          # the host's health probe
                   '/organization/login-departments'}  # the login screen's department cards (staff only on demo builds)
    # agreed cross-department writes (Phase 5 access review, 5 Nov 2026): each is a real step of another department's work
    CROSS_DEPT_OK = {'/billing/tariffs/change-requests',      # a department proposes a price; Billing Admin decides
                     '/organization/approval-limits',         # propose / approve checked by organization/authority.py
                     '/patients',                             # the billing counter registers a walk-in
                     '/pharmacy/billing/reception-webhook'}   # the cashier confirms a pharmacy payment (rule E)
    PATIENT_ROUTES = {'/auth/change-password',         # a patient changes their own password
                      '/radiology/my-reports'}         # the patient portal: their own signed reports only
    DUMMY = '00000000-0000-4000-8000-000000000000'
    UNRESOLVED = []

    @classmethod
    def concrete_routes(cls):
        import re
        from django.urls import get_resolver
        from django.urls.resolvers import URLResolver
        found = []

        def walk(patterns, prefix=''):
            for p in patterns:
                if isinstance(p, URLResolver):
                    walk(p.url_patterns, prefix + str(p.pattern))
                else:
                    found.append((prefix + str(p.pattern), p.callback))
        walk(get_resolver().url_patterns)
        routes = {}
        for raw, cb in found:
            if 'api/v1' not in raw or 'format' in raw:
                continue
            # regex groups first (their contents hold ^ . / ?), then path converters, then anchors
            u = re.sub(r'\(\?P<\w+>([a-z_-]+)\|[^)]*\)', r'\1', raw)                                 # (?P<action>publish|retire)
            u = re.sub(r'\(\?P<\w+>\[a-z_?\]\+\)', 'sample', u)                                    # [a-z]+ / [a-z_]+ keys
            u = re.sub(r'\(\?P<\w+>[^)]*\)', cls.DUMMY, u)                                         # other named groups
            u = re.sub(r'\(\?:([a-z_-]+)\|[^)]*\)', r'\1', u)                                       # (?:action|disburse)
            u = re.sub(r'\(\?:[^)|]*\)\?', '', u)                                                 # optional (?:/update)?
            u = re.sub(r'<(?:\w+:)?\w+>', cls.DUMMY, u)                                           # path converters
            u = u.replace('^', '').replace('$', '').replace('\\.', '.')
            u = u.replace('/?', '/').replace('?', '')
            u = '/' + u.split('api/v1', 1)[1].lstrip('/')
            u = re.sub(r'/+', '/', u)
            view = getattr(cb, 'cls', None) or getattr(cb, 'view_class', None)
            actions = getattr(cb, 'actions', None)
            if actions:
                methods = {m.upper() for m in actions}
            elif view:
                methods = {m.upper() for m in ('get', 'post', 'put', 'patch', 'delete') if hasattr(view, m)}
            else:
                methods = {'GET'}
            from django.urls import Resolver404, resolve
            url = None  # the exact form Django routes to this view (some routes have no trailing slash)
            for candidate in ('/api/v1' + u.rstrip('/') + '/', '/api/v1' + u.rstrip('/')):
                try:
                    if resolve(candidate).func is cb:
                        url = candidate[len('/api/v1'):]
                        break
                except Resolver404:
                    pass
            if not url:  # never reported as passed
                cls.UNRESOLVED.append(raw)
                continue
            entry = routes.setdefault(u.rstrip('/') or '/', {'methods': set(), 'view': view.__name__ if view else '?', 'url': url})
            entry['methods'] |= methods
        return routes

    def raw(self, who, method, url):
        import urllib.error
        import urllib.request
        headers = {'Content-Type': 'application/json'}
        if who:
            headers['Authorization'] = f'Bearer {self.token(who)}'
        req = urllib.request.Request(self.base + url, method=method, headers=headers,
                                     data=b'{}' if method in ('POST', 'PUT', 'PATCH') else None)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code
        except Exception:
            return 0

    def run_access_l4(self):
        import json
        import os
        import urllib.request
        from apps.accounts.models import RoleType, User
        stamp = timezone.localtime().strftime('%H%M%S')
        routes = self.concrete_routes()
        REFUSED = (401, 403, 405)  # 404 = the call never reached a permission check: listed as untested, never as refused
        report = {}
        failed = []

        def write_report():
            out = os.environ.get('L4_REPORT')
            if out:
                with open(out, 'w', encoding='utf-8') as f:
                    for k, rows in report.items():
                        f.write(f'## {k} ({len(rows)})\n' + '\n'.join(rows) + '\n\n')

        def soft_step(n, actor, action, fn):  # every sweep runs even if an earlier one failed
            try:
                self.step(n, actor, action, fn)
            except Fail:
                failed.append(n)

        def l4a():
            body = json.dumps({'username': f'l4_patient_{stamp}', 'email': f'l4p{stamp}@x.com', 'password': base.PASSWORD,
                               'firstName': 'L4', 'lastName': 'Patient', 'role': 'HOSPITAL_ADMIN'}).encode()
            urllib.request.urlopen(urllib.request.Request(self.base + '/auth/register/', method='POST', data=body,
                                                          headers={'Content-Type': 'application/json'}), timeout=30)
            u = User.objects.get(username=f'l4_patient_{stamp}')
            self.expect(u.role == RoleType.PATIENT, f'self-registered account got role {u.role}')
            LOGINS['l4_patient'] = u.email
            report['unresolved: duplicate registrations, covered by their twin URL'] = list(self.UNRESOLVED)
            return (f'{len(routes)} routes · {len(self.UNRESOLVED)} duplicate registrations · '
                    'sign-up asking for HOSPITAL_ADMIN made a PATIENT')
        soft_step('L4.1', 'anonymous', 'enumerate routes; public sign-up is patient-only', l4a)

        def sweep(who, label, include_reads):
            from concurrent.futures import ThreadPoolExecutor
            bad, untested, calls = [], [], []
            for path, info in sorted(routes.items()):
                if path.rstrip('/') in self.OPEN_ROUTES:
                    continue
                actor = who(path) if callable(who) else who
                if callable(who) and not actor:
                    continue
                if actor and path.startswith('/auth/me'):
                    continue
                calls += [(actor, m, info) for m in sorted(info['methods']) if include_reads or m != 'GET']
            if isinstance(who, str):
                self.token(who)  # log in once before the parallel calls
            # anonymous / patient calls are refused and write nothing, so they can run in parallel; an outsider call
            # that gets through might write, so those stay sequential (SQLite)
            workers = 1 if callable(who) else 6
            with ThreadPoolExecutor(workers) as pool:
                codes = list(pool.map(lambda c3: self.raw(c3[0], c3[1], c3[2]['url']), calls))
            for (actor, m, info), code in zip(calls, codes):
                tag = f'{actor} ' if callable(who) else ''
                if code == 404:
                    untested.append(f'{tag}404 {m} {info["url"]} ({info["view"]})')
                elif code not in REFUSED:
                    bad.append(f'{tag}{code} {m} {info["url"]} ({info["view"]})')
            report[label] = bad
            report[label + ' - untested (404)'] = untested
            write_report()
            return bad, untested

        def l4b():
            bad, untested = sweep(None, 'anonymous answered', True)
            self.expect(not bad, f'{len(bad)} routes answered an anonymous caller (untested 404: {len(untested)}): ' + '; '.join(bad[:15]))
            return f'every route refused an anonymous caller · {len(untested)} untested (404)'
        soft_step('L4.2', 'anonymous', 'no route answers without a login', l4b)

        def l4c():
            bad, untested = sweep('l4_patient', 'patient answered', True)
            bad = [b for b in bad if not any(f' {r}/' in b or b.split(' ')[2].rstrip('/') == r for r in self.PATIENT_ROUTES)]
            self.expect(not bad, f'{len(bad)} routes answered a patient login (untested 404: {len(untested)}): ' + '; '.join(bad[:15]))
            return f'every staff route refused a self-registered patient · {len(untested)} untested (404)'
        soft_step('L4.3', 'patient', 'patients reach no hospital records', l4c)

        def l4d():
            outsider = lambda path: self.OUTSIDERS.get(path.strip('/').split('/')[0])
            bad, untested = sweep(outsider, 'outsider got past the role check', False)
            bad = [b for b in bad if b.split(' ')[3].rstrip('/') not in self.CROSS_DEPT_OK]
            if bad:
                raise Gap(f'{len(bad)} write routes let a staff role from another department past the role check; '
                          f'{len(untested)} untested (404). Each needs a decision: legitimate cross-department use or a gap')
            return f'every write route refused staff from other departments · {len(untested)} untested (404)'
        soft_step('L4.4', 'outsiders', "other departments can't write here", l4d)
        write_report()
        if failed:
            raise Fail(f"failed: {', '.join(failed)}")

    # ------------------------------------------------------------------ L4 group 2: same-moment actions
    # Two people act at the same instant (WF-8's barrier helper); exactly one may win and the database must hold one
    # result. Starting states that would need a long clinical flow are set up directly; the race goes through the API.
    def run_concurrency_l4(self):
        from apps.patients.models import Patient
        from apps.billing.models import BillableChargeItem, CounterShift, Invoice, Payment, RefundRequest
        from apps.lab.models import Equipment, LabOrder, LabResult, LabTest
        from apps.pharmacy.models import PharmacyBatch, PharmacyMedicine, PharmacyOTCSale
        from apps.pharmacy.services import PharmacyStockService
        from apps.accounting.models import ApprovalRequest, BankAccount, Journal, JournalLine, PaymentBatch
        from apps.accounts.models import User
        c = self.ctx
        stamp = timezone.localtime().strftime('%H%M%S')
        failed = []
        ok = lambda code: 200 <= code < 300

        def soft_step(n, actor, action, fn):  # every race runs even if an earlier one failed
            try:
                self.step(n, actor, action, fn)
            except Fail:
                failed.append(n)

        def one_winner(codes, what):
            wins = [x for x in codes if ok(x)]
            self.expect(len(wins) == 1, f'{what}: {len(wins)} of {len(codes)} succeeded {codes}')

        held = CounterShift.objects.filter(cashier__email=LOGINS['cashier'], status='OPEN').select_related('counter').first()
        self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': held.counter.code if held else TEST_COUNTER, 'opening_float': '5000.00'})
        p = self.api('reception', 'POST', '/patients/', {'firstName': 'Cc', 'lastName': f'Race{stamp}', 'dateOfBirth': '1970-01-01',
                                                        'gender': 'MALE', 'phoneNumber': f'92{stamp}40'})
        pat = Patient.objects.get(uhid=p['uhid'])

        def c1():
            ch = self.manual_charge('cashier', {'patient': pat.uhid, 'department': 'LAB', 'service_name': 'CBC', 'unit_price': '500'})
            body = {'uhid': pat.uhid, 'charge_ids': [ch['id']], 'split_payments': [{'tender_mode': 'CASH', 'amount': '500'}]}
            codes = self.together([('cashier', 'POST', '/billing/cashier/bill-and-collect/', body)] * 2)
            invs = Invoice.objects.filter(patient=pat)
            pays = Payment.objects.filter(invoice__patient=pat)
            self.expect(invs.count() == 1 and pays.count() == 1 and pays.aggregate(s=Sum('amount'))['s'] == Decimal('500'),
                        f'double Collect made {invs.count()} invoices / {pays.count()} payments (codes {codes})')
            one_winner(codes, 'double Collect')
            c['c1_inv'] = invs.first()
            return f'codes {codes} · 1 invoice, 1 payment of 500'
        soft_step('C1', 'cashier', 'double-click Collect on one bill', c1)

        def c2():
            inv = c.get('c1_inv')
            self.expect(inv, 'no paid invoice from C1')
            r = self.api('cashier', 'POST', '/billing/refunds/request/', {'invoice_id': str(inv.id), 'amount': '100', 'reason': 'Duplicate test'})
            codes = self.together([(who, 'POST', f"/billing/supervisor/refunds/{r['id']}/action/", {'action': 'APPROVE'})
                                   for who in ('supervisor', 'billing_admin')])
            ref = RefundRequest.objects.get(id=r['id'])
            one_winner(codes, 'two refund approvals')
            self.expect(ref.status == 'APPROVED', f'refund {ref.status}')
            return f'codes {codes} · refund approved once'
        soft_step('C2', 'supervisor', 'two supervisors approve one refund at once', c2)

        def c3():
            test = LabTest.objects.get(test_code='BIO-LFT-01')
            eq = Equipment.objects.get(name='Beckman AU680')
            order = LabOrder.objects.create(order_number=f'RACE-{stamp}', patient=pat, test=test, status='IN_ANALYSIS',
                                            analyzer=eq, analyzer_name=eq.name, processing_at=timezone.now())
            vals = base.LAB_TESTS[1]['values']
            mk = lambda bump: {'submit': True, 'parameters': [{'paramName': k, 'observedValue': str(float(v) + bump)} for k, v in vals.items()]}
            codes = self.together([('lab_tech', 'POST', f'/lab/orders/{order.id}/results/', mk(0)),
                                   ('lab_admin', 'POST', f'/lab/orders/{order.id}/results/', mk(1))])
            rows = LabResult.objects.filter(lab_order=order)
            per_param = rows.values('parameter_name').annotate(n=Count('id')).filter(n__gt=1)
            self.expect(not per_param.exists(), f'duplicate result rows {list(per_param)} (codes {codes})')
            one_winner(codes, 'two result entries')
            values = {r.parameter_name: r.observed_value for r in rows}
            self.expect(values in ({k: str(float(v)) for k, v in vals.items()}, {k: str(float(v) + 1) for k, v in vals.items()}),
                        f'results are a mix of both entries: {values}')
            return f'codes {codes} · one set of results, not a mix'
        soft_step('C3', 'lab_tech', 'two bench staff enter results for one sample at once', c3)

        def c4():
            med = PharmacyMedicine.objects.get(item_code='CTZ10')
            batches = list(PharmacyStockService.get_active_batches(med.id))
            from apps.accounts.models import User as _U
            from apps.inventory import stock
            setter = _U.objects.get(email=LOGINS['pharmacist'])
            for b, n in [(b, 0) for b in batches[1:]] + [(batches[0], 2)]:  # exactly the last 2 units, via the stock service
                stock.count_to(b, n, 'AUDIT_ADJUSTMENT', user=setter, reference_type='TEST_SETUP', notes='C4 scenario: last 2 units')
            before = PharmacyOTCSale.objects.count()
            self.pharmacy_shift('pharmacist', 'PHARM-01')
            self.pharmacy_shift('pharmacist2', 'PHARM-02')
            body = {'customer_name': f'Race {stamp}', 'payment_mode': 'CASH', 'items': [{'medicine_id': str(med.id), 'quantity': 2}]}
            codes = self.together([('pharmacist', 'POST', '/pharmacy/otc-sales/', body), ('pharmacist2', 'POST', '/pharmacy/otc-sales/', body)])
            left = PharmacyStockService.get_medicine_stock(med.id)
            sold = PharmacyOTCSale.objects.count() - before
            self.expect(left >= 0 and sold == 1, f'last 2 units: {sold} sales, stock now {left} (codes {codes})')
            one_winner(codes, 'two sales of the last units')
            return f'codes {codes} · one sale, stock {left}'
        soft_step('C4', 'pharmacist', 'two pharmacists sell the last units at once', c4)

        def c5():
            r = self.api('accounts_exec', 'POST', '/accounts/journals/', {
                'journal_date': timezone.localdate().isoformat(), 'description': f'Race {stamp}', 'entry_type': 'revenue_adjustment',
                'lines': [{'account_id': '5200', 'debit': '900', 'credit': '0'}, {'account_id': '1010', 'debit': '0', 'credit': '900'}]})
            j = Journal.objects.get(id=r['id'])
            s = self.api('accounts_exec', 'POST', f'/accounts/journals/{j.id}/submit/', {'version': j.version})
            req = ApprovalRequest.objects.get(id=s['approval_request_id'])
            body = {'decision': 'approve', 'comment': 'Checked', 'version': req.version}
            codes = self.together([(who, 'POST', f'/accounts/approval-requests/{req.id}/decision/', body) for who in ('accounts_sup', 'accounts_mgr')])
            j.refresh_from_db()
            lines = JournalLine.objects.filter(journal=j).count()
            self.expect(j.status == 'posted' and lines == 2, f'journal {j.status} with {lines} lines (codes {codes})')
            one_winner(codes, 'two approvals of one journal')
            return f'codes {codes} · posted once, 2 lines'
        soft_step('C5', 'accounts_sup', 'two approvers decide one journal at once', c5)

        def c6():
            maker = User.objects.get(email=LOGINS['accounts_sup'])
            b = PaymentBatch.objects.create(batch_no=f'RACE-{stamp}', name='Race batch', total_amount=Decimal('70000.00'), status='Awaiting Release',
                                            prepared_by=maker, checks=[], trail=[], source_bank_code='B1')
            from apps.accounting.services import FinanceControllerService, JournalService
            bank = FinanceControllerService._source_bank(b)
            # controlled test money: a posted opening balance (Dr bank / Cr capital) and the same amount on the bank record,
            # so the ledger and the bank stay equal after the release (F60)
            fund = JournalService.create_draft_journal(maker=maker, journal_date=timezone.localdate(), description=f'Test funding for {b.batch_no}',
                                                       lines=[{'account_id': bank.gl_account.code, 'debit': Decimal('70000.00'), 'credit': Decimal('0.00')},
                                                              {'account_id': '3000', 'debit': Decimal('0.00'), 'credit': Decimal('70000.00')}],
                                                       external_reference=f'TESTFUND:{b.batch_no}')
            JournalService.post_journal(fund, maker)
            BankAccount.objects.filter(id=bank.id).update(book_balance=F('book_balance') + Decimal('70000.00'),
                                                          statement_balance=F('statement_balance') + Decimal('70000.00'))
            before = BankAccount.objects.get(id=bank.id).book_balance
            codes = self.together([(who, 'POST', f'/accounts/payment-batches/{b.batch_no}/release/', {'ack': True}) for who in ('finance_ctrl', 'cfo')])
            after = BankAccount.objects.get(id=bank.id).book_balance
            self.expect(before - after == Decimal('70000.00'), f'bank debited {before - after} (codes {codes})')
            one_winner(codes, 'two releases of one batch')
            from apps.accounting.models import Journal
            js = Journal.objects.filter(external_reference=f'PAYBATCH:{b.batch_no}', status='posted')
            self.expect(js.count() == 1, f'{js.count()} ledger journals for one release')
            gl = sum((l.credit for l in js.get().lines.filter(account=bank.gl_account)), Decimal('0'))
            self.expect(gl == Decimal('70000.00'), f'ledger bank credit {gl}')
            return f'codes {codes} · released once, bank debited 70,000 once · one ledger journal {js.get().reference_no} (F60)'
        soft_step('C6', 'finance_ctrl', 'Controller and CFO release one batch at once', c6)

        if failed:
            raise Fail(f"failed: {', '.join(failed)}")

    # ------------------------------------------------------------------ L4 group 3: money rules
    # Each case tries to break a money rule through the API and checks both the refusal and that the money in the
    # database did not move. Rules already proven in L2 are rechecked briefly (marked "recheck").
    def run_money_l4(self):
        import io
        from datetime import date
        from django.core.management import call_command
        from apps.patients.models import Patient
        from apps.billing.models import CounterShift, Invoice, Payment, PatientDeposit, RefundRequest
        from apps.accounting.models import FinancialEvent, Journal, JournalLine
        c = self.ctx
        stamp = timezone.localtime().strftime('%H%M%S')
        failed = []

        def soft_step(n, actor, action, fn):
            try:
                self.step(n, actor, action, fn)
            except Fail:
                failed.append(n)

        held = CounterShift.objects.filter(cashier__email=LOGINS['cashier'], status='OPEN').select_related('counter').first()
        self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': held.counter.code if held else TEST_COUNTER, 'opening_float': '5000.00'})
        p = self.api('reception', 'POST', '/patients/', {'firstName': 'Mn', 'lastName': f'Money{stamp}', 'dateOfBirth': '1966-05-05',
                                                        'gender': 'FEMALE', 'phoneNumber': f'91{stamp}50'})
        pat = c['pat'] = Patient.objects.get(uhid=p['uhid'])

        def bill(amount, pay=None):
            ch = self.manual_charge('cashier', {'patient': pat.uhid, 'department': 'LAB', 'service_name': 'Panel', 'unit_price': str(amount)})
            body = {'uhid': pat.uhid, 'charge_ids': [ch['id']]}
            if pay is not None:
                body['split_payments'] = [{'tender_mode': 'CASH', 'amount': str(pay)}]
            r = self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', body)
            return Invoice.objects.get(id=r['invoice']['id'])

        def money(inv):
            inv.refresh_from_db()
            return (inv.status, inv.paid, inv.balance, Payment.objects.filter(invoice=inv).count())

        def m1():
            inv = bill(1000)
            before = money(inv)
            codes = {}
            for label, amt in (('negative', '-500'), ('zero', '0'), ('overpay', '5000')):
                codes[label] = self.api_raw('cashier', 'POST', '/billing/payments', {'invoice': str(inv.id), 'amount': amt, 'tenderMode': 'CASH'})[0]
            after = money(inv)
            bad = [k for k, v in codes.items() if 200 <= v < 300]
            if bad:
                raise Fail(f'/billing/payments accepted {bad} payments {codes}: invoice moved {before} -> {after}')
            return f'negative, zero and overpayment refused {codes}; invoice unchanged'
        soft_step('M1', 'cashier', 'negative, zero and overpayment on the payment endpoint', m1)

        def m2():
            inv = bill(800, pay=800)
            before = money(inv)
            code = self.api_raw('cashier', 'POST', '/billing/payments', {'invoice': str(inv.id), 'amount': '800', 'tenderMode': 'CASH'})[0]
            after = money(inv)
            if 200 <= code < 300:
                raise Fail(f'a second payment on a PAID invoice was accepted ({code}): {before} -> {after}')
            return f'payment on a paid invoice refused ({code})'
        soft_step('M2', 'cashier', 'pay an invoice that is already paid', m2)

        def m3():
            inv = bill(600)  # unpaid
            code = self.api_raw('cashier', 'POST', '/billing/refunds/request/', {'invoice_id': str(inv.id), 'amount': '100', 'reason': 'Nothing was paid'})[0]
            self.expect(not 200 <= code < 300, f'refund on an unpaid invoice accepted ({code})')
            paid = bill(700, pay=700)
            for amt in ('-50', '0', '701'):
                code = self.api_raw('cashier', 'POST', '/billing/refunds/request/', {'invoice_id': str(paid.id), 'amount': amt, 'reason': 'Probe'})[0]
                self.expect(not 200 <= code < 300, f'refund of {amt} on a 700 invoice accepted ({code})')
            self.expect(not RefundRequest.objects.filter(invoice__patient=pat).exists(), 'a refund request was created')
            return 'refund on unpaid invoice, negative, zero and above-paid refunds all refused (recheck + new)'
        soft_step('M3', 'cashier', 'refund an unpaid invoice; negative or excessive refunds', m3)

        def m4():
            code = self.api_raw('cashier', 'POST', '/billing/deposits/', {'patient': pat.uhid, 'amount': '-200', 'tender_mode': 'CASH'})[0]
            self.expect(not 200 <= code < 300, f'negative deposit accepted ({code})')
            inv = bill(900)
            code = self.api_raw('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [], 'split_payments': []})[0]
            ch = self.manual_charge('cashier', {'patient': pat.uhid, 'department': 'LAB', 'service_name': 'X', 'unit_price': '100'})
            code2 = self.api_raw('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [ch['id']], 'discount_amount': '150', 'discount_reason': 'more than the bill'})[0]
            self.expect(not 200 <= code2 < 300, f'a discount larger than the bill was accepted ({code2})')
            return f'negative deposit refused · discount above the bill refused ({code2})'
        soft_step('M4', 'cashier', 'negative deposit; discount larger than the bill', m4)

        def m5():
            inv = bill(400, pay=400)
            codes = [self.api_raw('cashier', m, f'/billing/invoices/{inv.id}', {'total': '1'})[0] for m in ('PUT', 'PATCH', 'DELETE')]
            self.expect(all(x in (403, 405) for x in codes), f'a paid invoice could be edited or deleted {codes}')
            self.expect(money(inv)[:3] == ('PAID', Decimal('400.00'), Decimal('0.00')), 'paid invoice changed')
            return f'edit/delete of a paid invoice refused {codes}; only a credit note can change it'
        soft_step('M5', 'cashier', 'edit or delete a paid invoice', m5)

        def m6():
            # controlled test data: a cashier account that has never opened a shift (removed with the DB restore)
            from apps.opd.management.commands.opd_workflow import PASSWORD
            from apps.accounts.models import User
            email = 'm6.cashier@northhospital.com'
            u, _ = User.objects.get_or_create(email=email, defaults={'username': 'm6_cashier', 'first_name': 'Noshift',
                                                                     'last_name': 'Cashier', 'role': 'CASHIER'})
            u.set_password(PASSWORD); u.is_active = True; u.save()
            LOGINS['noshift'] = email
            self.expect(not CounterShift.objects.filter(cashier=u, status='OPEN').exists(), 'the test cashier has an open shift')
            ch = self.manual_charge('cashier2', {'patient': pat.uhid, 'department': 'LAB', 'service_name': 'Y', 'unit_price': '100'})
            code = self.api_raw('noshift', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [ch['id']], 'split_payments': [{'tender_mode': 'CASH', 'amount': '100'}]})[0]
            code2 = self.api_raw('noshift', 'POST', '/billing/payments', {'invoice': str(bill(100).id), 'amount': '100', 'tenderMode': 'CASH'})[0]
            self.expect(not 200 <= code < 300 and not 200 <= code2 < 300, f'collected without an open shift ({code}, {code2})')
            return f'collect and payment without an open shift refused ({code}, {code2})'
        soft_step('M6', 'noshift', 'collect money with no open counter shift', m6)

        def m7():
            r = self.api('accounts_exec', 'POST', '/accounts/journals/', {
                'journal_date': timezone.localdate().isoformat(), 'description': f'Money {stamp}', 'entry_type': 'revenue_adjustment',
                'lines': [{'account_id': '5200', 'debit': '300', 'credit': '0'}, {'account_id': '1010', 'debit': '0', 'credit': '300'}]})
            j = Journal.objects.get(id=r['id'])
            s = self.api('accounts_exec', 'POST', f'/accounts/journals/{j.id}/submit/', {'version': j.version})
            from apps.accounting.models import ApprovalRequest
            req = ApprovalRequest.objects.get(id=s['approval_request_id'])
            self.api('accounts_sup', 'POST', f'/accounts/approval-requests/{req.id}/decision/', {'decision': 'approve', 'comment': 'ok', 'version': req.version})
            j.refresh_from_db()
            self.expect(j.status == 'posted', f'journal {j.status}')
            codes = [self.api_raw(who, m, f'/accounts/journals/{j.id}/', {'description': 'edited', 'lines': []})[0]
                     for who in ('accounts_exec', 'finance_ctrl') for m in ('PUT', 'PATCH', 'DELETE')]
            lines = list(JournalLine.objects.filter(journal=j).values_list('debit', 'credit'))
            j.refresh_from_db()
            self.expect(all(x not in range(200, 300) for x in codes), f'a posted journal could be edited or deleted {codes}')
            self.expect(j.status == 'posted' and len(lines) == 2, f'posted journal changed: {j.status} {lines}')
            return f'edit/delete of a posted journal refused {codes}; only a reversal can change it'
        soft_step('M7', 'accounts_exec', 'edit or delete a posted journal', m7)

        def m8():
            before = FinancialEvent.objects.count()
            call_command('accounts_backfill_billing', stdout=io.StringIO())
            mid = FinancialEvent.objects.count()
            call_command('accounts_backfill_billing', stdout=io.StringIO())
            after = FinancialEvent.objects.count()
            self.expect(after == mid, f'second backfill added {after - mid} events')
            return f'backfill twice: first added {mid - before}, second added 0 (recheck)'
        soft_step('M8', 'system', 'replaying the Billing backfill twice posts nothing twice', m8)

        def m9():
            bad = self.api_raw('accounts_exec', 'POST', '/accounts/journals/', {
                'journal_date': date(2026, 9, 15).isoformat(), 'description': 'locked',
                'lines': [{'account_id': '5200', 'debit': '10', 'credit': '0'}, {'account_id': '1010', 'debit': '0', 'credit': '10'}]})
            if bad[0] in (200, 201):
                j = Journal.objects.get(id=bad[1]['id'])
                code = self.api_raw('accounts_exec', 'POST', f'/accounts/journals/{j.id}/submit/', {'version': j.version})[0]
                self.expect(not 200 <= code < 300, f'journal into locked 2026-09 submitted ({code})')
            unbal = self.api_raw('accounts_exec', 'POST', '/accounts/journals/', {
                'journal_date': timezone.localdate().isoformat(), 'description': 'unbalanced',
                'lines': [{'account_id': '5200', 'debit': '10', 'credit': '0'}, {'account_id': '1010', 'debit': '0', 'credit': '9'}]})
            if unbal[0] in (200, 201):
                j = Journal.objects.get(id=unbal[1]['id'])
                code = self.api_raw('accounts_exec', 'POST', f'/accounts/journals/{j.id}/submit/', {'version': j.version})[0]
                self.expect(not 200 <= code < 300, f'unbalanced journal submitted ({code})')
            return 'journal into a locked period and an unbalanced journal refused (recheck)'
        soft_step('M9', 'accounts_exec', 'locked period; unbalanced journal', m9)

        def m11():
            from apps.billing.models import BillableChargeItem
            body = {'patient': pat.uhid, 'department': 'LAB', 'service_name': 'No-order CBC', 'unit_price': '300'}
            codes = {'no reason': self.api_raw('cashier', 'POST', '/billing/charges/', body)[0],
                     'fake order': self.api_raw('cashier', 'POST', '/billing/charges/', {**body, 'source_reference_id': '00000000-0000-0000-0000-000000000000'})[0]}
            r = self.api('cashier', 'POST', '/billing/charges/', {**body, 'manual_reason': 'Casualty test before the order was entered'})
            ch = BillableChargeItem.objects.get(id=r['id'])
            self.expect(ch.status == 'AWAITING_APPROVAL', f'manual charge {ch.status}')
            codes['bill before approval'] = self.api_raw('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [str(ch.id)], 'split_payments': [{'tender_mode': 'CASH', 'amount': '300'}]})[0]
            codes['cashier approves'] = self.api_raw('cashier', 'POST', f'/billing/charges/manual/{ch.id}/decide/', {'action': 'APPROVE'})[0]
            own = self.api('supervisor', 'POST', '/billing/charges/', {**body, 'manual_reason': 'Supervisor raising their own charge'})
            codes['self-approval'] = self.api_raw('supervisor', 'POST', f"/billing/charges/manual/{own['id']}/decide/", {'action': 'APPROVE'})[0]
            bad = {k: v for k, v in codes.items() if 200 <= v < 300}
            self.expect(not bad, f'manual-charge rule bypassed: {bad}')
            self.api('supervisor', 'POST', f'/billing/charges/manual/{ch.id}/decide/', {'action': 'APPROVE', 'note': 'Casualty register checked'})
            ch.refresh_from_db()
            self.expect(ch.status == 'PENDING' and ch.decided_by.email == LOGINS['supervisor'], f'after approval {ch.status}')
            return f'refused {codes} · approved by the supervisor → billable (F58)'
        soft_step('M11', 'cashier', 'charge without an order; fake order; self-approval', m11)

        def m10():
            from apps.pharmacy.models import PharmacyDispenseOrder, PharmacyDispenseOrderItem, PharmacyMedicine
            from apps.pharmacy.services import PharmacyStockService
            med = next(m for m in PharmacyMedicine.objects.filter(is_narcotic=False, requires_prescription=False).order_by('item_code')
                       if PharmacyStockService.get_medicine_stock(m.id) >= 5)
            order = PharmacyDispenseOrder.objects.create(order_number=f'PH-M10-{stamp}', patient=pat, total_amount=med.unit_price * 2,
                                                         encounter_type='OPD', status='UNDER_REVIEW')
            item = PharmacyDispenseOrderItem.objects.create(dispense_order=order, medicine=med, prescribed_quantity=2,
                                                            unit_price=med.unit_price, line_total=med.unit_price * 2)
            self.pharmacy_shift('pharmacist', 'PHARM-01')
            url = f'/pharmacy/dispense-orders/{order.id}/dispense/'
            before = PharmacyStockService.get_medicine_stock(med.id)
            self.api('pharmacist', 'POST', url, {'settlement': {'settlement_mode': 'PAY_AT_RECEPTION'}})  # token only
            unpaid = self.api_raw('pharmacist', 'POST', url, {'settlement': {'settlement_mode': 'PAY_AT_RECEPTION'}})[0]
            credit = self.api_raw('pharmacist', 'POST', url, {'settlement': {'settlement_mode': 'CREDIT', 'credit_data': {'authorizer_pin': '4412'}}})[0]
            paid_click = self.api_raw('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/record-payment/', {'amount_received': 999})[0]
            order.refresh_from_db()
            self.expect(PharmacyStockService.get_medicine_stock(med.id) == before and order.payment_status == 'UNPAID',
                        f'medicines left unpaid: stock {before} -> {PharmacyStockService.get_medicine_stock(med.id)}, {order.payment_status}')
            self.expect(unpaid == 400 and credit == 400 and paid_click == 410, f'codes unpaid {unpaid} credit {credit} record-payment {paid_click}')
            return (f'unpaid hand-over refused ({unpaid}) · hospital credit on a PIN refused ({credit}, F30) · "record payment" gone ({paid_click}) · '
                    'nothing left the counter (rule E); over-return is refused in Pharmacy L2 PH5 (F33)')
        soft_step('M10', 'pharmacist', 'unpaid dispense, fake credit, over-return', m10)

        if failed:
            raise Fail(f"failed: {', '.join(failed)}")

    # ------------------------------------------------------------------ L4 group 4: clinical safety
    def run_clinical_l4(self):
        from apps.patients.models import Patient
        from apps.opd.models import OpdVisit
        from apps.billing.models import BillableChargeItem, CounterShift, RefundRequest
        from apps.lab.models import Equipment, LabOrder, LabReport, LabResult
        from apps.pharmacy.models import PharmacyBatch, PharmacyDispenseOrder, PharmacyDispenseOrderItem, PharmacyMedicine
        from apps.pharmacy.services import PharmacyStockService
        c = self.ctx
        stamp = timezone.localtime().strftime('%H%M%S')
        stock = lambda m: PharmacyStockService.get_medicine_stock(m.id)
        tests = {t['code']: t for t in base.LAB_TESTS}
        CBC, LFT = 'HEM-CBC-01', 'BIO-LFT-01'
        COUNTER = f'Safety {stamp}'
        failed = []
        seq = [0]

        def soft_step(k, actor, action, fn):
            try:
                self.step(k, actor, action, fn)
            except Fail:
                failed.append(k)

        def visit(allergies=('NKDA',)):
            seq[0] += 1
            held = CounterShift.objects.filter(cashier__email=LOGINS['cashier'], status='OPEN').select_related('counter').first()
            self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': held.counter.code if held else TEST_COUNTER, 'opening_float': '5000.00'})
            p = self.api('reception', 'POST', '/patients/', {'firstName': 'Cs', 'lastName': f'Safety{stamp}{seq[0]}', 'dateOfBirth': '1972-03-14',
                                                            'gender': 'MALE', 'phoneNumber': f'92{stamp}{seq[0]:02d}'})
            pat = Patient.objects.get(uhid=p['uhid'])
            v = self.api('reception', 'POST', '/opd/visits/', {'uhid': pat.uhid, 'doctor': 'stf-1', 'visit_type': 'NEW'})
            vid = v['id']
            fee = BillableChargeItem.objects.get(department='OPD', source_reference_id=str(OpdVisit.objects.get(id=vid).appointment_id))
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {'uhid': pat.uhid, 'charge_ids': [str(fee.id)],
                     'split_payments': [{'tender_mode': 'CASH', 'amount': str(fee.total_amount)}]})
            for a in ('call_triage', 'start_triage'):
                self.api('nurse', 'POST', f'/opd/visits/{vid}/transition/', {'action': a})
            self.api('nurse', 'POST', f'/opd/visits/{vid}/triage/submit/', {
                'chief_complaint': 'Cough', 'pain_score': 1, 'triage_category': 'STANDARD', 'allergies': list(allergies), 'conditions': [],
                'vitals': {'bpSys': 122, 'bpDia': 80, 'pulse': 84, 'temp': 99.2, 'spo2': 97, 'rr': 18, 'height': 168, 'weight': 70}})
            for a in ('call_in', 'seat'):
                self.api('doctor', 'POST', f'/opd/visits/{vid}/transition/', {'action': a})
            return pat, vid

        def rx_order(allergies=('NKDA',)):
            pat, vid = visit(allergies)
            body = {'diagnosis': 'Lower respiratory tract infection', 'advice': 'Fluids', 'medicines': base.MEDICINES}
            if self.api_raw('doctor', 'POST', f'/opd/visits/{vid}/complete/', body)[0] == 400:
                body['allergy_override_reason'] = 'Doctor aware; pharmacy to review'
                self.api('doctor', 'POST', f'/opd/visits/{vid}/complete/', body)
            order = PharmacyDispenseOrder.objects.filter(patient=pat).order_by('-created_at').first()
            self.expect(order and order.items.count() == 2, 'dispense order with 2 items not queued')
            return order

        def dispense(order, items):
            return self.api_raw('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/dispense/', {
                'selected_item_ids': [str(i.id) for i in items], 'settlement': {'settlement_mode': 'PAY_AT_PHARMACY', 'payment_method': 'CASH'}})

        def err(body):
            return (body.get('error') or body.get('detail') or '')[:70] if isinstance(body, dict) else ''

        self.pharmacy_shift('pharmacist', 'PHARM-01')

        def k1():
            order = c['order'] = rx_order()
            item = order.items.select_related('medicine').first()
            med = item.medicine
            live = list(PharmacyStockService.get_active_batches(med.id))
            self.expect(live, f'no usable stock of {med.name} to test with')
            saved = {b.id: (b.is_quarantined, b.expiry_date, b.available_quantity) for b in live}

            def put_back():
                for bid, (q, e, _) in saved.items():
                    PharmacyBatch.objects.filter(id=bid).update(is_quarantined=q, expiry_date=e)
            out = []
            try:
                for label, change in (('quarantined', {'is_quarantined': True}),
                                      ('expired', {'expiry_date': timezone.localdate() - timezone.timedelta(days=1)})):
                    PharmacyBatch.objects.filter(id__in=saved).update(**change)
                    code, body = dispense(order, [item])
                    moved = [b.id for b in PharmacyBatch.objects.filter(id__in=saved) if b.available_quantity != saved[b.id][2]]
                    put_back()
                    self.expect(not 200 <= code < 300, f'dispensed {med.name} when its only stock was {label} ({code})')
                    self.expect(not moved, f'{label} batch quantity changed')
                    out.append(f'{label} → refused ({code})')
            finally:
                put_back()
            order.refresh_from_db()
            self.expect(order.status not in ('DISPENSED', 'PARTIALLY_DISPENSED'), f'order {order.status}')
            return f"{med.name}, all {len(saved)} batch(es) made unusable: " + ' · '.join(out) + f" ({err(body)})"
        soft_step('K1', 'pharmacist', 'dispense from an expired or quarantined batch', k1)

        def k2():
            order = c['order']
            big, other = list(order.items.select_related('medicine'))[:2]
            have = stock(big.medicine)
            orig = big.prescribed_quantity
            PharmacyDispenseOrderItem.objects.filter(id=big.id).update(prescribed_quantity=have + 5)
            try:
                code, body = dispense(order, [big])
                self.expect(not 200 <= code < 300, f'dispensed {have + 5} of {big.medicine.name} with {have} in stock ({code})')
                self.expect(stock(big.medicine) == have, 'stock moved on a refused dispense')
                before = stock(other.medicine)
                code2, b2 = dispense(order, [other])
                self.expect(200 <= code2 < 300, f'the in-stock medicine could not be dispensed on its own ({code2} {err(b2)})')
                self.expect(before - stock(other.medicine) == other.prescribed_quantity, 'partial dispense moved the wrong stock')
            finally:
                PharmacyDispenseOrderItem.objects.filter(id=big.id).update(prescribed_quantity=orig)
            return f'{have + 5} asked, {have} in stock: refused ({code}: {err(body)}) · the other medicine dispensed alone (partial)'
        soft_step('K2', 'pharmacist', 'dispense more than is in stock', k2)

        def k3():
            order = c['allergy'] = rx_order(allergies=('Penicillin',))
            hit = order.items.filter(has_allergy_conflict=True).select_related('medicine').first()
            self.expect(order.has_allergy_warning and hit, 'Penicillin allergy vs Amoxicillin not flagged on the order')
            self.expect(not order.allergy_override_reason, 'order arrived already overridden')
            code, _ = dispense(order, [hit])
            order.refresh_from_db()
            if 200 <= code < 300:
                raise Fail(f'{hit.medicine.name} dispensed to a Penicillin-allergic patient with no override ({code}); '
                           f'order {order.status}, warning shown but not enforced')
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/override-allergy/', {'reason': ''}, expect=400)
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/override-allergy/', {'reason': 'Prescriber confirmed tolerance'})
            code2, b2 = dispense(order, [hit])
            self.expect(200 <= code2 < 300, f'dispense after a recorded override refused ({code2} {err(b2)})')
            return f'allergy flagged · refused without override ({code}) · override needs a reason · dispensed after override'
        soft_step('K3', 'pharmacist', 'allergy conflict without override', k3)

        def k4():
            order = rx_order()
            item = order.items.first()
            drawer = self.api('pharmacist', 'GET', '/pharmacy/billing/shift-drawer/')
            if drawer.get('has_active_shift'):
                self.api('pharmacist', 'POST', '/pharmacy/billing/shift-drawer/', {
                    'action': 'close', 'physical_cash_count': str(drawer['expected_cash_in_drawer'])})
            code, body = dispense(order, [item])
            order.refresh_from_db()
            if 200 <= code < 300:
                raise Fail(f'dispensed after the counter shift was closed ({code}); order {order.status}: the dispense never checks for an open shift')
            return f'dispense after shift close refused ({code}: {err(body)})'
        soft_step('K4', 'pharmacist', 'dispense after the counter shift is closed', k4)

        def k5():
            order = c.get('allergy') or c['order']
            item = order.items.exclude(is_dispensed=True).select_related('medicine').first() or order.items.select_related('medicine').first()
            other = PharmacyMedicine.objects.exclude(generic_name__iexact=item.medicine.generic_name).filter(is_narcotic=False).first()
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/substitute-item/', {
                'item_id': str(item.id), 'new_medicine_id': str(other.id), 'reason': 'Out of stock'}, expect=400)
            item.refresh_from_db()
            self.expect(item.substituted_medicine_id is None, 'cross-generic swap recorded')
            return f'{item.medicine.name} → {other.name} (different generic) refused (F34)'
        soft_step('K5', 'pharmacist', 'cross-generic substitution', k5)

        # ---- lab
        def qc(code, passed):
            eq = Equipment.objects.get(name=tests[code]['analyzer'])
            self.api('lab_tech', 'POST', f'/lab/equipment/{eq.id}/qc/',
                     {'level': 'Level 1 (normal)', 'lot': f'QC-{stamp}', 'passed': passed, 'note': '' if passed else 'Shift > 2SD'})

        def params(code):
            return {'submit': True, 'parameters': [{'paramName': k, 'observedValue': v} for k, v in tests[code]['values'].items()]}

        def k6():
            pat, vid = visit()
            self.api('doctor', 'POST', f'/opd/visits/{vid}/send-for-tests/', {
                'tests': [{'code': code, 'priority': 'ROUTINE', 'notes': 'Safety'} for code in (CBC, LFT)], 'draft': {'diagnosis': 'Fever'}})
            orders = c['lab'] = {o.test.test_code: o for o in LabOrder.objects.filter(encounter_id=str(vid)).select_related('test')}
            charges = list(BillableChargeItem.objects.filter(patient=pat, department='LAB', status='PENDING'))
            self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {
                'uhid': pat.uhid, 'charge_ids': [str(ch.id) for ch in charges], 'category': 'LAB',
                'split_payments': [{'tender_mode': 'CASH', 'amount': str(sum(ch.total_amount for ch in charges))}]})
            for o in orders.values():
                self.api('nurse', 'POST', f'/lab/orders/{o.id}/collect-sample/', {})
            o = orders[CBC]
            self.api('lab_tech', 'POST', f'/lab/orders/{o.id}/receive-sample/', {})
            qc(CBC, True)
            self.api('lab_tech', 'POST', f'/lab/orders/{o.id}/start-analysis/', {'analyzerName': tests[CBC]['analyzer']})
            qc(CBC, False)  # QC fails while the sample is on the analyzer
            problems = []
            code = self.api_raw('lab_tech', 'POST', f'/lab/orders/{o.id}/results/', params(CBC))[0]
            if 200 <= code < 300:
                problems.append(f'results entered on a failed-QC run ({code})')
                code2 = self.api_raw('pathologist', 'POST', '/lab/reports/approve/', {
                    'orderId': str(o.id), 'remarks': 'Marked leucocytosis, likely bacterial infection.'})[0]
                o.refresh_from_db()
                if 200 <= code2 < 300:
                    problems.append(f'report signed and released while the analyzer QC was failed ({code2}); order {o.status}')
            qc(CBC, True)
            if problems:
                raise Fail(' · '.join(problems))
            return f'QC failed mid-run: results refused ({code}); nothing released'
        soft_step('K6', 'pathologist', 'lab release on failed QC', k6)

        def k7():
            o = c['lab'][CBC]
            o.refresh_from_db()
            if o.status == 'IN_ANALYSIS':
                self.api('lab_tech', 'POST', f'/lab/orders/{o.id}/results/', params(CBC))
            o.refresh_from_db()
            if o.status != 'REPORT_APPROVED':
                self.api('pathologist', 'POST', '/lab/reports/approve/', {'orderId': str(o.id), 'remarks': 'Marked leucocytosis, likely bacterial infection.'})
            rep = LabReport.objects.get(order=o)
            snap = lambda: (rep.approved_at, rep.signature_hash, rep.pathologist_remarks,
                            sorted(LabResult.objects.filter(lab_order=o).values_list('parameter_name', 'observed_value')))
            before = snap()
            codes = [self.api_raw(who, m, f'/lab/reports/{rep.id}/', {'pathologist_remarks': 'edited', 'pathologistRemarks': 'edited'})[0]
                     for who in ('pathologist', 'lab_admin') for m in ('PUT', 'PATCH', 'DELETE')]
            codes += [self.api_raw('pathologist', m, f'/lab/orders/{o.id}/', {'status': 'RESULTS_ENTERED'})[0] for m in ('PUT', 'PATCH', 'DELETE')]
            codes.append(self.api_raw('lab_tech', 'POST', f'/lab/orders/{o.id}/results/', {
                'submit': True, 'parameters': [{'paramName': 'WBC Count', 'observedValue': '9.0'}]})[0])
            rep.refresh_from_db(); o.refresh_from_db()
            self.expect(all(not 200 <= x < 300 for x in codes), f'a signed report or its results could be changed {codes}')
            self.expect(before == snap() and o.status == 'REPORT_APPROVED', 'signed report or results changed')
            return f'{rep.report_number}: edit/delete of the report, the order and the results refused {codes}; amendment is the only path (LB9)'
        soft_step('K7', 'pathologist', 'edit a signed report', k7)

        def k8():
            o = c['lab'][LFT]
            o.refresh_from_db()
            self.expect(o.status in ('SAMPLE_COLLECTED', 'SAMPLE_RECEIVED'), f'LFT {o.status}')
            charge = BillableChargeItem.objects.filter(department='LAB', source_reference_id=str(o.id)).first()
            ch_before = charge and charge.status
            probes = {who: self.api_raw(who, 'POST', f'/lab/orders/{o.id}/cancel/', {'reason': 'Doctor withdrew the test'})[0]
                      for who in ('doctor', 'lab_admin')}
            ev = self.api_raw('doctor', 'POST', '/billing/charges/cancel-event/', {
                'source_reference_id': str(o.id), 'department': 'LAB', 'reason': 'Doctor withdrew the test'})
            o.refresh_from_db()
            if charge:
                charge.refresh_from_db()
            refund = bool(charge and charge.invoice_id and RefundRequest.objects.filter(invoice_id=charge.invoice_id).exists())
            if o.status == 'CANCELLED':
                if refund or (charge and charge.status != ch_before):
                    return f'cancelled after collection · charge {ch_before} → {charge.status} · refund raised: {refund}'
                raise Fail(f'order cancelled after collection but the paid charge ({ch_before}) was neither released nor refunded')
            raise Gap(f'no way to cancel a collected lab order: /lab/orders/<id>/cancel/ answered {probes} · Billing cancel-event '
                      f'({ev[0]}) only touches unpaid charges, so the paid charge stays {charge and charge.status} and no refund is raised')
        soft_step('K8', 'doctor', 'lab order cancelled after collection', k8)

        if failed:
            raise Fail(f"failed: {', '.join(failed)}")
