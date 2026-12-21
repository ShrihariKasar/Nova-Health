"""Radiology logins (radiology plan phase 1): the Radiology Admin (a Department Admin assigned to RADIOLOGY), a
radiologist, a radiographer and the front desk. Logins only: no studies, machines or prices are invented here.

    DATABASE_URL= python manage.py seed_radiology            # local copy (demo password Password123!)
On the live database, run only with the owner's approval; new logins there must change their password at first sign-in
(--live sets that)."""
from django.core.management.base import BaseCommand

from apps.accounts.models import RoleType, User
from apps.organization import access

LOGINS = [
    ('radiology.admin@northhospital.com', 'Dr. Arvind', 'Rao', RoleType.DEPARTMENT_ADMIN),
    ('radiologist@northhospital.com', 'Dr. Meera', 'Iyer', RoleType.RADIOLOGIST),
    ('radiographer@northhospital.com', 'Kiran', 'Patil', RoleType.RADIOGRAPHER),
    ('radiology.desk@northhospital.com', 'Neha', 'Joshi', RoleType.RADIOLOGY_FRONT_DESK),
]


class Command(BaseCommand):
    help = 'Create the four Radiology logins and assign the Radiology Admin to RADIOLOGY.'

    def add_arguments(self, parser):
        parser.add_argument('--live', action='store_true', help='Temporary password that must be changed at first sign-in')
        parser.add_argument('--password', default='Password123!')
        parser.add_argument('--by', default='admin@northhospital.com', help='Hospital Admin who assigns the department')

    def handle(self, *args, **o):
        actor = User.objects.filter(email=o['by']).first()
        if not actor:
            self.stderr.write(f"No Hospital Admin {o['by']}; nothing done.")
            return
        for email, first, last, role in LOGINS:
            u, created = User.objects.get_or_create(email=email, defaults={'username': email.split('@')[0], 'first_name': first,
                                                                           'last_name': last, 'role': role})
            if created:
                u.set_password(o['password'])
                u.must_change_password = o['live']
                u.save()
            if role == RoleType.DEPARTMENT_ADMIN:
                access.assign(u, 'RADIOLOGY', actor, reason='Radiology Admin')
            self.stdout.write(f"{'created' if created else 'exists '}  {email}  {role}")
