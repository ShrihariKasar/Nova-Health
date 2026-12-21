"""Phase 5 (prepared): create clearly identified LOCAL TEST accounts (codes TEST-INV-*) and map every posting role to
them, so the daily summary and reconciliation can be exercised. SQLite test copy only; refuses when any real account
is already mapped. Never touches production accounts or switches postings on."""
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

KINDS = {'STOCK': 'asset', 'GRNI': 'liability', 'COST_OF_ISSUES': 'expense', 'CONSUMPTION_EXPENSE': 'expense',
         'WRITE_OFF_EXPENSE': 'expense', 'STOCK_ADJUSTMENT': 'expense', 'PURCHASE_RETURNS': 'liability', 'OPENING_BALANCE': 'equity'}


class Command(BaseCommand):
    help = 'Create TEST-INV- accounts and map the posting roles to them (SQLite test copy only).'

    def handle(self, *args, **kw):
        if connection.vendor != 'sqlite':
            raise CommandError('Refused: test accounts are created only on the SQLite test copy (DATABASE_URL=).')
        from apps.accounting.models import ChartOfAccount
        from apps.inventory.models import InventoryPostingMap
        from apps.inventory.postings import TEST_PREFIX
        real = InventoryPostingMap.objects.filter(account__isnull=False).exclude(account__code__startswith=TEST_PREFIX)
        if real.exists():
            raise CommandError('Refused: real accounts are already mapped; test accounts would replace them.')
        with transaction.atomic():
            for role, kind in KINDS.items():
                acc, _ = ChartOfAccount.objects.get_or_create(code=f'{TEST_PREFIX}{role}', defaults={
                    'name': f'TEST ONLY · inventory {role.lower().replace("_", " ")}', 'type': kind})
                InventoryPostingMap.objects.update_or_create(role=role, defaults={'account': acc, 'note': 'Local test account (not for real books)'})
        self.stdout.write(self.style.SUCCESS(f'{len(KINDS)} roles mapped to {TEST_PREFIX} test accounts. Postings stay switched off.'))
