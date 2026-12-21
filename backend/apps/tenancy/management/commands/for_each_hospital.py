"""Run any management command once per hospital, inside that hospital's database (Job 3). Scheduled jobs use this so
they run for every hospital without changing the job itself.

    python manage.py for_each_hospital <command> [its arguments…]
    python manage.py for_each_hospital --hospital HARSH-01 <command> [its arguments…]

Active hospitals only. One hospital failing does not stop the others; the command reports which ones failed.
"""
import argparse

from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

from apps.tenancy.db import close_hospital_connections, use_hospital
from apps.tenancy.models import Hospital, HospitalStatus

NOT_PER_HOSPITAL = {'migrate', 'migrate_hospitals', 'for_each_hospital', 'makemigrations', 'runserver', 'test', 'flush'}
# demo data commands (the same rule as manage.py's guard): only ever in a hospital that keeps demo data
DEMO_ONLY = {'setup_local_hospital', 'inventory_posting_test_setup'}


def demo_only(name):
    return name.startswith('seed_') or name in DEMO_ONLY


class Command(BaseCommand):
    help = 'Run a management command once per active hospital, inside its own database.'

    def add_arguments(self, parser):
        parser.add_argument('--hospital', help='Only this hospital code.')
        parser.add_argument('command_name', help='The command to run.')
        # everything after the command name is that command's own, options included (e.g. -c, --date)
        parser.add_argument('command_args', nargs=argparse.REMAINDER, help='Its arguments and options.')

    def handle(self, *args, **opts):
        name = opts['command_name']
        if name in NOT_PER_HOSPITAL:
            raise CommandError(f'{name} is not run per hospital (use migrate_hospitals to migrate them).')
        qs = Hospital.objects.filter(status=HospitalStatus.ACTIVE)
        code = (opts.get('hospital') or '').strip().upper()
        if code:
            qs = qs.filter(code=code)
            if not qs.exists():
                raise CommandError(f'No active hospital with code {code}.')
        failed = []
        for h in qs:
            self.stdout.write(f'--- {h.code}')
            if demo_only(name) and not h.demo_data:
                self.stdout.write(f'{h.code}: skipped ({name} adds demo data; this is a real hospital)')
                continue
            try:
                with use_hospital(h):
                    call_command(name, *opts['command_args'], stdout=self.stdout, stderr=self.stderr)
            except Exception as e:   # one hospital failing must not stop the others
                failed.append(h.code)
                self.stderr.write(f'{h.code}: FAILED · {e}')
        close_hospital_connections()
        if failed:
            raise CommandError(f'Failed for: {", ".join(failed)}')
