"""Emergency phase 6: the running ED bill (facility charge by triage + itemised charges, deposit, settle, waivers through
Billing's approvals, roll into the IPD bill) and the MLC register with police intimation (plan §6 phase 6 gate: totals
reconcile with orders; an unpaid discharge reaches collections)."""
from decimal import Decimal

from apps.billing.models import BillableChargeItem, Invoice, SupervisorApprovalRequest

from .models import EdLegal, EdOrder, EdVisit
from .test_phase2 import BASE
from .test_phase5 import EdDispositionTestCase


class EdBillTestCase(EdDispositionTestCase):
    def bill(self, user=None, visit=None):
        return self.as_(user or self.cashier).get(f"{BASE}/visits/{(visit or self.visit)['id']}/bill/").data

    def open_shift(self):
        r = self.as_(self.cashier).post(f'{BASE}/bills/shift/', {'openingFloat': '2000'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)

    def settle(self, payments=(), **body):
        return self.as_(self.cashier).post(f"{BASE}/visits/{self.visit['id']}/bill/settle/",
                                           {'payments': list(payments), **body}, format='json')

    def facility(self, visit=None):
        return BillableChargeItem.objects.filter(source_reference_id=(visit or self.visit)['id'], service_code__startswith='ED-FAC-')


class ChargeTests(EdBillTestCase):
    def test_facility_charge_follows_the_most_urgent_triage(self):
        live = self.facility().exclude(status='CANCELLED')
        self.assertEqual([(c.service_code, c.total_amount) for c in live], [('ED-FAC-ORANGE', Decimal('1500.00'))])
        self.triage(self.visit['id'], 'IMMEDIATE')                                       # worse: replaced
        self.assertEqual(self.facility().get(status='PENDING').service_code, 'ED-FAC-RED')
        self.assertTrue(self.facility().filter(service_code='ED-FAC-ORANGE', status='CANCELLED').exists())
        self.triage(self.visit['id'], 'STANDARD')                                        # better: kept at Red
        self.assertEqual(self.facility().get(status='PENDING').service_code, 'ED-FAC-RED')

    def test_brought_dead_has_no_facility_charge(self):
        v = self.arrive(arrivalMode='BROUGHT_DEAD')
        self.assertFalse(self.facility(v).exists())

    def test_totals_reconcile_with_orders(self):
        ecg = self.order(self.doctor, kind='PROCEDURE', name='ECG 12-lead').data[0]
        lines = self.order(self.doctor, kind='NURSING', name='Two large-bore IV lines').data[0]
        self.order(self.doctor, kind='LAB', name='CBC')
        b = self.bill()
        self.assertEqual(next(o for o in b['orders'] if o['id'] == ecg['id'])['note'], 'Charged when done')
        self.as_(self.nurse).post(f"{BASE}/orders/{ecg['id']}/done/")
        self.as_(self.nurse).post(f"{BASE}/orders/{lines['id']}/done/")
        b = self.bill()
        rows = {o['name']: o for o in b['orders']}
        self.assertEqual(rows['ECG 12-lead']['amount'], '300.00')
        self.assertEqual(rows['CBC']['amount'], '350.00')
        self.assertIsNone(rows['Two large-bore IV lines']['amount'])
        self.assertIn('No ED tariff', rows['Two large-bore IV lines']['note'])
        # every line is the facility charge or one order's charge, and the total is their sum
        self.assertEqual(sum(Decimal(x['amount']) for x in b['lines']), Decimal(b['totals']['gross']))
        self.assertEqual(Decimal(b['totals']['gross']), Decimal('1500') + Decimal('300') + Decimal('350'))
        self.assertEqual(b['status'], 'OPEN')


class CashierTests(EdBillTestCase):
    def test_settle_with_deposit_and_cash(self):
        self.assertEqual(self.settle([{'tenderMode': 'CASH', 'amount': '100'}]).status_code, 400)   # no shift yet
        self.open_shift()
        r = self.as_(self.cashier).post(f"{BASE}/visits/{self.visit['id']}/bill/deposit/", {'amount': '500', 'tenderMode': 'CASH'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['totals']['depositHeld'], '500.00')
        self.assertEqual(self.settle([{'tenderMode': 'CASH', 'amount': '5000'}]).status_code, 400)  # more than due
        r = self.settle([{'tenderMode': 'DEPOSIT_DEDUCTION', 'amount': '500'}, {'tenderMode': 'CASH', 'amount': '1000'}])
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['status'], 'SETTLED')
        inv = Invoice.objects.get(invoice_number=r.data['invoices'][0]['number'])
        self.assertEqual((inv.category, inv.encounter_type, inv.status, inv.total), ('EMERGENCY', 'EMERGENCY', 'PAID', Decimal('1500.00')))
        self.assertEqual(r.data['totals']['depositHeld'], '0.00')

    def test_paid_test_never_drawn_is_refunded_when_the_patient_leaves(self):
        """Phase 4 finding: a CBC billed and paid, then dropped at close because it was never drawn, kept the money."""
        from apps.billing.models import RefundRequest
        self.open_shift()
        cbc = self.order(self.doctor, kind='LAB', name='CBC').data[0]
        due = self.bill()['totals']['due']
        self.assertEqual(self.settle([{'tenderMode': 'CASH', 'amount': due}]).status_code, 200)
        self.decide(self.doctor, 'DISCHARGED', diagnosis='Gastritis', advice='Bland diet')
        self.assertEqual(self.close(self.nurse).status_code, 200)
        lab = EdOrder.objects.get(pk=cbc['id']).lab_order
        self.assertEqual(lab.status, 'CANCELLED')
        charge = BillableChargeItem.objects.get(source_reference_id=str(lab.id))
        refund = RefundRequest.objects.get(invoice=charge.invoice)
        self.assertEqual(refund.requested_amount, charge.total_amount)          # for Billing to approve and pay back
        self.assertIn('not done', refund.reason)

    def test_nurse_and_doctor_cannot_take_money(self):
        for u in (self.nurse, self.doctor):
            self.assertEqual(self.as_(u).post(f"{BASE}/visits/{self.visit['id']}/bill/settle/", {}, format='json').status_code, 403)
        self.assertEqual(self.bill(self.nurse)['totals']['gross'], '1500.00')                       # but can read it

    def test_waiver_goes_through_billing_approval(self):
        self.open_shift()
        r = self.settle(discountAmount='1500', discountReason='MLC')
        self.assertEqual(r.status_code, 400)
        self.assertIn('waiver', r.data['error'])
        r = self.as_(self.cashier).post(f"{BASE}/visits/{self.visit['id']}/bill/waiver/",
                                        {'kind': 'MLC', 'reason': 'Police case, free care', 'percent': 100}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['waivers'][0]['status'], 'PENDING')
        supervisor = self.boss
        SupervisorApprovalRequest.objects.filter(pk=r.data['waivers'][0]['id']).update(status='APPROVED', approved_by=supervisor)
        r = self.settle()
        self.assertEqual(r.status_code, 200, r.data)
        inv = r.data['invoices'][0]
        self.assertEqual((inv['total'], inv['discount'], inv['status']), ('0.00', '1500.00', 'PAID'))
        self.assertTrue(r.data['waivers'][0]['used'])

    def test_unpaid_discharge_reaches_collections(self):
        self.decide(self.doctor, 'DISCHARGED', diagnosis='Gastritis', advice='Bland diet')
        self.close(self.nurse)
        b = self.bill()
        self.assertEqual(b['status'], 'OUTSTANDING')
        inv = Invoice.objects.get(invoice_number=b['invoices'][0]['number'])
        from apps.billing.services import BillingReportingService
        self.assertIn(inv.status, BillingReportingService.OUTSTANDING_STATUSES)                  # a receivable
        self.assertEqual(inv.balance, Decimal('1500.00'))
        listed = self.as_(self.cashier).get(f'{BASE}/bills/').data
        self.assertEqual([x['edNumber'] for x in listed], [self.visit['edNumber']])
        self.open_shift()                                                                       # paid later at the desk
        r = self.settle([{'tenderMode': 'UPI', 'amount': '1500', 'reference': 'UPI-1'}])
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['status'], 'SETTLED')


class AdmitBillAndMlcTests(EdBillTestCase):
    def test_admitted_bill_and_mlc_go_to_ipd(self):
        from apps.accounts.models import DoctorProfile, RoleType, User
        from apps.billing.services import IPDRunningLedgerService
        from apps.ipd.models import AdmissionReferralAdvice, InpatientAdmission
        from apps.ipd.testing import assign_ipd
        from apps.organization.models import Bed
        DoctorProfile.objects.create(user=self.doctor, license_number='MCI-ED-2', department='Emergency', qualification='MD',
                                     consultation_fee=Decimal('0'))
        self.as_(self.doctor).post(f"{BASE}/visits/{self.visit['id']}/mlc/", {'incidentType': 'RTA', 'incidentLocation': 'NH-48'}, format='json')
        self.as_(self.reception).post(f"{BASE}/visits/{self.visit['id']}/mlc/intimate/", {'policeStation': 'Sector 5 PS', 'officer': 'HC Rao 4411'}, format='json')
        self.decide(self.doctor, 'ADMITTED', diagnosis='Head injury', advice='Neuro observation', details={'wardType': 'ICU'})
        self.open_shift()
        self.assertEqual(self.settle().status_code, 400)                                       # goes on the IPD bill
        desk = User.objects.create_user(username='ipd_desk2', email='ipd2@h.test', password='x', role=RoleType.RECEPTIONIST)
        assign_ipd(desk)
        from .testing_beds import ward_bed
        bed = ward_bed('ICU-9', Decimal('5000'))
        from apps.billing.models import TariffMaster   # Billing prices the bed's type (a client hospital admits only to a priced bed)
        TariffMaster.objects.get_or_create(code='BED-GEN-01', defaults={'name': 'General bed (per day)', 'department': 'IPD',
                                                                        'base_price': Decimal('5000.00'), 'is_active': True})
        ref = AdmissionReferralAdvice.objects.get(patient_id=self.visit['patient']['id'])
        from apps.ipd.testing import reserve_bed
        r = self.as_(desk).post('/api/v1/ipd/admissions/', {'patientId': self.visit['patient']['id'], 'bedId': str(bed.id),
                                                            'bedRequestId': reserve_bed(self.visit['patient']['id'], bed),
                                                            'referralAdviceId': str(ref.id), 'wardName': 'ICU'}, format='json')
        self.assertIn(r.status_code, (200, 201), r.data)
        adm = InpatientAdmission.objects.get(patient_id=self.visit['patient']['id'])
        self.assertTrue(self.facility().filter(status='PENDING').exists())                     # not invoiced in ED…
        summary = IPDRunningLedgerService.get_running_bill_summary(adm.id)
        self.assertGreaterEqual(summary['bill_total'], Decimal('1500.00'))                     # …it is on the IPD bill
        self.assertEqual(self.bill()['status'], 'TO_IPD')
        mlc = adm.mlc_record
        self.assertEqual((mlc.police_station_name, mlc.constable_name_badge, mlc.incident_location),
                         ('Sector 5 PS', 'HC Rao 4411', 'NH-48'))
        self.assertIsNotNone(mlc.intimation_sent_at)


class MlcRegisterTests(EdBillTestCase):
    def test_police_arrival_opens_register_and_intimation_clears_it(self):
        v = self.arrive(arrivalMode='POLICE')
        rec = EdLegal.objects.get(visit_id=v['id'])
        self.assertTrue(rec.mlc_number.startswith('ED-MLC-'))
        board = self.as_(self.nurse).get(f'{BASE}/board/').data
        self.assertEqual(board['counts']['mlcPending'], 1)
        pending = self.as_(self.reception).get(f'{BASE}/mlc-register/', {'pending': 1}).data
        self.assertEqual([x['edNumber'] for x in pending], [v['edNumber']])
        self.assertEqual(self.as_(self.reception).post(f"{BASE}/visits/{v['id']}/mlc/intimate/", {'policeStation': 'City PS'}, format='json').status_code, 400)
        r = self.as_(self.reception).post(f"{BASE}/visits/{v['id']}/mlc/intimate/", {'policeStation': 'City PS', 'officer': 'SI Mehra'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.as_(self.nurse).get(f'{BASE}/board/').data['counts']['mlcPending'], 0)
        self.assertEqual(self.as_(self.cashier).get(f'{BASE}/mlc-register/').status_code, 403)

    def test_mark_mlc_later_and_register_counts_for_disposition(self):
        self.assertFalse(EdVisit.objects.get(pk=self.visit['id']).is_mlc)
        r = self.as_(self.nurse).post(f"{BASE}/visits/{self.visit['id']}/mlc/", {'incidentType': 'ASSAULT', 'injuryNature': 'Laceration scalp'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['incidentLabel'], 'Assault')
        self.assertEqual(self.as_(self.nurse).post(f"{BASE}/visits/{self.visit['id']}/mlc/", {'incidentType': 'ALIENS'}, format='json').status_code, 400)
        consent = {'signedBy': 'Ravi', 'relation': 'Brother', 'witness': 'Nurse Asha', 'risksExplained': True}
        self.assertEqual(self.decide(self.doctor, 'LAMA', diagnosis='Scalp laceration', details=consent).status_code, 400)
        self.as_(self.reception).post(f"{BASE}/visits/{self.visit['id']}/mlc/intimate/", {'policeStation': 'Sector 5 PS', 'officer': 'HC Rao'}, format='json')
        r = self.decide(self.doctor, 'LAMA', diagnosis='Scalp laceration', details=consent)     # the register's intimation counts
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['disposition']['details']['policeStation'], 'Sector 5 PS')
