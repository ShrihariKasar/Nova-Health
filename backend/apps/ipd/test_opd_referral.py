"""OPD → IPD (apps/ipd/referrals.py): the OPD doctor advises admission when completing the consultation; the referral
reaches the IPD queue; admitting from it closes it. No duplicate advice; the ADMISSION checkout route needs the advice."""
from django.utils import timezone
from apps.ipd.testing import reserve_bed
from rest_framework.test import APITestCase

from apps.ipd import test_phase2  # the ward, bed and patient setup only
from apps.ipd.models import AdmissionReferralAdvice
from apps.opd.models import OpdVisit, VisitStatus


class OpdAdmissionAdviceTests(APITestCase):
    def setUp(self):
        from apps.ipd.testing import price_bed_types
        price_bed_types()   # a client hospital admits only into beds Billing has priced
        test_phase2.IPDPhase2AdmissionPipelineTests.setUp(self)
        self.visit = OpdVisit.objects.create(visit_number='V-ADM-1', token_number=1, visit_date=timezone.localdate(), patient=self.patient,
                                             doctor=self.doctor_profile, status=VisitStatus.IN_CONSULTATION)

    def complete(self, admission=None):
        self.client.force_authenticate(user=self.doctor_user)
        body = {'diagnosis': 'Severe community acquired pneumonia', 'chief_complaint': 'Fever and breathlessness'}
        if admission is not None:
            body['admission'] = admission
        return self.client.post(f'/api/v1/opd/visits/{self.visit.id}/complete/', body, format='json')

    def test_consultation_advice_reaches_the_ipd_queue_and_admission_closes_it(self):
        r = self.complete({'wardType': 'Medical Ward', 'priority': 'URGENT', 'notes': 'SpO2 88% on room air, needs oxygen'})
        self.assertEqual(r.status_code, 200, r.data)
        ref = AdmissionReferralAdvice.objects.get(patient=self.patient)
        self.assertEqual((ref.referral_source, ref.priority, ref.status, ref.opd_visit_id), ('OPD', 'URGENT', 'PENDING_ADMISSION', str(self.visit.id)))
        self.assertEqual(ref.referring_doctor, self.doctor_profile)
        self.assertEqual(ref.provisional_diagnosis, 'Severe community acquired pneumonia')

        # the ward station sees it
        self.client.force_authenticate(user=self.receptionist)
        queue = self.client.get('/api/v1/ipd/referrals')
        self.assertEqual(queue.status_code, 200)
        self.assertIn(str(ref.id), [str(x['id']) for x in queue.data])

        # the ADMISSION checkout route is accepted because admission was advised
        self.client.force_authenticate(user=self.doctor_user)
        self.assertEqual(self.client.post(f'/api/v1/opd/visits/{self.visit.id}/checkout/', {'routes': ['ADMISSION']}, format='json').status_code, 200)

        # admitting from the referral closes it
        self.client.force_authenticate(user=self.receptionist)
        adm = self.client.post('/api/v1/ipd/admissions', {
            'patientId': str(self.patient.id), 'bedId': str(self.bed1.id), 'bedRequestId': reserve_bed(self.patient, self.bed1),
            'admittingDoctorId': str(self.doctor_profile.id),
            'admittingDiagnosis': ref.provisional_diagnosis, 'advanceAmountPaid': 10000, 'referralAdviceId': str(ref.id)}, format='json')
        self.assertEqual(adm.status_code, 201, adm.data)
        ref.refresh_from_db()
        self.assertEqual(ref.status, 'ADMITTED')
        self.assertEqual(str(ref.admission_id), str(adm.data['id']))

    def test_advice_needs_a_reason_and_is_not_duplicated(self):
        self.assertEqual(self.complete({'wardType': 'Medical Ward', 'notes': ''}).status_code, 400)
        self.visit.refresh_from_db()
        self.assertEqual(self.visit.status, VisitStatus.IN_CONSULTATION)     # refused: nothing saved, visit still open
        AdmissionReferralAdvice.objects.create(patient=self.patient, referral_source='OPD', status='PENDING_ADMISSION')
        r = self.complete({'wardType': 'Medical Ward', 'notes': 'Needs IV antibiotics'})
        self.assertEqual(r.status_code, 400)
        self.assertIn('already has an admission advice', str(r.data))

    def test_admission_route_without_advice_is_refused(self):
        self.assertEqual(self.complete().status_code, 200)
        self.client.force_authenticate(user=self.doctor_user)
        r = self.client.post(f'/api/v1/opd/visits/{self.visit.id}/checkout/', {'routes': ['ADMISSION']}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('not advised', str(r.data))

    def test_another_patients_referral_is_not_closed_by_an_admission(self):
        other = AdmissionReferralAdvice.objects.create(patient=self.patient, referral_source='OPD', status='CANCELLED')
        self.client.force_authenticate(user=self.receptionist)
        adm = self.client.post('/api/v1/ipd/admissions', {
            'patientId': str(self.patient.id), 'bedId': str(self.bed1.id), 'bedRequestId': reserve_bed(self.patient, self.bed1),
            'admittingDoctorId': str(self.doctor_profile.id),
            'admittingDiagnosis': 'Pneumonia', 'advanceAmountPaid': 10000, 'referralAdviceId': str(other.id)}, format='json')
        self.assertEqual(adm.status_code, 201, adm.data)
        other.refresh_from_db()
        self.assertEqual(other.status, 'CANCELLED')      # not pending: left alone
