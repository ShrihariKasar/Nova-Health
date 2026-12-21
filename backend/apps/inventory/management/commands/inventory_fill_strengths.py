"""Fill an item's strength from its name where it is blank ("Paracetamol 650 mg tablet" -> "650 mg"), so the doctor
can prescribe by generic name + strength (12 Nov 2026). Never run by a migration.

    DATABASE_URL= python manage.py inventory_fill_strengths            # dry run (default): what would be filled
    DATABASE_URL= python manage.py inventory_fill_strengths --apply    # fill them (audited, one entry per item)

Only items with a blank strength and exactly one strength in the name are filled; anything unclear is listed and left
for the Inventory Manager (Inventory -> Items -> Edit details). On the live database: dry run first, owner's approval."""
import re

from django.core.management.base import BaseCommand
from django.db import connection, transaction

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.inventory.models import PharmacyMedicine

UNIT = r'(?:mg|mcg|µg|g|ml|mL|IU|iu|%|units?)'
NUM = r'(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?'   # 5,000 or 650 or 4.5
STRENGTH = re.compile(rf'(?<![\d,.])({NUM}\s?{UNIT}(?:\s?/\s?(?:{NUM})?\s?{UNIT})?)(?![A-Za-z])')


def strength_in(name):
    """The one strength written in the name, normalised ('650mg' -> '650 mg'); None when there is none or several."""
    found = STRENGTH.findall(name or '')
    if len(found) != 1:
        return None
    return re.sub(r'(\d)\s?([A-Za-zµ%])', r'\1 \2', found[0].strip())


class Command(BaseCommand):
    help = 'Fill blank item strengths from their names (dry run unless --apply).'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true')
        parser.add_argument('--by', default='admin@northhospital.com', help='Who is recorded as running it')

    def handle(self, *args, **o):
        actor = User.objects.filter(email=o['by']).first()
        fill, unclear = [], []
        for m in PharmacyMedicine.all_items.filter(is_active=True, item_type='MEDICINE').order_by('name'):
            if (m.strength or '').strip():
                continue
            s = strength_in(m.name)
            (fill if s else unclear).append((m, s))
        self.stdout.write(f'Database: {connection.vendor} · {len(fill)} to fill · {len(unclear)} unclear (left as they are)')
        for m, s in fill:
            self.stdout.write(f'  {m.item_code:<22} {m.name:<45} -> {s}')
        for m, _ in unclear:
            self.stdout.write(f'  ? {m.item_code:<20} {m.name}')
        if not o['apply']:
            self.stdout.write('Dry run: nothing changed. Add --apply to fill them.')
            return
        with transaction.atomic():
            for m, s in fill:
                m.strength = s
                m.save(update_fields=['strength', 'updated_at'])
                AuditLog.objects.create(action='ITEM_DETAILS_EDITED', entity_name='PharmacyMedicine', entity_id=str(m.id), performed_by=actor,
                                        details={'item': m.item_code, 'before': {'strength': None}, 'after': {'strength': s}, 'source': 'name'})
        self.stdout.write(self.style.SUCCESS(f'Filled {len(fill)} item(s).'))
