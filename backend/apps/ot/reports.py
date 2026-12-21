"""OT Phase 8 — command view and reports (ot-plan.md Phase 8; role: OT In-charge, read-only for the Hospital Admin).

Everything is computed from the record (surgeries, their events, case-card entries, pre-op records, charge lines);
nothing is stored twice. Over a date range (by the scheduled date):
- utilisation per theatre: used minutes (wheels in -> wheels out) against the theatre day, and booked minutes;
- first-case on-time start: each theatre's first case of the day, wheels in within 15 min of the slot;
- cancellations by reason (and how many on the day of surgery), cases returned un-operated;
- safety: WHO steps complete, emergency receive overrides, consent exceptions (reviewed or not), manual pre-op
  verifications, count mismatches (X-ray), back-timed stamps;
- emergencies from the ED: by category, minutes to acceptance, deadline breaches;
- notes overdue, charges posted and lines still to be priced.
And the daily OT register: one row per case of the day."""
from datetime import datetime, time, timedelta
from decimal import Decimal
from statistics import median

from django.utils import timezone
from django.utils.dateparse import parse_date

from .models import IntraOpKind, OtChargeLine, PreOpRecord, SurgeryBooking, SurgeryEvent, SurgeryStatus, Theatre
from .permissions import can_manage_masters
from .services import OtDenied, OtError, _name

THEATRE_DAY_MINUTES = 8 * 60        # the planned theatre session per day (08:00–16:00) used as utilisation capacity
ON_TIME_GRACE = timedelta(minutes=15)
MAX_DAYS = 92
DONE = (SurgeryStatus.IN_RECOVERY, SurgeryStatus.RETURNED_TO_WARD, SurgeryStatus.CLOSED)


def _range(d):
    today = timezone.localdate()
    start = parse_date(str(d.get('from') or '')) or today - timedelta(days=6)
    end = parse_date(str(d.get('to') or '')) or today
    if end < start:
        raise OtError('The end date is before the start date.')
    if (end - start).days >= MAX_DAYS:
        raise OtError(f'Choose at most {MAX_DAYS} days.')
    return start, end


def _bounds(start, end):
    tz = timezone.get_current_timezone()
    return timezone.make_aware(datetime.combine(start, time.min), tz), timezone.make_aware(datetime.combine(end + timedelta(days=1), time.min), tz)


def _times(s):
    return {e.value['mark']: e.at for e in s.intraop.all() if e.kind == IntraOpKind.TIME and not e.voided_at}


def _pct(n, d):
    return round(100 * n / d, 1) if d else None


def _check(user):
    if not can_manage_masters(user):
        raise OtDenied('The OT command view is for the OT in-charge, the OT Manager and the Hospital Admin.')


def command(user, d):
    _check(user)
    start, end = _range(d)
    lo, hi = _bounds(start, end)
    days = (end - start).days + 1
    cases = list(SurgeryBooking.objects.select_related('theatre', 'procedure', 'patient').prefetch_related('intraop', 'events')
                 .filter(scheduled_start__gte=lo, scheduled_start__lt=hi))
    live = [s for s in cases if s.status != SurgeryStatus.CANCELLED]
    times = {s.id: _times(s) for s in live}

    # utilisation
    theatres = []
    for t in Theatre.objects.filter(is_active=True):
        mine = [s for s in live if s.theatre_id == t.id]
        used = sum(int((times[s.id]['WHEELS_OUT'] - times[s.id]['WHEELS_IN']).total_seconds() // 60)
                   for s in mine if 'WHEELS_IN' in times[s.id] and 'WHEELS_OUT' in times[s.id])
        booked = sum(int((s.scheduled_end - s.scheduled_start).total_seconds() // 60) for s in mine if s.scheduled_end)
        theatres.append({'code': t.code, 'name': t.name, 'emergencyReserved': t.emergency_reserved, 'cases': len(mine),
                         'usedMinutes': used, 'bookedMinutes': booked, 'capacityMinutes': days * THEATRE_DAY_MINUTES,
                         'utilisation': _pct(used, days * THEATRE_DAY_MINUTES)})

    # first case of the day per theatre, on time?
    first = {}
    for s in sorted(live, key=lambda x: x.scheduled_start):
        key = (s.theatre_id, timezone.localtime(s.scheduled_start).date())
        if s.theatre_id and key not in first and 'WHEELS_IN' in times[s.id]:
            first[key] = s
    late = [{'bookingNumber': s.booking_number, 'theatre': s.theatre.code, 'day': k[1].isoformat(),
             'minutesLate': int((times[s.id]['WHEELS_IN'] - s.scheduled_start).total_seconds() // 60)}
            for k, s in first.items() if times[s.id]['WHEELS_IN'] - s.scheduled_start > ON_TIME_GRACE]

    # cancellations and un-operated returns (by when they happened)
    ev = list(SurgeryEvent.objects.select_related('surgery').filter(at__gte=lo, at__lt=hi,
                                                                     to_status__in=(SurgeryStatus.CANCELLED, SurgeryStatus.ABANDONED)))
    reasons = {}
    on_day = 0
    for e in ev:
        if e.to_status != SurgeryStatus.CANCELLED:
            continue
        r = (e.reason or 'No reason').strip().rstrip('.').capitalize()
        reasons[r] = reasons.get(r, 0) + 1
        st = e.surgery.scheduled_start
        on_day += bool(st and timezone.localtime(st).date() == timezone.localtime(e.at).date())
    abandoned = [{'bookingNumber': e.surgery.booking_number, 'reason': e.reason, 'at': e.at.isoformat()}
                 for e in ev if e.to_status == SurgeryStatus.ABANDONED]

    # safety and checklist compliance
    operated = [s for s in live if s.status in DONE]
    who_ok = sum(1 for s in operated if {IntraOpKind.SIGN_IN, IntraOpKind.TIME_OUT, IntraOpKind.SIGN_OUT}
                 <= {e.kind for e in s.intraop.all() if not e.voided_at})
    overrides = [e for s in live for e in s.events.all() if e.details.get('emergencyOverride')]
    pre = PreOpRecord.objects.filter(surgery__in=live)
    xrays = sum(1 for s in live for e in s.intraop.all() if e.kind == IntraOpKind.XRAY)
    backtimed = sum(1 for s in live for e in s.intraop.all() if e.kind == IntraOpKind.TIME and e.value.get('reason') and not e.voided_at)

    # emergencies from the ED
    ed = [s for s in SurgeryBooking.objects.filter(ed_visit__isnull=False, created_at__gte=lo, created_at__lt=hi)]
    waits = [int((s.accepted_at - s.created_at).total_seconds() // 60) for s in ed if s.accepted_at]
    breaches = [s.booking_number for s in ed if s.due_at and ((s.accepted_at and s.accepted_at > s.due_at)
                                                                or (not s.accepted_at and s.status == SurgeryStatus.REQUESTED and timezone.now() > s.due_at))]
    by_cat = {}
    for s in ed:
        by_cat[s.ed_category or 'NONE'] = by_cat.get(s.ed_category or 'NONE', 0) + 1

    from .recovery import recovery_lists
    pending = recovery_lists()['notesPending']
    lines = OtChargeLine.objects.filter(surgery__in=live)

    return {
        'from': start.isoformat(), 'to': end.isoformat(), 'days': days, 'theatreDayMinutes': THEATRE_DAY_MINUTES,
        'volume': {'scheduled': len(live), 'operated': len(operated), 'emergency': sum(1 for s in live if s.urgency == 'EMERGENCY'),
                   'cancelled': len(cases) - len(live), 'abandoned': len(abandoned),
                   'byStatus': {st: sum(1 for s in cases if s.status == st) for st in SurgeryStatus.values if any(s.status == st for s in cases)}},
        'theatres': theatres,
        'onTime': {'firstCases': len(first), 'onTime': len(first) - len(late), 'rate': _pct(len(first) - len(late), len(first)),
                   'graceMinutes': int(ON_TIME_GRACE.total_seconds() // 60), 'late': late},
        'cancellations': {'total': sum(reasons.values()), 'onDayOfSurgery': on_day,
                          'byReason': sorted(({'reason': r, 'count': n} for r, n in reasons.items()), key=lambda x: -x['count']),
                          'abandoned': abandoned},
        'safety': {'operated': len(operated), 'whoComplete': who_ok, 'whoRate': _pct(who_ok, len(operated)),
                   'emergencyOverrides': len(overrides),
                   'consentExceptions': pre.filter(needs_review=True).count(),
                   'consentExceptionsUnreviewed': pre.filter(needs_review=True, reviewed_at__isnull=True).count(),
                   'manualVerifications': pre.filter(verification='MANUAL').count(),
                   'countMismatchXrays': xrays, 'backTimedStamps': backtimed},
        'emergency': {'fromEd': len(ed), 'byCategory': by_cat, 'accepted': len(waits),
                      'medianMinutesToAccept': median(waits) if waits else None, 'breaches': breaches},
        'notes': {'pending': len(pending), 'overdue': sum(1 for p in pending if p['overdue'])},
        'charges': {'posted': str(sum((l.amount for l in lines), Decimal('0'))), 'lines': lines.count(),
                    'unpriced': lines.filter(unpriced=True).count()},
    }


def register(user, d):
    """The daily OT register: every case scheduled that day (cancelled ones listed with their reason)."""
    _check(user)
    day = parse_date(str(d.get('date') or '')) or timezone.localdate()
    lo, hi = _bounds(day, day)
    rows = []
    qs = (SurgeryBooking.objects.select_related('theatre', 'patient', 'admission', 'primary_surgeon__user', 'anaesthetist', 'ed_visit')
          .prefetch_related('intraop', 'events').filter(scheduled_start__gte=lo, scheduled_start__lt=hi).order_by('theatre__code', 'scheduled_start'))
    hm = lambda dt: timezone.localtime(dt).strftime('%H:%M') if dt else ''
    for s in qs:
        t = _times(s)
        implants = [f"{e.value['item']} (SN {e.value['serial']})" for e in s.intraop.all() if e.kind == IntraOpKind.IMPLANT and not e.voided_at]
        cancel = next((e.reason for e in s.events.all() if e.to_status in (SurgeryStatus.CANCELLED, SurgeryStatus.ABANDONED)), '')
        rows.append({
            'bookingNumber': s.booking_number, 'theatre': s.theatre.code if s.theatre else '', 'slot': f'{hm(s.scheduled_start)}–{hm(s.scheduled_end)}',
            'patient': f'{s.patient.first_name} {s.patient.last_name}'.strip(), 'uhid': s.patient.uhid,
            'admission': s.admission.admission_number if s.admission_id else (s.ed_visit.ed_number if s.ed_visit_id else ''),
            'procedure': s.procedure_name, 'urgency': s.urgency, 'category': s.ed_category,
            'surgeon': f'Dr. {_name(s.primary_surgeon.user)}' if s.primary_surgeon_id else '', 'anaesthetist': _name(s.anaesthetist) or '',
            'anaesthesia': s.anaesthesia_type, 'wheelsIn': hm(t.get('WHEELS_IN')), 'incision': hm(t.get('INCISION')),
            'closure': hm(t.get('CLOSURE')), 'wheelsOut': hm(t.get('WHEELS_OUT')), 'status': s.status, 'implants': implants, 'note': cancel,
        })
    return {'date': day.isoformat(), 'rows': rows}
