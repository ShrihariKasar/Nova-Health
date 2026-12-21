"""Phase 1: the end-of-day stock check. Read-only. Exit 1 if any problem:
every balance = its opening figure + its movements, for every batch at every location; every batch's total = the sum
of its balances; every batch has a balance; nothing below zero."""
import sys

from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'End-of-day check: stock balance = opening + movements, for every batch at every location.'

    def handle(self, *args, **kw):
        from apps.inventory.models import StockBalance
        from apps.inventory.stock import check_balances
        problems = check_balances()
        for p in problems[:100]:
            self.stdout.write(f'  PROBLEM {p}')
        n = StockBalance.objects.count()
        if problems:
            self.stdout.write(self.style.ERROR(f'{len(problems)} problem(s) in {n} balance(s)'))
            sys.exit(1)
        self.stdout.write(self.style.SUCCESS(f'all {n} balance(s) = opening + movements; every batch total = its balances'))
