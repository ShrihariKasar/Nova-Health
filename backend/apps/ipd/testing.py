"""Test helper: make users IPD staff the way the hospital does it, by an active IPD_WARD department assignment."""
from apps.accounts.models import RoleType, User
from apps.organization.models import Department, StaffDepartmentAssignment


def assign_ipd(*users):
    dept, _ = Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Inpatient Care Wards'})
    by = User.objects.filter(role=RoleType.HOSPITAL_ADMIN).first() or users[0]
    for u in users:
        StaffDepartmentAssignment.objects.get_or_create(user=u, department=dept, is_active=True, defaults={'assigned_by': by})


def reserve_bed(patient, bed, by=None):
    """Bed-management Phase 4: an admission goes into a bed the Ward Manager reserved for the patient. Tests that admit
    reserve first, the way the ward does (a RESERVED request on a RESERVED bed); returns the request id to admit with."""
    from datetime import timedelta
    from django.utils import timezone
    from apps.organization.models import Bed, BedStatus
    from apps.patients.models import Patient
    from .models import BedRequest
    patient = patient if isinstance(patient, Patient) else Patient.objects.get(id=patient)
    bed = bed if isinstance(bed, Bed) else Bed.objects.get(id=bed)
    by = by or User.objects.filter(role=RoleType.HOSPITAL_ADMIN).first() or User.objects.create_user(
        username='reserver', email='reserver@t.test', password='x', role=RoleType.WARD_MANAGER)
    Bed.objects.filter(id=bed.id).update(status=BedStatus.RESERVED)
    n = BedRequest.objects.count() + 1
    req = BedRequest.objects.create(request_number=f'BR-TEST-{n:04d}', patient=patient, requested_by=by, status='RESERVED', bed=bed,
                                    reserved_by=by, reserved_at=timezone.now(), expires_at=timezone.now() + timedelta(hours=4))
    return str(req.id)


def price_bed_types(price='1500.00'):
    """Billing prices every bed type. A client hospital admits or moves a patient only into a bed Billing has priced
    (views.py bed-price check, test_bed_price_gate.py); tests that admit set the prices first, as Billing would."""
    from decimal import Decimal
    from apps.billing.models import TariffMaster
    from apps.organization.models import BED_TYPE_TARIFF
    for code in sorted(set(BED_TYPE_TARIFF.values())):
        TariffMaster.objects.get_or_create(code=code, defaults={'name': f'{code} bed (per day)', 'department': 'IPD',
                                                                'base_price': Decimal(price), 'is_active': True})
