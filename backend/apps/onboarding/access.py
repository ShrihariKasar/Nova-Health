"""Request access (gap doc 27.1 S5): a staff member asks a hospital for a login with the hospital's code.

The request becomes a self-asked joining request (source SELF) in that hospital's own database; its Hospital Admin
chooses the department and role when approving (organization/roster.decide_joining). The sender is never told whether
their email already has a login: then, or when they already asked, nothing is created and the reply is the same.
The limit (key "access <ip>") is kept by the view (apps/onboarding/views.py), as for Register your hospital.
"""
import re

from django.db import transaction

from apps.tenancy.requests import EMAIL, NOTE_MAX, RequestError, mobile

# the work a person can choose on the page (frontend/src/pages/auth/authRules.ts JOBS): a hint, saved as designation
JOBS = {'DOCTOR': 'Doctor', 'NURSE': 'Nurse', 'FRONT_DESK': 'Front desk', 'PHARMACY': 'Pharmacy', 'LAB': 'Laboratory',
        'BILLING': 'Billing', 'OTHER': 'Other'}
CODE = re.compile(r'^[A-Z0-9-]{3,30}$')
UNKNOWN_CODE = 'No hospital has this code. Check it with your hospital.'


def _text(data, key):
    return str(data.get(key) or '').strip()


def _check(data):
    code = _text(data, 'hospitalCode').upper()
    first, last = _text(data, 'firstName'), _text(data, 'lastName')
    email, note, job = _text(data, 'email').lower(), str(data.get('note') or ''), _text(data, 'job')
    phone_given = _text(data, 'phone')
    phone = mobile(phone_given) if phone_given else ''
    e = {}
    if not CODE.match(code):
        e['hospitalCode'] = 'Enter the hospital code your hospital gave you.'
    if not first or len(first) > 80:
        e['firstName'] = 'Enter your first name.'
    if len(last) > 80:
        e['lastName'] = 'Keep the last name under 80 characters.'
    if not EMAIL.match(email) or len(email) > 150:
        e['email'] = 'Enter a valid email.'
    if phone is None:
        e['phone'] = 'Enter a 10-digit mobile number, or leave it empty.'
    if job not in JOBS:
        e['job'] = 'Choose your work.'
    if len(note) > NOTE_MAX:
        e['note'] = f'Keep the note under {NOTE_MAX} characters.'
    if e:
        raise RequestError(e)
    return code, {'first_name': first, 'last_name': last, 'email': email, 'phone': phone, 'designation': JOBS[job],
                  'note': note.strip()}


def submit_access(data, request):
    """Returns the new joining request, or None when nothing was created (trap field, a login or a request already there)."""
    from apps.accounts.models import User
    from apps.audit.models import AuditLog
    from apps.organization.models import JoiningSource, StaffJoiningRequest, StaffRequestStatus
    from apps.tenancy.db import use_hospital
    from apps.tenancy.directory import email_taken_elsewhere
    from apps.tenancy.models import Hospital, HospitalStatus
    from core.client_ip import client_ip
    if not isinstance(data, dict):
        data = {}
    if _text(data, 'website'):   # the hidden trap field: only a robot fills it in
        return None
    code, fields = _check(data)
    hospital = Hospital.objects.filter(code=code, status=HospitalStatus.ACTIVE).first()
    if hospital is None:
        raise RequestError({'hospitalCode': UNKNOWN_CODE})
    if email_taken_elsewhere(fields['email'], None):   # a login at any hospital (the sign-in directory)
        return None
    with use_hospital(hospital), transaction.atomic():
        if User.objects.filter(email__iexact=fields['email']).exists():   # a login here the directory may not list
            return None
        if StaffJoiningRequest.objects.filter(email__iexact=fields['email'], source=JoiningSource.SELF,
                                              status=StaffRequestStatus.PENDING).exists():
            return None
        j = StaffJoiningRequest.objects.create(source=JoiningSource.SELF, **fields)
        AuditLog.objects.create(action='ACCESS_REQUESTED', entity_name='StaffJoiningRequest', entity_id=str(j.id),
                                details={'email': j.email, 'job': j.designation, 'ip': client_ip(request)})
    return j
