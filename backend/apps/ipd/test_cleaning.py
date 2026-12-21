"""Bed-management plan Phase 5 (decisions D3, D10; 10 Nov 2026): bed cleaning.
Housekeeping (working that ward) starts and finishes with the checklist; the ticket then waits for the Ward Manager,
who verifies (the bed is free again) or sends it back with a reason. The bed keeps one status (Dirty) until verified.
A bed move vacates into a cleaning ticket and only takes a free bed."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization.models import Bed, BedStatus, Building, Floor, HousekeepingAssignment, Ward
from apps.patients.models import Patient

from .models import InpatientAdmission, TerminalBedCleaningTicket, WardManagerAssignment
from .testing import assign_ipd

OK = {'mattressSanitized': True, 'linenChanged': True, 'disinfected': True}


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class CleaningTests(TestCase):
    def setUp(self):
        from apps.ipd.testing import price_bed_types
        price_bed_types()   # a client hospital admits only into beds Billing has priced
        self.ipd_admin, self.wm, self.nurse = mk('ipdadmin', RoleType.DEPARTMENT_ADMIN), mk('wm', RoleType.WARD_MANAGER), mk('nurse', RoleType.NURSE)
        assign_ipd(self.ipd_admin, self.nurse)
        f = Floor.objects.create(building=Building.objects.create(code='B1', name='Block One'), code='F1', level=1)
        self.w1 = Ward.objects.create(floor=f, code='W1', name='Ward One', planned_beds=3)
        self.w2 = Ward.objects.create(floor=f, code='W2', name='Ward Two', planned_beds=2)
        WardManagerAssignment.objects.create(ward=self.w1, user=self.wm, assigned_by=self.ipd_admin)
        self.cleaner, self.other_cleaner = mk('cleaner', RoleType.HOUSEKEEPING), mk('cleaner2', RoleType.HOUSEKEEPING)
        HousekeepingAssignment.objects.create(user=self.cleaner, area='IPD', ward=self.w1, assigned_by=self.ipd_admin)
        HousekeepingAssignment.objects.create(user=self.other_cleaner, area='IPD', ward=self.w2, assigned_by=self.ipd_admin)
        self.bed = Bed.objects.create(bed_number='W1-B01', ward=self.w1, status=BedStatus.DIRTY_CLEANING)
        self.t = TerminalBedCleaningTicket.objects.create(bed=self.bed, ward=self.w1)
        self.bed2 = Bed.objects.create(bed_number='W2-B01', ward=self.w2, status=BedStatus.DIRTY_CLEANING)
        self.t2 = TerminalBedCleaningTicket.objects.create(bed=self.bed2, ward=self.w2)

    def do(self, u, t, **data):
        c = APIClient()
        c.force_authenticate(u)
        return c.post(f'/api/v1/ipd/cleaning/{t.id}', data, format='json')

    def list_for(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c.get('/api/v1/ipd/cleaning').json()

    def test_clean_check_and_free(self):
        self.assertEqual([x['ticket'] for x in self.list_for(self.cleaner)['tickets']], [self.t.ticket_number])   # own ward only
        self.assertEqual(self.do(self.other_cleaner, self.t, action='start').status_code, 403)   # another ward's cleaner
        self.assertEqual(self.do(self.nurse, self.t, action='start').status_code, 403)           # nurses do not clean here
        self.assertEqual(self.do(self.cleaner, self.t, action='finish', checklist=OK).status_code, 400)   # start first
        self.assertEqual(self.do(self.cleaner, self.t, action='start').status_code, 200)
        self.assertEqual(self.do(self.cleaner, self.t, action='finish', checklist={'mattressSanitized': True}).status_code, 400)
        self.assertEqual(self.do(self.cleaner, self.t, action='finish', checklist=OK).status_code, 200)
        self.t.refresh_from_db()
        self.bed.refresh_from_db()
        self.assertEqual((self.t.status, self.t.finished_by_id, self.bed.status), ('AWAITING_CHECK', self.cleaner.id, BedStatus.DIRTY_CLEANING))
        self.assertEqual(self.do(self.cleaner, self.t, action='verify').status_code, 403)          # never frees a bed
        self.assertEqual(self.list_for(self.wm)['alerts']['toVerify'], 1)
        # sent back once, cleaned again, then verified
        self.assertEqual(self.do(self.wm, self.t, action='reject', reason='no').status_code, 400)
        self.assertEqual(self.do(self.wm, self.t, action='reject', reason='Stain left on the mattress').status_code, 200)
        self.t.refresh_from_db()
        self.assertEqual((self.t.status, len(self.t.rejections)), ('DIRTY_CLEANING', 1))
        self.do(self.cleaner, self.t, action='start')
        self.do(self.cleaner, self.t, action='finish', checklist=OK)
        self.assertEqual(self.do(mk('wm2', RoleType.WARD_MANAGER), self.t, action='verify').status_code, 403)   # not their ward
        self.assertEqual(self.do(self.wm, self.t, action='verify').status_code, 200)
        self.bed.refresh_from_db()
        self.t.refresh_from_db()
        self.assertEqual((self.t.status, self.t.verified_by_id, self.bed.status), ('SANITIZED_CLEAN', self.wm.id, BedStatus.AVAILABLE))
        for a in ('BED_CLEANING_STARTED', 'BED_CLEANING_FINISHED', 'BED_CLEANING_SENT_BACK', 'BED_CLEANING_VERIFIED'):
            self.assertTrue(AuditLog.objects.filter(action=a).exists(), a)
        self.assertEqual(self.list_for(self.cleaner)['tickets'], [])

    def test_isolation_beds_need_the_uv_cycle(self):
        self.t.cleaning_type = 'ISOLATION_UV_DEEP_DISINFECTION'
        self.t.save()
        self.do(self.cleaner, self.t, action='start')
        self.assertEqual(self.do(self.cleaner, self.t, action='finish', checklist=OK).status_code, 400)
        self.assertEqual(self.do(self.cleaner, self.t, action='finish', checklist={**OK, 'uvCycle': True}).status_code, 200)

    def test_an_old_ticket_on_a_free_bed_is_closed_without_touching_the_bed(self):
        self.bed.status = BedStatus.AVAILABLE
        self.bed.save()
        self.do(self.cleaner, self.t, action='start')
        self.do(self.cleaner, self.t, action='finish', checklist=OK)
        self.assertEqual(self.do(self.ipd_admin, self.t, action='verify').status_code, 200)
        self.bed.refresh_from_db()
        self.assertEqual(self.bed.status, BedStatus.AVAILABLE)
        self.assertFalse(AuditLog.objects.get(action='BED_CLEANING_VERIFIED').details['bed_released'])

    def test_a_bed_move_goes_to_a_free_bed_and_sends_the_old_one_for_cleaning(self):
        p = Patient.objects.create(uhid='UHID-CL-1', first_name='Ravi', last_name='Iyer', gender='MALE', date_of_birth='1970-01-01')
        here = Bed.objects.create(bed_number='W1-B02', ward=self.w1, status=BedStatus.OCCUPIED)
        free = Bed.objects.create(bed_number='W1-B03', ward=self.w1)
        adm = InpatientAdmission.objects.create(admission_number='IPD-CL-1', patient=p, status='ADMITTED', bed=here, current_ward=self.w1,
                                                ward_name='Ward One', admission_date=timezone.now())
        c = APIClient()
        c.force_authenticate(self.nurse)
        url = f'/api/v1/ipd/admissions/{adm.id}/transfer-bed'
        self.assertEqual(c.post(url, {'toBedId': str(self.bed.id), 'transferReason': 'Needs a side room'}, format='json').status_code, 409)   # dirty
        r = c.post(url, {'toBedId': str(free.id), 'transferReason': 'Needs a side room'}, format='json')
        self.assertIn(r.status_code, (200, 201), r.data)
        here.refresh_from_db()
        self.assertEqual(here.status, BedStatus.DIRTY_CLEANING)
        self.assertTrue(TerminalBedCleaningTicket.objects.filter(bed=here, status='DIRTY_CLEANING').exists())   # housekeeping sees it
