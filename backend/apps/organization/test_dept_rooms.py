"""Bed-management plan Phase 7 (gaps G1, G2; 11 Nov 2026): a department's rooms are real campus rooms.
G1: the department form picks a campus room; it is posted to the department and the room / floor shown come from it.
G2: the department's admin seats its doctors in its rooms; the front desk shows that room as the doctor's chamber."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.organization.models import Building, Department, DoctorClinic, Floor, Room, StaffDepartmentAssignment

ADMIN = '/api/v1/organization/departments/admin'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class DeptRoomTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.c = APIClient()
        self.c.force_authenticate(self.ha)
        f = Floor.objects.create(building=Building.objects.create(code='BLD1', name='Main'), code='F2', level=2)
        self.r1 = Room.objects.create(room_number='BLD1-F2-R1', floor=f, room_type='Consultation Room')
        self.r2 = Room.objects.create(room_number='BLD1-F2-R2', floor=f, room_type='Consultation Room')
        self.lab = Department.objects.create(code='LABX', name='Lab X')
        self.taken = Room.objects.create(room_number='BLD1-F2-R9', floor=f, department=self.lab)

    def create(self, **extra):
        return self.c.post(ADMIN, {'action': 'create', 'code': 'ENT', 'name': 'ENT Clinic', **extra}, format='json')

    def test_g1_the_department_room_is_a_campus_room(self):
        r = self.create(room_id=str(self.taken.id))
        self.assertEqual(r.status_code, 400)
        self.assertIn('belongs to Lab X', r.json()['error'])
        self.assertFalse(Department.objects.filter(code='ENT').exists())            # nothing half-made
        self.assertEqual(self.create(room_id=str(self.r1.id)).status_code, 200)
        ent = Department.objects.get(code='ENT')
        self.r1.refresh_from_db()
        self.assertEqual((self.r1.department_id, ent.room_number, ent.floor_number), (ent.id, 'BLD1-F2-R1', 2))   # taken from the room
        self.assertTrue(AuditLog.objects.filter(action='DEPARTMENT_ROOM_POSTED').exists())
        # edit: another room
        r = self.c.post(ADMIN, {'action': 'update', 'id': str(ent.id), 'room_id': str(self.r2.id)}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        ent.refresh_from_db()
        self.assertEqual(ent.room_number, 'BLD1-F2-R2')
        rooms = {x['number']: x for x in self.c.get('/api/v1/organization/campus').json()['rooms']}
        self.assertEqual((rooms['BLD1-F2-R2']['department'], rooms['BLD1-F2-R9']['departmentName']), ('ENT', 'Lab X'))   # the picker shows owners

    def test_g2_doctors_are_seated_in_the_departments_rooms(self):
        self.create(room_id=str(self.r1.id))
        ent = Department.objects.get(code='ENT')
        self.r2.department = ent
        self.r2.save()
        doc_user = mk('drent', RoleType.DOCTOR)
        doc = DoctorProfile.objects.create(user=doc_user, license_number='ENT-1', department='ENT Clinic', staff_ref='stf-ent-1')
        DoctorClinic.objects.create(doctor=doc, department=ent)
        outsider = DoctorProfile.objects.create(user=mk('drother', RoleType.DOCTOR), license_number='X-1')
        boss, other_boss = mk('entadmin', RoleType.DEPARTMENT_ADMIN), mk('labadmin', RoleType.DEPARTMENT_ADMIN)
        StaffDepartmentAssignment.objects.create(user=boss, department=ent, assigned_by=self.ha)
        StaffDepartmentAssignment.objects.create(user=other_boss, department=self.lab, assigned_by=self.ha)

        def seat(by, room, doctor):
            c = APIClient()
            c.force_authenticate(by)
            return c.post('/api/v1/organization/clinics/ENT/rooms', {'roomId': str(room.id), 'doctorId': str(doctor.id) if doctor else None}, format='json')

        self.assertEqual(seat(other_boss, self.r1, doc).status_code, 403)              # another department's admin
        self.assertEqual(seat(boss, self.taken, doc).status_code, 400)                 # not one of ENT's rooms
        self.assertEqual(seat(boss, self.r1, outsider).status_code, 400)               # not an ENT doctor
        r = seat(boss, self.r1, doc)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['rooms'][0]['doctor']['name'], 'Dr. Drent T')
        seat(boss, self.r2, doc)                                                        # moving rooms frees the old one
        self.r1.refresh_from_db()
        self.r2.refresh_from_db()
        self.assertEqual((self.r1.doctor_id, self.r2.doctor_id), (None, doc.id))
        # the front desk sees the chamber
        desk = mk('desk', RoleType.RECEPTIONIST)
        c = APIClient()
        c.force_authenticate(desk)
        row = next(d for d in c.get('/api/v1/opd/doctors/').json()['doctors'] if d['staffRef'] == 'stf-ent-1')
        self.assertEqual(row['room'], {'id': str(self.r2.id), 'number': 'BLD1-F2-R2', 'department': 'ENT Clinic'})
        # the workspace lists its rooms
        c.force_authenticate(boss)
        state = c.get('/api/v1/organization/clinics/ENT').json()
        self.assertEqual(([x['number'] for x in state['rooms']], state['canSeatDoctors']), (['BLD1-F2-R1', 'BLD1-F2-R2'], True))
        self.assertEqual(seat(boss, self.r2, None).status_code, 200)                   # free the room
        self.r2.refresh_from_db()
        self.assertIsNone(self.r2.doctor_id)
