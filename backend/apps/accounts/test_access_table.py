"""Security item 2, task 1: the access table — who is let in to every API route.

One login per role (plus department variants, a patient and "not signed in") tries every view and method once. The
result must equal the reviewed table in access_table.json; a change anywhere (a route opened or closed) fails this test
until someone reviews it. To record a new table after a reviewed change: HMS_RECORD_ACCESS_TABLE=1.
"""
import json
import os
from pathlib import Path
from types import SimpleNamespace

from django.test import override_settings
from rest_framework.test import APITestCase

from .models import RoleType, User

TABLE = Path(__file__).with_name('access_table.json')
FINDINGS = Path(__file__).with_name('access_findings.json')


@override_settings(HMS_MULTI_HOSPITAL=False)
class AccessTableTests(APITestCase):
    databases = {'default', 'registry'}

    def test_sample_path(self):
        from .access_table import AUDIT_UUID, sample_path
        self.assertEqual(sample_path(r'^api/v1/ipd/admissions/(?P<pk>[^/.]+)/discharge/?$'),
                         f'/api/v1/ipd/admissions/{AUDIT_UUID}/discharge/')
        self.assertEqual(sample_path(r'^api/v1/hr/staff/([0-9]+)/?$'), '/api/v1/hr/staff/1/')
        # a fixed choice of words takes the first one (security audit task 5: these routes were not really tried before)
        self.assertEqual(sample_path(r'^api/v1/onboarding/requests/(?P<pk>[^/]+)/(?P<decision>approve|decline)/?$'),
                         f'/api/v1/onboarding/requests/{AUDIT_UUID}/approve/')
        self.assertEqual(sample_path(r'^api/v1/opd/results/(LAB|RADIOLOGY)/(?P<pk>[^/]+)/?$'), f'/api/v1/opd/results/LAB/{AUDIT_UUID}/')
        self.assertEqual(sample_path(r'^api/v1/ot/reports/(?P<kind>command|register)/?$'), '/api/v1/ot/reports/command/')
        self.assertEqual(sample_path(r'^api/v1/lab/orders/(?P<order_id>[^/]+)$'), f'/api/v1/lab/orders/{AUDIT_UUID}')

    def test_every_word_of_a_choice_is_tried(self):
        # final review: only the first word was tried, so e.g. staff/<pk>/reset-password was never called
        from .access_table import AUDIT_UUID, api_calls, sample_paths
        self.assertEqual(sample_paths(r'^api/v1/onboarding/requests/(?P<pk>[^/]+)/(?P<decision>approve|decline)/?$'),
                         [f'/api/v1/onboarding/requests/{AUDIT_UUID}/approve/', f'/api/v1/onboarding/requests/{AUDIT_UUID}/decline/'])
        paths = {path for _key, _method, path in api_calls()}
        self.assertIn(f'/api/v1/organization/staff/{AUDIT_UUID}/reset-password/', paths)

    def test_classify(self):
        from .access_table import classify

        def r(code, data=None):
            return SimpleNamespace(status_code=code, data=data, content=json.dumps(data or {}).encode())

        self.assertEqual(classify(r(401)), 'refused')
        self.assertEqual(classify(r(403)), 'refused')
        self.assertEqual(classify(r(403, {'error': 'Lab is not in your plan.', 'notInPlan': True})), 'refused')
        self.assertEqual(classify(r(405)), 'absent')
        self.assertEqual(classify(r(500)), 'error')
        for code in (200, 201, 204, 400, 404, 409):
            self.assertEqual(classify(r(code)), 'in', code)

    def test_personas_cover_every_role(self):
        from apps.organization.models import StaffDepartmentAssignment
        from .access_table import ROLE_DEPARTMENT, SECOND_DEPARTMENT, make_personas
        people = make_personas()
        expected = {r.value for r in RoleType} | {'ANON'} | {f'{role}@{code}' for role, code in SECOND_DEPARTMENT.items()}
        self.assertEqual(set(people), expected)
        self.assertIsNone(people['ANON'])
        for role, code in ROLE_DEPARTMENT.items():
            self.assertTrue(StaffDepartmentAssignment.objects.filter(user=people[role], department__code=code, is_active=True).exists(),
                            f'{role} has no {code} assignment')
        for role, code in SECOND_DEPARTMENT.items():
            self.assertTrue(StaffDepartmentAssignment.objects.filter(user=people[f'{role}@{code}'], department__code=code,
                                                                     is_active=True).exists(), f'{role}@{code}')

    def test_calls_are_rolled_back(self):
        from .access_table import make_personas, record
        make_personas()
        before = User.objects.count()
        record(personas=['HOSPITAL_ADMIN'], limit=40)   # a slice is enough to show nothing stays behind
        self.assertEqual(User.objects.count(), before)

    def test_access_table_matches_reviewed(self):
        from .access_table import record
        table = record()
        if os.environ.get('HMS_RECORD_ACCESS_TABLE') == '1':
            TABLE.write_text(json.dumps(table, indent=1, sort_keys=True) + '\n', encoding='utf-8')
            return
        reviewed = json.loads(TABLE.read_text(encoding='utf-8'))
        changes = []
        for key in sorted(set(table) | set(reviewed)):
            now, then = table.get(key, {}), reviewed.get(key, {})
            for kind in ('in', 'error'):
                added = sorted(set(now.get(kind, [])) - set(then.get(kind, [])))
                removed = sorted(set(then.get(kind, [])) - set(now.get(kind, [])))
                if added or removed:
                    changes.append(f'{key} [{kind}] +{added} -{removed}')
        self.assertEqual(changes, [], 'Route access changed; review it, then record a new table:\n' + '\n'.join(changes))

    def test_findings_refer_to_real_entries(self):
        """access_findings.json marks known over-broad entries (security audit report, AUD-nn); every mark must point at
        a row of the reviewed table and at personas that row really lets in (or crashes for, when kind is 'error')."""
        findings = json.loads(FINDINGS.read_text(encoding='utf-8'))
        table = json.loads(TABLE.read_text(encoding='utf-8'))
        problems = []
        for key, mark in findings.items():
            self.assertRegex(mark.get('finding', ''), r'^AUD-\d{2}$', key)
            self.assertTrue(mark.get('why'), key)
            kind = mark.get('kind', 'in')
            row = table.get(key)
            if row is None:
                problems.append(f'{key}: not in the table')
                continue
            missing = sorted(set(mark['personas']) - set(row.get(kind, [])))
            if missing or not mark['personas']:
                problems.append(f'{key}: personas not {kind} there: {missing}')
        self.assertEqual(problems, [])
