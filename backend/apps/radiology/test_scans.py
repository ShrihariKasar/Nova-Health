"""Radiology phase 4: the wrong patient is refused at the machine; unauthorised operators are refused; one scan per
machine at a time; repeats need a reason; CT dose and contrast are recorded; consumables come out of the Radiology
store once (never doubled on a retry); an abandoned attempt stays on record; downtime takes a machine out of service."""
import datetime
from decimal import Decimal

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.inventory import stock
from apps.inventory.models import InventoryLocation, PharmacyBatch, PharmacyMedicine
from apps.organization import access
from apps.organization.models import StaffCredential
from apps.patients.models import Patient
from .models import Machine, RadiologyOrder, Scan, Study


def user(email, role):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role)


class RadiologyScanTests(APITestCase):
    def setUp(self):
        self.hadmin = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.radadmin = user('radadmin@h.test', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.radadmin, 'RADIOLOGY', self.hadmin)
        self.tech = user('tech@h.test', RoleType.RADIOGRAPHER)
        self.tech2 = user('tech2@h.test', RoleType.RADIOGRAPHER)
        self.radiologist = user('rad@h.test', RoleType.RADIOLOGIST)
        self.desk = user('desk@h.test', RoleType.RADIOLOGY_FRONT_DESK)
        self.man = Patient.objects.create(uhid='NH-SC-1', first_name='Ravi', last_name='K', date_of_birth='1980-01-01', gender='MALE', phone_number='1')
        self.man2 = Patient.objects.create(uhid='NH-SC-2', first_name='Amit', last_name='S', date_of_birth='1975-06-01', gender='MALE', phone_number='2')
        self.woman = Patient.objects.create(uhid='NH-SC-3', first_name='Asha', last_name='R', date_of_birth='1992-01-01', gender='FEMALE', phone_number='3')
        self.ct = Study.objects.create(code='CT-HEAD', name='CT head', modality_id='CT', price=1)
        self.cect = Study.objects.create(code='CECT', name='CECT abdomen', modality_id='CT', price=1, contrast=True)
        self.usg = Study.objects.create(code='US-ABD', name='USG abdomen', modality_id='US', price=1)
        self.obs = Study.objects.create(code='US-OBS', name='Obstetric scan', modality_id='US', price=1, pndt=True)
        self.ct1 = Machine.objects.create(code='CT-01', name='CT', modality_id='CT', serial_no='S1')
        self.us1 = Machine.objects.create(code='US-01', name='USG', modality_id='US', serial_no='S2')
        self.n = 0

    def order(self, patient, study):
        """Checked in (status ARRIVED) with no safety items pending."""
        self.n += 1
        return RadiologyOrder.objects.create(accession_number=f'RAD-SC-{self.n}', patient=patient, study=study, source='OPD',
                                             priority='ROUTINE', ordered_by=self.desk, status='ARRIVED')

    def scan(self, o, who=None, **body):
        self.client.force_authenticate(who or self.tech)
        return self.client.post(f'/api/v1/radiology/orders/{o.id}/scan/', body, format='json')

    def start(self, o, who=None, machine=None, patient=None):
        p = patient or o.patient
        return self.scan(o, who, action='start', machineId=str((machine or self.ct1).id), uhid=p.uhid, dob=p.date_of_birth)

    def test_wrong_patient_is_refused_and_audited(self):
        o = self.order(self.man, self.ct)
        r = self.start(o, patient=self.man2)
        self.assertEqual(r.status_code, 400)
        self.assertIn('does not match', r.data['detail'])
        self.assertEqual(self.scan(o, action='start', machineId=str(self.ct1.id), uhid='nh-sc-1', dob='1980-01-02').status_code, 400)  # DOB wrong
        self.assertEqual(AuditLog.objects.filter(action='RADIOLOGY_WRONG_PATIENT_BLOCKED', entity_id=str(o.id)).count(), 2)
        r = self.scan(o, action='start', machineId=str(self.ct1.id), uhid='nh-sc-1', dob='1980-01-01')   # UHID case does not matter
        self.assertEqual((r.status_code, r.data['status']), (200, 'SCANNING'))

    def test_unauthorised_operators_are_refused(self):
        o = self.order(self.man, self.ct)
        for u in (self.desk, self.radadmin):
            self.assertEqual(self.start(o, who=u).status_code, 403)
        u = self.order(self.man2, self.usg)
        self.assertEqual(self.start(u, who=self.tech, machine=self.us1).status_code, 403)      # ultrasound: radiologist
        ob = self.order(self.woman, self.obs)
        self.assertEqual(self.start(ob, who=self.radiologist, machine=self.us1).status_code, 403)   # no PC-PNDT credential
        StaffCredential.objects.create(user=self.radiologist, kind='PC-PNDT', expires_on=timezone.localdate() + datetime.timedelta(days=30), recorded_by=self.radadmin)
        r = self.start(ob, who=self.radiologist, machine=self.us1)                     # authorised now; Form F still stops it
        self.assertEqual(r.status_code, 400)
        self.assertIn('Safety', r.data['detail'])
        self.assertEqual(self.start(o, machine=self.us1).status_code, 400)                    # wrong modality
        not_in = RadiologyOrder.objects.create(accession_number='RAD-SC-X', patient=self.man, study=self.ct, source='OPD', ordered_by=self.desk, status='SCHEDULED')
        self.assertEqual(self.start(not_in).status_code, 400)                                 # not checked in

    def test_one_scan_per_machine_and_operator_owns_the_scan(self):
        a, b = self.order(self.man, self.ct), self.order(self.man2, self.ct)
        self.assertEqual(self.start(a).status_code, 200)
        r = self.start(b, who=self.tech2)
        self.assertEqual(r.status_code, 400)
        self.assertIn('already scanning', r.data['detail'])
        self.assertEqual(self.scan(a, who=self.tech2, action='exposure').status_code, 403)   # someone else's scan
        self.assertEqual(self.scan(a, who=self.radiologist, action='exposure').status_code, 200)  # a radiologist may help

    def test_repeats_need_reasons_and_ct_needs_dose(self):
        o = self.order(self.man, self.ct)
        self.start(o)
        self.assertEqual(self.scan(o, action='complete').status_code, 400)                    # no exposure yet
        self.assertEqual(self.scan(o, action='exposure').status_code, 200)
        self.assertEqual(self.scan(o, action='exposure').status_code, 400)                    # a repeat needs its reason
        self.assertEqual(self.scan(o, action='exposure', reason='Patient moved').status_code, 200)
        self.assertEqual(self.scan(o, action='complete').status_code, 400)                    # CT: DLP required
        r = self.scan(o, action='complete', dlpMgyCm='850.5', ctdiVolMgy='55')
        self.assertEqual((r.status_code, r.data['status']), (200, 'SCANNED'))
        s = r.data['scans'][0]
        self.assertEqual((s['exposures'], len(s['repeats']), s['repeats'][0]['reason'], s['dose']['dlpMgyCm']), (2, 1, 'Patient moved', '850.50'))
        self.assertEqual(self.scan(o, action='complete', dlpMgyCm='1').status_code, 400)      # no scan in progress now

    def test_contrast_and_consumables_taken_once(self):
        item = PharmacyMedicine.all_items.create(item_code='RAD-001', name='Iohexol 350 50 ml', category='OTHER', unit_of_measure='bottle',
                                                 item_type='CONSUMABLE', is_billable=False, unit_price=0, cost_price=Decimal('500'))
        batch = PharmacyBatch.all_batches.create(medicine=item, batch_number='L1', manufacturing_date=timezone.localdate(),
                                                 expiry_date=timezone.localdate() + datetime.timedelta(days=300), initial_quantity=5,
                                                 available_quantity=0, cost_price=Decimal('500'), received_by=self.tech)
        stock.put(batch, 5, 'OPENING_STOCK', user=self.tech, reference_type='TEST', location=InventoryLocation.objects.get(code='RAD-STORE'))
        self.client.force_authenticate(self.tech)
        store = self.client.get('/api/v1/radiology/technologist/').data['store']
        self.assertEqual((store[0]['code'], store[0]['onHand']), ('RAD-001', 5))
        o = self.order(self.man, self.cect)
        from . import safety
        for key in ('CONTRAST_HISTORY', 'CREATININE', 'CONTRAST_CONSENT'):   # contrast checks cleared by the radiologist
            safety.override(self.radiologist, o.id, key, 'Cleared for this test scan')
        self.assertEqual(self.start(o).status_code, 200)
        self.scan(o, action='exposure')
        self.assertEqual(self.scan(o, action='complete', dlpMgyCm='600').status_code, 400)    # contrast not recorded
        body = {'action': 'complete', 'dlpMgyCm': '600', 'contrastAgent': 'Iohexol 350', 'contrastVolumeMl': '80', 'contrastLot': 'L1',
                'contrastReaction': 'MILD', 'consumables': [{'itemId': str(item.id), 'qty': 2}]}
        no_answer = {k: v for k, v in body.items() if k != 'contrastReaction'}
        self.assertEqual(self.scan(o, **no_answer).status_code, 400)                          # reaction never assumed
        self.assertEqual(self.scan(o, **{**body, 'contrastReaction': ''}).status_code, 400)
        bad = self.scan(o, **{**body, 'consumables': [{'itemId': str(item.id), 'qty': 9}]})
        self.assertEqual(bad.status_code, 400)  # not enough
        self.assertEqual(stock.quantity_at(batch, 'RAD-STORE'), 5)                             # refused: nothing moved
        r = self.scan(o, **body)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['scans'][0]['contrast']['reaction'], 'MILD')
        self.assertEqual(self.scan(o, **body).status_code, 400)                               # retry: already completed
        self.assertEqual(stock.quantity_at(batch, 'RAD-STORE'), 3)                             # taken once

    def test_abandon_keeps_the_attempt_and_allows_a_new_one(self):
        o = self.order(self.man, self.ct)
        self.start(o)
        self.assertEqual(self.scan(o, action='abandon', reason='no').status_code, 400)
        r = self.scan(o, action='abandon', reason='Patient claustrophobic, needs sedation')
        self.assertEqual(r.data['status'], 'ARRIVED')
        self.assertEqual(self.start(o).status_code, 200)
        self.assertEqual(list(Scan.objects.filter(order=o).values_list('status', flat=True).order_by('started_at')), ['ABANDONED', 'IN_PROGRESS'])

    def test_downtime_takes_machine_out_of_service(self):
        self.client.force_authenticate(self.tech)
        url = f'/api/v1/radiology/machines/{self.ct1.id}/downtime/'
        self.assertEqual(self.client.post(url, {'action': 'start', 'reason': 'Tube overheating'}, format='json').status_code, 200)
        self.ct1.refresh_from_db()
        self.assertEqual(self.ct1.status, 'DOWN')
        self.assertEqual(self.start(self.order(self.man, self.ct)).status_code, 400)
        self.client.force_authenticate(self.tech)
        self.assertEqual(self.client.post(url, {'action': 'start', 'reason': 'Again'}, format='json').status_code, 400)
        r = self.client.post(url, {'action': 'end', 'resolution': 'Service engineer replaced the fan'}, format='json')
        self.assertEqual((r.status_code, r.data[0]['resolution']), (200, 'Service engineer replaced the fan'))
        self.ct1.refresh_from_db()
        self.assertEqual(self.ct1.status, 'IN_SERVICE')
        self.client.force_authenticate(self.desk)
        self.assertEqual(len(self.client.get('/api/v1/radiology/downtime/').data), 1)
