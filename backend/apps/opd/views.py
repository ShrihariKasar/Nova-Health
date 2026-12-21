"""OPD API (/api/v1/opd/). Every endpoint needs a signed-in user; role rules live in services.py."""
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated  # noqa: F401

from apps.accounts.permissions import IsHospitalStaff  # F42: OPD records need a hospital-staff login (patients can sign up)
from rest_framework.permissions import SAFE_METHODS, BasePermission


class OpdStaffWrite(BasePermission):
    """F42: hospital staff read OPD; only the OPD desks write (reception, nurse, doctor / assistant, OPD admin,
    Hospital Admin), checked before any lookup. The services keep their finer per-action rules."""
    message = 'Only the OPD desks can change OPD records.'

    def has_permission(self, request, view):
        if not IsHospitalStaff().has_permission(request, view):
            return False
        if request.method in SAFE_METHODS:
            return True
        return services._role(request.user) in (services.RECEPTION | services.NURSE | services.DOCTOR_LEVEL) or services._is_admin(request.user)
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import DoctorProfile
from apps.patients.models import Patient
from . import services
from .models import OpdVisit, AssistantAssignment


def _name(user):
    return (user.get_full_name() or user.username) if user else ''


def _vitals(v):
    if not v:
        return None
    return {k: (float(getattr(v, k)) if getattr(v, k) is not None and k in ('temperature', 'height_cm', 'weight_kg', 'bmi')
                else getattr(v, k))
            for k in ('systolic_bp', 'diastolic_bp', 'pulse_rate', 'temperature', 'spo2', 'respiratory_rate', 'rbs', 'avpu',
                      'on_oxygen', 'news2', 'height_cm', 'weight_kg', 'bmi')}


def visit_dict(v: OpdVisit, full=False):
    p, d = v.patient, v.doctor
    out = {
        'id': str(v.id), 'visitNumber': v.visit_number, 'token': v.token_number, 'date': v.visit_date.isoformat(),
        'status': v.status, 'visitType': v.visit_type, 'priority': v.priority, 'holdReason': v.hold_reason,
        'clinic': {'code': v.clinic.code, 'name': v.clinic.name} if v.clinic_id else None,   # doctor-access Phase 3B
        'patient': {'id': str(p.id), 'uhid': p.uhid, 'name': f"{p.first_name} {p.last_name}".strip(), 'gender': p.gender,
                    'dob': p.date_of_birth, 'bloodGroup': p.blood_group or '',
                    'phone': p.phone_number, 'allergies': p.allergies or [], 'conditions': p.chronic_conditions or []},
        'doctor': {'id': str(d.id), 'staffRef': d.staff_ref, 'name': f"Dr. {_name(d.user)}", 'department': d.department} if d else None,
        'chamber': v.chamber, 'appointmentId': str(v.appointment_id) if v.appointment_id else None,
        'fee': float(v.fee_amount), 'feeStatus': v.fee_status,
        'feeLines': [{**x, 'amount': float(x['amount'])} for x in (v.fee_lines or [])], 'createdBy': _name(v.created_by),
        'deskPayment': (v.appointment.desk_payment if v.appointment_id and v.appointment else {}) or {}, 'checkoutRoutes': v.checkout_routes, 'sourceRef': v.source_ref,
        'holdFrom': (v.events.filter(action='HOLD').order_by('-at').values_list('from_status', flat=True).first() or '') if v.status == 'ON_HOLD' else '',
        'timeline': {k: (getattr(v, k).isoformat() if getattr(v, k) else None) for k in (
            'issued_at', 'triage_started_at', 'triaged_at', 'called_at', 'seated_at', 'completed_at', 'checked_out_at')},
    }
    if full:
        t = getattr(v, 'triage', None)
        out['triage'] = t and {
            'chiefComplaint': t.chief_complaint, 'painScore': t.pain_score, 'category': t.triage_category, 'news2': t.news2,
            'allergies': t.allergies, 'conditions': t.conditions, 'currentMedications': t.current_medications,
            'fallRisk': t.fall_risk, 'pregnancy': t.pregnancy, 'notes': t.nurse_notes, 'submitted': t.submitted,
            'triagedBy': _name(t.triaged_by), 'triagedAt': t.triaged_at.isoformat() if t.triaged_at else None,
            'vitals': _vitals(t.vitals),
        }
        c = getattr(v, 'consultation', None)
        out['consultation'] = c and {
            'id': str(c.id), 'diagnosis': c.provisional_diagnosis, 'chiefComplaint': c.chief_complaint, 'advice': c.advice,
            'status': c.status, 'enteredBy': _name(c.performed_by), 'onBehalfOf': _name(c.on_behalf_of),
            'coSignedBy': _name(c.co_signed_by), 'coSignedAt': c.co_signed_at.isoformat() if c.co_signed_at else None,
        }
        out['prescriptions'] = [prescription_dict(rx, c) for rx in v.prescriptions.all()]
        lines = {i.id: i.line_no for rx in v.prescriptions.all() for i in rx.items.all()}
        out['procedures'] = [{**procedure_dict(p), 'rxItem': lines.get(p.prescription_item_id)} for p in v.procedures.all()]
        from apps.lab.models import LabOrder
        out['labOrders'] = [{
            'id': str(o.id), 'number': o.order_number, 'test': o.test.name if o.test else '', 'code': o.test.test_code if o.test else '',
            'status': o.status, 'priority': o.priority, 'abnormal': o.is_flagged_abnormal, 'critical': o.is_flagged_critical,
            'criticalAcknowledged': bool(o.critical_acknowledged_at),
            'results': [{'name': r.parameter_name, 'value': r.observed_value, 'unit': r.unit, 'flag': r.flag} for r in o.results.all()]
            if o.status == 'REPORT_APPROVED' else [],
        } for o in LabOrder.objects.select_related('test').filter(encounter_id=str(v.id)).order_by('ordered_at')]
        d = getattr(v, 'draft', None)
        draft = dict(d.data or {}) if d else None
        # F18: who saved the shared draft last, and the assistant's "Send to doctor to sign" (kept out of the form)
        out['readyForSign'] = (draft.pop(services.READY_KEY, None) or None) if draft is not None else None
        out['draft'] = draft
        out['draftBy'] = _name(d.updated_by) if d else ''
        out['draftAt'] = d.updated_at.isoformat() if d else None
        out['events'] = [{'action': e.action, 'from': e.from_status, 'to': e.to_status, 'by': _name(e.performed_by),
                          'onBehalfOf': _name(e.on_behalf_of), 'role': e.role, 'payload': e.payload, 'at': e.at.isoformat()}
                         for e in v.events.select_related('performed_by', 'on_behalf_of')]
    return out


def prescription_dict(rx, c):
    """One prescription as the visit shows it (c = the visit's consultation, for the diagnosis). The date is the
    hospital's day (IST), not the UTC day."""
    return {
        'number': rx.prescription_number, 'date': timezone.localdate(rx.created_at).isoformat(),
        'doctor': f"Dr. {_name(rx.doctor.user)}" if rx.doctor else '', 'diagnosis': c.provisional_diagnosis if c else '',
        'advice': rx.instructions or '',
        'items': [{'line': i.line_no, 'name': i.medication_name, 'dose': i.dosage, 'frequency': i.frequency, 'days': i.duration_days,
                   'route': i.route, 'timing': i.timing, 'instructions': i.instructions or '', 'clinicDose': i.is_clinic_dose}
                  for i in sorted(rx.items.all(), key=lambda i: i.line_no)],
        'dispenseOrders': [{'number': o.order_number, 'status': o.status, 'total': float(o.total_amount),
                            'paymentStatus': o.payment_status} for o in rx.dispense_orders.all()],
    }


def history_dict(rx):
    """A prescription in the history list: the visit's shape plus who, where and which visit (read without the visit)."""
    c, v, p = rx.consultation, rx.visit, rx.patient
    t = getattr(v, 'triage', None)
    return {
        **prescription_dict(rx, c), 'visitId': str(v.id), 'chamber': v.chamber or '',
        'department': rx.doctor.department if rx.doctor else '',
        'chiefComplaint': (t.chief_complaint if t else '') or (c.chief_complaint if c else '') or '',
        'patient': {'uhid': p.uhid, 'name': f"{p.first_name} {p.last_name}".strip(), 'gender': p.gender, 'dob': p.date_of_birth},
    }


def _qs():
    return OpdVisit.objects.select_related('patient', 'doctor__user')


def _scope(request):
    from apps.organization.clinics import desk_scope
    return desk_scope(request.user)


def _in_scope(request, pk):
    """The visit, refused when it belongs to another department for a nurse / assistant / front desk posted to template
    departments only (11 Nov 2026)."""
    v = get_object_or_404(OpdVisit.objects.select_related('clinic'), id=pk)
    scope = _scope(request)
    if scope is not None and not (v.clinic_id and v.clinic.code in scope):
        raise PermissionDenied('This patient belongs to another department.')
    return v


class VisitListView(APIView):
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        qs = _qs().filter(visit_date=request.query_params.get('date') or timezone.localdate())
        scope = _scope(request)
        if scope is not None:   # a department's own desk staff see its visits only
            qs = qs.filter(clinic__code__in=scope)
        if request.query_params.get('doctor'):
            doc = services.resolve_doctor(request.query_params['doctor'])
            qs = qs.filter(doctor=doc)
        if request.query_params.get('status'):
            qs = qs.filter(status__in=request.query_params['status'].split(','))
        full = request.query_params.get('full') in ('1', 'true')
        if full:
            qs = qs.select_related('triage__vitals', 'triage__triaged_by', 'appointment', 'created_by', 'draft__updated_by').prefetch_related('events', 'prescriptions__items')
        return Response({'visits': [visit_dict(v, full=full) for v in qs]})

    def post(self, request):
        d = request.data
        patient = Patient.objects.filter(uhid__iexact=str(d.get('uhid') or '')).first() if d.get('uhid') else \
            Patient.objects.filter(id=d.get('patient_id')).first() if d.get('patient_id') else None
        if not patient and d.get('uhid') and d.get('patient_name'):
            # registered at the desk moments ago and not on the server yet: same rule as the desk sync
            from apps.billing.opd_sync import OpdFrontDeskSyncService
            patient = OpdFrontDeskSyncService._patient({'uhid': d['uhid'], 'patient': d['patient_name'], 'gender': d.get('gender'),
                                                         'phone': d.get('phone'), 'bloodGroup': d.get('blood_group')})
        scope = _scope(request)
        if scope is not None:   # a department's front desk issues tokens for its own doctors only
            doctor = services.doctor_from(d)
            clinic = services.visit_clinic(doctor, d.get('clinic')) if doctor else None
            if not clinic or clinic.code not in scope:
                raise PermissionDenied("Tokens here are for this department's doctors only.")
            d = {**d, 'clinic': clinic.code}
        visit = services.issue_visit(
            user=request.user, patient=patient, doctor=services.doctor_from(d),
            visit_type=d.get('visit_type') or 'NEW', priority=d.get('priority') or 'NORMAL', fee=d.get('fee'),
            fee_paid=bool(d.get('fee_paid')), payment_mode=d.get('payment_mode') or '', receipt=d.get('receipt') or '',
            chamber=d.get('chamber') or '', source_ref=d.get('source_ref') or None,
            token_number=d.get('token') or None, clinic=d.get('clinic') or None,
        )
        out = visit_dict(visit, full=True)
        out['warnings'] = getattr(visit, 'warnings', [])
        return Response(out, status=status.HTTP_201_CREATED)


class VisitDetailView(APIView):
    permission_classes = [OpdStaffWrite]

    def get(self, request, pk):
        _in_scope(request, pk)
        return Response(visit_dict(get_object_or_404(_qs(), id=pk), full=True))


class VisitTransitionView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        _in_scope(request, pk)
        v = services.transition(pk, str(request.data.get('action') or ''), request.user, request.data.get('reason') or '')
        return Response(visit_dict(_qs().get(id=v.id), full=True))


class TriageView(APIView):
    permission_classes = [OpdStaffWrite]

    def put(self, request, pk):
        _in_scope(request, pk)
        v = services.save_triage(pk, request.user, request.data, submit=False)
        return Response(visit_dict(_qs().get(id=v.id), full=True))


class TriageSubmitView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        _in_scope(request, pk)
        v = services.save_triage(pk, request.user, request.data, submit=True)
        return Response(visit_dict(_qs().get(id=v.id), full=True))


class CompleteView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        _in_scope(request, pk)
        from django.db import IntegrityError
        try:
            v = services.complete_visit(pk, request.user, request.data, request.headers.get('Idempotency-Key') or '')
        except IntegrityError:
            # a simultaneous duplicate lost the race: answer with what the first request saved
            v = OpdVisit.objects.get(id=pk)
            if v.status not in ('COMPLETED', 'CHECKED_OUT'):
                raise services.Conflict({'status': 'This consultation is being saved by another request.'})
        return Response(visit_dict(_qs().get(id=v.id), full=True))


class CheckoutView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        _in_scope(request, pk)
        v = services.checkout(pk, request.user, request.data.get('routes') or [], request.data.get('note') or '')
        return Response(visit_dict(_qs().get(id=v.id), full=True))


class CosignView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        c = services.cosign(pk, request.user)
        return Response({'id': str(c.id), 'coSignedBy': _name(c.co_signed_by), 'coSignedAt': c.co_signed_at.isoformat()})


class CosignQueueView(APIView):
    """Consultations an assistant entered for the signed-in doctor that are not co-signed yet."""
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from apps.clinical.models import Consultation
        qs = Consultation.objects.select_related('patient', 'performed_by', 'visit').filter(
            doctor__user=request.user, on_behalf_of__isnull=False, co_signed_at__isnull=True).order_by('created_at')
        return Response({'items': [{
            'id': str(c.id), 'visitId': str(c.visit_id) if c.visit_id else None,
            'visitNumber': c.visit.visit_number if c.visit else '', 'patient': f"{c.patient.first_name} {c.patient.last_name}",
            'uhid': c.patient.uhid, 'diagnosis': c.provisional_diagnosis, 'enteredBy': _name(c.performed_by),
            'at': c.created_at.isoformat()} for c in qs]})


class MyDoctorsView(APIView):
    """Doctors the signed-in user can act for: a doctor -> themself; an assistant -> their assigned doctors."""
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        if request.user.role == 'DOCTOR_ASSISTANT':
            docs = [a.doctor for a in AssistantAssignment.objects.select_related('doctor__user').filter(assistant=request.user, active=True)]
            # an assistant posted to a template department assists any of its doctors (11 Nov 2026)
            from apps.organization.clinics import posted_clinic_doctors
            docs += [d for d in posted_clinic_doctors(request.user) if d.id not in {x.id for x in docs}]
        else:
            docs = list(DoctorProfile.objects.select_related('user').filter(user=request.user))
        return Response({'doctors': [{'id': str(d.id), 'staffRef': d.staff_ref, 'name': f"Dr. {_name(d.user)}",
                                      'department': d.department, 'fee': float(d.consultation_fee)} for d in docs]})


def fee_review_dict(r):
    v = r.visit
    return {'id': str(r.id), 'visitId': str(v.id), 'visitNumber': v.visit_number, 'date': v.visit_date.isoformat(),
            'patient': f"{v.patient.first_name} {v.patient.last_name}".strip(), 'uhid': v.patient.uhid,
            'doctor': f"Dr. {_name(v.doctor.user)}" if v.doctor else '', 'amount': float(r.amount), 'paidAt': r.paid_at,
            'outcome': r.outcome, 'reason': r.reason, 'status': r.status, 'decision': r.decision, 'note': r.note,
            'refundMode': r.refund_mode, 'refundReference': r.refund_reference, 'decidedBy': _name(r.decided_by),
            'decidedAt': r.decided_at.isoformat() if r.decided_at else None,
            'creditUsedBy': r.credit_used_by.visit_number if r.credit_used_by else None}


class FeeReviewListView(APIView):
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from .models import OpdFeeReview
        qs = OpdFeeReview.objects.select_related('visit__patient', 'visit__doctor__user', 'decided_by', 'credit_used_by')
        if request.query_params.get('status'):
            qs = qs.filter(status__in=request.query_params['status'].split(','))
        return Response({'reviews': [fee_review_dict(r) for r in qs[:200]]})


class FeeReviewDecideView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        d = request.data
        r = services.decide_fee_review(pk, request.user, d.get('decision'), d.get('reason'), d.get('note') or '', d.get('refund_mode') or 'CASH')
        return Response(fee_review_dict(r))


class FeeReviewRefundPaidView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        return Response(fee_review_dict(services.mark_refund_paid(pk, request.user)))


class DraftView(APIView):
    permission_classes = [OpdStaffWrite]

    def put(self, request, pk):
        _in_scope(request, pk)
        services.save_draft(pk, request.user, request.data)
        return Response({'saved': True})


class SendForTestsView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        _in_scope(request, pk)
        v = services.send_for_tests(pk, request.user, request.data.get('tests') or [], request.data.get('draft'))
        return Response(visit_dict(_qs().get(id=v.id), full=True))


class DeskFeeView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        _in_scope(request, pk)
        d = request.data
        v = services.record_desk_fee(pk, request.user, d.get('mode') or 'CASH', d.get('receipt') or '', d.get('amount'))
        return Response(visit_dict(_qs().get(id=v.id), full=True))


class ReassignView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        _in_scope(request, pk)
        v = services.reassign(pk, request.user, services.doctor_from(request.data), request.data.get('chamber'))
        return Response(visit_dict(_qs().get(id=v.id), full=True))


class FeeQuoteView(APIView):
    """What a token will cost (the same pricing the server uses when it issues it), and whether a follow-up is allowed.
    ?uhid=&doctor=&doctor_name=&clinic=&visit_type=NEW|FOLLOW_UP|EMERGENCY"""
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        q = request.query_params
        doctor = services.doctor_from(q)
        if not doctor:
            return Response({'error': 'Choose the doctor.'}, status=400)
        patient = Patient.objects.filter(uhid__iexact=str(q.get('uhid') or '')).first() if q.get('uhid') else None
        clinic = services.visit_clinic(doctor, q.get('clinic') or None)
        scope = _scope(request)
        if scope is not None and not (clinic and clinic.code in scope):
            raise PermissionDenied("Tokens here are for this department's doctors only.")
        kind = {'WALK_IN': 'NEW', 'SCHEDULED': 'NEW'}.get(str(q.get('visit_type') or 'NEW').upper(), str(q.get('visit_type') or 'NEW').upper())
        allowed, reason, detail = services.follow_up_check(patient, clinic)
        lines = services.quote_lines(patient, doctor, kind, clinic)
        return Response({'clinic': clinic.code if clinic else None, 'visitType': kind,
                         'lines': [{**x, 'amount': float(x['amount'])} for x in lines], 'total': float(sum(x['amount'] for x in lines)),
                         'followUp': {'allowed': allowed, 'reason': reason, 'detail': detail,
                                      'windowDays': services.follow_up_window(clinic)}})


class DoctorsView(APIView):
    """OPD doctors on the server (id, staff id, name, fee) so screens can map the department master to them."""
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from apps.organization.clinics import doctor_clinics
        from django.db.models import Q
        # the desk's own doctors (staff id) and every doctor posted to a clinic, so a newly posted doctor reaches the desk
        docs = DoctorProfile.objects.select_related('user').filter(
            Q(user__is_active=True) & (~Q(staff_ref='') | Q(clinics__is_active=True))).distinct()
        scope = _scope(request)
        if scope is not None:   # a department's desk staff work with its own doctors
            from apps.organization.clinics import scope_doctor_ids
            docs = docs.filter(id__in=scope_doctor_ids(scope))
        # doctor-access Phase 3B: the clinics each doctor works in, with that clinic's fee (the token form asks which)
        from apps.organization.models import Room
        chamber = {r.doctor_id: r for r in Room.objects.filter(doctor__in=docs).select_related('floor', 'department')}
        return Response({'doctors': [{'id': str(d.id), 'staffRef': d.staff_ref, 'name': f"Dr. {_name(d.user)}",
                                      'department': d.department, 'fee': float(d.consultation_fee),
                                      'clinics': doctor_clinics(d),
                                      # Phase 7 (G2): the campus room this doctor sits in, if their department seated them
                                      'room': {'id': str(chamber[d.id].id), 'number': chamber[d.id].room_number,
                                               'department': chamber[d.id].department.name if chamber[d.id].department_id else ''}
                                      if d.id in chamber else None} for d in docs]})



def procedure_dict(p):
    return {'id': str(p.id), 'visitId': str(p.visit_id), 'uhid': p.patient.uhid, 'patient': f"{p.patient.first_name} {p.patient.last_name}".strip(),
            'token': p.visit.token_number, 'kind': p.kind, 'detail': p.detail, 'orderedBy': p.ordered_by, 'rxNo': p.prescription_number,
            'rxItem': None, 'route': p.route, 'site': p.site, 'batchNo': p.batch_no, 'status': p.status, 'note': p.note,
            'at': p.given_at.isoformat(), 'by': _name(p.given_by),
            'charges': [{'code': c.service_code, 'name': c.service_name, 'amount': float(c.total_amount), 'status': c.status} for c in p.charges.all()]}


class ProcedureListView(APIView):
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from .models import OpdProcedure
        from apps.clinical.models import PrescriptionItem
        qs = OpdProcedure.objects.select_related('patient', 'visit', 'given_by').prefetch_related('charges').filter(
            given_at__date=request.query_params.get('date') or timezone.localdate())
        lines = dict(PrescriptionItem.objects.filter(id__in=[p.prescription_item_id for p in qs if p.prescription_item_id]).values_list('id', 'line_no'))
        out = []
        for p in qs:
            d = procedure_dict(p)
            d['rxItem'] = lines.get(p.prescription_item_id)
            out.append(d)
        return Response({'procedures': out})

    def post(self, request):
        p = services.record_procedure(request.user, request.data)
        d = procedure_dict(p)
        d['rxItem'] = request.data.get('rx_item')
        return Response(d, status=status.HTTP_201_CREATED)



def _who(u):
    return (u.get_full_name() or u.username) if u else ''


def stay_dict(s):
    d = s.doctor
    return {
        'id': str(s.id), 'stayNumber': s.stay_number, 'visitId': str(s.visit_id) if s.visit_id else None,
        'patient': {'uhid': s.patient.uhid, 'name': f"{s.patient.first_name} {s.patient.last_name}".strip(), 'gender': s.patient.gender,
                    'dob': s.patient.date_of_birth},
        'doctor': {'id': str(d.id), 'name': f"Dr. {_who(d.user)}", 'department': d.department} if d else None,
        'bedRef': s.bed_ref, 'bedLabel': s.bed_label, 'ward': s.ward_name, 'nurse': s.nurse_name, 'reason': s.reason,
        'status': s.status, 'admittedAt': s.admitted_at.isoformat(), 'admittedBy': _who(s.admitted_by),
        'dischargedAt': s.discharged_at.isoformat() if s.discharged_at else None, 'dischargedBy': _who(s.discharged_by),
        'outcome': s.discharge_outcome, 'dischargeNote': s.discharge_note,
        'cleanedAt': s.cleaned_at.isoformat() if s.cleaned_at else None, 'cleanedBy': s.cleaned_by,
        'charges': [{'code': c.service_code, 'name': c.service_name, 'qty': c.quantity, 'amount': float(c.total_amount), 'status': c.status} for c in s.charges.all()],
        'chart': [{'id': str(e.id), 'kind': e.kind, 'at': e.at.isoformat(), 'by': _who(e.by),
                   'bp': f"{e.systolic_bp}/{e.diastolic_bp or ''}" if e.systolic_bp else None, 'pulse': e.pulse,
                   'temp': float(e.temperature) if e.temperature is not None else None, 'spo2': e.spo2, 'respiratoryRate': e.respiratory_rate,
                   'avpu': e.avpu or None, 'onOxygen': e.on_oxygen, 'pain': e.pain, 'news2': e.news2, 'escalatedTo': e.escalated_to,
                   'automatic': e.automatic, 'note': e.note} for e in s.chart.all()],
        'rounds': [{'id': str(r.id), 'at': r.at.isoformat(), 'note': r.note, 'plan': r.plan, 'by': _who(r.performed_by),
                    'onBehalfOf': _who(r.on_behalf_of)} for r in s.rounds.all()],
    }


def _stays():
    from .models import DaycareStay
    return DaycareStay.objects.select_related('patient', 'doctor__user', 'admitted_by', 'discharged_by').prefetch_related(
        'charges', 'chart__by', 'rounds__performed_by', 'rounds__on_behalf_of')


class StayListView(APIView):
    """Open stays, plus beds discharged and still waiting for housekeeping, plus today's discharges."""
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from django.db.models import Q
        qs = _stays().filter(Q(status='OCCUPIED') | Q(cleaned_at__isnull=True) | Q(discharged_at__date=timezone.localdate()))
        scope = _scope(request)
        if scope is not None:
            qs = qs.filter(visit__clinic__code__in=scope)
        return Response({'stays': [stay_dict(s) for s in qs]})

    def post(self, request):
        s = services.allocate_bed(request.user, request.data)
        return Response(stay_dict(_stays().get(id=s.id)), status=status.HTTP_201_CREATED)


class StayChartView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        _, auto = services.chart_entry(pk, request.user, request.data)
        out = stay_dict(_stays().get(id=pk))
        out['autoEscalation'] = bool(auto)
        return Response(out, status=status.HTTP_201_CREATED)


class StayRoundView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        services.round_note(pk, request.user, request.data.get('note') or '', request.data.get('plan') or '')
        return Response(stay_dict(_stays().get(id=pk)), status=status.HTTP_201_CREATED)


class StayDischargeView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        services.discharge_bed(pk, request.user, request.data.get('outcome') or '', request.data.get('note') or '')
        return Response(stay_dict(_stays().get(id=pk)))


class StayCleanedView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        services.mark_bed_cleaned(pk, request.user, request.data.get('cleaner') or '')
        return Response(stay_dict(_stays().get(id=pk)))


class StayTransferView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        d = request.data
        services.transfer_bed(pk, request.user, str(d.get('bed_ref') or ''), d.get('bed_label') or '', d.get('ward_name') or '')
        return Response(stay_dict(_stays().get(id=pk)))


def follow_up_dict(f):
    b = next((x for x in f.bookings.all() if x.status in ('BOOKED', 'CHECKED_IN')), None)
    return {'id': str(f.id), 'uhid': f.patient.uhid, 'patient': f"{f.patient.first_name} {f.patient.last_name}".strip(), 'phone': f.patient.phone_number,
            'doctor': f"Dr. {_who(f.doctor.user)}" if f.doctor else '', 'prescribedOn': f.created_at.date().isoformat(),
            'dueDate': f.due_date.isoformat(), 'reason': f.reason, 'clinicalNote': f.clinical_note, 'status': f.status,
            'bookedSlot': f"{b.date.isoformat()} {b.slot}" if b else None, 'bookingId': str(b.id) if b else None,
            'originVisit': f.origin_visit.visit_number if f.origin_visit else None,
            'enteredBy': _who(f.performed_by), 'onBehalfOf': _who(f.on_behalf_of)}


def booking_dict(b):
    p = b.patient
    return {'id': str(b.id), 'ref': b.ref, 'date': b.date.isoformat(), 'slot': b.slot, 'uhid': p.uhid,
            'patient': f"{p.first_name} {p.last_name}".strip(), 'phone': p.phone_number, 'gender': p.gender, 'dob': p.date_of_birth,
            'doctor': f"Dr. {_who(b.doctor.user)}", 'doctorStaffRef': b.doctor.staff_ref, 'specialty': b.doctor.department, 'room': b.room,
            'visitType': b.visit_type, 'fee': float(b.fee), 'status': b.status, 'followUpId': str(b.follow_up_id) if b.follow_up_id else None,
            'notes': b.notes, 'cancelReason': b.cancel_reason, 'bookedBy': _who(b.booked_by), 'bookedAt': b.booked_at.isoformat(),
            'visitId': str(b.visit_id) if b.visit_id else None, 'token': b.visit.token_number if b.visit_id else None}


class FollowUpListView(APIView):
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from .models import OpdFollowUp
        qs = OpdFollowUp.objects.select_related('patient', 'doctor__user', 'origin_visit', 'performed_by', 'on_behalf_of').prefetch_related('bookings')
        if request.query_params.get('status'):
            qs = qs.filter(status__in=request.query_params['status'].split(','))
        scope = _scope(request)
        if scope is not None:
            from apps.organization.clinics import scope_doctor_ids
            qs = qs.filter(doctor_id__in=scope_doctor_ids(scope))
        return Response({'followUps': [follow_up_dict(f) for f in qs[:500]]})


def _bookings():
    from .models import OpdBooking
    return OpdBooking.objects.select_related('patient', 'doctor__user', 'booked_by', 'visit')


class BookingListView(APIView):
    """Bookings from 7 days back onwards (?from=YYYY-MM-DD to change)."""
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from datetime import timedelta
        start = request.query_params.get('from') or (timezone.localdate() - timedelta(days=7)).isoformat()
        qs = _bookings().filter(date__gte=start)
        scope = _scope(request)
        if scope is not None:
            from apps.organization.clinics import scope_doctor_ids
            qs = qs.filter(doctor_id__in=scope_doctor_ids(scope))
        return Response({'bookings': [booking_dict(b) for b in qs[:1000]]})

    def post(self, request):
        b = services.book(request.user, request.data)
        return Response(booking_dict(_bookings().get(id=b.id)), status=status.HTTP_201_CREATED)


class BookingDetailView(APIView):
    permission_classes = [OpdStaffWrite]

    def put(self, request, pk):
        b = services.book(request.user, request.data, booking_id=pk)
        return Response(booking_dict(_bookings().get(id=b.id)))


class BookingCancelView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        b = services.cancel_booking(pk, request.user, request.data.get('reason') or '', no_show=bool(request.data.get('no_show')))
        return Response(booking_dict(_bookings().get(id=b.id)))


class BookingCheckInView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        d = request.data
        v = services.check_in(pk, request.user, d.get('fee'), bool(d.get('fee_paid')), d.get('payment_mode') or '', d.get('receipt') or '')
        return Response(visit_dict(_qs().get(id=v.id), full=True), status=status.HTTP_201_CREATED)



def alert_dict(a):
    return {'id': str(a.id), 'kind': a.kind, 'priority': a.priority, 'location': a.location, 'patientName': a.patient_name,
            'uhid': a.patient.uhid if a.patient_id else None, 'age': a.age, 'gender': a.gender, 'condition': a.condition,
            'escalatedTo': a.escalated_to, 'automatic': a.automatic, 'status': a.status, 'raisedBy': _who(a.raised_by),
            'raisedAt': a.raised_at.isoformat(), 'attendedBy': _who(a.attended_by),
            'attendedAt': a.attended_at.isoformat() if a.attended_at else None, 'outcome': a.outcome,
            'visitNumber': a.visit.visit_number if a.visit_id else None}


class AlertListView(APIView):
    """Active alerts plus today's attended ones."""
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from django.db.models import Q
        from .models import OpdEmergencyAlert
        qs = OpdEmergencyAlert.objects.select_related('patient', 'visit', 'raised_by', 'attended_by').filter(
            Q(status='ACTIVE') | Q(raised_at__date=timezone.localdate()))
        return Response({'alerts': [alert_dict(a) for a in qs[:200]]})

    def post(self, request):
        a = services.raise_alert(request.user, request.data)
        return Response(alert_dict(a), status=status.HTTP_201_CREATED)


class AlertAttendView(APIView):
    permission_classes = [OpdStaffWrite]

    def post(self, request, pk):
        return Response(alert_dict(services.attend_alert(pk, request.user, request.data.get('outcome') or '')))



class ConfigView(APIView):
    """GET all OPD configuration documents; PUT /config/<kind>/ to publish one (OPD admin)."""
    permission_classes = [OpdStaffWrite]

    def get(self, request, kind=None):
        from .models import OpdConfigDoc
        return Response({'docs': {d.kind: {'data': d.data, 'version': d.version, 'updatedBy': _who(d.updated_by), 'updatedAt': d.updated_at.isoformat()}
                                  for d in OpdConfigDoc.objects.select_related('updated_by')}})

    def put(self, request, kind=None):
        _require(request.user, services.CONFIG_EDITORS, 'Only the OPD admin changes OPD settings.')
        base = request.data.get('base_version')
        if base is not None and (isinstance(base, bool) or not str(base).isdigit()):
            raise ValidationError({'base_version': 'Must be a whole number.'})
        try:
            doc, changes = services.save_config(kind, request.data.get('data'), request.user, None if base is None else int(base))
        except services.ConfigConflict as exc:
            return Response({'detail': str(exc.detail), 'version': exc.version}, status=exc.status_code)
        return Response({'kind': doc.kind, 'version': doc.version, 'changes': changes})


def _require(user, roles, message):
    """F42: the role check comes before validation, so a wrong role gets 403 rather than a field error."""
    if not (services._role(user) in roles or services._is_admin(user)):
        raise PermissionDenied(message)


def block_dict(b):
    return {'id': str(b.id), 'doctor': f"Dr. {_who(b.doctor.user)}", 'staffRef': b.doctor.staff_ref, 'date': b.date.isoformat(), 'allDay': b.all_day,
            'from': b.from_slot or None, 'to': b.to_slot or None, 'reason': b.reason, 'by': _who(b.created_by), 'at': b.created_at.isoformat()}


class BlockListView(APIView):
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from .models import OpdDoctorBlock
        qs = OpdDoctorBlock.objects.select_related('doctor__user', 'created_by').filter(date__gte=timezone.localdate())
        return Response({'blocks': [block_dict(b) for b in qs]})

    def post(self, request):
        _require(request.user, services.CONFIG_EDITORS | services.RECEPTION, 'Only the OPD admin or reception blocks a doctor.')
        return Response(block_dict(services.add_block(request.user, request.data)), status=status.HTTP_201_CREATED)


class BlockDetailView(APIView):
    permission_classes = [OpdStaffWrite]

    def delete(self, request, pk):
        _require(request.user, services.CONFIG_EDITORS | services.RECEPTION, 'Only the OPD admin or reception removes a block.')
        services.remove_block(pk, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class DoctorStatusView(APIView):
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from .models import OpdDoctorStatus
        return Response({'statuses': [{'doctor': f"Dr. {_who(s.doctor.user)}", 'staffRef': s.doctor.staff_ref, 'status': s.status, 'until': s.until or None,
                                       'note': s.note or None, 'since': s.since.isoformat(), 'by': _who(s.set_by)}
                                      for s in OpdDoctorStatus.objects.select_related('doctor__user', 'set_by')]})

    def put(self, request):
        _require(request.user, services.CONFIG_EDITORS | services.RECEPTION, 'Only the OPD admin or reception sets doctor status.')
        services.set_doctor_status(request.user, request.data)
        return self.get(request)


class AuditView(APIView):
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from .models import OpdAdminAudit
        return Response({'entries': [{'id': str(a.id), 'at': a.at.isoformat(), 'by': _who(a.by), 'kind': a.kind, 'subject': a.subject,
                                      'change': a.change, 'before': a.before or None, 'after': a.after or None}
                                     for a in OpdAdminAudit.objects.select_related('by')[:500]]})

    def post(self, request):
        if not services._is_admin(request.user):
            return Response({'detail': 'Only the OPD admin writes to the admin log.'}, status=status.HTTP_403_FORBIDDEN)
        d = request.data
        kind = str(d.get('kind') or 'LIVE').upper()[:10]
        services.audit(request.user, kind, d.get('subject') or '', d.get('change') or '', d.get('before') or '', d.get('after') or '')
        return Response({'saved': True}, status=status.HTTP_201_CREATED)



# ---------------------------------------------------------------- results follow the patient (12 Nov 2026, results.py)

def _results_call(fn):
    try:
        return Response(fn())
    except PermissionError as e:
        return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class PatientResultsView(APIView):
    """GET /opd/results/patient/<uhid>: reports waiting on this patient (findings for doctors only)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, uhid):
        from . import results
        return _results_call(lambda: {'results': results.for_patient(request.user, uhid)})


class MyResultsView(APIView):
    """GET /opd/results/mine: a doctor's unreviewed reports; an assistant's follow-up list (no findings)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from . import results
        fn = results.for_assistant if request.user.role == 'DOCTOR_ASSISTANT' else results.for_doctor
        return _results_call(lambda: {'results': fn(request.user)})


class ResultActionView(APIView):
    """POST /opd/results/review {kind, id, note} (a doctor) · /opd/results/note {kind, id, text} (doctor or assistant)."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, action):
        from . import results
        d = request.data
        if action == 'review':
            return _results_call(lambda: {'reviewed': str(results.review(request.user, d.get('kind'), d.get('id'), d.get('note')).id)})
        return _results_call(lambda: {'noted': str(results.add_note(request.user, d.get('kind'), d.get('id'), d.get('text')).id)})


class MyConsultationsView(APIView):
    """GET /opd/consultations/mine[?from=YYYY-MM-DD&to=YYYY-MM-DD]: a doctor's completed consultations with their
    corrections, for the chosen days (both inclusive) or the last 90 days; `more` when the 300-row cap cut the list."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from . import corrections
        q = request.query_params
        return _results_call(lambda: corrections.mine(request.user, q.get('from'), q.get('to')))


class AddendumView(APIView):
    """POST /opd/consultations/<id>/addenda {part, text, reason}: a correction under a completed consultation."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from . import corrections
        d = request.data
        return _results_call(lambda: {'consultation': corrections.add(request.user, pk, d.get('part'), d.get('text'), d.get('reason'))})


class ResultReadView(APIView):
    """GET /opd/results/<kind>/<id>: the report, for the doctor, their assistant or the department nurse (logged)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, kind, ref_id):
        from . import results
        return _results_call(lambda: {'report': results.read(request.user, kind, ref_id)})


class PatientResultHistoryView(APIView):
    """GET /opd/results/history/<uhid>: every signed OPD report of the patient, reviewed or not."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, uhid):
        from . import results
        return _results_call(lambda: {'results': results.history(request.user, uhid)})

HISTORY_CAP_PATIENT = 200     # one patient's prescriptions, newest first
HISTORY_CAP_SINCE = 2000      # since a day (the doctor's week / month reports); `more` says when the list was cut
HISTORY_MAX_DAYS = 366


class PrescriptionHistoryView(APIView):
    """Job A Task 6 (7 Dec 2026): OPD prescriptions from every day, so the screens stop keeping browser copies.
    ?uhid= one patient's (any day); ?since=YYYY-MM-DD everyone's from that day on, at most a year back; both together
    narrow to the patient; &doctor= (as the visit list) one doctor's. Read-only: OPD reception, nurses, the doctor's desk
    and admins (RX_HISTORY_ROLES); a template-department desk sees its own only. `more` is true when the cap cut the list."""
    permission_classes = [OpdStaffWrite]

    def get(self, request):
        from datetime import datetime, time, timedelta
        from rest_framework.exceptions import ValidationError
        from apps.clinical.models import Prescription
        from . import records
        from .records import parse_day
        # security review (8 Dec 2026): the OPD's clinical desks and admins only, before any lookup
        records.require(request.user, records.RX_HISTORY_ROLES, 'Prescription history is for the OPD desks, doctors, nurses and admins.')
        uhid = (request.query_params.get('uhid') or '').strip()
        since = request.query_params.get('since')
        if not uhid and not since:
            raise ValidationError({'uhid': ['Give a UHID or a since date.']})
        qs = Prescription.objects.filter(visit__isnull=False)
        if uhid:
            qs = qs.filter(patient__uhid__iexact=uhid)
        if since:
            day = parse_day(since, 'since')
            if day < timezone.localdate() - timedelta(days=HISTORY_MAX_DAYS):
                raise ValidationError({'since': [f'At most {HISTORY_MAX_DAYS} days back.']})
            qs = qs.filter(created_at__gte=timezone.make_aware(datetime.combine(day, time.min)))
        if request.query_params.get('doctor'):
            doctor = services.resolve_doctor(request.query_params['doctor'])
            qs = qs.filter(doctor=doctor) if doctor else qs.none()   # an unknown doctor has none (not the doctor-less ones)
        scope = _scope(request)
        if scope is not None:
            qs = qs.filter(visit__clinic__code__in=scope)
        cap = HISTORY_CAP_PATIENT if uhid else HISTORY_CAP_SINCE
        rows = list(qs.select_related('patient', 'doctor__user', 'consultation', 'visit__triage')
                    .prefetch_related('items', 'dispense_orders').order_by('-created_at', '-id')[:cap + 1])
        return Response({'prescriptions': [history_dict(rx) for rx in rows[:cap]], 'more': len(rows) > cap})
