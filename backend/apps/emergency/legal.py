"""The ED MLC register (emergency plan phase 6, rule E9). Every MLC visit has one `EdLegal` record, opened with the
visit (police / brought dead / flagged at arrival) or when a clinician marks it MLC later; it is never closed or
deleted. The step every MLC must reach is the police intimation (station + officer + time). On admission the record is
copied into the IPD MLC record so the ward has the same police details."""
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.organization.numbering import next_doc

from .models import ArrivalMode, EdLegal, EdVisit, IncidentType
from .services import EdError, _audit, _who

TEXT = ('incident_location', 'brought_by_name', 'brought_by_phone', 'injury_nature', 'evidence_description')
CAMEL = {'incidentType': 'incident_type', 'incidentAt': 'incident_at', 'incidentLocation': 'incident_location',
         'broughtByName': 'brought_by_name', 'broughtByPhone': 'brought_by_phone', 'injuryNature': 'injury_nature',
         'evidenceSealed': 'evidence_sealed', 'evidenceDescription': 'evidence_description'}


def legal_of(visit):
    try:
        return visit.legal
    except EdLegal.DoesNotExist:
        return None


def open_record(visit, by):
    """The visit's MLC record, opened if it has none (idempotent)."""
    rec = legal_of(visit)
    if rec:
        return rec
    rec = EdLegal.objects.create(
        visit=visit, opened_by=by, mlc_number=next_doc(EdLegal, 'mlc_number', f"ED-MLC-{timezone.localtime():%Y}-", 4),
        incident_type=IncidentType.BROUGHT_DEAD if visit.arrival_mode == ArrivalMode.BROUGHT_DEAD else IncidentType.OTHER,
        brought_by_name=visit.attendant_name, brought_by_phone=visit.attendant_phone)
    _audit('ED_MLC_OPENED', visit, by, mlc=rec.mlc_number)
    return rec


@transaction.atomic
def mark_mlc(visit, by, data):
    """Make the visit an MLC (it cannot be un-made) and record the incident details given."""
    visit = EdVisit.objects.select_for_update().get(pk=visit.pk)
    if not visit.is_mlc:
        visit.is_mlc = True
        visit.save(update_fields=['is_mlc', 'updated_at'])
    rec = open_record(visit, by)
    changed = []
    for key, field in CAMEL.items():
        if key not in data:
            continue
        value = data[key]
        if field == 'incident_type':
            if value not in IncidentType.values:
                raise EdError('Unknown incident type.')
        elif field == 'incident_at':
            value = parse_datetime(str(value)) if value else None
            if value and timezone.is_naive(value):
                value = timezone.make_aware(value)
            if value and value > timezone.now():
                raise EdError('The incident time cannot be in the future.')
        elif field == 'evidence_sealed':
            value = bool(value)
        else:
            value = str(value or '').strip()[:200 if field != 'injury_nature' and field != 'evidence_description' else 2000]
        setattr(rec, field, value)
        changed.append(field)
    rec.save()
    _audit('ED_MLC_UPDATED', visit, by, mlc=rec.mlc_number, fields=changed)
    return rec


@transaction.atomic
def intimate(visit, by, station, officer, at=None):
    """The police were told: station, officer (name / badge) and when. Corrections add to the audit trail."""
    if not visit.is_mlc:
        raise EdError('This visit is not an MLC.')
    station, officer = (station or '').strip()[:120], (officer or '').strip()[:120]
    if not station or not officer:
        raise EdError('Police station and the officer informed are required.')
    when = parse_datetime(str(at)) if at else timezone.now()
    if not when:
        raise EdError('Intimation time must be a date and time.')
    if timezone.is_naive(when):
        when = timezone.make_aware(when)
    if when > timezone.now():
        raise EdError('The intimation time cannot be in the future.')
    rec = EdLegal.objects.select_for_update().get(pk=open_record(visit, by).pk)
    previous = rec.intimated_at
    rec.police_station, rec.officer, rec.intimated_at, rec.intimated_by = station, officer, when, by
    rec.save()
    _audit('ED_POLICE_INTIMATED', visit, by, mlc=rec.mlc_number, station=station, officer=officer,
           corrected=bool(previous))
    return rec


def carry_to_ipd(visit, admission):
    """Admitted from ED: fill the IPD MLC record (raised by the admission) from the ED register where it is blank."""
    rec = legal_of(visit)
    record = getattr(admission, 'mlc_record', None) if rec else None
    if not record:
        return
    pairs = {'incident_location': rec.incident_location, 'brought_by_name': rec.brought_by_name,
             'brought_by_phone': rec.brought_by_phone, 'police_station_name': rec.police_station,
             'constable_name_badge': rec.officer, 'injury_nature': rec.injury_nature,
             'evidence_description': rec.evidence_description}
    for field, value in pairs.items():
        if value and not getattr(record, field):
            setattr(record, field, value)
    if rec.incident_at and not record.incident_date_time:
        record.incident_date_time = rec.incident_at
    if rec.intimated_at and not record.intimation_sent_at:
        record.intimation_sent_at = rec.intimated_at
    record.evidence_sealed = record.evidence_sealed or rec.evidence_sealed
    record.clinical_notes_sealed = (record.clinical_notes_sealed or f'From Emergency {visit.ed_number} · {rec.mlc_number}')
    record.save()


def legal_json(rec):
    if not rec:
        return None
    return {'mlcNumber': rec.mlc_number, 'incidentType': rec.incident_type, 'incidentLabel': rec.get_incident_type_display(),
            'incidentAt': rec.incident_at, 'incidentLocation': rec.incident_location, 'broughtByName': rec.brought_by_name,
            'broughtByPhone': rec.brought_by_phone, 'injuryNature': rec.injury_nature, 'evidenceSealed': rec.evidence_sealed,
            'evidenceDescription': rec.evidence_description, 'policeStation': rec.police_station, 'officer': rec.officer,
            'intimatedAt': rec.intimated_at, 'intimatedBy': _who(rec.intimated_by), 'openedAt': rec.opened_at,
            'openedBy': _who(rec.opened_by)}


def register(pending_only=False):
    qs = EdLegal.objects.select_related('visit', 'visit__patient', 'intimated_by', 'opened_by')
    if pending_only:
        qs = qs.filter(intimated_at__isnull=True)
    return [{**legal_json(r), 'visitId': str(r.visit_id), 'edNumber': r.visit.ed_number, 'state': r.visit.state,
             'patientName': f'{r.visit.patient.first_name} {r.visit.patient.last_name}'.strip(),
             'uhid': r.visit.patient.uhid} for r in qs[:300]]
