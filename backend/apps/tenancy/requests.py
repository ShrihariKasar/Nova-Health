"""Hospital registration requests (gap doc 27.1 S1-S4).

"Register your hospital" on the sign-in page makes a request here (registry database: no hospital exists yet). The
owner lists them on the owner page and approves one (the owner form's own path: tenancy/provision.create_hospital makes
the hospital, its database and its Hospital Admin login with a one-time password) or declines it with a reason.
The sender is never told whether their email already has a login: the row is marked for the owner instead.
The owner key and the limits are checked by the views (apps/onboarding/views.py), as on the owner form.
"""
import re
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from core.client_ip import client_ip

from .models import HospitalRequest, HospitalRequestStatus

# the same checks as the page (frontend/src/pages/auth/authRules.ts checkRegister), plus the column lengths
EMAIL = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$')
NOTE_MAX = 500


class RequestError(Exception):
    """A refusal: `errors` maps a form field to its message ('' = about the whole request)."""
    def __init__(self, errors, status=400):
        self.errors = {'': errors} if isinstance(errors, str) else errors
        self.status = status
        super().__init__('; '.join(self.errors.values()))


def _text(data, key):
    return str(data.get(key) or '').strip()


def mobile(s):
    """An Indian mobile number as its 10 digits (spaces, dashes, a leading +91 or 0 allowed), or None."""
    digits = re.sub(r'[\s-]', '', str(s or ''))
    digits = re.sub(r'^0', '', re.sub(r'^\+91', '', digits))
    return digits if re.fullmatch(r'[6-9]\d{9}', digits) else None


def _beds(v):
    """(ok, value): empty is fine (None); otherwise 0-99999 as a number or as digits."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return True, None
    if isinstance(v, bool):
        return False, None
    if isinstance(v, int):
        return 0 <= v <= 99999, v
    s = str(v).strip()
    return (True, int(s)) if re.fullmatch(r'\d{1,5}', s) else (False, None)


def _check(data):
    name, city, contact = _text(data, 'hospitalName'), _text(data, 'city'), _text(data, 'contactName')
    email, note = _text(data, 'email').lower(), str(data.get('note') or '')
    phone = mobile(data.get('phone'))
    beds_ok, beds = _beds(data.get('beds'))
    e = {}
    if not 3 <= len(name) <= 200:
        e['hospitalName'] = 'Enter the hospital name.'
    if not city or len(city) > 100:
        e['city'] = 'Enter the city.'
    if not 2 <= len(contact) <= 150:
        e['contactName'] = 'Enter your name.'
    if not EMAIL.match(email) or len(email) > 254:
        e['email'] = 'Enter a valid email.'
    if not phone:
        e['phone'] = 'Enter a 10-digit mobile number.'
    if not beds_ok:
        e['beds'] = 'Enter the number of beds, or leave it empty.'
    if len(note) > NOTE_MAX:
        e['note'] = f'Keep the note under {NOTE_MAX} characters.'
    if e:
        raise RequestError(e)
    return {'hospital_name': name, 'city': city, 'contact_name': contact, 'email': email, 'phone': phone, 'beds': beds,
            'note': note.strip()}


def submit(data, request):
    """A hospital asks to be set up. Quietly does nothing for the trap field or when the same email is already waiting,
    so the reply is the same every time. Returns the new row, or None."""
    from apps.audit.models import AuditLog
    from apps.onboarding.views import _owner_desk
    from .directory import email_taken_elsewhere
    if not isinstance(data, dict):
        data = {}
    if _text(data, 'website'):   # the hidden trap field: people never see it, so only a robot fills it in
        return None
    fields = _check(data)
    if HospitalRequest.objects.filter(email=fields['email'], status=HospitalRequestStatus.PENDING).exists():
        return None
    ip = client_ip(request)[:45]
    row = HospitalRequest.objects.create(**fields, email_has_login=email_taken_elsewhere(fields['email'], None), ip=ip)
    with _owner_desk():
        AuditLog.objects.create(action='HOSPITAL_REQUESTED', entity_name='HospitalRequest', entity_id=str(row.id),
                                details={'hospitalName': row.hospital_name, 'email': row.email, 'ip': ip,
                                         'emailHasLogin': row.email_has_login})
    return row


# what a self-signed-up hospital gets: every module, so the admin can run OPD, wards, OT and the rest
SELF_SIGNUP_PLAN = 'FULL'


def sign_up(data, request):
    """HMS_SELF_SIGNUP on (test copies only, decided 13 Dec 2026): "Register your hospital" creates the hospital and its
    Hospital Admin login at once, without the owner key, and keeps the request as approved for the owner's list.
    Returns the owner form's result marked created (the one-time password is shown once), or None for the trap field."""
    from django.conf import settings
    from apps.onboarding.setup import SetupError
    from . import provision
    if not getattr(settings, 'HMS_SELF_SIGNUP', False):
        raise RequestError('This server does not create hospitals at sign-up.', status=404)
    if not isinstance(data, dict):
        data = {}
    if _text(data, 'website'):   # the hidden trap field, as in submit
        return None
    fields = _check(data)
    try:
        result = provision.create_hospital({'hospitalName': fields['hospital_name'], 'adminEmail': fields['email'],
                                            'plan': SELF_SIGNUP_PLAN, 'extraModules': []}, request=request, self_signup=True)
    except SetupError as e:   # the form's own refusals; the admin's email is this form's email field
        raise RequestError({('email' if k == 'adminEmail' else k): v for k, v in e.errors.items()}, status=e.status)
    HospitalRequest.objects.create(**fields, ip=client_ip(request)[:45], status=HospitalRequestStatus.APPROVED,
                                   hospital_code=result['hospitalCode'], decided_at=timezone.now())
    return {'created': True, **result}


def _iso(t):
    return t.isoformat() if t else None


def row_json(r):
    return {'id': str(r.id), 'hospitalName': r.hospital_name, 'city': r.city, 'contactName': r.contact_name,
            'email': r.email, 'phone': r.phone, 'beds': r.beds, 'note': r.note, 'status': r.status,
            'receivedAt': _iso(r.received_at), 'decidedAt': _iso(r.decided_at), 'hospitalCode': r.hospital_code,
            'declineReason': r.decline_reason, 'emailHasLogin': r.email_has_login}


def listing():
    """The owner's list, newest first."""
    return [row_json(r) for r in HospitalRequest.objects.order_by('-received_at')[:500]]


def _waiting(pk):
    try:
        row = HospitalRequest.objects.filter(pk=pk).first()
    except Exception:   # not a UUID: no such request
        row = None
    if row is None:
        raise RequestError('This request no longer exists.', status=404)
    if row.status != HospitalRequestStatus.PENDING:
        raise RequestError(f'This request is already {row.get_status_display().lower()}.', status=409)
    return row


# a claim left by an approve that never finished (the server stopped) runs out after this long
CLAIM_MINUTES = 15


def _unclaimed():
    return Q(decided_at__isnull=True) | Q(decided_at__lt=timezone.now() - timedelta(minutes=CLAIM_MINUTES))


def approve(pk, data, request):
    """Creates the hospital and its Hospital Admin login exactly as the owner form does; returns that result unchanged.
    Raises apps.onboarding.setup.SetupError for the form's own refusals (owner key, plan, an email used elsewhere)."""
    from . import provision
    row = _waiting(pk)
    data = data if isinstance(data, dict) else {}
    # Step 19 B6: claim the request first (its decision time is set while it still waits), so a decline at this moment is
    # refused instead of leaving a new hospital behind a declined request; a failed creation gives the claim back
    claimed_at = timezone.now()
    if not HospitalRequest.objects.filter(_unclaimed(), pk=row.pk, status=HospitalRequestStatus.PENDING).update(
            decided_at=claimed_at):
        raise RequestError('This request was decided a moment ago.', status=409)
    try:
        result = provision.create_hospital({'hospitalName': _text(data, 'hospitalName') or row.hospital_name, 'adminEmail': row.email,
                                            'plan': data.get('plan'), 'extraModules': data.get('extraModules') or []},
                                           owner_key=data.get('ownerKey'), request=request)
    except BaseException:
        HospitalRequest.objects.filter(pk=row.pk, status=HospitalRequestStatus.PENDING, decided_at=claimed_at).update(decided_at=None)
        raise
    HospitalRequest.objects.filter(pk=row.pk).update(
        status=HospitalRequestStatus.APPROVED, hospital_code=result.get('hospitalCode') or '', decided_at=timezone.now())
    return result


def decline(pk, reason):
    reason = str(reason or '').strip()
    if not reason:
        raise RequestError({'reason': 'Give the reason.'})
    row = _waiting(pk)
    done = HospitalRequest.objects.filter(_unclaimed(), pk=row.pk, status=HospitalRequestStatus.PENDING).update(
        status=HospitalRequestStatus.DECLINED, decline_reason=reason[:255], decided_at=timezone.now())
    if not done:
        raise RequestError('This request was decided a moment ago.', status=409)
