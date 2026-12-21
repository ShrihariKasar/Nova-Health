"""Bring every database up to date after an update (Job 3): the registry, the template and each hospital's database.

    python manage.py migrate_hospitals                 # registry + template + every hospital
    python manage.py migrate_hospitals --hospital HARSH-01
"""
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

from apps.tenancy.db import REGISTRY, close_hospital_connections, use_hospital
from apps.tenancy.models import Hospital


class Command(BaseCommand):
    help = "Migrate the registry, the template and every hospital's database (or one hospital)."

    def add_arguments(self, parser):
        parser.add_argument('--hospital', help='Only this hospital code.')

    def handle(self, *args, **opts):
        code = (opts.get('hospital') or '').strip().upper()
        call_command('migrate', database=REGISTRY, verbosity=0, interactive=False)
        if code:
            hospitals = list(Hospital.objects.filter(code=code))
            if not hospitals:
                raise CommandError(f'No hospital with code {code}.')
        else:
            from apps.tenancy.provision import ensure_template
            ensure_template()
            self.stdout.write('template: up to date')
            from apps.tenancy.provision import migrate_owner_desk
            migrate_owner_desk()
            self.stdout.write('owner desk: up to date')
            hospitals = list(Hospital.objects.all())
        failed = []
        for h in hospitals:
            try:
                with use_hospital(h):
                    call_command('migrate', verbosity=0, interactive=False)
                self.stdout.write(f'{h.code}: up to date')
            except Exception as e:   # one broken hospital must not stop the others
                failed.append(h.code)
                self.stderr.write(f'{h.code}: FAILED · {e}')
        close_hospital_connections()
        if failed:
            raise CommandError(f'Not migrated: {", ".join(failed)}')
