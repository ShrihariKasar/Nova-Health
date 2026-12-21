"""Bed-management D9: free the beds whose 4-hour reservation ran out (never a bed with a patient in it). Screens also
expire reservations whenever they load; run this every 15 minutes on the server so beds come back without a visit."""
from django.core.management.base import BaseCommand

from apps.ipd.bed_requests import expire_due


class Command(BaseCommand):
    help = 'Expire bed reservations past their time and free their beds.'

    def handle(self, *args, **options):
        self.stdout.write(f'{expire_due()} reservation(s) expired')
