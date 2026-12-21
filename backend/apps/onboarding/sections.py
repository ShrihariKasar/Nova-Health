"""The Hospital Admin's "Set up your hospital" page (client onboarding Phase 3b).

After the owner has set the hospital up (name, admin email, plan), the Hospital Admin fills the rest here, one section
at a time and in any order: hospital, contact, campuses, plan and modules, shifts and hours, and their own details. Each
section is checked and saved on its own (the same checks as setup.clean) and recorded in the audit trail.

Progress has two parts: "your part" (these sections) and "other departments" (whether each switched-on department has
its admin and staff yet; the fuller go-live checklist is Phase 5). Plan and modules can only grow here (simulated, no
payment); switching a module off stays with the owner."""
import datetime
import re

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog
from apps.organization.models import Building, Department, HospitalProfile, StaffDepartmentAssignment, StaffProfile

from . import modules as M
from . import setup as S
from .models import Campus, HospitalSetup, Licence

SECTIONS = ['hospital', 'contact', 'campuses', 'modules', 'shifts', 'profile']
# Hospital profile only (not counted in progress): print formats, financial year, licences
EXTRA = ['branding', 'operational', 'licences']
CODE = re.compile(r'^[A-Z0-9][A-Z0-9-]{2,19}$')
FORMATS = {'bill': ['A4', 'A5', 'THERMAL'], 'rx': ['A4', 'A5'], 'lab': ['ONE_COLUMN', 'TWO_COLUMN']}
MAX_LICENCES = 50
# what counts towards "your part" (17 Nov 2026: plan and modules moved to Departments; the owner already chose the plan)
PROGRESS = ['hospital', 'contact', 'campuses', 'shifts', 'profile']
TITLES = {'hospital': 'Hospital', 'contact': 'Contact and address', 'campuses': 'Campus and beds', 'modules': 'Plan and modules',
          'shifts': 'Shifts and hours', 'profile': 'Your details'}
ADMINS = {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}


class SectionError(Exception):
    def __init__(self, errors, status=400):
        self.errors = {'': errors} if isinstance(errors, str) else errors
        self.status = status
        super().__init__('; '.join(self.errors.values()))


def _setup():
    s = HospitalSetup.objects.select_related('profile').first()
    if not s:
        raise SectionError('No hospital is set up on this system yet.', 404)
    return s


def _check(user):
    if not (user and user.is_active and user.role in ADMINS):
        raise SectionError('Only the Hospital Admin fills in the hospital setup.', 403)


def _audit(user, section, s, **details):
    AuditLog.objects.create(action='HOSPITAL_SETUP_SAVED', entity_name='HospitalSetup', entity_id=str(s.id), performed_by=user,
                            details={'section': section, **details})


def _confirm(s, section):
    if section not in s.confirmed:
        s.confirmed = [*s.confirmed, section]


# ---------------------------------------------------------------- reading

def suggest_code(name):
    """A hospital code to start from: the short name in capitals, plus -01 (e.g. "Sunrise" -> SUNRISE-01)."""
    base = re.sub(r'[^A-Z0-9]+', '-', (name or 'HOSPITAL').upper()).strip('-')[:16] or 'HOSPITAL'
    return f'{base}-01'


def licences(s):
    """The licence register with days left (negative = expired) and a status for the overview warning."""
    today = datetime.date.today()
    out = []
    for x in s.licences.all():
        left = (x.valid_till - today).days if x.valid_till else None
        status = 'NO_DATE' if left is None else 'EXPIRED' if left < 0 else 'EXPIRING' if left <= 30 else 'VALID'
        out.append({'name': x.name, 'number': x.number, 'validTill': x.valid_till.isoformat() if x.valid_till else '',
                    'daysLeft': left, 'status': status})
    return out


def _done(s, user):
    p = s.profile
    return {
        'hospital': 'hospital' in s.confirmed and len(p.name) >= 3 and bool(s.hospital_code),
        'contact': bool(p.address and p.city and p.state and p.phone and p.email),
        # 17 Nov 2026: campuses are built in Hospital Admin › Campus & beds (buildings, floors, wards, beds)
        'campuses': Building.objects.exists(),
        'modules': 'modules' in s.confirmed,
        'shifts': 'shifts' in s.confirmed,
        'profile': bool(user.first_name and user.phone_number),
    }


def _departments(keys):
    """Each switched-on built-in department: its admin and staff so far (added in Hospital Admin › Departments)."""
    from apps.organization.departments_admin import OWN_ADMIN_ROLE, ROLE_HOME
    from apps.accounts.models import User
    out = []
    for code, name, _ in M.departments_of(keys):
        posted = StaffDepartmentAssignment.objects.filter(department__code=code, is_active=True, user__is_active=True)
        admins = posted.filter(user__role=RoleType.DEPARTMENT_ADMIN).count()
        own = OWN_ADMIN_ROLE.get(code)
        if own:
            admins += User.objects.filter(role=own, is_active=True).count()
        roles = [r for r, home in ROLE_HOME.items() if home == code]
        staff = User.objects.filter(is_active=True, role__in=roles).count() + posted.exclude(user__role__in=roles).exclude(user__role=RoleType.DEPARTMENT_ADMIN).count()
        out.append({'code': code, 'name': name, 'admins': admins, 'staff': staff, 'done': admins > 0 and staff > 0})
    return out


def state(user):
    _check(user)
    s = _setup()
    p = s.profile
    done = _done(s, user)
    depts = _departments(s.modules)
    mine = sum(done[k] for k in PROGRESS)
    theirs = sum(d['done'] for d in depts)
    profile = StaffProfile.objects.filter(user=user).first()
    return {
        'hospital': {'name': p.name, 'shortName': s.short_name, 'type': s.hospital_type, 'registrationNo': s.registration_no,
                     'gstin': p.tax_id or '', 'pan': s.pan, 'hasLogo': bool(s.logo_type),
                     'code': s.hospital_code, 'codeSuggestion': suggest_code(s.short_name or p.name), 'codeLocked': bool(s.live_at),
                     'legalName': s.legal_name, 'stateLicense': s.state_license, 'nabhNo': s.nabh_no,
                     'establishedOn': s.established_on.isoformat() if s.established_on else ''},
        'contact': {'address': p.address or '', 'city': p.city or '', 'state': p.state or '', 'pin': p.postal_code or '',
                    'phone': p.phone or '', 'emergencyPhone': p.emergency_phone or '', 'email': p.email or '', 'website': s.website,
                    'secondaryPhone': s.secondary_phone, 'ambulancePhone': s.ambulance_phone, 'adminEmail': s.admin_email,
                    'billingEmail': s.billing_email},
        'branding': {'letterhead': s.letterhead, 'billFormat': s.bill_format, 'rxFormat': s.rx_format, 'labFormat': s.lab_format},
        'operational': {'fyStartMonth': s.fy_start_month, 'weekStart': s.week_start, 'country': p.country or 'India',
                        'currency': p.currency or 'INR', 'timezone': p.timezone or 'Asia/Kolkata'},
        'licences': licences(s),
        'campuses': [{'name': c.name, 'address': c.address} for c in s.campuses.all()],
        'modules': {'plan': s.plan, 'on': s.modules, 'purchaseMode': s.purchase_mode, 'starterLists': s.starter_lists},
        'shifts': {'shifts': s.shifts or S.DEFAULT_SHIFTS, 'opd': {'days': s.opd_days, 'from': s.opd_from, 'to': s.opd_to}},
        'profile': {'name': f'{user.first_name} {user.last_name}'.strip(), 'email': user.email, 'mobile': user.phone_number or '',
                    'designation': profile.designation if profile else ''},
        'progress': {
            'mine': [{'key': k, 'title': TITLES[k], 'done': done[k]} for k in PROGRESS],
            'mineDone': mine, 'mineTotal': len(PROGRESS),
            'departments': depts, 'departmentsDone': theirs, 'departmentsTotal': len(depts),
            'percent': round(100 * (mine + theirs) / (len(PROGRESS) + len(depts))) if depts else round(100 * mine / len(PROGRESS)),
            'ready': mine == len(PROGRESS),
        },
        'options': S.options(),
    }


# ---------------------------------------------------------------- saving

def _hospital(s, d, user):
    e = {}
    name, short = S._text(d, 'name', 200), S._text(d, 'shortName', 60)
    kind = str(d.get('type') or '').upper()
    gstin, pan = S._text(d, 'gstin', 15).upper().replace(' ', ''), S._text(d, 'pan', 10).upper().replace(' ', '')
    if len(name) < 3:
        e['name'] = 'Enter the hospital name.'
    if kind not in dict(S.TYPES):
        e['type'] = 'Choose the type.'
    if gstin and not S.GSTIN.match(gstin):
        e['gstin'] = 'A GSTIN has 15 characters, like 27ABCDE1234F1Z5. Leave it blank if you do not have it now.'
    if pan and not S.PAN.match(pan):
        e['pan'] = 'A PAN looks like ABCDE1234F. Leave it blank if you do not have it now.'
    code = S._text(d, 'code', 20).upper().replace(' ', '-') if 'code' in d else s.hospital_code
    if s.live_at and code != s.hospital_code:
        e['code'] = 'The hospital code is locked once the hospital is live (it is on bills and IDs). The HMS owner can change it.'
    elif not CODE.match(code or ''):
        e['code'] = 'Give a code of 3 to 20 letters, digits or dashes, like SUNRISE-01.'
    est = None
    if str(d.get('establishedOn') or '').strip():
        try:
            est = datetime.date.fromisoformat(str(d['establishedOn'])[:10])
            if est > datetime.date.today():
                e['establishedOn'] = 'The date of establishment cannot be in the future.'
        except ValueError:
            e['establishedOn'] = 'Enter a valid date.'
    logo_change = 'logo' in d
    logo, kind_of_logo = (None, '')
    if logo_change and d.get('logo'):
        found = {}
        logo, kind_of_logo = S._logo(d.get('logo'), found)
        if found:
            e['logo'] = found['logo']
    if e:
        raise SectionError(e)
    before = s.profile.name
    s.profile.name, s.profile.tax_id = name, gstin
    s.profile.save(update_fields=['name', 'tax_id', 'updated_at'])
    s.short_name, s.hospital_type, s.registration_no, s.pan = short or S._short(name), kind, S._text(d, 'registrationNo', 80), pan
    code_before = s.hospital_code
    s.hospital_code, s.legal_name = code, S._text(d, 'legalName', 200)
    s.state_license, s.nabh_no, s.established_on = S._text(d, 'stateLicense', 80), S._text(d, 'nabhNo', 80), est
    if logo_change:
        s.logo, s.logo_type = logo, kind_of_logo
    return {'name_before': before, 'name': name, 'code_before': code_before, 'code': code, 'logo': 'changed' if logo_change else 'kept'}


def _contact(s, d, user):
    e = {}
    p = s.profile
    out = {'address': str(d.get('address') or '').strip()[:500], 'city': S._text(d, 'city', 100), 'state': S._text(d, 'state', 100),
           'pin': S._digits(d.get('pin')) if str(d.get('pin') or '').strip() else '', 'phone': S._text(d, 'phone', 20),
           'emergency': S._text(d, 'emergencyPhone', 20), 'email': S._text(d, 'email', 150).lower(), 'website': S._text(d, 'website', 200)}
    if len(out['address']) < 5:
        e['address'] = 'Enter the address.'
    if not out['city']:
        e['city'] = 'Enter the city.'
    if out['state'] not in S.STATES:
        e['state'] = 'Choose the state.'
    if out['pin'] and not S.PIN.match(out['pin']):
        e['pin'] = 'A PIN code has 6 digits. Leave it blank if you do not have it now.'
    if not 8 <= len(S._digits(out['phone'])) <= 13:
        e['phone'] = 'Enter the reception phone number.'
    if out['emergency'] and not 8 <= len(S._digits(out['emergency'])) <= 13:
        e['emergencyPhone'] = 'That phone number does not look right.'
    try:
        validate_email(out['email'])
    except ValidationError:
        e['email'] = "Enter the hospital's email."
    extra = {k: S._text(d, k, 20) for k in ('secondaryPhone', 'ambulancePhone')}
    extra.update({k: S._text(d, k, 150).lower() for k in ('adminEmail', 'billingEmail')})
    for k in ('secondaryPhone', 'ambulancePhone'):
        if extra[k] and not 8 <= len(S._digits(extra[k])) <= 13:
            e[k] = 'That phone number does not look right.'
    for k in ('adminEmail', 'billingEmail'):
        if extra[k]:
            try:
                validate_email(extra[k])
            except ValidationError:
                e[k] = 'That email does not look right.'
    if out['website'] and not re.match(r'^(https?://)?[\w.-]+\.[a-z]{2,}(/\S*)?$', out['website'], re.I):
        e['website'] = 'That website address does not look right.'
    # Hospital profile saves Contact and Address from separate tabs: check only the part being saved
    address_keys = {'address', 'city', 'state', 'pin'}
    if d.get('part') == 'contact':
        e = {k: v for k, v in e.items() if k not in address_keys}
    elif d.get('part') == 'address':
        e = {k: v for k, v in e.items() if k in address_keys}
    if e:
        raise SectionError(e)
    p.address, p.city, p.state, p.postal_code, p.phone = out['address'], out['city'], out['state'], out['pin'], out['phone']
    p.emergency_phone, p.email = out['emergency'], out['email']
    p.save()
    s.website = out['website']
    s.secondary_phone, s.ambulance_phone = extra['secondaryPhone'], extra['ambulancePhone']
    s.admin_email, s.billing_email = extra['adminEmail'], extra['billingEmail']
    return {'fields': ['address', 'city', 'state', 'pin', 'phone', 'emergencyPhone', 'email', 'website']}


def _campuses(s, d, user):
    rows = d.get('campuses') if isinstance(d.get('campuses'), list) else []
    rows = [{'name': S._text(x, 'name', 120), 'address': str(x.get('address') or '').strip()[:500]} for x in rows if isinstance(x, dict)]
    if not rows:
        raise SectionError({'campuses': 'Name at least one campus.'})
    if len(rows) > S.MAX_CAMPUSES:
        raise SectionError({'campuses': f'At most {S.MAX_CAMPUSES} campuses.'})
    if any(len(r['name']) < 2 for r in rows):
        raise SectionError({'campuses': 'Give every campus a name.'})
    if len({r['name'].lower() for r in rows}) != len(rows):
        raise SectionError({'campuses': 'Two campuses have the same name.'})
    s.campuses.all().delete()
    Campus.objects.bulk_create([Campus(setup=s, name=r['name'], address=r['address'] or s.profile.address or '', position=i) for i, r in enumerate(rows)])
    return {'campuses': [r['name'] for r in rows]}


def _modules(s, d, user):
    plan = str(d.get('plan') or s.plan).upper()
    extras = [str(x).upper() for x in (d.get('extraModules') if isinstance(d.get('extraModules'), list) else [])]
    order = list(M.PLANS)
    if plan in order and s.plan in order and order.index(plan) < order.index(s.plan):
        raise SectionError({'plan': f'Moving to a smaller plan than {M.PLANS[s.plan][0]} is done by the HMS owner.'})
    try:
        on, _ = M.resolve(plan, [k for k in extras + s.modules if k in M.ADD_ONS])
    except ValueError as err:
        raise SectionError({'plan': str(err)})
    dropped = [k for k in s.modules if k not in on]
    if dropped:
        raise SectionError({'plan': f"This plan would switch off {', '.join(M.name_of(k) for k in dropped)}. Switching a module off is done by the HMS owner."})
    added = [k for k in on if k not in s.modules]
    before = s.plan
    s.plan, s.modules, s.starter_lists = plan, on, bool(d.get('starterLists', s.starter_lists))
    if added:
        S.apply_modules(on)
    return {'plan_before': before, 'plan': plan, 'added': added, 'purchase': s.purchase_mode}


def _shifts(s, d, user):
    e = {}
    # 17 Nov 2026: shift times live in HR's shift table (onboarding/shifts.py); this section keeps the OPD days and hours.
    # Older callers that still send shift times are checked as before.
    shifts = d.get('shifts') if isinstance(d.get('shifts'), dict) else (s.shifts or S.DEFAULT_SHIFTS)
    clean = {}
    for k in S.SHIFTS:
        t = shifts.get(k) if isinstance(shifts.get(k), dict) else {}
        a, b = str(t.get('from') or ''), str(t.get('to') or '')
        if not (S.TIME.match(a) and S.TIME.match(b)) or a == b:
            e[f'shifts.{k}'] = f'Give the start and end time of the {k} shift.'
        clean[k] = {'from': a, 'to': b}
    opd = d.get('opd') if isinstance(d.get('opd'), dict) else {}
    days = [x for x in S.DAYS if x in {str(v).upper() for v in (opd.get('days') or [])}]
    a, b = str(opd.get('from') or ''), str(opd.get('to') or '')
    if not days:
        e['opd.days'] = 'Choose the OPD days.'
    if not (S.TIME.match(a) and S.TIME.match(b)) or a >= b:
        e['opd.hours'] = 'Give the OPD opening and closing time (opening before closing).'
    if e:
        raise SectionError(e)
    s.shifts, s.opd_days, s.opd_from, s.opd_to = clean, days, a, b
    return {'opd': f"{','.join(days)} {a}-{b}"}


def _profile(s, d, user):
    e = {}
    name, mobile, designation = S._text(d, 'name', 150), S._mobile(d.get('mobile')), S._text(d, 'designation', 100)
    if len(name) < 3:
        e['name'] = 'Enter your full name.'
    if not S.MOBILE.match(mobile):
        e['mobile'] = 'Enter a 10-digit mobile number.'
    if e:
        raise SectionError(e)
    first, _, last = name.partition(' ')
    user.first_name, user.last_name, user.phone_number = first, last.strip(), mobile
    user.save(update_fields=['first_name', 'last_name', 'phone_number'])
    sp, _ = StaffProfile.objects.get_or_create(user=user)
    sp.designation, sp.updated_by = designation or 'Hospital Admin', user
    sp.save()
    return {'name': name}


def _branding(s, d, user):
    e = {}
    picked = {k: str(d.get(f'{k}Format') or '').upper() for k in FORMATS}
    for k, allowed in FORMATS.items():
        if picked[k] not in allowed:
            e[f'{k}Format'] = 'Choose a layout.'
    if e:
        raise SectionError(e)
    s.letterhead = S._text(d, 'letterhead', 200)
    s.bill_format, s.rx_format, s.lab_format = picked['bill'], picked['rx'], picked['lab']
    return {'formats': picked}


def _operational(s, d, user):
    e = {}
    try:
        month = int(d.get('fyStartMonth'))
    except (TypeError, ValueError):
        month = 0
    week = str(d.get('weekStart') or '').upper()
    if not 1 <= month <= 12:
        e['fyStartMonth'] = 'Choose the month the financial year starts.'
    if week not in S.DAYS:
        e['weekStart'] = 'Choose the first day of the week.'
    if e:
        raise SectionError(e)
    s.fy_start_month, s.week_start = month, week
    return {'fyStartMonth': month, 'weekStart': week}


def _licences(s, d, user):
    rows = d.get('licences') if isinstance(d.get('licences'), list) else []
    if len(rows) > MAX_LICENCES:
        raise SectionError({'licences': f'At most {MAX_LICENCES} licences.'})
    clean, e = [], {}
    for i, x in enumerate(r for r in rows if isinstance(r, dict)):
        name, till = S._text(x, 'name', 150), str(x.get('validTill') or '').strip()
        if len(name) < 2:
            e[f'licences.{i}.name'] = 'Name the licence.'
        date = None
        if till:
            try:
                date = datetime.date.fromisoformat(till[:10])
            except ValueError:
                e[f'licences.{i}.validTill'] = 'Enter a valid date.'
        clean.append(Licence(setup=s, name=name, number=S._text(x, 'number', 80), valid_till=date, position=i))
    if e:
        raise SectionError(e)
    s.licences.all().delete()
    Licence.objects.bulk_create(clean)
    return {'licences': [x.name for x in clean]}


SAVERS = {'branding': _branding, 'operational': _operational, 'licences': _licences, 'hospital': _hospital, 'contact': _contact, 'campuses': _campuses, 'modules': _modules, 'shifts': _shifts, 'profile': _profile}


@transaction.atomic
def save(user, section, data):
    _check(user)
    if section not in SAVERS:
        raise SectionError('Unknown setup section.', 404)
    s = HospitalSetup.objects.select_for_update().select_related('profile').filter(id=_setup().id).get()
    details = SAVERS[section](s, data if isinstance(data, dict) else {}, user)
    if section in SECTIONS:
        _confirm(s, section)
    s.save()
    _audit(user, section, s, **details)
    return state(user)
