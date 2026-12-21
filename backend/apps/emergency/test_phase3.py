"""Emergency phase 3: doctor orders and order sets, verbal orders and co-sign (with overdue escalation), the nurse's
task ticks, notes, repeat vitals and the order-set editor (plan §6 phase 3 gate: chest pain → lab + ECG + drugs in
one tap)."""
from datetime import timedelta

from django.utils import timezone

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog

from .models import EdOrder, EdOrderSet, OrderStatus
from .test_phase2 import BASE, EdFlowTestCase


class EdOrdersTestCase(EdFlowTestCase):
    def setUp(self):
        super().setUp()
        self.visit = self.arrive()
        self.triage(self.visit['id'], 'VERY_URGENT')
        self.chest = EdOrderSet.objects.get(code='CHEST_PAIN')

    def order(self, user, **body):
        return self.as_(user).post(f"{BASE}/visits/{self.visit['id']}/orders/", body, format='json')


class OrderSetGateTests(EdOrdersTestCase):
    def test_chest_pain_order_set_in_one_tap(self):
        r = self.order(self.doctor, orderSetId=str(self.chest.id))
        self.assertEqual(r.status_code, 201, r.data)
        kinds = {o['kind'] for o in r.data}
        self.assertTrue({'LAB', 'PROCEDURE', 'DRUG'} <= kinds)
        self.assertIn('ECG 12-lead', [o['name'] for o in r.data])
        self.assertTrue(all(o['status'] == 'ORDERED' and not o['isVerbal'] for o in r.data))
        board = self.as_(self.nurse).get(f'{BASE}/board/').data
        tile = next(b['visit'] for b in board['beds'] if b['visit'])
        self.assertEqual(tile['tasks'], self.chest.items.count())        # tasks show on the tile
        self.assertEqual(board['counts']['tasks'], self.chest.items.count())

    def test_skip_items(self):
        skip = [str(i.id) for i in self.chest.items.filter(kind='DRUG')]
        r = self.order(self.doctor, orderSetId=str(self.chest.id), skip=skip)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertNotIn('DRUG', {o['kind'] for o in r.data})

    def test_six_starter_sets(self):
        r = self.as_(self.doctor).get(f'{BASE}/order-sets/')
        self.assertEqual({s['code'] for s in r.data},
                         {'CHEST_PAIN', 'TRAUMA', 'STROKE', 'SEPSIS', 'POISONING', 'FEVER'})


class DirectAndVerbalOrderTests(EdOrdersTestCase):
    def test_nurse_cannot_order_without_naming_doctor(self):
        r = self.order(self.nurse, kind='DRUG', name='Adrenaline 1 mg')
        self.assertEqual(r.status_code, 400)

    def test_verbal_order_recorded_and_cosigned(self):
        r = self.order(self.nurse, kind='DRUG', name='Adrenaline 1 mg', instructions='IV',
                       verbalFrom=str(self.doctor.id))
        self.assertEqual(r.status_code, 201, r.data)
        o = r.data[0]
        self.assertTrue(o['isVerbal'])
        self.assertEqual(o['doctorId'], str(self.doctor.id))
        self.assertIsNotNone(o['cosignDueAt'])
        self.assertTrue(AuditLog.objects.filter(action='ED_ORDER', details__verbal=True).exists())
        queue = self.as_(self.doctor).get(f'{BASE}/cosign-queue/').data
        self.assertEqual([q['id'] for q in queue], [o['id']])
        r = self.as_(self.doctor).post(f"{BASE}/orders/{o['id']}/cosign/")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIsNotNone(r.data['cosignedAt'])
        self.assertEqual(self.as_(self.doctor).get(f'{BASE}/cosign-queue/').data, [])
        self.assertEqual(self.as_(self.doctor).post(f"{BASE}/orders/{o['id']}/cosign/").status_code, 400)  # twice

    def test_verbal_order_set(self):
        r = self.order(self.nurse, orderSetId=str(self.chest.id), verbalFrom=str(self.doctor.id))
        self.assertEqual(r.status_code, 201, r.data)
        self.assertTrue(all(o['isVerbal'] for o in r.data))

    def test_only_giving_doctor_cosigns_until_overdue(self):
        other = User.objects.create_user(username='ed_doc2', email='d2@h.test', password='x', role=RoleType.DOCTOR)
        from .testing import assign_ed
        assign_ed(other)
        o = self.order(self.nurse, kind='DRUG', name='Atropine', verbalFrom=str(self.doctor.id)).data[0]
        self.assertEqual(self.as_(other).post(f"{BASE}/orders/{o['id']}/cosign/").status_code, 400)
        self.assertEqual(self.as_(self.in_charge).post(f"{BASE}/orders/{o['id']}/cosign/").status_code, 400)
        self.assertEqual(self.as_(self.in_charge).get(f'{BASE}/cosign-queue/').data, [])
        EdOrder.objects.filter(pk=o['id']).update(cosign_due_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.as_(self.nurse).get(f'{BASE}/board/').data['counts']['cosignOverdue'], 1)
        self.assertEqual(len(self.as_(self.in_charge).get(f'{BASE}/cosign-queue/').data), 1)   # escalated
        r = self.as_(self.in_charge).post(f"{BASE}/orders/{o['id']}/cosign/")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(AuditLog.objects.filter(action='ED_COSIGN', details__escalated=True).exists())

    def test_verbal_from_must_be_ed_doctor(self):
        outsider = User.objects.create_user(username='opd_doc', email='od@h.test', password='x', role=RoleType.DOCTOR)
        r = self.order(self.nurse, kind='DRUG', name='X', verbalFrom=str(outsider.id))
        self.assertEqual(r.status_code, 400)
        r = self.order(self.nurse, kind='DRUG', name='X', verbalFrom=str(self.nurse.id))
        self.assertEqual(r.status_code, 400)

    def test_doctor_cannot_record_verbal(self):
        self.assertEqual(self.order(self.doctor, kind='LAB', name='CBC', verbalFrom=str(self.doctor.id)).status_code, 400)

    def test_direct_order_not_in_cosign_queue(self):
        self.order(self.doctor, kind='LAB', name='CBC')
        self.assertEqual(self.as_(self.doctor).get(f'{BASE}/cosign-queue/').data, [])

    def test_reception_cannot_order(self):
        self.assertEqual(self.order(self.reception, kind='LAB', name='CBC', verbalFrom=str(self.doctor.id)).status_code, 403)


class NurseTaskTests(EdOrdersTestCase):
    def test_given_tick_and_cancel(self):
        orders = self.order(self.doctor, orderSetId=str(self.chest.id)).data
        drug = next(o for o in orders if o['kind'] == 'DRUG')
        r = self.as_(self.nurse).post(f"{BASE}/orders/{drug['id']}/done/", {'note': 'given 10:02'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['status'], 'DONE')
        self.assertEqual(self.as_(self.nurse).post(f"{BASE}/orders/{drug['id']}/done/").status_code, 400)
        lab = next(o for o in orders if o['kind'] == 'LAB')
        self.assertEqual(self.as_(self.nurse).post(f"{BASE}/orders/{lab['id']}/cancel/", {'reason': 'x'}).status_code, 400)
        self.assertEqual(self.as_(self.doctor).post(f"{BASE}/orders/{lab['id']}/cancel/").status_code, 400)  # no reason
        r = self.as_(self.doctor).post(f"{BASE}/orders/{lab['id']}/cancel/", {'reason': 'Done outside'}, format='json')
        self.assertEqual(r.data['status'], 'CANCELLED')
        tile = self.as_(self.nurse).get(f"{BASE}/visits/{self.visit['id']}/").data
        self.assertEqual(tile['tasks'], len(orders) - 2)
        self.assertEqual(EdOrder.objects.filter(status=OrderStatus.DONE).count(), 1)


class NotesVitalsTests(EdOrdersTestCase):
    def test_notes_and_vitals_on_visit(self):
        r = self.as_(self.doctor).post(f"{BASE}/visits/{self.visit['id']}/notes/",
                                       {'kind': 'ASSESSMENT', 'text': 'Central chest pain 2h'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        r = self.as_(self.nurse).post(f"{BASE}/visits/{self.visit['id']}/notes/",
                                      {'kind': 'ASSESSMENT', 'text': 'Settled'}, format='json')
        self.assertEqual(r.data['kind'], 'NURSING')                                   # nurse notes are nursing
        self.assertEqual(self.as_(self.nurse).post(f"{BASE}/visits/{self.visit['id']}/notes/", {'text': ' '}).status_code, 400)
        r = self.as_(self.nurse).post(f"{BASE}/visits/{self.visit['id']}/vitals/", {'pulse': 96, 'spo2': 97}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self.as_(self.nurse).post(f"{BASE}/visits/{self.visit['id']}/vitals/", {}).status_code, 400)
        d = self.as_(self.doctor).get(f"{BASE}/visits/{self.visit['id']}/").data
        self.assertEqual(len(d['notes']), 2)
        self.assertEqual(d['vitals'][0]['pulse'], 96)


class OrderSetEditorTests(EdOrdersTestCase):
    def test_in_charge_edits_sets(self):
        body = {'code': 'asthma', 'name': 'Asthma', 'items': [{'kind': 'DRUG', 'name': 'Salbutamol neb 5 mg'}]}
        self.assertEqual(self.as_(self.doctor).post(f'{BASE}/order-sets/', body, format='json').status_code, 403)
        r = self.as_(self.in_charge).post(f'{BASE}/order-sets/', body, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['code'], 'ASTHMA')
        bad = self.as_(self.in_charge).patch(f"{BASE}/order-sets/{r.data['id']}/", {'items': [{'kind': 'X', 'name': 'y'}]},
                                             format='json')
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(EdOrderSet.objects.get(code='ASTHMA').items.count(), 1)   # rolled back
        r = self.as_(self.in_charge).patch(f"{BASE}/order-sets/{r.data['id']}/", {'isActive': False}, format='json')
        self.assertFalse(r.data['isActive'])
        r = self.order(self.doctor, orderSetId=r.data['id'])
        self.assertEqual(r.status_code, 400)                                        # switched off
