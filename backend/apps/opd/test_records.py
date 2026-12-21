"""OPD records that used to live only in the browser (integration plan Job A, 7 Dec 2026): saved on the hospital's
own database. Task 1: nurse handovers (SBAR) between OPD nursing shifts."""
from datetime import datetime, time, timedelta
from unittest import mock

from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization.models import Department, StaffDepartmentAssignment

URL = '/api/v1/opd/nurse-handovers/'


def day(days_ago):
    return (timezone.localdate() - timedelta(days=days_ago)).isoformat()


def at(days_ago, hour, minute=0):
    """A clinic time some days back, so moved records stay inside the one-year move window whenever the tests run."""
    d = timezone.localdate() - timedelta(days=days_ago)
    return timezone.make_aware(datetime.combine(d, time(hour, minute))).isoformat()


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')

def open_desk_shift(user, code):
    """A desk takes money only in its own open counter shift (step 3 L6, 9 Dec 2026)."""
    from apps.billing.models import BillingCounter, CounterShift, ShiftStatus
    counter = BillingCounter.objects.create(code=code, name=f'{code} desk', station_location='OPD_LOBBY')
    return CounterShift.objects.create(cashier=user, counter=counter, opening_float=0, status=ShiftStatus.OPEN)


def handover(**over):
    body = {'clientRef': 'hov-1', 'shift': 'MORNING', 'to': 'Evening nurse', 'situation': '12 waiting, 1 on a bed',
            'background': 'Busy morning', 'assessment': 'Stable', 'recommendation': 'Recheck bed 2 vitals at 15:00',
            'checklist': {'crashCart': True, 'keys': False}, 'exceptions': '', 'counts': {'triaged': 30, 'waiting': 12}}
    body.update(over)
    return body


class HandoverTests(TestCase):
    def setUp(self):
        self.nurse, self.nurse2 = mk('asha', RoleType.NURSE), mk('beena', RoleType.NURSE)
        self.ha = mk('hadmin', RoleType.HOSPITAL_ADMIN)
        opd = Department.objects.get_or_create(code='OPD', defaults={'name': 'Outpatient Department'})[0]
        pharmacy = Department.objects.get_or_create(code='PHARMACY', defaults={'name': 'Pharmacy'})[0]
        self.opd_admin, self.ph_admin = mk('opdadmin', RoleType.DEPARTMENT_ADMIN), mk('phadmin', RoleType.DEPARTMENT_ADMIN)
        StaffDepartmentAssignment.objects.create(user=self.opd_admin, department=opd, assigned_by=self.ha)
        StaffDepartmentAssignment.objects.create(user=self.ph_admin, department=pharmacy, assigned_by=self.ha)

    def assign(self, user, code, **dept):
        d = Department.objects.get_or_create(code=code, defaults={'name': code.title(), **dept})[0]
        StaffDepartmentAssignment.objects.create(user=user, department=d, assigned_by=self.ha)
        return user

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def test_nurse_creates_and_lists_today(self):
        r = self.c(self.nurse).post(URL, handover(), format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()['clientRef'], r.json()['from'], r.json()['to']), ('hov-1', 'Asha T', 'Evening nurse'))
        rows = self.c(self.nurse2).get(URL).json()
        self.assertEqual([x['clientRef'] for x in rows], ['hov-1'])
        self.assertEqual((rows[0]['checklist'], rows[0]['counts']['waiting']), ({'crashCart': True, 'keys': False}, 12))
        self.assertEqual(AuditLog.objects.filter(action='OPD_HANDOVER_SAVED').count(), 1)

    def test_replay_same_user_returns_existing(self):
        self.assertEqual(self.c(self.nurse).post(URL, handover(), format='json').status_code, 201)
        r = self.c(self.nurse).post(URL, handover(), format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(self.c(self.nurse).get(URL).json()), 1)

    def test_same_ref_from_another_user_is_another_record(self):
        # old browser ids ("ho-<time>") can repeat across nurses; a reference is unique per saving user
        self.c(self.nurse).post(URL, handover(), format='json')
        self.assertEqual(self.c(self.nurse2).post(URL, handover(), format='json').status_code, 201)
        self.assertEqual(len(self.c(self.nurse).get(URL).json()), 2)

    def test_moved_record_keeps_its_author_and_time(self):
        # the one-time move of old browser data: a shared station PC holds other nurses' handovers
        r = self.c(self.nurse2).post(URL, handover(imported=True, **{'from': 'Asha T', 'at': at(4, 9)}), format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()['from'], r.json()['savedBy'], r.json()['imported']), ('Asha T', 'Beena T', True))
        self.assertEqual([x['clientRef'] for x in self.c(self.nurse).get(URL + f'?date={day(4)}').json()], ['hov-1'])
        self.assertEqual(self.c(self.nurse).get(URL).json(), [])

    def test_moved_record_needs_author_and_past_time(self):
        self.assertEqual(self.c(self.nurse).post(URL, handover(imported=True, at=at(4, 9)), format='json').status_code, 400)
        r = self.c(self.nurse).post(URL, handover(imported=True, **{'from': 'Asha T', 'at': '2099-01-01T09:00:00+05:30'}), format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('at', r.json())

    def test_live_save_ignores_a_sent_author_and_time(self):
        r = self.c(self.nurse).post(URL, handover(**{'from': 'Someone else', 'at': at(6, 9)}), format='json')
        self.assertEqual((r.json()['from'], r.json()['imported']), ('Asha T', False))
        self.assertEqual(len(self.c(self.nurse).get(URL).json()), 1)

    def test_a_retry_after_a_name_change_returns_the_saved_handover(self):
        self.assertEqual(self.c(self.nurse).post(URL, handover(), format='json').status_code, 201)
        self.nurse.first_name = 'Aasha'
        self.nurse.save()
        self.assertEqual(self.c(self.nurse).post(URL, handover(), format='json').status_code, 200)

    def test_a_shared_station_pc_moved_twice_keeps_one_copy(self):
        old = handover(imported=True, **{'from': 'Asha T', 'at': at(4, 9)})
        self.assertEqual(self.c(self.nurse).post(URL, old, format='json').status_code, 201)
        self.assertEqual(self.c(self.nurse2).post(URL, old, format='json').status_code, 200)
        self.assertEqual(self.c(self.nurse2).post(URL, {**old, 'situation': 'Another station'}, format='json').status_code, 201)
        self.assertEqual(len(self.c(self.nurse).get(URL + f'?date={day(4)}').json()), 2)

    def test_since_lists_every_day_from_then(self):   # the station's "last 30 days" list
        self.c(self.nurse).post(URL, handover(clientRef='old', imported=True, **{'from': 'Asha T', 'at': at(40, 9)}), format='json')
        self.c(self.nurse).post(URL, handover(clientRef='mid', imported=True, **{'from': 'Asha T', 'at': at(3, 9)}), format='json')
        self.c(self.nurse).post(URL, handover(clientRef='now'), format='json')
        self.assertEqual([x['clientRef'] for x in self.c(self.nurse).get(URL + f'?since={day(30)}').json()], ['now', 'mid'])
        self.assertEqual(self.c(self.nurse).get(URL + '?since=last-month').status_code, 400)

    def test_long_busy_shift_handover_is_accepted(self):
        self.assertEqual(self.c(self.nurse).post(URL, handover(background='Bed 1: stable. ' * 400), format='json').status_code, 201)

    def test_empty_looking_checklist_and_counts_refused(self):
        self.assertEqual(self.c(self.nurse).post(URL, handover(checklist=[]), format='json').status_code, 400)
        self.assertEqual(self.c(self.nurse).post(URL, handover(counts=0), format='json').status_code, 400)

    def test_race_on_the_same_reference_returns_the_saved_one(self):
        from apps.opd import records
        from apps.opd.models import OpdNurseHandover
        saved = OpdNurseHandover.objects.create(client_ref='hov-r', shift='MORNING', saved_by=self.nurse, from_name='Asha T', to_name='X', situation='s')

        def build():
            raise IntegrityError('unique')
        with mock.patch.object(records, '_find', side_effect=[None, saved]):
            self.assertEqual(records._create_once(OpdNurseHandover, self.nurse, 'hov-r', lambda h: True, build), (saved, False))

    def test_same_ref_different_handover_conflicts(self):
        self.c(self.nurse).post(URL, handover(), format='json')
        r = self.c(self.nurse).post(URL, handover(situation='Something else'), format='json')
        self.assertEqual(r.status_code, 409)
        self.assertEqual(len(self.c(self.nurse).get(URL).json()), 1)

    def test_blank_situation_refused(self):
        r = self.c(self.nurse).post(URL, handover(situation='  '), format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('situation', r.json())

    def test_missing_client_ref_and_bad_shift_refused(self):
        self.assertEqual(self.c(self.nurse).post(URL, handover(clientRef=''), format='json').status_code, 400)
        self.assertEqual(self.c(self.nurse).post(URL, handover(shift='LUNCH'), format='json').status_code, 400)

    def test_bad_date_refused(self):
        self.assertEqual(self.c(self.nurse).get(URL + '?date=07-12-2026').status_code, 400)

    def test_department_nurses_with_their_own_workspace_are_refused(self):
        ward = self.assign(mk('wardnurse', RoleType.NURSE), 'IPD_WARD')
        ed = self.assign(mk('ednurse', RoleType.NURSE), 'EMERGENCY')
        clinic = self.assign(mk('entnurse', RoleType.NURSE), 'ENT', template='CLINIC')
        opd = self.assign(mk('opdnurse', RoleType.NURSE), 'OPD')
        for u in (ward, ed):
            self.assertEqual(self.c(u).get(URL).status_code, 403, u.username)
        for u in (clinic, opd, self.nurse):
            self.assertEqual(self.c(u).get(URL).status_code, 200, u.username)

    def test_roles(self):
        self.assertEqual(self.c(mk('desk', RoleType.RECEPTIONIST)).post(URL, handover(), format='json').status_code, 403)
        self.assertEqual(self.c(mk('doc', RoleType.DOCTOR)).get(URL).status_code, 403)
        self.assertEqual(self.c(mk('pt', RoleType.PATIENT)).get(URL).status_code, 403)
        self.assertEqual(self.c(self.ph_admin).get(URL).status_code, 403)       # another department's admin
        self.assertEqual(self.c(self.opd_admin).get(URL).status_code, 200)
        self.assertEqual(self.c(self.ha).get(URL).status_code, 200)
        self.assertEqual(self.c(self.opd_admin).post(URL, handover(clientRef='hov-a'), format='json').status_code, 201)

    def test_database_refuses_bad_rows(self):
        from apps.opd.models import OpdNurseHandover
        base = dict(saved_by=self.nurse, from_name='Asha T', to_name='X', situation='s', shift='NIGHT')
        for i, bad in enumerate(({'shift': 'LUNCH'}, {'situation': ''}, {'to_name': ''}, {'client_ref': ''}, {'from_name': ''})):
            with self.subTest(bad=bad), self.assertRaises(IntegrityError), transaction.atomic():
                OpdNurseHandover.objects.create(**{**base, 'client_ref': f'r{i}', **bad})

    def test_saved_handover_cannot_be_edited_or_deleted(self):
        from apps.opd.models import OpdNurseHandover
        h = OpdNurseHandover.objects.create(client_ref='e1', shift='NIGHT', saved_by=self.nurse, from_name='Asha T', to_name='X', situation='s')
        h.situation = 'changed'
        with self.assertRaises(ValueError):
            h.save()
        with self.assertRaises(ValueError):
            h.delete()


# ---------- Task 2: patient documents (assistant uploads, doctor sees) ----------
import tempfile  # noqa: E402

from django.core.files.uploadedfile import SimpleUploadedFile  # noqa: E402
from django.test import override_settings  # noqa: E402

from apps.patients.models import Patient  # noqa: E402

DOCS = '/api/v1/opd/patient-documents/'
MEDIA = tempfile.mkdtemp()
PDF = b'%PDF-1.4\n' + b'x' * 1000


def doc(**over):
    body = {'clientRef': 'doc-1', 'uhid': 'U-D1', 'title': 'CBC from City Lab', 'category': 'LAB', 'source': 'City Lab',
            'reportDate': day(6), 'note': 'Brought by the patient', 'doctor': 'Dr. Raj'}
    body.update(over)
    return body


@override_settings(MEDIA_ROOT=MEDIA)
class DocumentTests(TestCase):
    def setUp(self):
        self.asst, self.doc_user, self.nurse = mk('smita', RoleType.DOCTOR_ASSISTANT), mk('raj', RoleType.DOCTOR), mk('asha', RoleType.NURSE)
        self.desk = mk('desk', RoleType.RECEPTIONIST)
        self.p = Patient.objects.create(uhid='U-D1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def post(self, u, body, file=None):
        data = dict(body)
        if file is not None:
            data['file'] = file
        return self.c(u).post(DOCS, data, format='multipart')

    def test_assistant_uploads_a_pdf_and_the_doctor_reads_it(self):
        r = self.post(self.asst, doc(), SimpleUploadedFile('cbc.pdf', PDF, content_type='application/pdf'))
        self.assertEqual(r.status_code, 201, r.content)
        d = r.json()
        self.assertEqual((d['uhid'], d['patientName'], d['category'], d['uploadedBy'], d['file']['type']),
                         ('U-D1', 'Nana S', 'LAB', 'Smita T', 'application/pdf'))
        rows = self.c(self.doc_user).get(DOCS + '?uhid=U-D1').json()
        self.assertEqual([x['clientRef'] for x in rows], ['doc-1'])
        body = self.c(self.doc_user).get(f"/api/v1/files/{rows[0]['file']['id']}/content/")
        self.assertEqual((body.status_code, b''.join(body.streaming_content)), (200, PDF))
        self.assertEqual(AuditLog.objects.filter(action='OPD_DOCUMENT_SAVED').count(), 1)

    def test_a_record_without_a_file_is_allowed(self):
        r = self.post(self.desk, doc())
        self.assertEqual((r.status_code, r.json()['file']), (201, None))

    def test_a_bad_file_saves_nothing(self):
        from apps.opd.models import OpdPatientDocument
        r = self.post(self.asst, doc(), SimpleUploadedFile('virus.exe', b'MZ\x90\x00' * 10))
        self.assertEqual(r.status_code, 400)
        r = self.post(self.asst, doc(), SimpleUploadedFile('fake.pdf', b'not a pdf at all'))
        self.assertEqual(r.status_code, 400)
        self.assertEqual(OpdPatientDocument.objects.count(), 0)

    def test_too_large_file_refused(self):
        with override_settings(HMS_UPLOAD_MAX_MB=0):
            r = self.post(self.asst, doc(), SimpleUploadedFile('big.pdf', PDF))
        self.assertEqual(r.status_code, 400)

    def test_shown_to_doctor_keeps_the_first_time(self):
        # Task 5 (11 Dec 2026): only this patient's doctor (or their linked assistant) marks it as seen
        from apps.accounts.models import DoctorProfile
        from apps.opd.models import AssistantAssignment, OpdVisit
        rp = DoctorProfile.objects.create(user=self.doc_user, license_number='L-raj', department='General')
        OpdVisit.objects.create(visit_number='V-DOC-1', token_number=1, visit_date=timezone.localdate(), patient=self.p, doctor=rp)
        AssistantAssignment.objects.create(assistant=self.asst, doctor=rp, active=True)
        d = self.post(self.asst, doc()).json()
        first = self.c(self.doc_user).post(f"{DOCS}{d['id']}/shown/").json()['shownToDoctorAt']
        self.assertTrue(first)
        again = self.c(self.asst).post(f"{DOCS}{d['id']}/shown/")
        self.assertEqual((again.status_code, again.json()['shownToDoctorAt']), (200, first))
        self.assertEqual(self.c(self.desk).post(f"{DOCS}{d['id']}/shown/").status_code, 403)

    def test_list_needs_a_known_uhid(self):
        self.assertEqual(self.c(self.asst).get(DOCS).status_code, 400)
        self.assertEqual(self.post(self.asst, doc(uhid='U-NOPE')).status_code, 400)

    def test_recent_documents_across_patients(self):   # the chamber desk's list: this doctor's and today's patients
        Patient.objects.create(uhid='U-D2', first_name='Ravi', last_name='K', date_of_birth='1985-01-01', gender='MALE', phone_number='2')
        self.post(self.asst, doc(clientRef='old', imported='true', uploadedBy='Old', uploadedAt=at(100, 10)))
        self.post(self.asst, doc(clientRef='new'), SimpleUploadedFile('cbc.pdf', PDF))
        self.post(self.asst, doc(clientRef='other', uhid='U-D2'))
        rows = self.c(self.doc_user).get(DOCS + f'?since={day(30)}').json()
        self.assertEqual(sorted(x['clientRef'] for x in rows), ['new', 'other'])
        self.assertEqual({x['clientRef']: bool(x['file']) for x in rows}, {'new': True, 'other': False})
        self.assertEqual(self.c(self.doc_user).get(DOCS + '?since=soon').status_code, 400)

    def test_report_date_cannot_be_in_the_future_and_category_is_checked(self):
        self.assertEqual(self.post(self.asst, doc(reportDate='2099-01-01')).status_code, 400)
        self.assertEqual(self.post(self.asst, doc(category='SELFIE')).status_code, 400)

    def test_replays(self):
        f = lambda: SimpleUploadedFile('cbc.pdf', PDF)  # noqa: E731
        self.assertEqual(self.post(self.asst, doc(), f()).status_code, 201)
        self.assertEqual(self.post(self.asst, doc(), f()).status_code, 200)        # same record, same file: the saved one
        self.assertEqual(self.post(self.asst, doc(), SimpleUploadedFile('cbc.pdf', PDF + b'changed')).status_code, 409)
        self.assertEqual(self.post(self.asst, doc(title='Other')).status_code, 409)
        self.assertEqual(len(self.c(self.asst).get(DOCS + '?uhid=U-D1').json()), 1)
        from apps.documents.models import StoredFile
        self.assertEqual(StoredFile.objects.count(), 1)

    def test_moved_record_keeps_who_uploaded_it_and_when(self):
        r = self.post(self.asst, doc(imported='true', uploadedBy='Old Assistant', uploadedAt=at(17, 10),
                                     shownToDoctorAt=at(17, 11)))
        self.assertEqual(r.status_code, 201, r.content)
        d = r.json()
        self.assertEqual((d['uploadedBy'], d['savedBy'], d['imported'], d['uploadedAt'][:10], bool(d['shownToDoctorAt'])),
                         ('Old Assistant', 'Smita T', True, day(17), True))
        self.assertEqual(self.post(self.asst, doc(clientRef='doc-2', imported='true', uploadedAt=at(17, 10))).status_code, 400)

    def test_a_moved_record_cannot_be_shown_before_it_was_uploaded(self):
        r = self.post(self.asst, doc(imported='true', uploadedBy='Old', uploadedAt=at(17, 10), shownToDoctorAt=at(17, 9)))
        self.assertEqual(r.status_code, 400)
        self.assertIn('shownToDoctorAt', r.json())

    def test_a_retry_after_a_name_change_returns_the_saved_record(self):
        self.assertEqual(self.post(self.asst, doc()).status_code, 201)
        self.asst.first_name = 'Smitha'
        self.asst.save()
        self.assertEqual(self.post(self.asst, doc()).status_code, 200)

    def test_a_bad_id_on_shown_is_404(self):
        self.assertEqual(self.c(self.doc_user).post(f'{DOCS}abc/shown/').status_code, 404)

    def test_the_file_cannot_be_added_or_withdrawn_from_outside(self):
        d = self.post(self.asst, doc(), SimpleUploadedFile('cbc.pdf', PDF)).json()
        r = self.c(self.asst).post('/api/v1/files/', {'owner_type': 'opd.patient_document', 'owner_id': d['id'], 'kind': 'LAB',
                                                      'file': SimpleUploadedFile('swap.pdf', PDF + b'swap')}, format='multipart')
        self.assertEqual(r.status_code, 403, r.content)
        w = self.c(self.asst).post(f"/api/v1/files/{d['file']['id']}/withdraw/", {'reason': 'wrong scan'}, format='json')
        self.assertEqual(w.status_code, 403, w.content)
        self.assertEqual(self.c(self.doc_user).get(DOCS + '?uhid=U-D1').json()[0]['file']['id'], d['file']['id'])

    def test_roles(self):
        cashier, patient = mk('cash', RoleType.CASHIER), mk('pt', RoleType.PATIENT)
        self.assertEqual(self.post(cashier, doc()).status_code, 403)
        self.assertEqual(self.c(patient).get(DOCS + '?uhid=U-D1').status_code, 403)
        d = self.post(self.asst, doc(), SimpleUploadedFile('cbc.pdf', PDF)).json()
        self.assertEqual(self.c(cashier).get(f"/api/v1/files/{d['file']['id']}/content/").status_code, 403)
        ha = mk('hadmin', RoleType.HOSPITAL_ADMIN)
        ph = Department.objects.get_or_create(code='PHARMACY', defaults={'name': 'Pharmacy'})[0]
        ph_admin = mk('phadmin', RoleType.DEPARTMENT_ADMIN)
        StaffDepartmentAssignment.objects.create(user=ph_admin, department=ph, assigned_by=ha)
        self.assertEqual(self.c(ph_admin).get(DOCS + '?uhid=U-D1').status_code, 403)
        for u in (self.nurse, self.desk, self.doc_user, ha):
            self.assertEqual(self.c(u).get(DOCS + '?uhid=U-D1').status_code, 200, u.username)

    def test_a_saved_document_cannot_be_edited_or_deleted(self):
        from apps.opd.models import OpdPatientDocument
        self.post(self.asst, doc())
        d = OpdPatientDocument.objects.get()
        d.title = 'changed'
        with self.assertRaises(ValueError):
            d.save()
        with self.assertRaises(ValueError):
            d.delete()


# ---------- Task 3: patient contacts (the chamber assistant's log) ----------

CONTACTS = '/api/v1/opd/patient-contacts/'


def contact(**over):
    body = {'clientRef': 'alog-1', 'kind': 'LAB_INFORMED', 'ref': 'LO-17', 'uhid': 'U-C1', 'note': 'Message copied for SMS / WhatsApp'}
    body.update(over)
    return body


class ContactTests(TestCase):
    def setUp(self):
        self.asst, self.asst2, self.doc_user = mk('smita', RoleType.DOCTOR_ASSISTANT), mk('rita', RoleType.DOCTOR_ASSISTANT), mk('raj', RoleType.DOCTOR)
        Patient.objects.create(uhid='U-C1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def post(self, u, body):
        return self.c(u).post(CONTACTS, body, format='json')

    def test_assistant_logs_and_lists(self):
        r = self.post(self.asst, contact())
        self.assertEqual(r.status_code, 201, r.content)
        d = r.json()
        self.assertEqual((d['clientRef'], d['kind'], d['ref'], d['uhid'], d['by'], d['note'], d['imported']),
                         ('alog-1', 'LAB_INFORMED', 'LO-17', 'U-C1', 'Smita T', 'Message copied for SMS / WhatsApp', False))
        self.post(self.asst2, contact(clientRef='alog-2', kind='APPT_REMINDED', ref='APT-3', note=''))
        rows = self.c(self.doc_user).get(CONTACTS).json()
        self.assertEqual([x['clientRef'] for x in rows], ['alog-2', 'alog-1'])   # newest first, the whole OPD's log
        self.assertEqual(AuditLog.objects.filter(action='OPD_CONTACT_SAVED').count(), 2)

    def test_reminding_twice_keeps_both(self):
        self.assertEqual(self.post(self.asst, contact(kind='FOLLOWUP_REMINDED', ref='FU-1')).status_code, 201)
        self.assertEqual(self.post(self.asst, contact(clientRef='alog-2', kind='FOLLOWUP_REMINDED', ref='FU-1')).status_code, 201)
        self.assertEqual(len(self.c(self.asst).get(CONTACTS).json()), 2)

    def test_unknown_kind_blank_ref_and_bad_body_400(self):
        self.assertEqual(self.post(self.asst, contact(kind='CALLED')).status_code, 400)
        self.assertEqual(self.post(self.asst, contact(ref='  ')).status_code, 400)
        self.assertEqual(self.post(self.asst, contact(clientRef='')).status_code, 400)
        self.assertEqual(self.post(self.asst, [contact()]).status_code, 400)

    def test_unknown_uhid_400(self):
        r = self.post(self.asst, contact(uhid='U-NOPE'))
        self.assertEqual(r.status_code, 400)
        self.assertIn('uhid', r.json())

    def test_roles(self):
        nurse, desk, cashier = mk('asha', RoleType.NURSE), mk('desk', RoleType.RECEPTIONIST), mk('cash', RoleType.CASHIER)
        for u in (nurse, desk, cashier):
            self.assertEqual(self.post(u, contact(clientRef=f'x-{u.username}')).status_code, 403, u.username)
            self.assertEqual(self.c(u).get(CONTACTS).status_code, 403, u.username)
        ha = mk('hadmin', RoleType.HOSPITAL_ADMIN)
        ph = Department.objects.get_or_create(code='PHARMACY', defaults={'name': 'Pharmacy'})[0]
        ph_admin = mk('phadmin', RoleType.DEPARTMENT_ADMIN)
        StaffDepartmentAssignment.objects.create(user=ph_admin, department=ph, assigned_by=ha)
        self.assertEqual(self.c(ph_admin).get(CONTACTS).status_code, 403)
        self.assertEqual(self.post(self.doc_user, contact()).status_code, 201)
        self.assertEqual(self.c(ha).get(CONTACTS).status_code, 200)

    def test_replay(self):
        self.assertEqual(self.post(self.asst, contact()).status_code, 201)
        self.assertEqual(self.post(self.asst, contact()).status_code, 200)
        self.assertEqual(self.post(self.asst, contact(note='Called the patient')).status_code, 409)
        self.assertEqual(self.post(self.asst2, contact()).status_code, 201)     # another assistant's browser, same id
        self.asst.first_name = 'Smitha'
        self.asst.save()
        self.assertEqual(self.post(self.asst, contact()).status_code, 200)      # a corrected name is not a conflict

    def test_moved_record_keeps_who_and_when(self):
        r = self.post(self.asst, contact(imported=True, by='Old Assistant', at=at(3, 11)))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()['by'], r.json()['savedBy'], r.json()['imported'], r.json()['at'][:10]), ('Old Assistant', 'Smita T', True, day(3)))
        self.assertEqual(self.post(self.asst, contact(clientRef='m2', imported=True, at=at(3, 11))).status_code, 400)        # who did it
        self.assertEqual(self.post(self.asst, contact(clientRef='m3', imported=True, by='Old', at='2099-01-01T09:00:00+05:30')).status_code, 400)
        live = self.post(self.asst, contact(clientRef='m4', by='Someone else', at=at(3, 11))).json()
        self.assertEqual((live['by'], live['imported']), ('Smita T', False))

    def test_since(self):
        self.post(self.asst, contact(imported=True, by='Old', at=at(40, 10)))
        self.post(self.asst, contact(clientRef='alog-2'))
        self.assertEqual([x['clientRef'] for x in self.c(self.asst).get(CONTACTS).json()], ['alog-2'])   # 30 days by default
        self.assertEqual(len(self.c(self.asst).get(CONTACTS + f'?since={day(45)}').json()), 2)
        self.assertEqual(self.c(self.asst).get(CONTACTS + '?since=yesterday').status_code, 400)

    def test_a_shared_chamber_pc_moved_twice_keeps_one_copy(self):
        old = contact(imported=True, by='Old Assistant', at=at(3, 11))
        self.assertEqual(self.post(self.asst, old).status_code, 201)
        self.assertEqual(self.post(self.asst2, old).status_code, 200)
        self.assertEqual(len(self.c(self.asst).get(CONTACTS).json()), 1)

    def test_lookup_by_refs_ignores_the_window(self):
        self.post(self.asst, contact(imported=True, by='Old', at=at(200, 10)))
        self.post(self.asst, contact(clientRef='alog-2', ref='APT-3', kind='APPT_REMINDED'))
        rows = self.c(self.asst).get(CONTACTS + '?refs=LO-17,LO-99').json()
        self.assertEqual([x['ref'] for x in rows], ['LO-17'])
        self.assertEqual(self.c(self.asst).get(CONTACTS + '?refs=' + ','.join(f'R{i}' for i in range(501))).status_code, 400)

    def test_a_merged_er_patient_still_matches(self):
        p = Patient.objects.get(uhid='U-C1')
        Patient.objects.create(uhid='ER-1', first_name='Unknown', last_name='Male', date_of_birth='1990-01-01', gender='MALE',
                               phone_number='2', is_temporary=True, is_deleted=True, merged_into=p)
        r = self.post(self.asst, contact(uhid='ER-1'))
        self.assertEqual((r.status_code, r.json()['uhid']), (201, 'U-C1'))
        self.assertEqual(self.post(self.asst, contact(uhid='ER-1')).status_code, 200)

    def test_db_constraints(self):
        from apps.opd.models import OpdPatientContact
        p = Patient.objects.get(uhid='U-C1')
        ok = dict(client_ref='c', saved_by=self.asst, patient=p, kind='LAB_INFORMED', ref='LO-1', by_name='Smita T')
        for bad in ({'kind': 'CALLED'}, {'ref': ''}, {'client_ref': ''}, {'by_name': ''}):
            with self.subTest(bad=bad), self.assertRaises(IntegrityError), transaction.atomic():
                OpdPatientContact.objects.create(**{**ok, **bad})
        OpdPatientContact.objects.create(**ok)
        with self.assertRaises(IntegrityError), transaction.atomic():
            OpdPatientContact.objects.create(**ok)

    def test_a_saved_contact_cannot_be_edited_or_deleted(self):
        from apps.opd.models import OpdPatientContact
        self.post(self.asst, contact())
        c = OpdPatientContact.objects.get()
        c.note = 'changed'
        with self.assertRaises(ValueError):
            c.save()
        with self.assertRaises(ValueError):
            c.delete()


# ---------- Task 4: desk receipt numbers from the server; the Housekeeping admin's home ----------

class ReceiptTests(TestCase):
    RECEIPT = r'^OPD-R\d{6}$'

    def setUp(self):
        from apps.accounts.models import DoctorProfile
        self.rec = mk('rec', RoleType.RECEPTIONIST)
        open_desk_shift(self.rec, 'REC-DESK')
        self.doctor = DoctorProfile.objects.create(user=mk('opddoc', RoleType.DOCTOR), license_number='O-1', consultation_fee='200')
        self.p1 = Patient.objects.create(uhid='U-R1', first_name='Nana', last_name='S', date_of_birth='1990-01-01', gender='FEMALE', phone_number='1')
        self.p2 = Patient.objects.create(uhid='U-R2', first_name='Ravi', last_name='K', date_of_birth='1985-01-01', gender='MALE', phone_number='2')

    def issue(self, patient, **kw):
        from apps.opd import services as opd
        return opd.issue_visit(user=self.rec, patient=patient, doctor=self.doctor, **kw)

    def receipt(self, v):
        v.appointment.refresh_from_db()
        return v.appointment.desk_payment.get('receipt')

    def test_fee_taken_at_the_token_gets_a_server_number(self):
        v = self.issue(self.p1, fee_paid=True, payment_mode='CASH')
        self.assertRegex(self.receipt(v), self.RECEIPT)

    def test_two_fees_get_different_numbers(self):
        a = self.receipt(self.issue(self.p1, fee_paid=True, payment_mode='CASH'))
        b = self.receipt(self.issue(self.p2, fee_paid=True, payment_mode='UPI'))
        self.assertNotEqual(a, b)
        self.assertEqual(int(b[-6:]), int(a[-6:]) + 1)

    def test_a_receipt_the_desk_sends_is_kept(self):   # older screens still send their own
        self.assertEqual(self.receipt(self.issue(self.p1, fee_paid=True, payment_mode='CASH', receipt='INV-DESK-1')), 'INV-DESK-1')

    def test_a_token_without_payment_gets_no_number(self):
        from apps.organization.models import DocumentSequence
        self.assertEqual(self.receipt(self.issue(self.p1)), '')
        self.assertFalse(DocumentSequence.objects.filter(key='OPD-DESK-RECEIPT').exists())

    def test_fee_taken_later_gets_a_number_and_a_retry_keeps_it(self):
        from apps.opd import services as opd
        from apps.organization.models import DocumentSequence
        v = self.issue(self.p1)
        opd.record_desk_fee(v.id, self.rec, 'CASH', '')
        first = self.receipt(v)
        self.assertRegex(first, self.RECEIPT)
        opd.record_desk_fee(v.id, self.rec, 'CASH', '')     # the desk's retry: already paid, same receipt, no number used
        self.assertEqual(self.receipt(v), first)
        self.assertEqual(DocumentSequence.objects.get(key='OPD-DESK-RECEIPT').value, int(first[-6:]))

    def test_a_failed_desk_fee_keeps_nothing_and_uses_no_number(self):
        from apps.opd import services as opd
        from apps.opd.models import OpdVisit
        from apps.organization.models import DocumentSequence
        v = self.issue(self.p1)
        with mock.patch('apps.opd.services.log', side_effect=RuntimeError('database went away')):   # the last step fails
            with self.assertRaises(RuntimeError):
                opd.record_desk_fee(v.id, self.rec, 'CASH', '')
        self.assertNotEqual(OpdVisit.objects.get(id=v.id).fee_status, 'PAID')
        self.assertEqual(self.receipt(v), '')
        self.assertFalse(DocumentSequence.objects.filter(key='OPD-DESK-RECEIPT', value__gt=0).exists())

    def test_a_sent_number_from_the_server_series_is_not_taken(self):
        r = self.receipt(self.issue(self.p1, fee_paid=True, payment_mode='CASH', receipt='OPD-R000007'))
        self.assertRegex(r, self.RECEIPT)
        self.assertNotEqual(r, 'OPD-R000007')

    def test_a_zero_desk_fee_uses_no_number(self):
        from apps.opd import services as opd
        from apps.organization.models import DocumentSequence
        v = self.issue(self.p1)
        opd.record_desk_fee(v.id, self.rec, 'CASH', '', amount='0')
        self.assertEqual(self.receipt(v), '')
        self.assertFalse(DocumentSequence.objects.filter(key='OPD-DESK-RECEIPT').exists())

    def test_housekeeping_admin_lands_on_housekeeping(self):
        from apps.organization.home import route_for
        self.assertEqual(route_for(RoleType.DEPARTMENT_ADMIN, 'HOUSEKEEPING'), '/housekeeping')
        self.assertEqual(route_for(RoleType.DEPARTMENT_ADMIN, 'LAB'), '/department/lab')        # others unchanged
        self.assertEqual(route_for(RoleType.DEPARTMENT_ADMIN, 'DIETARY'), '/department/dietary')


# ---------- security fixes (8 Dec 2026; security review of Job A) ----------
# The old tests date moved records a few days back from today. The real cutover (7 Dec 2026) would refuse those once
# the calendar passes it, so for every other test the cutover sits tomorrow; the cutover tests set it themselves.
_cutover = mock.patch('apps.opd.records.MOVE_CUTOVER', timezone.localdate() + timedelta(days=1))


def setUpModule():
    _cutover.start()


def tearDownModule():
    _cutover.stop()


@override_settings(MEDIA_ROOT=MEDIA)
class SecurityFixTests(TestCase):
    def setUp(self):
        self.nurse, self.asst, self.doc_user = mk('nina', RoleType.NURSE), mk('sana', RoleType.DOCTOR_ASSISTANT), mk('ravi', RoleType.DOCTOR)
        self.desk = mk('rdesk', RoleType.RECEPTIONIST)
        Patient.objects.create(uhid='U-D1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        Patient.objects.create(uhid='U-C1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='2')

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def doc_post(self, u, body, file=None):
        data = dict(body)
        if file is not None:
            data['file'] = file
        return self.c(u).post(DOCS, data, format='multipart')

    def test_moved_records_must_be_dated_before_the_cutover(self):
        """Browser saving ended on 7 Dec 2026: a 'moved' record dated after that is a new record pretending to be old."""
        with mock.patch('apps.opd.records.MOVE_CUTOVER', timezone.localdate() - timedelta(days=2)):
            late = self.c(self.nurse).post(URL, handover(clientRef='m-late', imported=True, **{'from': 'Old nurse', 'at': at(1, 9)}), format='json')
            self.assertEqual(late.status_code, 400, late.content)
            self.assertIn('at', late.json())
            ok = self.c(self.nurse).post(URL, handover(clientRef='m-ok', imported=True, **{'from': 'Old nurse', 'at': at(3, 9)}), format='json')
            self.assertEqual(ok.status_code, 201, ok.content)
            r = self.c(self.asst).post(CONTACTS, contact(clientRef='c-late', imported=True, by='Old', at=at(1, 9)), format='json')
            self.assertEqual(r.status_code, 400, r.content)
            r = self.doc_post(self.asst, doc(clientRef='d-late', imported='true', uploadedBy='Old', uploadedAt=at(1, 9)))
            self.assertEqual(r.status_code, 400, r.content)
            self.assertIn('uploadedAt', r.json())
            live = self.c(self.nurse).post(URL, handover(clientRef='live-1'), format='json')     # live saves are not affected
            self.assertEqual(live.status_code, 201, live.content)

    def test_only_the_doctors_desk_records_that_the_doctor_saw_a_moved_report(self):
        moved = dict(imported='true', uploadedBy='Old desk', uploadedAt=at(17, 10), shownToDoctorAt=at(17, 11))
        for i, u in enumerate((self.desk, self.nurse)):
            r = self.doc_post(u, doc(clientRef=f'shown-{i}', **moved))
            self.assertEqual(r.status_code, 400, r.content)
            self.assertIn('shownToDoctorAt', r.json())
        self.assertEqual(self.doc_post(self.desk, doc(clientRef='plain', imported='true', uploadedBy='Old desk', uploadedAt=at(17, 10))).status_code, 201)
        self.assertEqual(self.doc_post(self.asst, doc(clientRef='shown-a', **moved)).status_code, 201)

    def test_reception_lists_reports_but_cannot_open_the_scans(self):
        r = self.doc_post(self.asst, doc(), SimpleUploadedFile('cbc.pdf', PDF, content_type='application/pdf'))
        self.assertEqual(r.status_code, 201, r.content)
        rows = self.c(self.desk).get(DOCS + '?uhid=U-D1')
        self.assertEqual(rows.status_code, 200)
        file_id = rows.json()[0]['file']['id']
        self.assertEqual(self.c(self.desk).get(f'/api/v1/files/{file_id}/content/').status_code, 403)
        for u in (self.nurse, self.doc_user, self.asst):
            self.assertEqual(self.c(u).get(f'/api/v1/files/{file_id}/content/').status_code, 200)
        filed = self.doc_post(self.desk, doc(clientRef='desk-scan'), SimpleUploadedFile('rx.pdf', PDF, content_type='application/pdf'))
        self.assertEqual(filed.status_code, 201, filed.content)          # reception still files a report with its scan

    def test_a_document_sent_as_a_list_is_a_400(self):
        r = self.c(self.asst).post(DOCS, [doc()], format='json')
        self.assertEqual(r.status_code, 400, r.content)

    def test_a_far_past_since_day_is_a_400_not_a_crash(self):
        for path, u in ((URL, self.nurse), (DOCS, self.asst), (CONTACTS, self.asst)):
            r = self.c(u).get(path + '?since=0001-01-01')
            self.assertEqual(r.status_code, 400, (path, r.status_code, r.content[:200]))
