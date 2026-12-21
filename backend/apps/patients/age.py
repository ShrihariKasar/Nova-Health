"""An age is shown only when it is real (D6 / D8, 12 Dec 2026).

The birth date is stored as text ('YYYY-MM-DD'). A blank or unreadable date, one in the future, or one over 120 years
ago (an unidentified patient's placeholder 1900-01-01) gives None: the screen then says "Age not known".
"""
from datetime import date

from django.utils import timezone

MAX_AGE = 120


def age_from_dob(dob, today: date | None = None) -> int | None:
    if isinstance(dob, date):
        born = dob
    else:
        try:
            born = date.fromisoformat(str(dob or '').strip()[:10])
        except ValueError:
            return None
    today = today or timezone.localdate()
    if born > today:
        return None
    years = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return years if years <= MAX_AGE else None
