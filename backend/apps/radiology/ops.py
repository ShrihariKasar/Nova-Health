"""Radiology phase 7: the operations dashboard and the Radiology store. Every figure is counted from the source records
(orders, scans, reports, downtime, critical findings, stock), never stored separately, so it always reconciles."""
import statistics
from datetime import datetime, time, timedelta

from django.db.models import Sum
from django.utils import timezone

from .models import (
    CriticalFinding, Machine, MachineDowntime, MachineStatus, Modality, OrderStatus, RadiologyOrder, RadiologyReport, ReportStatus, Scan, ScanStatus,
)

RAD_STORE = 'RAD-STORE'
CENTRAL = 'CS'


def _bounds(start, end):
    a = timezone.make_aware(datetime.combine(start, time.min))
    return a, timezone.make_aware(datetime.combine(end, time.min)) + timedelta(days=1)


def _minutes(td):
    return int(td.total_seconds() // 60)


def _stats(values):
    """count, median and 90th percentile (minutes) — None when there is nothing to measure."""
    if not values:
        return {'count': 0, 'median': None, 'p90': None}
    v = sorted(values)
    return {'count': len(v), 'median': int(statistics.median(v)), 'p90': v[min(len(v) - 1, int(round(0.9 * (len(v) - 1))))]}


def dashboard(start, end):
    a, b = _bounds(start, end)
    orders = list(RadiologyOrder.objects.filter(ordered_at__gte=a, ordered_at__lt=b).select_related('study'))
    ids = [o.id for o in orders]
    scans = list(Scan.objects.filter(order_id__in=ids).select_related('machine'))
    done = {}
    for s in scans:
        if s.status == ScanStatus.COMPLETED and s.ended_at and (s.order_id not in done or s.ended_at > done[s.order_id].ended_at):
            done[s.order_id] = s
    reports = {r.order_id: r for r in RadiologyReport.objects.filter(order_id__in=ids, status=ReportStatus.SIGNED)}

    # turnaround: order → scan done, scan done → report signed, by modality and by priority
    tat = {}
    for o in orders:
        s, r = done.get(o.id), reports.get(o.id)
        for key in (f'mod:{o.study.modality_id}', f'pri:{o.priority}'):
            t = tat.setdefault(key, {'toScan': [], 'toReport': [], 'overTarget': 0, 'reported': 0})
            if s:
                t['toScan'].append(_minutes(s.ended_at - o.ordered_at))
            if s and r:
                t['toReport'].append(_minutes(r.signed_at - s.ended_at))
                t['reported'] += 1
                t['overTarget'] += r.signed_at > s.ended_at + timedelta(hours=o.study.tat_hours)
    mods = {m.code: m.name for m in Modality.objects.all()}
    tat_rows = [{'key': k, 'group': 'modality' if k.startswith('mod:') else 'priority',
                 'label': mods.get(k[4:], k[4:]) if k.startswith('mod:') else k[4:].title(),
                 'orderToScan': _stats(v['toScan']), 'scanToReport': _stats(v['toReport']),
                 'reported': v['reported'], 'overTarget': v['overTarget']} for k, v in sorted(tat.items())]

    now = timezone.now()
    waiting = RadiologyOrder.objects.filter(status=OrderStatus.SCANNED).select_related('study').prefetch_related('scans')
    pending, overdue = 0, 0
    for o in waiting:
        ended = max((s.ended_at for s in o.scans.all() if s.status == ScanStatus.COMPLETED and s.ended_at), default=None)
        pending += 1
        overdue += bool(ended and now > ended + timedelta(hours=o.study.tat_hours))

    # downtime overlapping the period, per machine (minutes inside the period only)
    down = {}
    for d in MachineDowntime.objects.filter(started_at__lt=b).exclude(ended_at__lt=a).select_related('machine'):
        mins = _minutes(min(d.ended_at or now, b, now) - max(d.started_at, a))
        row = down.setdefault(d.machine.code, {'machine': d.machine.code, 'events': 0, 'minutes': 0, 'open': False})
        row['events'] += 1
        row['minutes'] += max(0, mins)
        row['open'] = row['open'] or not d.ended_at

    crit = list(CriticalFinding.objects.filter(raised_at__gte=a, raised_at__lt=b))
    ack = [_minutes(c.acknowledged_at - c.raised_at) for c in crit if c.acknowledged_at]
    cancelled = [o for o in orders if o.status == OrderStatus.CANCELLED]
    reasons = {}
    for o in cancelled:
        reasons[o.cancel_reason or '—'] = reasons.get(o.cancel_reason or '—', 0) + 1
    completed = [s for s in scans if s.status == ScanStatus.COMPLETED]
    return {
        'from': start.isoformat(), 'to': end.isoformat(),
        'volume': {'ordered': len(orders), 'scanned': len(done), 'reported': len(reports), 'cancelled': len(cancelled),
                   'byStatus': {st: sum(1 for o in orders if o.status == st) for st in OrderStatus.values}},
        'turnaround': tat_rows,
        'pendingReports': {'count': pending, 'overdue': overdue},
        'downtime': sorted(down.values(), key=lambda r: -r['minutes']),
        'critical': {'raised': len(crit), 'open': sum(1 for c in crit if not c.acknowledged_at), 'escalated': sum(1 for c in crit if c.escalations),
                     'toHospitalAdmin': sum(1 for c in crit if any(e['tier'] == 3 for e in c.escalations)), 'readBack': _stats(ack)},
        'cancellations': [{'reason': k, 'count': v} for k, v in sorted(reasons.items(), key=lambda x: -x[1])],
        'quality': {'scans': len(completed), 'repeats': sum(len(s.repeats) for s in completed), 'abandoned': sum(1 for s in scans if s.status == ScanStatus.ABANDONED),
                    'contrastReactions': sum(1 for s in completed if s.contrast_reaction in ('MILD', 'MODERATE', 'SEVERE'))},
        'machines': {'inService': Machine.objects.filter(status=MachineStatus.IN_SERVICE).count(), 'down': Machine.objects.filter(status=MachineStatus.DOWN).count()},
    }


def monthly_rows(start, end):
    """For the Hospital Admin's monthly report (organization/hospital_reports.py)."""
    a, b = start, end
    qs = RadiologyOrder.objects.filter(ordered_at__gte=a, ordered_at__lt=b)
    return [('Orders', qs.exclude(status=OrderStatus.CANCELLED).count()),
            ('Reports signed', RadiologyReport.objects.filter(status=ReportStatus.SIGNED, signed_at__gte=a, signed_at__lt=b).count()),
            ('Critical findings', CriticalFinding.objects.filter(raised_at__gte=a, raised_at__lt=b).count()),
            ('Cancelled', qs.filter(status=OrderStatus.CANCELLED).count()),
            ('Machine downtime events', MachineDowntime.objects.filter(started_at__gte=a, started_at__lt=b).count())]


def store():
    """The Radiology store: on hand, reorder rules (below minimum first), open requisitions, and what the Central Store
    can send. Stock comes in only through Central Inventory requisitions."""
    from apps.inventory.models import ReorderRule, Requisition, StockBalance
    on = {r['batch__medicine_id']: r for r in (StockBalance.objects.filter(location__code=RAD_STORE, quantity__gt=0)
          .values('batch__medicine_id', 'batch__medicine__item_code', 'batch__medicine__name', 'batch__medicine__unit_of_measure').annotate(q=Sum('quantity')))}
    rules = []
    for r in ReorderRule.objects.filter(location__code=RAD_STORE, is_active=True).select_related('item'):
        q = on.get(r.item_id, {}).get('q', 0)
        rules.append({'itemId': str(r.item_id), 'code': r.item.item_code, 'name': r.item.name, 'onHand': q, 'min': r.min_quantity, 'max': r.max_quantity,
                      'below': q <= r.min_quantity, 'suggest': max(0, r.max_quantity - q)})
    rules.sort(key=lambda x: (not x['below'], x['name']))
    reqs = [{'id': str(q.id), 'number': q.requisition_number, 'status': q.status, 'statusLabel': q.get_status_display(), 'value': str(q.estimated_value),
             'reason': q.reason, 'requestedAt': q.requested_at.isoformat(),
             'lines': [{'name': ln.item.name, 'qty': ln.quantity} for ln in q.lines.all()]}
            for q in Requisition.objects.filter(to_location__code=RAD_STORE).prefetch_related('lines__item').order_by('-requested_at')[:30]]
    central = [{'itemId': str(r['batch__medicine_id']), 'code': r['batch__medicine__item_code'], 'name': r['batch__medicine__name'],
                'unit': r['batch__medicine__unit_of_measure'], 'available': r['q']}
               for r in (StockBalance.objects.filter(location__code=CENTRAL, quantity__gt=0, batch__is_quarantined=False, batch__medicine__is_narcotic=False)
                         .values('batch__medicine_id', 'batch__medicine__item_code', 'batch__medicine__name', 'batch__medicine__unit_of_measure')
                         .annotate(q=Sum('quantity')).order_by('batch__medicine__name'))]
    return {'onHand': [{'itemId': str(k), 'code': v['batch__medicine__item_code'], 'name': v['batch__medicine__name'], 'unit': v['batch__medicine__unit_of_measure'],
                        'onHand': v['q']} for k, v in on.items()],
            'rules': rules, 'requisitions': reqs, 'central': central, 'from': CENTRAL, 'to': RAD_STORE}
