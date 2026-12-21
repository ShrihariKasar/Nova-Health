"""The ED in-charge's command view and the reports (emergency plan phase 7). Read-only: every number is counted from
the records it names, nothing is stored — so it matches them by construction (the phase gate).

- now: bays, open visits by state, breaches, awaiting IPD bed, open tasks, overdue co-signs, critical results, MLC
  without police (the board's counts).
- staff: ED-posted logins with today's HR attendance (check-in / out) and roster shift, if any.
- stock: the ED stock locations (ED-STORE, ED-CRASH crash cart) from the Inventory stock ledger, items below their
  reorder minimum, stock in transit and open requisitions; a top-up is an ordinary Inventory requisition.
- kpis / register: over arrivals in a date range (local dates). Definitions in `kpis`.
- summary_card: the Hospital Admin overview card."""
from collections import Counter
from datetime import datetime, time, timedelta
from statistics import median

from django.db.models import Count, Sum
from django.utils import timezone

from apps.opd.models import TriageCategory

from .models import ArrivalMode, Disposition, EdBed, EdVisit, VisitState
from .services import DOCTOR_TARGET, EdError, board

ED_LOCATIONS = ('ED-STORE', 'ED-CRASH')
LEFT = (Disposition.ABSCONDED, Disposition.LAMA, Disposition.DAMA)


def _range(start, end):
    tz = timezone.get_current_timezone()
    return (timezone.make_aware(datetime.combine(start, time.min), tz),
            timezone.make_aware(datetime.combine(end + timedelta(days=1), time.min), tz))


def _mins(a, b):
    return (b - a).total_seconds() / 60 if a and b else None


def _med(values):
    values = [v for v in values if v is not None]
    return round(median(values), 1) if values else None


def _pct(n, d):
    return round(100 * n / d, 1) if d else None


def kpis(start, end):
    """Over visits that ARRIVED between start and end (inclusive):
    - door-to-triage / doctor / decision: median minutes from arrival, over visits that reached that step;
    - doctor breach: seen later than the category's target (0/10/60/120/240 min), or still unseen past it;
    - LWBS: left (absconded / LAMA / DAMA) before any doctor saw them;
    - admission rate and mortality: over visits with a disposition, brought-dead excluded (counted on their own);
      mortality counts deaths in ED."""
    lo, hi = _range(start, end)
    now = timezone.now()
    visits = list(EdVisit.objects.filter(arrived_at__gte=lo, arrived_at__lt=hi).select_related('disposition'))
    disp = {v.id: getattr(v, 'disposition', None) for v in visits}
    alive = [v for v in visits if v.arrival_mode != ArrivalMode.BROUGHT_DEAD]
    decided = [v for v in alive if disp[v.id]]
    kind = lambda v: disp[v.id].kind if disp[v.id] else None  # noqa: E731

    def breached(v):
        if not v.triage_category:
            return False
        target = DOCTOR_TARGET[v.triage_category]
        waited = _mins(v.arrived_at, v.seen_at or (now if v.state != VisitState.CLOSED else v.closed_at))
        return waited is not None and waited > target

    return {
        'from': start.isoformat(), 'to': end.isoformat(),
        'arrivals': len(visits), 'broughtDead': len(visits) - len(alive),
        'byTriage': {c: sum(1 for v in visits if v.triage_category == c) for c in TriageCategory.values},
        'byMode': dict(Counter(v.arrival_mode for v in visits)),
        'doorToTriage': _med(_mins(v.arrived_at, v.triaged_at) for v in alive),
        'doorToDoctor': _med(_mins(v.arrived_at, v.seen_at) for v in alive),
        'doorToDecision': _med(_mins(v.arrived_at, v.decided_at) for v in alive),
        'doctorBreaches': sum(1 for v in alive if breached(v)),
        'lwbs': sum(1 for v in alive if kind(v) in LEFT and not v.seen_at),
        'decided': len(decided),
        'byDisposition': {k: sum(1 for v in decided if kind(v) == k) for k in Disposition.values},
        'admissionRate': _pct(sum(1 for v in decided if kind(v) == Disposition.ADMITTED), len(decided)),
        'mortality': _pct(sum(1 for v in decided if kind(v) == Disposition.DIED), len(decided)),
        'mlc': sum(1 for v in visits if v.is_mlc),
        'stillOpen': sum(1 for v in visits if v.state != VisitState.CLOSED),
    }


def register(day):
    """The daily ED register: every arrival that day, in order."""
    from .disposition import disposition_of
    from .legal import legal_of
    lo, hi = _range(day, day)
    rows = []
    for v in EdVisit.objects.filter(arrived_at__gte=lo, arrived_at__lt=hi).select_related(
            'patient', 'attending_doctor', 'disposition', 'legal').order_by('arrived_at'):
        d, rec = disposition_of(v), legal_of(v)
        rows.append({'visitId': str(v.id), 'edNumber': v.ed_number, 'arrivedAt': v.arrived_at,
                     'arrivalMode': v.get_arrival_mode_display(), 'patient': f'{v.patient.first_name} {v.patient.last_name}'.strip(),
                     'uhid': v.patient.uhid, 'gender': v.patient.gender, 'complaint': v.chief_complaint,
                     'triage': TriageCategory(v.triage_category).label if v.triage_category else None,
                     'doctor': (v.attending_doctor.get_full_name() or v.attending_doctor.email) if v.attending_doctor_id else None,
                     'disposition': d.get_kind_display() if d else None, 'diagnosis': d.diagnosis if d else '',
                     'mlcNumber': rec.mlc_number if rec else None, 'policeInformed': bool(rec and rec.intimated_at) if v.is_mlc else None,
                     'leftAt': v.closed_at, 'state': v.state})
    return rows


def now():
    """The live picture (the board's counts) plus bays by status and open visits by state."""
    b = board()
    beds = {s: n for s, n in EdBed.objects.filter(is_active=True).values_list('status').annotate(n=Count('id'))}
    states = {s: n for s, n in EdVisit.objects.exclude(state=VisitState.CLOSED).values_list('state').annotate(n=Count('id'))}
    total = sum(beds.values())
    return {**b['counts'], 'beds': beds, 'states': states,
            'occupancy': _pct(beds.get('OCCUPIED', 0), total), 'serverTime': b['serverTime']}


def staff(day=None):
    """ED-posted logins with today's attendance and roster shift (HR and the department roster)."""
    from apps.hr.models import AttendanceRecord
    from apps.organization.models import RosterShift, StaffDepartmentAssignment
    day = day or timezone.localdate()
    people = [a.user for a in StaffDepartmentAssignment.objects.filter(
        department__code='EMERGENCY', is_active=True, user__is_active=True).select_related('user').order_by('user__role', 'user__first_name')]
    ids = [u.id for u in people]
    att = {a.worker.user_id: a for a in AttendanceRecord.objects.filter(worker__user_id__in=ids, date=day).select_related('worker')}
    shifts = {s.user_id: s for s in RosterShift.objects.filter(user_id__in=ids, day=day, roster__department__code='EMERGENCY')}
    out = []
    for u in people:
        a, s = att.get(u.id), shifts.get(u.id)
        out.append({'id': str(u.id), 'name': u.get_full_name() or u.email, 'role': u.role,
                    'shift': s.get_code_display() if s else None,
                    'attendance': a.get_status_display() if a else None,
                    'checkIn': a.check_in if a else None, 'checkOut': a.check_out if a else None,
                    'onDuty': bool(a and a.check_in and not a.check_out)})
    return {'day': day.isoformat(), 'staff': out, 'onDuty': sum(1 for p in out if p['onDuty']),
            'byRole': {r: sum(1 for p in out if p['role'] == r and p['onDuty']) for r in sorted({p['role'] for p in out})}}


def stock():
    """The ED stock locations from the Inventory ledger (StockBalance), with reorder alerts and what is on its way."""
    from apps.inventory.models import (InventoryLocation, Requisition, RequisitionStatus, StockBalance, StockTransfer,
                                       StockTransferStatus)
    from apps.inventory.requisitions import reorder_alerts
    out = []
    for loc in InventoryLocation.objects.filter(department__code='EMERGENCY', is_active=True).order_by('code'):
        items = (StockBalance.objects.filter(location=loc, quantity__gt=0)
                 .values('batch__medicine_id', 'batch__medicine__name').annotate(q=Sum('quantity')).order_by('batch__medicine__name'))
        soonest = {r['batch__medicine_id']: r for r in StockBalance.objects.filter(location=loc, quantity__gt=0).values(
            'batch__medicine_id', 'batch__expiry_date').order_by('batch__expiry_date')}
        today = timezone.localdate()
        out.append({
            'code': loc.code, 'name': loc.name, 'type': loc.location_type, 'provisional': loc.provisional,
            'items': [{'itemId': str(i['batch__medicine_id']), 'name': i['batch__medicine__name'], 'onHand': i['q'],
                       'expiresSoon': bool(soonest.get(i['batch__medicine_id'], {}).get('batch__expiry_date')
                                           and soonest[i['batch__medicine_id']]['batch__expiry_date'] <= today + timedelta(days=30))}
                      for i in items],
            'belowMinimum': [{'itemId': a['item_id'], 'name': a['item'], 'onHand': a['on_hand'], 'inTransit': a['in_transit'],
                              'min': a['min'], 'max': a['max'], 'suggested': a['suggested']} for a in reorder_alerts(loc.code)],
            'inTransit': StockTransfer.objects.filter(to_location=loc, status=StockTransferStatus.IN_TRANSIT).count(),
            'openRequisitions': Requisition.objects.filter(to_location=loc, status__in=[
                RequisitionStatus.SUBMITTED, RequisitionStatus.APPROVED, RequisitionStatus.SENT]).count(),
        })
    return out


LOCATIONS = [('ED-STORE', 'Emergency Store', 'DEPARTMENT_STORE'), ('ED-CRASH', 'Emergency Crash Cart', 'WARD')]


def ensure_locations(dept):
    """The ED stock locations (decision 3), provisional until the hospital confirms them. Returns the codes made."""
    from apps.inventory.models import InventoryLocation
    made = []
    for code, name, kind in LOCATIONS:
        _, new = InventoryLocation.objects.get_or_create(code=code, defaults={'name': name, 'department': dept,
                                                                              'location_type': kind, 'provisional': True})
        if new:
            made.append(code)
    return made


def request_top_up(user, location_code, lines, reason, from_code='CS'):
    """An ordinary Inventory requisition from the central store (or ED-STORE) to an ED location."""
    from apps.inventory.requisitions import raise_requisition
    if location_code not in ED_LOCATIONS:
        raise EdError('Choose an ED stock location.')
    clean = [{'item_id': str(x.get('itemId') or x.get('item_id')), 'quantity': int(x.get('quantity') or 0)} for x in lines or []]
    clean = [x for x in clean if x['item_id'] and x['quantity'] > 0]
    if not clean:
        raise EdError('Add at least one item and quantity.')
    try:
        return raise_requisition(user, from_code, location_code, clean, reason)
    except (ValueError, PermissionError) as e:
        raise EdError(str(e))


def summary_card(today=None):
    """For the Hospital Admin overview: the ED right now and today."""
    today = today or timezone.localdate()
    n, k = now(), kpis(today, today)
    return {'open_now': n['open'], 'waiting_doctor': n['waitingDoctor'], 'breaches_now': n['breaches'],
            'beds_free': n['bedsFree'], 'beds_total': n['bedsTotal'], 'awaiting_bed': n['awaitingBed'],
            'mlc_pending': n['mlcPending'], 'arrivals_today': k['arrivals'], 'admitted_today': k['byDisposition']['ADMITTED'],
            'deaths_today': k['byDisposition']['DIED'], 'door_to_doctor_median': k['doorToDoctor'],
            'divert': _divert_card(), 'mass_casualty': _mci_card()}


def _divert_card():
    from .mci import active_divert
    d = active_divert()
    return {'reason': d.reason, 'since': d.started_at.isoformat()} if d else None


def _mci_card():
    from .mci import active_event, event_json
    e = event_json(active_event())
    return {'code': e['code'], 'title': e['title'], 'registered': e['registered'], 'still_in_ed': e['stillInEd']} if e else None
