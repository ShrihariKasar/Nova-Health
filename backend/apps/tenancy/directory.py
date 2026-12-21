"""The sign-in directory (Job 3): email/username -> hospital, so the one sign-in page needs only email and password.

Kept up to date by signals on the login model (apps/tenancy/apps.py): whenever a login is saved or deleted inside a
hospital, its entries follow. Rule: one email = one hospital (a login with an email already used at another hospital is
refused); a username may repeat between hospitals, and then that person signs in with their email.
"""
import logging

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from .db import REGISTRY, current_hospital, use_hospital
from .models import Hospital, HospitalStatus, LoginKind, LoginName

log = logging.getLogger(__name__)

EMAIL_TAKEN = 'This email is already used at another hospital. Use a different email.'


def _norm(v):
    return str(v or '').strip().lower()


def email_taken_elsewhere(email, hospital):
    """True when `email` belongs to a login at a hospital other than `hospital`."""
    e = _norm(email)
    if not e:
        return False
    qs = LoginName.objects.filter(kind=LoginKind.EMAIL, name=e)
    if hospital is not None and hospital.pk:   # a hospital still being created has no entries of its own yet
        qs = qs.exclude(hospital=hospital)
    return qs.exists()


def check_email(user):
    """Before a login is saved inside a hospital: refuse an email that belongs to another hospital."""
    hospital = current_hospital()
    if hospital is None:
        return
    if not user._state.adding and user.pk:
        # only a new login or a changed email is checked: an old clash left out by rebuild must still sign in and save
        old = type(user).objects.filter(pk=user.pk).values_list('email', flat=True).first()
        if old is not None and _norm(old) == _norm(user.email):
            return
    if email_taken_elsewhere(user.email, hospital):
        raise ValidationError({'email': EMAIL_TAKEN})


def sync_user(user, hospital=None):
    """Make the directory match this login (email and username) for its hospital. Returns False when the email belongs
    to another hospital and was left out (the username is still listed), True otherwise."""
    hospital = hospital or current_hospital()
    if hospital is None or not hospital.pk:
        return True
    email, username = _norm(user.email), _norm(user.username)
    kept = True
    with transaction.atomic(using=REGISTRY):
        LoginName.objects.filter(hospital=hospital, user_id=str(user.pk)).delete()
        if username and username != email:
            LoginName.objects.create(hospital=hospital, user_id=str(user.pk), kind=LoginKind.USERNAME, name=username)
    if email:
        if email_taken_elsewhere(email, hospital):
            kept = False
        else:
            try:
                with transaction.atomic(using=REGISTRY):
                    LoginName.objects.create(hospital=hospital, user_id=str(user.pk), kind=LoginKind.EMAIL, name=email)
            except IntegrityError:   # another hospital took this email a moment ago (one email = one hospital)
                kept = False
        if not kept:
            log.warning('sign-in directory: %s at %s left out, it belongs to another hospital', email, hospital.code)
    return kept


def forget_user(user, hospital=None, user_id=None):
    hospital = hospital or current_hospital()
    if hospital is not None and hospital.pk:
        LoginName.objects.filter(hospital=hospital, user_id=str(user_id if user_id is not None else user.pk)).delete()


class Ambiguous(Exception):
    """A username used at more than one hospital: the person signs in with their email instead."""


def find_hospital(typed):
    """The active hospital a typed email/username belongs to, or None. Raises Ambiguous for a username found at more
    than one hospital (emails are one-hospital by rule)."""
    t = _norm(typed)
    if not t:
        return None
    rows = LoginName.objects.filter(name=t, hospital__status=HospitalStatus.ACTIVE)
    # an email decides first: another hospital's username that happens to equal it must not make it ambiguous
    ids = set(rows.filter(kind=LoginKind.EMAIL).values_list('hospital_id', flat=True)) \
        or set(rows.filter(kind=LoginKind.USERNAME).values_list('hospital_id', flat=True))
    if len(ids) > 1:
        raise Ambiguous(t)
    return Hospital.objects.filter(pk=ids.pop()).first() if ids else None


def rebuild(hospital):
    """Fill the directory for one hospital from its own logins. Returns the emails that already belong to another
    hospital (those are left out and reported, never moved)."""
    from apps.accounts.models import User
    conflicts = []
    LoginName.objects.filter(hospital=hospital).delete()
    with use_hospital(hospital):
        users = list(User.objects.all().only('id', 'email', 'username'))
    for u in users:
        if not sync_user(u, hospital):   # left out and reported, never moved
            conflicts.append(_norm(u.email))
    return conflicts
