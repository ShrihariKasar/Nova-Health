from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from django.db import transaction
from django.db.models import Q

from apps.accounts.models import RoleType, User
from apps.opd.models import OpdEmergencyAlert
from apps.patients.merge import MergeError, create_temporary_patient, merge_patient, undo_merge
from apps.patients.models import Gender, Patient, PatientMerge

from . import bill, command, disposition, legal, mci, services
from .models import BayType, BedStatus, EdBed, EdOrder, EdOrderSet, EdOrderSetItem, EdVisit, OrderKind
from .permissions import (
    EdBedsPermission, EdCanMerge, EdCanRegister, EdClinical, EdCodeBlue, EdCosign, EdDoctor, EdInCharge,
    CanTransferFromOpd, EdBillsDesk, EdCashier, EdOrderSetsPermission, EdRegisterOrRead, IsEdMember, is_ed_member,
)


def bed_json(b):
    return {'id': str(b.id), 'code': b.code, 'name': b.name, 'bayType': b.bay_type, 'status': b.status,
            'sortOrder': b.sort_order, 'isActive': b.is_active}


def patient_json(p):
    return {'id': str(p.id), 'uhid': p.uhid, 'name': f'{p.first_name} {p.last_name}'.strip(), 'gender': p.gender,
            'isTemporary': p.is_temporary, 'mergedInto': p.merged_into.uhid if p.merged_into_id else None}


def merge_json(m):
    return {'id': str(m.id), 'from': m.source_uhid, 'into': m.target_uhid, 'reason': m.reason,
            'rows': sum(len(e['pks']) for e in m.manifest.get('fk', [])), 'mergedAt': m.merged_at,
            'undoneAt': m.undone_at}


class BedListCreateView(APIView):
    permission_classes = [EdBedsPermission]

    def get(self, request):
        qs = EdBed.objects.all()
        if request.query_params.get('all') != '1':
            qs = qs.filter(is_active=True)
        return Response([bed_json(b) for b in qs])

    def post(self, request):
        d = request.data
        code, name, bay = (d.get('code') or '').strip().upper(), (d.get('name') or '').strip(), d.get('bayType')
        if not code or not name or bay not in BayType.values:
            return Response({'error': 'Code, name and a valid bay type are required.'}, status=status.HTTP_400_BAD_REQUEST)
        if EdBed.objects.filter(code=code).exists():
            return Response({'error': f'Bed {code} already exists.'}, status=status.HTTP_400_BAD_REQUEST)
        bed = EdBed.objects.create(code=code, name=name, bay_type=bay, sort_order=int(d.get('sortOrder') or 0))
        return Response(bed_json(bed), status=status.HTTP_201_CREATED)


class BedDetailView(APIView):
    permission_classes = [EdBedsPermission]

    def patch(self, request, pk):
        bed = get_object_or_404(EdBed, pk=pk)
        d = request.data
        if 'status' in d:
            if d['status'] not in BedStatus.values:
                return Response({'error': 'Unknown bed status.'}, status=status.HTTP_400_BAD_REQUEST)
            if bed.status == BedStatus.OCCUPIED and d['status'] != BedStatus.OCCUPIED:
                # Phase 2 frees a bed through the patient's move/disposition, not by hand
                return Response({'error': 'An occupied bed is freed by moving its patient.'}, status=status.HTTP_400_BAD_REQUEST)
            bed.status = d['status']
        if 'name' in d and d['name'].strip():
            bed.name = d['name'].strip()
        if 'sortOrder' in d:
            bed.sort_order = int(d['sortOrder'] or 0)
        if 'isActive' in d:
            if not d['isActive'] and bed.status == BedStatus.OCCUPIED:
                return Response({'error': 'An occupied bed cannot be closed.'}, status=status.HTTP_400_BAD_REQUEST)
            bed.is_active = bool(d['isActive'])
        bed.save()
        return Response(bed_json(bed))


class TemporaryPatientView(APIView):
    """Start an unknown patient: nothing but a description (emergency plan rule E1)."""
    permission_classes = [EdCanRegister]

    def post(self, request):
        d = request.data
        gender = d.get('gender') or Gender.OTHER
        if gender not in Gender.values:
            return Response({'error': 'Unknown gender.'}, status=status.HTTP_400_BAD_REQUEST)
        age = d.get('approxAge')
        try:
            age = int(age) if age not in (None, '') else None
        except (TypeError, ValueError):
            return Response({'error': 'Approximate age must be a number.'}, status=status.HTTP_400_BAD_REQUEST)
        label = (d.get('label') or '').strip() or f"Unknown {gender.title()}" + (f' ~{age}' if age else '')
        patient = create_temporary_patient(request.user, label=label, gender=gender, approx_age=age)
        return Response(patient_json(patient), status=status.HTTP_201_CREATED)


class MergeView(APIView):
    """Merge a temporary ED patient into the identified patient's record."""
    permission_classes = [EdCanMerge]

    def get(self, request):
        return Response([merge_json(m) for m in PatientMerge.objects.all()[:100]])

    def post(self, request):
        d = request.data
        source = Patient.objects.filter(uhid=d.get('fromUhid')).first()
        target = Patient.objects.filter(uhid=d.get('intoUhid')).first()
        if not source or not target:
            return Response({'error': 'Both patient records must exist.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            merge = merge_patient(source, target, request.user, d.get('reason'))
        except MergeError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(merge_json(merge), status=status.HTTP_201_CREATED)


class MergeUndoView(APIView):
    permission_classes = [EdInCharge]

    def post(self, request, pk):
        merge = get_object_or_404(PatientMerge, pk=pk)
        try:
            merge = undo_merge(merge, request.user, request.data.get('reason'))
        except MergeError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(merge_json(merge))


# ---------------------------------------------------------------- phase 2: arrival, triage, board

def _refused(e):
    return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


def _int_or_none(v):
    try:
        return int(v) if v not in (None, '') else None
    except (TypeError, ValueError):
        raise services.EdError('Approximate age must be a number.')


def triage_json(t):
    return {'id': str(t.id), 'category': t.category, 'pulse': t.pulse, 'bpSystolic': t.bp_systolic,
            'bpDiastolic': t.bp_diastolic, 'respRate': t.resp_rate, 'spo2': t.spo2,
            'temperature': float(t.temperature) if t.temperature is not None else None, 'gcs': t.gcs,
            'painScore': t.pain_score, 'bloodSugar': t.blood_sugar, 'note': t.note,
            'by': t.triaged_by.get_full_name() or t.triaged_by.email, 'at': t.triaged_at}


def _visit(pk):
    return get_object_or_404(EdVisit.objects.select_related('patient', 'bed', 'attending_doctor', 'disposition'), pk=pk)


class BoardView(APIView):
    """The live ED board: every bay with its patient, the waiting list, active Code Blues and counts (polled)."""
    permission_classes = [IsEdMember]

    def get(self, request):
        return Response(services.board())


class VisitCreateView(APIView):
    """New arrival in one call: no details needed (rule E1)."""
    permission_classes = [EdCanRegister]

    def post(self, request):
        d = request.data
        try:
            visit = services.arrive(
                request.user, mode=d.get('arrivalMode') or 'WALK_IN', uhid=(d.get('uhid') or '').strip() or None,
                label=(d.get('label') or '').strip(), gender=d.get('gender') or Gender.OTHER,
                approx_age=_int_or_none(d.get('approxAge')), is_mlc=bool(d.get('isMlc')),
                chief_complaint=d.get('chiefComplaint'), ambulance_provider=d.get('ambulanceProvider'),
                ambulance_vehicle=d.get('ambulanceVehicle'), handover_note=d.get('handoverNote'),
                referred_from=d.get('referredFrom'), attendant_name=d.get('attendantName'),
                attendant_phone=d.get('attendantPhone'))
        except (services.EdError, ValueError) as e:
            return _refused(e)
        return Response(services.visit_json(visit), status=status.HTTP_201_CREATED)


class VisitDetailView(APIView):
    permission_classes = [IsEdMember]

    def get(self, request, pk):
        v = _visit(pk)
        data = services.visit_json(v)
        data['triages'] = [triage_json(t) for t in v.triages.select_related('triaged_by')]
        data['orders'] = [services.order_json(o) for o in _orders(v.orders.all())]
        data['notes'] = [note_json(n) for n in v.notes.select_related('written_by')]
        data['vitals'] = [vitals_json(x) for x in v.vitals.select_related('recorded_by')]
        data['legal'] = legal.legal_json(legal.legal_of(v))
        return Response(data)


class VisitTriageView(APIView):
    permission_classes = [EdClinical]

    def post(self, request, pk):
        d = request.data
        keys = {'pulse': 'pulse', 'bpSystolic': 'bp_systolic', 'bpDiastolic': 'bp_diastolic', 'respRate': 'resp_rate',
                'spo2': 'spo2', 'gcs': 'gcs', 'painScore': 'pain_score', 'bloodSugar': 'blood_sugar',
                'temperature': 'temperature', 'note': 'note', 'chiefComplaint': 'chief_complaint'}
        try:
            v = services.triage(_visit(pk), request.user, d.get('category'), auto_bed=d.get('autoBed', True) is not False,
                                **{snake: d.get(camel) for camel, snake in keys.items()})
        except services.EdError as e:
            return _refused(e)
        return Response(services.visit_json(v))


class VisitBedView(APIView):
    permission_classes = [EdClinical]

    def post(self, request, pk):
        bed = get_object_or_404(EdBed, pk=request.data.get('bedId'))
        try:
            v = services.assign_bed(_visit(pk), bed, request.user)
        except services.EdError as e:
            return _refused(e)
        return Response(services.visit_json(v))


class VisitTakeView(APIView):
    """The doctor takes the patient (door-to-doctor stops)."""
    permission_classes = [EdDoctor]

    def post(self, request, pk):
        try:
            v = services.take_patient(_visit(pk), request.user)
        except services.EdError as e:
            return _refused(e)
        return Response(services.visit_json(v))


class VisitCodeBlueView(APIView):
    permission_classes = [EdCodeBlue]

    def post(self, request, pk):
        try:
            alert = services.code_blue(_visit(pk), request.user, request.data.get('condition') or '')
        except services.EdError as e:
            return _refused(e)
        return Response({'id': str(alert.id), 'location': alert.location}, status=status.HTTP_201_CREATED)


class CodeBlueAttendView(APIView):
    permission_classes = [EdDoctor]

    def post(self, request, pk):
        alert = get_object_or_404(OpdEmergencyAlert, pk=pk, location__startswith='Emergency')
        try:
            services.attend_code_blue(alert, request.user, request.data.get('outcome') or '')
        except services.EdError as e:
            return _refused(e)
        return Response({'id': str(alert.id), 'status': alert.status})


class VisitIdentifyView(APIView):
    """Identify the patient: merge into an existing record (uhid) or register the real details."""
    permission_classes = [EdCanMerge]

    def post(self, request, pk):
        d = request.data
        details = {'first_name': d.get('firstName'), 'last_name': d.get('lastName'),
                   'date_of_birth': d.get('dateOfBirth'), 'phone_number': d.get('phone'), 'gender': d.get('gender')}
        try:
            v = services.identify(_visit(pk), request.user, d.get('reason') or 'Identified at ED desk',
                                  uhid=(d.get('uhid') or '').strip() or None, details=details)
        except (services.EdError, MergeError) as e:
            return _refused(e)
        return Response(services.visit_json(v))


class PatientSearchView(APIView):
    """Find an existing identified patient to link an ED visit to (by UHID, phone or name)."""
    permission_classes = [EdCanMerge]

    def get(self, request):
        q = (request.query_params.get('q') or '').strip()
        if len(q) < 3:
            return Response([])
        name_q = Q()
        for part in q.split():
            name_q &= Q(first_name__icontains=part) | Q(last_name__icontains=part)
        qs = Patient.objects.filter(is_deleted=False, is_temporary=False).filter(
            Q(uhid__iexact=q) | Q(phone_number__icontains=q) | name_q)[:10]
        return Response([{'uhid': p.uhid, 'name': f'{p.first_name} {p.last_name}'.strip(), 'phone': p.phone_number,
                          'dateOfBirth': p.date_of_birth, 'gender': p.gender} for p in qs])


# ---------------------------------------------------------------- phase 3: orders, order sets, notes, vitals

def order_set_json(s):
    return {'id': str(s.id), 'code': s.code, 'name': s.name, 'sortOrder': s.sort_order, 'isActive': s.is_active,
            'items': [{'id': str(i.id), 'kind': i.kind, 'name': i.name, 'instructions': i.instructions}
                      for i in s.items.all()]}


def note_json(n):
    return {'id': str(n.id), 'kind': n.kind, 'text': n.text, 'by': services._who(n.written_by), 'at': n.written_at}


def vitals_json(v):
    return {'id': str(v.id), 'pulse': v.pulse, 'bpSystolic': v.bp_systolic, 'bpDiastolic': v.bp_diastolic,
            'respRate': v.resp_rate, 'spo2': v.spo2,
            'temperature': float(v.temperature) if v.temperature is not None else None, 'gcs': v.gcs,
            'painScore': v.pain_score, 'bloodSugar': v.blood_sugar, 'by': services._who(v.recorded_by),
            'at': v.recorded_at}


VITAL_KEYS = {'pulse': 'pulse', 'bpSystolic': 'bp_systolic', 'bpDiastolic': 'bp_diastolic', 'respRate': 'resp_rate',
              'spo2': 'spo2', 'gcs': 'gcs', 'painScore': 'pain_score', 'bloodSugar': 'blood_sugar',
              'temperature': 'temperature'}


def _verbal_from(d):
    """The doctor who gave a verbal order (`verbalFrom`), or None for a direct order."""
    pk = d.get('verbalFrom')
    if not pk:
        return None
    doctor = User.objects.filter(pk=pk).first()
    if not doctor:
        raise services.EdError('Choose the doctor who gave the verbal order.')
    return doctor


def _orders(qs):
    return qs.select_related('ordered_by', 'received_by', 'done_by', 'order_set', 'lab_order', 'dispense_order').prefetch_related(
        'lab_order__results')


class EdDoctorsView(APIView):
    """The Emergency doctors, for "verbal order from"."""
    permission_classes = [IsEdMember]

    def get(self, request):
        doctors = [u for u in User.objects.filter(role=RoleType.DOCTOR, is_active=True).order_by('first_name')
                   if is_ed_member(u)]
        return Response([{'id': str(u.id), 'name': services._who(u)} for u in doctors])


class OrderSetListCreateView(APIView):
    permission_classes = [EdOrderSetsPermission]

    def get(self, request):
        qs = EdOrderSet.objects.prefetch_related('items')
        if request.query_params.get('all') != '1':
            qs = qs.filter(is_active=True)
        return Response([order_set_json(s) for s in qs])

    @transaction.atomic
    def post(self, request):
        d = request.data
        code, name = (d.get('code') or '').strip().upper().replace(' ', '_'), (d.get('name') or '').strip()
        if not code or not name:
            return _refused('Code and name are required.')
        if EdOrderSet.objects.filter(code=code).exists():
            return _refused(f'Order set {code} already exists.')
        s = EdOrderSet.objects.create(code=code, name=name, sort_order=int(d.get('sortOrder') or 0))
        try:
            _set_items(s, d.get('items'))
        except services.EdError as e:
            transaction.set_rollback(True)
            return _refused(e)
        return Response(order_set_json(s), status=status.HTTP_201_CREATED)


def _set_items(order_set, items):
    """Replace the set's items with `items` [{kind, name, instructions}]."""
    items = [i for i in (items or []) if (i.get('name') or '').strip()]
    if not items:
        raise services.EdError('An order set needs at least one item.')
    if any(i.get('kind') not in OrderKind.values for i in items):
        raise services.EdError('Every item needs a valid kind.')
    order_set.items.all().delete()
    for n, i in enumerate(items, 1):
        EdOrderSetItem.objects.create(order_set=order_set, kind=i['kind'], name=i['name'].strip()[:120],
                                      instructions=(i.get('instructions') or '').strip()[:160], sort_order=n)


class OrderSetDetailView(APIView):
    permission_classes = [EdOrderSetsPermission]

    @transaction.atomic
    def patch(self, request, pk):
        s = get_object_or_404(EdOrderSet, pk=pk)
        d = request.data
        if 'name' in d:
            if not (d.get('name') or '').strip():
                return _refused('Name is required.')
            s.name = d['name'].strip()[:80]
        if 'isActive' in d:
            s.is_active = bool(d['isActive'])
        if 'sortOrder' in d:
            s.sort_order = int(d.get('sortOrder') or 0)
        s.save()
        if 'items' in d:
            try:
                _set_items(s, d['items'])
            except services.EdError as e:
                transaction.set_rollback(True)
                return _refused(e)
        return Response(order_set_json(EdOrderSet.objects.prefetch_related('items').get(pk=s.pk)))


class VisitOrdersView(APIView):
    """Order one item, or a whole order set (`orderSetId`, optional `skip` item ids), in one call. A nurse records
    a verbal order by naming the doctor (`verbalFrom`)."""
    permission_classes = [EdClinical]

    def get(self, request, pk):
        return Response([services.order_json(o) for o in _orders(_visit(pk).orders.all())])

    def post(self, request, pk):
        d, visit = request.data, _visit(pk)
        try:
            verbal = _verbal_from(d)
            if d.get('orderSetId'):
                s = get_object_or_404(EdOrderSet.objects.prefetch_related('items'), pk=d['orderSetId'])
                orders = services.apply_order_set(visit, request.user, s, verbal, d.get('skip') or [])
            else:
                orders = [services.place_order(visit, request.user, d.get('kind'), d.get('name'),
                                               d.get('instructions'), verbal)]
        except services.EdError as e:
            return _refused(e)
        orders = _orders(EdOrder.objects.filter(pk__in=[o.pk for o in orders]))
        return Response([services.order_json(o) for o in orders], status=status.HTTP_201_CREATED)


class OrderDoneView(APIView):
    """Nurse task ticked: given / sample sent / done."""
    permission_classes = [EdClinical]

    def post(self, request, pk):
        try:
            o = services.complete_order(get_object_or_404(EdOrder, pk=pk), request.user, request.data.get('note'))
        except services.EdError as e:
            return _refused(e)
        return Response(services.order_json(_orders(EdOrder.objects).get(pk=o.pk)))


class OrderCancelView(APIView):
    permission_classes = [EdClinical]

    def post(self, request, pk):
        try:
            o = services.cancel_order(get_object_or_404(EdOrder, pk=pk), request.user, request.data.get('reason'))
        except services.EdError as e:
            return _refused(e)
        return Response(services.order_json(_orders(EdOrder.objects).get(pk=o.pk)))


class OrderCosignView(APIView):
    permission_classes = [EdCosign]

    def post(self, request, pk):
        try:
            o = services.cosign(get_object_or_404(EdOrder, pk=pk), request.user)
        except services.EdError as e:
            return _refused(e)
        return Response(services.order_json(_orders(EdOrder.objects).get(pk=o.pk)))


class CosignQueueView(APIView):
    """Verbal orders to co-sign: the doctor's own, or every overdue one for the in-charge."""
    permission_classes = [EdCosign]

    def get(self, request):
        return Response([{**services.order_json(o), 'visitId': str(o.visit_id), 'edNumber': o.visit.ed_number,
                          'patientName': f'{o.visit.patient.first_name} {o.visit.patient.last_name}'.strip()}
                         for o in services.cosign_queue(request.user)])


class VisitNotesView(APIView):
    permission_classes = [EdClinical]

    def post(self, request, pk):
        try:
            n = services.add_note(_visit(pk), request.user, request.data.get('kind'), request.data.get('text'))
        except services.EdError as e:
            return _refused(e)
        return Response(note_json(n), status=status.HTTP_201_CREATED)


class VisitVitalsView(APIView):
    permission_classes = [EdClinical]

    def post(self, request, pk):
        d = request.data
        try:
            v = services.record_vitals(_visit(pk), request.user, **{s: d.get(c) for c, s in VITAL_KEYS.items()})
        except services.EdError as e:
            return _refused(e)
        return Response(vitals_json(v), status=status.HTTP_201_CREATED)


class OrderCriticalAckView(APIView):
    """The ED doctor acknowledges a critical lab result shown on the tile."""
    permission_classes = [EdCosign]

    def post(self, request, pk):
        try:
            o = services.ack_critical(get_object_or_404(EdOrder, pk=pk), request.user)
        except services.EdError as e:
            return _refused(e)
        return Response(services.order_json(_orders(EdOrder.objects).get(pk=o.pk)))


class OpdTransferView(APIView):
    """OPD → ED in one tap: an ED visit on the patient's real record, with the OPD reason as the complaint."""
    permission_classes = [CanTransferFromOpd]

    def post(self, request):
        d = request.data
        uhid, reason = (d.get('uhid') or '').strip(), (d.get('reason') or '').strip()
        if not uhid or not reason:
            return _refused('Patient and the reason for sending to Emergency are required.')
        who = request.user.get_full_name() or request.user.email
        try:
            v = services.arrive(request.user, mode='OPD_TRANSFER', uhid=uhid, chief_complaint=reason[:255],
                                referred_from=f"OPD · {who}" + (f" (token {d['token']})" if d.get('token') else ''))
        except services.EdError as e:
            return _refused(e)
        return Response(services.visit_json(v), status=status.HTTP_201_CREATED)


# ---------------------------------------------------------------- phase 5: disposition

class VisitDispositionView(APIView):
    """Decide (or revise) how the visit ends: `kind`, `diagnosis`, `advice` and the kind's short form in `details`."""
    permission_classes = [EdClinical]

    def post(self, request, pk):
        d = request.data
        try:
            disposition.decide(_visit(pk), request.user, d.get('kind'), d.get('diagnosis'), d.get('advice'),
                               d.get('details') if isinstance(d.get('details'), dict) else {})
        except services.EdError as e:
            return _refused(e)
        return Response(services.visit_json(_visit(pk)))


class VisitCloseView(APIView):
    """The patient has left ED (discharged, referred, sent to OT)."""
    permission_classes = [EdClinical]

    def post(self, request, pk):
        try:
            disposition.close(_visit(pk), request.user)
        except services.EdError as e:
            return _refused(e)
        return Response(services.visit_json(_visit(pk)))


class VisitObserveView(APIView):
    permission_classes = [EdDoctor]

    def post(self, request, pk):
        try:
            disposition.observe(_visit(pk), request.user)
        except services.EdError as e:
            return _refused(e)
        return Response(services.visit_json(_visit(pk)))


class VisitSummaryView(APIView):
    """The ED summary (discharge / referral / transfer), built from the record."""
    permission_classes = [IsEdMember]

    def get(self, request, pk):
        return Response(disposition.summary(_visit(pk)))


# ---------------------------------------------------------------- phase 6: the ED bill and the MLC register

class VisitBillView(APIView):
    """The running ED bill: every charge traced to the visit or its orders, invoices, deposits, waivers, totals."""
    permission_classes = [IsEdMember]

    def get(self, request, pk):
        return Response(bill.bill_json(_visit(pk)))


class VisitDepositView(APIView):
    permission_classes = [EdCashier]

    def post(self, request, pk):
        d, v = request.data, _visit(pk)
        try:
            bill.take_deposit(v, request.user, d.get('amount'), d.get('tenderMode') or 'CASH', d.get('reference') or '')
        except services.EdError as e:
            return _refused(e)
        return Response(bill.bill_json(v), status=status.HTTP_201_CREATED)


class VisitSettleView(APIView):
    """Raise the ED invoice for what is unbilled and take payments against what is due (payments optional)."""
    permission_classes = [EdCashier]

    def post(self, request, pk):
        d, v = request.data, _visit(pk)
        payments = d.get('payments') if isinstance(d.get('payments'), list) else []
        try:
            bill.settle(v, request.user, payments, d.get('discountAmount'), d.get('discountReason') or '')
        except services.EdError as e:
            return _refused(e)
        return Response(bill.bill_json(v))


class VisitWaiverView(APIView):
    """Free care / scheme / MLC / staff concession: a Billing discount approval for a supervisor to decide."""
    permission_classes = [EdBillsDesk]

    def post(self, request, pk):
        d, v = request.data, _visit(pk)
        try:
            bill.request_waiver(v, request.user, d.get('kind'), d.get('reason'), d.get('percent'), d.get('amount'))
        except services.EdError as e:
            return _refused(e)
        return Response(bill.bill_json(v), status=status.HTTP_201_CREATED)


class BillsView(APIView):
    """The ED cashier's list: open visits and last week's closed ones with money due (`all=1`: every one)."""
    permission_classes = [EdBillsDesk]

    def get(self, request):
        return Response(bill.bills(due_only=request.query_params.get('all') not in ('1', 'true')))


class ShiftView(APIView):
    """The cashier's own counter shift (Billing's): open it at the ED desk; it is closed at the Billing cashier desk."""
    permission_classes = [EdCashier]

    def get(self, request):
        return Response(bill.shift_json(request.user))

    def post(self, request):
        try:
            return Response(bill.open_shift(request.user, request.data.get('openingFloat')), status=status.HTTP_201_CREATED)
        except services.EdError as e:
            return _refused(e)


class VisitMlcView(APIView):
    """The visit's MLC record: GET it; POST marks the visit MLC (opening the record) and saves incident details."""
    permission_classes = [EdRegisterOrRead]

    def get(self, request, pk):
        return Response(legal.legal_json(legal.legal_of(_visit(pk))))

    def post(self, request, pk):
        try:
            rec = legal.mark_mlc(_visit(pk), request.user, request.data)
        except services.EdError as e:
            return _refused(e)
        return Response(legal.legal_json(rec))


class VisitIntimateView(APIView):
    """The police were informed: station, officer, time (default now)."""
    permission_classes = [EdCanRegister]

    def post(self, request, pk):
        d = request.data
        try:
            rec = legal.intimate(_visit(pk), request.user, d.get('policeStation'), d.get('officer'), d.get('intimatedAt'))
        except services.EdError as e:
            return _refused(e)
        return Response(legal.legal_json(rec))


class MlcRegisterView(APIView):
    """The ED MLC register (`pending=1`: police not yet informed)."""
    permission_classes = [EdCanRegister]

    def get(self, request):
        return Response(legal.register(pending_only=request.query_params.get('pending') in ('1', 'true')))


# ---------------------------------------------------------------- phase 7: the in-charge's command view and reports

def _day(v, default):
    from datetime import date
    try:
        return date.fromisoformat(v) if v else default
    except ValueError:
        raise services.EdError('Dates are YYYY-MM-DD.')


class CommandView(APIView):
    """Everything the in-charge's command view shows in one call: now, staff on shift, ED stock, today's KPIs."""
    permission_classes = [EdInCharge]

    def get(self, request):
        from django.utils import timezone
        today = timezone.localdate()
        return Response({'now': command.now(), 'staff': command.staff(today), 'stock': command.stock(),
                         'today': command.kpis(today, today)})


class KpiView(APIView):
    """KPIs over arrivals between `from` and `to` (default: the last 7 days)."""
    permission_classes = [EdInCharge]

    def get(self, request):
        from datetime import timedelta
        from django.utils import timezone
        today = timezone.localdate()
        try:
            end = _day(request.query_params.get('to'), today)
            start = _day(request.query_params.get('from'), end - timedelta(days=6))
        except services.EdError as e:
            return _refused(e)
        if start > end or (end - start).days > 366:
            return _refused('Choose a range of at most a year, start before end.')
        return Response(command.kpis(start, end))


class RegisterView(APIView):
    """The daily ED register (`day`, default today)."""
    permission_classes = [EdInCharge]

    def get(self, request):
        from django.utils import timezone
        try:
            day = _day(request.query_params.get('day'), timezone.localdate())
        except services.EdError as e:
            return _refused(e)
        return Response(command.register(day))


class StockTopUpView(APIView):
    """A crash-cart / ED store top-up: an Inventory requisition (its approval and issue stay in Inventory)."""
    permission_classes = [EdInCharge]

    def post(self, request):
        d = request.data
        try:
            req = command.request_top_up(request.user, d.get('location'), d.get('lines'), d.get('reason'),
                                         d.get('from') or 'CS')
        except services.EdError as e:
            return _refused(e)
        return Response({'requisitionNumber': req.requisition_number, 'status': req.status}, status=status.HTTP_201_CREATED)


# ---------------------------------------------------------------- phase 8: mass casualty, ambulance divert, shift end

class MciView(APIView):
    """GET the active incident (with its casualties); POST starts one (in-charge)."""
    permission_classes = [EdInCharge]

    def get(self, request):
        e = mci.active_event()
        return Response({'event': mci.event_json(e), 'casualties': mci.casualties(e) if e else []})

    def post(self, request):
        try:
            e = mci.start(request.user, request.data.get('title'), request.data.get('expected'))
        except services.EdError as e_:
            return _refused(e_)
        return Response({'event': mci.event_json(e), 'casualties': []}, status=status.HTTP_201_CREATED)

    def get_permissions(self):   # the desk and clinicians read the incident; only the in-charge starts it
        return [IsEdMember()] if self.request.method == 'GET' else super().get_permissions()


class MciEndView(APIView):
    permission_classes = [EdInCharge]

    def post(self, request):
        try:
            e = mci.end(request.user)
        except services.EdError as e_:
            return _refused(e_)
        return Response({'event': mci.event_json(e)})


class MciRegisterView(APIView):
    """Bulk quick-register: `count` casualties (optional `genders`, `arrivalMode`) under the active incident."""
    permission_classes = [EdCanRegister]

    def post(self, request):
        d = request.data
        try:
            visits = mci.bulk_register(request.user, d.get('count'), d.get('arrivalMode') or 'AMBULANCE',
                                       d.get('genders') if isinstance(d.get('genders'), list) else None)
        except services.EdError as e:
            return _refused(e)
        return Response([services.visit_json(v) for v in visits], status=status.HTTP_201_CREATED)


class DivertView(APIView):
    """Ambulance divert: POST {on: true, reason} / {on: false} (in-charge)."""
    permission_classes = [EdInCharge]

    def post(self, request):
        try:
            if request.data.get('on'):
                mci.divert_on(request.user, request.data.get('reason'))
            else:
                mci.divert_off(request.user)
        except services.EdError as e:
            return _refused(e)
        return Response({'divert': mci.divert_json(mci.active_divert())})


class ShiftEndView(APIView):
    """The doctor's shift sign-off: GET what is outstanding; POST ends it (refused with unsigned verbal orders)."""
    permission_classes = [EdDoctor]

    def get(self, request):
        return Response(mci.shift_status(request.user))

    def post(self, request):
        try:
            return Response(mci.end_shift(request.user))
        except services.EdError as e:
            return _refused(e)
