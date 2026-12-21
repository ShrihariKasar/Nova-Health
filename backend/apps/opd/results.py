"""Results follow the patient (decided 12 Nov 2026).

A signed report (an approved lab report, a signed radiology report) for an OPD visit waits on the patient until a doctor
marks it reviewed. Whoever deals with the patient next sees it: the front desk, nurse and doctor assistant only that a
report is ready; a doctor the full report and the Reviewed button. The doctor's assistant and the department's nurse may
read it too (12 Nov 2026), fetched one at a time and logged; the front desk never. Any doctor who sees the patient may review it; until then it also stays on the ordering doctor's "Results to
review" list, so a patient who never comes back is not forgotten. The doctor assistant keeps that list moving for the
doctors they assist (without the findings): reminds the doctor, calls the patient back, books the follow-up, and notes
each call; a report waiting OVERDUE_DAYS turns red. Only a doctor marks a report reviewed. Critical findings keep their
own call-back."""
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from .models import OpdVisit, ResultFollowUpNote, ResultReview

DOCTORS = {RoleType.DOCTOR, RoleType.SURGEON}
DESK = {RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR, RoleType.NURSE, RoleType.DOCTOR_ASSISTANT}
WINDOW_DAYS = 90   # older unreviewed reports are history, not a banner
OVERDUE_DAYS = 3   # waiting this long without review: red on the assistant's and doctor's lists


def _name(u):
    return (u.get_full_name() or u.username) if u else ''


def _visits(ids):
    return {str(v.id): v for v in OpdVisit.objects.filter(id__in=[i for i in ids if i and len(i) == 36]).select_related('doctor__user', 'clinic')}


def _reports(patient=None, doctor=None, reviewed_too=False):
    """Signed OPD reports in the window, not reviewed (or every one, with `reviewed_too`):
    [{kind, id, test, signed_at, ordered_by(DoctorProfile), visit, review, ...}]."""
    from apps.lab.models import LabReport
    from apps.radiology.models import RadiologyReport
    since = timezone.now() - timedelta(days=3650 if reviewed_too else WINDOW_DAYS)
    reviews = {(r.kind, r.ref_id): r for r in ResultReview.objects.select_related('reviewed_by')}
    done = set() if reviewed_too else set(reviews)
    out = []
    labs = LabReport.objects.filter(approved_at__gte=since).select_related('order__patient', 'order__test', 'order__doctor__user')
    rads = (RadiologyReport.objects.filter(status='SIGNED', signed_at__gte=since, order__source='OPD')
            .select_related('order__patient', 'order__study', 'signed_by'))
    if patient is not None:
        labs, rads = labs.filter(order__patient=patient), rads.filter(order__patient=patient)
    labs, rads = list(labs), list(rads)
    visits = _visits([r.order.encounter_id or '' for r in labs] + [r.order.visit_id for r in rads])
    for r in labs:
        v = visits.get(r.order.encounter_id or '')
        if not v or ('LAB', str(r.id)) in done:
            continue   # only reports of OPD visits
        out.append({'kind': 'LAB', 'id': str(r.id), 'patient': r.order.patient, 'test': r.order.test.name if r.order.test_id else 'Lab test',
                    'signed_at': r.approved_at, 'ordered_by': r.order.doctor or v.doctor, 'visit': v, 'report': r,
                    'review': reviews.get(('LAB', str(r.id))), 'source': 'OPD', 'admission': ''})
    for r in rads:
        v = visits.get(r.order.visit_id)
        if ('RADIOLOGY', str(r.id)) in done:
            continue
        out.append({'kind': 'RADIOLOGY', 'id': str(r.id), 'patient': r.order.patient, 'test': r.order.study.name,
                    'signed_at': r.signed_at, 'ordered_by': v.doctor if v else None, 'visit': v, 'report': r,
                    'review': reviews.get(('RADIOLOGY', str(r.id))), 'source': 'OPD', 'admission': ''})
    if doctor is not None:
        out = [x for x in out if x['ordered_by'] and x['ordered_by'].id == doctor.id]
    return sorted(out, key=lambda x: x['signed_at'], reverse=True)


OTHER_PLACE = {'IPD': 'IPD', 'ED': 'Emergency', 'WALK_IN': 'Walk-in'}


def _other_reports(patient=None, kind=None, ref_id=None):
    """Signed reports of tests done outside an OPD visit, shaped like `_reports()` items (plan B, 17 Dec 2026; Emergency
    and walk-in added by the patient-history plan): a lab report goes by its order's encounter — one of the patient's
    admissions → source 'IPD' (with the admission number), one of the patient's Emergency visits → 'ED', none → 'WALK_IN'
    (an outside prescription), anything else is left out; imaging goes by the order's source ('IPD' from the ward,
    'WALK_IN' from an outside prescription). Never reviewed from OPD. `kind` and `ref_id` narrow to one report."""
    import uuid

    from apps.emergency.models import EdVisit
    from apps.ipd.models import InpatientAdmission
    from apps.lab.models import LabReport
    from apps.radiology.models import RadiologyReport

    def _uuid(x):
        try:
            return str(uuid.UUID(str(x)))
        except (TypeError, ValueError):
            return None

    if patient is None and ref_id is None:
        raise ValueError('Name the patient or the report.')
    if ref_id is not None and not _uuid(ref_id):
        return []
    out = []
    if kind in (None, 'LAB'):
        labs = LabReport.objects.filter(approved_at__isnull=False).select_related('order__patient', 'order__test', 'order__doctor__user')
        labs = list(labs.filter(order__patient=patient) if ref_id is None else labs.filter(id=ref_id))
        encounters = {_uuid(r.order.encounter_id) for r in labs} - {None}
        owners = {r.order.patient_id for r in labs}
        numbers = {str(i): n for i, n in InpatientAdmission.objects.filter(id__in=encounters, patient_id__in=owners)
                   .values_list('id', 'admission_number')} if encounters else {}
        ed_visits = {str(i) for i in EdVisit.objects.filter(id__in=encounters, patient_id__in=owners).values_list('id', flat=True)} if encounters else set()
        for r in labs:
            enc = _uuid(r.order.encounter_id)
            if enc in numbers:
                source, number = 'IPD', numbers[enc]
            elif enc in ed_visits:
                source, number = 'ED', ''
            elif not (r.order.encounter_id or '').strip():
                source, number = 'WALK_IN', ''
            else:
                continue   # an OPD visit (listed by _reports) or another patient's encounter
            out.append({'kind': 'LAB', 'id': str(r.id), 'patient': r.order.patient, 'test': r.order.test.name if r.order.test_id else 'Lab test',
                        'signed_at': r.approved_at, 'ordered_by': r.order.doctor, 'visit': None, 'report': r, 'review': None,
                        'source': source, 'admission': number})
    if kind in (None, 'RADIOLOGY'):
        rads = (RadiologyReport.objects.filter(status='SIGNED', signed_at__isnull=False, order__source__in=('IPD', 'WALK_IN'))
                .select_related('order__patient', 'order__study', 'order__ordered_by__doctor_profile__user', 'signed_by'))
        rads = rads.filter(order__patient=patient) if ref_id is None else rads.filter(id=ref_id)
        for r in rads:
            out.append({'kind': 'RADIOLOGY', 'id': str(r.id), 'patient': r.order.patient, 'test': r.order.study.name,
                        'signed_at': r.signed_at, 'ordered_by': getattr(r.order.ordered_by, 'doctor_profile', None), 'visit': None,
                        'report': r, 'review': None, 'source': r.order.source, 'admission': ''})
    return sorted(out, key=lambda x: x['signed_at'], reverse=True)


def _findings(x):
    """The report itself: doctors only."""
    r = x['report']
    if x['kind'] == 'RADIOLOGY':
        return {'critical': r.critical, 'sections': [{'label': s.get('label', ''), 'text': s.get('text', '')} for s in (r.sections or []) if s.get('text')],
                'signedBy': _name(r.signed_by)}
    rows = list(r.order.results.all())
    return {'critical': any(getattr(x_, 'flag', '') in ('CRITICAL_LOW', 'CRITICAL_HIGH', 'CRITICAL') for x_ in rows),
            'values': [{'name': v.parameter_name, 'value': v.observed_value, 'unit': v.unit, 'range': v.reference_range,
                        'flag': v.flag, 'abnormal': v.is_abnormal} for v in rows],
            'remarks': r.pathologist_remarks or '', 'signedBy': r.signed_by_name or _name(r.approved_by)}


def _row(x, full):
    v = x['visit']
    row = {'kind': x['kind'], 'id': x['id'], 'test': x['test'], 'signedAt': x['signed_at'].isoformat(),
           'patient': f"{x['patient'].first_name} {x['patient'].last_name}".strip(), 'uhid': x['patient'].uhid,
           'orderedBy': f"Dr. {_name(x['ordered_by'].user)}" if x['ordered_by'] else '',
           'department': OTHER_PLACE.get(x.get('source')) or (v.clinic.name if v and v.clinic_id else 'OPD'),
           'visit': v.visit_number if v else '', 'source': x.get('source', 'OPD'), 'admission': x.get('admission', '')}
    waiting = (timezone.now() - x['signed_at']).days
    row.update({'daysWaiting': waiting, 'overdue': waiting >= OVERDUE_DAYS,
                'notes': [{'text': n.text, 'by': _name(n.written_by), 'at': n.written_at.isoformat()}
                          for n in ResultFollowUpNote.objects.filter(kind=x['kind'], ref_id=x['id']).select_related('written_by')]})
    if full:
        row['report'] = _findings(x)
    return row


def can_read(user, x):
    """Who reads the findings (12 Nov 2026): any doctor; the assistant of the ordering doctor; a nurse of the visit's
    department (a nurse posted to template departments reads theirs, the general OPD nurse the general OPD's). Never the
    front desk."""
    if user.role in DOCTORS:
        return True
    if user.role == RoleType.DOCTOR_ASSISTANT:
        return bool(x['ordered_by'] and x['ordered_by'].id in _assisted_doctor_ids(user))
    if x.get('source', 'OPD') != 'OPD':
        return False   # a stay, Emergency or walk-in report: the doctor and their assistant only (plan B, patient-history plan)
    if user.role == RoleType.NURSE:
        from apps.organization.clinics import desk_scope
        scope, v = desk_scope(user), x['visit']
        clinic = v.clinic.code if v and v.clinic_id else None
        return clinic in scope if scope is not None else clinic is None
    return False


def read(user, kind, ref_id):
    """The report itself, for a person allowed to read it. A nurse's or assistant's reading is logged."""
    found = next((x for x in _reports(reviewed_too=True) if x['kind'] == str(kind or '').upper() and x['id'] == str(ref_id)), None)
    if not found and str(kind or '').upper() in ('LAB', 'RADIOLOGY'):
        found = next(iter(_other_reports(kind=str(kind).upper(), ref_id=ref_id)), None)   # a stay, Emergency or walk-in test
    if not found:
        raise ValueError('No signed OPD report with that id.')
    if not can_read(user, found):
        raise PermissionError('You do not read this report: the doctor, their assistant or the department nurse does.')
    if user.role not in DOCTORS:
        AuditLog.objects.create(action='RESULT_VIEWED', entity_name=found['kind'], entity_id=found['id'], performed_by=user,
                                details={'test': found['test'], 'uhid': found['patient'].uhid, 'role': user.role})
    return _findings(found)


def for_patient(user, uhid):
    """What is waiting on this patient, at the level this person may see."""
    from apps.patients.models import Patient
    if user.role not in DOCTORS | DESK and user.role not in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN):
        raise PermissionError('Only the OPD desks see results waiting on a patient.')
    p = Patient.objects.filter(uhid__iexact=str(uhid or '')).first()
    if not p:
        return []
    full = user.role in DOCTORS
    return [{**_row(x, full), 'canRead': can_read(user, x)} for x in _reports(patient=p)]


def for_doctor(user):
    """The ordering doctor's safety net: reports of the tests they ordered that nobody has reviewed."""
    if user.role not in DOCTORS:
        raise PermissionError('Only a doctor has results to review.')
    doctor = getattr(user, 'doctor_profile', None)
    return [{**_row(x, True), 'canRead': True} for x in _reports(doctor=doctor)] if doctor else []


@transaction.atomic
def review(user, kind, ref_id, note=''):
    """A doctor marks a report reviewed (once; the first review stands). Clears it for everyone."""
    if user.role not in DOCTORS:
        raise PermissionError('Only a doctor marks a report reviewed.')
    kind = str(kind or '').upper()
    if kind not in ('LAB', 'RADIOLOGY'):
        raise ValueError('Unknown report kind.')
    found = next((x for x in _reports() if x['kind'] == kind and x['id'] == str(ref_id)), None)
    if not found:
        if ResultReview.objects.filter(kind=kind, ref_id=str(ref_id)).exists():
            raise ValueError('This report is already reviewed.')
        raise ValueError('No signed OPD report with that id.')
    try:
        r = ResultReview.objects.create(kind=kind, ref_id=str(ref_id), patient=found['patient'], reviewed_by=user,
                                        note=str(note or '').strip()[:255])
    except IntegrityError:
        raise ValueError('This report is already reviewed.')
    AuditLog.objects.create(action='RESULT_REVIEWED', entity_name='ResultReview', entity_id=str(r.id), performed_by=user,
                            details={'kind': kind, 'report': str(ref_id), 'test': found['test'], 'uhid': found['patient'].uhid,
                                     'ordered_by': _name(found['ordered_by'].user) if found['ordered_by'] else '', 'note': r.note})
    return r


def _assisted_doctor_ids(user):
    """The doctors this assistant works for: assigned by the OPD admin, or the doctors of their template departments."""
    from apps.organization.clinics import posted_clinic_doctors
    from .models import AssistantAssignment
    ids = set(AssistantAssignment.objects.filter(assistant=user, active=True).values_list('doctor_id', flat=True))
    return ids | {d.id for d in posted_clinic_doctors(user)}


def for_assistant(user):
    """The assistant's follow-up list: unreviewed reports of the doctors they assist, never the findings."""
    if user.role != RoleType.DOCTOR_ASSISTANT:
        raise PermissionError('This list is for the doctor assistant.')
    ids = _assisted_doctor_ids(user)
    return [{**_row(x, False), 'canRead': True} for x in _reports() if x['ordered_by'] and x['ordered_by'].id in ids]


@transaction.atomic
def add_note(user, kind, ref_id, text):
    """The assistant (or a doctor) notes a follow-up step: reminded the doctor, called the patient, booked a visit."""
    text = str(text or '').strip()
    if len(text) < 3:
        raise ValueError('Write what was done (at least 3 characters).')
    found = next((x for x in _reports() if x['kind'] == str(kind or '').upper() and x['id'] == str(ref_id)), None)
    if not found:
        raise ValueError('That report is not waiting for review.')
    if user.role == RoleType.DOCTOR_ASSISTANT:
        if not (found['ordered_by'] and found['ordered_by'].id in _assisted_doctor_ids(user)):
            raise PermissionError("Only the assistant of the ordering doctor follows this report up.")
    elif user.role not in DOCTORS:
        raise PermissionError('Only the doctor or their assistant follows a report up.')
    n = ResultFollowUpNote.objects.create(kind=found['kind'], ref_id=found['id'], text=text[:255], written_by=user)
    AuditLog.objects.create(action='RESULT_FOLLOW_UP_NOTED', entity_name='ResultFollowUpNote', entity_id=str(n.id), performed_by=user,
                            details={'kind': found['kind'], 'report': found['id'], 'uhid': found['patient'].uhid, 'text': n.text})
    return n


def history(user, uhid):
    """Every signed OPD report of this patient, reviewed or not (12 Nov 2026): reviewed by whom and when, and whether
    this person may open it again (GET /opd/results/<kind>/<id>). Findings are never in the list itself."""
    from apps.patients.models import Patient
    if user.role not in DOCTORS | DESK and user.role not in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN):
        raise PermissionError("Only the OPD desks see a patient's reports.")
    p = Patient.objects.filter(uhid__iexact=str(uhid or '')).first()
    if not p:
        return []
    found = _reports(patient=p, reviewed_too=True)
    from .past_stays import _may_read
    if _may_read(user):   # stay, Emergency and walk-in tests: only for those who see the stays (plan B, 17 Dec 2026)
        found = sorted(found + _other_reports(patient=p), key=lambda x: x['signed_at'], reverse=True)
    out = []
    for x in found:
        rv = x['review']
        out.append({**_row(x, False), 'canRead': can_read(user, x),
                    'reviewed': {'by': _name(rv.reviewed_by), 'at': rv.reviewed_at.isoformat(), 'note': rv.note} if rv else None})
    return out
