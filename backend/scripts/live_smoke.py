# Release step 5: read-only smoke of the LIVE site. Every login on the demo login sheet signs in on the live API and loads
# the data of its own home screen (GET only). Logins created only on the local copy are reported as "not on live".
#   python scripts/live_smoke.py [api-base]
import json, re, sys, time, urllib.error, urllib.request
from pathlib import Path

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'https://north-hospital-api.onrender.com/api/v1').rstrip('/')
sheet = (Path(__file__).resolve().parents[2] / '.agent/workflows/docs/demo-login-sheet.md').read_text(encoding='utf-8')
emails = list(dict.fromkeys(re.findall(r'`([a-z0-9._-]+@northhospital\.com)`', sheet)))
HOME_DATA = [('/admin', '/organization/admin-overview'), ('/ipd', '/ipd/admissions'), ('/ot', '/ot/board'), ('/emergency', '/emergency/board/'),
             ('/hr', '/hr/overview/'), ('/radiology/admin', '/radiology/admin/state/'), ('/radiology', '/radiology/orders/'),
             ('/department/lab', '/lab/admin/state/'), ('/lab', '/lab/orders'), ('/department/pharmacy', '/pharmacy/inventory/kpis/'),
             ('/pharmacy', '/pharmacy/completed-today/'), ('/inventory', '/inventory/settings'), ('/billing', '/billing/cashier/dashboard'),
             ('/accounts/audit', '/accounts/auditor/me'), ('/accounts', '/accounts/periods'), ('/reception', '/opd/visits/'),
             ('/doctor', '/opd/visits/'), ('/nurse', '/opd/visits/'), ('/assistant', '/opd/visits/'), ('/department/opd', '/opd/visits/'),
             ('/clinic/', '/organization/login-departments')]


def req(path, body=None, token=None):
    r = urllib.request.Request(BASE + path, method='POST' if body is not None else 'GET', data=json.dumps(body).encode() if body is not None else None,
                               headers={'Content-Type': 'application/json', **({'Authorization': f'Bearer {token}'} if token else {})})
    t = time.perf_counter()
    try:
        with urllib.request.urlopen(r, timeout=120) as resp:
            return resp.status, json.loads(resp.read() or b'{}'), (time.perf_counter() - t) * 1000
    except urllib.error.HTTPError as e:
        return e.code, {}, (time.perf_counter() - t) * 1000


print(f'LIVE smoke against {BASE}\n')
code, health, ms = req('/health')
print(f'  health {code} {health} ({ms:.0f} ms)\n')
ok = missing = bad = 0
for email in emails:
    code, d, lms = req('/auth/login/', {'emailOrUsername': email, 'password': 'Password123!'})
    if code != 200:
        missing += 1
        print(f'  --    {email:38} not on live / login {code}')
        continue
    home = d['user'].get('homeRoute') or ''
    path = next((p for pre, p in HOME_DATA if home == pre or home.startswith(pre.rstrip('/') + '/') or home.startswith(pre + '?')), None)
    if not path:
        print(f'  ??    {email:38} home {home}: no data check mapped')
        continue
    c2, _, fms = req(path, token=d['accessToken'])
    good = c2 == 200
    ok += good
    bad += not good
    print(f"  {'PASS' if good else 'FAIL'}  {email:38} {home:22} {path:32} {c2} · login {lms:5.0f} ms · data {fms:5.0f} ms")
print(f'\nLIVE SMOKE: {ok} passed · {bad} failed · {missing} not on live')
