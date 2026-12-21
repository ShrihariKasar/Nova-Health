"""Phase 2 set-up records. Adds rows; changes only: the starting locations are marked provisional (Q6 is still a
proposal), the approval-level setting takes the per-document shape of plan §11, and old transfer requests get the
real location their destination text names (P8). No stock moves; no person is given anything."""
from django.db import migrations

TRANSIT = ('TRANSIT', 'In transit', 'INVENTORY', 'TRANSIT')
# destinations the existing screens offer; wards belong to the IPD build (deferred), so all are provisional
DESTINATIONS = [
    ('PH-CTR1', 'OPD Counter 1', 'PHARMACY', 'COUNTER', ['opd counter 1']),
    ('PH-CTR2', 'OPD Counter 2', 'PHARMACY', 'COUNTER', ['opd counter 2']),
    ('WARD-4B', 'IPD Ward 4B', 'IPD_WARD', 'WARD', ['ipd ward 4b']),
    ('ICU-SAT', 'ICU Satellite', 'IPD_WARD', 'WARD', ['icu satellite']),
    ('ER-DISP', 'Trauma Emergency', 'IPD_WARD', 'WARD', ['trauma emergency']),
]
# plan §11: an amount exactly at a limit is within it; above the last, the hospital's finance authority (provisional, Q9)
LEVELS = {'levels': [['DEPARTMENT_APPROVER', 5000], ['INVENTORY_MANAGER', 25000], ['INVENTORY_DEPARTMENT_ADMIN', 100000]],
          'above': 'FINANCE_AUTHORITY'}
APPROVAL = {k: LEVELS for k in ('requisition', 'purchase_order', 'adjustment', 'write_off', 'exception_purchase')}


def add(apps, schema_editor):
    Department = apps.get_model('organization', 'Department')
    Location = apps.get_model('inventory', 'InventoryLocation')
    Setting = apps.get_model('inventory', 'InventorySetting')
    Transfer = apps.get_model('inventory', 'PharmacyTransferRequest')
    Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Inpatient Care Wards', 'department_type': 'CLINICAL'})
    Location.objects.filter(code__in=['CS', 'PH-STORE', 'PH-VAULT', 'LAB-STORE']).update(provisional=True)
    code, name, dept, kind = TRANSIT
    Location.objects.get_or_create(code=code, defaults={'name': name, 'department': Department.objects.get(code=dept),
                                                        'location_type': kind})
    by_text = {}
    for code, name, dept, kind, texts in DESTINATIONS:
        loc, _ = Location.objects.get_or_create(code=code, defaults={
            'name': name, 'department': Department.objects.get(code=dept), 'location_type': kind, 'provisional': True})
        for t in texts:
            by_text[t] = loc
    Setting.objects.filter(key='approval_levels').update(value=APPROVAL, description=(
        'Approval levels per document in rupees (plan §11, Q9): up to each limit (inclusive) that level approves; '
        'above the last, the finance authority'))
    for tr in Transfer.objects.filter(destination_location__isnull=True):
        loc = by_text.get((tr.destination or '').strip().lower())
        if loc:
            Transfer.objects.filter(pk=tr.pk).update(destination_location=loc)


def remove(apps, schema_editor):
    Location = apps.get_model('inventory', 'InventoryLocation')
    apps.get_model('inventory', 'PharmacyTransferRequest').objects.update(destination_location=None)
    Location.objects.filter(code__in=[d[0] for d in DESTINATIONS] + [TRANSIT[0]]).delete()
    Location.objects.update(provisional=False)


class Migration(migrations.Migration):
    dependencies = [('inventory', '0007_phase2_requisitions_transfers')]
    operations = [migrations.RunPython(add, remove)]
