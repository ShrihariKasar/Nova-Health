"""One command for the local hospital (test plan Phase 0): applies the migrations, then runs every seed that is safe to
run again (department logins, OT theatres and procedures, ED bays, OPD doctor links, staff details). The heavy demo
seeds (seed_demo, seed_radiology_demo) are left out because they add a day of activity each time; pass --demo to add
today's activity as well. LOCAL ONLY: refuses to run against Supabase.

    python manage.py setup_local_hospital [--demo]
"""
from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

SAFE_AGAIN = ['seed_ot', 'seed_ipd_logins', 'seed_emergency_logins', 'seed_radiology', 'seed_opd', 'seed_staff_profiles']


class Command(BaseCommand):
    help = 'Migrate and seed the LOCAL hospital in one go (never runs on Supabase).'

    def add_arguments(self, parser):
        parser.add_argument('--demo', action='store_true', help="also add today's demo activity (seed_demo)")

    def handle(self, *args, **options):
        if settings.DATABASES['default']['ENGINE'] != 'django.db.backends.sqlite3':
            raise CommandError('setup_local_hospital is for the local SQLite database only.')
        call_command('migrate', verbosity=0)
        self.stdout.write('migrations applied')
        for name in SAFE_AGAIN + (['seed_demo'] if options['demo'] else []):
            self.stdout.write(f'== {name}')
            call_command(name, verbosity=0)
        self.stdout.write(self.style.SUCCESS('Local hospital ready. Every demo login uses Password123!'))
