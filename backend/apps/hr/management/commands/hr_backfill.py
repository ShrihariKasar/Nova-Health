"""Draft HR worker records for existing staff logins (hr-plan §10.8). Never run by a migration.

    DATABASE_URL= python manage.py hr_backfill                 # dry run (default): what would be created, nothing written
    DATABASE_URL= python manage.py hr_backfill --apply         # create the drafts under one batch id
    DATABASE_URL= python manage.py hr_backfill --undo BF-...   # remove that batch's drafts nobody has touched
    DATABASE_URL= python manage.py hr_backfill --check         # staff logins without a worker record

Drafts carry only the login link, the name and an unambiguous department; engagement type To confirm, employment
status Unknown. Patients never get one; superusers and Super Admin accounts are listed and skipped.
On the live database run only with the owner's approval: dry run first."""
from django.core.management.base import BaseCommand
from django.db import connection

from apps.accounts.models import User
from apps.hr import services


class Command(BaseCommand):
    help = 'Create draft HR worker records for existing staff logins (dry run unless --apply).'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true')
        parser.add_argument('--undo', metavar='BATCH')
        parser.add_argument('--check', action='store_true')
        parser.add_argument('--sync-profiles', action='store_true', help='Sync existing StaffProfile fields into WorkerRecord')
        parser.add_argument('--by', default='admin@northhospital.com', help='Who is recorded as running it')

    def handle(self, *args, **o):
        actor = User.objects.filter(email=o['by']).first()
        self.stdout.write(f'Database: {connection.vendor} · recorded as {actor.email if actor else "system"}')
        if o['sync_profiles']:
            n = services.sync_staff_profiles(actor)
            self.stdout.write(self.style.SUCCESS(f'Synced {n} worker record(s) from StaffProfile.'))
            return
        if o['check']:
            rows = services.logins_without_worker()
            self.stdout.write(f'{len(rows)} staff login(s) without a worker record')
            for r in rows:
                self.stdout.write(f"  {r['email']:<40} {r['role']:<22} {'active' if r['active'] else 'inactive'}")
            return
        if o['undo']:
            r = services.undo_backfill(o['undo'], actor)
            self.stdout.write(self.style.SUCCESS(f"Removed {len(r['removed'])} untouched draft(s)."))
            if r['kept']:
                self.stdout.write(self.style.WARNING(f"Kept {len(r['kept'])} touched by HR: {', '.join(r['kept'])}"))
            return
        r = services.backfill(actor, apply=o['apply'])
        self.stdout.write(f"Already linked: {r['alreadyLinked']} · skipped system accounts: {len(r['skippedSystem'])} "
                          f"({', '.join(r['skippedSystem']) or '—'})")
        self.stdout.write(f"{'Created' if o['apply'] else 'Would create'}: {r['created'] if o['apply'] else len(r['wouldCreate'])} draft(s)")
        if not o['apply']:
            for w in r['wouldCreate']:
                self.stdout.write(f"  {w['email']:<40} {w['role']:<22} {'active' if w['active'] else 'inactive':<9} dept {w['department'] or '— (to confirm)'}")
            self.stdout.write(self.style.WARNING('Dry run: nothing written. Add --apply to create them.'))
        else:
            self.stdout.write(self.style.SUCCESS(f"Batch {r['batch']} (undo with --undo {r['batch']})"))
