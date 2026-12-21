"""Setting up a new hospital from zero (client onboarding Phase 3). One routine, used by the "Onboard your hospital" form
and by the onboard_hospital command.

It checks the details, then in one transaction: saves the hospital (profile, campuses, plan, shifts, logo), switches on
only the departments, stores and cash counters of the modules bought, clears what the existing migrations pre-fill with
North Hospital's values (Emergency prices, lab stock quantities), and creates one login: the Hospital Admin, on a
one-time password they must change at first sign-in. Nothing is created unless everything is valid, and it refuses to
run on the demo copy or on a copy that already has a hospital or patients."""
import base64
import hmac
import os
import re

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction
from django.db.models import Q

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization.models import Department, HospitalProfile, StaffProfile

from . import modules as M
from .models import Campus, HospitalSetup
from core.client_ip import client_ip

TYPES = [('HOSPITAL', 'Hospital'), ('CLINIC', 'Clinic'), ('NURSING_HOME', 'Nursing home')]
STATES = [
    'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
    'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
    'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
    'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir',
    'Ladakh', 'Lakshadweep', 'Puducherry',
]
MAIN_COUNTER = 'BILL-01'
DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
SHIFTS = ['morning', 'evening', 'night']
DEFAULT_SHIFTS = {'morning': {'from': '08:00', 'to': '14:00'}, 'evening': {'from': '14:00', 'to': '20:00'}, 'night': {'from': '20:00', 'to': '08:00'}}
DEFAULT_OPD = {'days': DAYS[:6], 'from': '09:00', 'to': '17:00'}
MAX_LOGO_BYTES = 2 * 1024 * 1024
MAX_CAMPUSES = 20

GSTIN = re.compile(r'^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$')
PAN = re.compile(r'^[A-Z]{5}\d{4}[A-Z]$')
PIN = re.compile(r'^\d{6}$')
MOBILE = re.compile(r'^[6-9]\d{9}$')
TIME = re.compile(r'^([01]\d|2[0-3]):[0-5]\d$')
LOGO_URL = re.compile(r'^data:(image/(?:png|jpeg|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$')

# North Hospital's own satellite stores from the existing migrations: no module of a new hospital uses them
DEMO_ONLY_LOCATIONS = ['WARD-4B', 'ICU-SAT', 'ER-DISP']


class SetupError(Exception):
    """A refusal: `errors` maps a form field to its message ('' = about the whole request)."""
    def __init__(self, errors, status=400):
        self.errors = {'': errors} if isinstance(errors, str) else errors
        self.status = status
        super().__init__('; '.join(self.errors.values()))


def setup_key_required():
    return bool(os.getenv('HMS_ONBOARDING_KEY', '').strip())


def blocked():
    """Why a hospital cannot be set up on this copy now, or ''."""
    from apps.patients.models import Patient
    if getattr(settings, 'HMS_MULTI_HOSPITAL', False):
        # Job 3: one backend for every hospital. With no hospital chosen the owner form makes a NEW hospital (its own
        # database), so nothing here blocks it; inside a hospital's database the checks below apply to that hospital.
        from apps.tenancy.db import current_hospital
        if current_hospital() is None:
            return ''
    elif settings.HMS_INSTANCE != 'client':
        return 'This is the demo copy: a new hospital is set up on its own client copy.'
    if HospitalProfile.objects.exists():
        return 'A hospital is already set up on this system. Its details are changed by the Hospital Admin after signing in.'
    if Patient.objects.exists():
        return 'This system already holds patient records, so a new hospital cannot be set up on it.'
    return ''


def options():
    return {
        'types': [{'key': k, 'name': n} for k, n in TYPES], 'states': STATES, 'days': DAYS,
        'plans': M.plans_for_form(), 'modules': M.catalogue_for_form(),
        'defaults': {'shifts': DEFAULT_SHIFTS, 'opd': DEFAULT_OPD},
        'limits': {'logoBytes': MAX_LOGO_BYTES, 'campuses': MAX_CAMPUSES},
        'ownerFormOpen': setup_key_required(), 'blocked': blocked(),
    }


# ---------------------------------------------------------------- checking the details

def _text(d, key, size):
    return re.sub(r'\s+', ' ', str(d.get(key) or '')).strip()[:size]


def _digits(v):
    return re.sub(r'\D', '', str(v or ''))


def _mobile(v):
    n = _digits(v)
    return n[-10:] if len(n) in (11, 12, 13) and n[:-10] in ('0', '91', '091') else n


def _logo(value, errors):
    """(bytes, type) from the form's data URL, or (None, '') when no logo was given."""
    value = str(value or '').strip()
    if not value:
        return None, ''
    m = LOGO_URL.match(value)
    if not m:
        errors['logo'] = 'The logo must be a PNG, JPG or SVG image.'
        return None, ''
    try:
        raw = base64.b64decode(m.group(2), validate=False)
    except ValueError:
        errors['logo'] = 'The logo file could not be read.'
        return None, ''
    kind = m.group(1)
    if len(raw) > MAX_LOGO_BYTES:
        errors['logo'] = 'The logo is larger than 2 MB.'
    elif kind == 'image/png' and not raw.startswith(b'\x89PNG\r\n\x1a\n'):
        errors['logo'] = 'That file is not a PNG image.'
    elif kind == 'image/jpeg' and not raw.startswith(b'\xff\xd8'):
        errors['logo'] = 'That file is not a JPG image.'
    elif kind == 'image/svg+xml':
        head = raw[:4096].decode('utf-8', 'ignore').lower()
        body = raw.decode('utf-8', 'ignore').lower()
        if '<svg' not in head:
            errors['logo'] = 'That file is not an SVG image.'
        elif '<script' in body or 'javascript:' in body or re.search(r'\son\w+\s*=', body):
            errors['logo'] = 'This SVG contains scripts. Export it as a plain SVG or use a PNG.'
    return (None, '') if 'logo' in errors else (raw, kind)


def _short(name):
    words = [w for w in name.split() if w.lower() not in ('hospital', 'hospitals', 'clinic', 'the', 'and', '&', 'of')]
    return ' '.join(words[:2])[:60] or name[:60]


def clean(data):
    """The details as the routine stores them. Raises SetupError with every problem at once."""
    data = data if isinstance(data, dict) else {}
    h, c, a = (data.get(k) if isinstance(data.get(k), dict) else {} for k in ('hospital', 'contact', 'admin'))
    e = {}
    out = {
        'name': _text(h, 'name', 200), 'short_name': _text(h, 'shortName', 60), 'type': str(h.get('type') or '').upper(),
        'registration_no': _text(h, 'registrationNo', 80), 'gstin': _text(h, 'gstin', 15).upper().replace(' ', ''),
        'pan': _text(h, 'pan', 10).upper().replace(' ', ''),
        'address': str(c.get('address') or '').strip()[:500], 'city': _text(c, 'city', 100), 'state': _text(c, 'state', 100),
        'pin': _digits(c.get('pin')) if str(c.get('pin') or '').strip() else '', 'phone': _text(c, 'phone', 20),
        'emergency_phone': _text(c, 'emergencyPhone', 20), 'email': _text(c, 'email', 150).lower(), 'website': _text(c, 'website', 200),
        'plan': str(data.get('plan') or '').upper(), 'starter_lists': bool(data.get('starterLists')),
        'admin_name': _text(a, 'name', 150), 'admin_email': _text(a, 'email', 150).lower(), 'admin_mobile': _mobile(a.get('mobile')),
        'admin_designation': _text(a, 'designation', 100),
    }
    if len(out['name']) < 3:
        e['hospital.name'] = 'Enter the hospital name.'
    if out['type'] not in dict(TYPES):
        e['hospital.type'] = 'Choose the type.'
    if out['gstin'] and not GSTIN.match(out['gstin']):
        e['hospital.gstin'] = 'A GSTIN has 15 characters, like 27ABCDE1234F1Z5. Leave it blank if you do not have it now.'
    if out['pan'] and not PAN.match(out['pan']):
        e['hospital.pan'] = 'A PAN looks like ABCDE1234F. Leave it blank if you do not have it now.'
    out['logo'], out['logo_type'] = _logo(h.get('logo'), e)
    if 'logo' in e:
        e['hospital.logo'] = e.pop('logo')
    if len(out['address']) < 5:
        e['contact.address'] = 'Enter the address.'
    if not out['city']:
        e['contact.city'] = 'Enter the city.'
    if out['state'] not in STATES:
        e['contact.state'] = 'Choose the state.'
    if out['pin'] and not PIN.match(out['pin']):
        e['contact.pin'] = 'A PIN code has 6 digits. Leave it blank if you do not have it now.'
    if not 8 <= len(_digits(out['phone'])) <= 13:
        e['contact.phone'] = 'Enter the reception phone number.'
    if out['emergency_phone'] and not 8 <= len(_digits(out['emergency_phone'])) <= 13:
        e['contact.emergencyPhone'] = 'That phone number does not look right.'
    for key, field, label in (('email', 'contact.email', "the hospital's email"), ('admin_email', 'admin.email', "the Hospital Admin's email")):
        try:
            validate_email(out[key])
        except ValidationError:
            e[field] = f'Enter {label}.'
    if out['website'] and not re.match(r'^(https?://)?[\w.-]+\.[a-z]{2,}(/\S*)?$', out['website'], re.I):
        e['contact.website'] = 'That website address does not look right.'

    campuses = data.get('campuses') if isinstance(data.get('campuses'), list) else []
    out['campuses'] = [{'name': _text(x, 'name', 120), 'address': str(x.get('address') or '').strip()[:500]} for x in campuses if isinstance(x, dict)]
    if not out['campuses']:
        e['campuses'] = 'Name at least one campus.'
    elif len(out['campuses']) > MAX_CAMPUSES:
        e['campuses'] = f'At most {MAX_CAMPUSES} campuses can be named here; more can be added later.'
    elif any(len(x['name']) < 2 for x in out['campuses']):
        e['campuses'] = 'Give every campus a name.'
    elif len({x['name'].lower() for x in out['campuses']}) != len(out['campuses']):
        e['campuses'] = 'Two campuses have the same name.'

    extras = data.get('extraModules') if isinstance(data.get('extraModules'), list) else []
    try:
        out['modules'], out['added'] = M.resolve(out['plan'], [str(x).upper() for x in extras])
    except ValueError as err:
        e['plan'] = str(err)

    shifts = data.get('shifts') if isinstance(data.get('shifts'), dict) else {}
    out['shifts'] = {}
    for s in SHIFTS:
        t = shifts.get(s) if isinstance(shifts.get(s), dict) else {}
        start, end = str(t.get('from') or ''), str(t.get('to') or '')
        if not (TIME.match(start) and TIME.match(end)) or start == end:
            e[f'shifts.{s}'] = f'Give the start and end time of the {s} shift.'
        out['shifts'][s] = {'from': start, 'to': end}
    opd = data.get('opd') if isinstance(data.get('opd'), dict) else {}
    out['opd_days'] = [d for d in DAYS if d in {str(x).upper() for x in (opd.get('days') or [])}]
    out['opd_from'], out['opd_to'] = str(opd.get('from') or ''), str(opd.get('to') or '')
    if not out['opd_days']:
        e['opd.days'] = 'Choose the OPD days.'
    if not (TIME.match(out['opd_from']) and TIME.match(out['opd_to'])) or out['opd_from'] >= out['opd_to']:
        e['opd.hours'] = 'Give the OPD opening and closing time (opening before closing).'

    if len(out['admin_name']) < 3:
        e['admin.name'] = "Enter the Hospital Admin's full name."
    if not MOBILE.match(out['admin_mobile']):
        e['admin.mobile'] = 'Enter a 10-digit mobile number.'
    if 'admin.email' not in e and User.objects.filter(Q(email__iexact=out['admin_email']) | Q(username__iexact=out['admin_email'])).exists():
        e['admin.email'] = 'A login with this email already exists.'
    if e:
        raise SetupError(e)
    out['short_name'] = out['short_name'] or _short(out['name'])
    return out


def check_owner_key(given):
    """The owner form is ours only: it needs the owner key kept in this copy's backend/.env (HMS_ONBOARDING_KEY). With no
    key set, the form is closed and the onboard_hospital command is the only way in."""
    want = os.getenv('HMS_ONBOARDING_KEY', '').strip()
    if not want:
        raise SetupError({'ownerKey': 'The owner form is closed on this copy (no owner key is set). Use the onboard_hospital command.'}, status=403)
    if not hmac.compare_digest(want.encode(), str(given or '').strip().encode()):
        raise SetupError({'ownerKey': 'The owner key is not correct.'}, status=403)


# ---------------------------------------------------------------- switching modules on

def apply_modules(keys):
    """Make the departments, store locations and cash counters match the modules that are on. Built-in departments of a
    module that is off are switched off (never deleted); departments the Hospital Admin created from the template are
    left alone. Returns the department codes that are on."""
    from apps.billing.models import BillingCounter
    from apps.inventory.models import InventoryLocation
    on = M.departments_of(keys)
    for code, name, kind in on:
        d, made = Department.objects.get_or_create(code=code, defaults={'name': name, 'department_type': kind})
        if not made and (d.name, d.department_type, d.is_active) != (name, kind, True):
            d.name, d.department_type, d.is_active = name, kind, True
            d.save(update_fields=['name', 'department_type', 'is_active', 'updated_at'])
    codes = [c for c, _, _ in on]
    Department.objects.filter(template='').exclude(code__in=codes).update(is_active=False)
    live = set(M.locations_of(keys))
    known = set(M.locations_of(M.ORDER)) | set(DEMO_ONLY_LOCATIONS)
    InventoryLocation.objects.filter(code__in=live).update(is_active=True)
    InventoryLocation.objects.filter(code__in=known - live).update(is_active=False)
    counters = set(M.counters_of(keys))
    BillingCounter.objects.filter(code__in=counters).update(is_active=True)
    BillingCounter.objects.filter(code__in=set(M.counters_of(M.ORDER)) - counters).update(is_active=False)
    # Phase 7 dry run: Billing is always on, so every hospital has a main billing counter (OPD fees, bills) from day one;
    # the existing data only brought pharmacy and emergency counters. Billing Admin renames it or adds more.
    BillingCounter.objects.get_or_create(code=MAIN_COUNTER, defaults={'name': 'Main billing counter', 'is_active': True})
    return codes


def _clear_prefilled():
    """What the existing migrations put into every new database with North Hospital's values. A new hospital sets its
    own: Emergency prices wait at zero and switched off until Billing prices them; the lab's sample stock list goes."""
    from django.db.models import ProtectedError, RestrictedError
    from apps.billing.models import TariffMaster
    from apps.inventory.models import OpeningCount, PharmacyMedicine
    from apps.lab.models import LabStockItem
    cleared = {'emergency_prices': TariffMaster.objects.filter(department='EMERGENCY').update(base_price=0, is_active=False)}
    items = list(PharmacyMedicine.all_items.filter(item_code__startswith='LAB-'))
    OpeningCount.objects.filter(item__in=items, status='PENDING', raised_by__isnull=True).delete()
    cleared['lab_stock_items'] = LabStockItem.objects.count()
    LabStockItem.objects.all().delete()
    for it in items:
        try:
            with transaction.atomic():
                it.delete()
        except (ProtectedError, RestrictedError):
            PharmacyMedicine.all_items.filter(id=it.id).update(is_active=False)
    cleared['lab_settings'] = clear_lab_settings_demo()
    return cleared


LAB_SETTINGS_DEMO = ('location', 'hod', 'intercom', 'nablNo', 'nablValidTo', 'labelPrinter')


def clear_lab_settings_demo():
    """The lab settings a migration writes with North Hospital's details (head Dr. Kavitha Menon, Block C, intercom 2140,
    NABL MC-4418, label printer): blanked. The lab's working rules (critical-value window, barcode format …) stay."""
    from apps.lab.models import LabSettings
    s = LabSettings.objects.filter(pk=1).first()
    if not s or not isinstance(s.data, dict):
        return 0
    changed = [k for k in LAB_SETTINGS_DEMO if s.data.get(k)]
    if changed:
        s.data = {**s.data, **{k: '' for k in LAB_SETTINGS_DEMO}}
        s.save(update_fields=['data'])
    return len(changed)


def one_time_password():
    """12 letters and digits, always random (never the demo password), with an upper-case letter, a lower-case one and a digit.
    Look-alike characters (l, I, 1, O, 0) are left out: the password is read off a screen and typed by hand."""
    import secrets
    import string
    alphabet = ''.join(c for c in string.ascii_letters + string.digits if c not in 'lI1O0')
    while True:
        p = ''.join(secrets.choice(alphabet) for _ in range(12))
        if any(c.isdigit() for c in p) and any(c.isupper() for c in p) and any(c.islower() for c in p):
            return p


def _username(email):
    base = re.sub(r'[^a-z0-9._-]', '', email.split('@')[0].lower())[:120] or 'admin'
    name, n = base, 1
    while User.objects.filter(username__iexact=name).exists():
        n += 1
        name = f'{base}{n}'
    return name


# ---------------------------------------------------------------- the routine

def clean_owner(data):
    """The owner form (decided 17 Nov 2026): hospital name, the Hospital Admin's email, the plan and any extra modules."""
    data = data if isinstance(data, dict) else {}
    e = {}
    name = _text(data, 'hospitalName', 200)
    email = _text(data, 'adminEmail', 150).lower()
    plan = str(data.get('plan') or '').upper()
    extras = [str(x).upper() for x in (data.get('extraModules') if isinstance(data.get('extraModules'), list) else [])]
    if len(name) < 3:
        e['hospitalName'] = 'Enter the hospital name.'
    try:
        validate_email(email)
        if User.objects.filter(Q(email__iexact=email) | Q(username__iexact=email)).exists():
            e['adminEmail'] = 'A login with this email already exists.'
    except ValidationError:
        e['adminEmail'] = "Enter the Hospital Admin's email."
    on, added = [], []
    try:
        on, added = M.resolve(plan, extras)
    except ValueError as err:
        e['plan'] = str(err)
    if e:
        raise SetupError(e)
    return {'name': name, 'admin_email': email, 'plan': plan, 'modules': on, 'added': added}


@transaction.atomic
def create_hospital(data, via='form', owner_key=None, request=None):
    """The owner sets a client hospital up (Phase 3a). Creates the hospital shell (name; India: INR, India time), switches
    on only the bought modules, clears North Hospital's pre-filled values, and creates the Hospital Admin's login. The
    admin fills everything else on their setup page (Phase 3b). Until email OTP is built (last phase) the admin gets a
    one-time password, returned once, which they must change at first sign-in."""
    reason = blocked()
    if reason:
        raise SetupError(reason, status=409)
    if via == 'form':
        check_owner_key(owner_key)
    d = clean_owner(data)
    profile = HospitalProfile.objects.create(
        name=d['name'], tagline='', email='', phone='', emergency_phone='', address='', city='', state='', postal_code='',
        country='India', tax_id='', accreditation='', currency='INR', timezone='Asia/Kolkata', logo_url=None)
    setup = HospitalSetup.objects.create(
        profile=profile, short_name=_short(d['name']), hospital_code=_code(_short(d['name'])), plan=d['plan'], modules=d['modules'], shifts=DEFAULT_SHIFTS,
        opd_days=DEFAULT_OPD['days'], opd_from=DEFAULT_OPD['from'], opd_to=DEFAULT_OPD['to'], created_via=via)
    departments = apply_modules(d['modules'])
    cleared = _clear_prefilled()

    password = one_time_password()
    admin = User.objects.create_user(username=_username(d['admin_email']), email=d['admin_email'], password=password,
                                     first_name='', last_name='', role=RoleType.HOSPITAL_ADMIN)
    admin.must_change_password = True
    admin.save(update_fields=['must_change_password'])
    StaffProfile.objects.create(user=admin, designation='Hospital Admin', updated_by=admin)

    ip = client_ip(request)
    AuditLog.objects.create(action='HOSPITAL_ONBOARDED', entity_name='HospitalProfile', entity_id=str(profile.id), performed_by=None,
                            details={'hospital': d['name'], 'via': via, 'ip': ip, 'plan': d['plan'], 'modules': d['modules'],
                                     'added_for_a_need': d['added'], 'departments': departments, 'admin': admin.email, 'cleared': cleared})
    return {
        'hospital': {'name': profile.name, 'shortName': setup.short_name},
        'plan': M.PLANS[d['plan']][0],
        'modules': [{'key': k, 'name': M.name_of(k)} for k in d['modules']],
        'addedForANeed': [{'key': k, 'name': M.name_of(k)} for k in d['added']],
        'departments': departments,
        'admin': {'email': admin.email, 'oneTimePassword': password},
    }


def _code(short):
    """The first hospital code (Hospital profile can change it until go-live): the short name in capitals, plus -01."""
    base = re.sub(r'[^A-Z0-9]+', '-', (short or 'HOSPITAL').upper()).strip('-')[:16] or 'HOSPITAL'
    return f'{base}-01'
