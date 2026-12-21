"""Remove a test hospital whole (14 Dec 2026): its database file (with -wal / -shm), its sign-in names and its sign-up
request. Nothing else is shared with other hospitals, so no other hospital is touched.

    python manage.py remove_hospital HARSH-01                       preview only: shows what would go, deletes nothing
    python manage.py remove_hospital HARSH-01 --confirm HARSH-01    backs up, then removes

The backup (a consistent copy of the hospital file and of the registry) goes to backups/hospitals/ first, and each
removal is written to removed-hospitals.log there. Protected hospitals (PROTECTED, and any hospital that keeps demo
data) are always refused. Stop the server first: Windows cannot delete a database file the server has open."""
import os
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connections, transaction
from django.utils import timezone

from apps.tenancy.db import REGISTRY, close_hospital_connections
from apps.tenancy.models import Hospital, HospitalRequest
from apps.tenancy.provision import _copy

# real hospitals this command never removes
PROTECTED = {'SAIYADRI-01', 'NORTH-01'}


class Command(BaseCommand):
    help = 'Remove a test hospital (preview first; --confirm CODE to remove, after a backup).'

    def add_arguments(self, parser):
        parser.add_argument('code', help='The hospital code, e.g. HARSH-01.')
        parser.add_argument('--confirm', default='', help='Type the same code again to remove it.')
        parser.add_argument('--backup-dir', default=str(Path(settings.BASE_DIR) / 'backups' / 'hospitals'))

    def handle(self, *args, **opts):
        code = opts['code'].strip().upper()
        hospital = Hospital.objects.filter(code=code).first()
        if hospital is None:
            raise CommandError(f'No hospital {code} in the registry.')
        if code in PROTECTED or hospital.demo_data or hospital.db_name.startswith('_'):
            raise CommandError(f'{code} is protected: this command never removes it.')
        path = Path(settings.HMS_HOSPITALS_DIR) / hospital.db_name
        extras = [Path(f'{path}-wal'), Path(f'{path}-shm')]
        logins = hospital.login_names.count()
        requests = HospitalRequest.objects.filter(hospital_code=code)
        size = f'{path.stat().st_size / 1024 / 1024:.1f} MB' if path.exists() else 'no file'
        self.stdout.write(f'{code} · {hospital.name}\n'
                          f'  database file: {path} ({size})\n'
                          f'  {logins} sign-in name{"" if logins == 1 else "s"}, '
                          f'{requests.count()} sign-up request{"" if requests.count() == 1 else "s"}')
        if not opts['confirm']:
            self.stdout.write(f'Preview only. Nothing was deleted. To remove it: --confirm {code}')
            return
        if opts['confirm'].strip().upper() != code:
            raise CommandError(f'To remove {code}, type the same code after --confirm.')

        # 1. backups first: the hospital and the registry as they are now
        backups = Path(opts['backup_dir'])
        backups.mkdir(parents=True, exist_ok=True)
        stamp = timezone.localtime().strftime('%Y%m%d-%H%M%S')
        close_hospital_connections()
        saved = backups / f'{path.stem}-{stamp}.sqlite3'
        if path.exists():
            _copy(path, saved)
        _copy(Path(connections[REGISTRY].settings_dict['NAME']), backups / f'registry-before-{code}-{stamp}.sqlite3')

        # 2. the file goes first: if the server still has it open, stop here with nothing changed
        try:
            for f in (path, *extras):
                if f.exists():
                    os.remove(f)
        except PermissionError as e:
            if not path.exists() and saved.exists():
                _copy(saved, path)
            raise CommandError(f'{e.filename} is in use. Stop the server, then run this again. Nothing was removed.')

        # 3. then the registry rows (sign-in names go with the hospital); put the file back if this fails
        try:
            with transaction.atomic(using=REGISTRY):
                requests.delete()
                hospital.delete()
        except Exception:
            if saved.exists():
                _copy(saved, path)
            raise
        with open(backups / 'removed-hospitals.log', 'a', encoding='utf-8') as log:
            log.write(f'{timezone.localtime().isoformat()} removed {code} ({hospital.name}), {logins} sign-in names; '
                      f'backup {saved.name}\n')
        self.stdout.write(self.style.SUCCESS(f'{code} removed. Backup: {saved}'))
