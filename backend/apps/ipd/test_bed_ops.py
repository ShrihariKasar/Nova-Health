"""Bed-management plan Phase 3 (decisions 10 Nov 2026): the IPD bed status board and bed operations.
Ward Manager (own wards) and IPD admin take a free bed in and out of maintenance and set its equipment; only the IPD
admin corrects a stuck status. A bed with a patient is never freed or taken out of service from here; one status on
the bed, cleaning stages on the ticket; every change audited."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization.models import Bed, BedStatus, Building, Floor, Room, Ward
from apps.patients.models import Patient

from .models import InpatientAdmission, TerminalBedCleaningTicket, WardManagerAssignment
from .testing import assign_ipd


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class BedOpsTests(TestCase):
    def setUp(self):
        self.ipd_admin, self.wm, self.nurse = mk('ipdadmin', RoleType.DEPARTMENT_ADMIN), mk('wm', RoleType.WARD_MANAGER), mk('nurse', RoleType.NURSE)
        assign_ipd(self.ipd_admin, self.nurse)
        f = Floor.objects.create(building=Building.objects.create(code='B1', name='Block One'), code='F1', level=1)
        self.w1 = Ward.objects.create(floor=f, code='W1', name='Ward One', planned_beds=3)
        self.w2 = Ward.objects.create(floor=f, code='W2', name='Ward Two', planned_beds=1)
        WardManagerAssignment.objects.create(ward=self.w1, user=self.wm, assigned_by=self.ipd_admin)
        self.free = Bed.objects.create(bed_number='W1-B01', ward=self.w1)
        room = Room.objects.create(room_number='W1-R1', ward=self.w1, floor=f)
        self.in_room = Bed.objects.create(bed_number='W1-R1-B01', room=room)             # a bed placed through its room
        self.taken = Bed.objects.create(bed_number='W1-B02', ward=self.w1, status=BedStatus.OCCUPIED)
        self.other = Bed.objects.create(bed_number='W2-B01', ward=self.w2)
        p = Patient.objects.create(uhid='UHID-BO-1', first_name='Asha', last_name='Nair', gender='FEMALE', date_of_birth='1960-01-01')
        self.adm = InpatientAdmission.objects.create(admission_number='IPD-BO-1', patient=p, status='ADMITTED', bed=self.taken,
                                                     ward_name='Ward One', admission_date=timezone.now())

    def op(self, by, bed, **data):
        c = APIClient()
        c.force_authenticate(by)
        return c.post(f'/api/v1/ipd/bed-status/{bed.id}', data, format='json')

    def board(self, by):
        c = APIClient()
        c.force_authenticate(by)
        return c.get('/api/v1/ipd/bed-status').json()

    def test_maintenance_only_for_a_free_bed_in_your_ward(self):
        self.assertEqual(self.op(self.wm, self.free, action='maintenance-on', reason='x').status_code, 400)        # reason needed
        self.assertEqual(self.op(self.wm, self.free, action='maintenance-on', reason='Broken side rail').status_code, 200)
        self.free.refresh_from_db()
        self.assertEqual(self.free.status, BedStatus.MAINTENANCE)
        self.assertEqual(self.op(self.wm, self.free, action='maintenance-on', reason='Broken side rail').status_code, 400)   # already
        r = self.op(self.wm, self.taken, action='maintenance-on', reason='Broken side rail')
        self.assertEqual(r.status_code, 400)                                           # a patient is in it
        self.assertEqual(self.op(self.wm, self.other, action='maintenance-on', reason='Broken side rail').status_code, 403)   # not their ward
        self.assertEqual(self.op(self.nurse, self.free, action='maintenance-off').status_code, 403)
        self.assertEqual(self.op(self.wm, self.free, action='maintenance-off', reason='Rail fixed').status_code, 200)
        self.free.refresh_from_db()
        self.assertEqual(self.free.status, BedStatus.AVAILABLE)
        self.assertEqual(self.op(self.ipd_admin, self.other, action='maintenance-on', reason='Mattress torn').status_code, 200)   # admin: any ward
        self.assertEqual(AuditLog.objects.filter(action__in=['BED_MAINTENANCE_ON', 'BED_MAINTENANCE_OFF']).count(), 3)

    def test_equipment(self):
        r = self.op(self.wm, self.in_room, action='equipment', equipment={'ventilator': True, 'monitor': True})
        self.assertEqual(r.status_code, 200, r.content)
        self.in_room.refresh_from_db()
        self.assertTrue(self.in_room.has_ventilator and self.in_room.has_multipara_monitor)
        self.assertEqual(self.op(self.wm, self.in_room, action='equipment', equipment={'ventilator': True}).status_code, 400)   # nothing changed
        self.assertEqual(AuditLog.objects.get(action='BED_EQUIPMENT_CHANGED').details['changed'], {'ventilator': True, 'monitor': True})

    def test_only_the_ipd_admin_corrects_and_never_frees_a_patients_bed(self):
        self.assertEqual(self.op(self.wm, self.free, action='correct', status='DIRTY_CLEANING', reason='Spill on the bed').status_code, 403)
        r = self.op(self.ipd_admin, self.taken, action='correct', status='AVAILABLE', reason='Shows occupied wrongly')
        self.assertEqual(r.status_code, 400)
        self.assertIn('IPD-BO-1', r.json()['error'])                                    # the patient keeps the bed
        self.assertEqual(self.op(self.ipd_admin, self.free, action='correct', status='OCCUPIED', reason='Patient in it').status_code, 400)
        self.assertEqual(self.op(self.ipd_admin, self.free, action='correct', status='RESERVED', reason='Hold for ICU').status_code, 400)
        self.assertEqual(self.op(self.ipd_admin, self.free, action='correct', status='DIRTY_CLEANING', reason='no').status_code, 400)
        r = self.op(self.ipd_admin, self.free, action='correct', status='DIRTY_CLEANING', reason='Spill on the bed')
        self.assertEqual(r.status_code, 200, r.content)
        self.free.refresh_from_db()
        self.assertEqual(self.free.status, BedStatus.DIRTY_CLEANING)
        self.assertEqual(TerminalBedCleaningTicket.objects.filter(bed=self.free).count(), 1)   # housekeeping gets the job
        self.op(self.ipd_admin, self.free, action='correct', status='AVAILABLE', reason='Cleaned already')
        self.op(self.ipd_admin, self.free, action='correct', status='DIRTY_CLEANING', reason='Spill again')
        self.assertEqual(TerminalBedCleaningTicket.objects.filter(bed=self.free).count(), 1)   # the open ticket is reused
        log = AuditLog.objects.filter(action='BED_STATUS_CORRECTED').first()
        self.assertEqual((log.details['before'], log.details['reason']), ('AVAILABLE', 'Spill again'))
        # a stuck free status on a patient's bed is put back to occupied, with the patient's name on it
        self.taken.status = BedStatus.AVAILABLE
        self.taken.save()
        self.assertEqual(self.op(self.ipd_admin, self.taken, action='correct', status='OCCUPIED', reason='Patient is in it').status_code, 200)
        self.taken.refresh_from_db()
        self.assertEqual((self.taken.status, self.taken.current_patient_uhid), (BedStatus.OCCUPIED, 'UHID-BO-1'))

    def test_the_board(self):
        mine = {b['number']: b for b in self.board(self.wm)['beds']}
        self.assertEqual(set(mine), {'W1-B01', 'W1-R1-B01', 'W1-B02', 'W2-B01'})       # sees every ward, room beds included
        self.assertTrue(mine['W1-B01']['canManage'] and mine['W1-R1-B01']['canManage'])
        self.assertFalse(mine['W2-B01']['canManage'])
        self.assertEqual(mine['W1-R1-B01']['ward']['code'], 'W1')
        self.assertEqual(mine['W1-B02']['patient']['admission'], 'IPD-BO-1')
        admin = self.board(self.ipd_admin)
        self.assertTrue(admin['isAdmin'] and all(b['canManage'] for b in admin['beds']))
        self.assertFalse(any(b['canManage'] for b in self.board(self.nurse)['beds']))
        outsider = APIClient()
        outsider.force_authenticate(mk('cashier', RoleType.CASHIER))
        self.assertEqual(outsider.get('/api/v1/ipd/bed-status').status_code, 403)
