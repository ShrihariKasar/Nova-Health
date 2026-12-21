"""ED disposition (emergency plan phase 5): how the visit ends, in one choice and a short form (rule E9).

`decide` — a doctor picks the disposition (the in-charge too, once a doctor has seen the patient; a nurse may record
ABSCONDED). For LAMA / DAMA / ABSCONDED / DIED the patient has already gone, so the visit closes at once. DISCHARGED,
REFERRED and TO_OT close when the nurse marks the patient gone (`close`); ADMITTED raises an IPD referral (the ward
station's existing queue) and closes when IPD admits from it (`on_admitted`, called by the IPD admission view). Until
the visit closes the decision can be revised; the audit log keeps every version.

Closing frees the bay for cleaning and stops what is left undone: open ED tasks are cancelled, with an undrawn Lab order
and a not-yet-issued Pharmacy order — except on admission, where those carry over to the ward. The summary is built from
the record on read (`summary`); nothing is copied."""
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.accounts.models import RoleType

from . import links
from .models import (OPEN_STATES, BedStatus, Disposition as D, EdDisposition, EdOrder, EdVisit, OrderKind, OrderStatus,
                     VisitState)
from .permissions import IN_CHARGE
from .services import EdError, _audit, _who

CONSENT = [('signedBy', 'Signed by', True), ('relation', 'Relation to patient', True), ('witness', 'Witness', True)]
# kind → its short form: (key, label, required)
FORMS = {
    D.DISCHARGED: [('followUp', 'Follow-up', False), ('medicines', 'Medicines to continue', False)],
    D.ADMITTED: [('wardType', 'Ward type', False), ('priority', 'Priority', False)],
    D.TO_OT: [('procedureId', 'Procedure', True), ('category', 'Category', True), ('surgeonId', 'Surgeon', False)],   # OT Phase 6
    D.REFERRED: [('referredTo', 'Hospital referred to', True), ('transport', 'Transport', False),
                 ('conditionAtTransfer', 'Condition at transfer', False)],
    D.LAMA: CONSENT,
    D.DAMA: CONSENT,
    D.ABSCONDED: [('lastSeenAt', 'Last seen', False), ('informed', 'Who was informed', False)],
    D.DIED: [('timeOfDeath', 'Time of death', True), ('causeOfDeath', 'Cause of death', True),
             ('bodyHandedTo', 'Body handed to (mortuary or relative)', True)],
}
NEEDS_DIAGNOSIS = {D.DISCHARGED, D.ADMITTED, D.TO_OT, D.REFERRED, D.LAMA, D.DAMA}
NEEDS_ADVICE = {D.DISCHARGED: 'Write the discharge advice.', D.ADMITTED: 'Give the reason for admission.',
                D.REFERRED: 'Give the reason for referral.'}
NEEDS_DOCTOR_SEEN = {D.DISCHARGED, D.ADMITTED, D.TO_OT, D.REFERRED, D.DIED}
NEEDS_CRITICAL_ACK = {D.DISCHARGED, D.REFERRED}          # a critical result is seen before the patient leaves
POLICE_KINDS = {D.LAMA, D.DAMA, D.ABSCONDED, D.DIED}      # an MLC patient leaving these ways: police are told
CLOSES_AT_ONCE = {D.LAMA, D.DAMA, D.ABSCONDED, D.DIED}
CLOSES_ON_LEAVE = {D.DISCHARGED, D.REFERRED, D.TO_OT}
ADMIT_PRIORITIES = ('ROUTINE', 'URGENT', 'STAT_EMERGENCY')


def _form(visit, kind, details):
    out = {}
    for key, label, required in FORMS[kind]:
        value = str(details.get(key) or '').strip()[:200]
        if required and not value:
            raise EdError(f'{label} is required.')
        if value:
            out[key] = value
    if kind in (D.LAMA, D.DAMA):
        if not details.get('risksExplained'):
            raise EdError('Confirm the risks were explained to the patient or relative.')
        out['risksExplained'] = True
    if kind == D.DIED:
        at = parse_datetime(out['timeOfDeath'])
        if not at:
            raise EdError('Time of death must be a date and time.')
        if timezone.is_naive(at):
            at = timezone.make_aware(at)
        if at > timezone.now():
            raise EdError('Time of death cannot be in the future.')
        if visit.state != VisitState.BROUGHT_DEAD and at < visit.arrived_at:
            raise EdError('Time of death is before the patient arrived (record a brought-dead arrival instead).')
        out['timeOfDeath'] = at.isoformat()
    if kind == D.ADMITTED:
        out['wardType'] = out.get('wardType') or 'General Ward'
        p = out.get('priority', '').upper() or (
            'STAT_EMERGENCY' if visit.triage_category in ('IMMEDIATE', 'VERY_URGENT') else 'URGENT')
        if p not in ADMIT_PRIORITIES:
            raise EdError(f"Admission priority must be one of {', '.join(ADMIT_PRIORITIES)}.")
        out['priority'] = p
    if visit.is_mlc and kind in POLICE_KINDS:
        from .legal import legal_of
        rec = legal_of(visit)   # the register's intimation counts
        station = str(details.get('policeStation') or (rec.police_station if rec and rec.intimated_at else '')).strip()[:120]
        if not station:
            raise EdError('This is an MLC: name the police station informed.')
        out['policeStation'] = station
        out['policeIntimatedAt'] = timezone.now().isoformat()
    return out


@transaction.atomic
def decide(visit, by, kind, diagnosis='', advice='', details=None):
    visit = EdVisit.objects.select_for_update().select_related('patient', 'bed').get(pk=visit.pk)
    if visit.state not in OPEN_STATES:
        raise EdError(f'{visit.ed_number} is already closed.')
    if kind not in D.values:
        raise EdError('Choose a disposition.')
    if visit.state == VisitState.BROUGHT_DEAD and kind != D.DIED:
        raise EdError('A patient brought dead can only be recorded as died.')
    doctor = by.role == RoleType.DOCTOR
    if kind == D.ABSCONDED:
        if not (doctor or by.role == RoleType.NURSE or by.role in IN_CHARGE):
            raise EdError('Only ED clinical staff can record an absconded patient.')
    elif not doctor and by.role not in IN_CHARGE:
        raise EdError('Only a doctor decides the disposition.')
    if kind in NEEDS_DOCTOR_SEEN and not doctor and not visit.attending_doctor_id:
        raise EdError('A doctor has to see the patient before this disposition.')
    diagnosis, advice = (diagnosis or '').strip()[:255], (advice or '').strip()
    form = _form(visit, kind, details or {})
    if kind in NEEDS_DIAGNOSIS and not diagnosis:
        raise EdError('Give the diagnosis (provisional is fine).')
    if kind in NEEDS_ADVICE and len(advice) < 5:
        raise EdError(NEEDS_ADVICE[kind])
    if kind in NEEDS_CRITICAL_ACK and links.unacked_critical([visit.id]):
        raise EdError('Acknowledge the critical result before the patient leaves.')

    now = timezone.now()
    if doctor and not visit.attending_doctor_id:   # deciding is seeing the patient
        visit.attending_doctor, visit.seen_at = by, visit.seen_at or now
    d = EdDisposition.objects.select_for_update().filter(visit=visit).first()
    previous = d.kind if d else None
    advice_row = d.admission_advice if d else None
    from apps.ot import links as ot_links
    from apps.ot.services import OtError
    try:   # OT Phase 6: To OT is an emergency surgery request; changing away withdraws it
        if kind == D.TO_OT:
            s = ot_links.request_from_ed(visit, by, diagnosis, form)
            form.update(surgery=s.booking_number, procedure=s.procedure_name)
        elif previous == D.TO_OT:
            ot_links.withdraw_for_ed(visit, by)
    except OtError as e:
        raise EdError(str(e))
    if advice_row and advice_row.status == 'PENDING_ADMISSION' and kind != D.ADMITTED:
        advice_row.status = 'CANCELLED'                # the bed request is withdrawn
        advice_row.save(update_fields=['status'])
        advice_row = None
    if kind == D.ADMITTED:
        advice_row = _advise_admission(visit, by, diagnosis, advice, form, advice_row)
    if not d:
        d = EdDisposition(visit=visit)
    d.kind, d.diagnosis, d.advice, d.details = kind, diagnosis, advice, form
    d.admission_advice, d.decided_by, d.decided_at = advice_row, by, now
    d.save()
    visit.state = VisitState.DISPOSITION_DECIDED
    visit.decided_at = visit.decided_at or now     # door-to-decision counts the first decision
    visit.save()
    _audit('ED_DISPOSITION_REVISED' if previous else 'ED_DISPOSITION', visit, by, kind=kind, previous=previous,
           diagnosis=diagnosis, details=form)
    if kind in CLOSES_AT_ONCE:
        _close(visit, d, by)
    return d


def _advise_admission(visit, by, diagnosis, advice, form, current):
    """The IPD referral the ward station admits from (source Emergency); an existing pending one is updated."""
    from apps.ipd.models import (IN_HOSPITAL_STATUSES, AdmissionReferralAdvice, AdmissionReferralSource,
                                 InpatientAdmission)
    if InpatientAdmission.objects.filter(patient=visit.patient, status__in=IN_HOSPITAL_STATUSES).exists():
        raise EdError(f'{visit.patient.first_name} is already admitted.')
    other = AdmissionReferralAdvice.objects.filter(patient=visit.patient, status='PENDING_ADMISSION')
    if current:
        other = other.exclude(pk=current.pk)
    if other.exists():
        raise EdError('This patient already has an admission advice waiting for a bed.')
    doctor = visit.attending_doctor or by
    row = current or AdmissionReferralAdvice(patient=visit.patient, referral_source=AdmissionReferralSource.EMERGENCY,
                                             status='PENDING_ADMISSION')
    row.referring_doctor = getattr(doctor, 'doctor_profile', None)
    row.recommended_ward_type, row.priority = form['wardType'][:60], form['priority']
    row.provisional_diagnosis = diagnosis
    row.clinical_notes = handoff_text(visit, advice)
    row.save()
    return row


@transaction.atomic
def close(visit, by):
    """The patient has left ED (discharged home, referred out, gone to OT)."""
    visit = EdVisit.objects.select_for_update().select_related('bed').get(pk=visit.pk)
    if visit.state != VisitState.DISPOSITION_DECIDED:
        raise EdError('Decide the disposition first.')
    d = EdDisposition.objects.select_for_update().get(visit=visit)
    if d.kind == D.ADMITTED:
        raise EdError('An admitted patient leaves ED when IPD admits them to a bed.')
    _close(visit, d, by)
    return visit


def ed_visit_for_referral(referral_id, patient):
    """The ED visit waiting on this IPD referral (the IPD admission view: carry the MLC flag, then hand over)."""
    if not referral_id:
        return None
    d = EdDisposition.objects.filter(admission_advice_id=referral_id, kind=D.ADMITTED, visit__patient=patient,
                                     visit__state=VisitState.DISPOSITION_DECIDED).select_related('visit').first()
    return d.visit if d else None


@transaction.atomic
def on_admitted(visit, admission, by):
    """IPD admitted the patient to a bed: the patient leaves the ED board; ED orders in flight carry over."""
    visit = EdVisit.objects.select_for_update().select_related('bed').get(pk=visit.pk)
    if visit.state != VisitState.DISPOSITION_DECIDED:
        return visit
    d = EdDisposition.objects.select_for_update().get(visit=visit)
    d.admission = admission
    d.save(update_fields=['admission'])
    _close(visit, d, by, carry=True)
    from .legal import carry_to_ipd
    carry_to_ipd(visit, admission)
    return visit


def _close(visit, d, by, carry=False):
    from apps.pharmacy.models import DispenseOrderStatus
    from apps.pharmacy.services import PharmacyIPDService
    now = timezone.now()
    to_ot = d.kind == D.TO_OT       # OT Phase 6: Lab / imaging in flight go on for the theatre (pre-op checklist)
    reason = ('Handed over to IPD' if carry else 'Handed over to OT' if to_ot else f'Visit closed: {d.get_kind_display().lower()}')[:160]
    stopped, dispenses = [], set()
    for o in EdOrder.objects.select_for_update().filter(visit=visit, status=OrderStatus.ORDERED).select_related('lab_order'):
        o.status, o.cancelled_by, o.cancel_reason = OrderStatus.CANCELLED, by, reason
        o.save(update_fields=['status', 'cancelled_by', 'cancel_reason'])
        stopped.append(o.name)
        if carry or (to_ot and o.kind in (OrderKind.LAB, OrderKind.IMAGING)):
            continue  # the Lab / Pharmacy orders go on for the ward (Lab / imaging for OT)
        links.cancel_lab(o, reason, by)
        if o.dispense_order_id:
            dispenses.add(o.dispense_order_id)
    for did in dispenses:   # a pharmacy order is withdrawn only when nothing on it was given
        if EdOrder.objects.filter(dispense_order_id=did).exclude(status=OrderStatus.CANCELLED).exists():
            continue
        from apps.pharmacy.models import PharmacyDispenseOrder
        if PharmacyDispenseOrder.objects.filter(pk=did, status=DispenseOrderStatus.PENDING, is_cancelled=False).exists():
            PharmacyIPDService.cancel_request(did, by, reason)
    visit.state, visit.closed_at = VisitState.CLOSED, now
    visit.save(update_fields=['state', 'closed_at', 'updated_at'])
    if visit.bed_id:
        visit.bed.status = BedStatus.CLEANING
        visit.bed.save(update_fields=['status', 'updated_at'])
    d.closed_by = by
    d.save(update_fields=['closed_by'])
    _audit('ED_CLOSED', visit, by, kind=d.kind, stopped=stopped, carried_over=carry)
    from .bill import on_close
    on_close(visit, by, admitted=carry)   # unpaid → a receivable; admitted → the IPD bill


@transaction.atomic
def observe(visit, doctor):
    """Hold for observation, billed as ED (decision 4); it leaves by a disposition like any visit."""
    visit = EdVisit.objects.select_for_update().get(pk=visit.pk)
    if visit.state != VisitState.UNDER_TREATMENT:
        raise EdError('Only a patient under treatment can be moved to observation.')
    visit.state = VisitState.OBSERVATION
    visit.save(update_fields=['state', 'updated_at'])
    _audit('ED_OBSERVATION', visit, doctor)
    return visit


# ---------------------------------------------------------------- read side

def disposition_json(d):
    if not d:
        return None
    out = {'kind': d.kind, 'label': d.get_kind_display(), 'diagnosis': d.diagnosis, 'advice': d.advice,
           'details': d.details, 'decidedBy': _who(d.decided_by), 'decidedAt': d.decided_at,
           'closesOnLeave': d.kind in CLOSES_ON_LEAVE, 'admission': None, 'surgery': None}
    if d.kind == D.TO_OT:
        from apps.ot.links import ed_summary
        out['surgery'] = ed_summary(d.visit)
    if d.admission_advice_id:
        a, adm = d.admission_advice, d.admission
        out['admission'] = {'adviceId': str(a.id), 'adviceStatus': a.status, 'wardType': a.recommended_ward_type, 'priority': a.priority,
                            'admissionNumber': adm.admission_number if adm else None,
                            'ward': adm.ward_name if adm else None, 'bed': adm.bed.bed_number if adm and adm.bed_id else None}
    return out


def disposition_of(visit):
    try:
        return visit.disposition
    except EdDisposition.DoesNotExist:
        return None


def _charges(visit, orders):
    from apps.billing.models import ChargeItemStatus
    from .bill import charges
    qs = charges(visit, orders).exclude(status=ChargeItemStatus.CANCELLED)   # the ED bill's own lines
    return {'items': qs.count(), 'total': f"{sum((c.total_amount for c in qs), 0):.2f}"}


def summary(visit):
    """The ED summary (discharge / referral / transfer), built from the record."""
    from apps.opd.models import TriageCategory
    orders = list(visit.orders.select_related('lab_order', 'dispense_order', 'done_by').prefetch_related('lab_order__results'))
    p, tri = visit.patient, visit.triages.first()
    vit = visit.vitals.first()
    vitals = tri if not vit or (tri and tri.triaged_at > vit.recorded_at) else vit
    keys = ('pulse', 'bp_systolic', 'bp_diastolic', 'resp_rate', 'spo2', 'temperature', 'gcs', 'pain_score', 'blood_sugar')
    camel = lambda k: k.split('_')[0] + ''.join(w.title() for w in k.split('_')[1:])  # noqa: E731
    return {
        'edNumber': visit.ed_number, 'arrivedAt': visit.arrived_at, 'arrivalMode': visit.get_arrival_mode_display(),
        'closedAt': visit.closed_at, 'isMlc': visit.is_mlc, 'chiefComplaint': visit.chief_complaint,
        'patient': {'name': f'{p.first_name} {p.last_name}'.strip(), 'uhid': p.uhid, 'gender': p.gender,
                    'dateOfBirth': p.date_of_birth, 'allergies': p.allergies, 'isTemporary': p.is_temporary},
        'triage': TriageCategory(visit.triage_category).label if visit.triage_category else None,
        'vitals': {camel(k): (float(getattr(vitals, k)) if k == 'temperature' and getattr(vitals, k) is not None
                              else getattr(vitals, k)) for k in keys} if vitals else None,
        'doctor': _who(visit.attending_doctor),
        'notes': [{'kind': n.kind, 'text': n.text, 'by': _who(n.written_by), 'at': n.written_at}
                  for n in visit.notes.select_related('written_by').order_by('written_at')],
        'treatment': [{'name': o.name, 'instructions': o.instructions, 'at': o.done_at, 'by': _who(o.done_by)}
                      for o in orders if o.status == OrderStatus.DONE and o.kind not in (OrderKind.LAB, OrderKind.IMAGING)],
        'investigations': [{'name': o.name, 'status': (links.link_json(o) or {}).get('statusLabel') or o.get_status_display(),
                            'results': (links.link_json(o) or {}).get('results', [])}
                           for o in orders if o.kind in (OrderKind.LAB, OrderKind.IMAGING) and o.status != OrderStatus.CANCELLED],
        'pending': [o.name for o in orders if o.status == OrderStatus.ORDERED],
        'disposition': disposition_json(disposition_of(visit)),
        'charges': _charges(visit, orders),
    }


def handoff_text(visit, reason):
    """The IPD referral's clinical notes: what the ward needs from the ED record."""
    s = summary(visit)
    a = s['patient']['allergies']
    lines = [f"From Emergency {s['edNumber']} · triage {s['triage'] or 'not triaged'} · arrived "
             f"{timezone.localtime(visit.arrived_at):%d %b %H:%M} ({s['arrivalMode']})",
             f"MLC: {'YES' if s['isMlc'] else 'no'}",
             f"Allergies: {', '.join(a) if a else 'none recorded'}",
             f"Reason for admission: {reason}"]
    if s['treatment']:
        lines.append('Given in ED: ' + '; '.join(t['name'] + (f" ({t['instructions']})" if t['instructions'] else '')
                                                for t in s['treatment']))
    for i in s['investigations']:
        res = ', '.join(f"{r['name']} {r['value']} {r['unit']}".strip() + (f" [{r['flag']}]" if r['flag'] not in ('', 'NORMAL') else '')
                        for r in i['results'])
        lines.append(f"{i['name']}: {res or i['status']}")
    if s['pending']:
        lines.append('Still pending (carried to the ward): ' + ', '.join(s['pending']))
    lines.append(f"ED charges so far: {s['charges']['items']} items, ₹{s['charges']['total']} (on the ED bill)")
    return '\n'.join(lines)
