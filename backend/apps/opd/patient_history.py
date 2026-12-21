"""One patient history for the OPD consultation (patient-history plan, 17 Dec 2026).

GET /opd/patients/<uhid>/history   everything this patient has had at the hospital, newest first, at most MAX entries:
    OPD_VISIT  a completed OPD consultation (diagnosis, doctor, prescribed medicines)
    STAY       a hospital stay (the hospital-stays row: signed discharge summary only)
    ED_VISIT   an Emergency visit (the diagnosis only once the disposition is decided)
    SURGERY    an operation (cancelled bookings left out)
    TEST       a signed lab or imaging report from any source (the OPD report-history row)
    MEDICINES  medicines dispensed by the pharmacy (cancelled or undispensed orders left out)
    OTC        an over-the-counter sale linked to this patient (never matched by name or phone)
    PROCEDURE  an OPD procedure (injection, dressing …)
Each entry: {id, kind, at, title, detail, by, place, status, extra}. No amounts, totals or payment details.

Who reads it: the hospital-stays rule (a doctor or surgeon, an assistant who works for a doctor); an assistant's read is
logged. Read only. One query per kind, so the work does not grow with the number of entries.
"""
from datetime import datetime

from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsHospitalStaff

MAX = 500
REFUSED = "Only the doctor and their assistant see a patient's history."
DISPENSED = ('DISPENSED', 'PARTIALLY_DISPENSED')


def _name(u):
    return (u.get_full_name() or u.username) if u else ''


def _dr(profile):
    n = _name(profile.user) if profile and profile.user_id else ''
    return f'Dr. {n}' if n else ''


GENERAL_OPD, STAYS = 'General OPD', 'Hospital stays'
TEST_DEPARTMENT = {'IPD': STAYS, 'ED': 'Emergency', 'WALK_IN': 'Walk-in'}


def _entry(kind, pk, at, title, detail='', by='', place='', status='', extra=None, department='', stay_id=None):
    """`department` is the group the entry belongs to; `stay_id` the admission it happened in (grouping plan)."""
    return at, {'id': f'{kind}:{pk}', 'kind': kind, 'at': at.isoformat(), 'title': title, 'detail': detail or '', 'by': by or '',
                'place': place or '', 'status': status or '', 'extra': extra or {}, 'department': department,
                'stayId': str(stay_id) if stay_id else None}


def _stay_at(adms, at):
    """The stay whose dates hold this moment (admitted at <= at <= discharged at, or still in hospital), else None."""
    from django.utils import timezone
    for a in adms:
        if a.admission_date and a.admission_date <= at <= (a.discharge_date or timezone.now()):
            return a.id
    return None


def _opd_visits(p):
    from apps.clinical.models import Prescription
    rows = (Prescription.objects.filter(patient=p, visit__isnull=False)
            .select_related('doctor__user', 'consultation', 'visit__clinic').prefetch_related('items'))
    for rx in rows:
        c, v = rx.consultation, rx.visit
        complaint = c.chief_complaint if c else ''
        clinic = v.clinic.name if v.clinic_id else ''
        yield _entry('OPD_VISIT', rx.id, rx.created_at, 'OPD visit', (c.provisional_diagnosis if c else '') or complaint, _dr(rx.doctor),
                     clinic or 'OPD', 'Seen',
                     {'number': rx.prescription_number, 'chiefComplaint': complaint or '', 'advice': rx.instructions or '',
                      'medicines': [{'name': i.medication_name, 'dose': i.dosage, 'frequency': i.frequency, 'days': i.duration_days}
                                    for i in sorted(rx.items.all(), key=lambda i: i.line_no or 0)]},
                     department=clinic or GENERAL_OPD)


def _admissions(p):
    """The patient's stays, read once: they are entries themselves and date the ward's imaging into a stay."""
    from apps.ipd.models import InpatientAdmission
    return list(InpatientAdmission.objects.filter(patient=p)
                .select_related('admitting_doctor__user', 'clinical_discharge_summary__signed_by', 'clinical_discharge_summary__drafted_by'))


def _stays(adms):
    from .past_stays import _stay
    for a in adms:
        s = _stay(a)
        yield _entry('STAY', a.id, a.admission_date, 'Hospital stay', s['diagnosis'], s['consultant'], s['ward'],
                     'In hospital now' if s['inHospital'] else s['howLeftLabel'], s, department=STAYS)


def _ed_visits(p):
    from apps.emergency.models import EdVisit
    for v in EdVisit.objects.filter(patient=p).select_related('attending_doctor', 'disposition'):
        d = getattr(v, 'disposition', None)   # exists only once the disposition is decided
        dispo = {'kind': d.get_kind_display(), 'diagnosis': d.diagnosis, 'advice': d.advice} if d else None
        doctor = _name(v.attending_doctor)
        yield _entry('ED_VISIT', v.id, v.arrived_at, 'Emergency visit', (d.diagnosis if d else '') or v.chief_complaint,
                     f'Dr. {doctor}' if doctor else '', 'Emergency', v.get_state_display(),
                     {'edNumber': v.ed_number, 'triage': v.get_triage_category_display() if v.triage_category else '',
                      'chiefComplaint': v.chief_complaint, 'disposition': dispo}, department='Emergency')


def _surgeries(p):
    from apps.ot.models import SurgeryBooking
    rows = SurgeryBooking.objects.filter(patient=p).exclude(status='CANCELLED').select_related('primary_surgeon__user', 'theatre')
    for s in rows:
        yield _entry('SURGERY', s.id, s.scheduled_start or s.created_at, s.procedure_name, s.pre_op_diagnosis or '', _dr(s.primary_surgeon),
                     s.theatre.name if s.theatre_id else (s.ot_room or 'Operation theatre'), s.get_status_display(),
                     {'bookingNumber': s.booking_number, 'urgency': s.get_urgency_display(),
                      'anaesthesia': s.get_anaesthesia_type_display() if s.anaesthesia_type else '', 'postOpNotes': s.post_op_notes or ''},
                     department=STAYS if s.admission_id else 'Operations', stay_id=s.admission_id)


def _tests(user, p, adms):
    from .results import history
    stay_of_number = {a.admission_number: a.id for a in adms}
    for r in history(user, p.uhid):
        source = r.get('source', 'OPD')
        status = ('Reviewed' if r.get('reviewed') else 'To review') if source == 'OPD' else r['department']
        place = f"IPD · {r['admission']}" if source == 'IPD' and r.get('admission') else r['department']
        at = datetime.fromisoformat(r['signedAt'])
        stay = None
        if source == 'IPD':   # a ward lab test names its admission; a ward X-ray is dated into the stay
            stay = stay_of_number.get(r.get('admission') or '') if r['kind'] == 'LAB' else _stay_at(adms, at)
        department = (r['department'] if r['department'] != 'OPD' else GENERAL_OPD) if source == 'OPD' else TEST_DEPARTMENT.get(source, r['department'])
        yield _entry('TEST', f"{r['kind']}:{r['id']}", at, r['test'],
                     'Lab' if r['kind'] == 'LAB' else 'Radiology', r['orderedBy'], place, status,
                     {'kind': r['kind'], 'id': r['id'], 'source': source, 'admission': r.get('admission', ''),
                      'canRead': bool(r.get('canRead')), 'reviewed': r.get('reviewed')},
                     department=department, stay_id=stay)


def _medicines(p):
    from apps.pharmacy.models import PharmacyDispenseOrder
    rows = PharmacyDispenseOrder.objects.filter(patient=p, status__in=DISPENSED).prefetch_related('items__medicine')
    for o in rows:
        items = [{'name': (i.medicine.name if i.medicine_id else '') or 'Medicine', 'quantity': i.dispensed_quantity or i.prescribed_quantity,
                  'instruction': i.dosage_instruction or ''} for i in o.items.all()]
        yield _entry('MEDICINES', o.id, o.dispensed_at or o.created_at, 'Medicines dispensed',
                     f"{len(items)} medicine{'' if len(items) == 1 else 's'}", '', o.get_encounter_type_display(), o.get_status_display(),
                     {'orderNumber': o.order_number, 'items': items},
                     department=STAYS if o.admission_id else 'Pharmacy', stay_id=o.admission_id)


def _otc(p):
    from apps.pharmacy.models import PharmacyOTCSale
    for s in PharmacyOTCSale.objects.filter(registered_patient=p).prefetch_related('items__medicine'):
        items = [{'name': (i.medicine.name if i.medicine_id else '') or 'Medicine', 'quantity': i.quantity} for i in s.items.all()]
        yield _entry('OTC', s.id, s.created_at, 'Over the counter', f"{len(items)} medicine{'' if len(items) == 1 else 's'}", '', 'Pharmacy',
                     'Sold', {'saleNumber': s.sale_number, 'rxNumber': s.rx_number or '', 'items': items}, department='Pharmacy')


def _procedures(p):
    from apps.opd.models import OpdProcedure
    for x in OpdProcedure.objects.filter(patient=p).select_related('given_by', 'visit__clinic'):
        clinic = x.visit.clinic.name if x.visit_id and x.visit.clinic_id else ''
        yield _entry('PROCEDURE', x.id, x.given_at, x.get_kind_display(), x.detail, _name(x.given_by), clinic or 'OPD',
                     'Given' if x.status == 'GIVEN' else 'Refused' if x.status == 'REFUSED' else x.status.title(),
                     {'route': x.route, 'site': x.site, 'note': x.note}, department=clinic or GENERAL_OPD)


def timeline(user, uhid) -> dict:
    from .past_stays import DOCTORS, _may_read
    if not _may_read(user):
        raise PermissionError(REFUSED)
    from apps.patients.models import Patient
    p = Patient.objects.filter(uhid__iexact=str(uhid or '')).first()
    rows = []
    if p:
        adms = _admissions(p)
        for part in (_opd_visits(p), _stays(adms), _ed_visits(p), _surgeries(p), _tests(user, p, adms), _medicines(p), _otc(p), _procedures(p)):
            rows.extend(r for r in part if r[0] is not None)
    rows.sort(key=lambda r: r[0], reverse=True)
    entries = [e for _, e in rows[:MAX]]
    if user.role not in DOCTORS:
        from apps.audit.models import AuditLog
        AuditLog.objects.create(action='PATIENT_HISTORY_VIEWED', entity_name='Patient', entity_id=str(uhid)[:100], performed_by=user,
                                details={'entries': len(entries), 'role': user.role})
    return {'entries': entries, 'more': len(rows) > MAX}


class PatientHistoryView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request, uhid):
        try:
            return Response(timeline(request.user, uhid))
        except PermissionError as e:
            return Response({'error': str(e)}, status=403)
