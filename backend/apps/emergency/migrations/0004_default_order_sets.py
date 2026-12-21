"""The six starter order sets from the emergency plan §2 (doctor one-tap bundles). The ED in-charge edits them."""
from django.db import migrations

SETS = [
    ('CHEST_PAIN', 'Chest pain', [
        ('PROCEDURE', 'ECG 12-lead', 'Within 10 min of arrival'),
        ('LAB', 'Troponin I', 'STAT'),
        ('LAB', 'CBC', ''),
        ('LAB', 'Serum electrolytes', ''),
        ('IMAGING', 'Chest X-ray', 'Portable AP'),
        ('DRUG', 'Aspirin 300 mg', 'Chewed, once'),
        ('DRUG', 'GTN 0.4 mg', 'Sublingual, if SBP > 90'),
    ]),
    ('TRAUMA', 'Trauma', [
        ('NURSING', 'Two large-bore IV lines', ''),
        ('LAB', 'Blood group & cross-match', '2 units'),
        ('LAB', 'CBC', ''),
        ('IMAGING', 'FAST ultrasound', 'Bedside'),
        ('IMAGING', 'X-ray chest & pelvis', 'Portable'),
        ('DRUG', 'Tetanus toxoid 0.5 ml', 'IM'),
    ]),
    ('STROKE', 'Stroke', [
        ('LAB', 'Random blood sugar', 'Bedside'),
        ('IMAGING', 'CT brain (plain)', 'STAT'),
        ('LAB', 'CBC', ''),
        ('LAB', 'PT / INR', ''),
        ('PROCEDURE', 'ECG 12-lead', ''),
        ('NURSING', 'Nil by mouth, swallow screen', ''),
    ]),
    ('SEPSIS', 'Sepsis', [
        ('LAB', 'Blood culture', 'Before antibiotics'),
        ('LAB', 'Serum lactate', ''),
        ('LAB', 'CBC', ''),
        ('DRUG', 'Ceftriaxone 2 g', 'IV, within 1 hour'),
        ('DRUG', 'Normal saline 30 ml/kg', 'IV bolus'),
        ('NURSING', 'Urine output monitoring', 'Hourly'),
    ]),
    ('POISONING', 'Poisoning', [
        ('LAB', 'Serum cholinesterase', ''),
        ('LAB', 'ABG', ''),
        ('PROCEDURE', 'ECG 12-lead', ''),
        ('DRUG', 'Activated charcoal 50 g', 'Oral, if < 1 hour and airway safe'),
        ('NURSING', 'Keep sample of poison / container', 'MLC'),
    ]),
    ('FEVER', 'Fever', [
        ('LAB', 'CBC', ''),
        ('LAB', 'Malaria antigen', ''),
        ('LAB', 'Dengue NS1', ''),
        ('DRUG', 'Paracetamol 1 g', 'Oral / IV'),
        ('NURSING', 'Tepid sponging', 'If temp > 39'),
    ]),
]


def add(apps, schema_editor):
    Set = apps.get_model('emergency', 'EdOrderSet')
    Item = apps.get_model('emergency', 'EdOrderSetItem')
    for n, (code, name, items) in enumerate(SETS, 1):
        s, created = Set.objects.get_or_create(code=code, defaults={'name': name, 'sort_order': n})
        if created:
            for i, (kind, item, instr) in enumerate(items, 1):
                Item.objects.create(order_set=s, kind=kind, name=item, instructions=instr, sort_order=i)


def remove(apps, schema_editor):
    apps.get_model('emergency', 'EdOrderSet').objects.filter(code__in=[s[0] for s in SETS]).delete()


class Migration(migrations.Migration):
    dependencies = [('emergency', '0003_phase3_orders')]
    operations = [migrations.RunPython(add, remove)]
