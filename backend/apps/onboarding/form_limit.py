"""Step 19 B3 (13 Dec 2026): the public forms (Register your hospital, Request access) are limited per address in a time
window, not by the wrong-password lock: FORM_LIMIT sends an hour, then the address waits for the window to end. Nothing
goes in the sign-in audit trail. The count is kept in the sign-in throttle table under a 'form:' key (no new table):
failures = sends in this window, locked_until = when the window ends."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from .models import SignInThrottle

FORM_LIMIT = 20
FORM_WINDOW_MINUTES = 60


@transaction.atomic
def take(key):
    """Count one send for this key. Returns 0 when it may go ahead, else the seconds until the window ends."""
    row, _ = SignInThrottle.objects.select_for_update().get_or_create(key=f'form:{key}'[:300])
    now = timezone.now()
    if not row.locked_until or row.locked_until <= now:      # a new window
        row.failures, row.locked_until = 0, now + timedelta(minutes=FORM_WINDOW_MINUTES)
    if row.failures >= FORM_LIMIT:
        return max(int((row.locked_until - now).total_seconds()), 1)
    row.failures += 1
    row.save(update_fields=['failures', 'locked_until', 'updated_at'])
    return 0
