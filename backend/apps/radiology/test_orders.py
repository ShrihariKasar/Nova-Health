"""Radiology phase 2: an OPD order appears once and a retry never double-charges; walk-ins need the referring doctor
and an uploaded prescription; no machine or patient is double-booked; pay-first check-in with an authorised emergency
exception; cancellation releases an unpaid charge and raises a refund for a paid one; every step audited."""
import datetime
import shutil
import tempfile
from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import BillableChargeItem, ChargeItemStatus, Invoice, InvoiceItem, InvoiceStatus, RefundRequest
from apps.opd.models import OpdVisit, VisitStatus
from apps.organization import access
from apps.patients.models import Patient
from .models import Machine, RadiologyOrder, Study

MEDIA = tempfile.mkdtemp()
PDF = b'%PDF-1.4\n%%EOF'


def user(email, role):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role, first_name=email.split('@')[0].title())


@override_settings(MEDIA_ROOT=MEDIA)
class RadiologyOrderTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.hadmin = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.radadmin = user('radadmin@h.test', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.radadmin, 'RADIOLOGY', self.hadmin)
        self.desk = user('desk@h.test', RoleType.RADIOLOGY_FRONT_DESK)
        self.radiologist = user('rad@h.test', RoleType.RADIOLOGIST)
        self.tech = user('tech@h.test', RoleType.RADIOGRAPHER)
        self.doc = user('doc@h.test', RoleType.DOCTOR)
        self.other_doc = user('doc2@h.test', RoleType.DOCTOR)
        self.profile = DoctorProfile.objects.create(user=self.doc, license_number='L1', department='Medicine', qualification='MD')
        self.patient = Patient.objects.create(uhid='NH-R-1', first_name='Arun', last_name='Rao', date_of_birth='1990-05-01', gender='MALE', phone_number='9000000001')
        self.patient2 = Patient.objects.create(uhid='NH-R-2', first_name='Ravi', last_name='K', date_of_birth='1980-01-01', gender='MALE', phone_number='9000000002')
        self.visit = OpdVisit.objects.create(visit_number='V-1', token_number=1, visit_date=timezone.localdate(), patient=self.patient,
                                             doctor=self.profile, status=VisitStatus.IN_CONSULTATION)
        self.ct = Study.objects.create(code='CT-HEAD-P', name='CT Head (plain)', modality_id='CT', price=Decimal('2500'), duration_minutes=20)
        self.xr = Study.objects.create(code='XR-CHEST', name='X-ray chest PA', modality_id='XR', price=Decimal('400'))
        self.ct1 = Machine.objects.create(code='CT-01', name='CT', modality_id='CT', serial_no='S1')
        self.ct2 = Machine.objects.create(code='CT-02', name='CT 2', modality_id='CT', serial_no='S2')

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client

    def opd_order(self, studies=None, who=None, priority='ROUTINE'):
        return self.as_(who or self.doc).post(f'/api/v1/radiology/visits/{self.visit.id}/orders/',
                                              {'studies': studies or [str(self.ct.id)], 'priority': priority, 'indication': 'Headache'}, format='json')

    def act(self, order_id, action, who=None, **body):
        return self.as_(who or self.desk).post(f'/api/v1/radiology/orders/{order_id}/{action}/', body, format='json')

    def slot(self, hours=2):
        # from 08:00 tomorrow, so every slot in a test is in the future and on the same day whatever time the suite runs
        base = (timezone.localtime() + datetime.timedelta(days=1)).replace(hour=8, minute=0, second=0, microsecond=0, tzinfo=None)
        return (base + datetime.timedelta(hours=hours)).isoformat()

    def settle(self, order):
        c = BillableChargeItem.objects.get(department='RADIOLOGY', source_reference_id=str(order.id))
        inv = Invoice.objects.create(invoice_number=f'INV-T-{order.accession_number}', patient=order.patient, date=str(timezone.localdate()),
                                     total=c.total_amount, paid=c.total_amount, balance=0, status=InvoiceStatus.PAID)
        InvoiceItem.objects.create(invoice=inv, description=c.service_name, total=c.total_amount, source_reference_id=str(order.id))
        c.invoice, c.status = inv, ChargeItemStatus.INVOICED
        c.save()
        return inv

    # ---- ordering

    def test_opd_order_appears_once_and_retry_never_double_charges(self):
        r = self.opd_order()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertTrue(r.data[0]['accession'].startswith('RAD-'))
        r2 = self.opd_order()                                         # the doctor's browser retries
        self.assertEqual((r2.status_code, r2.data[0]['created'], r2.data[0]['id']), (200, False, r.data[0]['id']))
        self.assertEqual(RadiologyOrder.objects.count(), 1)
        charges = BillableChargeItem.objects.filter(department='RADIOLOGY')
        self.assertEqual((charges.count(), charges[0].total_amount), (1, Decimal('2500.00')))
        o = RadiologyOrder.objects.get()
        self.assertEqual((o.source, o.requesting_clinician, o.visit_id), ('OPD', 'Dr. Doc', str(self.visit.id)))
        self.assertEqual(self.opd_order(who=self.other_doc).status_code, 403)   # another doctor's patient
        self.assertEqual(self.opd_order(who=self.desk).status_code, 403)

    def test_closed_visit_and_unknown_study_refused(self):
        self.assertEqual(self.opd_order(studies=['NOPE']).status_code, 400)
        self.visit.status = VisitStatus.COMPLETED
        self.visit.save()
        self.assertEqual(self.opd_order().status_code, 400)

    def test_walk_in_needs_referrer_and_prescription_upload(self):
        base = {'uhid': 'NH-R-2', 'studyId': str(self.xr.id), 'referringDoctor': 'Dr. Outside', 'referringRegistrationNo': 'MMC-123',
                'prescriptionDate': str(timezone.localdate())}
        c = self.as_(self.desk)
        self.assertEqual(c.post('/api/v1/radiology/orders/', {**base, 'uhid': 'NOBODY'}, format='json').status_code, 400)  # Reception registers
        self.assertEqual(c.post('/api/v1/radiology/orders/', {**base, 'referringRegistrationNo': ''}, format='json').status_code, 400)
        future = str(timezone.localdate() + datetime.timedelta(days=2))
        self.assertEqual(c.post('/api/v1/radiology/orders/', {**base, 'prescriptionDate': future}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.tech).post('/api/v1/radiology/orders/', base, format='json').status_code, 403)
        r = self.as_(self.desk).post('/api/v1/radiology/orders/', base, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self.as_(self.desk).post('/api/v1/radiology/orders/', base, format='json').status_code, 400)  # same prescription
        oid = r.data['id']
        self.assertEqual(self.act(oid, 'queue').status_code, 200)
        self.settle(RadiologyOrder.objects.get(id=oid))
        r = self.act(oid, 'check-in')
        self.assertEqual(r.status_code, 400)
        self.assertIn('prescription', r.data['detail'])
        up = self.client.post('/api/v1/files/', {'owner_type': 'radiology.order', 'owner_id': oid, 'kind': 'PRESCRIPTION',
                                                 'file': SimpleUploadedFile('rx.pdf', PDF)}, format='multipart')
        self.assertEqual(up.status_code, 201, up.data)
        r = self.act(oid, 'check-in')
        self.assertEqual((r.status_code, r.data['status'], r.data['payment']['state']), (200, 'ARRIVED', 'PAID'))

    # ---- scheduling

    def test_no_double_booking_and_reschedule_keeps_history(self):
        a = self.opd_order().data[0]['id']
        self.visit.patient = self.patient2
        b = RadiologyOrder.objects.create(accession_number='RAD-T-2', patient=self.patient2, study=self.ct, source='OPD', ordered_by=self.doc).id
        when = self.slot()
        self.assertEqual(self.act(a, 'book', machineId=str(self.ct1.id), startsAt=when).status_code, 200)
        r = self.act(b, 'book', machineId=str(self.ct1.id), startsAt=when)
        self.assertEqual(r.status_code, 400)
        self.assertIn('already booked', r.data['detail'])
        later = (datetime.datetime.fromisoformat(when) + datetime.timedelta(minutes=10)).isoformat()   # overlaps the 20-min slot
        self.assertEqual(self.act(b, 'book', machineId=str(self.ct1.id), startsAt=later).status_code, 400)
        self.assertEqual(self.act(b, 'book', machineId=str(self.ct2.id), startsAt=when).status_code, 200)   # other machine is free
        self.assertEqual(self.act(a, 'book', machineId=str(self.ct2.id), startsAt=self.slot(5)).status_code, 400)  # move needs a reason
        r = self.act(a, 'book', machineId=str(self.ct2.id), startsAt=self.slot(5), note='Patient asked for evening')
        self.assertEqual(r.status_code, 200)
        hist = self.as_(self.desk).get(f'/api/v1/radiology/orders/{a}/').data['bookingHistory']
        self.assertEqual([h['status'] for h in hist], ['MOVED', 'BOOKED'])
        self.assertEqual(self.act(a, 'book', machineId=str(self.ct1.id), startsAt='2020-01-01T09:00').status_code, 400)  # past
        self.assertEqual(self.act(a, 'queue').status_code, 400)                         # CT is booked, not queued
        self.ct1.status, self.ct1.status_note = 'DOWN', 'Tube fault'
        self.ct1.save()
        self.assertEqual(self.act(a, 'book', machineId=str(self.ct1.id), startsAt=self.slot(8), note='Move it again').status_code, 400)
        sched = self.as_(self.desk).get('/api/v1/radiology/schedule/', {'date': when[:10]}).data
        self.assertEqual(sum(len(m['bookings']) for m in sched['machines']), 2)

    def test_patient_never_double_booked_and_xray_tokens(self):
        a = self.opd_order().data[0]['id']
        b = self.opd_order(studies=[str(Study.objects.create(code='CT-CHEST', name='CT chest', modality_id='CT', price=1).id)]).data[0]['id']
        when = self.slot()
        self.act(a, 'book', machineId=str(self.ct1.id), startsAt=when)
        r = self.act(b, 'book', machineId=str(self.ct2.id), startsAt=when)
        self.assertEqual(r.status_code, 400)
        self.assertIn('patient already', r.data['detail'])
        x1 = self.opd_order(studies=[str(self.xr.id)]).data[0]['id']
        x2 = RadiologyOrder.objects.create(accession_number='RAD-T-X', patient=self.patient2, study=self.xr, source='OPD', ordered_by=self.doc).id
        self.assertEqual(self.act(x1, 'queue').data['queue']['token'], 1)
        self.assertEqual(self.act(x2, 'queue').data['queue']['token'], 2)
        self.assertEqual(self.act(x1, 'queue').status_code, 400)                        # already has a token

    # ---- billing

    def test_pay_first_and_emergency_exception(self):
        oid = self.opd_order(priority='ROUTINE').data[0]['id']
        self.act(oid, 'book', machineId=str(self.ct1.id), startsAt=self.slot())
        r = self.act(oid, 'check-in')
        self.assertEqual(r.status_code, 400)
        self.assertIn('Billing has not cleared', r.data['detail'])
        self.assertEqual(self.act(oid, 'exception', who=self.radiologist, reason='Head injury, GCS falling').status_code, 400)  # routine
        o = RadiologyOrder.objects.get(id=oid)
        o.priority = 'STAT'
        o.save()
        self.assertEqual(self.act(oid, 'exception', who=self.desk, reason='Head injury, GCS falling').status_code, 403)
        self.assertEqual(self.act(oid, 'exception', who=self.radiologist, reason='no').status_code, 400)
        r = self.act(oid, 'exception', who=self.radiologist, reason='Head injury, GCS falling')
        self.assertEqual((r.status_code, r.data['payment']['state']), (200, 'EXCEPTION'))
        r = self.act(oid, 'check-in')
        self.assertEqual((r.status_code, r.data['status']), (200, 'ARRIVED'))
        self.assertEqual(BillableChargeItem.objects.get(source_reference_id=oid).status, ChargeItemStatus.PENDING)  # still to collect
        self.assertTrue(AuditLog.objects.filter(action='RADIOLOGY_EMERGENCY_EXCEPTION', entity_id=oid).exists())

    def test_stat_goes_straight_in_but_routine_needs_a_slot(self):
        oid = self.opd_order().data[0]['id']
        self.settle(RadiologyOrder.objects.get(id=oid))
        self.assertEqual(self.act(oid, 'check-in').status_code, 400)
        RadiologyOrder.objects.filter(id=oid).update(priority='STAT')
        self.assertEqual(self.act(oid, 'check-in').status_code, 200)

    def test_cancel_unpaid_releases_charge_and_paid_raises_refund(self):
        a = self.opd_order().data[0]['id']
        self.act(a, 'book', machineId=str(self.ct1.id), startsAt=self.slot())
        self.assertEqual(self.act(a, 'cancel', reason='no').status_code, 400)
        r = self.act(a, 'cancel', reason='Doctor withdrew the request')
        self.assertEqual((r.status_code, r.data['status'], r.data['payment']['state']), (200, 'CANCELLED', 'CANCELLED'))
        self.assertEqual(BillableChargeItem.objects.get(source_reference_id=a).status, ChargeItemStatus.CANCELLED)
        self.assertEqual(self.as_(self.desk).get('/api/v1/radiology/schedule/', {'date': self.slot()[:10]}).data['machines'][0]['bookings'], [])
        self.assertEqual(self.act(a, 'cancel', reason='Doctor withdrew the request').status_code, 400)   # once only
        b = self.opd_order(studies=[str(self.xr.id)]).data[0]['id']
        inv = self.settle(RadiologyOrder.objects.get(id=b))
        r = self.act(b, 'cancel', reason='Patient left before the scan')
        self.assertEqual(r.status_code, 200, r.data)
        refund = RefundRequest.objects.get(invoice=inv)
        self.assertEqual((refund.requested_amount, r.data['cancelled']['refund']), (Decimal('400.00'), refund.refund_number))
        # a new order for the same study on the visit is allowed after cancelling, with a fresh charge
        self.assertEqual(self.opd_order(studies=[str(self.xr.id)]).data[0]['created'], True)

    def test_worklist_roles_and_audit(self):
        oid = self.opd_order().data[0]['id']
        for u in (self.desk, self.tech, self.radiologist, self.radadmin):
            self.assertEqual(self.as_(u).get('/api/v1/radiology/orders/').status_code, 200)
        self.assertEqual(self.as_(self.doc).get('/api/v1/radiology/orders/').status_code, 403)
        self.assertEqual(self.as_(self.doc).get('/api/v1/radiology/catalogue/').status_code, 200)
        rows = self.as_(self.desk).get('/api/v1/radiology/orders/').data['orders']
        self.assertEqual((len(rows), rows[0]['payment']['state'], rows[0]['payment']['amount']), (1, 'PENDING', '2500.00'))
        self.assertEqual(self.act(oid, 'book', who=self.tech, machineId=str(self.ct1.id), startsAt=self.slot()).status_code, 403)
        self.act(oid, 'book', machineId=str(self.ct1.id), startsAt=self.slot())
        d = self.as_(self.desk).get(f'/api/v1/radiology/orders/{oid}/').data
        self.assertEqual([h['action'] for h in d['history']], ['ORDER_CREATED', 'SLOT_BOOKED'])
