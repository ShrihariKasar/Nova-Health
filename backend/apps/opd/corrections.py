"""Corrections to a completed consultation (13 Nov 2026).

A completed consultation is never edited. A doctor who needs to correct or add to it writes an addendum: which part,
the correction, and why. It is dated, signed and shown under the original note, and never changed or removed. The
treating doctor writes it; so may the head of the visit's department (a clinic). Assistants do not: a correction is a
doctor's clinical statement. A wrong medicine still needs a new prescription; the addendum records why."""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog
from apps.clinical.models import Consultation, ConsultationAddendum

DOCTORS = {RoleType.DOCTOR, RoleType.SURGEON}
DAYS = 90   # the "Past consultations" list; older ones are reached through the patient's record


def _name(u):
    return (u.get_full_name() or u.username) if u else ''


def _mine(user):
    """Consultations this doctor may add to: their own, and their department's when they head it."""
    return Q(doctor__user=user) | Q(visit__clinic__head_user=user)


def can_add(user, c):
    if not (user and user.is_active and user.role in DOCTORS):
        return False
    if c.doctor_id and c.doctor.user_id == user.id:
        return True
    return bool(c.visit_id and c.visit.clinic_id and c.visit.clinic.head_user_id == user.id)


def _row(c, user):
    v = c.visit
    return {
        'id': str(c.id), 'patient': f'{c.patient.first_name} {c.patient.last_name}'.strip(), 'uhid': c.patient.uhid,
        'visit': v.visit_number if v else '', 'date': (v.visit_date.isoformat() if v else c.created_at.date().isoformat()),
        'department': v.clinic.name if v and v.clinic_id else 'OPD', 'doctor': _name(c.doctor.user) if c.doctor_id else '',
        'complaint': c.chief_complaint, 'history': c.history_of_present_illness or '', 'examination': c.physical_examination or '',
        'diagnosis': c.provisional_diagnosis, 'icd10': c.icd10_codes or [], 'advice': c.advice or '',
        'canAdd': can_add(user, c),
        'addenda': [{'id': str(a.id), 'part': a.part, 'partLabel': a.get_part_display(), 'text': a.text, 'reason': a.reason,
                     'by': _name(a.author), 'at': a.created_at.isoformat()} for a in c.addenda.all()],
    }


def _qs():
    return Consultation.objects.select_related('patient', 'doctor__user', 'visit__clinic').prefetch_related('addenda__author')


CAP = 300          # rows per answer; `more` says when the cap cut the list
MAX_SPAN = 366     # days in one From–To range


def _dates(date_from, date_to):
    """The From–To days (inclusive, hospital time), or None for the default last DAYS days. ValueError when wrong."""
    from datetime import date
    if not date_from and not date_to:
        return None
    if not (date_from and date_to):
        raise ValueError('Give both From and To.')
    try:
        d1, d2 = date.fromisoformat(str(date_from)), date.fromisoformat(str(date_to))
    except ValueError:
        raise ValueError('Dates are YYYY-MM-DD.')
    if d1 > d2:
        raise ValueError('From is after To.')
    if (d2 - d1).days + 1 > MAX_SPAN:
        raise ValueError('At most a year at a time.')
    return d1, d2


def mine(user, date_from=None, date_to=None):
    """A doctor's past consultations, newest first: the chosen From–To days (dates plan, 17 Dec 2026), or the last
    DAYS days when no dates are given (the old look). At most CAP rows."""
    if user.role not in DOCTORS:
        raise PermissionError('Only doctors see their past consultations.')
    span = _dates(date_from, date_to)
    qs = _qs().filter(_mine(user))
    if span:
        qs = qs.filter(created_at__date__gte=span[0], created_at__date__lte=span[1])
    else:
        qs = qs.filter(created_at__gte=timezone.now() - timedelta(days=DAYS))
    rows = list(qs.order_by('-created_at')[:CAP + 1])
    return {'consultations': [_row(c, user) for c in rows[:CAP]], 'more': len(rows) > CAP}


@transaction.atomic
def add(user, consultation_id, part, text, reason):
    c = _qs().filter(id=consultation_id).first()
    if not c:
        raise ValueError('That consultation does not exist.')
    if not can_add(user, c):
        raise PermissionError('Only the treating doctor or the head of the department adds a correction.')
    part = str(part or 'OTHER').upper()
    if part not in dict(ConsultationAddendum.PARTS):
        raise ValueError('Choose which part is corrected.')
    text, reason = (text or '').strip(), (reason or '').strip()
    if len(text) < 3:
        raise ValueError('Write the correction.')
    if len(reason) < 5:
        raise ValueError('Give the reason for the correction (at least 5 characters).')
    a = ConsultationAddendum.objects.create(consultation=c, part=part, text=text, reason=reason[:300], author=user)
    AuditLog.objects.create(action='CONSULTATION_ADDENDUM', entity_name='Consultation', entity_id=str(c.id), performed_by=user,
                            details={'addendum': str(a.id), 'part': part, 'uhid': c.patient.uhid, 'reason': a.reason,
                                     'visit': c.visit.visit_number if c.visit_id else ''})
    return _row(_qs().get(id=c.id), user)
