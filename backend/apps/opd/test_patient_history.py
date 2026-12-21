"""One patient history on the consultation (patient-history plan task 2, 17 Dec 2026): GET /opd/patients/<uhid>/history
gathers OPD visits, hospital stays, Emergency visits, operations, tests from every source, medicines dispensed, over-
the-counter sales linked to the patient and OPD procedures into one timeline, newest first, at most 500 entries. The
doctor and their assistant read it (the assistant's read is logged); no money; nothing cancelled or undecided."""
import json
from datetime import timedelta
from decimal import Decimal

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.clinical.models import Consultation, Prescription, PrescriptionItem
from apps.emergency.models import EdDisposition, EdVisit
from apps.inventory.models import PharmacyMedicine
from apps.ipd.models import DischargeSummary, InpatientAdmission
from apps.lab.models import LabOrder, LabReport, LabTest
from apps.opd.models import AssistantAssignment, OpdProcedure, OpdVisit
from apps.organization.models import Department
from apps.ot.models import SurgeryBooking
from apps.patients.models import Patient
from apps.pharmacy.models import PharmacyDispenseOrder, PharmacyDispenseOrderItem, PharmacyOTCSale
from apps.radiology.models import Modality, RadiologyOrder, RadiologyReport, Study


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class PatientHistoryTests(TestCase):
    url = '/api/v1/opd/patients/U-H1/history/'

    def setUp(self):
        self.raj = mk('raj', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1')
        self.smita, self.stranger = mk('smita', RoleType.DOCTOR_ASSISTANT), mk('stranger', RoleType.DOCTOR_ASSISTANT)
        AssistantAssignment.objects.create(assistant=self.smita, doctor=self.rp, active=True)
        self.desk, self.nurse, clerk = mk('desk', RoleType.RECEPTIONIST), mk('vik', RoleType.NURSE), mk('clerk', RoleType.RECEPTIONIST)
        self.p = p = Patient.objects.create(uhid='U-H1', first_name='Asha', last_name='Rao', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        now = timezone.now()
        # OPD visit with a prescription of two medicines, and an injection given at that visit
        self.visit = OpdVisit.objects.create(patient=p, doctor=self.rp, visit_date=timezone.localdate(), token_number=1, visit_number='V-H1', status='COMPLETED')
        c = Consultation.objects.create(patient=p, doctor=self.rp, visit=self.visit, chief_complaint='Fever', provisional_diagnosis='Viral fever')
        rx = Prescription.objects.create(patient=p, doctor=self.rp, visit=self.visit, consultation=c, prescription_number='RX-H1', instructions='Rest')
        PrescriptionItem.objects.create(prescription=rx, medication_name='Paracetamol 650', dosage='1 tab', frequency='TDS')
        PrescriptionItem.objects.create(prescription=rx, medication_name='Cetirizine 10', dosage='1 tab', frequency='OD')
        OpdProcedure.objects.create(visit=self.visit, patient=p, kind='INJECTION', detail='Inj. Pantoprazole 40 mg IV', status='GIVEN', given_by=clerk)
        # a hospital stay with a signed discharge summary
        adm = InpatientAdmission.objects.create(admission_number='IPD-H-1', patient=p, admitting_doctor=self.rp, status='DISCHARGED', ward_name='General Ward',
                                                admission_date=now - timedelta(days=20), discharge_date=now - timedelta(days=16), admitting_diagnosis='Dengue fever')
        DischargeSummary.objects.create(summary_number='DS-H-1', admission=adm, consultant=self.rp, final_diagnosis='Dengue, recovered',
                                        is_digitally_signed=True, signed_at=now - timedelta(days=16), signed_by=self.raj)
        # Emergency: one closed with a decided disposition, one still open
        done = EdVisit.objects.create(ed_number='ED-H-1', patient=p, registered_by=clerk, chief_complaint='Flank pain', state='CLOSED', triage_category='')
        EdDisposition.objects.create(visit=done, kind='DISCHARGED', diagnosis='Renal colic', advice='Fluids', decided_by=self.raj, decided_at=now)
        EdVisit.objects.create(ed_number='ED-H-2', patient=p, registered_by=clerk, chief_complaint='Chest pain')
        # operations: one closed, one cancelled
        SurgeryBooking.objects.create(booking_number='OT-H-1', patient=p, procedure_name='Appendicectomy', primary_surgeon=self.rp, status='CLOSED',
                                      scheduled_start=now - timedelta(days=30), post_op_notes='Uneventful')
        SurgeryBooking.objects.create(booking_number='OT-H-2', patient=p, procedure_name='Appendicectomy', status='CANCELLED')
        # a walk-in lab test with a signed report
        lo = LabOrder.objects.create(patient=p, test=LabTest.objects.create(test_code='CBC', name='Complete Blood Count'), encounter_id=None,
                                     order_number='L-H1', status='REPORT_APPROVED')
        LabReport.objects.create(order=lo, approved_by=clerk, approved_at=now - timedelta(days=2))
        # medicines: one dispensed, one cancelled
        med = PharmacyMedicine.objects.create(item_code='MED-H1', name='Amoxicillin 500')
        o = PharmacyDispenseOrder.objects.create(order_number='PH-H-1', patient=p, status='DISPENSED', dispensed_at=now - timedelta(days=1))
        PharmacyDispenseOrderItem.objects.create(dispense_order=o, medicine=med, prescribed_quantity=10, dispensed_quantity=10,
                                                 unit_price=Decimal('5'), line_total=Decimal('50'), dosage_instruction='1-0-1')
        PharmacyDispenseOrder.objects.create(order_number='PH-H-2', patient=p, status='CANCELLED')
        # over the counter: one linked to the patient, one to a walk-in customer with the same name
        PharmacyOTCSale.objects.create(sale_number='OTC-H-1', registered_patient=p, customer_name='Asha Rao', sold_by=clerk, rx_number='OUT-7')
        PharmacyOTCSale.objects.create(sale_number='OTC-H-2', customer_name='Asha Rao', customer_phone='1', sold_by=clerk)

        # grouping plan task 1: a Dental clinic visit; what happened during stay 1; a second, later stay
        dental = Department.objects.create(code='DENT', name='Dental', template='CLINIC')
        dv = OpdVisit.objects.create(patient=p, doctor=self.rp, visit_date=timezone.localdate(), token_number=2, visit_number='V-H2',
                                     status='COMPLETED', clinic=dental)
        Prescription.objects.create(patient=p, doctor=self.rp, visit=dv, prescription_number='RX-H2')
        self.stay1 = adm   # admitted 20 days ago, discharged 16 days ago
        self.stay2 = InpatientAdmission.objects.create(admission_number='IPD-H-2', patient=p, status='DISCHARGED', ward_name='General Ward',
                                                       admission_date=now - timedelta(days=12), discharge_date=now - timedelta(days=10))
        hb = LabOrder.objects.create(patient=p, test=LabTest.objects.create(test_code='HB', name='Haemoglobin'), encounter_id=str(adm.id),
                                     doctor=self.rp, order_number='L-H2', status='REPORT_APPROVED')
        LabReport.objects.create(order=hb, approved_by=clerk, approved_at=now - timedelta(days=17))
        xr = Modality.objects.get_or_create(code='XR', defaults={'name': 'X-ray'})[0]
        for code, name, days in (('XR-CH', 'Chest X-ray', 18), ('XR-CF', 'Chest X-ray (follow-up)', 14)):   # during stay 1 / between the stays
            ro = RadiologyOrder.objects.create(accession_number=f'RAD-{code}', patient=p, study=Study.objects.create(code=code, name=name, modality=xr),
                                               source='IPD', ordered_by=self.raj, status='REPORTED')
            RadiologyReport.objects.create(order=ro, author=clerk, status='SIGNED', signed_by=clerk, signed_at=now - timedelta(days=days),
                                           sections=[{'key': 'impression', 'label': 'Impression', 'text': 'Clear.'}])
        SurgeryBooking.objects.create(booking_number='OT-H-3', patient=p, admission=adm, procedure_name='Laparotomy', status='CLOSED',
                                      scheduled_start=now - timedelta(days=19))
        SurgeryBooking.objects.create(booking_number='OT-H-4', patient=p, ed_visit=done, procedure_name='Wound debridement', status='CLOSED',
                                      scheduled_start=now - timedelta(days=3))
        ward = PharmacyDispenseOrder.objects.create(order_number='PH-H-3', patient=p, admission=adm, encounter_type='IPD', status='DISPENSED',
                                                    dispensed_at=now - timedelta(days=16))
        PharmacyDispenseOrderItem.objects.create(dispense_order=ward, medicine=med, prescribed_quantity=4, dispensed_quantity=4,
                                                 unit_price=Decimal('5'), line_total=Decimal('20'))

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def get(self, u):
        r = self.c(u).get(self.url)
        self.assertEqual(r.status_code, 200, r.content[:300])
        return r.json()

    def test_every_kind_appears_newest_first(self):
        e = self.get(self.raj)['entries']
        self.assertEqual(sorted({x['kind'] for x in e}), ['ED_VISIT', 'MEDICINES', 'OPD_VISIT', 'OTC', 'PROCEDURE', 'STAY', 'SURGERY', 'TEST'])
        self.assertEqual([x['at'] for x in e], sorted([x['at'] for x in e], reverse=True))
        for x in e:
            self.assertEqual(set(x), {'id', 'kind', 'at', 'title', 'detail', 'by', 'place', 'status', 'extra', 'department', 'stayId'}, x['kind'])

    def test_what_each_entry_says(self):
        e = {x['id']: x for x in self.get(self.raj)['entries']}
        opd = next(x for x in e.values() if x['kind'] == 'OPD_VISIT' and x['extra']['number'] == 'RX-H1')
        self.assertEqual((opd['title'], opd['detail'], opd['by'], opd['status']), ('OPD visit', 'Viral fever', 'Dr. Raj T', 'Seen'))
        self.assertEqual([m['name'] for m in opd['extra']['medicines']], ['Paracetamol 650', 'Cetirizine 10'])
        stay = next(x for x in e.values() if x['kind'] == 'STAY' and x['extra']['admissionNumber'] == 'IPD-H-1')
        self.assertEqual((stay['detail'], stay['place'], stay['extra']['summary']['finalDiagnosis']), ('Dengue fever', 'General Ward', 'Dengue, recovered'))
        ed = next(x for x in e.values() if x['kind'] == 'ED_VISIT' and x['extra']['disposition'])
        self.assertEqual((ed['detail'], ed['extra']['disposition']['diagnosis']), ('Renal colic', 'Renal colic'))
        ot = next(x for x in e.values() if x['kind'] == 'SURGERY' and x['title'] == 'Appendicectomy')
        self.assertEqual((ot['title'], ot['by'], ot['extra']['postOpNotes']), ('Appendicectomy', 'Dr. Raj T', 'Uneventful'))
        test = next(x for x in e.values() if x['kind'] == 'TEST')
        self.assertEqual((test['title'], test['place'], test['extra']['source'], test['extra']['canRead']), ('Complete Blood Count', 'Walk-in', 'WALK_IN', True))
        meds = next(x for x in e.values() if x['kind'] == 'MEDICINES')
        self.assertEqual(meds['extra']['items'], [{'name': 'Amoxicillin 500', 'quantity': 10, 'instruction': '1-0-1'}])
        proc = next(x for x in e.values() if x['kind'] == 'PROCEDURE')
        self.assertEqual((proc['title'], proc['detail'], proc['status']), ('Injection', 'Inj. Pantoprazole 40 mg IV', 'Given'))

    def test_nothing_cancelled_undecided_or_priced(self):
        e = self.get(self.raj)['entries']
        self.assertEqual([x['title'] for x in e].count('Appendicectomy'), 1)          # the cancelled one is left out
        self.assertNotIn('PH-H-2', [x['extra'].get('orderNumber') for x in e if x['kind'] == 'MEDICINES'])   # the cancelled order
        open_ed = next(x for x in e if x['kind'] == 'ED_VISIT' and x['extra']['disposition'] is None)
        self.assertEqual(open_ed['detail'], 'Chest pain')
        body = json.dumps(e).lower()
        for word in ('total', 'amount', 'payment', 'price'):
            self.assertNotIn(word, body)

    def test_otc_only_when_linked_to_the_patient(self):
        otc = [x for x in self.get(self.raj)['entries'] if x['kind'] == 'OTC']
        self.assertEqual([(x['extra']['saleNumber'], x['extra']['rxNumber']) for x in otc], [('OTC-H-1', 'OUT-7')])

    def test_who_reads_it(self):
        self.assertEqual(self.c(self.smita).get(self.url).status_code, 200)
        self.assertEqual(AuditLog.objects.filter(action='PATIENT_HISTORY_VIEWED', entity_id='U-H1').count(), 1)
        self.get(self.raj)   # a doctor's read is not logged
        self.assertEqual(AuditLog.objects.filter(action='PATIENT_HISTORY_VIEWED').count(), 1)
        for u in (self.desk, self.nurse, self.stranger):
            r = self.c(u).get(self.url)
            self.assertEqual((r.status_code, r.json()['error']), (403, "Only the doctor and their assistant see a patient's history."), u.role)

    def test_an_unknown_patient_has_an_empty_history(self):
        self.assertEqual(self.c(self.raj).get('/api/v1/opd/patients/U-NOBODY/history/').json(), {'entries': [], 'more': False})

    def test_the_list_is_capped_at_500(self):
        OpdProcedure.objects.bulk_create([OpdProcedure(visit=self.visit, patient=self.p, kind='INJECTION', detail=f'Inj {i}', status='GIVEN')
                                          for i in range(600)])
        r = self.get(self.raj)
        self.assertEqual((len(r['entries']), r['more']), (500, True))

    def test_queries_do_not_grow_with_procedures(self):
        with CaptureQueriesContext(connection) as few:
            self.get(self.raj)
        OpdProcedure.objects.bulk_create([OpdProcedure(visit=self.visit, patient=self.p, kind='INJECTION', detail=f'Inj {i}', status='GIVEN')
                                          for i in range(50)])
        with CaptureQueriesContext(connection) as many:
            self.get(self.raj)
        self.assertEqual(len(few), len(many))

    # ---- grouping plan task 1: department and stay on every entry
    def test_each_entry_names_its_department(self):
        e = self.get(self.raj)['entries']
        visits = {x['extra']['number']: x['department'] for x in e if x['kind'] == 'OPD_VISIT'}
        self.assertEqual(visits, {'RX-H1': 'General OPD', 'RX-H2': 'Dental'})
        self.assertEqual({x['department'] for x in e if x['kind'] == 'PROCEDURE'}, {'General OPD'})
        self.assertEqual({x['department'] for x in e if x['kind'] in ('ED_VISIT',)}, {'Emergency'})
        self.assertEqual({x['department'] for x in e if x['kind'] in ('STAY',)}, {'Hospital stays'})
        self.assertEqual({x['department'] for x in e if x['kind'] == 'OTC'}, {'Pharmacy'})
        self.assertEqual(next(x for x in e if x['title'] == 'Complete Blood Count')['department'], 'Walk-in')
        self.assertEqual(next(x for x in e if x['extra'].get('orderNumber') == 'PH-H-1')['department'], 'Pharmacy')
        self.assertEqual(next(x for x in e if x['title'] == 'Appendicectomy')['department'], 'Operations')

    def test_a_stays_tests_operations_and_medicines_sit_in_that_stay(self):
        e = self.get(self.raj)['entries']
        inside = sorted(x['title'] for x in e if x['stayId'] == str(self.stay1.id))
        self.assertEqual(inside, ['Chest X-ray', 'Haemoglobin', 'Laparotomy', 'Medicines dispensed'])
        self.assertTrue(all(x['department'] == 'Hospital stays' for x in e if x['stayId']))
        self.assertFalse([x for x in e if x['stayId'] == str(self.stay2.id)])     # the second stay has nothing of the first
        self.assertTrue(all(x['stayId'] is None for x in e if x['kind'] == 'STAY'))   # a stay itself is not nested

    def test_an_xray_after_discharge_is_not_in_the_stay(self):
        late = next(x for x in self.get(self.raj)['entries'] if x['title'] == 'Chest X-ray (follow-up)')
        self.assertIsNone(late['stayId'])

    def test_an_emergency_operation_without_admission_stands_alone(self):
        ed_op = next(x for x in self.get(self.raj)['entries'] if x['title'] == 'Wound debridement')
        self.assertEqual((ed_op['stayId'], ed_op['department']), (None, 'Operations'))
