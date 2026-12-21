"""Add an existing hospital database to the shared backend (Job 3 step 3.6), from a COPY of it.

    python manage.py register_hospital --code NORTH-01 --name "North Hospital" --from ../../North-Hospital/backend/north_hospital.sqlite3 --demo
    python manage.py register_hospital --code HARSH-01 --name "Harsh Hospital" --from ../../North-Hospital-client/backend/client_hospital.sqlite3

The source file is only read (SQLite backup API: safe while its own server runs); the copy goes into HMS_HOSPITALS_DIR,
gets any migrations newer than it, and only then is the hospital listed. --demo marks the hospital that keeps demo data
(what HMS_INSTANCE=demo means today). Any failure removes the copy.
"""
import os
import re
from pathlib import Path

from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

from apps.tenancy.db import close_hospital_connections, use_hospital
from apps.tenancy.models import Hospital, HospitalStatus
from apps.tenancy.provision import _copy, _dir


class Command(BaseCommand):
    help = 'Register a hospital from a copy of an existing database.'

    def add_arguments(self, parser):
        parser.add_argument('--code', required=True, help='Hospital code staff type at login, e.g. HARSH-01.')
        parser.add_argument('--name', required=True, help='Hospital name.')
        parser.add_argument('--from', dest='source', required=True, help='The existing SQLite database file (only read).')
        parser.add_argument('--demo', action='store_true', help='This hospital keeps demo data (the demo).')

    def handle(self, *args, **opts):
        code = opts['code'].strip().upper()
        if not re.fullmatch(r'[A-Z0-9][A-Z0-9-]{1,28}', code):
            raise CommandError('The code uses capital letters, digits and "-" only, e.g. HARSH-01.')
        if Hospital.objects.filter(code=code).exists():
            raise CommandError(f'{code} is already registered.')
        source = Path(opts['source']).resolve()
        if not source.is_file():
            raise CommandError(f'No database file at {source}.')
        db_name = f"{code.lower()}.sqlite3"
        target = _dir() / db_name
        if target.exists():
            raise CommandError(f'{target} already exists. Remove it first if it is a leftover.')
        hospital = Hospital(code=code, name=opts['name'].strip(), db_name=db_name, status=HospitalStatus.ACTIVE,
                            demo_data=opts['demo'])
        try:
            _copy(source, target)                                  # the original is only read
            with use_hospital(hospital):
                call_command('migrate', verbosity=0, interactive=False)   # only migrations newer than the copy
            hospital.save()
            from apps.tenancy.directory import rebuild
            conflicts = rebuild(hospital)   # the sign-in directory from this hospital's own logins
            if conflicts:
                raise CommandError('These emails already belong to another hospital (one email = one hospital): '
                                   + ', '.join(conflicts) + '. Change them in one of the hospitals first.')
        except Exception:
            if hospital.pk:
                hospital.delete()
            close_hospital_connections()
            for f in (target, Path(f'{target}-wal'), Path(f'{target}-shm')):
                if f.exists():
                    os.remove(f)
            raise
        close_hospital_connections()
        kind = 'demo data kept' if hospital.demo_data else 'real hospital'
        self.stdout.write(self.style.SUCCESS(f'{code} · {hospital.name} registered ({kind}) from a copy of {source.name}'))
