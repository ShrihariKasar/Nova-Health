"""Phase 1: open one stock balance per batch: controlled items at the Pharmacy Vault, everything else at the Pharmacy
Store, each with opening_quantity = the batch's current available quantity.

To be run ONCE, in the same step that switches the stock service on. It refuses while `stock_service_live` is off,
because until then Pharmacy's existing code changes PharmacyBatch.available_quantity without updating balances and
the rows would go stale at once. --dry-run shows what it would open and writes nothing."""
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction


class Command(BaseCommand):
    help = 'Open a stock balance per batch (phase 1). Refused until the stock service is live.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true')

    def handle(self, *args, dry_run=False, **kw):
        from apps.inventory.models import InventoryLocation, InventorySetting, PharmacyBatch, StockBalance
        live = InventorySetting.objects.filter(key='stock_service_live').values_list('value', flat=True).first()
        if not dry_run and live is not True:
            raise CommandError('Refused: the stock service is not live yet (setting stock_service_live is off). '
                               'PharmacyBatch.available_quantity stays the stock figure. Use --dry-run to preview.')
        store, vault = InventoryLocation.objects.get(code='PH-STORE'), InventoryLocation.objects.get(code='PH-VAULT')
        todo = [b for b in PharmacyBatch.all_batches.select_related('medicine').order_by('id') if not b.balances.exists()]
        n_vault = sum(1 for b in todo if b.medicine.is_narcotic)
        self.stdout.write(f'{len(todo)} batch(es) to open: {len(todo) - n_vault} at {store.code}, {n_vault} at {vault.code} · '
                          f'{sum(b.available_quantity for b in todo)} units')
        if dry_run:
            return
        with transaction.atomic():
            from apps.inventory.stock import home_location
            for b in todo:
                loc = home_location(b)  # medicines: Pharmacy Store / Vault; lab items: Lab Store
                StockBalance.objects.create(batch=b, location=loc, quantity=b.available_quantity,
                                            reserved_quantity=b.reserved_quantity, opening_quantity=b.available_quantity)
        self.stdout.write(self.style.SUCCESS(f'opened {len(todo)} balance(s)'))
