"""Security item 2: build the access table — which kind of user is let in to every API route.

Used only by test_access_table.py (test databases). Each call runs inside a transaction that is rolled back, so a
request that is let in and writes something leaves nothing behind for the next call.
"""
import re

from django.db import transaction
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.test import APIClient

from .models import DoctorProfile, RoleType, User

AUDIT_UUID = '0b1e5c3a-7d2f-4c88-9a41-5e6f7a8b9c0d'   # a fixed id no record has: permission is checked before the lookup

# the department each role normally works in (the access checks read these assignments)
ROLE_DEPARTMENT = {
    'NURSE': 'IPD_WARD', 'WARD_MANAGER': 'IPD_WARD',
    'DOCTOR': 'OPD', 'DOCTOR_ASSISTANT': 'OPD', 'RECEPTIONIST': 'OPD', 'RECEPTION_SUPERVISOR': 'OPD', 'DEPARTMENT_ADMIN': 'OPD',
    'LAB_TECH': 'LAB', 'PATHOLOGIST': 'LAB',
    'PHARMACIST': 'PHARMACY',
    'RADIOLOGIST': 'RADIOLOGY', 'RADIOGRAPHER': 'RADIOLOGY', 'RADIOLOGY_FRONT_DESK': 'RADIOLOGY',
    'SURGEON': 'SURGERY', 'ANESTHETIST': 'SURGERY', 'OT_MANAGER': 'SURGERY',
    'INVENTORY_MANAGER': 'INVENTORY', 'STOREKEEPER': 'INVENTORY', 'PROCUREMENT_OFFICER': 'INVENTORY', 'STOCK_CONTROLLER': 'INVENTORY',
}
# roles that can belong to several departments get a second login in another department ("<ROLE>@<CODE>")
SECOND_DEPARTMENT = {'DEPARTMENT_ADMIN': 'LAB', 'DOCTOR': 'EMERGENCY', 'NURSE': 'EMERGENCY'}
DOCTOR_ROLES = {'DOCTOR', 'SURGEON'}
SKIP_METHODS = {'options', 'head'}
UUID_NAMES = re.compile(r'^(pk|id|uuid|.*_id|.*_pk)$')
WORD_CHOICE = re.compile(r'^([A-Za-z][\w-]*)(?:\|[A-Za-z][\w-]*)+$')   # 'LAB|RADIOLOGY'


def _department(code):
    from apps.organization.models import Department
    dept, _ = Department.objects.get_or_create(code=code, defaults={'name': code.replace('_', ' ').title()})
    return dept


def _login(name, role, code, by):
    from apps.organization.models import StaffDepartmentAssignment
    username = 'aud_' + name.lower().replace('@', '_at_')
    user = User.objects.filter(username=username).first()
    if user is None:
        user = User.objects.create_user(username=username, email=f'{username}@audit.test', password='x', role=role)
    if role in DOCTOR_ROLES:
        DoctorProfile.objects.get_or_create(user=user, defaults={'license_number': f'AUD-{username}', 'department': code or 'OPD',
                                                                 'qualification': 'MBBS'})
    if code:
        StaffDepartmentAssignment.objects.get_or_create(user=user, department=_department(code), is_active=True,
                                                        defaults={'assigned_by': by or user})
    return user


def make_personas():
    """{persona: user} — every role (PATIENT included), the department variants, and 'ANON' (None)."""
    admin = _login('HOSPITAL_ADMIN', RoleType.HOSPITAL_ADMIN, None, None)
    people = {'ANON': None}
    for role in RoleType:
        people[role.value] = admin if role == RoleType.HOSPITAL_ADMIN else _login(role.value, role.value, ROLE_DEPARTMENT.get(role.value), admin)
    for role, code in SECOND_DEPARTMENT.items():
        people[f'{role}@{code}'] = _login(f'{role}@{code}', role, code, admin)
    return people


def _groups(text):
    """Split a regex into literal text and top-level groups: yields ('lit', s) or ('group', inner, optional)."""
    out, i, n = [], 0, len(text)
    lit = ''
    while i < n:
        c = text[i]
        if c == '\\' and i + 1 < n:
            lit += text[i:i + 2]
            i += 2
        elif c == '(':
            depth, j = 1, i + 1
            while j < n and depth:
                if text[j] == '\\':
                    j += 2
                    continue
                depth += {'(': 1, ')': -1}.get(text[j], 0)
                j += 1
            optional = j < n and text[j] in '?*'
            if lit:
                out.append(('lit', lit))
                lit = ''
            out.append(('group', text[i + 1:j - 1], optional))
            i = j + (1 if optional else 0)
        else:
            lit += c
            i += 1
    if lit:
        out.append(('lit', lit))
    return out


def _word_choices(pattern):
    """The word lists of every top-level fixed word choice in the pattern, in order (e.g. [['LAB', 'RADIOLOGY']])."""
    out = []
    for part in _groups(pattern.lstrip('^').rstrip('$')):
        if part[0] == 'group' and not part[2]:
            inner = part[1]
            named = re.match(r'\?P<(\w+)>', inner)
            body = inner[named.end():] if named else inner[2:] if inner.startswith('?:') else inner
            if WORD_CHOICE.match(body):
                out.append(body.split('|'))
    return out


def sample_paths(pattern):
    """One address per combination of words in the pattern's fixed word choices (the first combination first)."""
    combos = [[]]
    for words in _word_choices(pattern):
        combos = [c + [w] for c in combos for w in words]
    return [sample_path(pattern, combo) for combo in combos]


def sample_path(pattern, words=None):
    """A concrete address for a route pattern: ids get AUDIT_UUID, other named parts 'x', unnamed parts '1'; a fixed
    word choice gets the next of `words` (or its first word)."""
    words = list(words or [])
    text = pattern.lstrip('^').rstrip('$')
    path = ''
    for part in _groups(text):
        if part[0] == 'lit':
            s = part[1].replace('/?', '/').replace('\\.', '.').replace('\\-', '-').replace('?', '')
            # path() converters, e.g. <uuid:pk> or <slug>
            s = re.sub(r'<(?:\w+:)?(\w+)>', lambda m: AUDIT_UUID if UUID_NAMES.match(m.group(1)) else 'x', s)
            path += s
            continue
        inner, optional = part[1], part[2]
        if optional:
            continue
        named = re.match(r'\?P<(\w+)>', inner)
        body = inner[named.end():] if named else inner[2:] if inner.startswith('?:') else inner
        choice = WORD_CHOICE.match(body)
        if choice:   # a fixed choice of words, e.g. (LAB|RADIOLOGY)
            path += words.pop(0) if words else choice.group(1)
        elif named:
            path += AUDIT_UUID if UUID_NAMES.match(named.group(1)) else 'x'
        elif inner.startswith('?:'):
            path += sample_path(body.split('|')[0])
        else:
            path += '1'
    path = re.sub(r'/+', '/', '/' + path.lstrip('/'))
    return path


def api_calls():
    """[(key, method, path)] — one per view class, method, action and word of a word choice; key = 'METHOD pattern'
    (first pattern seen), with ' -> path' added for the second and later words."""
    seen, calls = set(), []

    def walk(patterns, prefix):
        for p in patterns:
            text = str(p.pattern)
            text = text.lstrip('^') if prefix else text
            if isinstance(p, URLResolver):
                walk(p.url_patterns, prefix + text.rstrip('$'))
                continue
            if not isinstance(p, URLPattern):
                continue
            full = '^' + (prefix + text).lstrip('^')
            if 'api/' not in full or '(?P<format>' in full:
                continue
            cb = p.callback
            cls = getattr(cb, 'cls', None) or getattr(cb, 'view_class', None)
            if cls is None:
                continue
            actions = getattr(cb, 'actions', None)
            if actions:
                pairs = [(m, a) for m, a in actions.items() if m not in SKIP_METHODS]
            else:
                pairs = [(m, m) for m in getattr(cls, 'http_method_names', []) if m not in SKIP_METHODS and hasattr(cls, m)]
            for method, action in pairs:
                ident = (cls, method, action)
                if ident in seen:
                    continue
                seen.add(ident)
                key = f'{method.upper()} {full}'
                for i, path in enumerate(sample_paths(full)):   # every word of a word choice (final review)
                    calls.append((key if i == 0 else f'{key} -> {path}', method, path))

    walk(get_resolver().url_patterns, '')
    return calls


def classify(response):
    """'refused' (401/403, including the module gate's "not in your plan"), 'absent' (405), 'error' (5xx), or 'in'."""
    code = response.status_code
    if code in (401, 403):
        return 'refused'
    if code == 405:
        return 'absent'
    if code >= 500:
        return 'error'
    return 'in'


def record(personas=None, limit=None):
    """{key: {'in': [persona...], 'error': [persona...]}} for every route someone is let in to (or crashes on)."""
    people = make_personas()
    names = sorted(personas or people)
    client = APIClient(raise_request_exception=False)
    table = {}
    for key, method, path in api_calls()[:limit]:
        row = {'in': [], 'error': []}
        for name in names:
            client.force_authenticate(people[name])
            with transaction.atomic():
                kwargs = {'format': 'json', 'data': {}} if method in ('post', 'put', 'patch') else {}
                response = getattr(client, method)(path, **kwargs)
                transaction.set_rollback(True)
            kind = classify(response)
            if kind in row:
                row[kind].append(name)
        client.force_authenticate(None)
        if row['in'] or row['error']:
            table[key] = {k: v for k, v in row.items() if v}
    return table
