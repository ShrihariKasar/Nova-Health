from django.core.management.base import BaseCommand

from apps.lab import callback_escalation


class Command(BaseCommand):
    help = "LB8: escalate critical call-backs not read back within their window (schedule every 5 minutes; safe to re-run)."

    def handle(self, *args, **options):
        done = callback_escalation.escalate_overdue()
        for d in done:
            who = ', '.join(d['notified']) or 'no one available'
            self.stdout.write(f"{d['order']}: tier {d['tier']} after {d['minutes_open']} min -> {who}")
        self.stdout.write(f"{len(done)} escalation(s)")
