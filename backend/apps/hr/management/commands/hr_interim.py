"""One-time set-up of the interim HR Admin (hr-plan §10.7): grants the named Hospital Admin the default interim HR
capabilities (no identity or bank access), recorded and audited. Refused if interim authority is already active or a
real HR Admin login exists — then use the HR workspace's Authority screen.

    DATABASE_URL= python manage.py hr_interim --user admin@northhospital.com --by superadmin@northhospital.com
"""
from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import RoleType, User
from apps.hr import access, services
from apps.hr.models import HrAuthorityGrant


class Command(BaseCommand):
    help = 'Grant the interim HR Admin capabilities to a named Hospital Admin (one-time, audited).'

    def add_arguments(self, parser):
        parser.add_argument('--user', required=True, help='The Hospital Admin who acts as HR Admin for now')
        parser.add_argument('--by', required=True, help='Who authorises it (a Super Admin or another Hospital Admin)')
        parser.add_argument('--reason', default='Interim HR Admin until an HR Admin joins')

    def handle(self, *args, **o):
        u = User.objects.filter(email=o['user'], is_active=True).first()
        by = User.objects.filter(email=o['by'], is_active=True).first()
        if not u or u.role != RoleType.HOSPITAL_ADMIN:
            raise CommandError('--user must be an active Hospital Admin login.')
        if not by or not by.role in (RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN) or by.id == u.id:
            raise CommandError('--by must be a different Super Admin or Hospital Admin.')
        if HrAuthorityGrant.objects.filter(interim=True, ended_at__isnull=True).exists():
            raise CommandError('Interim HR authority is already active: change it from the HR Authority screen.')
        if User.objects.filter(role=RoleType.HR_ADMIN, is_active=True).exists():
            raise CommandError('An HR Admin login exists: no interim authority is needed.')
        made = services.grant(by, u.id, access.INTERIM_DEFAULT, o['reason'], interim=True, bootstrap=True)
        self.stdout.write(self.style.SUCCESS(f'{u.email} now holds: {", ".join(g.capability for g in made)} (interim, audited).'))
