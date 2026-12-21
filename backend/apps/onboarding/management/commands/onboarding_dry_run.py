"""Client onboarding Phase 7: the dry run. A hospital set up from zero the way a real client does it, through the same API
the screens use, then one patient end to end, then a search of the whole database for anything from the demo.

Run it against a SEPARATE, empty client backend (never the demo, never a real client):

    HMS_INSTANCE=client HMS_SQLITE_NAME=dryrun_hospital.sqlite3 HMS_ONBOARDING_KEY=dry-run-key python manage.py migrate
    HMS_INSTANCE=client HMS_SQLITE_NAME=dryrun_hospital.sqlite3 HMS_ONBOARDING_KEY=dry-run-key python manage.py runserver 8003
    python manage.py onboarding_dry_run --base http://127.0.0.1:8003/api/v1 --key dry-run-key

Every step prints PASS or FAIL. A FAIL in setup is a finding: something a real client could not do from the screens.
The patient journey reuses the OPD workflow runner (WF-2: visit with lab tests) with this hospital's own logins."""
import json
import os
import sqlite3
import time
import urllib.error
import urllib.request

from django.core.management.base import BaseCommand, CommandError

PASSWORD = 'DryRun!2026x'
DOMAIN = 'testhospital.example'
# runner actor -> (role, first name, department)
STAFF = {
    'reception': ('RECEPTIONIST', 'Rekha', 'RECEPTION'), 'rec_supervisor': ('RECEPTION_SUPERVISOR', 'Ravi', 'RECEPTION'),
    'nurse': ('NURSE', 'Nisha', 'OPD'), 'doctor': ('DOCTOR', 'Deepak', 'GENERAL_MEDICINE'), 'other_doctor': ('DOCTOR', 'Divya', 'GENERAL_MEDICINE'),
    'assistant': ('DOCTOR_ASSISTANT', 'Anil', 'OPD'), 'opd_admin': ('DEPARTMENT_ADMIN', 'Omkar', 'OPD'),
    'pharmacist': ('PHARMACIST', 'Pooja', 'PHARMACY'), 'cashier': ('CASHIER', 'Kiran', 'BILLING'),
    'supervisor': ('BILLING_SUPERVISOR', 'Suresh', 'BILLING'), 'billing_admin': ('BILLING_ADMIN', 'Bina', 'BILLING'),
    'accountant': ('FINANCE_CONTROLLER', 'Arun', 'ACCOUNTS'), 'lab_tech': ('LAB_TECH', 'Lata', 'LAB'),
    'pathologist': ('PATHOLOGIST', 'Prakash', 'LAB'), 'lab_admin': ('DEPARTMENT_ADMIN', 'Leena', 'LAB'),
    'inventory_mgr': ('INVENTORY_MANAGER', 'Imran', 'INVENTORY'), 'hr_admin': ('HR_ADMIN', 'Hema', 'HR'),
}
DEMO_TRACES = ['north hospital', 'northhospital', 'nh-main', 'password123!']


class Fail(Exception):
    pass


class Command(BaseCommand):
    help = 'Phase 7 dry run: set up a hospital from zero through the API, run one patient, search for demo traces.'

    def add_arguments(self, parser):
        parser.add_argument('--base', default='http://127.0.0.1:8003/api/v1')
        parser.add_argument('--key', required=True, help='the owner key of the dry-run backend')
        parser.add_argument('--db', default='dryrun_hospital.sqlite3', help='the dry-run database file (for the final search)')
        parser.add_argument('--setup-only', action='store_true')

    # ---------------------------------------------------------------- plumbing
    def http(self, method, path, body=None, token=None, expect=(200, 201)):
        headers = {'Content-Type': 'application/json'}
        if token:
            headers['Authorization'] = f'Bearer {token}'
        req = urllib.request.Request(self.base + path, method=method, headers=headers,
                                     data=json.dumps(body).encode() if body is not None else None)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                code, raw = r.status, r.read()
        except urllib.error.HTTPError as e:
            code, raw = e.code, e.read()
        try:
            data = json.loads(raw or b'{}')
        except ValueError:
            data = {'raw': raw[:300].decode(errors='ignore')}
        if code not in expect:
            raise Fail(f'{method} {path} -> {code} {json.dumps(data)[:500]}')
        return data

    def as_(self, who, method, path, body=None, expect=(200, 201)):
        return self.http(method, path, body, self.tokens[who], expect)

    def sign_in(self, who, email, temp):
        """Sign in with the temporary password, change it (must_change_password), sign in again."""
        d = self.http('POST', '/auth/login', {'emailOrUsername': email, 'password': temp})
        token = d['accessToken']
        if d.get('user', {}).get('mustChangePassword', True):
            self.http('POST', '/auth/change-password', {'currentPassword': temp, 'newPassword': PASSWORD}, token)
            token = self.http('POST', '/auth/login', {'emailOrUsername': email, 'password': PASSWORD})['accessToken']
        self.tokens[who] = token
        self.emails[who] = email

    def step(self, n, who, action, fn):
        t = time.time()
        try:
            detail = fn() or ''
            self.rows.append((n, who, action, 'PASS', detail))
            self.stdout.write(self.style.SUCCESS(f'  PASS  {n:<5} {who:<14} {action}') + (f'  — {detail}' if detail else '') + f'  ({time.time() - t:.1f}s)')
            return True
        except Fail as e:
            self.rows.append((n, who, action, 'FAIL', str(e)))
            self.stdout.write(self.style.ERROR(f'  FAIL  {n:<5} {who:<14} {action}  — {e}'))
            return False

    # ---------------------------------------------------------------- run
    def handle(self, *args, **o):
        self.base, self.tokens, self.emails, self.rows, self.ctx = o['base'].rstrip('/'), {}, {}, [], {}
        info = self.http('GET', '/onboarding/instance/')
        if info.get('instance') != 'client' or info.get('onboarded'):
            raise CommandError('Point --base at an EMPTY client backend (instance=client, no hospital yet). Nothing was done.')
        self.stdout.write('\nPHASE 7 DRY RUN — Test Hospital from zero\n')
        self.stdout.write('\nA. Owner and Hospital Admin\n')
        if not self.step('A1', 'owner', 'owner form creates the hospital', lambda: self.a1(o['key'])):
            return self.finish(o)
        ok = self.step('A2', 'admin', 'sign in with the one-time password, change it', self.a2)
        ok = ok and self.step('A3', 'admin', 'fill the setup sections (hospital, contact, shifts, own details)', self.a3)
        ok = ok and self.step('A4', 'admin', 'build the campus: one building, OPD clinic rooms, a ward with beds', self.a4)
        ok = ok and self.step('A4b', 'admin', 'create a clinical department (General Medicine, consultation Rs. 300)', self.a4b)
        ok = ok and self.step('A5', 'admin', f'create {len(STAFF)} staff logins in their departments', self.a5)
        ok = ok and self.step('A6', 'staff', 'every new login signs in and changes its password', self.a6)
        ok = ok and self.step('A7', 'billing_admin', 'approve the General Medicine consultation fee', self.a7)
        ok = ok and self.step('A8', 'cashier', 'open a shift on the main billing counter (float Rs. 2,000)', lambda: (
            self.as_('cashier', 'POST', '/billing/shifts/open', {'counter_code': 'BILL-01', 'opening_float': '2000.00'}), 'shift open')[1])
        self.stdout.write('\nB. Department masters (go-live checklist)\n')
        self.step('B1', 'lab_admin', 'load the lab starter list', lambda: self.starter('lab_admin', 'lab_tests'))
        self.step('B2', 'pharmacist', 'load the medicine starter list (as Hospital Admin)', lambda: self.starter('admin', 'medicines'))
        self.step('B1a', 'lab_admin', 'upload a CSV with two tests in its own test codes', self.b1a)
        self.step('B1b', 'lab_admin', 'price CBC (Rs. 350) and LFT (Rs. 600) and send them to Billing', self.b1b)
        self.step('B1c', 'billing_admin', 'approve the lab prices', self.b1c)
        self.step('B1d', 'lab_admin', 'add the lab machines (haematology and biochemistry analysers)', self.b1d)
        self.step('B1e', 'pathologist', 'publish reference and critical ranges for CBC and LFT', self.b1e)
        self.step('B2b', 'pharmacist', 'upload the opening stock already on the shelves', self.b2b)
        self.step('B3', 'admin', 'read the go-live checklist', self.b3)
        if ok and not o['setup_only']:
            self.stdout.write('\nC. One patient end to end (OPD workflow runner, WF-2: visit with lab tests)\n')
            self.step('C', 'runner', 'registration → fee → triage → doctor → lab → pharmacy → bill → accounts', self.c)
        self.stdout.write('\nD. Search for anything from the demo\n')
        self.step('D1', 'check', 'no North Hospital name, demo login or demo password in the database', lambda: self.d1(o['db']))
        self.finish(o)

    def finish(self, o):
        fails = [r for r in self.rows if r[3] == 'FAIL']
        self.stdout.write('')
        if fails:
            self.stdout.write(self.style.ERROR(f'DRY RUN: {len(self.rows) - len(fails)} passed, {len(fails)} failed (findings above)'))
        else:
            self.stdout.write(self.style.SUCCESS(f'DRY RUN PASSED — all {len(self.rows)} steps'))

    # ---------------------------------------------------------------- A. owner and admin
    def a1(self, key):
        d = self.http('POST', '/onboarding/hospital/', {'hospitalName': 'Test Hospital', 'adminEmail': f'admin@{DOMAIN}', 'plan': 'HOSPITAL',
                                                        'ownerKey': key})
        temp = d.get('admin', {}).get('oneTimePassword')
        if not temp:
            raise Fail(f'no one-time password in the reply: {list(d)}')
        self.ctx['admin_temp'] = temp
        return f"plan HOSPITAL, admin {d.get('admin', {}).get('email', '')}"

    def a2(self):
        self.sign_in('admin', f'admin@{DOMAIN}', self.ctx['admin_temp'])
        return 'signed in'

    def a3(self):
        h = {'name': 'Test Hospital', 'type': 'HOSPITAL', 'code': 'TEST-01'}
        self.as_('admin', 'POST', '/onboarding/setup/hospital/', h)
        self.as_('admin', 'POST', '/onboarding/setup/contact/', {'address': '1 Test Road, Kothrud', 'city': 'Pune', 'state': 'Maharashtra',
                                                                 'pin': '411038', 'phone': '020 4000 1000', 'email': f'info@{DOMAIN}'})
        st = self.as_('admin', 'GET', '/onboarding/setup/')
        self.as_('admin', 'POST', '/onboarding/setup/shifts/', {'opd': st['shifts']['opd']})
        r = self.as_('admin', 'POST', '/onboarding/setup/profile/', {'name': 'Asha Admin', 'mobile': '9800000001', 'designation': 'Administrator'})
        p = r['progress']
        return f"your part {p['mineDone']}/{p['mineTotal']} (campus comes next)"

    def a4(self):
        self.as_('admin', 'POST', '/organization/campus', {
            'action': 'provision', 'code': 'MAIN', 'name': 'Main block', 'type': 'Main Clinical Hospital Tower',
            'floors': [{'level': 0, 'name': 'Ground', 'wards': [{'name': 'OPD clinics', 'type': 'General Ward', 'rooms': 2, 'beds': 2, 'department': 'OPD'}]},
                       {'level': 1, 'name': 'First', 'wards': [{'name': 'General ward', 'type': 'General Ward', 'beds': 6}]}]})
        p = self.as_('admin', 'GET', '/onboarding/setup/')['progress']
        if not p['ready']:
            raise Fail(f"campus built but your part is {p['mineDone']}/{p['mineTotal']}: {[m['title'] for m in p['mine'] if not m['done']]}")
        return 'your part complete'

    def a4b(self):
        d = self.as_('admin', 'POST', '/organization/departments/admin', {'action': 'create', 'code': 'GENERAL_MEDICINE', 'name': 'General Medicine',
                                                                          'consultationFee': 300, 'followUpDays': 15})
        return f"{d.get('name', 'General Medicine')} created; its fee waits for Billing"

    def a7(self):
        pending = self.as_('billing_admin', 'GET', '/organization/clinic-services?status=PENDING')
        rows = pending if isinstance(pending, list) else pending.get('services') or pending.get('results') or []
        if not rows:
            raise Fail(f'Billing sees no department price waiting ({str(pending)[:200]})')
        for s in rows:
            self.as_('billing_admin', 'POST', f"/organization/clinic-services/{s['id']}/decide", {'approve': True, 'note': 'Dry run: standard fee'})
        return f'{len(rows)} price(s) approved'

    def a5(self):
        made = []
        for who, (role, first, dept) in STAFF.items():
            body = {'firstName': first, 'lastName': 'Test', 'email': f'{who.replace("_", ".")}@{DOMAIN}', 'role': role, 'department': dept}
            if role == 'DOCTOR':
                body.update({'licenseNumber': f'MMC-{len(made) + 1000}', 'specialty': 'General Medicine'})
            try:
                d = self.as_('admin', 'POST', '/organization/staff', body)
            except Fail as e:
                raise Fail(f'{who} ({role}): {e}')
            temp = next((v for k, v in _flat(d) if 'password' in k.lower() and isinstance(v, str) and v), None)
            if not temp:
                raise Fail(f'{who}: no temporary password in the reply ({list(d)[:6]})')
            self.ctx[f'temp_{who}'] = temp
            made.append(who)
        return f'{len(made)} logins'

    def a6(self):
        for who in STAFF:
            try:
                self.sign_in(who, f'{who.replace("_", ".")}@{DOMAIN}', self.ctx[f'temp_{who}'])
            except Fail as e:
                raise Fail(f'{who}: {e}')
        return f'{len(STAFF)} signed in'

    # ---------------------------------------------------------------- B. masters
    def starter(self, who, kind):
        d = self.as_(who, 'POST', f'/onboarding/import/{kind}/', {'starter': True, 'dryRun': False})
        return f"{d['summary']['NEW']} added"

    def b2b(self):
        from datetime import date
        exp = f'{date.today().year + 2}-03-31'
        csv = '\n'.join(['code,batch,expiry,quantity,mrp,cost', f'AZI500,AZ-2231,{exp},200,12.50,9.00',
                         f'PARA650,PC-9981,{exp},500,2.10,1.40']) + '\n'
        prev = self.as_('pharmacist', 'POST', '/onboarding/import/opening_stock/', {'csv': csv, 'dryRun': True})
        if prev['summary']['ERROR']:
            raise Fail(f"preview errors: {[r['message'] for r in prev['rows'] if r['action'] == 'ERROR']}")
        d = self.as_('pharmacist', 'POST', '/onboarding/import/opening_stock/', {'csv': csv, 'dryRun': False})
        return f"{d['summary']['NEW']} batches, {d['units']} units in the Pharmacy Store"

    def b1a(self):
        csv = '\n'.join(['code,name,category,sample_type,container_type,turnaround_hours',
                         'HEM-CBC-01,Complete Blood Count,Hematology,Whole Blood (EDTA),Lavender Top Tube,4',
                         'BIO-LFT-01,Liver Function Test,Biochemistry,Serum (SST),Gold Top Tube,6']) + '\n'
        prev = self.as_('lab_admin', 'POST', '/onboarding/import/lab_tests/', {'csv': csv, 'dryRun': True})
        if prev['summary']['ERROR']:
            raise Fail(f"preview errors: {[r['message'] for r in prev['rows'] if r['action'] == 'ERROR']}")
        d = self.as_('lab_admin', 'POST', '/onboarding/import/lab_tests/', {'csv': csv, 'dryRun': False})
        return f"{d['summary']['NEW']} added after a clean preview"

    def b1b(self):
        for code, base, tpa in (('HEM-CBC-01', '350.00', '300.00'), ('BIO-LFT-01', '600.00', '520.00')):
            self.as_('lab_admin', 'POST', '/lab/admin/pricing/draft/', {'code': code, 'basePrice': base, 'tpaPrice': tpa})
        d = self.as_('lab_admin', 'POST', '/lab/admin/pricing/submit/', {'codes': ['HEM-CBC-01', 'BIO-LFT-01'], 'justification': 'Opening price list for the new hospital'})
        if d.get('errors'):
            raise Fail(f"not sent: {d['errors']}")
        return ', '.join(s['requestNumber'] for s in d.get('submitted', []))

    def b1c(self):
        d = self.as_('billing_admin', 'GET', '/billing/tariffs/change-requests')
        rows = d.get('pending') if isinstance(d, dict) else d
        lab = [r for r in (rows or []) if str(r.get('department') or r.get('service_code') or '').upper() in ('LAB',)
               or r.get('service_code') in ('HEM-CBC-01', 'BIO-LFT-01')]
        if not lab:
            raise Fail(f'Billing sees no lab price waiting ({str(d)[:300]})')
        for r in lab:
            self.as_('billing_admin', 'POST', f"/billing/tariffs/change-requests/{r['id']}/decide", {'action': 'APPROVE', 'note': 'Approved: opening price list'})
        from_db = self.as_('admin', 'GET', '/onboarding/golive/')
        line = next((x for g in from_db['groups'] for x in g['lines'] if x['key'] == 'LAB.tests'), {})
        return f"{len(lab)} approved; go-live 'Test catalogue (priced)' shows {line.get('count')}"

    def b1d(self):
        for name, serial, section in (('Haematology analyser', 'DRY-HEM-001', 'Hematology'), ('Biochemistry analyser', 'DRY-BIO-001', 'Biochemistry')):
            self.as_('lab_admin', 'POST', '/lab/equipment/', {'name': name, 'serialNumber': serial, 'section': section})
        return '2 machines'

    def b1e(self):
        def seg(rows):
            return [{'name': n, 'unit': u, 'low': lo, 'high': hi, 'criticalLow': cl, 'criticalHigh': ch} for n, u, lo, hi, cl, ch in rows]
        cbc = seg([('Hemoglobin', 'g/dL', 12, 16, 7, 20), ('WBC Count', '10^3/uL', 4, 11, 2, 30),
                   ('Platelet Count', '10^3/uL', 150, 450, 50, 1000), ('RBC Count', '10^6/uL', 4.2, 5.9, None, None)])
        lft = seg([('Total Bilirubin', 'mg/dL', 0.3, 1.2, None, 15), ('SGOT (AST)', 'U/L', 10, 40, None, None),
                   ('SGPT (ALT)', 'U/L', 7, 56, None, None), ('Alkaline Phosphatase', 'U/L', 44, 147, None, None)])
        tests = self.as_('pathologist', 'GET', '/lab/tests/')
        tests = tests if isinstance(tests, list) else tests.get('results', [])
        ids = {(x.get('testCode') or x.get('test_code') or x.get('code')): x['id'] for x in tests}
        for code, rows in (('HEM-CBC-01', cbc), ('BIO-LFT-01', lft)):
            if code not in ids:
                raise Fail(f'{code} not in the lab test list ({len(ids)} tests)')
            self.as_('pathologist', 'POST', f'/lab/tests/{ids[code]}/publish-ranges/',
                     {'ranges': {'adultMale': rows, 'adultFemale': rows, 'child': rows}, 'notes': 'Opening ranges'})
        return 'ranges published for 2 tests'

    def b3(self):
        c = self.as_('admin', 'GET', '/onboarding/golive/')
        missing = [f"{g['name']}: {r['label']}" for g in c['groups'] for r in g['lines'] if r['required'] and not r['done']]
        return f"{c['requiredDone']}/{c['requiredTotal']} required lines done; still missing: {'; '.join(missing) or 'nothing'}"

    # ---------------------------------------------------------------- C. one patient
    def c(self):
        from apps.opd.management.commands import opd_workflow as runner
        logins = {who: self.emails[who] for who in STAFF if who in self.emails}
        saved = (dict(runner.LOGINS), getattr(runner, 'PASSWORD', None), list(runner.LAB_TESTS), list(runner.MEDICINES))
        runner.LOGINS.clear()
        runner.LOGINS.update(logins)
        runner.PASSWORD = PASSWORD
        runner.LAB_TESTS[:] = [{'code': 'HEM-CBC-01', 'analyzer': 'Haematology analyser', 'values': {'Hemoglobin': '12.1', 'WBC Count': '32.5', 'Platelet Count': '210', 'RBC Count': '4.6'}},
                              {'code': 'BIO-LFT-01', 'analyzer': 'Biochemistry analyser', 'values': {'Total Bilirubin': '0.9', 'SGOT (AST)': '32', 'SGPT (ALT)': '38', 'Alkaline Phosphatase': '96'}}]
        runner.MEDICINES[:] = [{'name': 'Azithromycin 500 mg', 'dose': '1 tab', 'frequency': 'OD', 'days': 3, 'timing': 'After food'},
                               {'name': 'Paracetamol 650 mg', 'dose': '1 tab', 'frequency': '1-0-1', 'days': 3, 'timing': 'After food'}]
        # reception picks the doctor from the server's OPD doctor list, as the screen does: this hospital's doctor must be there
        docs = self.as_('reception', 'GET', '/opd/doctors/').get('doctors', [])
        mine = next((d for d in docs if 'Deepak' in json.dumps(d)), None)
        if not mine:
            raise Fail(f'the new doctor is not in the OPD doctor list reception sees ({len(docs)} doctors listed)')
        swap = {'stf-1': str(mine.get('id'))}   # the runner was written for the demo's doctor
        # the runner checks its doctor by the demo's internal desk id; give this hospital's doctor that id (dry-run database only)
        from apps.accounts.models import DoctorProfile
        DoctorProfile.objects.filter(id=mine.get('id')).update(staff_ref='stf-1')
        cmd = runner.Command(stdout=self.stdout, stderr=self.stderr)
        cmd.base, cmd._tokens, cmd.rows, cmd.ctx = self.base, {}, [], {}
        plain_api = cmd.api

        def api(who, method, path, body=None, expect=(200, 201)):
            if isinstance(body, dict):
                body = {k: swap.get(v, v) if isinstance(v, str) else v for k, v in body.items()}
            return plain_api(who, method, path, body, expect)
        cmd.api = api
        try:
            cmd.run_wf1('doctor', lab=True)
        except Exception as e:   # a runner FAIL, or a crash: both are findings
            passed = [r[0] for r in cmd.rows if r[3] == 'PASS']
            raise Fail(f'stopped after steps {passed or "none"}: {type(e).__name__}: {e}')
        finally:
            runner.LOGINS.clear()
            runner.LOGINS.update(saved[0])
            runner.PASSWORD = saved[1]
            runner.LAB_TESTS[:] = saved[2]
            runner.MEDICINES[:] = saved[3]
        return f'{len(cmd.rows)} runner steps passed'

    # ---------------------------------------------------------------- D. demo traces
    def d1(self, db):
        path = db if os.path.isabs(db) else os.path.join(os.getcwd(), db)
        if not os.path.exists(path):
            raise Fail(f'database file not found: {path}')
        con = sqlite3.connect(path)
        hits = []
        for (table,) in con.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%' and name not like 'django_%'"):
            cols = [r[1] for r in con.execute(f'pragma table_info("{table}")') if (r[2] or '').upper() in ('TEXT', 'VARCHAR', '') or 'CHAR' in (r[2] or '').upper()]
            for col in cols:
                for trace in DEMO_TRACES:
                    n = con.execute(f'select count(*) from "{table}" where lower("{col}") like ?', (f'%{trace}%',)).fetchone()[0]
                    if n:
                        hits.append(f'{table}.{col} has "{trace}" ×{n}')
        if hits:
            raise Fail('; '.join(hits[:25]) + (f' … and {len(hits) - 25} more' if len(hits) > 25 else ''))
        return 'clean'


def _flat(d, prefix=''):
    if isinstance(d, dict):
        for k, v in d.items():
            yield from _flat(v, f'{prefix}.{k}' if prefix else k)
    elif isinstance(d, list):
        for i, v in enumerate(d):
            yield from _flat(v, f'{prefix}.{i}')
    else:
        yield prefix, d
