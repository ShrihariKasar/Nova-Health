"""Opening pharmacy stock (Phase 7): preview, all-or-nothing, stock usable for dispensing, controlled drugs to the vault,
selling price from the MRP, and closed once the hospital is live."""
import datetime

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.inventory.models import PharmacyBatch, PharmacyMedicine, StockBalance
from apps.onboarding import setup
from apps.onboarding.models import HospitalSetup
from apps.pharmacy.services import PharmacyStockService

URL = '/api/v1/onboarding/import/opening_stock/'
HEAD = 'code,batch,expiry,quantity,mrp,cost\n'


@override_settings(HMS_INSTANCE='client', SHOW_DEMO_LOGINS=False)
class OpeningStockTests(TestCase):
    def setUp(self):
        setup.create_hospital({'hospitalName': 'Sunrise Hospital', 'adminEmail': 'admin@sunrise.example', 'plan': 'CLINIC'}, via='command')
        admin = APIClient()
        admin.force_authenticate(User.objects.get())
        admin.post('/api/v1/onboarding/import/medicines/', {'starter': True, 'dryRun': False}, format='json')
        self.admin = admin
        self.c = APIClient()   # the pharmacy enters its own shelf stock
        self.c.force_authenticate(User.objects.create_user(username='ph', email='ph@x.test', password='x', role=RoleType.PHARMACIST))
        self.next_year = (timezone.localdate() + datetime.timedelta(days=400)).isoformat()

    def post(self, csv, dry=True):
        return self.c.post(URL, {'csv': csv, 'dryRun': dry}, format='json')

    def test_a_clean_file_brings_stock_that_the_pharmacy_can_dispense(self):
        csv = HEAD + f'AZI500,B2231,{self.next_year},200,12.50,9.00\nMORPH10,M77,{self.next_year},10,40,30\n'
        prev = self.post(csv).json()
        self.assertEqual((prev['summary']['NEW'], prev['units']), (2, 210))
        self.assertIn('vault', prev['rows'][1]['message'])
        self.assertEqual(PharmacyBatch.objects.count(), 0)                     # preview saves nothing
        self.assertEqual(self.post(csv, dry=False).status_code, 200)
        azi = PharmacyMedicine.objects.get(item_code='AZI500')
        self.assertEqual(PharmacyStockService.get_medicine_stock(azi.id), 200)  # what dispensing reads
        self.assertEqual(str(azi.unit_price), '12.50')                         # selling price from the MRP
        morph = PharmacyBatch.objects.get(batch_number='M77')
        self.assertEqual(StockBalance.objects.get(batch=morph).location.code, 'PH-VAULT')
        self.assertTrue(AuditLog.objects.filter(action='OPENING_STOCK_IMPORTED').exists())
        again = self.post(HEAD + f'AZI500,B2231,{self.next_year},5,12.50,9\n').json()
        self.assertEqual(again['rows'][0]['message'], 'This batch is already in stock.')

    def test_bad_rows_are_named_and_nothing_is_saved(self):
        past = (timezone.localdate() - datetime.timedelta(days=1)).isoformat()
        csv = HEAD + (f'NOPE,X1,{self.next_year},5,1,1\n'
                      f'AZI500,B1,{past},5,10,8\n'
                      f'AZI500,B2,{self.next_year},0,10,8\n'
                      f'AZI500,B3,{self.next_year},5,10,12\n'
                      f'PARA500,P1,03/2030,100,2,1.5\n')
        d = self.post(csv).json()
        self.assertEqual([r['action'] for r in d['rows']], ['ERROR', 'ERROR', 'ERROR', 'ERROR', 'NEW'])
        self.assertIn('Not in your medicine list', d['rows'][0]['message'])
        self.assertIn('Already expired', d['rows'][1]['message'])
        self.assertEqual(d['rows'][4]['expiry'], '2030-03-31')                  # MM/YYYY = end of that month
        self.assertEqual(self.post(csv, dry=False).status_code, 400)
        self.assertEqual(PharmacyBatch.objects.count(), 0)

    def test_the_hospital_admin_does_not_enter_pharmacy_stock(self):
        r = self.admin.post(URL, {'csv': HEAD + f'AZI500,B1,{self.next_year},5,10,8' + '\n'}, format='json')
        self.assertEqual(r.status_code, 403)
        kinds = {k['kind']: k for k in self.admin.get('/api/v1/onboarding/import/').json()['kinds']}
        self.assertTrue(kinds['OPENING_STOCK']['byPharmacy'])

    def test_closed_after_go_live(self):
        HospitalSetup.objects.update(live_at=timezone.now())
        r = self.post(HEAD + f'AZI500,B9,{self.next_year},5,10,8\n')
        self.assertEqual(r.status_code, 400)
        self.assertIn('opening stock is closed', r.json()['error'])
        kinds = {k['kind']: k for k in self.c.get('/api/v1/onboarding/import/').json()['kinds']}
        self.assertTrue(kinds['OPENING_STOCK']['locked'])


@override_settings(HMS_INSTANCE='client', SHOW_DEMO_LOGINS=False)
class SubstituteBrandTests(TestCase):
    """Phase 7: the OPD counter is offered only brands of the same generic, strength and form that are in stock."""

    def test_only_in_stock_brands_of_the_same_medicine_are_offered(self):
        from apps.patients.models import Patient
        from apps.pharmacy.models import PharmacyDispenseOrder, PharmacyDispenseOrderItem
        setup.create_hospital({'hospitalName': 'Sunrise Hospital', 'adminEmail': 'admin@sunrise.example', 'plan': 'CLINIC'}, via='command')
        ph = User.objects.create_user(username='ph', email='ph@x.test', password='x', role=RoleType.PHARMACIST)
        c = APIClient()
        c.force_authenticate(ph)
        mk = lambda code, name, brand, strength='500 mg', form='TABLET': PharmacyMedicine.objects.create(
            item_code=code, name=name, generic_name='Azithromycin', brand=brand, strength=strength, category=form, unit_price=12)
        a, b = mk('AZ-SUN', 'Azithral 500', 'Azithral'), mk('AZ-CIP', 'Azee 500', 'Azee')
        mk('AZ-250', 'Azee 250', 'Azee', strength='250 mg')                       # other strength: never offered
        mk('AZ-NOSTOCK', 'Zathrin 500', 'Zathrin')                                 # same, but no stock
        year = (timezone.localdate() + datetime.timedelta(days=400)).isoformat()
        c.post(URL, {'csv': HEAD + f'AZ-CIP,C1,{year},50,12,9\nAZ-250,C2,{year},50,8,6\n', 'dryRun': False}, format='json')
        p = Patient.objects.create(uhid='U1', first_name='A', last_name='B', date_of_birth='1990-01-01', phone_number='9800000000')
        o = PharmacyDispenseOrder.objects.create(order_number='PH-1', patient=p)
        it = PharmacyDispenseOrderItem.objects.create(dispense_order=o, medicine=a, prescribed_quantity=3, unit_price=12, line_total=36)
        d = c.get(f'/api/v1/pharmacy/dispense-queue/{o.id}/substitutes/', {'item_id': str(it.id)}).json()
        self.assertEqual([s['code'] for s in d['substitutes']], ['AZ-CIP'])
        self.assertEqual((d['prescribed']['stock'], d['substitutes'][0]['stock']), (0, 50))
        r = c.post(f'/api/v1/pharmacy/dispense-queue/{o.id}/substitute-item/', {'item_id': str(it.id), 'new_medicine_id': str(b.id),
                                                                                 'reason': 'Out of stock · patient informed'}, format='json')
        self.assertEqual(r.status_code, 200)
        it.refresh_from_db()
        self.assertEqual(it.substituted_medicine_id, b.id)
