"""OPD records that used to live only in the browser (integration plan Job A, 7 Dec 2026), now saved in the hospital's
own database. Each record carries `client_ref`, the id the browser gave it: sending it again (a retry, or the one-time
move of old browser data) returns the saved record instead of a second copy. Records are append-only.

Task 1: nurse handovers (SBAR) between OPD nursing shifts.
Task 2: patient documents (outside reports a patient brings), their files in the private file store."""
import hashlib
import logging
import re
import uuid
from datetime import date, datetime, time, timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError

from apps.audit.models import AuditLog
from . import services
from .files import OWNER_TYPE, SAVING
from .models import ContactKind, DocumentCategory, HandoverShift, OpdNurseHandover, OpdPatientContact, OpdPatientDocument

log = logging.getLogger(__name__)

HANDOVER_ROLES = services.NURSE | services.ADMINS
DOCUMENT_ROLES = services.RECEPTION | services.NURSE | services.DOCTOR_LEVEL | services.ADMINS
SHOWN_ROLES = services.DOCTOR_LEVEL | services.ADMINS
SCAN_READ_ROLES = services.NURSE | services.DOCTOR_LEVEL | services.ADMINS   # opening a document's scan (not reception)
RX_HISTORY_ROLES = DOCUMENT_ROLES   # prescription history: OPD reception, OPD nurses, the doctor's desk, admins
CONTACT_ROLES = services.DOCTOR_LEVEL | services.ADMINS   # the chamber desk: doctor and doctor's assistant
# departments whose nurses work in their own workspace, never on the OPD desks (organization/home.py DEPARTMENT_ROUTE)
OWN_WORKSPACE_DEPARTMENTS = {'IPD_WARD', 'EMERGENCY', 'SURGERY'}
MAX_TEXT = 20000
MOVE_WINDOW_DAYS = 365   # how far back an old browser record may be dated when it is moved
# Browser-only saving ended on 7 Dec 2026 (Job A): a moved record is always older than that. One dated on or after it
# is a new record pretending to be old, so it is refused (security review, 8 Dec 2026).
MOVE_CUTOVER = date(2026, 12, 7)
DAY = re.compile(r'^\d{4}-\d{2}-\d{2}$')


class ReplayConflict(APIException):
    """The browser's reference was already used: by someone else, or for a different record."""
    status_code = 409
    default_detail = 'This record was already saved with different details. Nothing was changed.'
    default_code = 'replay_conflict'


def who(u):
    return (u.get_full_name() or u.username) if u else ''


def _opd_nurse(user):
    """Every nurse has the one NURSE role; a nurse assigned to a department with its own workspace (wards, ED, OT) does
    not work the OPD desks. Unassigned nurses (the general OPD), OPD and clinic nurses do."""
    from apps.organization.models import StaffDepartmentAssignment
    codes = set(StaffDepartmentAssignment.objects.filter(user=user, is_active=True).values_list('department__code', flat=True))
    return not codes or not codes <= OWN_WORKSPACE_DEPARTMENTS


def allowed(user, roles):
    """OPD-scoped role rule: a Department Admin counts only when assigned to OPD; a nurse only when not posted solely to
    a ward, ED or OT."""
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    role = services._role(user)
    return services._is_admin(user) or (role in roles and (role != 'NURSE' or _opd_nurse(user)))


def require(user, roles, message):
    """Role check first, before any lookup or validation."""
    if not allowed(user, roles):
        raise PermissionDenied(message)


def _flag(data, field):
    v = data.get(field)
    return v is True or (isinstance(v, str) and v.strip().lower() == 'true')


def parse_day(raw, field='date'):
    if not raw:
        return timezone.localdate()
    try:
        if not DAY.match(raw):
            raise ValueError
        d = date.fromisoformat(raw)
        if d.year < 2000:   # a far-past day overflows the time-zone maths further on
            raise ValueError
        return d
    except ValueError:
        raise ValidationError({field: ['Use the date as YYYY-MM-DD.']})


def _text(data, field, errors, required=False, limit=MAX_TEXT):
    value = data.get(field, '')
    if value is None:
        value = ''
    if not isinstance(value, str):
        errors[field] = ['Must be text.']
        return ''
    value = value.strip()
    if required and not value:
        errors[field] = ['This field is required.']
    elif len(value) > limit:
        errors[field] = [f'At most {limit} characters.']
    return value


def _client_ref(data, errors):
    return _text(data, 'clientRef', errors, required=True, limit=64)


def _find(model, user, client_ref):
    return model.objects.filter(saved_by=user, client_ref=client_ref).first()


def _create_once(model, user, client_ref, same, build, imported=False):
    """Create once per (saving user, `client_ref`). A replay with the same content returns the saved row
    (created=False); the same reference with different content is a conflict, and nothing is written.
    Old browser data sits on a shared PC, so the one-time move can run again under another user: a moved record that
    is already saved with the same reference and the same content is returned, whoever moved it first."""
    def existing():
        found = _find(model, user, client_ref)
        if found is not None and not same(found):
            log.warning('opd record replay refused: %s %s by user %s', model.__name__, client_ref, user.id)
            raise ReplayConflict()
        return found

    found = existing()
    if found:
        return found, False
    if imported:
        for other in model.objects.filter(client_ref=client_ref, imported=True)[:20]:
            if same(other):
                return other, False
    try:
        with transaction.atomic():
            return build(), True
    except IntegrityError:   # a second request with the same reference won the race
        found = existing()
        if found:
            return found, False
        raise


# ---------- Task 1: nurse handovers ----------

def _moved_time(data, errors, field='at'):
    raw = data.get(field)
    try:
        at = datetime.fromisoformat(raw) if isinstance(raw, str) else None
    except ValueError:
        at = None
    if at is None or timezone.is_naive(at):
        errors[field] = ['Give the time it was written, with its time zone.']
        return None
    now = timezone.now()
    if at > now + timedelta(minutes=5) or at < now - timedelta(days=MOVE_WINDOW_DAYS):
        errors[field] = [f'The time must be in the last {MOVE_WINDOW_DAYS} days, not in the future.']
        return None
    if timezone.localtime(at).date() >= MOVE_CUTOVER:
        errors[field] = [f'A moved record must be from before {MOVE_CUTOVER:%d %b %Y}, when this browser stopped keeping records.']
        return None
    return at


def _checklist(data, errors):
    raw = data.get('checklist')
    raw = {} if raw is None else raw
    if not isinstance(raw, dict) or len(raw) > 50 or not all(isinstance(k, str) and len(k) <= 60 and isinstance(v, bool) for k, v in raw.items()):
        errors['checklist'] = ['Must be a list of yes/no items (at most 50).']
        return {}
    return raw


def _counts(data, errors):
    raw = data.get('counts')
    raw = {} if raw is None else raw
    ok = isinstance(raw, dict) and len(raw) <= 20 and all(
        isinstance(k, str) and len(k) <= 40 and isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 100000 for k, v in raw.items())
    if not ok:
        errors['counts'] = ['Must be whole numbers of 0 or more (at most 20).']
        return {}
    return raw


def create_handover(user, data):
    """Save one handover. A live save is signed by the signed-in nurse, now. A moved old browser record (`imported`:
    true) keeps the author (`from`) and time (`at`) written on it. Returns (handover, created)."""
    if not isinstance(data, dict):
        raise ValidationError({'detail': ['Send the handover as an object.']})
    errors = {}
    ref = _client_ref(data, errors)
    shift = data.get('shift')
    if shift not in HandoverShift.values:
        errors['shift'] = ['Choose MORNING, EVENING or NIGHT.']
    fields = {
        'to_name': _text(data, 'to', errors, required=True, limit=120),
        'situation': _text(data, 'situation', errors, required=True),
        'background': _text(data, 'background', errors),
        'assessment': _text(data, 'assessment', errors),
        'recommendation': _text(data, 'recommendation', errors),
        'exceptions': _text(data, 'exceptions', errors),
        'checklist': _checklist(data, errors),
        'counts': _counts(data, errors),
    }
    imported = _flag(data, 'imported')
    if imported:
        fields['from_name'] = _text(data, 'from', errors, required=True, limit=120)
        at = _moved_time(data, errors)
    else:
        fields['from_name'] = who(user)[:120]
        at = None
    if errors:
        raise ValidationError(errors)

    def same(h):   # a live save's author is the saver: a name corrected between a save and its retry is not a conflict
        compared = {k: v for k, v in fields.items() if imported or k != 'from_name'}
        return (h.shift == shift and h.imported == imported and all(getattr(h, k) == v for k, v in compared.items())
                and (not imported or h.at == at))

    def build():
        h = OpdNurseHandover.objects.create(client_ref=ref, shift=shift, saved_by=user, imported=imported,
                                            **({'at': at} if imported else {}), **fields)
        AuditLog.objects.create(action='OPD_HANDOVER_SAVED', entity_name='OpdNurseHandover', entity_id=str(h.id), performed_by=user,
                                details={'shift': shift, 'to': fields['to_name'], 'from': fields['from_name'], 'imported': imported})
        log.info('opd handover saved: %s (%s, imported=%s) by user %s', h.id, shift, imported, user.id)
        return h

    return _create_once(OpdNurseHandover, user, ref, same, build, imported)


def handovers_on(day):
    """That day's handovers in the hospital's time zone, newest first (a range keeps the index on `at` usable)."""
    start = timezone.make_aware(datetime.combine(day, time.min))
    return OpdNurseHandover.objects.filter(at__gte=start, at__lt=start + timedelta(days=1)).select_related('saved_by')[:500]


def handovers_since(day):
    """Every handover from that day on, newest first (the station's recent list)."""
    start = timezone.make_aware(datetime.combine(day, time.min))
    return OpdNurseHandover.objects.filter(at__gte=start).select_related('saved_by')[:500]


def handover_dict(h):
    return {'id': str(h.id), 'clientRef': h.client_ref, 'at': h.at.isoformat(), 'shift': h.shift, 'from': h.from_name, 'to': h.to_name,
            'situation': h.situation, 'background': h.background, 'assessment': h.assessment, 'recommendation': h.recommendation,
            'checklist': h.checklist, 'exceptions': h.exceptions, 'counts': h.counts, 'imported': h.imported, 'savedBy': who(h.saved_by),
            'receivedAt': h.received_at.isoformat()}


# ---------- Task 2: patient documents ----------

def _patient(uhid, errors):
    """The patient by UHID. A temporary (ER) record merged into a real one leads to that one, so a retry or a moved old
    record written against the ER number still finds its patient."""
    from apps.patients.models import Patient
    p = Patient.objects.filter(uhid=uhid).first() if isinstance(uhid, str) and uhid.strip() else None
    for _ in range(5):
        if p is None or not p.is_deleted or p.merged_into_id is None:
            break
        p = p.merged_into
    if p is None or p.is_deleted:
        errors['uhid'] = ['No patient with this UHID.']
    return p


def _report_date(data, errors):
    raw = data.get('reportDate')
    try:
        if not isinstance(raw, str) or not DAY.match(raw):
            raise ValueError
        d = date.fromisoformat(raw)
    except ValueError:
        errors['reportDate'] = ['Give the report date as YYYY-MM-DD.']
        return None
    if d > timezone.localdate():
        errors['reportDate'] = ['The report date cannot be in the future.']
        return None
    return d


def _sha256(upload):
    digest = hashlib.sha256()
    for chunk in upload.chunks():
        digest.update(chunk)
    upload.seek(0)
    return digest.hexdigest()


def _files_of(doc_ids):
    """The current (not withdrawn) file of each document: {document id: StoredFile}."""
    from apps.documents.models import StoredFile
    out = {}
    for f in StoredFile.objects.filter(owner_type=OWNER_TYPE, owner_id__in=[str(i) for i in doc_ids],
                                       withdrawn_at__isnull=True).order_by('version', 'uploaded_at', 'id'):
        out[f.owner_id] = f   # the newest version wins
    return out


def create_document(user, data, upload=None):
    """Record one patient document, with its file when one is sent; a refused file saves nothing. A moved old browser
    record (`imported`) keeps the uploader and times written on it. Returns (document, created)."""
    from apps.documents import services as files
    if not hasattr(data, 'get') or isinstance(data, (list, str)):
        raise ValidationError({'detail': ['Send the document as an object.']})
    errors = {}
    ref = _client_ref(data, errors)
    patient = _patient(data.get('uhid'), errors)
    category = data.get('category')
    if category not in DocumentCategory.values:
        errors['category'] = [f'Choose one of: {", ".join(DocumentCategory.values)}.']
    fields = {
        'title': _text(data, 'title', errors, required=True, limit=200),
        'source': _text(data, 'source', errors, limit=120),
        'note': _text(data, 'note', errors),
        'doctor': _text(data, 'doctor', errors, limit=120),
        'report_date': _report_date(data, errors),
    }
    imported = _flag(data, 'imported')
    times = {}
    if imported:
        fields['uploaded_by_name'] = _text(data, 'uploadedBy', errors, required=True, limit=120)
        times['uploaded_at'] = _moved_time(data, errors, 'uploadedAt')
        if data.get('shownToDoctorAt') and not allowed(user, SHOWN_ROLES):
            # as a live save: only the doctor's desk records that the doctor saw a report
            errors['shownToDoctorAt'] = ["Only the doctor's desk records when the doctor saw a report."]
        elif data.get('shownToDoctorAt'):
            times['shown_to_doctor_at'] = _moved_time(data, errors, 'shownToDoctorAt')
            if times['uploaded_at'] and times['shown_to_doctor_at'] and times['shown_to_doctor_at'] < times['uploaded_at']:
                errors['shownToDoctorAt'] = ['It cannot be shown to the doctor before it was uploaded.']
    else:
        fields['uploaded_by_name'] = who(user)[:120]
    if errors:
        raise ValidationError(errors)
    sha = _sha256(upload) if upload else None

    def same(d):
        f = _files_of([d.id]).get(str(d.id))
        return (d.patient_id == patient.id and d.category == category and d.imported == imported
                and all(getattr(d, k) == v for k, v in {**fields, **times}.items() if imported or k != 'uploaded_by_name')
                and (f.sha256 if f else None) == sha)

    def build():
        d = OpdPatientDocument.objects.create(client_ref=ref, saved_by=user, imported=imported, patient=patient, category=category,
                                              **fields, **times)
        if upload:
            token = SAVING.set(True)
            try:
                files.upload(user, OWNER_TYPE, d.id, upload, kind=category)
            except ValueError as e:     # wrong type, not a real PDF/JPG/PNG, too large, empty: nothing is kept
                raise ValidationError({'file': [str(e)]})
            except PermissionError as e:
                raise PermissionDenied(str(e))
            finally:
                SAVING.reset(token)
        AuditLog.objects.create(action='OPD_DOCUMENT_SAVED', entity_name='OpdPatientDocument', entity_id=str(d.id), performed_by=user,
                                details={'uhid': patient.uhid, 'category': category, 'file': bool(upload), 'imported': imported})
        log.info('opd document saved: %s for %s (file=%s, imported=%s) by user %s', d.id, patient.uhid, bool(upload), imported, user.id)
        return d

    return _create_once(OpdPatientDocument, user, ref, same, build, imported)


def documents_for(uhid):
    errors = {}
    patient = _patient(uhid, errors)
    if errors:
        raise ValidationError(errors)
    docs = list(patient.opd_documents.select_related('saved_by')[:500])
    files = _files_of([d.id for d in docs])
    return [document_dict(d, files.get(str(d.id)), patient) for d in docs]


def documents_since(day):
    """Documents filed from that day on, every patient, newest first: the chamber desk picks its doctor's and today's
    patients' from this list."""
    start = timezone.make_aware(datetime.combine(day, time.min))
    docs = list(OpdPatientDocument.objects.filter(uploaded_at__gte=start).select_related('patient', 'saved_by')[:500])
    files = _files_of([d.id for d in docs])
    return [document_dict(d, files.get(str(d.id))) for d in docs]


def may_mark_shown(user, patient) -> bool:
    """Task 5 (11 Dec 2026), tightened after the security review (12 Dec 2026, user decision): a doctor who has seen
    this patient in OPD (a visit not cancelled or missed) or holds a current place on their inpatient care team, or a
    doctor's assistant actively linked to such a doctor. Nobody else, admins included: it records a clinical fact."""
    role = services._role(user)   # OPD-scoped role, as every OPD check
    if role not in services.DOCTOR_LEVEL:
        return False
    from apps.ipd.models import CareTeamMember
    from .models import AssistantAssignment, OpdVisit, VisitStatus
    treating = set(OpdVisit.objects.filter(patient=patient, doctor__isnull=False)
                   .exclude(status__in=[VisitStatus.CANCELLED, VisitStatus.NO_SHOW]).values_list('doctor__user_id', flat=True))
    treating |= set(CareTeamMember.objects.filter(admission__patient=patient, ended_at__isnull=True).values_list('user_id', flat=True))
    if role in services.DOCTORS:
        return user.id in treating
    return AssistantAssignment.objects.filter(assistant=user, active=True, doctor__user_id__in=treating).exists()


def mark_shown(user, doc_id):
    """The doctor has seen it (or the assistant showed it): the first time is kept."""
    from rest_framework.exceptions import NotFound
    try:
        doc_id = uuid.UUID(str(doc_id))
    except ValueError:
        raise NotFound('No such patient document.')
    d = OpdPatientDocument.objects.filter(id=doc_id).select_related('patient', 'saved_by').first()
    if d is None:
        raise NotFound('No such patient document.')
    if not may_mark_shown(user, d.patient):
        raise PermissionDenied("Only this patient's doctor can mark it as seen.")
    if OpdPatientDocument.objects.filter(id=d.id, shown_to_doctor_at__isnull=True).update(shown_to_doctor_at=timezone.now(), shown_by=user):
        AuditLog.objects.create(action='OPD_DOCUMENT_SHOWN', entity_name='OpdPatientDocument', entity_id=str(d.id), performed_by=user,
                                details={'uhid': d.patient.uhid})
        d.refresh_from_db()
    return document_dict(d, _files_of([d.id]).get(str(d.id)), d.patient)


def document_dict(d, f=None, patient=None):
    p = patient or d.patient
    return {'id': str(d.id), 'clientRef': d.client_ref, 'uhid': p.uhid, 'patientName': f'{p.first_name} {p.last_name}'.strip(),
            'title': d.title, 'category': d.category, 'source': d.source, 'reportDate': d.report_date.isoformat(), 'note': d.note,
            'doctor': d.doctor, 'uploadedBy': d.uploaded_by_name, 'uploadedAt': d.uploaded_at.isoformat(), 'imported': d.imported,
            'savedBy': who(d.saved_by), 'receivedAt': d.received_at.isoformat(),
            'shownToDoctorAt': d.shown_to_doctor_at.isoformat() if d.shown_to_doctor_at else None,
            'file': {'id': str(f.id), 'name': f.original_name, 'type': f.content_type, 'size': f.size} if f else None}


# ---------- Task 3: patient contacts (the chamber assistant's log) ----------

CONTACT_DAYS = 30      # what the assistant's screens look back over by default
MAX_CONTACTS = 2000
MAX_REFS = 500


def create_contact(user, data):
    """Log one contact with a patient. A live entry is by the signed-in user, now; a moved old browser entry
    (`imported`: true) keeps who did it (`by`) and when (`at`). Returns (contact, created)."""
    if not isinstance(data, dict):
        raise ValidationError({'detail': ['Send the entry as an object.']})
    errors = {}
    ref = _client_ref(data, errors)
    patient = _patient(data.get('uhid'), errors)
    kind = data.get('kind')
    if kind not in ContactKind.values:
        errors['kind'] = [f'Choose one of: {", ".join(ContactKind.values)}.']
    fields = {'ref': _text(data, 'ref', errors, required=True, limit=64), 'note': _text(data, 'note', errors, limit=2000)}
    imported = _flag(data, 'imported')
    if imported:
        by_name = _text(data, 'by', errors, required=True, limit=120)
        at = _moved_time(data, errors)
    else:
        by_name, at = who(user)[:120], None
    if errors:
        raise ValidationError(errors)

    def same(c):   # a live entry's author is the saver: a name corrected between a save and its retry is not a conflict
        return (c.patient_id == patient.id and c.kind == kind and c.imported == imported
                and all(getattr(c, k) == v for k, v in fields.items()) and (not imported or (c.by_name, c.at) == (by_name, at)))

    def build():
        c = OpdPatientContact.objects.create(client_ref=ref, saved_by=user, imported=imported, patient=patient, kind=kind,
                                             by_name=by_name, **({'at': at} if imported else {}), **fields)
        AuditLog.objects.create(action='OPD_CONTACT_SAVED', entity_name='OpdPatientContact', entity_id=str(c.id), performed_by=user,
                                details={'uhid': patient.uhid, 'kind': kind, 'ref': fields['ref'], 'imported': imported})
        log.info('opd contact saved: %s (%s %s for %s, imported=%s) by user %s', c.id, kind, fields['ref'], patient.uhid, imported, user.id)
        return c

    return _create_once(OpdPatientContact, user, ref, same, build, imported)


def contacts_since(raw):
    """The OPD's contact log from that day (default the last 30 days), newest first."""
    since = parse_day(raw, 'since') if raw else timezone.localdate() - timedelta(days=CONTACT_DAYS)
    start = timezone.make_aware(datetime.combine(since, time.min))
    return OpdPatientContact.objects.filter(at__gte=start).select_related('patient', 'saved_by')[:MAX_CONTACTS]


def contacts_for_refs(raw):
    """Every contact about these lab orders / follow-ups / appointments, however old: the screens use it to show
    whether a patient was already told or reminded."""
    refs = sorted({r.strip() for r in (raw or '').split(',') if r.strip()})
    if len(refs) > MAX_REFS:
        raise ValidationError({'refs': [f'Ask for at most {MAX_REFS} at a time.']})
    return OpdPatientContact.objects.filter(ref__in=refs).select_related('patient', 'saved_by')[:MAX_CONTACTS]


def contact_dict(c):
    return {'id': str(c.id), 'clientRef': c.client_ref, 'kind': c.kind, 'ref': c.ref, 'uhid': c.patient.uhid, 'at': c.at.isoformat(),
            'by': c.by_name, 'note': c.note, 'imported': c.imported, 'savedBy': who(c.saved_by), 'receivedAt': c.received_at.isoformat()}
