"""A bed inside a ward for ED tests that admit to IPD (IPD refuses a bed in no ward, since 885c2c4)."""
from apps.organization.models import Bed, Building, Department, Floor, Ward


def ward_bed(number, tariff):
    b, _ = Building.objects.get_or_create(code='ED-T-B', defaults={'name': 'Test block'})
    f, _ = Floor.objects.get_or_create(building=b, code='ED-T-F1', defaults={'level': 1, 'label': 'Floor 1'})
    dept, _ = Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Inpatient Care Wards'})
    w, _ = Ward.objects.get_or_create(floor=f, code='ED-T-ICU', defaults={'department': dept, 'name': 'ICU', 'ward_type': 'ICU', 'planned_beds': 4})
    return Bed.objects.create(ward=w, bed_number=number, status='AVAILABLE', daily_tariff=tariff)
