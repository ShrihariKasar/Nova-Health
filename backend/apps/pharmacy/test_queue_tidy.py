"""The OPD dispense queue (12 Nov 2026): an unpaid prescription older than 7 days leaves the working queue (listed under
"expired", never changed), a patient's open prescriptions sharing a medicine point at each other, and the queue looks
each medicine's stock up once per request."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.inventory.models import PharmacyMedicine
from apps.patients.models import Patient
from apps.pharmacy.models import PharmacyDispenseOrder, PharmacyDispenseOrderItem


class QueueTidyTests(TestCase):
    def setUp(self):
        self.ph = User.objects.create_user(username='ph', email='ph@t.test', password='x', role=RoleType.PHARMACIST)
        self.p = Patient.objects.create(uhid='U-Q1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        self.pcm = PharmacyMedicine.objects.create(item_code='PCM', name='Paracetamol 500 mg tablet', unit_price=2, cost_price=1)
        self.amx = PharmacyMedicine.objects.create(item_code='AMX', name='Amoxicillin 500 mg', unit_price=5, cost_price=3)
        self.old = self.order('OLD-1', [self.amx], days_ago=8)
        self.a, self.b = self.order('NEW-1', [self.pcm]), self.order('NEW-2', [self.pcm, self.amx])

    def order(self, number, meds, days_ago=0):
        o = PharmacyDispenseOrder.objects.create(order_number=number, patient=self.p, encounter_type='OPD', status='PENDING',
                                                 payment_status='UNPAID', doctor_name='Dr. Raj', total_amount=0)
        for m in meds:
            PharmacyDispenseOrderItem.objects.create(dispense_order=o, medicine=m, prescribed_quantity=10, unit_price=m.unit_price, line_total=0)
        PharmacyDispenseOrder.objects.filter(id=o.id).update(created_at=timezone.now() - timedelta(days=days_ago))
        return o

    def get(self, pill):
        c = APIClient()
        c.force_authenticate(self.ph)
        d = c.get('/api/v1/pharmacy/dispense-queue/', {'encounter_type': 'OPD', 'pill': pill}).json()
        return {o['order_number']: o for o in (d.get('results', d) if isinstance(d, dict) else d)}

    def test_old_unpaid_prescriptions_leave_the_queue_but_stay_listed(self):
        self.assertEqual(sorted(self.get('all')), ['NEW-1', 'NEW-2'])
        expired = self.get('expired')
        self.assertEqual((list(expired), expired['OLD-1']['expired']), (['OLD-1'], True))
        self.old.refresh_from_db()
        self.assertEqual(self.old.status, 'PENDING')                        # nothing changed on the order

    def test_the_same_medicine_on_two_open_prescriptions_is_flagged(self):
        q = self.get('all')
        self.assertEqual(q['NEW-1']['same_medicine_elsewhere'], [{'order_number': 'NEW-2', 'medicines': ['Paracetamol 500 mg tablet']}])
        self.assertEqual(q['NEW-2']['same_medicine_elsewhere'], [{'order_number': 'NEW-1', 'medicines': ['Paracetamol 500 mg tablet']}])
        # the expired order's Amoxicillin does not count
        self.assertNotIn('Amoxicillin 500 mg', str(q['NEW-2']['same_medicine_elsewhere']))
