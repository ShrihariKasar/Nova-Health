"""Phase 2b: the approval timer for inventory (the AC6 approach). Moves every overdue requisition and emergency purchase
up one approval level; at the top they are flagged once. Safe to run any number of times; meant to be scheduled
hourly (like run_approval_escalation)."""
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'Escalate overdue inventory approvals one level (requisitions, emergency purchases).'

    def handle(self, *args, **kw):
        from apps.inventory.purchasing import escalate_overdue
        done = escalate_overdue()
        for number, frm, to in done:
            self.stdout.write(f'  {number}: {frm} -> {to}' if frm != to else f'  {number}: flagged at {to} (top)')
        self.stdout.write(self.style.SUCCESS(f'{len(done)} approval(s) escalated'))
