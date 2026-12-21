from django.core.management.base import BaseCommand

from apps.accounting import approval_sla


class Command(BaseCommand):
    help = "AC6: escalate approvals that have waited past their level's time limit (schedule hourly; safe to re-run)."

    def handle(self, *args, **options):
        done = approval_sla.escalate_overdue()
        for d in done:
            self.stdout.write(f"{d['reference_no']}: {d['from']} → {d['to']} ({d['hours_late']}h late) · "
                              f"{d['escalation']} · {d['notified']} notified")
        self.stdout.write(f"{len(done)} overdue approval(s) escalated")
