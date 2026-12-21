from django.core.management.base import BaseCommand
from django.db.models import Sum

from apps.accounting.models import BankAccount, JournalLine, PaymentBatch


class Command(BaseCommand):
    help = ("F60: read-only. Each bank account's book balance against its ledger account, and released payment batches "
            "with no ledger journal. Nothing is posted or changed: differences are for Accounts to review and correct.")

    def handle(self, *args, **options):
        diffs = 0
        for b in BankAccount.objects.select_related('gl_account').order_by('created_at'):
            if not b.gl_account:
                self.stdout.write(f"{b.bank_name} {b.account_no_masked}: NO LEDGER ACCOUNT · book ₹{b.book_balance:,.2f}")
                diffs += 1
                continue
            a = JournalLine.objects.filter(journal__status='posted', account=b.gl_account).aggregate(d=Sum('debit'), c=Sum('credit'))
            ledger = (a['d'] or 0) - (a['c'] or 0)
            gap = b.book_balance - ledger
            diffs += bool(gap)
            self.stdout.write(f"{b.bank_name} {b.account_no_masked} ({b.gl_account.code}): book ₹{b.book_balance:,.2f} · "
                              f"ledger ₹{ledger:,.2f} · {'MATCH' if not gap else f'DIFFERENCE ₹{gap:,.2f}'}")
        loose = PaymentBatch.objects.filter(status='Released', journal__isnull=True)
        for p in loose:
            self.stdout.write(f"released without a journal: {p.batch_no} {p.batch_type} ₹{p.total_amount:,.2f} "
                              f"(released {p.released_at or 'no date — seeded history'})")
        self.stdout.write(f"{diffs} bank difference(s) · {loose.count()} released batch(es) without a journal")
