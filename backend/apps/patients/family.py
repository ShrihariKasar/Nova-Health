"""One mobile for a family (decision 18 Dec 2026): up to FAMILY_MAX patients may share one mobile number — a parent's
mobile for the children, a couple sharing a phone. The rule lives here, on the server, alone: the patient serializer
refuses the next one, and GET /patients/mobile/?phone= tells the front desk the limit, the count and who they are (the
screen keeps no copy of the limit).

Same mobile = the same last 10 digits, however it was typed (+91 95616 75700, 095616-75700, 9561675700). Only active
records count: not deleted, not merged into another record, not a temporary (unknown-patient) record.
"""
import re

FAMILY_MAX = 10
FULL_MESSAGE = f'This mobile already has {FAMILY_MAX} patients. Use another number.'


def last_ten(phone) -> str:
    """The last 10 digits of a mobile ('' when it has fewer than 10)."""
    digits = re.sub(r'\D', '', str(phone or ''))
    return digits[-10:] if len(digits) >= 10 else ''


def patients_on_mobile(phone, exclude_id=None):
    """Active patients on this mobile, newest first. One query: a stored number may hold spaces, so the database is
    narrowed by the last 4 digits and the last 10 digits are compared here."""
    from .models import Patient
    key = last_ten(phone)
    if not key:
        return []
    qs = (Patient.objects.filter(is_deleted=False, merged_into__isnull=True, is_temporary=False, phone_number__contains=key[-4:])
          .order_by('-created_at'))
    if exclude_id is not None:
        qs = qs.exclude(id=exclude_id)
    return [p for p in qs if last_ten(p.phone_number) == key]
