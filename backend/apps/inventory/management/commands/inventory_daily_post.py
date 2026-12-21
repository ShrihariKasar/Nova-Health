"""Phase 5 (prepared, switched off): preview or post one day's stock summary to the accounts ledger.

    DATABASE_URL= python manage.py inventory_daily_post --day 2026-10-24 --dry-run   # show the journal, post nothing
    DATABASE_URL= python manage.py inventory_daily_post --day 2026-10-24 --as admin@northhospital.com

Posting is refused while `postings_enabled` is off, and to anything but TEST-INV- accounts until Accounts approves."""
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = 'Preview (--dry-run) or post one day of stock to the accounts ledger.'

    def add_arguments(self, parser):
        parser.add_argument('--day', required=True)
        parser.add_argument('--dry-run', action='store_true')
        parser.add_argument('--as', dest='as_email')

    def handle(self, *args, day, dry_run=False, as_email=None, **kw):
        from apps.inventory import postings
        s = postings.summarize(day)
        for ln in s['lines']:
            self.stdout.write(f"  {ln['role']:<20} Dr {ln['debit']:>12}   Cr {ln['credit']:>12}")
        self.stdout.write(f"  movements: {s['counts']} · transfers net {s['transfer_net']}")
        r = postings.readiness()
        self.stdout.write(f"  postings_enabled={r['postings_enabled']} · production_approved={r['production_approved']} · unmapped: "
                          f"{[x['role'] for x in r['roles'] if not x['account']] or 'none'}")
        if dry_run:
            return
        from apps.accounts.models import User
        user = User.objects.filter(email=as_email, is_active=True).first() if as_email else None
        if not user:
            raise CommandError('Name the person posting it: --as <email>.')
        try:
            rec = postings.post_day(day, user)
        except postings.PostingBlocked as e:
            raise CommandError(f'Blocked: {e}')
        self.stdout.write(self.style.SUCCESS(f'{rec.day}: {rec.status} · {rec.journal.reference_no if rec.journal_id else "no journal"}'))
