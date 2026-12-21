"""OT Phase 3 — the pre-op checklist (spec §6.1 / O5, ot-plan D4 and D6).

Each item is recorded by the role the spec names, as a new PreOpRecord (never overwritten). Rules on top of the spec:
- D4 consent: patient, representative, or — only for an EMERGENCY case — a policy-based emergency exception with a
  reason code, a written justification and a second clinician; the exception is flagged for the OT in-charge's review.
  Consent is never covered by the receive-in-OT override.
- D6 verification: blood readiness is checked against the IPD transfusion record (cross-matched units) and the
  investigations item against the IPD Lab / Radiology orders (nothing pending, no unacknowledged critical value).
  A manual entry is allowed only for an EMERGENCY case, with a reason, and is marked MANUAL."""
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog

from .models import AnaesthesiaType, PreOpItem, PreOpRecord, SurgeryStatus, SurgeryUrgency
from .permissions import can_manage_masters, is_ot_member, ot_role
from .services import OtDenied, OtError, _get, _name

CLINICIANS = {RoleType.SURGEON, RoleType.DOCTOR, RoleType.ANESTHETIST}
RECORDERS = {
    PreOpItem.SURGICAL_CONSENT: {RoleType.SURGEON},
    PreOpItem.ANAESTHESIA_CONSENT: {RoleType.ANESTHETIST},
    PreOpItem.NIL_BY_MOUTH: {RoleType.NURSE},
    PreOpItem.INVESTIGATIONS: {RoleType.ANESTHETIST, RoleType.SURGEON},
    PreOpItem.BLOOD: {RoleType.NURSE, RoleType.ANESTHETIST},
    PreOpItem.SITE_MARKED: {RoleType.SURGEON},
    PreOpItem.FITNESS: {RoleType.ANESTHETIST},
}
CONSENTS = (PreOpItem.SURGICAL_CONSENT, PreOpItem.ANAESTHESIA_CONSENT)
# D4 reason codes; the wording is to be confirmed by hospital management and clinical leadership before go-live
EXCEPTION_POLICIES = {
    'LIFE_THREAT_NO_CAPACITY': 'Life- or limb-threatening; patient lacks capacity to consent',
    'NO_REPRESENTATIVE_REACHABLE': 'No legal representative reachable in the time available',
}
SIDES = ('LEFT', 'RIGHT', 'BILATERAL', 'MIDLINE', 'NOT_APPLICABLE')
FITNESS = ('FIT', 'FIT_WITH_RISK', 'UNFIT')
LOCKED_AFTER = (SurgeryStatus.REQUESTED, SurgeryStatus.SCHEDULED)   # the checklist closes when the patient reaches OT


def required_items(s):
    items = list(PreOpItem.values)
    if s.anaesthesia_type == AnaesthesiaType.LOCAL:
        items.remove(PreOpItem.ANAESTHESIA_CONSENT)                    # local by the surgeon: no anaesthesia consent
    return items


def can_access(user, s=None):
    """The OT team and the ward; for a case sent from Emergency (no ward yet), the ED team preparing the patient
    (journey test 9 Nov 2026). Without a case (the endpoint check) ED staff pass, and `record` checks the case."""
    from apps.emergency.permissions import is_ed_member
    from apps.ipd.permissions import is_ipd_member
    if is_ot_member(user) or is_ipd_member(user):
        return True
    return is_ed_member(user) and (s is None or bool(s.ed_visit_id))


# ---------------------------------------------------------------- system checks (D6)

def blood_status(s):
    """The IPD transfusion record for this admission: cross-matched units released to the ward."""
    from apps.ipd.models import InpatientBloodTransfusion
    if not s.admission_id:
        return {'available': False, 'crossMatched': []}
    rows = InpatientBloodTransfusion.objects.filter(admission_id=s.admission_id, status='CROSS_MATCHED')
    return {'available': True, 'crossMatched': [{'number': t.transfusion_number, 'component': t.blood_component, 'units': t.units_requested,
                                                 'reference': t.cross_match_reference} for t in rows]}


def investigation_status(s):
    """The IPD Lab / Radiology orders for this admission: what is still pending, critical values not acknowledged."""
    from apps.ipd.models import InpatientInvestigationOrder
    if not s.admission_id and s.ed_visit_id:
        from .links import ed_investigations
        return ed_investigations(s)                 # Phase 6: an ED patient, not admitted yet
    if not s.admission_id:
        return {'available': False, 'pending': [], 'unacknowledgedCritical': []}
    qs = InpatientInvestigationOrder.objects.filter(admission_id=s.admission_id)
    pending = qs.exclude(status__in=('COMPLETED', 'CANCELLED'))
    critical = qs.filter(is_critical=True, critical_acknowledged_at__isnull=True)
    shape = lambda o: {'number': o.order_number, 'type': o.order_type, 'test': o.test_name, 'status': o.status}
    return {'available': True, 'pending': [shape(o) for o in pending], 'unacknowledgedCritical': [shape(o) for o in critical],
            'completed': qs.filter(status='COMPLETED').count()}


# ---------------------------------------------------------------- reading

def _current(s):
    cur = {}
    for r in s.preop.select_related('by').order_by('at'):
        cur[r.item] = r
    return cur


def _done(item, r):
    if not r:
        return False
    if item == PreOpItem.FITNESS:
        return r.value.get('fitness') in ('FIT', 'FIT_WITH_RISK')
    return True


def record_dict(r):
    return {'id': str(r.id), 'item': r.item, 'value': r.value, 'verification': r.verification, 'by': _name(r.by), 'at': r.at.isoformat(),
            'needsReview': r.needs_review and not r.reviewed_at, 'reviewedBy': _name(r.reviewed_by), 'reviewNote': r.review_note}


def missing(s, cur=None):
    cur = _current(s) if cur is None else cur
    return [i for i in required_items(s) if not _done(i, cur.get(i))]


def checklist(s):
    cur = _current(s)
    req = required_items(s)
    items = []
    for item in PreOpItem.values:
        r = cur.get(item)
        items.append({'item': item, 'label': PreOpItem(item).label, 'required': item in req, 'done': _done(item, r),
                      'current': record_dict(r) if r else None, 'recordedBy': sorted(RECORDERS[item]),
                      'history': [record_dict(x) for x in s.preop.select_related('by', 'reviewed_by').filter(item=item)]})
    gone = missing(s, cur)
    return {'surgeryId': str(s.id), 'status': s.status, 'urgency': s.urgency, 'items': items, 'missing': gone, 'ready': not gone,
            'open': s.status in LOCKED_AFTER, 'blood': blood_status(s), 'investigations': investigation_status(s),
            'exceptionPolicies': EXCEPTION_POLICIES,
            'unfit': (cur.get(PreOpItem.FITNESS) is not None and cur[PreOpItem.FITNESS].value.get('fitness') == 'UNFIT')}


# ---------------------------------------------------------------- recording

def _text(d, key, n, what):
    v = str(d.get(key) or '').strip()
    if len(v) < n:
        raise OtError(f'Give {what}.')
    return v[:500]


def _emergency_manual(s, d, what):
    if s.urgency != SurgeryUrgency.EMERGENCY:
        raise OtError(f'{what} A manual entry is allowed only for an emergency case (D6).')
    return _text(d, 'manualReason', 5, 'the reason for the manual verification')


def _consent(actor, s, d):
    basis = str(d.get('basis') or '').upper()
    if basis == 'PATIENT':
        return {'basis': basis, 'signedBy': _text(d, 'signedBy', 2, 'who signed the form')}, 'RECORDED', False
    if basis == 'REPRESENTATIVE':
        return {'basis': basis, 'signedBy': _text(d, 'signedBy', 2, "the representative's name"),
                'relationship': _text(d, 'relationship', 2, 'the relationship to the patient'),
                'whyNotPatient': _text(d, 'whyNotPatient', 5, 'why the patient could not consent')}, 'RECORDED', False
    if basis == 'EMERGENCY_EXCEPTION':
        if s.urgency != SurgeryUrgency.EMERGENCY:
            raise OtError('An emergency consent exception is only for an emergency case (D4).')
        code = str(d.get('policyCode') or '').upper()
        if code not in EXCEPTION_POLICIES:
            raise OtError(f"Choose the hospital policy reason ({', '.join(EXCEPTION_POLICIES)}).")
        just = str(d.get('justification') or '').strip()
        if len(just) < 20:
            raise OtError('Write the justification (at least 20 characters): why surgery cannot wait for consent.')
        second = User.objects.filter(id=d.get('secondClinicianId') or None, role__in=CLINICIANS, is_active=True).exclude(id=actor.id).first() \
            if d.get('secondClinicianId') else None
        if not second:
            raise OtError('A second clinician (surgeon, doctor or anaesthetist, not you) must confirm the exception.')
        return {'basis': basis, 'policyCode': code, 'policy': EXCEPTION_POLICIES[code], 'justification': just[:1000],
                'secondClinicianId': str(second.id), 'secondClinician': _name(second),
                'representativeAttempt': str(d.get('representativeAttempt') or '')[:500]}, 'RECORDED', True
    raise OtError('Consent basis must be PATIENT, REPRESENTATIVE or EMERGENCY_EXCEPTION.')


def _value(actor, s, item, d):
    """Returns (value, verification, needs_review) for the item, or raises OtError."""
    if item in CONSENTS:
        return _consent(actor, s, d)
    if item == PreOpItem.NIL_BY_MOUTH:
        since = parse_datetime(str(d.get('since') or ''))
        if not since:
            raise OtError('Give the time the patient has been nil by mouth since.')
        since = timezone.make_aware(since) if timezone.is_naive(since) else since
        if since > timezone.now():
            raise OtError('Nil by mouth since cannot be in the future.')
        return {'since': since.isoformat()}, 'RECORDED', False
    if item == PreOpItem.SITE_MARKED:
        side = str(d.get('side') or '').upper()
        if side not in SIDES:
            raise OtError(f"Side must be one of {', '.join(SIDES)}.")
        return {'site': _text(d, 'site', 2, 'the marked site'), 'side': side}, 'RECORDED', False
    if item == PreOpItem.FITNESS:
        fit = str(d.get('fitness') or '').upper()
        if fit not in FITNESS:
            raise OtError(f"Fitness must be one of {', '.join(FITNESS)}.")
        try:
            asa = int(d.get('asa'))
        except (TypeError, ValueError):
            asa = 0
        if not 1 <= asa <= 6:
            raise OtError('Give the ASA grade (1–6).')
        v = {'fitness': fit, 'asa': asa, 'emergencyModifier': bool(d.get('emergencyModifier')), 'notes': str(d.get('notes') or '')[:500]}
        if fit == 'FIT_WITH_RISK':
            v['risks'] = _text(d, 'risks', 3, 'the risks')
        return v, 'RECORDED', False
    if item == PreOpItem.BLOOD:
        if not s.blood_required:
            return {'state': 'NOT_REQUIRED'}, 'RECORDED', False
        st = blood_status(s)
        if st['crossMatched']:
            return {'state': 'CROSS_MATCHED', 'units': st['crossMatched']}, 'SYSTEM', False
        reason = _emergency_manual(s, d, 'No cross-matched blood on the IPD transfusion record.')
        return {'state': 'MANUAL', 'manualReason': reason, 'unitsNote': str(d.get('unitsNote') or '')[:300]}, 'MANUAL', False
    if item == PreOpItem.INVESTIGATIONS:
        st = investigation_status(s)
        v = {'notes': str(d.get('notes') or '')[:500], 'completed': st['completed']}
        if st['pending'] or st['unacknowledgedCritical']:
            what = f"{len(st['pending'])} investigation(s) still pending" if st['pending'] else 'a critical value is not acknowledged'
            v.update({'manualReason': _emergency_manual(s, d, f'Lab / imaging: {what}.'), 'pending': st['pending'],
                      'unacknowledgedCritical': st['unacknowledgedCritical']})
            return v, 'MANUAL', False
        return v, 'SYSTEM', False
    raise OtError('Unknown checklist item.')


@transaction.atomic
def record(actor, sid, item, d):
    s = _get(sid)
    item = str(item or '').upper()
    if item not in PreOpItem.values:
        raise OtError('Unknown checklist item.')
    if not can_access(actor, s) or (ot_role(actor) or actor.role) not in RECORDERS[item]:
        who = ', '.join(r.replace('_', ' ').lower() for r in sorted(RECORDERS[item]))
        raise OtDenied(f'{PreOpItem(item).label} is recorded by the {who}.')
    if s.status not in LOCKED_AFTER:
        raise OtError('The pre-op checklist is closed: the patient has reached OT.')
    value, verification, review = _value(actor, s, item, d)
    r = PreOpRecord.objects.create(surgery=s, item=item, value=value, verification=verification, by=actor, needs_review=review)
    AuditLog.objects.create(action='OT_PREOP_RECORDED', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=actor,
                            details={'item': item, 'verification': verification, 'value': value})
    return r


# ---------------------------------------------------------------- D4 review

def reviews():
    qs = PreOpRecord.objects.select_related('surgery__patient', 'by').filter(needs_review=True, reviewed_at__isnull=True)
    return [{**record_dict(r), 'surgeryId': str(r.surgery_id), 'bookingNumber': r.surgery.booking_number,
             'patient': f'{r.surgery.patient.first_name} {r.surgery.patient.last_name}'.strip(), 'procedure': r.surgery.procedure_name} for r in qs]


@transaction.atomic
def review(actor, record_id, d):
    if not can_manage_masters(actor):
        raise OtDenied('The OT in-charge (OT Manager / Surgery Department Admin) reviews consent exceptions.')
    r = PreOpRecord.objects.select_for_update().filter(id=record_id, needs_review=True).first()
    if not r or r.reviewed_at:
        raise OtError('No consent exception waiting for review with that id.')
    r.reviewed_by, r.reviewed_at, r.review_note = actor, timezone.now(), _text(d, 'note', 3, 'the review note')
    r.save(update_fields=['reviewed_by', 'reviewed_at', 'review_note'])
    AuditLog.objects.create(action='OT_CONSENT_EXCEPTION_REVIEWED', entity_name='PreOpRecord', entity_id=str(r.id), performed_by=actor,
                            details={'surgery': str(r.surgery_id), 'note': r.review_note})
    return r
