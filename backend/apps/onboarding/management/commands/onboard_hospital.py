"""The owner sets a client hospital up on this copy (the same routine as the owner form; Phase 3a).

    python manage.py onboard_hospital --name "Sunrise Multispeciality Hospital" --admin admin@sunrise.in --plan HOSPITAL [--extra OT]

Only the hospital name, the Hospital Admin's email and the plan are asked; the admin fills the rest on their setup page.
The admin's one-time password is printed once (email OTP replaces it in the last phase). Refused on the demo copy and on
a copy that already has a hospital."""
from django.core.management.base import BaseCommand, CommandError

from apps.onboarding import modules, setup


class Command(BaseCommand):
    help = 'Set a client hospital up on this copy: hospital name, Hospital Admin email, plan.'

    def add_arguments(self, parser):
        parser.add_argument('--name', required=True, help='Hospital name (the admin can change it later)')
        parser.add_argument('--admin', required=True, help="The Hospital Admin's email (their sign-in)")
        parser.add_argument('--plan', required=True, choices=list(modules.PLANS), type=str.upper)
        parser.add_argument('--extra', action='append', default=[], type=str.upper, choices=modules.ADD_ONS,
                            help='An add-on module beyond the plan (repeat for more)')

    def handle(self, *args, **o):
        try:
            r = setup.create_hospital({'hospitalName': o['name'], 'adminEmail': o['admin'], 'plan': o['plan'], 'extraModules': o['extra']},
                                      via='command')
        except setup.SetupError as e:
            raise CommandError('\n'.join(f'{k or "setup"}: {v}' for k, v in e.errors.items()))
        w = self.stdout.write
        w(self.style.SUCCESS(f"{r['hospital']['name']} is set up ({r['plan']} plan)."))
        w(f"Modules on: {', '.join(m['name'] for m in r['modules'])}")
        if r['addedForANeed']:
            w(f"Added because another module needs them: {', '.join(m['name'] for m in r['addedForANeed'])}")
        w(f"Hospital Admin sign-in: {r['admin']['email']}")
        w(self.style.WARNING(f"One-time password (shown once; they set their own at first sign-in): {r['admin']['oneTimePassword']}"))
