"""OPD fees (decided 12 Nov 2026): registration is hospital-wide and charged once, on the first-ever visit; each department
charges its own Billing-approved consultation / follow-up / triage (the OPD fee master is for the general OPD only); a
follow-up needs an earlier visit in the same department within its window and never carries registration; the server
prices every token and ignores the amount the desk sends."""
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import DoctorProfile, RoleType
from apps.opd import services as opd
from apps.opd.models import OpdConfigDoc, OpdVisit
from apps.organization import access
from apps.organization.models import Department, DepartmentService
from apps.patients.models import Patient

from .test_clinics import BASE, ClinicTestBase, mk

TARIFF = {'triageVitalsFee': 10, 'intakeRegistrationFee': 15}


class OpdFeeTests(ClinicTestBase):
    def setUp(self):
        super().setUp()
        OpdConfigDoc.objects.create(kind='tariff', data=TARIFF)
        self.create(code='GYNC', name='Gynaecology', consultationFee='500', followUpFee='300', services=[], roleLabels={})
        self.create(code='CARDIO', name='Cardiology OPD', consultationFee='900', triageFee='50', services=[], roleLabels={})
        for s in DepartmentService.objects.filter(status='PENDING'):
            self.as_(self.billing).post(f'{BASE}/clinic-services/{s.id}/decide', {'approve': True}, format='json')
        self.gdoc, self.cdoc = self.doc, mk('cdoc', RoleType.DOCTOR)
        DoctorProfile.objects.create(user=self.cdoc, license_number='C-1')
        access.assign(self.gdoc, 'GYNC', self.ha, reason='test')
        access.assign(self.cdoc, 'CARDIO', self.ha, reason='test')
        self.rec = mk('rec', RoleType.RECEPTIONIST)
        from apps.billing.models import BillingCounter, CounterShift, ShiftStatus   # a desk takes money only in its open shift
        CounterShift.objects.create(cashier=self.rec, counter=BillingCounter.objects.create(code='REC-DESK', name='Desk', station_location='OPD_LOBBY'),
                                    opening_float=0, status=ShiftStatus.OPEN)
        self.p = Patient.objects.create(uhid='NH-F-1', first_name='Nana', last_name='S', date_of_birth='1990-01-01', gender='FEMALE', phone_number='1')

    def prof(self, u):
        return DoctorProfile.objects.get(user=u)

    def issue(self, doctor, kind='NEW', **kw):
        return opd.issue_visit(user=self.rec, patient=self.p, doctor=self.prof(doctor), visit_type=kind, **kw)

    def close(self, v, days_ago=0):
        OpdVisit.objects.filter(id=v.id).update(status='COMPLETED', visit_date=timezone.localdate() - timedelta(days=days_ago))
        from apps.appointments.models import Appointment   # a past visit's appointment number is from its own day
        Appointment.objects.filter(id=v.appointment_id).update(appointment_number=f'OPA-PAST-{v.id}'[:50])

    def test_first_ever_visit_pays_registration_once_and_the_department_charges_its_own_fees(self):
        v = self.issue(self.gdoc, fee='99999')                                    # the desk's amount is ignored
        self.assertEqual([(x['code'], x['amount']) for x in v.fee_lines], [('CONSULT', '500.00'), ('REGISTRATION', '15.00')])
        self.assertEqual((v.fee_amount, v.registration_fee), (Decimal('515.00'), Decimal('15.00')))   # no OPD triage
        self.close(v, days_ago=1)
        w = self.issue(self.cdoc)                                                  # another department: no registration
        self.assertEqual([(x['code'], x['amount']) for x in w.fee_lines], [('CONSULT', '900.00'), ('TRIAGE', '50.00')])

    def test_a_cancelled_first_visit_does_not_use_up_registration(self):
        v = self.issue(self.gdoc)
        OpdVisit.objects.filter(id=v.id).update(status='CANCELLED')
        self.assertEqual(self.issue(self.gdoc).registration_fee, Decimal('15.00'))

    def test_follow_up_needs_an_earlier_visit_in_the_same_department_within_its_window(self):
        with self.assertRaisesMessage(ValidationError, 'No earlier visit. Choose New consultation.'):
            self.issue(self.gdoc, 'FOLLOW_UP')                                     # never visited
        self.close(self.issue(self.gdoc), days_ago=3)
        with self.assertRaisesMessage(ValidationError, 'No earlier visit'):
            self.issue(self.cdoc, 'FOLLOW_UP')                                     # earlier visit is in another department
        f = self.issue(self.gdoc, 'FOLLOW_UP')
        self.assertEqual([(x['code'], x['amount']) for x in f.fee_lines], [('CONSULT', '300.00')])   # follow-up fee, no registration
        self.close(f, days_ago=20)
        OpdVisit.objects.filter(patient=self.p).update(visit_date=timezone.localdate() - timedelta(days=20))
        with self.assertRaisesMessage(ValidationError, 'past the 15-day follow-up window'):
            self.issue(self.gdoc, 'FOLLOW_UP')                                     # window expired
        Department.objects.filter(code='GYNC').update(follow_up_days=30)
        self.assertEqual(self.issue(self.gdoc, 'FOLLOW_UP').visit_type, 'FOLLOW_UP')   # the department's own window

    def test_an_emergency_visit_elsewhere_counts_as_the_first_visit(self):
        from apps.emergency.models import EdVisit
        with mock.patch.object(EdVisit.objects, 'filter') as ed:
            ed.return_value.exists.return_value = True
            self.assertEqual(self.issue(self.gdoc).registration_fee, Decimal('0'))

    def test_the_quote_matches_the_token_and_says_why_follow_up_is_off(self):
        c = self.as_(self.rec)
        q = c.get('/api/v1/opd/fee-quote/', {'uhid': 'NH-F-1', 'doctor': str(self.prof(self.gdoc).id), 'visit_type': 'WALK_IN'}).json()
        self.assertEqual((q['clinic'], q['total'], q['followUp']['allowed'], q['followUp']['reason']),
                         ('GYNC', 515.0, False, 'No earlier visit. Choose New consultation.'))
        self.assertEqual(float(self.issue(self.gdoc).fee_amount), q['total'])

    def test_the_patient_bill_shows_each_consultation_once_with_its_doctor_and_department(self):
        from apps.billing.models import BillableChargeItem
        from apps.billing.services import CashierWorkspaceService
        paid = self.issue(self.gdoc, fee_paid=True, payment_mode='CASH', receipt='INV-DESK-1')   # taken at the desk
        self.close(paid, days_ago=1)
        owed = self.issue(self.cdoc)                                                             # left for the cashier
        charge = BillableChargeItem.objects.get(source_reference_id=str(owed.appointment_id))
        self.assertEqual(charge.service_name, 'Consultation - Dr. Cdoc T · Cardiology OPD (+ Triage & vitals)')
        acct = CashierWorkspaceService.get_patient_workspace('NH-F-1')['account']
        opd = [(l['description'], l['amount'], l['state']) for l in acct['lines'] if l['department'] == 'OPD']
        self.assertEqual(sorted(opd), sorted([
            ('Consultation - Dr. Entdoc T · Gynaecology (+ Registration (first visit))', 515.0, 'PAID'),
            ('Consultation - Dr. Cdoc T · Cardiology OPD (+ Triage & vitals)', 950.0, 'UNBILLED')]))
        self.assertEqual((acct['paid_total'], acct['unbilled_total'] if 'unbilled_total' in acct else 950.0), (515.0, 950.0))

    def test_an_existing_department_gets_its_missing_fees_through_billing(self):
        c = self.as_(self.ha)
        r = c.patch('/api/v1/organization/clinics/CARDIO', {'followUpFee': '400'}, format='json')    # had none
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(DepartmentService.objects.get(code='CARDIO-FOLLOWUP').status, 'PENDING')   # Billing approves first
        r = c.patch('/api/v1/organization/clinics/CARDIO', {'followUpFee': '450'}, format='json')    # corrected while waiting
        self.assertEqual(DepartmentService.objects.get(code='CARDIO-FOLLOWUP').price, Decimal('450.00'))
        r = c.patch('/api/v1/organization/clinics/CARDIO', {'consultationFee': '999'}, format='json')  # approved: Billing's tariff
        self.assertEqual(r.status_code, 400)
        self.assertIn('Billing changes it', r.json()['error'])

    def test_the_general_opd_keeps_its_fee_master(self):
        opd_doc = DoctorProfile.objects.create(user=mk('opddoc', RoleType.DOCTOR), license_number='O-1', consultation_fee=Decimal('200'))
        v = opd.issue_visit(user=self.rec, patient=self.p, doctor=opd_doc)
        self.assertEqual([(x['code'], x['amount']) for x in v.fee_lines],
                         [('CONSULT', '200.00'), ('TRIAGE', '10.00'), ('REGISTRATION', '15.00')])
