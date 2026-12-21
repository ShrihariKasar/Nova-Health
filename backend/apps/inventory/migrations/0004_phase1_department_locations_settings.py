"""Phase 1 set-up records (central inventory plan §6.1, §7.2, §19.2). Adds rows only; changes no existing row.
No person is given a department or a profile here: that is a Hospital Admin action."""
from django.db import migrations

# Q6 (provisional): the starting locations
LOCATIONS = [
    ('CS', 'Central Store', 'INVENTORY', 'CENTRAL_STORE', False),
    ('PH-STORE', 'Pharmacy Store', 'PHARMACY', 'DEPARTMENT_STORE', False),
    ('PH-VAULT', 'Pharmacy Vault', 'PHARMACY', 'VAULT', True),
    ('LAB-STORE', 'Lab Store', 'LAB', 'DEPARTMENT_STORE', False),
]

# (key, value, description, provisional)
SETTINGS = [
    ('approval_levels', {'manager_upto': 5000, 'department_admin_upto': 25000, 'hospital_admin_upto': 100000},
     'Approval limits in rupees (Q9) until the delegation-of-authority policy replaces them', True),
    ('split_check_days', 7, 'Window for catching one need split into several small requests (Q7)', True),
    ('reservation_hours', 24, 'How long stock stays reserved for an unpaid prescription, then released (Q11)', True),
    ('valuation_method', 'ACTUAL_BATCH_COST', 'Stock value = quantity × the batch\'s actual cost (plan §10.6)', True),
    ('reorder_defaults', {'use_item_reorder_level': True}, 'Reorder rules per location come in phase 2', True),
    ('postings_enabled', False, 'Send the daily stock summary to Accounts (Q10). Off until Accounts approves (phase 5)', True),
    ('cost_centre_code', '', 'The store\'s cost centre. Blank until Accounts chooses it (Q2–Q5, P16)', True),
    ('stock_service_live', False, 'Stock balances per location are live (set by the stock-service step). Until then '
     'PharmacyBatch.available_quantity is the stock figure', False),
]


def add(apps, schema_editor):
    Department = apps.get_model('organization', 'Department')
    Location = apps.get_model('inventory', 'InventoryLocation')
    Setting = apps.get_model('inventory', 'InventorySetting')
    Department.objects.get_or_create(code='INVENTORY', defaults={'name': 'Materials Management', 'department_type': 'SUPPORT'})
    for code in ('PHARMACY', 'LAB'):  # exist on every database from organization 0003; kept safe for a bare one
        Department.objects.get_or_create(code=code, defaults={'name': code.title(), 'department_type': 'SUPPORT'})
    for code, name, dept, kind, restricted in LOCATIONS:
        Location.objects.get_or_create(code=code, defaults={'name': name, 'department': Department.objects.get(code=dept),
                                                            'location_type': kind, 'is_restricted': restricted})
    for key, value, desc, prov in SETTINGS:
        Setting.objects.get_or_create(key=key, defaults={'value': value, 'description': desc, 'provisional': prov})


def remove(apps, schema_editor):
    apps.get_model('inventory', 'InventorySetting').objects.filter(key__in=[s[0] for s in SETTINGS]).delete()
    apps.get_model('inventory', 'InventoryLocation').objects.filter(code__in=[l[0] for l in LOCATIONS]).delete()
    # the INVENTORY department row is left in place on rollback (assignments may point at it)


class Migration(migrations.Migration):
    dependencies = [('inventory', '0003_phase1_locations_settings_profiles'), ('organization', '0003_core_departments')]
    operations = [migrations.RunPython(add, remove)]
