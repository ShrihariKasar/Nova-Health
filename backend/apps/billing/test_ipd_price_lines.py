"""F9 + F14 (14 Dec 2026): a client hospital's IPD bed, nursing and rounds charges come only from Billing's Tariff master.

- The bed, the daily nursing care (by bed type, never by ward name) and the resident doctor's rounds are each a price line
  from one fixed list; a line Billing has not priced is not charged (no made-up rate), and a re-run never charges twice.
- Billing adds an IPD price only under a code from that list; a list endpoint shows each line, its price and the beds
  that use it, so Billing sees what is still missing.
- The demo hospital keeps its built-in prices (billing.tests covers 1500 / 500 / 600).
"""
from datetime import timedelta
from decimal import Decimal

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.billing.models import IPDRunningLedger, IPDRunningLedgerItemType as T, TariffMaster
from apps.billing.services import IPDRunningLedgerService, TariffGovernanceService
from apps.ipd.models import InpatientAdmission
from apps.organization.models import Bed
from apps.patients.models import Patient

CLIENT = dict(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)
DAY = '2026-12-10'


def price(code, amount):
    TariffMaster.objects.create(code=code, name=code, department='IPD', base_price=Decimal(amount), is_active=True)


class IpdPriceLinesTests(TestCase):
    def setUp(self):
        TariffMaster.objects.filter(code__regex=r'^(BED-|NUR-CARE-|DOC-RND-)').delete()
        doctor = User.objects.create_user(username='f14_doc', password='Password123!', role=RoleType.DOCTOR, first_name='Ravi')
        self.profile = DoctorProfile.objects.create(user=doctor, license_number='F14-001', department='General Medicine')
        self.admin = User.objects.create_user(username='f14_badmin', email='f14_badmin@t.test', password='Password123!',
                                              role=RoleType.BILLING_ADMIN)
        self.patient = Patient.objects.create(first_name='Asha', last_name='Rao', uhid='UHID-F14-001',
                                              date_of_birth='1990-01-01', gender='F')

    def admit(self, bed_type='STANDARD', ward_name='General Ward', hours_ago=None):
        bed = Bed.objects.create(bed_number=f'F14-{Bed.objects.count() + 1}', bed_type=bed_type, daily_tariff=Decimal('1500.00'))
        adm = InpatientAdmission.objects.create(admission_number=f'IP-F14-{InpatientAdmission.objects.count() + 1}',
                                                patient=self.patient, bed=bed, ward_name=ward_name,
                                                admitting_doctor=self.profile, status='ADMITTED')
        if hours_ago is not None:
            InpatientAdmission.objects.filter(id=adm.id).update(admission_date=timezone.now() - timedelta(hours=hours_ago))
            adm.refresh_from_db()
        return adm

    def lines(self, adm):
        return {e.item_type: (e.service_code, e.amount) for e in IPDRunningLedger.objects.filter(admission=adm)}

    # ---------------- the daily (midnight) path ----------------
    @override_settings(**CLIENT)
    def test_client_hospital_with_no_prices_charges_nothing(self):
        adm = self.admit()
        IPDRunningLedgerService._accrue_day(adm, DAY)
        self.assertEqual(self.lines(adm), {})

    @override_settings(**CLIENT)
    def test_client_hospital_charges_the_tariff_master_prices(self):
        price('BED-GEN-01', '2000'); price('NUR-CARE-GEN', '300'); price('DOC-RND-DAILY', '400')
        adm = self.admit()
        IPDRunningLedgerService._accrue_day(adm, DAY)
        self.assertEqual(self.lines(adm), {T.BED_TARIFF: ('BED-GEN-01', Decimal('2000.00')),
                                           T.NURSING_CARE: ('NUR-CARE-GEN', Decimal('300.00')),
                                           T.RESIDENT_ROUNDS: ('DOC-RND-DAILY', Decimal('400.00'))})

    @override_settings(**CLIENT)
    def test_nursing_follows_the_bed_type_not_the_ward_name(self):
        price('NUR-CARE-GEN', '300'); price('NUR-CARE-ICU', '1200')
        adm = self.admit(bed_type='ICU_VENTILATOR', ward_name='Critical Care')   # no "ICU" in the name
        IPDRunningLedgerService._accrue_day(adm, DAY)
        self.assertEqual(self.lines(adm)[T.NURSING_CARE], ('NUR-CARE-ICU', Decimal('1200.00')))

    @override_settings(**CLIENT)
    def test_a_plain_icu_bed_and_a_ventilator_bed_have_their_own_prices(self):
        """Split (14 Dec 2026): a ventilator bed keeps BED-ICU-01 (existing prices still apply); a plain ICU bed uses
        BED-ICU-02; both take ICU nursing."""
        price('BED-ICU-01', '9500'); price('BED-ICU-02', '6000'); price('NUR-CARE-ICU', '1200')
        vent, plain = self.admit(bed_type='ICU_VENTILATOR'), self.admit(bed_type='ICU')
        for adm in (vent, plain):
            IPDRunningLedgerService._accrue_day(adm, DAY)
        self.assertEqual(self.lines(vent)[T.BED_TARIFF], ('BED-ICU-01', Decimal('9500.00')))
        self.assertEqual(self.lines(plain)[T.BED_TARIFF], ('BED-ICU-02', Decimal('6000.00')))
        self.assertEqual(self.lines(plain)[T.NURSING_CARE], ('NUR-CARE-ICU', Decimal('1200.00')))

    @override_settings(**CLIENT)
    def test_vip_ccu_and_picu_beds_have_their_own_prices(self):
        """New bed types (14 Dec 2026): VIP suite, CCU and PICU each have a price line; VIP takes private nursing,
        CCU and PICU take ICU nursing."""
        price('BED-VIP-01', '12000'); price('BED-CCU-01', '9000'); price('BED-PICU-01', '8000')
        price('NUR-CARE-PVT', '900'); price('NUR-CARE-ICU', '1200')
        for kind, bed, nursing in (('VIP_SUITE', ('BED-VIP-01', '12000.00'), ('NUR-CARE-PVT', '900.00')),
                                   ('CCU', ('BED-CCU-01', '9000.00'), ('NUR-CARE-ICU', '1200.00')),
                                   ('PICU', ('BED-PICU-01', '8000.00'), ('NUR-CARE-ICU', '1200.00'))):
            adm = self.admit(bed_type=kind)
            IPDRunningLedgerService._accrue_day(adm, DAY)
            got = self.lines(adm)
            self.assertEqual(got[T.BED_TARIFF], (bed[0], Decimal(bed[1])), kind)
            self.assertEqual(got[T.NURSING_CARE], (nursing[0], Decimal(nursing[1])), kind)

    @override_settings(**CLIENT)
    def test_a_rerun_never_charges_a_day_twice_when_the_bed_is_unpriced(self):
        price('NUR-CARE-GEN', '300'); price('DOC-RND-DAILY', '400')
        adm = self.admit()
        IPDRunningLedgerService._accrue_day(adm, DAY)
        IPDRunningLedgerService._accrue_day(adm, DAY)
        self.assertEqual(IPDRunningLedger.objects.filter(admission=adm).count(), 2)

    # ---------------- the 24-hour cycle path ----------------
    @override_settings(**CLIENT)
    def test_24h_cycle_charges_tariff_prices_once(self):
        price('BED-GEN-01', '2000'); price('NUR-CARE-GEN', '300'); price('DOC-RND-DAILY', '400')
        adm = self.admit(hours_ago=30)   # cycle 1 is a full 24 hours (the bed is prorated by time in the cycle), cycle 2 has begun
        IPDRunningLedgerService.accrue_24h_bed_cycles(adm.admission_number)
        IPDRunningLedgerService.accrue_24h_bed_cycles(adm.admission_number)
        rows = IPDRunningLedger.objects.filter(admission=adm)
        self.assertEqual(rows.count(), 6)   # 2 cycles x 3 lines, the re-run added nothing
        self.assertEqual(rows.get(cycle_number=1, item_type=T.BED_TARIFF).amount, Decimal('2000.00'))
        self.assertEqual({(r.service_code, r.amount) for r in rows.filter(item_type=T.NURSING_CARE)}, {('NUR-CARE-GEN', Decimal('300.00'))})
        self.assertEqual({(r.service_code, r.amount) for r in rows.filter(item_type=T.RESIDENT_ROUNDS)}, {('DOC-RND-DAILY', Decimal('400.00'))})

    @override_settings(**CLIENT)
    def test_24h_cycle_with_an_unpriced_bed_charges_the_rest_once(self):
        price('NUR-CARE-GEN', '300'); price('DOC-RND-DAILY', '400')
        adm = self.admit(hours_ago=2)
        IPDRunningLedgerService.accrue_24h_bed_cycles(adm.admission_number)
        IPDRunningLedgerService.accrue_24h_bed_cycles(adm.admission_number)
        self.assertEqual(sorted(self.lines(adm)), sorted([T.NURSING_CARE, T.RESIDENT_ROUNDS]))
        self.assertEqual(IPDRunningLedger.objects.filter(admission=adm).count(), 2)

    @override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
    def test_the_demo_keeps_its_built_in_prices(self):
        adm = self.admit()
        IPDRunningLedgerService._accrue_day(adm, DAY)
        self.assertEqual({k: v[1] for k, v in self.lines(adm).items()},
                         {T.BED_TARIFF: Decimal('1500.00'), T.NURSING_CARE: Decimal('500.00'), T.RESIDENT_ROUNDS: Decimal('600.00')})

    # ---------------- Billing adds IPD prices only from the fixed list ----------------
    def test_add_service_refuses_an_ipd_code_not_in_the_list(self):
        for bad in ('BED-GEN-1', 'BED-GENERAL', 'NUR-CARE-X', 'DOC-RND-WEEKLY'):
            with self.assertRaises(ValueError, msg=bad) as e:
                TariffGovernanceService.create_tariff(self.admin, {'code': bad, 'name': 'x', 'department': 'IPD', 'base_price': '100'},
                                                      'General ward daily rate')
            self.assertIn('Bed type / IPD price list', str(e.exception))
        t = TariffGovernanceService.create_tariff(self.admin, {'code': 'nur-care-gen', 'name': 'Nursing', 'department': 'IPD',
                                                               'base_price': '300'}, 'General ward daily rate')
        self.assertEqual(t.code, 'NUR-CARE-GEN')

    def test_tariff_import_refuses_a_new_ipd_code_not_in_the_list(self):
        out = TariffGovernanceService.batch_import(self.admin, 'code,name,department,base_price\nBED-XYZ,Odd bed,IPD,900\n',
                                                   'Annual revision', dry_run=True)
        row = out['rows'][0]
        self.assertEqual(row['action'], 'ERROR')
        self.assertIn('Bed type / IPD price list', row['message'])

    def test_price_lines_list_shows_each_line_its_price_and_the_beds_using_it(self):
        self.admit(); self.admit(); self.admit(bed_type='ICU_VENTILATOR')
        price('BED-GEN-01', '2000')
        c = APIClient()
        c.force_authenticate(user=self.admin)
        r = c.get('/api/v1/billing/tariffs/ipd-price-lines')
        self.assertEqual(r.status_code, 200, r.data)
        rows = {x['code']: x for x in r.data}
        self.assertEqual(len(rows), 16)
        self.assertEqual([rows[c]['label'] for c in ('BED-VIP-01', 'BED-CCU-01', 'BED-PICU-01')],
                         ['VIP suite (per day)', 'CCU bed, cardiac care (per day)', 'PICU bed, paediatric ICU (per day)'])
        self.assertEqual((rows['BED-ICU-01']['label'], rows['BED-ICU-02']['label']), ('ICU bed with ventilator (per day)', 'ICU bed (per day)'))
        self.assertEqual((rows['BED-GEN-01']['price'], rows['BED-GEN-01']['beds_in_use']), (2000.0, 2))
        self.assertEqual((rows['BED-ICU-01']['price'], rows['BED-ICU-01']['beds_in_use']), (None, 1))
        self.assertEqual(rows['NUR-CARE-ICU']['beds_in_use'], 1)
        self.assertEqual(rows['NUR-CARE-GEN']['beds_in_use'], 2)
        self.assertEqual(rows['DOC-RND-DAILY']['beds_in_use'], 3)
        self.assertEqual(rows['BED-GEN-01']['kind'], 'BED')
        self.assertEqual(rows['DOC-RND-DAILY']['kind'], 'CARE')
        self.assertTrue(all(x['label'] for x in r.data))


class NotChargedDailyCareTests(TestCase):
    """F15 (14 Dec 2026): Billing may decide a daily-care line (nursing, rounds) is not charged: it is saved at ₹0 with the
    reason, the bill leaves it out, and the price-lines list shows it as decided. A bed or any other service still needs
    a price above zero; editing the price back above zero starts charging again."""

    def setUp(self):
        TariffMaster.objects.filter(code__regex=r'^(BED-|NUR-CARE-|DOC-RND-)').delete()
        self.admin = User.objects.create_user(username='f15_badmin', email='f15_badmin@t.test', password='Password123!',
                                              role=RoleType.BILLING_ADMIN)
        doctor = User.objects.create_user(username='f15_doc', password='Password123!', role=RoleType.DOCTOR)
        self.profile = DoctorProfile.objects.create(user=doctor, license_number='F15-001', department='General Medicine')
        self.patient = Patient.objects.create(first_name='Ravi', last_name='K', uhid='UHID-F15-001', date_of_birth='1985-01-01', gender='M')

    def add(self, code, amount, why='Included in the bed price'):
        return TariffGovernanceService.create_tariff(self.admin, {'code': code, 'name': code, 'department': 'IPD', 'base_price': amount}, why)

    def test_daily_care_can_be_saved_as_not_charged(self):
        t = self.add('DOC-RND-DAILY', '0')
        self.assertEqual(t.base_price, Decimal('0.00'))
        self.add('NUR-CARE-GEN', 0)

    def test_a_bed_or_any_other_service_still_needs_a_price(self):
        for code in ('BED-GEN-01', 'LAB-F15-001'):
            with self.assertRaises(ValueError, msg=code) as e:
                self.add(code, '0')
            self.assertIn('greater than zero', str(e.exception))

    @override_settings(**CLIENT)
    def test_the_bill_leaves_out_a_not_charged_line(self):
        price('BED-GEN-01', '2000'); price('NUR-CARE-GEN', '500')
        self.add('DOC-RND-DAILY', '0')
        bed = Bed.objects.create(bed_number='F15-1', bed_type='STANDARD', daily_tariff=Decimal('1500.00'))
        adm = InpatientAdmission.objects.create(admission_number='IP-F15-1', patient=self.patient, bed=bed, ward_name='General Ward',
                                                admitting_doctor=self.profile, status='ADMITTED')
        IPDRunningLedgerService._accrue_day(adm, DAY)
        self.assertEqual(sorted(IPDRunningLedger.objects.filter(admission=adm).values_list('service_code', flat=True)),
                         ['BED-GEN-01', 'NUR-CARE-GEN'])

    def test_start_charging_again_by_editing_the_price(self):
        t = self.add('DOC-RND-DAILY', '0')
        TariffGovernanceService.direct_update(t, self.admin, {'base_price': '600'}, 'Rounds now charged separately')
        t.refresh_from_db()
        self.assertEqual(t.base_price, Decimal('600.00'))
        TariffGovernanceService.direct_update(t, self.admin, {'base_price': '0'}, 'Included in the bed price again')
        t.refresh_from_db()
        self.assertEqual(t.base_price, Decimal('0.00'))

    def test_price_lines_list_shows_a_not_charged_line_as_zero(self):
        self.add('DOC-RND-DAILY', '0')
        c = APIClient()
        c.force_authenticate(user=self.admin)
        rows = {x['code']: x for x in c.get('/api/v1/billing/tariffs/ipd-price-lines').data}
        self.assertEqual(rows['DOC-RND-DAILY']['price'], 0.0)
        self.assertIsNone(rows['NUR-CARE-GEN']['price'])
