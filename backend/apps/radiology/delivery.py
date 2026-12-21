"""Radiology phase 6: delivery and closure.

Signing a report (and every addendum) generates the final report PDF from the signed text: stored on the order as
FINAL_REPORT, never overwritten (each addendum makes a new version; the previous one is withdrawn as superseded).
The printout carries a verification code that staff can check. Handovers (print, films, CD, portal) are recorded with
who received them. A patient login sees only the patients staff have linked to it after checking identity in person
(never inferred from an e-mail or phone), only signed reports, and every view is logged.

Reconciliation compares, for each order, what Billing charged with what was done: scanned and not paid (no exception,
not IPD), paid and cancelled without a refund, charged and never scanned, emergency exceptions still unpaid."""
import io
import secrets
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from .models import DeliveryKind, OrderStatus, RadiologyOrder, RadiologyReport, ReportDelivery, ReportStatus
from .permissions import ADMINS, STAFF, role

DESK = {RoleType.RADIOLOGY_FRONT_DESK} | ADMINS
CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'      # no 0/O or 1/I


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _audit(actor, action, order, **details):
    AuditLog.objects.create(action=f'RADIOLOGY_{action}', entity_name='RadiologyOrder', entity_id=str(order.id), performed_by=actor,
                            details={'department': 'RADIOLOGY', 'accession': order.accession_number, 'patient': order.patient.uhid, **details})


def _text(v, what, n=3):
    v = (v or '').strip()
    if len(v) < n:
        raise ValueError(f'Give {what}.')
    return v


# ---------------------------------------------------------------- the PDF

def _age(dob):
    from .orders import _age as age
    return age(dob)


def build_pdf(report):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    from xml.sax.saxutils import escape
    from apps.organization.models import HospitalProfile

    o, p = report.order, report.order.patient
    hp = HospitalProfile.objects.first()
    styles = getSampleStyleSheet()
    body = ParagraphStyle('b', parent=styles['BodyText'], fontSize=10, leading=14)
    head = ParagraphStyle('h', parent=styles['Heading4'], spaceBefore=8, spaceAfter=2)
    small = ParagraphStyle('s', parent=body, fontSize=8, textColor=colors.grey)
    para = lambda t, st=body: Paragraph(escape(t or '').replace('\n', '<br/>'), st)  # noqa: E731
    scan = o.scans.filter(status='COMPLETED').order_by('-ended_at').first()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=15 * mm, bottomMargin=15 * mm,
                            title=f'{o.accession_number} {o.study.name}', author=_name(report.signed_by))
    flow = [Paragraph(escape(hp.name if hp else 'Hospital'), styles['Title']),
            para(f'Department of Radiology & Imaging{" · " + hp.address if hp and hp.address else ""}', small), Spacer(1, 4 * mm)]
    rows = [['Patient', f'{p.first_name} {p.last_name}'.strip(), 'UHID', p.uhid],
            ['Age / sex', f'{_age(p.date_of_birth) if _age(p.date_of_birth) is not None else "—"} / {p.gender.title()}', 'Accession', o.accession_number],
            ['Study', o.study.name, 'Referred by', o.requesting_clinician or '—'],
            ['Scanned', timezone.localtime(scan.ended_at).strftime('%d %b %Y %H:%M') if scan and scan.ended_at else '—',
             'Reported', timezone.localtime(report.signed_at).strftime('%d %b %Y %H:%M')]]
    t = Table(rows, colWidths=[24 * mm, 62 * mm, 24 * mm, 64 * mm])
    t.setStyle(TableStyle([('FONTSIZE', (0, 0), (-1, -1), 9), ('TEXTCOLOR', (0, 0), (0, -1), colors.grey), ('TEXTCOLOR', (2, 0), (2, -1), colors.grey),
                           ('BOX', (0, 0), (-1, -1), 0.5, colors.lightgrey), ('INNERGRID', (0, 0), (-1, -1), 0.25, colors.lightgrey)]))
    flow += [t, Spacer(1, 4 * mm)]
    for s in report.sections:
        if (s.get('text') or '').strip():
            flow += [Paragraph(escape(s['label']), head), para(s['text'])]
    if report.critical:
        flow += [Paragraph('Critical finding', head), para(report.critical_finding)]
    for a in report.addenda.select_related('by'):
        flow += [Paragraph(f"Addendum — {escape(_name(a.by))}, {timezone.localtime(a.at).strftime('%d %b %Y %H:%M')}", head), para(a.text)]
    flow += [Spacer(1, 8 * mm), para(f'Electronically signed by {_name(report.signed_by)}, {timezone.localtime(report.signed_at).strftime("%d %b %Y %H:%M")}'),
             para(f'Verification code: {report.verify_code}  ·  version {report.addenda.count() + 1}', small),
             para('This report is the radiologist\'s interpretation. Machine printouts and images are not the report.', small)]
    doc.build(flow)
    return buf.getvalue()


def publish(actor, report):
    """Generate the PDF for the signed report (called on signing and on every addendum)."""
    from apps.documents.services import store_generated
    if report.status != ReportStatus.SIGNED:
        raise ValueError('Only a signed report is published.')
    if not report.verify_code:
        for _ in range(5):
            code = ''.join(secrets.choice(CODE_CHARS) for _ in range(10))
            if not RadiologyReport.objects.filter(verify_code=code).exists():
                report.verify_code = code
                report.save(update_fields=['verify_code'])
                break
    f = store_generated(actor, 'radiology.order', report.order_id, 'FINAL_REPORT', f'{report.order.accession_number}.pdf', build_pdf(report),
                        note='Signed report' if not report.addenda.exists() else f'With {report.addenda.count()} addendum/addenda')
    _audit(actor, 'REPORT_PUBLISHED', report.order, version=f.version, file=str(f.id))
    return f


def current_pdf(order):
    from apps.documents.models import StoredFile
    return StoredFile.objects.filter(owner_type='radiology.order', owner_id=str(order.id), kind='FINAL_REPORT', withdrawn_at__isnull=True).order_by('-version').first()


def verify(code):
    """Staff check a printed report: is it genuine and is it the current version?"""
    r = RadiologyReport.objects.filter(verify_code=str(code or '').strip().upper()).select_related('order__patient', 'order__study', 'signed_by').first()
    if not r:
        return {'valid': False}
    p = r.order.patient
    return {'valid': True, 'accession': r.order.accession_number, 'patient': f'{p.first_name[:1]}. {p.last_name}', 'uhid': p.uhid,
            'study': r.order.study.name, 'signedBy': _name(r.signed_by), 'signedAt': r.signed_at.isoformat(),
            'currentVersion': r.addenda.count() + 1}


# ---------------------------------------------------------------- handover

@transaction.atomic
def deliver(actor, order_id, d):
    if role(actor) not in DESK:
        raise PermissionError('The front desk records handovers.')
    o = RadiologyOrder.objects.select_for_update().select_related('patient', 'study').get(id=order_id)
    kind = d.get('kind')
    if kind not in DeliveryKind.values or kind == DeliveryKind.DIGITAL:
        raise ValueError('Choose printed report, films or CD.')
    if kind == DeliveryKind.PRINT and o.status != OrderStatus.REPORTED:
        raise ValueError('Only a signed report is handed over; drafts are never released.')
    if kind in (DeliveryKind.FILM, DeliveryKind.CD) and o.status not in (OrderStatus.SCANNED, OrderStatus.REPORTED):
        raise ValueError('Films or a CD are handed over after the scan.')
    relation = str(d.get('relation') or '').strip().upper()[:40]
    if not relation:
        raise ValueError('Record who collected it: the patient or their relation.')
    who = _text(d.get('handedTo'), 'who received it')[:150]
    id_checked = str(d.get('idChecked') or '').strip()[:150]
    if relation != 'SELF' and len(id_checked) < 4:
        raise ValueError('Someone collecting for the patient must show ID: record what was checked.')
    version = (o.report.addenda.count() + 1) if hasattr(o, 'report') else 0
    dv = ReportDelivery.objects.create(order=o, kind=kind, report_version=version, handed_to=who, relation=relation, id_checked=id_checked,
                                       note=str(d.get('note') or '').strip()[:255], by=actor)
    _audit(actor, 'HANDED_OVER', o, kind=kind, to=who, relation=relation, version=version)
    return dv


def deliveries(order):
    return [{'id': str(x.id), 'kind': x.kind, 'kindLabel': x.get_kind_display(), 'version': x.report_version, 'handedTo': x.handed_to,
             'relation': x.relation, 'idChecked': x.id_checked, 'note': x.note, 'by': _name(x.by), 'at': x.at.isoformat()}
            for x in order.deliveries.select_related('by')]


# ---------------------------------------------------------------- patient portal

def find_portal_accounts(q):
    q = (q or '').strip()
    if len(q) < 3:
        return []
    from django.db.models import Q
    users = User.objects.filter(role=RoleType.PATIENT, is_active=True).filter(Q(email__icontains=q) | Q(phone_number__icontains=q) | Q(username__icontains=q))[:10]
    return [{'id': str(u.id), 'name': _name(u), 'email': u.email, 'phone': u.phone_number} for u in users]


@transaction.atomic
def link_portal(actor, patient_id, user_id, relation, id_checked):
    from apps.patients.models import Patient, PatientPortalLink
    if role(actor) not in DESK:
        raise PermissionError('The front desk links patient logins.')
    p = Patient.objects.get(id=patient_id)
    u = User.objects.filter(id=user_id, role=RoleType.PATIENT, is_active=True).first()
    if not u:
        raise ValueError('Choose a patient login.')
    relation = str(relation or '').strip().upper()[:40]
    if not relation:
        raise ValueError('Record whose login this is: the patient or their relation.')
    checked = _text(id_checked, 'the ID you checked in person (e.g. Aadhaar ending 4521)', 4)[:150]
    if PatientPortalLink.objects.filter(user=u, patient=p, ended_at__isnull=True).exists():
        raise ValueError('This login is already linked to the patient.')
    link = PatientPortalLink.objects.create(user=u, patient=p, relation=relation, id_checked=checked, linked_by=actor)
    AuditLog.objects.create(action='PATIENT_PORTAL_LINKED', entity_name='Patient', entity_id=str(p.id), performed_by=actor,
                            details={'department': 'RADIOLOGY', 'patient': p.uhid, 'login': u.email, 'relation': link.relation, 'id_checked': checked})
    return link


def _linked_patients(user):
    from apps.patients.models import PatientPortalLink
    return list(PatientPortalLink.objects.filter(user=user, ended_at__isnull=True).values_list('patient_id', flat=True))


def my_reports(user):
    if user.role != RoleType.PATIENT:
        raise PermissionError('This is for patient logins.')
    out = []
    for o in RadiologyOrder.objects.filter(patient_id__in=_linked_patients(user), status=OrderStatus.REPORTED).select_related('patient', 'study', 'report'):
        out.append({'id': str(o.id), 'accession': o.accession_number, 'study': o.study.name, 'patient': f'{o.patient.first_name} {o.patient.last_name}'.strip(),
                    'signedAt': o.report.signed_at.isoformat(), 'signedBy': _name(o.report.signed_by), 'addenda': o.report.addenda.count()})
    return sorted(out, key=lambda r: r['signedAt'], reverse=True)


def my_report_pdf(user, order_id):
    """The patient's own signed report only; every view logged (and recorded as a portal delivery once)."""
    if user.role != RoleType.PATIENT:
        raise PermissionError('This is for patient logins.')
    o = RadiologyOrder.objects.select_related('patient', 'report').filter(id=order_id, patient_id__in=_linked_patients(user), status=OrderStatus.REPORTED).first()
    if not o:
        raise LookupError('Report not found.')
    f = current_pdf(o)
    if not f:
        raise LookupError('The report is being prepared; try again shortly.')
    version = o.report.addenda.count() + 1
    with transaction.atomic():
        AuditLog.objects.create(action='FILE_VIEWED', entity_name='StoredFile', entity_id=str(f.id), performed_by=user,
                                details={'owner': f'radiology.order:{o.id}', 'kind': 'FINAL_REPORT', 'portal': True, 'patient': o.patient.uhid})
        if not ReportDelivery.objects.filter(order=o, kind=DeliveryKind.DIGITAL, report_version=version, by=user).exists():
            ReportDelivery.objects.create(order=o, kind=DeliveryKind.DIGITAL, report_version=version, handed_to=_name(user), relation='PORTAL', by=user)
    return f


# ---------------------------------------------------------------- reconciliation

def reconcile(start, end, unscanned_days=3):
    """Every order in the period with what Billing holds against what was done, and the mismatches to act on."""
    from apps.billing.models import BillableChargeItem, RefundRequest
    from .orders import payment
    orders = list(RadiologyOrder.objects.filter(ordered_at__date__gte=start, ordered_at__date__lte=end)
                  .select_related('patient', 'study').prefetch_related('scans', 'deliveries'))
    ids = [str(o.id) for o in orders]
    charges = {}
    for c in BillableChargeItem.objects.filter(department='RADIOLOGY', source_reference_id__in=ids).select_related('invoice'):
        charges.setdefault(c.source_reference_id, []).append(c)
    refunds = set(RefundRequest.objects.filter(refund_number__in=[o.refund_reference for o in orders if o.refund_reference]).values_list('refund_number', flat=True))
    now, rows = timezone.now(), []
    totals = {'orders': 0, 'charged': 0, 'paid': 0, 'scanned': 0, 'reported': 0, 'issues': 0}
    for o in orders:
        pay = payment(o, charges.get(str(o.id), []))
        scanned = any(s.status == 'COMPLETED' for s in o.scans.all())
        issues = []
        if scanned and pay['state'] == 'PENDING':
            issues.append('Scanned but not paid (no emergency exception, not IPD)')
        if pay['state'] == 'EXCEPTION':
            issues.append('Emergency exception: charge still to collect')
        if o.status == OrderStatus.CANCELLED and any(c.invoice_id and c.invoice.paid > 0 for c in charges.get(str(o.id), [])) and o.refund_reference not in refunds:
            issues.append('Cancelled after payment without a refund request')
        if not scanned and o.status not in (OrderStatus.CANCELLED,) and o.ordered_at < now - timedelta(days=unscanned_days):
            issues.append(f'Not scanned {unscanned_days}+ days after ordering')
        if o.status == OrderStatus.REPORTED and not o.deliveries.exists():
            issues.append('Reported, not handed over yet')
        consumables = [c for s in o.scans.all() for c in (s.consumables or [])]
        totals['orders'] += 1
        totals['charged'] += float(pay.get('amount') or 0) if pay['state'] != 'CANCELLED' else 0
        totals['paid'] += float(pay.get('amount') or 0) if pay['state'] == 'PAID' else 0
        totals['scanned'] += scanned
        totals['reported'] += o.status == OrderStatus.REPORTED
        totals['issues'] += bool(issues)
        rows.append({'id': str(o.id), 'accession': o.accession_number, 'date': timezone.localtime(o.ordered_at).date().isoformat(),
                     'patient': f'{o.patient.first_name} {o.patient.last_name}'.strip(), 'uhid': o.patient.uhid, 'study': o.study.name,
                     'status': o.status, 'payment': pay, 'scanned': scanned, 'consumables': [{'name': c['name'], 'qty': c['qty']} for c in consumables],
                     'delivered': [d.kind for d in o.deliveries.all()], 'issues': issues})
    rows.sort(key=lambda r: (not r['issues'], r['date']))
    return {'from': start.isoformat(), 'to': end.isoformat(), 'totals': totals, 'rows': rows}


def is_staff(user):
    return role(user) in STAFF
