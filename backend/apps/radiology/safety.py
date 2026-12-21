"""Radiology phase 3: safety checks and Indian compliance (PC-PNDT, dosimetry, radiation incidents).

The checklist for an order follows the hospital's protocol (RadiologySettings.protocol, approved by the Radiology
Admin; PROVISIONAL until approved) and the order itself (modality, contrast, obstetric, the patient's sex and age).
A required item cannot be skipped: it passes, or a radiologist / admin overrides it with a reason (audited). PC-PNDT
Form F can never be overridden, and only a PC-PNDT-authorised staff member signs the sonologist declaration.

Legal note: the rules here record and enforce what the hospital approves. They must be verified against the current
AERB and PC-PNDT rules with the compliance owner before clinical use."""
import csv
import datetime
import io
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from .models import (
    DEFAULT_PROTOCOL, DoseReading, FormF, IncidentStatus, Machine, OrderStatus, RadiationIncident, RadiologyOrder,
    RadiologySettings, SafetyCheck, SafetyStatus,
)
from .permissions import ADMINS, STAFF, role

OVERRIDERS = {RoleType.RADIOLOGIST} | ADMINS
NEVER_OVERRIDE = {'FORM_F'}
OPEN = (OrderStatus.ORDERED, OrderStatus.SCHEDULED, OrderStatus.QUEUED)


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _audit(actor, action, entity, entity_id, **details):
    AuditLog.objects.create(action=f'RADIOLOGY_{action}', entity_name=entity, entity_id=str(entity_id), performed_by=actor,
                            details={'department': 'RADIOLOGY', **details})


def _need(user, roles, what):
    if role(user) not in roles:
        raise PermissionError(f'Your role cannot {what}.')


def _reason(text, what='the reason'):
    text = (text or '').strip()
    if len(text) < 5:
        raise ValueError(f'Give {what} (at least 5 characters).')
    return text


# ---------------------------------------------------------------- protocol

def protocol():
    cfg = RadiologySettings.get()
    return {**DEFAULT_PROTOCOL, **(cfg.protocol or {})}


def protocol_state():
    cfg = RadiologySettings.get()
    live = protocol()
    return {'protocol': live, 'approved': cfg.protocol_approved == live, 'approvedBy': _name(cfg.protocol_approved_by),
            'approvedAt': cfg.protocol_approved_at.isoformat() if cfg.protocol_approved_at else None}


@transaction.atomic
def save_protocol(actor, d):
    _need(actor, ADMINS, 'change the safety protocol')
    cfg = RadiologySettings.objects.select_for_update().get_or_create(pk=1)[0]
    before = protocol()
    p = dict(before)
    mods = d.get('pregnancy_modalities', p['pregnancy_modalities'])
    if not isinstance(mods, list) or any(m not in ('XR', 'CT', 'US', 'MR') for m in mods):
        raise ValueError('Pregnancy screen modalities must be among XR, CT, US, MR.')
    p['pregnancy_modalities'] = sorted(set(mods))
    for key, lo, hi in (('pregnancy_age_min', 5, 60), ('pregnancy_age_max', 10, 70), ('creatinine_valid_days', 1, 365), ('dose_limit_msv_year', 1, 100)):
        if key in d:
            try:
                n = int(d[key])
            except (TypeError, ValueError):
                raise ValueError(f'{key} must be a whole number.')
            if not lo <= n <= hi:
                raise ValueError(f'{key} must be between {lo} and {hi}.')
            p[key] = n
    if p['pregnancy_age_min'] >= p['pregnancy_age_max']:
        raise ValueError('The pregnancy screen age range is the wrong way round.')
    for key in ('mri_screen', 'contrast_consent'):
        if key in d:
            p[key] = bool(d[key])
    cfg.protocol = p
    cfg.save(update_fields=['protocol', 'updated_at'])
    _audit(actor, 'PROTOCOL_CHANGED', 'RadiologyAdmin', 'protocol', text='Changed the safety protocol', before=before, after=p)
    return protocol_state()


@transaction.atomic
def approve_protocol(actor, note):
    """The Radiology Admin (head of department) approves the live protocol as the hospital's rule."""
    _need(actor, ADMINS, 'approve the safety protocol')
    cfg = RadiologySettings.objects.select_for_update().get_or_create(pk=1)[0]
    cfg.protocol_approved, cfg.protocol_approved_by, cfg.protocol_approved_at = protocol(), actor, timezone.now()
    cfg.save(update_fields=['protocol_approved', 'protocol_approved_by', 'protocol_approved_at', 'updated_at'])
    _audit(actor, 'PROTOCOL_APPROVED', 'RadiologyAdmin', 'protocol', text='Approved the safety protocol', protocol=cfg.protocol_approved,
           note=_reason(note, 'who validated it (e.g. reviewed with the RSO)'))
    return protocol_state()


# ---------------------------------------------------------------- checklist

def _age(dob):
    # D6: one rule everywhere; no age for a blank, future or over-120 birth date (apps/patients/age.py)
    from apps.patients.age import age_from_dob
    return age_from_dob(dob)


def latest_creatinine(patient_id):
    """The newest creatinine on an approved Lab report for this patient (never a draft)."""
    from apps.lab.models import LabOrderStatus, LabResult
    r = (LabResult.objects.filter(lab_order__patient_id=patient_id, lab_order__status=LabOrderStatus.REPORT_APPROVED,
                                  parameter_name__icontains='creatinine').select_related('lab_order').order_by('-entered_at').first())
    if not r:
        return None
    return {'value': r.observed_value, 'unit': r.unit, 'flag': r.flag, 'at': r.entered_at.isoformat(), 'order': r.lab_order.order_number,
            'days': (timezone.now() - r.entered_at).days}


def _files(order, kind):
    from apps.documents.models import StoredFile
    return StoredFile.objects.filter(owner_type='radiology.order', owner_id=str(order.id), kind=kind, withdrawn_at__isnull=True).exists()


def required_items(order, p=None):
    """[(key, label, kind)] for this order. kind: ANSWER (staff answer), AUTO (the system checks), FILE, FORM_F."""
    p = p or protocol()
    s, pt = order.study, order.patient
    items = []
    age = _age(pt.date_of_birth)
    female = str(pt.gender).upper() in ('FEMALE', 'F')
    if s.modality_id in p['pregnancy_modalities'] and female and (age is None or p['pregnancy_age_min'] <= age <= p['pregnancy_age_max']) and not s.pndt:
        items.append(('PREGNANCY', 'Pregnancy screen', 'ANSWER'))
    if s.modality_id == 'MR' and p['mri_screen']:
        items.append(('MRI_SCREEN', 'MRI safety screen (implants, pacemaker, metal)', 'ANSWER'))
    if s.contrast:
        items.append(('CONTRAST_HISTORY', 'Previous contrast reaction / allergy', 'ANSWER'))
        items.append(('CREATININE', f"Creatinine from Lab within {p['creatinine_valid_days']} days", 'AUTO'))
        if p['contrast_consent']:
            items.append(('CONTRAST_CONSENT', 'Signed contrast consent uploaded', 'FILE'))
    if s.pndt:
        items.append(('FORM_F', 'PC-PNDT Form F (patient part) and signed copy uploaded', 'FORM_F'))
    return items


# what each answer item accepts, and which answer passes
ANSWERS = {'PREGNANCY': (['NOT_PREGNANT', 'PREGNANT', 'UNSURE'], 'NOT_PREGNANT'),
           'MRI_SCREEN': (['NONE', 'PRESENT'], 'NONE'),
           'CONTRAST_HISTORY': (['NO', 'YES'], 'NO')}


def evaluate(order, check=None):
    p = protocol()
    check = check or SafetyCheck.objects.filter(order=order).first()
    answers, overrides = (check.answers, check.overrides) if check else ({}, {})
    rows = []
    for key, label, kind in required_items(order, p):
        a = answers.get(key)
        detail, passed = None, False
        if kind == 'ANSWER':
            passed = bool(a) and a.get('value') == ANSWERS[key][1]
        elif kind == 'AUTO':
            c = latest_creatinine(order.patient_id)
            detail = c
            passed = bool(c) and c['days'] <= p['creatinine_valid_days']
        elif kind == 'FILE':
            passed = _files(order, 'CONTRAST_CONSENT')
        elif kind == 'FORM_F':
            f = FormF.objects.filter(order=order).first()
            detail = form_f_dict(f) if f else None
            passed = bool(f and f.patient_declaration) and _files(order, 'FORM_F')
        ov = overrides.get(key) if key not in NEVER_OVERRIDE else None
        rows.append({'key': key, 'label': label, 'kind': kind, 'answer': a, 'detail': detail, 'passed': passed, 'override': ov,
                     'ok': passed or bool(ov), 'canOverride': key not in NEVER_OVERRIDE,
                     'choices': ANSWERS[key][0] if kind == 'ANSWER' else None})
    return rows


def _refresh(check, actor):
    rows = evaluate(check.order, check)
    if all(r['ok'] for r in rows):
        new = SafetyStatus.OVERRIDDEN if any(not r['passed'] for r in rows) else SafetyStatus.CLEARED
    else:
        new = SafetyStatus.OPEN
    if new != check.status:
        check.status = new
        check.cleared_by, check.cleared_at = (actor, timezone.now()) if new != SafetyStatus.OPEN else (None, None)
    check.save()
    return rows


def safety_state(order):
    check = SafetyCheck.objects.filter(order=order).first()
    rows = evaluate(order, check)
    if not rows:
        status = 'NOT_REQUIRED'
    elif all(r['ok'] for r in rows):
        status = 'OVERRIDDEN' if any(not r['passed'] for r in rows) else 'CLEARED'
    else:
        status = 'OPEN'
    return {'status': status, 'items': rows, 'protocolApproved': protocol_state()['approved'],
            'clearedBy': _name(check.cleared_by) if check else None, 'clearedAt': check.cleared_at.isoformat() if check and check.cleared_at else None}


def is_cleared(order):
    return safety_state(order)['status'] in ('CLEARED', 'OVERRIDDEN', 'NOT_REQUIRED')


def _lock(order_id):
    o = RadiologyOrder.objects.select_for_update().select_related('patient', 'study').get(id=order_id)
    if o.status not in OPEN + (OrderStatus.ARRIVED,):
        raise ValueError(f'This order is {o.get_status_display().lower()}.')
    return o, SafetyCheck.objects.select_for_update().get_or_create(order=o)[0]


@transaction.atomic
def answer(actor, order_id, key, value, note=''):
    _need(actor, STAFF, 'record safety checks')
    o, check = _lock(order_id)
    keys = {k for k, _, kind in required_items(o) if kind == 'ANSWER'}
    if key not in keys:
        raise ValueError('That check does not apply to this order.')
    if value not in ANSWERS[key][0]:
        raise ValueError(f'Answer one of: {", ".join(ANSWERS[key][0])}.')
    if value != ANSWERS[key][1] and len((note or '').strip()) < 3:
        raise ValueError('Add a note describing what was found.')
    check.answers = {**check.answers, key: {'value': value, 'note': (note or '').strip()[:500], 'by': _name(actor), 'at': timezone.now().isoformat()}}
    if key in check.overrides and value == ANSWERS[key][1]:
        check.overrides = {k: v for k, v in check.overrides.items() if k != key}
    _refresh(check, actor)
    _audit(actor, 'SAFETY_ANSWERED', 'RadiologyOrder', o.id, accession=o.accession_number, item=key, value=value, note=(note or '')[:500])
    return safety_state(o)


@transaction.atomic
def override(actor, order_id, key, reason):
    _need(actor, OVERRIDERS, 'override a safety check')
    o, check = _lock(order_id)
    if key in NEVER_OVERRIDE:
        raise PermissionError('PC-PNDT Form F cannot be overridden.')
    if key not in {k for k, _, _ in required_items(o)}:
        raise ValueError('That check does not apply to this order.')
    reason = _reason(reason, 'the clinical reason')[:500]
    check.overrides = {**check.overrides, key: {'reason': reason, 'by': _name(actor), 'at': timezone.now().isoformat()}}
    _refresh(check, actor)
    _audit(actor, 'SAFETY_OVERRIDE', 'RadiologyOrder', o.id, accession=o.accession_number, item=key, reason=reason)
    return safety_state(o)


# ---------------------------------------------------------------- PC-PNDT

def is_pndt_authorised(user):
    """A sonologist holds an active, unexpired PC-PNDT credential on the shared staff record."""
    from apps.organization.models import StaffCredential
    today = timezone.localdate()
    return StaffCredential.objects.filter(user=user, is_active=True, kind__icontains='PNDT').exclude(expires_on__lt=today).exists()


def form_f_dict(f):
    return {'serialNo': f.serial_no, 'lmp': f.lmp.isoformat() if f.lmp else None, 'weeks': f.weeks_of_pregnancy, 'indication': f.indication,
            'referredBy': f.referred_by, 'referrerRegistrationNo': f.referrer_registration_no, 'sons': f.living_children_sons,
            'daughters': f.living_children_daughters, 'patientDeclaration': f.patient_declaration, 'filledBy': _name(f.filled_by),
            'filledAt': f.filled_at.isoformat(), 'sonologist': _name(f.sonologist),
            'sonologistDeclaredAt': f.sonologist_declared_at.isoformat() if f.sonologist_declared_at else None, 'findings': f.findings_summary}


@transaction.atomic
def save_form_f(actor, order_id, d):
    """The patient part, before the scan (front desk or radiologist). Corrections are allowed until the sonologist signs."""
    from apps.organization.numbering import next_doc
    _need(actor, STAFF, 'fill Form F')
    o, check = _lock(order_id)
    if not o.study.pndt:
        raise ValueError('Form F is only for obstetric ultrasound.')
    f = FormF.objects.select_for_update().filter(order=o).first()
    if f and f.sonologist_declared_at:
        raise ValueError('Form F is signed by the sonologist and can no longer change.')
    indication = str(d.get('indication') or '').strip()
    if len(indication) < 3:
        raise ValueError('Give the indication for the scan.')
    if not d.get('patientDeclaration'):
        raise ValueError("The patient's declaration is required.")
    lmp = None
    if d.get('lmp'):
        try:
            lmp = datetime.date.fromisoformat(str(d['lmp'])[:10])
        except ValueError:
            raise ValueError('LMP must be a date.')
        if lmp > timezone.localdate():
            raise ValueError('LMP cannot be in the future.')
    weeks = d.get('weeks')
    if weeks not in (None, ''):
        try:
            weeks = int(weeks)
        except (TypeError, ValueError):
            raise ValueError('Weeks of pregnancy must be a whole number.')
        if not 0 <= weeks <= 45:
            raise ValueError('Weeks of pregnancy must be between 0 and 45.')
    else:
        weeks = None
    fields = dict(lmp=lmp, weeks_of_pregnancy=weeks, indication=indication[:255],
                  referred_by=(str(d.get('referredBy') or o.requesting_clinician or '').strip())[:150] or '—',
                  referrer_registration_no=str(d.get('referrerRegistrationNo') or o.referring_registration_no or '').strip()[:80],
                  living_children_sons=max(0, int(d.get('sons') or 0)), living_children_daughters=max(0, int(d.get('daughters') or 0)),
                  patient_declaration=True)
    if f:
        for k, v in fields.items():
            setattr(f, k, v)
        f.save()
    else:
        f = FormF.objects.create(order=o, serial_no=next_doc(FormF, 'serial_no', f'FF-{timezone.localdate():%y%m}-', 4), filled_by=actor, **fields)
    _refresh(check, actor)
    _audit(actor, 'FORM_F_SAVED', 'RadiologyOrder', o.id, accession=o.accession_number, serial=f.serial_no)
    return form_f_dict(f)


@transaction.atomic
def sign_form_f(actor, order_id, findings):
    """The sonologist's declaration: only a PC-PNDT-authorised staff member, once."""
    o = RadiologyOrder.objects.select_for_update().select_related('patient', 'study').get(id=order_id)
    f = FormF.objects.select_for_update().filter(order=o).first()
    if not f:
        raise ValueError('Fill the patient part of Form F first.')
    if f.sonologist_declared_at:
        raise ValueError(f'Form F is already signed by {_name(f.sonologist)}.')
    if role(actor) not in {RoleType.RADIOLOGIST} | ADMINS or not is_pndt_authorised(actor):
        raise PermissionError('Only a PC-PNDT-authorised sonologist can sign Form F (record the PC-PNDT credential on Staff & credentials).')
    f.sonologist, f.sonologist_declared_at, f.findings_summary = actor, timezone.now(), _reason(findings, 'the findings summary')[:2000]
    f.save(update_fields=['sonologist', 'sonologist_declared_at', 'findings_summary'])
    _audit(actor, 'FORM_F_SIGNED', 'RadiologyOrder', o.id, accession=o.accession_number, serial=f.serial_no)
    return form_f_dict(f)


def pndt_register(month):
    """Form F register for a month (YYYY-MM), for the monthly submission to the appropriate authority."""
    try:
        y, m = (int(x) for x in str(month).split('-')[:2])
        start = datetime.date(y, m, 1)
    except (TypeError, ValueError):
        raise ValueError('Month must look like 2026-10.')
    end = datetime.date(y + (m == 12), m % 12 + 1, 1)
    rows = []
    for f in FormF.objects.filter(filled_at__date__gte=start, filled_at__date__lt=end).select_related('order__patient', 'order__study', 'sonologist', 'filled_by'):
        p = f.order.patient
        rows.append({'serialNo': f.serial_no, 'date': timezone.localtime(f.filled_at).date().isoformat(), 'accession': f.order.accession_number,
                     'patient': f'{p.first_name} {p.last_name}'.strip(), 'uhid': p.uhid, 'age': _age(p.date_of_birth),
                     'study': f.order.study.name, 'indication': f.indication, 'weeks': f.weeks_of_pregnancy, 'referredBy': f.referred_by,
                     'sonologist': _name(f.sonologist), 'signed': bool(f.sonologist_declared_at), 'orderStatus': f.order.status})
    return {'month': start.strftime('%Y-%m'), 'rows': rows, 'unsigned': sum(1 for r in rows if not r['signed'])}


def pndt_register_csv(actor, month):
    reg = pndt_register(month)
    buf = io.StringIO()
    cols = ['serialNo', 'date', 'accession', 'patient', 'uhid', 'age', 'study', 'indication', 'weeks', 'referredBy', 'sonologist', 'signed']
    w = csv.DictWriter(buf, fieldnames=cols, extrasaction='ignore')
    w.writeheader()
    w.writerows(reg['rows'])
    _audit(actor, 'PNDT_REGISTER_EXPORTED', 'RadiologyAdmin', 'pndt', text=f"Exported the PC-PNDT register for {reg['month']}", rows=len(reg['rows']))
    return reg['month'], buf.getvalue()


# ---------------------------------------------------------------- dosimetry and incidents

def _is_rso_or_admin(user):
    return role(user) in ADMINS or RadiologySettings.get().rso_id == getattr(user, 'id', None)


@transaction.atomic
def record_dose(actor, d):
    from .service import staff
    if not _is_rso_or_admin(actor):
        raise PermissionError('Only the RSO or the Radiology Admin records dose readings.')
    u = User.objects.filter(id=d.get('userId')).first()
    if not u or u not in staff():
        raise ValueError('Choose a Radiology staff member.')
    try:
        start = datetime.date.fromisoformat(str(d.get('periodStart'))[:10])
        end = datetime.date.fromisoformat(str(d.get('periodEnd'))[:10])
        dose = Decimal(str(d.get('doseMsv')))
    except (ValueError, InvalidOperation):
        raise ValueError('Give the period (from, to) and the dose in mSv.')
    if end < start or end > timezone.localdate():
        raise ValueError('The period must end on or before today and after it starts.')
    if dose < 0 or dose > 1000:
        raise ValueError('The dose must be between 0 and 1000 mSv.')
    if DoseReading.objects.filter(user=u, period_start=start, period_end=end).exists():
        raise ValueError('A reading for this person and period is already recorded.')
    r = DoseReading.objects.create(user=u, badge_no=str(d.get('badgeNo') or '').strip()[:40], period_start=start, period_end=end,
                                   dose_msv=dose, recorded_by=actor)
    _audit(actor, 'DOSE_RECORDED', 'DoseReading', r.id, staff=u.email, dose_msv=str(dose), period=f'{start}..{end}')
    return r


def dosimetry():
    from .service import staff
    limit = Decimal(str(protocol()['dose_limit_msv_year']))
    year = timezone.localdate().year
    people = staff()
    totals = {row['user']: row['t'] for row in DoseReading.objects.filter(period_end__year=year, user__in=people).values('user').annotate(t=Sum('dose_msv'))}
    readings = DoseReading.objects.filter(user__in=people).select_related('user', 'recorded_by')[:300]
    return {
        'year': year, 'limitMsv': str(limit), 'limitApproved': protocol_state()['approved'],
        'staff': [{'id': str(u.id), 'name': _name(u), 'role': u.role, 'yearMsv': str(totals.get(u.id, Decimal('0'))),
                   'tone': 'red' if totals.get(u.id, 0) >= limit else 'amber' if totals.get(u.id, 0) >= limit * Decimal('0.75') else 'green'}
                  for u in people],
        'readings': [{'id': str(r.id), 'staff': _name(r.user), 'badgeNo': r.badge_no, 'from': r.period_start.isoformat(), 'to': r.period_end.isoformat(),
                      'doseMsv': str(r.dose_msv), 'recordedBy': _name(r.recorded_by)} for r in readings],
    }


SEVERITIES = ('LOW', 'MEDIUM', 'HIGH')


@transaction.atomic
def report_incident(actor, d):
    from apps.organization.numbering import next_doc
    _need(actor, STAFF, 'report incidents')
    try:
        at = datetime.datetime.fromisoformat(str(d.get('occurredAt')))
    except (TypeError, ValueError):
        raise ValueError('When did it happen?')
    at = timezone.make_aware(at) if timezone.is_naive(at) else at
    if at > timezone.now() + datetime.timedelta(minutes=5):
        raise ValueError('An incident cannot be in the future.')
    if d.get('severity') not in SEVERITIES:
        raise ValueError('Choose the severity.')
    kind = str(d.get('kind') or '').strip()
    if len(kind) < 3:
        raise ValueError('Say what kind of incident it was.')
    machine = Machine.objects.filter(id=d['machineId']).first() if d.get('machineId') else None
    order = RadiologyOrder.objects.filter(accession_number__iexact=str(d['accession']).strip()).first() if d.get('accession') else None
    if d.get('accession') and not order:
        raise ValueError('No order has that accession number.')
    i = RadiationIncident.objects.create(number=next_doc(RadiationIncident, 'number', f'RINC-{timezone.localdate():%y%m}-', 3), occurred_at=at,
                                         machine=machine, order=order, kind=kind[:40], severity=d['severity'],
                                         description=_reason(d.get('description'), 'what happened'), immediate_action=str(d.get('immediateAction') or '').strip(),
                                         reported_by=actor)
    _audit(actor, 'INCIDENT_REPORTED', 'RadiationIncident', i.id, number=i.number, severity=i.severity, kind=i.kind)
    return i


@transaction.atomic
def close_incident(actor, incident_id, note):
    if not _is_rso_or_admin(actor):
        raise PermissionError('Only the RSO or the Radiology Admin closes incidents.')
    i = RadiationIncident.objects.select_for_update().get(id=incident_id)
    if i.status == IncidentStatus.CLOSED:
        raise ValueError('This incident is already closed.')
    if i.reported_by_id == actor.id and role(actor) not in ADMINS:
        raise PermissionError('Someone other than the reporter closes the incident.')
    i.status, i.closed_by, i.closed_at, i.closure_note = IncidentStatus.CLOSED, actor, timezone.now(), _reason(note, 'the findings and actions taken')
    i.save(update_fields=['status', 'closed_by', 'closed_at', 'closure_note'])
    _audit(actor, 'INCIDENT_CLOSED', 'RadiationIncident', i.id, number=i.number)
    return i


def incidents():
    return [{'id': str(i.id), 'number': i.number, 'occurredAt': i.occurred_at.isoformat(), 'machine': i.machine.code if i.machine_id else None,
             'accession': i.order.accession_number if i.order_id else None, 'kind': i.kind, 'severity': i.severity, 'description': i.description,
             'immediateAction': i.immediate_action, 'reportedBy': _name(i.reported_by), 'status': i.status, 'closedBy': _name(i.closed_by),
             'closedAt': i.closed_at.isoformat() if i.closed_at else None, 'closureNote': i.closure_note}
            for i in RadiationIncident.objects.select_related('machine', 'order', 'reported_by', 'closed_by')[:300]]
