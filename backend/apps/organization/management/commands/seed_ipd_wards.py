"""Management command: seed_ipd_wards

Seeds the standard hospital campus wards, categorized beds with biomedical machinery capability flags,
daily bed tariffs in Billing TariffMaster, and initial biomedical device allocations.
Compliant with IPD Master Plan Phase 1 and HMS Design Bible Section 19.
"""

from decimal import Decimal
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.organization.models import Building, Floor, Ward, Bed, BedStatus, Department
from apps.billing.models import TariffMaster
from apps.ipd.models import BedsideBiomedicalDeviceAllocation, DeviceType, DeviceAllocationStatus


class Command(BaseCommand):
    help = 'Seeds standard campus wards, categorized beds with machine flags, tariffs, and biomedical allocations'

    def handle(self, *args, **options):
        self.stdout.write(self.style.NOTICE("==> Seeding Inpatient Department (IPD) Phase 1: Wards, Beds & Tariffs..."))
        with transaction.atomic():
            self._seed_tariffs()
            building, floors = self._seed_campus_structure()
            wards, beds = self._seed_wards_and_beds(floors)
            self._seed_device_allocations(beds)

        self.stdout.write(self.style.SUCCESS("==> Successfully seeded IPD Phase 1 Foundation!"))

    def _seed_tariffs(self):
        """Seeds billing TariffMaster entries for IPD beds and movable biomedical machinery."""
        tariffs_data = [
            # Bed Daily Tariffs
            {
                'code': 'BED-GEN-01',
                'name': 'General Multi-Bed Ward (Daily Tariff)',
                'department': 'IPD',
                'owner_department': 'IPD',
                'base_price': Decimal('1500.00'),
                'gst_rate': Decimal('0.00'),
            },
            {
                'code': 'BED-SEMI-01',
                'name': 'Semi-Private Twin Sharing Room (Daily Tariff)',
                'department': 'IPD',
                'owner_department': 'IPD',
                'base_price': Decimal('2800.00'),
                'gst_rate': Decimal('0.00'),
            },
            {
                'code': 'BED-DLX-01',
                'name': 'Deluxe Single Suite (Daily Tariff)',
                'department': 'IPD',
                'owner_department': 'IPD',
                'base_price': Decimal('6500.00'),
                'gst_rate': Decimal('0.00'),
            },
            {
                'code': 'BED-HDU-01',
                'name': 'High Dependency Unit (HDU Bed Daily Tariff)',
                'department': 'IPD',
                'owner_department': 'IPD',
                'base_price': Decimal('4500.00'),
                'gst_rate': Decimal('0.00'),
            },
            {
                'code': 'BED-ICU-01',
                'name': 'Intensive Care Unit (ICU Life-Support Bed Tariff)',
                'department': 'IPD',
                'owner_department': 'IPD',
                'base_price': Decimal('9500.00'),
                'gst_rate': Decimal('0.00'),
            },
            {
                'code': 'BED-NICU-01',
                'name': 'Neonatal ICU Radiant Warmer / Incubator (Daily Tariff)',
                'department': 'IPD',
                'owner_department': 'IPD',
                'base_price': Decimal('8000.00'),
                'gst_rate': Decimal('0.00'),
            },
            {
                'code': 'BED-ISO-01',
                'name': 'Negative Pressure Bio-Isolation Room (Daily Tariff)',
                'department': 'IPD',
                'owner_department': 'IPD',
                'base_price': Decimal('7200.00'),
                'gst_rate': Decimal('0.00'),
            },
            {
                'code': 'BED-DAY-01',
                'name': 'Daycare Short-Stay / Dialysis Bed (Daily Tariff)',
                'department': 'IPD',
                'owner_department': 'IPD',
                'base_price': Decimal('1200.00'),
                'gst_rate': Decimal('0.00'),
            },
            # Movable Biomedical Equipment Rentals
            {
                'code': 'EQ-VENT-01',
                'name': 'Mechanical Ventilator Life-Support Driver (24-Hour Rental)',
                'department': 'IPD',
                'owner_department': 'BIOMEDICAL',
                'base_price': Decimal('3000.00'),
                'gst_rate': Decimal('12.00'),
            },
            {
                'code': 'EQ-BIPAP-01',
                'name': 'BiPAP / CPAP Non-Invasive Ventilation Unit (24-Hour Rental)',
                'department': 'IPD',
                'owner_department': 'BIOMEDICAL',
                'base_price': Decimal('1500.00'),
                'gst_rate': Decimal('12.00'),
            },
            {
                'code': 'EQ-PUMP-01',
                'name': 'Volumetric IV Infusion Pump Driver (24-Hour Rental)',
                'department': 'IPD',
                'owner_department': 'BIOMEDICAL',
                'base_price': Decimal('500.00'),
                'gst_rate': Decimal('12.00'),
            },
            {
                'code': 'EQ-SYRP-01',
                'name': 'Precision Syringe Driver Micro-Pump (24-Hour Rental)',
                'department': 'IPD',
                'owner_department': 'BIOMEDICAL',
                'base_price': Decimal('400.00'),
                'gst_rate': Decimal('12.00'),
            },
            {
                'code': 'EQ-MONITOR-01',
                'name': 'Multipara Bedside Vital Signs Monitor (24-Hour Rental)',
                'department': 'IPD',
                'owner_department': 'BIOMEDICAL',
                'base_price': Decimal('800.00'),
                'gst_rate': Decimal('12.00'),
            },
            {
                'code': 'EQ-AIRMAT-01',
                'name': 'Alternating Pressure Anti-Decubitus Air Mattress (24-Hour Rental)',
                'department': 'IPD',
                'owner_department': 'BIOMEDICAL',
                'base_price': Decimal('350.00'),
                'gst_rate': Decimal('12.00'),
            },
        ]

        count = 0
        for item in tariffs_data:
            obj, created = TariffMaster.objects.update_or_create(
                code=item['code'],
                defaults={
                    'name': item['name'],
                    'department': item['department'],
                    'owner_department': item['owner_department'],
                    'base_price': item['base_price'],
                    'gst_rate': item['gst_rate'],
                    'is_active': True,
                }
            )
            count += 1
        self.stdout.write(f"  [+] Seeded {count} IPD Bed & Biomedical Equipment Tariffs into Billing TariffMaster.")

    def _seed_campus_structure(self):
        """Creates or gets Tower A and standard clinical floors."""
        b, _ = Building.objects.get_or_create(
            code='TOWER-A',
            defaults={
                'name': 'Main Clinical Hospital Tower',
                'building_type': 'Main Clinical Hospital Tower',
                'total_floors': 6,
                'basements': 1,
                'central_oxygen': True,
                'stretcher_lifts': 4,
                'is_active': True,
            }
        )

        floors_config = [
            (0, 'F0', 'Ground Floor - Emergency & Day Holding', 'East Wing'),
            (1, 'F1', 'Level 1 - Ambulatory & Semi-Private Wing', 'Central Core'),
            (2, 'F2', 'Level 2 - General Inpatient Wards', 'North & South Wings'),
            (3, 'F3', 'Level 3 - Mother & Child Pavilion', 'West Wing'),
            (4, 'F4', 'Level 4 - Critical Care & ICUs', 'Critical Care Complex'),
            (5, 'F5', 'Level 5 - Deluxe & Executive Suites', 'Skyline Wing'),
        ]

        floors = {}
        for level, code, label, wing in floors_config:
            f, _ = Floor.objects.get_or_create(
                building=b,
                code=code,
                defaults={
                    'level': level,
                    'label': label,
                    'wing': wing,
                    'is_active': True,
                }
            )
            floors[code] = f

        self.stdout.write("  [+] Verified campus tower and 6 clinical floors.")
        return b, floors

    def _seed_wards_and_beds(self, floors):
        """Creates standard wards with realistic acuity, ratios, and beds."""
        clinical_dept = Department.objects.filter(code='IPD').first()
        if not clinical_dept:
            clinical_dept = Department.objects.filter(is_active=True).first()

        wards_spec = [
            {
                'code': 'WARD-MED-GEN',
                'name': 'Male Medical Ward',
                'floor': floors['F2'],
                'ward_type': 'General Ward',
                'gender_allocation': 'MALE_ONLY',
                'nurse_in_charge': 'Sr. Staff Nurse Sarah Jenkins',
                'nurse_ratio': '1:5',
                'acuity_level': 'STANDARD',
                'beds': [
                    ('MED-B01', 'STANDARD', BedStatus.OCCUPIED, Decimal('1500.00'), 'BED-GEN-01', 'UHID-1049', 'James Sullivan', False, False, True, True, False, False),
                    ('MED-B02', 'STANDARD', BedStatus.AVAILABLE, Decimal('1500.00'), 'BED-GEN-01', None, None, False, False, True, True, False, False),
                    ('MED-B03', 'STANDARD', BedStatus.RESERVED, Decimal('1500.00'), 'BED-GEN-01', 'UHID-2831', 'Robert Langdon (OT Post-Op)', False, False, True, True, False, False),
                    ('MED-B04', 'STANDARD', BedStatus.DIRTY_CLEANING, Decimal('1500.00'), 'BED-GEN-01', None, None, False, False, True, True, False, False),
                    ('MED-B05', 'STANDARD', BedStatus.AVAILABLE, Decimal('1500.00'), 'BED-GEN-01', None, None, False, False, True, True, False, False),
                    ('MED-B06', 'STANDARD', BedStatus.MAINTENANCE, Decimal('1500.00'), 'BED-GEN-01', None, None, False, False, True, True, False, False),
                ]
            },
            {
                'code': 'WARD-SURG-GEN',
                'name': 'Female Surgical Ward',
                'floor': floors['F2'],
                'ward_type': 'General Ward',
                'gender_allocation': 'FEMALE_ONLY',
                'nurse_in_charge': 'Sr. Staff Nurse Preeti Sharma',
                'nurse_ratio': '1:5',
                'acuity_level': 'STANDARD',
                'beds': [
                    ('SURG-B01', 'STANDARD', BedStatus.OCCUPIED, Decimal('1500.00'), 'BED-GEN-01', 'UHID-1102', 'Anita Deshmukh', False, False, True, True, False, True),
                    ('SURG-B02', 'STANDARD', BedStatus.AVAILABLE, Decimal('1500.00'), 'BED-GEN-01', None, None, False, False, True, True, False, False),
                    ('SURG-B03', 'STANDARD', BedStatus.AVAILABLE, Decimal('1500.00'), 'BED-GEN-01', None, None, False, False, True, True, False, False),
                    ('SURG-B04', 'STANDARD', BedStatus.DIRTY_CLEANING, Decimal('1500.00'), 'BED-GEN-01', None, None, False, False, True, True, False, False),
                    ('SURG-B05', 'STANDARD', BedStatus.OCCUPIED, Decimal('1500.00'), 'BED-GEN-01', 'UHID-1892', 'Fatima Sheikh', False, False, True, True, False, True),
                    ('SURG-B06', 'STANDARD', BedStatus.AVAILABLE, Decimal('1500.00'), 'BED-GEN-01', None, None, False, False, True, True, False, False),
                ]
            },
            {
                'code': 'WARD-SEMI-PVT',
                'name': 'Semi-Private Twin Sharing Ward',
                'floor': floors['F1'],
                'ward_type': 'Semi-Private (Twin Sharing)',
                'gender_allocation': 'ALL',
                'nurse_in_charge': 'Staff Nurse David Miller',
                'nurse_ratio': '1:4',
                'acuity_level': 'STANDARD',
                'beds': [
                    ('SEMI-B01', 'SEMI_PRIVATE', BedStatus.OCCUPIED, Decimal('2800.00'), 'BED-SEMI-01', 'UHID-2091', 'Vikramaditya Roy', False, False, True, True, False, True),
                    ('SEMI-B02', 'SEMI_PRIVATE', BedStatus.AVAILABLE, Decimal('2800.00'), 'BED-SEMI-01', None, None, False, False, True, True, False, True),
                    ('SEMI-B03', 'SEMI_PRIVATE', BedStatus.AVAILABLE, Decimal('2800.00'), 'BED-SEMI-01', None, None, False, False, True, True, False, True),
                    ('SEMI-B04', 'SEMI_PRIVATE', BedStatus.RESERVED, Decimal('2800.00'), 'BED-SEMI-01', 'UHID-3104', 'Sunita Reddy', False, False, True, True, False, True),
                ]
            },
            {
                'code': 'WARD-MICU',
                'name': 'Medical Intensive Care Unit (MICU)',
                'floor': floors['F4'],
                'ward_type': 'Medical ICU (MICU)',
                'gender_allocation': 'ALL',
                'nurse_in_charge': 'Charge Nurse Priya Nair (ACLS)',
                'nurse_ratio': '1:1',
                'acuity_level': 'CRITICAL',
                'beds': [
                    ('MICU-B01', 'ICU_VENTILATOR', BedStatus.OCCUPIED, Decimal('9500.00'), 'BED-ICU-01', 'UHID-1049', 'James Sullivan (Severe Sepsis)', True, True, True, True, True, True),
                    ('MICU-B02', 'ICU_VENTILATOR', BedStatus.OCCUPIED, Decimal('9500.00'), 'BED-ICU-01', 'UHID-3290', 'Mohanlal Mehta (ARDS)', True, True, True, True, True, True),
                    ('MICU-B03', 'ICU_VENTILATOR', BedStatus.AVAILABLE, Decimal('9500.00'), 'BED-ICU-01', None, None, True, True, True, True, True, True),
                    ('MICU-B04', 'ICU_VENTILATOR', BedStatus.RESERVED, Decimal('9500.00'), 'BED-ICU-01', 'UHID-4021', 'Emergency Transfer Inbound', True, True, True, True, True, True),
                ]
            },
            {
                'code': 'WARD-SICU',
                'name': 'Surgical Intensive Care Unit (SICU)',
                'floor': floors['F4'],
                'ward_type': 'Surgical ICU (SICU)',
                'gender_allocation': 'ALL',
                'nurse_in_charge': 'Charge Nurse Rahul Sen',
                'nurse_ratio': '1:1',
                'acuity_level': 'CRITICAL',
                'beds': [
                    ('SICU-B01', 'ICU_VENTILATOR', BedStatus.OCCUPIED, Decimal('9500.00'), 'BED-ICU-01', 'UHID-2918', 'Kavita Patel (Post-CABG)', True, True, True, True, True, True),
                    ('SICU-B02', 'ICU_VENTILATOR', BedStatus.AVAILABLE, Decimal('9500.00'), 'BED-ICU-01', None, None, True, True, True, True, True, True),
                    ('SICU-B03', 'ICU_VENTILATOR', BedStatus.AVAILABLE, Decimal('9500.00'), 'BED-ICU-01', None, None, True, True, True, True, True, True),
                    ('SICU-B04', 'ICU_VENTILATOR', BedStatus.DIRTY_CLEANING, Decimal('9500.00'), 'BED-ICU-01', None, None, True, True, True, True, True, True),
                ]
            },
            {
                'code': 'WARD-HDU',
                'name': 'High Dependency Unit (Step-Down)',
                'floor': floors['F4'],
                'ward_type': 'High Dependency Unit (HDU)',
                'gender_allocation': 'ALL',
                'nurse_in_charge': 'Sr. Staff Nurse Anjali Gupta',
                'nurse_ratio': '1:2',
                'acuity_level': 'INTERMEDIATE',
                'beds': [
                    ('HDU-B01', 'HDU_MONITORED', BedStatus.OCCUPIED, Decimal('4500.00'), 'BED-HDU-01', 'UHID-3392', 'Rajesh Kumar', True, False, True, True, False, True),
                    ('HDU-B02', 'HDU_MONITORED', BedStatus.AVAILABLE, Decimal('4500.00'), 'BED-HDU-01', None, None, True, False, True, True, False, True),
                    ('HDU-B03', 'HDU_MONITORED', BedStatus.AVAILABLE, Decimal('4500.00'), 'BED-HDU-01', None, None, True, False, True, True, False, True),
                    ('HDU-B04', 'HDU_MONITORED', BedStatus.AVAILABLE, Decimal('4500.00'), 'BED-HDU-01', None, None, True, False, True, True, False, True),
                ]
            },
            {
                'code': 'WARD-NICU',
                'name': 'Neonatal Intensive Care Unit (NICU)',
                'floor': floors['F4'],
                'ward_type': 'Neonatal ICU (NICU)',
                'gender_allocation': 'PEDIATRIC',
                'nurse_in_charge': 'Sr. Pediatric Nurse Clara Oswald',
                'nurse_ratio': '1:1',
                'acuity_level': 'CRITICAL',
                'beds': [
                    ('NICU-WARM-01', 'INCUBATOR_WARMER', BedStatus.OCCUPIED, Decimal('8000.00'), 'BED-NICU-01', 'UHID-3310', 'Baby of Clara Oswald (Preterm 32w)', True, True, True, True, False, False),
                    ('NICU-WARM-02', 'INCUBATOR_WARMER', BedStatus.AVAILABLE, Decimal('8000.00'), 'BED-NICU-01', None, None, True, True, True, True, False, False),
                    ('NICU-WARM-03', 'INCUBATOR_WARMER', BedStatus.AVAILABLE, Decimal('8000.00'), 'BED-NICU-01', None, None, True, True, True, True, False, False),
                    ('NICU-WARM-04', 'INCUBATOR_WARMER', BedStatus.AVAILABLE, Decimal('8000.00'), 'BED-NICU-01', None, None, True, True, True, True, False, False),
                ]
            },
            {
                'code': 'WARD-DLX',
                'name': 'Executive Presidential & Deluxe Wing',
                'floor': floors['F5'],
                'ward_type': 'Deluxe Suite',
                'gender_allocation': 'ALL',
                'nurse_in_charge': 'Concierge Nurse Alistair Gordon',
                'nurse_ratio': '1:3',
                'acuity_level': 'STANDARD',
                'beds': [
                    ('DLX-SUITE-501', 'DELUXE_SUITE', BedStatus.OCCUPIED, Decimal('6500.00'), 'BED-DLX-01', 'UHID-0092', 'Lady Eleanor Vance', True, False, True, True, False, True),
                    ('DLX-SUITE-502', 'DELUXE_SUITE', BedStatus.AVAILABLE, Decimal('6500.00'), 'BED-DLX-01', None, None, True, False, True, True, False, True),
                    ('DLX-SUITE-503', 'DELUXE_SUITE', BedStatus.AVAILABLE, Decimal('6500.00'), 'BED-DLX-01', None, None, True, False, True, True, False, True),
                ]
            },
            {
                'code': 'WARD-ISO',
                'name': 'Negative Pressure Bio-Isolation Ward',
                'floor': floors['F1'],
                'ward_type': 'Negative Pressure Isolation',
                'gender_allocation': 'ALL',
                'nurse_in_charge': 'Infection Control Nurse Marcus Kane',
                'nurse_ratio': '1:2',
                'acuity_level': 'ISOLATION',
                'beds': [
                    ('ISO-BED-101', 'ISOLATION_BARRIER', BedStatus.OCCUPIED, Decimal('7200.00'), 'BED-ISO-01', 'UHID-4419', 'Rohan Verma (MDR-TB Precaution)', True, False, True, True, False, True),
                    ('ISO-BED-102', 'ISOLATION_BARRIER', BedStatus.MAINTENANCE, Decimal('7200.00'), 'BED-ISO-01', None, None, True, False, True, True, False, True),
                ]
            },
            {
                'code': 'WARD-DAY',
                'name': 'Daycare Short-Stay & Chemotherapy Unit',
                'floor': floors['F0'],
                'ward_type': 'Daycare / Short-Stay',
                'gender_allocation': 'ALL',
                'nurse_in_charge': 'Daycare Nurse S. Rao',
                'nurse_ratio': '1:4',
                'acuity_level': 'STANDARD',
                'beds': [
                    ('DAY-B01', 'DAYCARE_CHAIR', BedStatus.AVAILABLE, Decimal('1200.00'), 'BED-DAY-01', None, None, False, False, True, True, False, False),
                    ('DAY-B02', 'DAYCARE_CHAIR', BedStatus.OCCUPIED, Decimal('1200.00'), 'BED-DAY-01', 'UHID-5501', 'Devendra Singh (Chemo Cycle 3)', False, False, True, True, False, False),
                    ('DAY-B03', 'DAYCARE_CHAIR', BedStatus.AVAILABLE, Decimal('1200.00'), 'BED-DAY-01', None, None, False, False, True, True, False, False),
                    ('DAY-B04', 'DAYCARE_CHAIR', BedStatus.AVAILABLE, Decimal('1200.00'), 'BED-DAY-01', None, None, False, False, True, True, False, False),
                ]
            },
        ]

        created_wards = []
        created_beds = []

        for w_data in wards_spec:
            ward, _ = Ward.objects.update_or_create(
                code=w_data['code'],
                defaults={
                    'name': w_data['name'],
                    'floor': w_data['floor'],
                    'ward_type': w_data['ward_type'],
                    'department': clinical_dept,
                    'planned_beds': len(w_data['beds']),
                    'gender_allocation': w_data['gender_allocation'],
                    'nurse_in_charge': w_data['nurse_in_charge'],
                    'nurse_ratio': w_data['nurse_ratio'],
                    'acuity_level': w_data['acuity_level'],
                    'is_active': True,
                }
            )
            created_wards.append(ward)

            for b_tuple in w_data['beds']:
                b_num, b_type, b_status, b_tariff, b_tcode, p_uhid, p_name, has_mon, has_vent, has_o2, has_suc, has_mat, has_fow = b_tuple
                bed, _ = Bed.objects.update_or_create(
                    bed_number=b_num,
                    defaults={
                        'ward': ward,
                        'bed_type': b_type,
                        'status': b_status,
                        'daily_tariff': b_tariff,
                        'tariff_code': b_tcode,
                        'current_patient_uhid': p_uhid,
                        'current_patient_name': p_name,
                        'has_multipara_monitor': has_mon,
                        'has_ventilator': has_vent,
                        'has_piped_o2': has_o2,
                        'has_suction': has_suc,
                        'has_air_mattress': has_mat,
                        'has_electric_fowler': has_fow,
                    }
                )
                created_beds.append(bed)

        self.stdout.write(f"  [+] Seeded {len(created_wards)} Acuity Wards and {len(created_beds)} Categorized Beds.")
        return created_wards, created_beds

    def _seed_device_allocations(self, beds):
        """Seeds sample active movable biomedical equipment allocations."""
        bed_map = {b.bed_number: b for b in beds}

        allocations = [
            {
                'bed_number': 'MICU-B01',
                'device_type': DeviceType.INFUSION_PUMP,
                'device_name': 'B.Braun Infusomat Space (Pump #04)',
                'asset_code': 'BIO-INF-0104',
                'daily_tariff': Decimal('500.00'),
                'tariff_code': 'EQ-PUMP-01',
                'status': DeviceAllocationStatus.ACTIVE,
                'notes': 'Noradrenaline infusion 0.1 mcg/kg/min running continuously.',
            },
            {
                'bed_number': 'MICU-B01',
                'device_type': DeviceType.SYRINGE_PUMP,
                'device_name': 'Fresenius Kabi Injectomat Syringe Driver',
                'asset_code': 'BIO-SYR-0028',
                'daily_tariff': Decimal('400.00'),
                'tariff_code': 'EQ-SYRP-01',
                'status': DeviceAllocationStatus.ACTIVE,
                'notes': 'Vasopressin micro-dose infusion running.',
            },
            {
                'bed_number': 'MICU-B02',
                'device_type': DeviceType.AIR_MATTRESS,
                'device_name': 'Apex Domus 4 Alternating Pressure Air Mattress',
                'asset_code': 'BIO-MAT-0012',
                'daily_tariff': Decimal('350.00'),
                'tariff_code': 'EQ-AIRMAT-01',
                'status': DeviceAllocationStatus.ACTIVE,
                'notes': 'Braden score 11 (High pressure sore risk). 2-hourly turning cycle.',
            },
            {
                'bed_number': 'SICU-B01',
                'device_type': DeviceType.INFUSION_PUMP,
                'device_name': 'Alaris GP Volumetric Infusion Pump',
                'asset_code': 'BIO-INF-0089',
                'daily_tariff': Decimal('500.00'),
                'tariff_code': 'EQ-PUMP-01',
                'status': DeviceAllocationStatus.ACTIVE,
                'notes': 'IV Fentanyl PCA infusion.',
            },
        ]

        count = 0
        for item in allocations:
            bed = bed_map.get(item['bed_number'])
            if not bed:
                continue
            BedsideBiomedicalDeviceAllocation.objects.get_or_create(
                bed=bed,
                asset_code=item['asset_code'],
                defaults={
                    'device_type': item['device_type'],
                    'device_name': item['device_name'],
                    'daily_tariff': item['daily_tariff'],
                    'tariff_code': item['tariff_code'],
                    'status': item['status'],
                    'notes': item['notes'],
                    'is_billable': True,
                }
            )
            count += 1

        self.stdout.write(f"  [+] Seeded {count} Bedside Biomedical Equipment Allocations.")
