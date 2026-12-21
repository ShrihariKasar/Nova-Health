"""Radiology phase 5: reporting and critical findings.

Scanned → the radiologist drafts a report on the study's template (sections, free text) with the machine files beside
it → signs. Only a radiologist writes or signs; a draft is never released; a signed report never changes (addenda only,
each signed and timed). An obstetric report cannot be signed before the sonologist's Form F declaration.

A critical finding opens a call-back to the ordering clinician that stays open until a read-back is recorded. If not
acknowledged within the window (Radiology settings, default 30 min) it escalates, once per tier, like Lab:
1 x window → the ordering doctor again and every active radiologist · 2 x → the Radiology Admin · 3 x → the Hospital
Admin (medical superintendent). Escalation never closes the call-back. `escalate_overdue()` runs from the
`run_radiology_escalation` command (schedule every 5 minutes; safe to re-run)."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from .models import (
    DEFAULT_SECTIONS, CriticalFinding, Modality, OrderStatus, RadiologyOrder, RadiologyReport, RadiologySettings,
    ReportAddendum, ReportStatus, ReportTemplate, Study,
)
from .permissions import ADMINS, STAFF, role

TIERS = {1: 'Ordering doctor again and the radiologists', 2: 'Radiology Admin', 3: 'Medical superintendent (Hospital Admin)'}
OUTCOMES = ('NO_ANSWER', 'BUSY', 'LEFT_MESSAGE', 'WRONG_CONTACT')


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _audit(actor, action, order, **details):
    AuditLog.objects.create(action=f'RADIOLOGY_{action}', entity_name='RadiologyOrder', entity_id=str(order.id), performed_by=actor,
                            details={'department': 'RADIOLOGY', 'accession': order.accession_number, 'patient': order.patient.uhid, **details})


def _text(v, what, n=5):
    v = (v or '').strip()
    if len(v) < n:
        raise ValueError(f'Give {what} (at least {n} characters).')
    return v


def _radiologist(user):
    if role(user) != RoleType.RADIOLOGIST:
        raise PermissionError('Only a radiologist writes or signs reports.')


# ---------------------------------------------------------------- templates

def template_for(study):
    return (ReportTemplate.objects.filter(study=study, is_active=True).first()
            or ReportTemplate.objects.filter(modality_id=study.modality_id, study__isnull=True, is_active=True).first())


def template_dict(t):
    return {'id': str(t.id), 'name': t.name, 'modality': t.modality_id, 'study': str(t.study_id) if t.study_id else None,
            'studyName': t.study.name if t.study_id else None, 'sections': t.sections, 'active': t.is_active,
            'updatedBy': _name(t.updated_by), 'updatedAt': t.updated_at.isoformat()}


def templates():
    return [template_dict(t) for t in ReportTemplate.objects.select_related('study', 'updated_by')]


def _clean_sections(raw):
    out, keys = [], set()
    for i, s in enumerate(raw or []):
        label = str(s.get('label') or '').strip()
        if len(label) < 2:
            raise ValueError(f'Section {i + 1} needs a heading.')
        key = (str(s.get('key') or '').strip() or label).lower().replace(' ', '_')[:40]
        if key in keys:
            raise ValueError(f'Two sections are called "{label}".')
        keys.add(key)
        out.append({'key': key, 'label': label[:80], 'required': bool(s.get('required')), 'default': str(s.get('default') or '')[:4000]})
    if not out:
        raise ValueError('A template needs at least one section.')
    if not any(s['required'] for s in out):
        raise ValueError('Mark at least one section as required (usually the impression).')
    return out


@transaction.atomic
def save_template(actor, d, template_id=None):
    if role(actor) not in ADMINS | {RoleType.RADIOLOGIST}:
        raise PermissionError('Only the Radiology Admin or a radiologist edits report templates.')
    t = ReportTemplate.objects.select_for_update().get(id=template_id) if template_id else ReportTemplate()
    name = _text(d.get('name'), 'the template name', 3)[:120]
    study = Study.objects.filter(id=d['studyId']).first() if d.get('studyId') else None
    modality = None if study else Modality.objects.filter(code=d.get('modality')).first()
    if not study and not modality:
        raise ValueError('A template is for a modality or for one study.')
    clash = ReportTemplate.objects.filter(is_active=True).exclude(id=t.id)
    if bool(d.get('active', True)) and (clash.filter(study=study).exists() if study else clash.filter(modality=modality, study__isnull=True).exists()):
        raise ValueError('An active template already covers this; change that one or switch it off first.')
    before = template_dict(t) if template_id else {}
    t.name, t.study, t.modality = name, study, (study.modality if study else modality)
    t.sections, t.is_active, t.updated_by = _clean_sections(d.get('sections')), bool(d.get('active', True)), actor
    t.save()
    AuditLog.objects.create(action='RADIOLOGY_TEMPLATE_SAVED', entity_name='RadiologyAdmin', entity_id=str(t.id), performed_by=actor,
                            details={'department': 'RADIOLOGY', 'text': f'Saved report template {t.name}', 'before': before,
                                     'after': {'name': t.name, 'sections': t.sections}})
    return t


# ---------------------------------------------------------------- the report

def report_dict(r):
    if not r:
        return None
    return {'id': str(r.id), 'status': r.status, 'templateName': r.template.name if r.template_id else None, 'sections': r.sections,
            'author': _name(r.author), 'authorId': str(r.author_id), 'critical': r.critical, 'criticalFinding': r.critical_finding,
            'createdAt': r.created_at.isoformat(), 'updatedAt': r.updated_at.isoformat(),
            'signedBy': _name(r.signed_by), 'signedAt': r.signed_at.isoformat() if r.signed_at else None,
            'addenda': [{'id': str(a.id), 'text': a.text, 'by': _name(a.by), 'at': a.at.isoformat()} for a in r.addenda.select_related('by')]}


def _lock(order_id):
    return RadiologyOrder.objects.select_for_update().select_related('patient', 'study').get(id=order_id)


@transaction.atomic
def save_draft(actor, order_id, sections, critical=False, critical_finding='', take_over_reason=''):
    """Create or update the draft. Another radiologist's draft is taken over only with a reason (audited)."""
    _radiologist(actor)
    o = _lock(order_id)
    if o.status not in (OrderStatus.SCANNED, OrderStatus.REPORTED):
        raise ValueError('The study must be scanned before it is reported.')
    r = RadiologyReport.objects.select_for_update().filter(order=o).first()
    if r and r.status == ReportStatus.SIGNED:
        raise ValueError('This report is signed: add an addendum instead.')
    if not r:
        t = template_for(o.study)
        r = RadiologyReport(order=o, template=t, author=actor,
                            sections=[{**s, 'text': s.get('default', '')} for s in (t.sections if t else DEFAULT_SECTIONS)])
    elif r.author_id != actor.id:
        reason = _text(take_over_reason, 'why you take over this draft')
        _audit(actor, 'REPORT_TAKEN_OVER', o, from_author=_name(r.author), reason=reason)
        r.author = actor
    texts = {str(s.get('key')): str(s.get('text') or '') for s in (sections or [])}
    r.sections = [{**s, 'text': texts.get(s['key'], s.get('text', ''))[:20000]} for s in r.sections]
    r.critical = bool(critical)
    r.critical_finding = str(critical_finding or '').strip()[:500] if r.critical else ''
    r.save()
    return r


def _required_missing(r):
    return [s['label'] for s in r.sections if s.get('required') and len((s.get('text') or '').strip()) < 3]


@transaction.atomic
def sign(actor, order_id, sections=None, critical=False, critical_finding=''):
    _radiologist(actor)
    if sections is not None:
        save_draft(actor, order_id, sections, critical, critical_finding)
    o = _lock(order_id)
    r = RadiologyReport.objects.select_for_update().filter(order=o).first()
    if not r:
        raise ValueError('Write the report first.')
    if r.status == ReportStatus.SIGNED:
        raise ValueError(f'Already signed by {_name(r.signed_by)}.')
    if r.author_id != actor.id:
        raise PermissionError(f'This draft is {_name(r.author)}\'s: take it over first.')
    missing = _required_missing(r)
    if missing:
        raise ValueError(f'Complete: {", ".join(missing)}.')
    if r.critical and len(r.critical_finding) < 5:
        raise ValueError('Describe the critical finding for the call-back.')
    if o.study.pndt:
        from .models import FormF
        f = FormF.objects.filter(order=o).first()
        if not f or not f.sonologist_declared_at:
            raise ValueError("The sonologist's Form F declaration must be signed before the obstetric report.")
    r.status, r.signed_by, r.signed_at = ReportStatus.SIGNED, actor, timezone.now()
    r.save()
    o.status = OrderStatus.REPORTED
    o.save(update_fields=['status'])
    _audit(actor, 'REPORT_SIGNED', o, report=str(r.id), critical=r.critical)
    if r.critical:
        _raise_critical(actor, o, r.critical_finding)
    from .delivery import publish
    publish(actor, r)                      # phase 6: the final report PDF, generated from the signed text
    return r


@transaction.atomic
def addendum(actor, order_id, text, critical_finding=''):
    """A correction or addition after signing: never overwrites the report. A new critical finding opens a call-back."""
    _radiologist(actor)
    o = _lock(order_id)
    r = RadiologyReport.objects.select_for_update().filter(order=o).first()
    if not r or r.status != ReportStatus.SIGNED:
        raise ValueError('Addenda are added to a signed report.')
    a = ReportAddendum.objects.create(report=r, text=_text(text, 'the addendum')[:10000], by=actor)
    _audit(actor, 'REPORT_ADDENDUM', o, report=str(r.id), addendum=str(a.id))
    from .delivery import publish
    publish(actor, r)                      # a new version of the PDF; the previous one is withdrawn as superseded
    if (critical_finding or '').strip():
        if CriticalFinding.objects.filter(order=o).exists():   # one call-back per study; its history is never replaced
            raise ValueError('This study already has a critical call-back; record the new finding in the addendum and call the doctor.')
        _raise_critical(actor, o, critical_finding.strip())
    return a


# ---------------------------------------------------------------- critical findings

def _raise_critical(actor, order, finding):
    cfg = RadiologySettings.get()
    cf = CriticalFinding.objects.create(order=order, finding=finding[:500], raised_by=actor, ack_window_minutes=cfg.critical_ack_minutes)
    _audit(actor, 'CRITICAL_RAISED', order, finding=cf.finding, window=cf.ack_window_minutes)
    return cf


def _ordering_doctor(order):
    ward = order.ipd_investigations.select_related('ordered_doctor__user', 'admission__admitting_doctor__user').first()
    if ward:   # a ward order: the doctor who ordered it, else the admitting doctor
        doc = ward.ordered_doctor or ward.admission.admitting_doctor
        if doc and doc.user.is_active:
            return doc.user
    if order.visit_id:
        from apps.opd.models import OpdVisit
        v = OpdVisit.objects.filter(id=order.visit_id).select_related('doctor__user').first()
        if v and v.doctor_id and v.doctor.user.is_active:
            return v.doctor.user
    return None


@transaction.atomic
def call_attempt(actor, finding_id, outcome, note=''):
    if role(actor) not in STAFF:
        raise PermissionError('Only Radiology staff record call attempts.')
    cf = CriticalFinding.objects.select_for_update().select_related('order__patient').get(id=finding_id)
    if cf.acknowledged_at:
        raise ValueError('This call-back is already acknowledged.')
    if outcome not in OUTCOMES:
        raise ValueError(f'Outcome must be one of {", ".join(OUTCOMES)}.')
    cf.attempts = [*cf.attempts, {'at': timezone.now().isoformat(), 'outcome': outcome, 'note': str(note or '')[:300], 'by': _name(actor)}]
    cf.save(update_fields=['attempts'])
    _audit(actor, 'CRITICAL_CALL_ATTEMPT', cf.order, outcome=outcome)
    return cf


@transaction.atomic
def acknowledge(actor, finding_id, received_by_name, received_by_role, read_back):
    """Closed only by a read-back: the receiving clinician repeated the finding back."""
    if role(actor) not in STAFF:
        raise PermissionError('Only Radiology staff record the read-back.')
    cf = CriticalFinding.objects.select_for_update().select_related('order__patient').get(id=finding_id)
    if cf.acknowledged_at:
        raise ValueError('Already acknowledged.')
    if not read_back:
        raise ValueError('The call-back closes only when the finding was read back.')
    cf.received_by_name = _text(received_by_name, 'who received the call', 3)[:150]
    cf.received_by_role = _text(received_by_role, 'their role', 2)[:80]
    cf.read_back_confirmed, cf.acknowledged_at, cf.recorded_by = True, timezone.now(), actor
    cf.save()
    _audit(actor, 'CRITICAL_ACKNOWLEDGED', cf.order, received_by=cf.received_by_name, role=cf.received_by_role,
           minutes=int((cf.acknowledged_at - cf.raised_at).total_seconds() // 60))
    return cf


def recipients(cf, tier):
    if tier == 1:
        people = [u for u in [_ordering_doctor(cf.order)] if u]
        people += list(User.objects.filter(role=RoleType.RADIOLOGIST, is_active=True))
    elif tier == 2:
        from apps.organization.models import StaffDepartmentAssignment
        people = [a.user for a in StaffDepartmentAssignment.objects.filter(department__code='RADIOLOGY', is_active=True,
                                                                            user__role=RoleType.DEPARTMENT_ADMIN, user__is_active=True).select_related('user')]
    else:
        people = list(User.objects.filter(role=RoleType.HOSPITAL_ADMIN, is_active=True))
    seen, out = set(), []
    for u in people:
        if u.id not in seen:
            seen.add(u.id)
            out.append({'id': str(u.id), 'name': _name(u), 'role': u.role})
    return out


def escalate_overdue(now=None):
    """Every overdue tier of every open call-back, once. Returns how many tiers were recorded."""
    now = now or timezone.now()
    done = 0
    for cf_id in CriticalFinding.objects.filter(acknowledged_at__isnull=True).values_list('id', flat=True):
        with transaction.atomic():
            cf = CriticalFinding.objects.select_for_update().select_related('order__patient').get(id=cf_id)
            had = {e['tier'] for e in cf.escalations}
            for tier in (1, 2, 3):
                if tier in had or now < cf.raised_at + timedelta(minutes=cf.ack_window_minutes * tier):
                    continue
                who = recipients(cf, tier)
                cf.escalations = [*cf.escalations, {'tier': tier, 'label': TIERS[tier], 'at': now.isoformat(), 'notified': who, 'noOneAvailable': not who}]
                AuditLog.objects.create(action='RADIOLOGY_CRITICAL_ESCALATED', entity_name='RadiologyOrder', entity_id=str(cf.order_id),
                                        details={'department': 'RADIOLOGY', 'accession': cf.order.accession_number, 'tier': tier,
                                                 'notified': [w['name'] for w in who]})
                done += 1
            cf.save(update_fields=['escalations'])
    return done


def finding_dict(cf, now=None):
    now = now or timezone.now()
    minutes = int(((cf.acknowledged_at or now) - cf.raised_at).total_seconds() // 60)
    o, doc = cf.order, _ordering_doctor(cf.order)
    return {'id': str(cf.id), 'orderId': str(o.id), 'accession': o.accession_number, 'patient': f'{o.patient.first_name} {o.patient.last_name}'.strip(),
            'uhid': o.patient.uhid, 'study': o.study.name, 'finding': cf.finding, 'raisedBy': _name(cf.raised_by), 'raisedAt': cf.raised_at.isoformat(),
            'orderingClinician': _name(doc) or o.requesting_clinician, 'windowMinutes': cf.ack_window_minutes, 'minutesOpen': minutes,
            'overdue': not cf.acknowledged_at and minutes > cf.ack_window_minutes, 'attempts': cf.attempts, 'escalations': cf.escalations,
            'acknowledged': bool(cf.acknowledged_at), 'acknowledgedAt': cf.acknowledged_at.isoformat() if cf.acknowledged_at else None,
            'receivedBy': cf.received_by_name, 'receivedRole': cf.received_by_role, 'recordedBy': _name(cf.recorded_by)}


def findings(open_only=False):
    qs = CriticalFinding.objects.select_related('order__patient', 'order__study', 'raised_by', 'recorded_by')
    if open_only:
        qs = qs.filter(acknowledged_at__isnull=True)
    now = timezone.now()
    return [finding_dict(cf, now) for cf in qs[:300]]


# ---------------------------------------------------------------- worklist

def reporting_worklist(scope='todo', me=None):
    """todo: scanned, not yet signed (STAT first, overdue against the study's report target); signed: the last 7 days."""
    from .scans import scans_of
    now = timezone.now()
    if scope == 'signed':
        qs = RadiologyOrder.objects.filter(status=OrderStatus.REPORTED, report__signed_at__gte=now - timedelta(days=7))
    else:
        qs = RadiologyOrder.objects.filter(status=OrderStatus.SCANNED)
    rows = []
    for o in qs.select_related('patient', 'study').prefetch_related('scans'):
        r = RadiologyReport.objects.filter(order=o).select_related('author', 'signed_by').first()
        done = [s for s in o.scans.all() if s.status == 'COMPLETED']
        scanned_at = max((s.ended_at for s in done if s.ended_at), default=o.ordered_at)
        due = scanned_at + timedelta(hours=o.study.tat_hours)
        rows.append({'id': str(o.id), 'accession': o.accession_number, 'priority': o.priority, 'status': o.status,
                     'patient': {'name': f'{o.patient.first_name} {o.patient.last_name}'.strip(), 'uhid': o.patient.uhid, 'gender': o.patient.gender},
                     'study': {'name': o.study.name, 'modality': o.study.modality_id, 'pndt': o.study.pndt},
                     'scannedAt': scanned_at.isoformat(), 'dueAt': due.isoformat(), 'overdue': scope != 'signed' and now > due,
                     'draftBy': _name(r.author) if r and r.status == 'DRAFT' else None, 'mine': bool(r and me and r.author_id == me.id),
                     'signedBy': _name(r.signed_by) if r and r.signed_by_id else None, 'critical': bool(r and r.critical)})
    rank = {'STAT': 0, 'URGENT': 1, 'ROUTINE': 2}
    rows.sort(key=lambda x: (rank[x['priority']], not x['overdue'], x['dueAt']))
    return rows
