"""Step 3 OPD (9 Dec 2026): OPD setup saves carry the version the admin's screen was showing. Two admins editing the
same setup at once no longer undo each other: the second save, made on an old copy, is refused (409) with the current
version, and nothing changes. A save without a version (scripts, older screens) is taken as before."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.opd import services as opd
from apps.opd.models import OpdConfigDoc

URL = '/api/v1/opd/config/workspace/'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


def ws(capacity):
    return {'id': '1', 'config': {'isWalkInAllowed': True, 'dailyCapacity': capacity}}


class ConfigVersionTests(TestCase):
    def setUp(self):
        self.a, self.b = mk('cfg-a', RoleType.HOSPITAL_ADMIN), mk('cfg-b', RoleType.HOSPITAL_ADMIN)
        opd.save_config('workspace', ws(100), self.a)            # version 1

    def put(self, user, data, **extra):
        c = APIClient()
        c.force_authenticate(user)
        return c.put(URL, {'data': data, **extra}, format='json')

    def doc(self):
        return OpdConfigDoc.objects.get(kind='workspace')

    def test_a_save_on_the_current_version_is_taken(self):
        r = self.put(self.a, ws(120), base_version=1)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['version'], 2)
        self.assertEqual(self.doc().data['config']['dailyCapacity'], 120)

    def test_a_save_on_an_old_copy_is_refused_and_changes_nothing(self):
        self.assertEqual(self.put(self.a, ws(120), base_version=1).status_code, 200)    # admin A saves first
        r = self.put(self.b, ws(80), base_version=1)                                     # admin B still shows version 1
        self.assertEqual(r.status_code, 409, r.content)
        self.assertEqual(r.json()['version'], 2)
        self.assertIn('changed', r.json()['detail'])
        doc = self.doc()
        self.assertEqual((doc.version, doc.data['config']['dailyCapacity'], doc.updated_by), (2, 120, self.a))

    def test_a_save_without_a_version_is_taken_as_before(self):
        r = self.put(self.b, ws(90))
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()['version'], self.doc().data['config']['dailyCapacity']), (2, 90))

    def test_saving_what_the_server_already_holds_is_not_a_clash(self):
        self.assertEqual(self.put(self.a, ws(120), base_version=1).status_code, 200)
        r = self.put(self.b, ws(120), base_version=1)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['version'], 2)

    def test_the_first_save_of_a_document_uses_version_zero(self):
        c = APIClient()
        c.force_authenticate(self.a)
        r = c.put('/api/v1/opd/config/rooms/', {'data': [], 'base_version': 0}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.put(self.a, ws(130), base_version=0).status_code, 409)     # workspace is at version 1

    def test_a_version_that_is_not_a_number_is_refused(self):
        r = self.put(self.a, ws(120), base_version='abc')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertEqual(self.doc().version, 1)
