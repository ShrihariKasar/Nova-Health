"""Discharge clearances waiting on a department (Pharmacy, Lab, Radiology, Blood Bank).

Each department signs its own discharge NOC (services.noc_authority); this is the list it works from in its own
workspace, so a pharmacist or lab technician needs no IPD posting. A row says what still stops the clearance
(services.noc_blockers); clearing goes through the existing department-noc endpoint.
"""
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import RoleType as R

from .models import DischargeGateClearance
from .permissions import ipd_or
from .services import _noc_roles, noc_blockers

FLAG = {'PHARMACY': 'pharmacy', 'LAB': 'lab', 'RADIOLOGY': 'radiology', 'BLOOD_BANK': 'blood_bank'}
LABEL = {'PHARMACY': 'Pharmacy', 'LAB': 'Lab', 'RADIOLOGY': 'Radiology', 'BLOOD_BANK': 'Blood bank'}


def departments_for(user):
    """The NOCs this user signs; admins and IPD staff may look at any."""
    role = getattr(user, 'role', None)
    if role in (R.HOSPITAL_ADMIN, R.SUPER_ADMIN):
        return list(FLAG)
    return [d for d, roles in _noc_roles().items() if d in FLAG and role in roles]


def _name(u):
    return (u.get_full_name() or u.username) if u else ''


def _pending_tests(admission):
    """Lab tests of this stay not reported or cancelled (the same rule as services.noc_blockers)."""
    from apps.billing.models import BillableChargeItem
    from .services import stay_lab_orders
    out = []
    for o in stay_lab_orders(admission, open_only=True).prefetch_related('items__test').order_by('created_at'):
        charge = BillableChargeItem.objects.filter(source_reference_id=str(o.id)).select_related('invoice').first()
        paid = bool(charge and charge.invoice_id and charge.invoice.paid > 0)
        out.append({'id': str(o.id), 'orderNumber': o.order_number, 'status': o.status, 'statusLabel': o.get_status_display(),
                    'tests': ', '.join(i.test.name for i in o.items.all()), 'orderedAt': o.created_at.isoformat(),
                    # where it was ordered: the ward, or the Emergency visit that came with the patient
                    'source': 'WARD' if o.encounter_id == str(admission.id) else 'EMERGENCY',
                    # a paid test never done must be collected, or cancelled (the refund goes to Billing)
                    'paidNotDone': paid and o.status in ('ORDERED', 'SAMPLE_COLLECTED', 'SAMPLE_RECEIVED'),
                    # cancel is allowed until results are entered (lab/views.LabOrderViewSet.cancel)
                    'canCancel': o.status in ('ORDERED', 'SAMPLE_COLLECTED', 'SAMPLE_RECEIVED')})
    return out


def queue(department):
    flag = FLAG[department]
    rows = []
    for c in (DischargeGateClearance.objects.filter(admission__status='DISCHARGE_INITIATED')
              .select_related('admission__patient', 'admission__bed', f'{flag}_cleared_by').order_by('initiated_at')):
        a = c.admission
        cleared = getattr(c, f'{flag}_cleared')
        rows.append({
            'admissionId': str(a.id), 'admissionNumber': a.admission_number,
            'patient': f'{a.patient.first_name} {a.patient.last_name}'.strip(), 'uhid': a.patient.uhid,
            'ward': a.ward_name, 'bed': a.bed.bed_number if a.bed else '',
            'startedAt': c.initiated_at.isoformat() if c.initiated_at else None,
            'cleared': cleared,
            'clearedBy': _name(getattr(c, f'{flag}_cleared_by')) if cleared else '',
            'clearedAt': (getattr(c, f'{flag}_cleared_at').isoformat() if cleared and getattr(c, f'{flag}_cleared_at') else None),
            'blockers': [] if cleared else noc_blockers(a, department, {}),
            # the Lab: which tests block it, so they can be reported or cancelled from here
            'pendingTests': [] if cleared or department != 'LAB' else _pending_tests(a),
        })
    # still to clear first, the longest waiting at the top
    return sorted(rows, key=lambda r: (r['cleared'], r['startedAt'] or ''))


IpdOrNocReader = ipd_or(R.PHARMACIST, R.LAB_TECH, R.PATHOLOGIST, R.RADIOLOGIST, R.RADIOGRAPHER, R.RADIOLOGY_FRONT_DESK,
                        methods={'GET'}, name='IpdOrNocReader')


class DischargeNocQueueView(APIView):
    """GET /ipd/discharge-noc-queue?department=PHARMACY — patients whose discharge waits on that department."""
    permission_classes = [IpdOrNocReader]

    def get(self, request):
        mine = departments_for(request.user) or list(FLAG)   # IPD staff: any department
        dept = (request.query_params.get('department') or mine[0]).upper()
        if dept not in FLAG:
            return Response({'error': f"Unknown department '{dept}'."}, status=400)
        if dept not in mine:
            return Response({'error': f'You sign the {", ".join(LABEL[d] for d in mine)} clearance, not {LABEL[dept]}.'}, status=403)
        return Response({'department': dept, 'label': LABEL[dept], 'departments': mine, 'rows': queue(dept)})


def medicines_during_stay(admission):
    """For the pharmacist clearing a discharge: every ward medicine order of this stay (what was issued, what is still
    not), and the drug returns, with the net quantity and value per medicine."""
    from apps.pharmacy.models import PharmacyDispenseOrder
    from .models import InpatientDrugReturn
    orders, per = [], {}
    for o in (PharmacyDispenseOrder.objects.filter(admission=admission).prefetch_related('items__medicine', 'items__substituted_medicine')
              .order_by('created_at')):
        lines = []
        for it in o.items.all():
            med = it.substituted_medicine or it.medicine
            name = f'{med.name}{f" {med.strength}" if med.strength else ""}' if med else '—'
            lines.append({'medicine': name, 'prescribed': it.prescribed_quantity, 'issued': it.dispensed_quantity,
                          'unitPrice': float(it.unit_price), 'total': float(it.unit_price * it.dispensed_quantity),
                          'dose': it.dosage_instruction or ''})
            if it.dispensed_quantity:
                p = per.setdefault(name, {'medicine': name, 'issued': 0, 'returned': 0, 'value': 0.0})
                p['issued'] += it.dispensed_quantity
                p['value'] += float(it.unit_price * it.dispensed_quantity)
        orders.append({'orderNumber': o.order_number, 'at': (o.dispensed_at or o.created_at).isoformat(), 'status': o.get_status_display(),
                       'issued': o.status == 'DISPENSED', 'cancelled': o.is_cancelled, 'items': lines})
    returns = []
    for r in InpatientDrugReturn.objects.filter(admission=admission).order_by('created_at'):
        returns.append({'returnNumber': r.return_number, 'medicine': r.medicine_name, 'qty': r.quantity_returned,
                        'credit': float(r.credit_amount), 'status': r.get_status_display(), 'pending': r.status == 'SUBMITTED',
                        'at': r.created_at.isoformat()})
        if r.status == 'ACCEPTED_CREDITED':
            for p in per.values():
                if p['medicine'].lower().startswith(r.medicine_name.lower()[:12]):
                    p['returned'] += r.quantity_returned
                    p['value'] -= float(r.credit_amount)
                    break
    # what the doctors prescribed on the ward and what the nurses gave (e-MAR): most ward medicine is charted here
    from .models import InpatientMedicationOrder
    prescribed = []
    for m in (InpatientMedicationOrder.objects.filter(admission=admission).select_related('prescribed_by__user')
              .prefetch_related('administrations').order_by('start_date', 'created_at')):
        doses = list(m.administrations.all())
        given = [d for d in doses if d.status == 'GIVEN']
        last = max((d.administered_time for d in given if d.administered_time), default=None)
        prescribed.append({
            'medicine': m.medicine_name, 'dose': m.dosage, 'route': m.get_route_display(), 'frequency': m.frequency,
            'start': m.start_date.isoformat() if m.start_date else None, 'end': m.end_date.isoformat() if m.end_date else None,
            'status': m.get_status_display(), 'active': m.status == 'ACTIVE',
            'doctor': (m.prescribed_by.user.get_full_name() if m.prescribed_by and m.prescribed_by.user else ''),
            'dosesGiven': len(given), 'dosesNotGiven': len([d for d in doses if d.status not in ('GIVEN', 'SCHEDULED')]),
            'lastGiven': last.isoformat() if last else None,
            'highAlert': m.is_high_alert, 'narcotic': m.is_narcotic,
        })
    return {'prescribed': prescribed, 'orders': orders, 'returns': returns,
            'perMedicine': sorted(per.values(), key=lambda p: p['medicine']),
            'totalValue': round(sum(p['value'] for p in per.values()), 2)}


class DischargeMedicinesView(APIView):
    """GET /ipd/discharge-noc-queue/{admission}/medicines — what the patient was given during the stay (Pharmacy)."""
    permission_classes = [IpdOrNocReader]

    def get(self, request, pk):
        from .models import InpatientAdmission
        # Pharmacy, and IPD staff (who sign no department NOC); Lab and Radiology have no use for it
        if 'PHARMACY' not in departments_for(request.user) and departments_for(request.user):
            return Response({'error': 'The medicine history is for Pharmacy.'}, status=403)
        a = InpatientAdmission.objects.filter(pk=pk).first()
        if not a:
            return Response({'error': 'Admission not found.'}, status=404)
        return Response(medicines_during_stay(a))
