"""Sign-in safety (client onboarding Phase 2): a limit on wrong passwords, and every sign-in in the audit trail.

MAX_TRIES wrong passwords for one login lock it for LOCK_MINUTES. The count is kept per login whether the person typed
the email or the username, and for an ID that matches no login it is kept per typed ID, so the answer never tells an
outsider whether a login exists. A successful sign-in clears the count. Audit: SIGNED_IN, LOGIN_FAILED, LOGIN_LOCKED."""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.models import AuditLog

from .models import SignInThrottle
from core.client_ip import client_ip

MAX_TRIES = 5
LOCK_MINUTES = 15


def _user(typed):
    return User.objects.filter(Q(email__iexact=typed) | Q(username__iexact=typed)).first() if typed else None


def _key(typed, user):
    return f'user:{user.id}' if user else f'typed:{typed.lower()}'[:300]


def _ip(request):
    return client_ip(request)


def _audit(action, user, typed, request, **details):
    AuditLog.objects.create(action=action, entity_name='User', entity_id=str(user.id) if user else '', performed_by=user,
                            details={'typed': typed[:150], 'ip': _ip(request), **details})


def locked_seconds(typed):
    """Seconds this login must still wait, or 0."""
    typed = (typed or '').strip()
    if not typed:
        return 0
    t = SignInThrottle.objects.filter(key=_key(typed, _user(typed))).first()
    if not t or not t.locked_until:
        return 0
    return max(int((t.locked_until - timezone.now()).total_seconds()), 0)


@transaction.atomic
def failed(typed, request=None):
    """Record a wrong password. Returns (tries left, seconds locked): (0, n) when this failure locked the login."""
    typed = (typed or '').strip()
    if not typed:
        return MAX_TRIES, 0
    user = _user(typed)
    t, _ = SignInThrottle.objects.select_for_update().get_or_create(key=_key(typed, user))
    now = timezone.now()
    if t.locked_until and t.locked_until <= now:      # an old lock has run out: start counting again
        t.failures, t.locked_until = 0, None
    t.failures += 1
    if t.failures >= MAX_TRIES:
        t.locked_until = now + timedelta(minutes=LOCK_MINUTES)
        t.save()
        _audit('LOGIN_LOCKED', user, typed, request, failures=t.failures, minutes=LOCK_MINUTES)
        return 0, LOCK_MINUTES * 60
    t.save()
    _audit('LOGIN_FAILED', user, typed, request, failures=t.failures)
    return MAX_TRIES - t.failures, 0


def succeeded(typed, request=None):
    typed = (typed or '').strip()
    user = _user(typed)
    if not user:
        return
    SignInThrottle.objects.filter(key__in=[_key(typed, user), f'typed:{typed.lower()}'[:300]]).delete()
    _audit('SIGNED_IN', user, typed, request, role=user.role)


def wait_text(seconds):
    minutes = max((seconds + 59) // 60, 1)
    return f"Too many wrong passwords. Try again in {minutes} minute{'' if minutes == 1 else 's'}, or ask your Hospital Admin to reset your password."
