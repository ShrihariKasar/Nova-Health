"""OPD prescription history (Job A Task 6, 7 Dec 2026): GET /opd/prescriptions/?uhid= lists one patient's OPD
prescriptions from every day, ?since= lists everyone's from that day on (the doctor's reports and 'My patients').
Read-only; the same readers as the visit list (hospital staff), and a template-department desk sees its own only."""
from datetime import timedelta
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.clinical.models import Consultation, Prescription, PrescriptionItem
from apps.opd.models import OpdVisit
from apps.organization.models import Department, StaffDepartmentAssignment
from apps.patients.models import Patient

URL = '/api/v1/opd/prescriptions/'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class PrescriptionHistoryTests(TestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.raj = mk('raj', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1', department='General Medicine')
        self.p = Patient.objects.create(uhid='U-P1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        self.q = Patient.objects.create(uhid='U-P2', first_name='Ravi', last_name='K', date_of_birth='1980-01-02', gender='MALE', phone_number='2')
        self.old = self.rx(self.p, 'RX-OLD', 40, 'Viral fever', 'Paracetamol')
        self.new = self.rx(self.p, 'RX-NEW', 0, 'Migraine', 'Sumatriptan')
        self.other = self.rx(self.q, 'RX-Q', 0, 'Cough', 'Syrup')

    def rx(self, patient, number, days_ago, diagnosis, medicine, clinic=None):
        day = self.today - timedelta(days=days_ago)
        n = OpdVisit.objects.count() + 1
        v = OpdVisit.objects.create(patient=patient, doctor=self.rp, clinic=clinic, visit_date=day, token_number=n,
                                    visit_number=f'V-{number}', status='COMPLETED', chamber='CH-101')
        c = Consultation.objects.create(patient=patient, doctor=self.rp, visit=v, chief_complaint='Pain', provisional_diagnosis=diagnosis)
        rx = Prescription.objects.create(consultation=c, patient=patient, doctor=self.rp, prescription_number=number, visit=v,
                                         instructions='Rest')
        PrescriptionItem.objects.create(prescription=rx, medication_name=medicine, dosage='1 tab', frequency='1-0-1', duration_days=3)
        Prescription.objects.filter(id=rx.id).update(created_at=timezone.now() - timedelta(days=days_ago))
        return rx

    def api(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def test_a_patients_history_lists_every_day_newest_first(self):
        r = self.api(self.raj).get(URL, {'uhid': 'u-p1'})
        self.assertEqual(r.status_code, 200, r.content)
        rows = r.json()['prescriptions']
        self.assertEqual([x['number'] for x in rows], ['RX-NEW', 'RX-OLD'])
        top = rows[0]
        self.assertEqual((top['date'], top['diagnosis'], top['doctor'], top['advice'], top['chamber'], top['department']),
                         (self.today.isoformat(), 'Migraine', 'Dr. Raj T', 'Rest', 'CH-101', 'General Medicine'))
        self.assertEqual((top['patient']['uhid'], top['patient']['name'], top['chiefComplaint'], top['visitId']),
                         ('U-P1', 'Nana S', 'Pain', str(self.new.visit_id)))
        self.assertEqual([(i['name'], i['dose'], i['frequency'], i['days']) for i in top['items']], [('Sumatriptan', '1 tab', '1-0-1', 3)])
        self.assertEqual(top['dispenseOrders'], [])

    def test_since_lists_everyones_from_that_day(self):
        r = self.api(self.raj).get(URL, {'since': (self.today - timedelta(days=7)).isoformat()})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(sorted(x['number'] for x in r.json()['prescriptions']), ['RX-NEW', 'RX-Q'])
        r = self.api(self.raj).get(URL, {'since': (self.today - timedelta(days=60)).isoformat()})
        self.assertEqual(sorted(x['number'] for x in r.json()['prescriptions']), ['RX-NEW', 'RX-OLD', 'RX-Q'])

    def test_an_unknown_patient_has_no_history(self):
        r = self.api(self.raj).get(URL, {'uhid': 'U-NONE'})
        self.assertEqual((r.status_code, r.json()['prescriptions']), (200, []))

    def test_a_uhid_or_a_day_is_required_and_the_day_must_be_a_date(self):
        self.assertEqual(self.api(self.raj).get(URL).status_code, 400)
        self.assertEqual(self.api(self.raj).get(URL, {'since': 'yesterday'}).status_code, 400)
        self.assertEqual(self.api(self.raj).get(URL, {'since': (self.today - timedelta(days=400)).isoformat()}).status_code, 400)

    def test_signed_out_and_patients_are_refused(self):
        self.assertIn(APIClient().get(URL, {'uhid': 'U-P1'}).status_code, (401, 403))
        patient_login = mk('pat', RoleType.PATIENT)
        self.assertEqual(self.api(patient_login).get(URL, {'uhid': 'U-P1'}).status_code, 403)

    def test_a_template_department_desk_sees_its_own_departments_only(self):
        gyn = Department.objects.create(code='GYNC', name='Gynaecology', template='CLINIC')
        mine = self.rx(self.q, 'RX-GYN', 0, 'Cyst', 'Iron')
        OpdVisit.objects.filter(id=mine.visit_id).update(clinic=gyn)
        asst = mk('smita', RoleType.DOCTOR_ASSISTANT)
        StaffDepartmentAssignment.objects.create(user=asst, department=gyn, is_active=True, assigned_by=self.raj)
        r = self.api(asst).get(URL, {'uhid': 'U-P2'})
        self.assertEqual([x['number'] for x in r.json()['prescriptions']], ['RX-GYN'])
        r = self.api(asst).get(URL, {'since': self.today.isoformat()})
        self.assertEqual([x['number'] for x in r.json()['prescriptions']], ['RX-GYN'])

    def test_since_for_one_doctor_and_more_when_the_list_is_cut(self):
        anil = mk('anil', RoleType.DOCTOR)
        ap = DoctorProfile.objects.create(user=anil, license_number='A-1', department='ENT')
        theirs = self.rx(self.q, 'RX-ANIL', 0, 'Otitis', 'Drops')
        Prescription.objects.filter(id=theirs.id).update(doctor=ap)
        since = (self.today - timedelta(days=7)).isoformat()
        r = self.api(self.raj).get(URL, {'since': since, 'doctor': self.rp.id})
        self.assertEqual((sorted(x['number'] for x in r.json()['prescriptions']), r.json()['more']), (['RX-NEW', 'RX-Q'], False))
        Prescription.objects.filter(id=self.other.id).update(doctor=None)   # a prescription with no doctor stays out too
        self.assertEqual(self.api(self.raj).get(URL, {'since': since, 'doctor': 'stf-nobody'}).json()['prescriptions'], [])
        Prescription.objects.filter(id=self.other.id).update(doctor=self.rp)
        with mock.patch('apps.opd.views.HISTORY_CAP_SINCE', 1):
            body = self.api(self.raj).get(URL, {'since': since, 'doctor': self.rp.id}).json()
        self.assertEqual((len(body['prescriptions']), body['more']), (1, True))

    def test_only_opd_clinical_staff_and_admins_read_prescriptions(self):
        """Security review (8 Dec 2026): a year of prescriptions (diagnoses, medicines) is for the OPD's clinical desks
        and admins, not every hospital login."""
        opd = Department.objects.get_or_create(code='OPD', defaults={'name': 'Outpatient Department'})[0]
        pharmacy = Department.objects.get_or_create(code='PHARMACY', defaults={'name': 'Pharmacy'})[0]
        ward = Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Ward'})[0]
        ha = mk('hadm', RoleType.HOSPITAL_ADMIN)
        opd_admin, ph_admin = mk('oadm', RoleType.DEPARTMENT_ADMIN), mk('padm', RoleType.DEPARTMENT_ADMIN)
        StaffDepartmentAssignment.objects.create(user=opd_admin, department=opd, assigned_by=ha)
        StaffDepartmentAssignment.objects.create(user=ph_admin, department=pharmacy, assigned_by=ha)
        ward_nurse = mk('wnur', RoleType.NURSE)
        StaffDepartmentAssignment.objects.create(user=ward_nurse, department=ward, assigned_by=ha)
        allowed = [self.raj, mk('rcp', RoleType.RECEPTIONIST), mk('nur', RoleType.NURSE), mk('ast', RoleType.DOCTOR_ASSISTANT), opd_admin, ha]
        refused = [mk('hr', RoleType.HR_ADMIN), mk('acc', RoleType.ACCOUNTS_EXECUTIVE), mk('hk', RoleType.HOUSEKEEPING),
                   mk('lab', RoleType.LAB_TECH), mk('csh', RoleType.CASHIER), mk('phm', RoleType.PHARMACIST), ph_admin, ward_nurse]
        for u in allowed:
            self.assertEqual(self.api(u).get(URL, {'uhid': 'U-P1'}).status_code, 200, u.role)
        for u in refused:
            for q in ({'uhid': 'U-P1'}, {'since': self.today.isoformat()}):
                self.assertEqual(self.api(u).get(URL, q).status_code, 403, (u.username, q))
