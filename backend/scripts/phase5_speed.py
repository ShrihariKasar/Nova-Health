# Phase 5: speed. Login and the first data call of each main workspace, timed against the REAL local server (3 runs, median).
#   manage.py shell -c "exec(open(r'scripts/phase5_speed.py', encoding='utf-8').read())"
import json, statistics, time, urllib.request

BASE, PW = 'http://127.0.0.1:8000/api/v1', 'Password123!'
HOMES = [  # (who, first screen data)
    ('admin@northhospital.com', '/organization/admin-overview'), ('reception@northhospital.com', '/opd/visits/'),
    ('doctor@northhospital.com', '/opd/visits/'), ('ipd@northhospital.com', '/ipd/admissions'),
    ('ot.manager@northhospital.com', '/ot/board'), ('doctor.ed@northhospital.com', '/emergency/board/'),
    ('lab@northhospital.com', '/lab/orders'), ('radiographer@northhospital.com', '/radiology/orders/'),
    ('pharmacy@northhospital.com', '/pharmacy/completed-today/'), ('cashier@northhospital.com', '/billing/cashier/dashboard'),
    ('hr.admin@northhospital.com', '/hr/overview/'), ('ent.manager@northhospital.com', '/organization/clinics/ENT'),
    ('rajesh.kumar@northhospital.com', '/inventory/settings'),
]


def timed(req):
    t = time.perf_counter()
    with urllib.request.urlopen(req) as r:
        body = r.read()
    return (time.perf_counter() - t) * 1000, body


print('\nPHASE 5 — speed (local server, median of 3)\n')
slow = []
for email, path in HOMES:
    logins, firsts = [], []
    for _ in range(3):
        ms, body = timed(urllib.request.Request(BASE + '/auth/login/', method='POST', headers={'Content-Type': 'application/json'},
                                                data=json.dumps({'emailOrUsername': email, 'password': PW}).encode()))
        logins.append(ms)
        tok = json.loads(body)['accessToken']
        ms, body = timed(urllib.request.Request(BASE + path, headers={'Authorization': f'Bearer {tok}'}))
        firsts.append(ms)
    lo, fi = statistics.median(logins), statistics.median(firsts)
    flag = 'SLOW' if lo + fi > 2000 else 'ok  '
    if flag == 'SLOW':
        slow.append(email)
    print(f'  {flag} {email:34} login {lo:6.0f} ms · first screen {fi:6.0f} ms ({len(body) // 1024} KB) {path}')
print(f"\nSPEED {'PASSED' if not slow else 'SLOW: ' + ', '.join(slow)} (target: login + first screen under 2 s)")
