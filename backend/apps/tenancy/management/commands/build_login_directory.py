"""Fill the sign-in directory (email/username -> hospital) from every hospital's own logins (Job 3).

    python manage.py build_login_directory                    # every hospital
    python manage.py build_login_directory --hospital HARSH-01

Needed once for hospitals registered before the directory existed; afterwards it is kept up to date automatically.
Emails that already belong to another hospital are left out and listed (one email = one hospital).
"""
from django.core.management.base import BaseCommand, CommandError

from apps.tenancy.db import close_hospital_connections
from apps.tenancy.directory import rebuild
from apps.tenancy.models import Hospital, LoginName


class Command(BaseCommand):
    help = 'Fill the sign-in directory from every hospital\'s logins.'

    def add_arguments(self, parser):
        parser.add_argument('--hospital', help='Only this hospital code.')

    def handle(self, *args, **opts):
        qs = Hospital.objects.all()
        code = (opts.get('hospital') or '').strip().upper()
        if code:
            qs = qs.filter(code=code)
            if not qs.exists():
                raise CommandError(f'No hospital with code {code}.')
        for h in qs:
            conflicts = rebuild(h)
            n = LoginName.objects.filter(hospital=h).count()
            self.stdout.write(f'{h.code}: {n} entries' + (f' · left out (used at another hospital): {", ".join(conflicts)}' if conflicts else ''))
        close_hospital_connections()
