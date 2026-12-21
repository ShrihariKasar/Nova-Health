"""Escalate unacknowledged radiology critical findings (schedule every 5 minutes; safe to re-run)."""
from django.core.management.base import BaseCommand

from apps.radiology.reporting import escalate_overdue


class Command(BaseCommand):
    help = 'Escalate overdue radiology critical-finding call-backs, one tier at a time.'

    def handle(self, *args, **o):
        self.stdout.write(f'{escalate_overdue()} escalation tier(s) recorded')
