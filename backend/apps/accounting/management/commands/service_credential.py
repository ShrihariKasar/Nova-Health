"""Hospital Admin / CFO tool for service keys that may post financial events (F11).

    python manage.py service_credential create --name "billing gateway" --sources billing,opd --by admin@northhospital.com
    python manage.py service_credential list
    python manage.py service_credential disable --key <key id> --by admin@northhospital.com
The signing secret is printed once on create; it is derived, never stored.
"""
import secrets

from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import RoleType, User
from apps.accounting.models import ServiceCredential
from apps.accounting.service_auth import secret_for

ISSUERS = {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN, RoleType.CFO}


class Command(BaseCommand):
    help = 'Create, list or disable service credentials for signed financial events.'

    def add_arguments(self, parser):
        parser.add_argument('action', choices=['create', 'list', 'disable'])
        parser.add_argument('--name')
        parser.add_argument('--sources', help='comma list of source departments, e.g. billing,opd')
        parser.add_argument('--key')
        parser.add_argument('--by')

    def handle(self, *args, **o):
        if o['action'] == 'list':
            for c in ServiceCredential.objects.order_by('created_at'):
                self.stdout.write(f"{c.key_id}  {c.name:24} {','.join(c.allowed_sources):20} {'active' if c.is_active else 'disabled'}  last used {c.last_used_at or '-'}")
            return
        by = User.objects.filter(email=o['by'] or '').first()
        if not by or not (by.role in ISSUERS or by.is_superuser):
            raise CommandError('--by must be a Hospital Admin or CFO')
        if o['action'] == 'create':
            sources = [x.strip().lower() for x in (o['sources'] or '').split(',') if x.strip()]
            if not (o['name'] and sources):
                raise CommandError('--name and --sources are required')
            c = ServiceCredential.objects.create(key_id=f"svc_{secrets.token_hex(12)}", name=o['name'], allowed_sources=sources, created_by=by)
            self.stdout.write(f"key id: {c.key_id}\nsecret: {secret_for(c.key_id)}\nsources: {','.join(sources)}")
        else:
            n = ServiceCredential.objects.filter(key_id=o['key'] or '').update(is_active=False)
            self.stdout.write(f"disabled {n} key(s)")
