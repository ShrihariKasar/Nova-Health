"""Phase 6 set-up rows: the ED tariffs (provisional prices — decision 2 says the final tariff is approved by hospital
management and Finance; Billing admins change them through tariff governance), the ED cash counter, and an MLC
register record for MLC visits that already exist. Adds rows only."""
from decimal import Decimal

from django.db import migrations

TARIFFS = [
    ('ED-FAC-RED', 'ED facility charge · Red (Immediate)', '2000'),
    ('ED-FAC-ORANGE', 'ED facility charge · Orange (Very urgent)', '1500'),
    ('ED-FAC-YELLOW', 'ED facility charge · Yellow (Urgent)', '1000'),
    ('ED-FAC-GREEN', 'ED facility charge · Green (Standard)', '500'),
    ('ED-FAC-BLUE', 'ED facility charge · Blue (Non-urgent)', '300'),
    # procedures: the name is what the ED order says (order sets use these names)
    ('ED-PROC-ECG', 'ECG 12-lead', '300'),
    ('ED-PROC-DRESSING', 'Wound dressing', '250'),
    ('ED-PROC-SUTURE', 'Suturing', '600'),
    ('ED-PROC-NEB', 'Nebulisation', '200'),
    ('ED-PROC-CANNULA', 'IV cannulation', '150'),
    ('ED-PROC-CATHETER', 'Urinary catheterisation', '400'),
    ('ED-PROC-SPLINT', 'Splint application', '500'),
    ('ED-PROC-LAVAGE', 'Gastric lavage', '800'),
    ('ED-PROC-CPR', 'CPR / resuscitation', '3000'),
    ('ED-PROC-INTUBATION', 'Intubation', '2500'),
]


def add(apps, schema_editor):
    Tariff = apps.get_model('billing', 'TariffMaster')
    Counter = apps.get_model('billing', 'BillingCounter')
    for code, name, price in TARIFFS:
        Tariff.objects.get_or_create(code=code, defaults={'name': name, 'department': 'EMERGENCY', 'base_price': Decimal(price),
                                                          'owner_department': 'EMERGENCY'})
    Counter.objects.get_or_create(code='ED-COUNTER', defaults={'name': 'Emergency cash desk', 'station_location': 'EMERGENCY'})
    Visit, Legal = apps.get_model('emergency', 'EdVisit'), apps.get_model('emergency', 'EdLegal')
    n = Legal.objects.count()
    for v in Visit.objects.filter(is_mlc=True, legal__isnull=True).order_by('arrived_at'):
        n += 1
        Legal.objects.create(visit=v, mlc_number=f'ED-MLC-{v.arrived_at:%Y}-{n:04d}', opened_by_id=v.registered_by_id,
                             incident_type='BROUGHT_DEAD' if v.arrival_mode == 'BROUGHT_DEAD' else 'OTHER')


class Migration(migrations.Migration):
    dependencies = [('emergency', '0007_phase6_mlc_register'), ('billing', '0020_pharmacy_cash_counter')]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
