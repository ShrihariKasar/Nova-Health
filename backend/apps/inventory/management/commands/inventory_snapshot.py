"""Phase 1 M0: record the stock figures before the move, and compare them afterwards.

    manage.py inventory_snapshot --out before.json        # record
    manage.py inventory_snapshot --compare before.json    # every figure must be unchanged (exit 1 if not)

Read-only: it never changes any record."""
import json
import sys
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db.models import Count, F, Sum


def snapshot():
    from apps.pharmacy.models import (PharmacyBatch, PharmacyControlledDrugRegister, PharmacyGoodsReceipt,
                                      PharmacyMedicine, PharmacyPurchaseOrder, PharmacyStockAdjustment,
                                      PharmacyStockTransaction, PharmacySupplier, PharmacyTransferRequest)
    items = {}
    for m in PharmacyMedicine.objects.order_by('item_code'):
        agg = m.batches.aggregate(q=Sum('available_quantity'), v=Sum(F('available_quantity') * F('cost_price')))
        items[m.item_code] = {'quantity': agg['q'] or 0, 'value': str(Decimal(agg['v'] or 0).quantize(Decimal('0.01')))}
    batches = {str(b.id): {'item': b.medicine.item_code, 'batch': b.batch_number, 'available': b.available_quantity,
                           'reserved': b.reserved_quantity, 'status': b.status}
               for b in PharmacyBatch.objects.select_related('medicine').order_by('id')}
    register = {}
    for b in PharmacyBatch.objects.filter(medicine__is_narcotic=True).select_related('medicine').order_by('id'):
        e = PharmacyControlledDrugRegister.objects.filter(batch=b).order_by('-created_at').first()
        register[str(b.id)] = {'batch': b.batch_number, 'register_balance': e.balance_stock_after if e else None,
                               'stock': b.available_quantity}
    open_pos = sorted(PharmacyPurchaseOrder.objects.exclude(status__in=['COMPLETED', 'CANCELLED']).values_list('po_number', flat=True))
    grn = {r['status']: r['n'] for r in PharmacyGoodsReceipt.objects.values('status').annotate(n=Count('id'))}
    return {
        'counts': {'items': PharmacyMedicine.objects.count(), 'suppliers': PharmacySupplier.objects.count(),
                   'batches': len(batches), 'movements': PharmacyStockTransaction.objects.count(),
                   'adjustments': PharmacyStockAdjustment.objects.count(), 'transfers': PharmacyTransferRequest.objects.count(),
                   'purchase_orders': PharmacyPurchaseOrder.objects.count(), 'goods_receipts': sum(grn.values())},
        'totals': {'quantity': sum(i['quantity'] for i in items.values()),
                   'value': str(sum(Decimal(i['value']) for i in items.values()))},
        'items': items, 'batches': batches, 'controlled_register': register,
        'open_purchase_orders': open_pos, 'goods_receipts_by_status': grn,
    }


def lab_snapshot():
    """Phase 3: each Lab item's stock. Before Lab joins: its old number. After: its Lab Store ledger balance, which
    equals the approved counts (a count may differ from the old number; that difference is shown, not hidden)."""
    from django.db.models import Sum
    from apps.lab.models import LabStockItem
    from apps.inventory.models import OpeningCount, StockBalance
    out = {}
    for li in LabStockItem.objects.select_related('inventory_item').order_by('name'):
        row = {'old_record': li.on_hand}
        if li.inventory_item_id:
            row['ledger'] = StockBalance.objects.filter(batch__medicine=li.inventory_item, location__code='LAB-STORE').aggregate(
                q=Sum('quantity'))['q'] or 0
            oc = OpeningCount.objects.filter(item=li.inventory_item).order_by('-raised_at').first()
            row['opening_count'] = oc.status if oc else None
        out[li.name] = row
    return out


def diff(a, b, path=''):
    out = []
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a:
                out.append(f'{path}{k}: added after')
            elif k not in b:
                out.append(f'{path}{k}: missing after')
            else:
                out += diff(a[k], b[k], f'{path}{k}.')
    elif a != b:
        out.append(f'{path.rstrip(".")}: before {a!r}, after {b!r}')
    return out


class Command(BaseCommand):
    help = 'Record (--out) or compare (--compare) the stock figures around the Inventory move (phase 1 M0).'

    def add_arguments(self, parser):
        parser.add_argument('--out')
        parser.add_argument('--compare')
        parser.add_argument('--lab', action='store_true', help='also show each Lab item: old number vs Lab Store ledger')

    def handle(self, *args, out=None, compare=None, lab=False, **kw):
        now = snapshot()
        if lab:
            for name, r in lab_snapshot().items():
                self.stdout.write(f"  lab  {name}: old record {r['old_record']} · ledger {r.get('ledger', '—')} · "
                                  f"opening count {r.get('opening_count') or 'none'}")
        c = now['counts']
        self.stdout.write(f"items {c['items']} · batches {c['batches']} · movements {c['movements']} · "
                          f"quantity {now['totals']['quantity']} · value {now['totals']['value']} · "
                          f"controlled batches {len(now['controlled_register'])} · open POs {len(now['open_purchase_orders'])}")
        if out:
            with open(out, 'w', encoding='utf-8') as f:
                json.dump(now, f, indent=1, sort_keys=True)
            self.stdout.write(f'saved {out}')
        if compare:
            with open(compare, encoding='utf-8') as f:
                before = json.load(f)
            problems = diff(before, now)
            for p in problems[:50]:
                self.stdout.write(f'  DIFFERENT {p}')
            if problems:
                self.stdout.write(self.style.ERROR(f'{len(problems)} figure(s) changed'))
                sys.exit(1)
            self.stdout.write(self.style.SUCCESS('every figure is unchanged'))
