"""Radiology phase 4: scan execution by the technologist (radiologist for ultrasound).

Start → (exposures, repeats with reasons) → complete (contrast, dose, consumables) → the radiologist's worklist.
Safeguards: the operator re-confirms the patient (UHID and date of birth) at the machine, and a mismatch is refused and
audited; only an authorised operator may start (ultrasound by a radiologist, obstetric ultrasound by a PC-PNDT-
authorised one); the machine must be in service, of the right modality and not already scanning; safety must still be
cleared. Consumables are taken from the Radiology store once, when the scan completes; a retry never takes them again.
Machine output (PDF, dose report, key images) is uploaded on the order. A machine PDF is never the report."""
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog
from .models import Machine, MachineDowntime, MachineStatus, OrderStatus, RadiologyOrder, Scan, ScanStatus
from .permissions import ADMINS, STAFF, role

RAD_STORE = 'RAD-STORE'
OPERATORS = {RoleType.RADIOGRAPHER, RoleType.RADIOLOGIST}
REACTIONS = ('NONE', 'MILD', 'MODERATE', 'SEVERE')


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _audit(actor, action, order, **details):
    AuditLog.objects.create(action=f'RADIOLOGY_{action}', entity_name='RadiologyOrder', entity_id=str(order.id), performed_by=actor,
                            details={'department': 'RADIOLOGY', 'accession': order.accession_number, 'patient': order.patient.uhid, **details})


def _reason(text, what='the reason'):
    text = (text or '').strip()
    if len(text) < 5:
        raise ValueError(f'Give {what} (at least 5 characters).')
    return text


def _dec(v, label, hi):
    if v in (None, ''):
        return None
    try:
        d = Decimal(str(v))
    except InvalidOperation:
        raise ValueError(f'{label} must be a number.')
    if d < 0 or d > hi:
        raise ValueError(f'{label} must be between 0 and {hi}.')
    return d


def check_operator(user, order):
    r = role(user)
    if r not in OPERATORS:
        raise PermissionError('Only a radiographer or a radiologist performs scans.')
    if order.study.modality_id == 'US' and r != RoleType.RADIOLOGIST:
        raise PermissionError('Ultrasound is performed by a radiologist.')
    if order.study.pndt:
        from .safety import is_pndt_authorised
        if not is_pndt_authorised(user):
            raise PermissionError('Obstetric ultrasound needs a PC-PNDT-authorised sonologist.')


def _active(order):
    return order.scans.filter(status=ScanStatus.IN_PROGRESS).select_related('machine').first()


def start(actor, order_id, machine_id, uhid, dob):
    # the identity check is recorded even when the start is refused, so it runs outside the start's transaction
    o = RadiologyOrder.objects.select_related('patient', 'study__modality').get(id=order_id)
    check_operator(actor, o)
    p = o.patient
    typed_uhid, typed_dob = str(uhid or '').strip().upper(), str(dob or '').strip()[:10]
    if typed_uhid != p.uhid.upper() or typed_dob != str(p.date_of_birth)[:10]:
        _audit(actor, 'WRONG_PATIENT_BLOCKED', o, typed_uhid=typed_uhid, typed_dob=typed_dob)
        raise ValueError('The patient on the machine does not match this order (UHID or date of birth). Stop and re-identify the patient.')
    return _start(actor, order_id, machine_id, typed_uhid, typed_dob)


@transaction.atomic
def _start(actor, order_id, machine_id, typed_uhid, typed_dob):
    from .safety import is_cleared
    o = RadiologyOrder.objects.select_for_update().select_related('patient', 'study__modality').get(id=order_id)
    if o.status != OrderStatus.ARRIVED:
        raise ValueError('The patient must be checked in first.' if o.status in (OrderStatus.ORDERED, OrderStatus.SCHEDULED, OrderStatus.QUEUED)
                         else f'This order is {o.get_status_display().lower()}.')
    if not is_cleared(o):
        raise ValueError('Safety checks are no longer cleared for this order.')
    m = Machine.objects.select_for_update().filter(id=machine_id).first()
    if not m or m.modality_id != o.study.modality_id:
        raise ValueError(f'Choose a {o.study.modality.name} machine.')
    if m.status != MachineStatus.IN_SERVICE:
        raise ValueError(f'{m.code} is {m.get_status_display().lower()}.')
    if Scan.objects.filter(machine=m, status=ScanStatus.IN_PROGRESS).exists():
        raise ValueError(f'{m.code} is already scanning another patient.')
    s = Scan.objects.create(order=o, machine=m, operator=actor, id_check={'uhid': typed_uhid, 'dob': typed_dob, 'at': timezone.now().isoformat()})
    o.status = OrderStatus.SCANNING
    o.save(update_fields=['status'])
    _audit(actor, 'SCAN_STARTED', o, machine=m.code, scan=str(s.id))
    return s


def _lock_active(actor, order_id):
    o = RadiologyOrder.objects.select_for_update().select_related('patient', 'study').get(id=order_id)
    s = Scan.objects.select_for_update().filter(order=o, status=ScanStatus.IN_PROGRESS).select_related('machine').first()
    if not s:
        raise ValueError('No scan is in progress for this order.')
    if s.operator_id != actor.id and role(actor) not in ADMINS | {RoleType.RADIOLOGIST}:
        raise PermissionError(f'This scan is being performed by {_name(s.operator)}.')
    return o, s


@transaction.atomic
def exposure(actor, order_id, repeat_reason=''):
    """One more exposure / sequence. After the first, each one is a repeat and needs its reason."""
    o, s = _lock_active(actor, order_id)
    if s.exposures >= 1:
        reason = _reason(repeat_reason, 'why it is repeated (e.g. patient moved, positioning)')
        s.repeats = [*s.repeats, {'reason': reason[:255], 'by': _name(actor), 'at': timezone.now().isoformat()}]
    s.exposures += 1
    s.save(update_fields=['exposures', 'repeats'])
    _audit(actor, 'SCAN_REPEAT' if s.exposures > 1 else 'SCAN_EXPOSURE', o, exposures=s.exposures, reason=repeat_reason or None)
    return s


@transaction.atomic
def complete(actor, order_id, d):
    from apps.inventory import labstock
    from apps.inventory.models import PharmacyMedicine
    o, s = _lock_active(actor, order_id)
    if s.exposures < 1 and o.study.modality_id != 'US':
        raise ValueError('Record at least one exposure / sequence before completing.')
    if o.study.contrast:
        agent = str(d.get('contrastAgent') or '').strip()
        vol = _dec(d.get('contrastVolumeMl'), 'Contrast volume', 500)
        if not agent or not vol:
            raise ValueError('Record the contrast agent and the volume given.')
        reaction = str(d.get('contrastReaction') or '').strip().upper()
        if not reaction:
            raise ValueError('Record whether the patient had a contrast reaction (none, mild, moderate or severe).')
        if reaction not in REACTIONS:
            raise ValueError('Contrast reaction must be NONE, MILD, MODERATE or SEVERE.')
        s.contrast_agent, s.contrast_volume_ml, s.contrast_lot, s.contrast_reaction = agent[:80], vol, str(d.get('contrastLot') or '').strip()[:60], reaction
    if o.study.modality_id == 'CT':
        s.dlp_mgy_cm = _dec(d.get('dlpMgyCm'), 'DLP', 100000)
        s.ctdi_vol_mgy = _dec(d.get('ctdiVolMgy'), 'CTDIvol', 10000)
        if s.dlp_mgy_cm is None:
            raise ValueError('Record the DLP from the dose report.')
    if o.study.modality_id == 'XR':
        s.dap = _dec(d.get('dap'), 'DAP', 100000)
        fl = d.get('fluoroSeconds')
        s.fluoro_seconds = int(fl) if fl not in (None, '') else None
    s.notes = str(d.get('notes') or '').strip()[:2000]
    # consumables: once, from the Radiology store (earliest-expiring batches first)
    used = []
    for i, c in enumerate(d.get('consumables') or []):
        item = PharmacyMedicine.all_items.filter(id=c.get('itemId')).first()
        if not item:
            raise ValueError(f'Consumable {i + 1}: unknown item.')
        try:
            qty = int(c.get('qty'))
        except (TypeError, ValueError):
            raise ValueError(f'Consumable {i + 1}: give a whole quantity.')
        moves = labstock.record_use(actor, item.id, qty, f'{o.accession_number} {o.study.name}', location_code=RAD_STORE)
        used.append({'itemId': str(item.id), 'code': item.item_code, 'name': item.name, 'qty': qty, 'moves': [str(m.id) for m in moves]})
    s.consumables, s.consumables_posted_at = used, timezone.now() if used else None
    s.status, s.ended_at = ScanStatus.COMPLETED, timezone.now()
    s.save()
    o.status = OrderStatus.SCANNED
    o.save(update_fields=['status'])
    _audit(actor, 'SCAN_COMPLETED', o, scan=str(s.id), machine=s.machine.code, exposures=s.exposures, repeats=len(s.repeats),
           dlp=str(s.dlp_mgy_cm) if s.dlp_mgy_cm is not None else None, contrast=s.contrast_agent or None,
           reaction=s.contrast_reaction or None, consumables=[{'code': u['code'], 'qty': u['qty']} for u in used])
    if s.contrast_reaction in ('MODERATE', 'SEVERE'):
        _audit(actor, 'CONTRAST_REACTION', o, reaction=s.contrast_reaction, scan=str(s.id))
    return s


@transaction.atomic
def abandon(actor, order_id, reason):
    """The scan cannot go on (patient unwell, machine fault…): the attempt stays on record; the patient is back in the queue."""
    o, s = _lock_active(actor, order_id)
    s.status, s.ended_at, s.abandon_reason = ScanStatus.ABANDONED, timezone.now(), _reason(reason)[:255]
    s.save(update_fields=['status', 'ended_at', 'abandon_reason'])
    o.status = OrderStatus.ARRIVED
    o.save(update_fields=['status'])
    _audit(actor, 'SCAN_ABANDONED', o, scan=str(s.id), reason=s.abandon_reason, exposures=s.exposures)
    return s


def scan_dict(s):
    return {'id': str(s.id), 'status': s.status, 'machine': s.machine.code, 'machineId': str(s.machine_id), 'operator': _name(s.operator),
            'startedAt': s.started_at.isoformat(), 'endedAt': s.ended_at.isoformat() if s.ended_at else None, 'exposures': s.exposures,
            'repeats': s.repeats, 'contrast': {'agent': s.contrast_agent, 'volumeMl': str(s.contrast_volume_ml) if s.contrast_volume_ml is not None else None,
                                               'lot': s.contrast_lot, 'reaction': s.contrast_reaction} if s.contrast_agent else None,
            'dose': {'ctdiVolMgy': str(s.ctdi_vol_mgy) if s.ctdi_vol_mgy is not None else None, 'dlpMgyCm': str(s.dlp_mgy_cm) if s.dlp_mgy_cm is not None else None,
                     'dap': str(s.dap) if s.dap is not None else None, 'fluoroSeconds': s.fluoro_seconds},
            'consumables': s.consumables, 'notes': s.notes, 'abandonReason': s.abandon_reason}


def scans_of(order):
    return [scan_dict(s) for s in order.scans.select_related('machine', 'operator')]


def store_stock():
    """What the Radiology store holds now, for the consumables picker."""
    from django.db.models import Sum
    from apps.inventory.models import StockBalance
    rows = (StockBalance.objects.filter(location__code=RAD_STORE, quantity__gt=0, batch__is_quarantined=False)
            .values('batch__medicine_id', 'batch__medicine__item_code', 'batch__medicine__name', 'batch__medicine__unit_of_measure')
            .annotate(q=Sum('quantity')).order_by('batch__medicine__name'))
    return [{'itemId': str(r['batch__medicine_id']), 'code': r['batch__medicine__item_code'], 'name': r['batch__medicine__name'],
             'unit': r['batch__medicine__unit_of_measure'], 'onHand': r['q']} for r in rows]


def technologist_worklist(day=None):
    """Checked-in, scanning and today's scanned orders, STAT first."""
    from .orders import worklist
    w = worklist(day, include_open=False)
    rows = [r for r in w['orders'] if r['status'] in (OrderStatus.ARRIVED, OrderStatus.SCANNING, OrderStatus.SCANNED)]
    return {'date': w['date'], 'orders': rows}


# ---------------------------------------------------------------- downtime

@transaction.atomic
def report_downtime(actor, machine_id, reason):
    if role(actor) not in STAFF:
        raise PermissionError('Only Radiology staff report downtime.')
    m = Machine.objects.select_for_update().get(id=machine_id)
    if MachineDowntime.objects.filter(machine=m, ended_at__isnull=True).exists():
        raise ValueError(f'{m.code} already has open downtime.')
    if Scan.objects.filter(machine=m, status=ScanStatus.IN_PROGRESS).exists():
        raise ValueError(f'{m.code} is scanning: complete or abandon the scan first.')
    dt = MachineDowntime.objects.create(machine=m, started_at=timezone.now(), reason=_reason(reason)[:255], reported_by=actor)
    m.status, m.status_note = MachineStatus.DOWN, dt.reason
    m.save(update_fields=['status', 'status_note', 'updated_at'])
    AuditLog.objects.create(action='RADIOLOGY_DOWNTIME_STARTED', entity_name='Machine', entity_id=str(m.id), performed_by=actor,
                            details={'department': 'RADIOLOGY', 'machine': m.code, 'reason': dt.reason})
    return dt


@transaction.atomic
def close_downtime(actor, machine_id, resolution):
    if role(actor) not in STAFF:
        raise PermissionError('Only Radiology staff close downtime.')
    m = Machine.objects.select_for_update().get(id=machine_id)
    dt = MachineDowntime.objects.select_for_update().filter(machine=m, ended_at__isnull=True).first()
    if not dt:
        raise ValueError(f'{m.code} has no open downtime.')
    dt.ended_at, dt.closed_by, dt.resolution = timezone.now(), actor, _reason(resolution, 'what fixed it')[:255]
    dt.save(update_fields=['ended_at', 'closed_by', 'resolution'])
    m.status, m.status_note = MachineStatus.IN_SERVICE, ''
    m.save(update_fields=['status', 'status_note', 'updated_at'])
    AuditLog.objects.create(action='RADIOLOGY_DOWNTIME_ENDED', entity_name='Machine', entity_id=str(m.id), performed_by=actor,
                            details={'department': 'RADIOLOGY', 'machine': m.code, 'resolution': dt.resolution,
                                     'minutes': int((dt.ended_at - dt.started_at).total_seconds() // 60)})
    return dt


def downtime_log(machine_id=None):
    qs = MachineDowntime.objects.select_related('machine', 'reported_by', 'closed_by')
    if machine_id:
        qs = qs.filter(machine_id=machine_id)
    return [{'id': str(d.id), 'machine': d.machine.code, 'startedAt': d.started_at.isoformat(), 'endedAt': d.ended_at.isoformat() if d.ended_at else None,
             'reason': d.reason, 'resolution': d.resolution, 'reportedBy': _name(d.reported_by), 'closedBy': _name(d.closed_by),
             'minutes': int(((d.ended_at or timezone.now()) - d.started_at).total_seconds() // 60)} for d in qs[:200]]
