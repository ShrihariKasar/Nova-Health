"""Hospital-admin plan phase 7: campus structure on the server (buildings, floors, wards, rooms, where beds are).
Inpatient operations wait for the IPD department."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization.models import Bed, BedStatus, Room

URL = '/api/v1/organization/campus'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role)


class CampusTests(TestCase):
    def setUp(self):
        self.ha, self.nurse = mk('ha', RoleType.HOSPITAL_ADMIN), mk('nurse', RoleType.NURSE)
        self.c = APIClient()
        self.c.force_authenticate(self.ha)

    def post(self, **data):
        r = self.c.post(URL, data, format='json')
        return r

    def ok(self, **data):
        r = self.post(**data)
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def test_build_a_campus_and_place_beds(self):
        d = self.ok(action='building', code='blk a', name='Main Tower', type='Main Clinical Hospital Tower', total_floors=4, central_oxygen=True)
        b = d['buildings'][0]
        self.assertEqual((b['code'], b['central_oxygen']), ('BLK-A', True))
        d = self.ok(action='floor', building_id=b['id'], code='F2', level=2, label='Second floor', wing='East')
        f = d['buildings'][0]['floors'][0]
        d = self.ok(action='ward', floor_id=f['id'], code='W4B', name='Ward 4B', type='General Ward', planned_beds=6)
        w = d['buildings'][0]['floors'][0]['wards'][0]
        d = self.ok(action='room', number='412', type='Private Inpatient Room', capacity=2, ward_id=w['id'])
        room_id = d['buildings'][0]['floors'][0]['wards'][0]['rooms'][0]['id']
        d = self.ok(action='add-beds', ward_id=w['id'], count=3)
        d = self.ok(action='add-beds', ward_id=w['id'], count=2, room_id=room_id)
        w = d['buildings'][0]['floors'][0]['wards'][0]
        self.assertEqual(w['beds']['total'], 5)
        self.assertEqual(sorted(w['bed_numbers']), ['412-B01', '412-B02', 'W4B-B01', 'W4B-B02', 'W4B-B03'])   # beds in a room carry its number
        self.assertEqual(d['buildings'][0]['beds']['total'], 5)
        self.assertEqual(Room.objects.get(room_number='412').floor.code, 'F2')        # a room in a ward is on the ward's floor
        self.assertTrue(AuditLog.objects.filter(action='CAMPUS_BEDS_ADDED').exists())
        self.assertIn('Admitting a patient to a bed', d['waits_for_ipd'])
        # an existing bed with no place is listed, and can be placed
        loose = Bed.objects.create(bed_number='OLD-1')
        self.assertIn('OLD-1', [x['number'] for x in self.c.get(URL).json()['unplaced_beds']])
        self.ok(action='place-bed', bed_id=str(loose.id), ward_id=w['id'])
        self.assertNotIn('OLD-1', [x['number'] for x in self.c.get(URL).json()['unplaced_beds']])

    def test_rules(self):
        self.assertEqual(self.post(action='building', code='A', name='x').status_code, 400)         # name too short
        b = self.ok(action='building', code='A', name='Annexe', type='Other')['buildings'][0]
        self.assertEqual(self.post(action='building', code='A', name='Again', type='Other').status_code, 400)     # unique code
        f = self.ok(action='floor', building_id=b['id'], code='F0', level=0)['buildings'][0]['floors'][0]
        w = self.ok(action='ward', floor_id=f['id'], code='ICU1', name='ICU', type='ICU Ward', planned_beds=2)['buildings'][0]['floors'][0]['wards'][0]
        self.ok(action='add-beds', ward_id=w['id'], count=1)
        bed = Bed.objects.get(bed_number='ICU1-B01')
        bed.status = BedStatus.OCCUPIED
        bed.save()
        self.assertEqual(self.post(action='deactivate', kind='ward', id=w['id'], reason='Renovation').status_code, 400)   # patient in a bed
        self.assertEqual(self.post(action='deactivate', kind='building', id=b['id'], reason='Renovation').status_code, 400)  # active floors
        self.assertEqual(self.post(action='place-bed', bed_id=str(bed.id)).status_code, 400)                                # occupied: not moved
        c = APIClient()
        c.force_authenticate(self.nurse)
        self.assertEqual(c.get(URL).status_code, 403)

    def test_copy_from_the_browser_screen_brings_structure_only(self):
        browser = [{'code': 'BLD2', 'name': 'Diagnostic Pavilion', 'buildingType': 'Diagnostic & Oncology Pavilion', 'totalFloorsCount': 2,
                    'floors': [{'code': 'FL-0', 'floorNumber': 'Ground', 'wing': 'North',
                                'wards': [{'code': 'BLD2-F0-W1', 'name': 'Day Ward', 'wardType': 'General Ward',
                                           'beds': [{'bedNumber': 'X1', 'inpatientDetails': {'patientName': 'Not copied'}}, {'bedNumber': 'X2'}]}],
                                'rooms': [{'roomNumber': 'CT 1', 'roomType': 'Procedure Room', 'capacity': 1}]}]}]
        d = self.ok(action='import', buildings=browser)
        self.assertEqual(d['imported'], {'buildings': 1, 'floors': 1, 'wards': 1, 'rooms': 1, 'skipped': 0})
        ward = d['buildings'][0]['floors'][0]['wards'][0]
        self.assertEqual((ward['code'], ward['planned_beds'], ward['beds']['total']), ('BLD2-F0-W1', 2, 0))   # no patient beds copied
        self.assertEqual(self.ok(action='import', buildings=browser)['imported']['wards'], 0)                  # a second copy adds nothing

    def test_planned_beds_limit_and_removing_a_bed(self):
        """Decisions 10 Nov 2026: beds never go past the ward's plan; only a free bed that was never used can be removed."""
        b = self.ok(action='building', code='LIM', name='Limit Block', type='Other')['buildings'][0]
        f = self.ok(action='floor', building_id=b['id'], code='F1', level=1)['buildings'][0]['floors'][0]
        w = self.ok(action='ward', floor_id=f['id'], code='GEN-F1', name='General Ward', type='General Ward', planned_beds=4)['buildings'][0]['floors'][0]['wards'][0]
        self.ok(action='add-beds', ward_id=w['id'], count=4)
        r = self.post(action='add-beds', ward_id=w['id'], count=1)
        self.assertEqual(r.status_code, 400)
        self.assertIn('planned for 4 beds and has 4', r.json()['error'])
        self.assertEqual(self.post(action='ward', id=w['id'], planned_beds=3).status_code, 400)        # plan below the beds there
        self.ok(action='ward', id=w['id'], planned_beds=5)
        self.ok(action='add-beds', ward_id=w['id'], count=1)
        free, used = Bed.objects.get(bed_number='GEN-F1-B05'), Bed.objects.get(bed_number='GEN-F1-B01')
        used.status = BedStatus.DIRTY_CLEANING   # someone lay in it
        used.save()
        self.assertEqual(self.post(action='remove-bed', bed_id=str(used.id), reason='Added by mistake').status_code, 400)
        self.assertEqual(self.post(action='remove-bed', bed_id=str(free.id), reason='x').status_code, 400)   # reason needed
        d = self.ok(action='remove-bed', bed_id=str(free.id), reason='Added by mistake')
        self.assertEqual(d['buildings'][0]['floors'][0]['wards'][0]['beds']['total'], 4)
        self.assertTrue(AuditLog.objects.filter(action='CAMPUS_BED_REMOVED').exists())

    def test_building_wizard_makes_floors_wards_rooms_and_beds(self):
        d = self.ok(action='provision', code='BLD9', name='Surgical Block', type='Surgical & Inpatient Block', floors=[
            {'level': -1, 'label': 'Basement', 'wards': []},
            {'level': 0, 'label': 'Ground floor', 'wing': 'East', 'wards': [{'name': 'General Ward A', 'type': 'General Ward', 'rooms': 2, 'beds': 5}]},
            {'level': 1, 'label': 'First floor', 'wards': [{'name': 'Surgical ICU', 'type': 'Surgical ICU (SICU)', 'rooms': 0, 'beds': 3,
                                                            'nurse_in_charge': 'Sister Rao'}]},
        ])
        self.assertEqual(d['provisioned'], {'floors': 3, 'wards': 2, 'rooms': 2, 'beds': 8})
        b = d['buildings'][0]
        self.assertEqual((b['total_floors'], b['basements'], b['beds']['total']), (2, 1, 8))   # counted, not typed
        gen = b['floors'][1]['wards'][0]
        self.assertEqual((gen['code'], gen['planned_beds'], [r['number'] for r in gen['rooms']]), ('BLD9-F0-W1', 5, ['BLD9-F0-W1-R1', 'BLD9-F0-W1-R2']))
        self.assertEqual(sorted(gen['bed_numbers']), ['BLD9-F0-W1-R1-B01', 'BLD9-F0-W1-R1-B02', 'BLD9-F0-W1-R1-B03', 'BLD9-F0-W1-R2-B01', 'BLD9-F0-W1-R2-B02'])
        icu = Bed.objects.filter(ward__code='BLD9-F1-W1')
        self.assertEqual({(x.bed_type, x.tariff_code) for x in icu}, {('ICU_VENTILATOR', 'BED-ICU-01')})   # bed type from the ward type
        self.assertEqual(self.post(action='add-beds', ward_id=b['floors'][2]['wards'][0]['id'], count=1).status_code, 400)  # at plan
        # all or nothing: a bad ward leaves no building behind
        self.assertEqual(self.post(action='provision', code='BLD10', name='Half Block', floors=[{'level': 0, 'wards': [{'name': 'X', 'type': 'Nope', 'beds': 1}]}]).status_code, 400)
        self.assertFalse(any(x['code'] == 'BLD10' for x in self.c.get(URL).json()['buildings']))
        # a ward added later to an existing floor gets its rooms and beds the same way
        floor = d['buildings'][0]['floors'][1]
        d = self.ok(action='ward-setup', floor_id=floor['id'], name='Day Care', type='Day Care', rooms=0, beds=2)
        day = [w for w in d['buildings'][0]['floors'][1]['wards'] if w['name'] == 'Day Care'][0]
        self.assertEqual((day['code'], day['planned_beds'], day['bed_type'], day['beds']['total']), ('BLD9-F0-W2', 2, 'DAYCARE_CHAIR', 2))

    def test_bed_master_add_bed_keeps_to_the_plan(self):
        """The Bed Asset Master's Add bed (POST /organization/beds) follows the same planned-beds rule."""
        b = self.ok(action='building', code='BM', name='Bed Master Block', type='Other')['buildings'][0]
        f = self.ok(action='floor', building_id=b['id'], code='F1', level=1)['buildings'][0]['floors'][0]
        w = self.ok(action='ward', floor_id=f['id'], code='BM-W1', name='Ward One', type='General Ward', planned_beds=1)['buildings'][0]['floors'][0]['wards'][0]
        self.assertEqual(self.c.post('/api/v1/organization/beds', {'bedNumber': 'BM-1', 'wardId': w['id']}, format='json').status_code, 201)
        r = self.c.post('/api/v1/organization/beds', {'bedNumber': 'BM-2', 'wardId': w['id']}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('planned for 1 beds and has 1', r.json()['error'])

    def test_hospital_admin_builds_beds_but_does_not_run_them(self):
        """Bed-management Phase 1 (10 Nov 2026): status and equipment belong to the ward team; prices come from Billing."""
        from decimal import Decimal
        from apps.billing.models import TariffMaster
        TariffMaster.objects.create(code='BED-ICU-01', name='ICU bed-day', base_price=Decimal('9500.00'))
        b = self.ok(action='building', code='OPS', name='Ops Block', type='Other')['buildings'][0]
        f = self.ok(action='floor', building_id=b['id'], code='F1', level=1)['buildings'][0]['floors'][0]
        w = self.ok(action='ward', floor_id=f['id'], code='OPS-ICU', name='ICU', type='ICU Ward', planned_beds=2)['buildings'][0]['floors'][0]['wards'][0]
        r = self.c.post('/api/v1/organization/beds', {'bedNumber': 'OPS-1', 'wardId': w['id'], 'bedType': 'ICU_VENTILATOR',
                                                      'dailyTariff': 150, 'status': 'OCCUPIED', 'hasVentilator': True}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        bed = Bed.objects.get(bed_number='OPS-1')
        self.assertEqual((bed.status, bed.daily_tariff, bed.tariff_code, bed.has_ventilator), (BedStatus.AVAILABLE, Decimal('9500.00'), 'BED-ICU-01', False))
        url = f'/api/v1/ipd/bed-status/{bed.id}'
        down = {'action': 'maintenance-on', 'reason': 'Broken side rail'}
        self.assertEqual(self.c.post(url, down, format='json').status_code, 403)       # Hospital Admin: no
        self.assertEqual(self.c.post(url, {'action': 'equipment', 'equipment': {'ventilator': True}}, format='json').status_code, 403)
        self.assertEqual(self.c.patch(f'/api/v1/organization/beds/{bed.id}/status', {'status': 'MAINTENANCE'}, format='json').status_code, 403)
        wm_user, wm = mk('wm', RoleType.WARD_MANAGER), APIClient()
        wm.force_authenticate(wm_user)
        self.assertEqual(wm.post(url, down, format='json').status_code, 403)   # not their ward yet
        from apps.ipd.models import WardManagerAssignment
        WardManagerAssignment.objects.create(ward_id=w['id'], user=wm_user, assigned_by=self.ha)
        self.assertEqual(wm.post(url, {**down, 'dailyTariff': 1}, format='json').status_code, 200)   # their ward: yes
        bed.refresh_from_db()
        self.assertEqual((bed.status, bed.daily_tariff), (BedStatus.MAINTENANCE, Decimal('9500.00')))           # price not typed here
        self.assertEqual(self.c.get(URL).json()['options']['bed_prices'].get('ICU_VENTILATOR'), 9500.0)

    def test_a_plain_icu_bed_is_a_bed_type_of_its_own(self):
        """Split (14 Dec 2026): Campus offers a plain ICU bed (BED-ICU-02); ICU wards still default to ventilator beds."""
        self.assertIn('ICU', self.c.get(URL).json()['options']['bed_types'])
        b = self.ok(action='building', code='ICB', name='ICU Block', type='Other')['buildings'][0]
        f = self.ok(action='floor', building_id=b['id'], code='F1', level=1)['buildings'][0]['floors'][0]
        w = self.ok(action='ward', floor_id=f['id'], code='ICB-ICU', name='ICU', type='ICU Ward', planned_beds=3)['buildings'][0]['floors'][0]['wards'][0]
        self.ok(action='add-beds', ward_id=w['id'], count=1)
        self.ok(action='add-beds', ward_id=w['id'], count=1, bed_type='ICU')
        r = self.c.post('/api/v1/organization/beds', {'bedNumber': 'ICB-X', 'wardId': w['id'], 'bedType': 'ICU'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        beds = Bed.objects.filter(ward_id=w['id'])
        self.assertEqual(sorted((x.bed_type, x.tariff_code) for x in beds),
                         [('ICU', 'BED-ICU-02'), ('ICU', 'BED-ICU-02'), ('ICU_VENTILATOR', 'BED-ICU-01')])

    def test_new_vip_ccu_and_picu_wards_get_their_own_bed_types(self):
        """New bed types (14 Dec 2026): a new VIP, CCU or PICU ward's beds default to their own type and price line."""
        self.assertTrue({'VIP_SUITE', 'CCU', 'PICU'} <= set(self.c.get(URL).json()['options']['bed_types']))
        self.ok(action='provision', code='NB', name='New Block', type='Other', floors=[{'level': 1, 'label': 'First floor', 'wards': [
            {'name': 'VIP', 'type': 'VIP Suite Ward', 'rooms': 0, 'beds': 1},
            {'name': 'CCU', 'type': 'Coronary Care Unit (CCU)', 'rooms': 0, 'beds': 1},
            {'name': 'PICU', 'type': 'Pediatric ICU (PICU)', 'rooms': 0, 'beds': 1}]}])
        got = {x.ward.name: (x.bed_type, x.tariff_code) for x in Bed.objects.filter(ward__code__startswith='NB-')}
        self.assertEqual(got, {'VIP': ('VIP_SUITE', 'BED-VIP-01'), 'CCU': ('CCU', 'BED-CCU-01'), 'PICU': ('PICU', 'BED-PICU-01')})

    def test_a_room_is_edited_later(self):
        """A room made before its department exists gets the department later; an older room keeps its type; a doctor
        seated in the room is freed when the room moves to another department (11 Nov 2026)."""
        from apps.accounts.models import DoctorProfile
        from apps.organization.models import Department
        b = self.ok(action='building', code='RM', name='Room Block', type='Other')['buildings'][0]
        f = self.ok(action='floor', building_id=b['id'], code='F0', level=0)['buildings'][0]['floors'][0]
        self.ok(action='room', number='GYN-1', type='Consultation Room', capacity=2, floor_id=f['id'])
        room = Room.objects.get(room_number='GYN-1')
        self.assertIsNone(room.department_id)
        gyn = Department.objects.create(code='GYN', name='Gynaecology')
        d = self.ok(action='room', id=str(room.id), type='Consultation Room', capacity=3, department='GYN')
        row = d['buildings'][0]['floors'][0]['rooms'][0]
        self.assertEqual((row['department'], row['capacity']), ('GYN', 3))
        room.refresh_from_db()
        room.room_type, room.doctor = 'ICU', DoctorProfile.objects.create(user=mk('drg', RoleType.DOCTOR), license_number='G-1')
        room.save()
        self.ok(action='room', id=str(room.id), type='ICU', capacity=4, department='GYN')     # old type kept, doctor stays
        room.refresh_from_db()
        self.assertEqual((room.room_type, room.max_occupancy, room.doctor_id is not None), ('ICU', 4, True))
        Department.objects.create(code='ORTHO2', name='Ortho Two')
        self.ok(action='room', id=str(room.id), type='ICU', capacity=4, department='ORTHO2')
        room.refresh_from_db()
        self.assertIsNone(room.doctor_id)                                                     # another department: freed
        self.assertEqual(self.post(action='room', id=str(room.id), type='Bogus', capacity=4).status_code, 400)
        self.assertEqual(gyn.code, 'GYN')
