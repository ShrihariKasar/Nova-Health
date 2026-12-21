"""Discharged patients: every completed stay, and what happened in it (decision 9 Nov 2026).

GET /ipd/discharged?search=&days=   the list: who left, how, when, and whether the bill is paid
GET /ipd/discharged/{pk}            one stay from admission to exit (step 2)

Who sees it: Hospital / Super Admin, the Ward Manager, the Billing Supervisor and the IPD department admin (who also
keeps the medical records; 9 Dec 2026) see every stay, read only; a doctor or surgeon
sees the stays they cared for (care team at any time, or admitting doctor). Nurses and cashiers work on patients still
in hospital and do not open past stays here.
"""
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import RoleType as R

from .models import InpatientAdmission

CLOSED = ('DISCHARGED', 'LAMA', 'ABSCONDED', 'TRANSFERRED_OUT', 'DECEASED')
SEE_ALL = (R.HOSPITAL_ADMIN, R.SUPER_ADMIN, R.WARD_MANAGER, R.BILLING_SUPERVISOR)
DOCTORS = (R.DOCTOR, R.SURGEON)


def sees_all(user) -> bool:
    """Every stay: the SEE_ALL roles, and an admin of the IPD department (gap §30.6 I6)."""
    role = getattr(user, 'role', None)
    if role in SEE_ALL:
        return True
    from apps.organization.access import is_assigned
    from .permissions import IPD_DEPARTMENT
    return role == R.DEPARTMENT_ADMIN and is_assigned(user, IPD_DEPARTMENT)


class CanSeeDischarged(BasePermission):
    message = 'Past stays are for the Ward Manager, the Billing Supervisor, admins (incl. the IPD department admin) and the doctors who cared for the patient.'

    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and (getattr(u, 'role', None) in DOCTORS or sees_all(u)))


def visible_to(user, current=False):
    # 20 Nov 2026: the Ward Manager (and the other SEE_ALL roles) also follow patients still in hospital, read only
    if sees_all(user):
        return InpatientAdmission.objects.exclude(status__in=CLOSED) if current else InpatientAdmission.objects.filter(status__in=CLOSED)
    qs = InpatientAdmission.objects.filter(status__in=CLOSED)
    # a doctor: the stays they were responsible for
    return qs.filter(Q(care_team__user=user) | Q(admitting_doctor__user=user) | Q(surgeries__primary_surgeon__user=user)).distinct()


def _money(adm):
    from apps.billing.services import IPDRunningLedgerService
    try:
        due = IPDRunningLedgerService.get_running_bill_summary(adm)['net_balance']
    except Exception:
        return {'state': 'UNKNOWN', 'amount': 0.0}
    if due > 0:
        return {'state': 'DUE', 'amount': float(due)}
    if due < 0:
        return {'state': 'REFUND', 'amount': float(-due)}
    return {'state': 'PAID', 'amount': 0.0}


def _doctor(adm):
    d = adm.admitting_doctor
    return (d.user.get_full_name() if d and d.user else '') or ''


def row(adm):
    return {
        'admissionId': str(adm.id), 'admissionNumber': adm.admission_number,
        'patient': f'{adm.patient.first_name} {adm.patient.last_name}'.strip(), 'uhid': adm.patient.uhid,
        'ward': adm.ward_name, 'consultant': _doctor(adm),
        'admittedAt': adm.admission_date.isoformat() if adm.admission_date else None,
        'dischargedAt': adm.discharge_date.isoformat() if adm.discharge_date else None,
        'howLeft': adm.status, 'howLeftLabel': adm.get_status_display(),
        'days': ((adm.discharge_date or timezone.now()).date() - adm.admission_date.date()).days + 1 if adm.admission_date else None,
        'money': _money(adm),
    }


class DischargedListView(APIView):
    permission_classes = [CanSeeDischarged]

    def get(self, request):
        current = request.query_params.get('scope') == 'current'
        qs = visible_to(request.user, current).select_related('patient', 'admitting_doctor__user')
        days = request.query_params.get('days')
        if days and days.isdigit() and not current:
            qs = qs.filter(discharge_date__gte=timezone.now() - timedelta(days=int(days)))
        q = (request.query_params.get('search') or '').strip()
        if q:
            qs = qs.filter(Q(patient__first_name__icontains=q) | Q(patient__last_name__icontains=q) | Q(patient__uhid__icontains=q)
                           | Q(admission_number__icontains=q))
        rows = [row(a) for a in qs.order_by('-admission_date' if current else '-discharge_date')[:200]]
        return Response({'rows': rows, 'seesAll': sees_all(request.user)})


# ---------------------------------------------------------------- step 2: one stay, admission to exit

def _who(u):
    return (u.get_full_name() or u.username) if u else ''


def _doc(d):
    return f'Dr. {d.user.get_full_name()}' if d and getattr(d, 'user', None) else ''


def _iso(t):
    return t.isoformat() if t else None


def _emergency(adm, add):
    """The Emergency visit that led to this stay (sent to OT or admitted from it), before the admission."""
    from apps.emergency.models import EdVisit
    ids = {s.ed_visit_id for s in adm.surgeries.all() if s.ed_visit_id}
    if adm.admission_date:
        ids |= set(EdVisit.objects.filter(patient=adm.patient, arrived_at__lte=adm.admission_date,
                                          arrived_at__gte=adm.admission_date - timedelta(days=2)).values_list('id', flat=True))
    for v in EdVisit.objects.filter(id__in=ids).select_related('registered_by', 'attending_doctor'):
        add(v.arrived_at, 'EMERGENCY', f'Arrived in Emergency ({v.ed_number})', '', _who(v.registered_by))
        if v.triaged_at:
            add(v.triaged_at, 'EMERGENCY', f'Triage: {v.get_triage_category_display() if v.triage_category else ""}', '')
        if v.seen_at:
            add(v.seen_at, 'EMERGENCY', 'Seen by the Emergency doctor', '', _who(v.attending_doctor))
        for o in v.orders.select_related('ordered_by'):
            add(o.ordered_at, 'EMERGENCY', f'{o.get_kind_display()} ordered in Emergency: {o.name}', o.get_status_display(), _who(o.ordered_by))
        d = getattr(v, 'disposition', None)
        if d:
            add(d.decided_at or v.decided_at, 'EMERGENCY', f'Emergency decision: {d.get_kind_display()}', d.diagnosis, _who(d.decided_by))


def _end(adm):
    return adm.discharge_date or timezone.now()


def _opd(adm, add):
    """The patient's OPD visits up to the end of this stay: triage, the doctor's diagnosis and the prescription (20 Nov 2026)."""
    from apps.opd.models import OpdVisit
    end = _end(adm)
    for v in (OpdVisit.objects.filter(patient=adm.patient, visit_date__lte=end.date())
              .select_related('doctor__user', 'created_by').order_by('visit_date')):
        add(v.issued_at, 'OPD', f'OPD visit {v.visit_number} (token {v.token_number})', v.get_status_display(), _doc(v.doctor))
        tr = getattr(v, 'triage', None)
        if tr and tr.triaged_at:
            bits = [tr.chief_complaint, tr.allergies and f'allergies: {", ".join(map(str, tr.allergies))}',
                    tr.fall_risk and 'fall risk', tr.pregnancy and f'pregnancy: {tr.pregnancy}', tr.nurse_notes]
            add(tr.triaged_at, 'OPD', 'Nurse triage', ' · '.join(str(b) for b in bits if b)[:400], _who(tr.triaged_by))
        c = getattr(v, 'consultation', None)
        if c:
            add(c.created_at, 'OPD', f'Doctor consultation: {c.provisional_diagnosis or "diagnosis not recorded"}',
                ' · '.join(x for x in [c.chief_complaint, c.advice] if x)[:400], _doc(c.doctor))
        for rx in v.prescriptions.prefetch_related('items'):
            meds = ' · '.join(f'{i.medication_name} {i.dosage} {i.frequency}'.strip() for i in rx.items.all())
            add(rx.created_at, 'PRESCRIPTION', f'Prescription {rx.prescription_number}', meds or rx.instructions or '', _who(rx.performed_by))


def _lab(adm, add):
    """Every lab test for the patient up to the end of this stay (OPD, Emergency and ward), with the results."""
    from apps.lab.models import LabOrder
    for o in (LabOrder.objects.filter(patient=adm.patient, ordered_at__lte=_end(adm))
              .select_related('doctor__user', 'test').prefetch_related('items__test', 'results')):
        tests = ', '.join(i.test.name for i in o.items.all()) or (o.test.name if o.test else '')
        where = 'ward' if o.encounter_id == str(adm.id) else (o.ordering_location or 'OPD')
        add(o.ordered_at, 'LAB', f'Lab test ordered ({where}): {tests}', f'{o.order_number} · {o.get_status_display()}', _doc(o.doctor))
        res = list(o.results.all())
        if res:
            vals = ' · '.join(f'{r.parameter_name} {r.observed_value} {r.unit}'.strip() + ('' if r.flag == 'NORMAL' else f' ({r.get_flag_display()})')
                              for r in res)
            flag = ' · CRITICAL' if o.is_flagged_critical else ' · abnormal' if o.is_flagged_abnormal else ''
            add(max(r.entered_at for r in res), 'RESULT', f'Result: {tests}{flag}', vals[:600], o.pathologist_remarks or '')


def precautions(adm):
    """What the team had to watch for this patient: allergies, conditions, isolation, diet, fall risk, MLC."""
    p, out = adm.patient, []
    if p.allergies:
        out.append({'label': 'Allergies', 'value': ', '.join(map(str, p.allergies)), 'tone': 'red'})
    if p.chronic_conditions:
        out.append({'label': 'Long-term conditions', 'value': ', '.join(map(str, p.chronic_conditions)), 'tone': 'amber'})
    if p.blood_group:
        out.append({'label': 'Blood group', 'value': p.blood_group, 'tone': 'gray'})
    if adm.isolation_required:
        out.append({'label': 'Isolation', 'value': adm.get_isolation_type_display(), 'tone': 'red'})
    out.append({'label': 'Diet', 'value': adm.get_diet_category_display(), 'tone': 'gray'})
    if adm.is_mlc:
        out.append({'label': 'Medico-legal case', 'value': adm.mlc_number or 'Yes', 'tone': 'red'})
    from apps.opd.models import TriageAssessment
    if TriageAssessment.objects.filter(visit__patient=p, fall_risk=True).exists():
        out.append({'label': 'Fall risk', 'value': 'Marked at OPD triage', 'tone': 'amber'})
    return out


def _timeline(adm):
    """Everything that happened, oldest first: {at, kind, title, detail, by}."""
    ev = []

    def add(at, kind, title, detail='', by=''):
        if at:
            ev.append({'at': _iso(at), 'kind': kind, 'title': title, 'detail': detail, 'by': by})

    # the first bed, not the last one: a later move changes the admission's current ward
    transfers = list(adm.bed_transfers.select_related('from_bed', 'from_ward', 'to_bed', 'to_ward', 'transferred_by').order_by('transferred_at'))
    first = transfers[0] if transfers else None
    ward0 = (first.from_ward.name if first and first.from_ward else adm.ward_name)
    bed0 = (first.from_bed.bed_number if first and first.from_bed else adm.bed.bed_number if adm.bed else '')
    add(adm.admission_date, 'ADMISSION', f'Admitted to {ward0}{f" · bed {bed0}" if bed0 else ""}',
        adm.admitting_diagnosis or '', _doc(adm.admitting_doctor))
    _emergency(adm, add)
    for t in transfers:
        add(t.transferred_at, 'TRANSFER', f'Moved to {t.to_ward.name if t.to_ward else ""} · bed {t.to_bed.bed_number if t.to_bed else ""}',
            t.transfer_reason, _who(t.transferred_by))
    for r in adm.clinical_rounds.select_related('doctor__user'):
        add(r.round_timestamp, 'ROUND', f'Doctor round ({r.get_round_type_display().lower()})',
            ' · '.join(x for x in [r.assessment, r.plan_of_care] if x)[:400], _doc(r.doctor))
    for m in adm.medication_orders.select_related('prescribed_by__user').prefetch_related('administrations'):
        given = sum(1 for d in m.administrations.all() if d.status == 'GIVEN')
        add(m.created_at, 'MEDICINE', f'Started {m.medicine_name} {m.dosage} {m.frequency}',
            f'{m.get_route_display()} · {given} dose{"s" if given != 1 else ""} given · {m.get_status_display().lower()}', _doc(m.prescribed_by))
        if m.discontinued_at:
            add(m.discontinued_at, 'MEDICINE', f'Stopped {m.medicine_name}', m.discontinuation_reason, _who(m.discontinued_by))
    _opd(adm, add)
    _lab(adm, add)
    for t in adm.blood_transfusions.select_related('prescribed_by__user'):
        add(t.created_at, 'BLOOD', f'Blood transfusion: {t.get_blood_component_display()} × {t.units_requested}',
            t.clinical_indication, _doc(t.prescribed_by))
    for v in adm.vitals_records.filter(mews_score__gte=5):
        add(v.recorded_at, 'ALERT', f'Warning score (MEWS) {v.mews_score}', '', _who(getattr(v, 'recorded_by', None)))
    for s in adm.surgeries.prefetch_related('events__by').select_related('primary_surgeon__user'):
        for e in s.events.all():
            label = {'SCHEDULED': 'Surgery scheduled', 'RECEIVED_IN_OT': 'Received in the OT', 'IN_SURGERY': 'Surgery started',
                     'IN_RECOVERY': 'Moved to recovery', 'RETURNED_TO_WARD': 'Back on the ward', 'CLOSED': 'Surgery case closed, charges posted',
                     'CANCELLED': 'Surgery cancelled', 'ABANDONED': 'Surgery abandoned'}.get(e.to_status)
            if label:
                add(e.at, 'SURGERY', f'{label}: {s.procedure_name}',
                    f'{s.booking_number}' + (' · received by the ward' if (e.details or {}).get('receivedByWard') else ''), _who(e.by))
    g = getattr(adm, 'gate_clearance', None)
    if g:
        add(g.initiated_at, 'DISCHARGE', 'Discharge started', g.initial_notes, _who(g.initiated_by))
        for flag, name in [('clinical', 'Doctor signed the discharge summary'), ('pharmacy', 'Pharmacy cleared'), ('lab', 'Lab cleared'),
                           ('nursing', 'Nursing cleared'), ('billing', 'Billing cleared')]:
            if getattr(g, f'{flag}_cleared') and getattr(g, f'{flag}_cleared_at', None):
                add(getattr(g, f'{flag}_cleared_at'), 'DISCHARGE', name, '', _who(getattr(g, f'{flag}_cleared_by', None)))
        add(g.gate_pass_issued_at, 'DISCHARGE', f'Gate pass {g.gate_pass_number or ""} issued', '', _who(g.gate_pass_issued_by))
        if g.physical_exit_confirmed:
            add(g.physical_exit_at, 'EXIT', 'Patient left the hospital',
                f'{g.security_exit_gate} · guard {g.security_guard_name}' + (f' ({g.security_staff_code})' if g.security_staff_code else ''),
                _who(g.exit_recorded_by))
    ev.sort(key=lambda e: e['at'])
    return ev


def summary_dict(s):
    """The discharge summary as a stay shows it (shared with the OPD hospital-stays list, plan B 17 Dec 2026)."""
    return {
        'finalDiagnosis': s.final_diagnosis, 'course': s.hospital_course, 'procedures': s.procedures_performed_summary,
        'investigations': s.investigation_findings_summary, 'condition': s.get_discharge_condition_display(),
        'medicines': s.discharge_medications_json or [], 'followUpDate': _iso(s.follow_up_date) if s.follow_up_date else None,
        'followUp': s.follow_up_instructions, 'signed': s.is_digitally_signed, 'signedBy': _who(s.signed_by), 'signedAt': _iso(s.signed_at),
        'writtenBy': _who(getattr(s, 'drafted_by', None)),
    }


def stay(adm):
    s = getattr(adm, 'clinical_discharge_summary', None)
    mrd = getattr(adm, 'mrd_dossier', None)
    from apps.billing.services import CashierWorkspaceService
    try:
        account = CashierWorkspaceService.get_patient_workspace(adm.patient.uhid)['account']
    except Exception:
        account = None
    return {
        **row(adm),
        'diagnosis': adm.admitting_diagnosis or '',
        'summary': s and summary_dict(s),
        'timeline': _timeline(adm),
        'precautions': precautions(adm),
        'inHospital': adm.status not in CLOSED,
        'account': account,
        'records': mrd and {'dossierNumber': mrd.dossier_number, 'status': mrd.get_dossier_status_display(),
                            'icd10': mrd.primary_icd10_code, 'icd10Description': mrd.primary_icd10_description, 'drg': mrd.drg_code},
    }


class DischargedStayView(APIView):
    permission_classes = [CanSeeDischarged]

    def get(self, request, pk):
        u = request.user
        base = InpatientAdmission.objects.all() if sees_all(u) else visible_to(u)
        adm = base.select_related('patient', 'admitting_doctor__user', 'bed').filter(pk=pk).first()
        if not adm:
            return Response({'error': 'This stay is not one you can open.'}, status=404)
        return Response(stay(adm))
