"""Radiology Admin (phase 1): the study catalogue, the machines and their licences, settings, and the alerts that
follow from them. Every change is audited (entity "RadiologyAdmin"). Expired licences only warn (decided 29 Oct 2026):
the software records the hospital's rules; it does not stop a machine.

Prices: a study's price goes to Billing's tariff master when the study is created (billing/signals.py). After that
Billing is the price authority, so the catalogue refuses a price change and points to Billing."""
import datetime
import re
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.documents.services import max_bytes
from .models import Machine, MachineStatus, Modality, RadiologySettings, Study

# ionising radiation: AERB licence needed (X-ray, CT); ultrasound: PC-PNDT registration
AERB_MODALITIES = {'XR', 'CT'}
CODE = re.compile(r'^[A-Z0-9][A-Z0-9-]{1,29}$')


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _audit(actor, area, text, entity_id, **details):
    AuditLog.objects.create(action=f'RADIOLOGY_{area}', entity_name='RadiologyAdmin', entity_id=str(entity_id),
                            performed_by=actor, details={'text': text, 'department': 'RADIOLOGY', **details})


def _date(v, label):
    if v in (None, ''):
        return None
    try:
        return datetime.date.fromisoformat(str(v)[:10])
    except ValueError:
        raise ValueError(f'{label}: use a date like 2027-03-31.')


def _text(d, key, limit, required=False, label=None):
    v = str(d.get(key) or '').strip()
    if required and not v:
        raise ValueError(f'{label or key} is required.')
    return v[:limit]


def _int(v, label, lo, hi):
    try:
        n = int(v)
    except (TypeError, ValueError):
        raise ValueError(f'{label} must be a whole number.')
    if not lo <= n <= hi:
        raise ValueError(f'{label} must be between {lo} and {hi}.')
    return n


# ---------------------------------------------------------------- reading

def study_dict(s, tariffs):
    t = tariffs.get(s.code)
    return {'id': str(s.id), 'code': s.code, 'name': s.name, 'modality': s.modality_id, 'bodyPart': s.body_part,
            'contrast': s.contrast, 'pndt': s.pndt, 'preparation': s.preparation, 'durationMinutes': s.duration_minutes,
            'tatHours': s.tat_hours, 'price': str(t.base_price if t else s.price), 'priceSource': 'BILLING' if t else 'CATALOGUE',
            'active': s.is_active}


def machine_dict(m, today, warn):
    return {'id': str(m.id), 'code': m.code, 'name': m.name, 'modality': m.modality_id,
            'room': {'id': str(m.room_id), 'number': m.room.room_number} if m.room_id else None,
            'make': m.make, 'model': m.model, 'serialNo': m.serial_no,
            'aerbLicenceNo': m.aerb_licence_no, 'aerbLicenceExpiry': m.aerb_licence_expiry.isoformat() if m.aerb_licence_expiry else None,
            'pndtRegistrationNo': m.pndt_registration_no,
            'pndtRegistrationExpiry': m.pndt_registration_expiry.isoformat() if m.pndt_registration_expiry else None,
            'qaDue': m.qa_due.isoformat() if m.qa_due else None, 'maintenanceDue': m.maintenance_due.isoformat() if m.maintenance_due else None,
            'status': m.status, 'statusNote': m.status_note, 'alerts': machine_alerts(m, today, warn)}


def _due(label, d, today, warn, missing=None):
    if not d:
        return [{'tone': 'red', 'text': missing}] if missing else []
    if d < today:
        return [{'tone': 'red', 'text': f'{label} expired on {d.isoformat()}'}]
    if (d - today).days <= warn:
        return [{'tone': 'amber', 'text': f'{label} due on {d.isoformat()} ({(d - today).days} days)'}]
    return []


def machine_alerts(m, today, warn):
    if m.status == MachineStatus.RETIRED:
        return []
    out = []
    if m.modality_id in AERB_MODALITIES:
        if not m.aerb_licence_no:
            out.append({'tone': 'red', 'text': 'No AERB licence recorded'})
        out += _due('AERB licence', m.aerb_licence_expiry, today, warn, None if not m.aerb_licence_no else 'AERB licence expiry not recorded')
    if m.modality.pndt:
        if not m.pndt_registration_no:
            out.append({'tone': 'red', 'text': 'No PC-PNDT registration recorded'})
        out += _due('PC-PNDT registration', m.pndt_registration_expiry, today, warn,
                    None if not m.pndt_registration_no else 'PC-PNDT registration expiry not recorded')
    out += _due('Quality assurance', m.qa_due, today, warn)
    out += _due('Maintenance', m.maintenance_due, today, warn)
    if m.status == MachineStatus.DOWN:
        out.append({'tone': 'amber', 'text': f'Down{": " + m.status_note if m.status_note else ""}'})
    return out


def staff():
    from apps.organization.departments_admin import staff_of
    return staff_of('RADIOLOGY')


def credential_alerts(people, today, warn):
    from apps.organization.models import StaffCredential
    out = []
    for c in StaffCredential.objects.filter(user__in=people, is_active=True, expires_on__isnull=False).select_related('user'):
        days = (c.expires_on - today).days
        if days <= warn:
            out.append({'tone': 'red' if days < 0 else 'amber', 'staff': _name(c.user), 'kind': c.kind,
                        'text': f'{c.kind} of {_name(c.user)} {"expired" if days < 0 else "expires"} on {c.expires_on.isoformat()}'})
    return out


def state():
    from apps.billing.models import TariffMaster
    from apps.organization.models import Room
    today, cfg = timezone.localdate(), RadiologySettings.get()
    warn = cfg.warn_days
    studies = list(Study.objects.select_related('modality'))
    tariffs = {t.code: t for t in TariffMaster.objects.filter(code__in=[s.code for s in studies])}
    machines = list(Machine.objects.select_related('modality', 'room'))
    people = staff()
    machine_rows = [machine_dict(m, today, warn) for m in machines]
    alerts = [{**a, 'machine': r['code'], 'machineId': r['id']} for r in machine_rows for a in r['alerts']]
    creds = credential_alerts(people, today, warn)
    live_radiation = [m for m in machines if m.modality_id in AERB_MODALITIES and m.status != MachineStatus.RETIRED]
    if live_radiation and not cfg.rso_id:
        alerts.insert(0, {'tone': 'amber', 'text': 'No Radiation Safety Officer (RSO) designated', 'machine': None, 'machineId': None})
    role_label = dict(RoleType.choices)
    return {
        'today': today.isoformat(),
        'modalities': [{'code': x.code, 'name': x.name, 'pndt': x.pndt, 'active': x.is_active,
                        'studies': sum(1 for s in studies if s.modality_id == x.code and s.is_active),
                        'machines': sum(1 for m in machines if m.modality_id == x.code and m.status != MachineStatus.RETIRED),
                        'inService': sum(1 for m in machines if m.modality_id == x.code and m.status == MachineStatus.IN_SERVICE)}
                       for x in Modality.objects.all()],
        'studies': [study_dict(s, tariffs) for s in studies],
        'machines': machine_rows,
        'alerts': alerts,
        'credentialAlerts': creds,
        'staff': [{'id': str(u.id), 'name': _name(u), 'role': u.role, 'roleLabel': role_label.get(u.role, u.role), 'email': u.email}
                  for u in people],
        'rooms': [{'id': str(r.id), 'number': r.room_number, 'type': r.room_type}
                  for r in Room.objects.filter(is_operational=True).order_by('room_number')],
        'settings': {'rso': {'id': str(cfg.rso_id), 'name': _name(cfg.rso)} if cfg.rso_id else None, 'warnDays': warn, 'criticalAckMinutes': cfg.critical_ack_minutes,
                     'uploadMaxMb': max_bytes() // (1024 * 1024)},
    }


# ---------------------------------------------------------------- changing

@transaction.atomic
def save_study(actor, d, study_id=None):
    s = Study.objects.select_for_update().get(id=study_id) if study_id else Study()
    code = _text(d, 'code', 30, True, 'Code').upper()
    if not CODE.match(code):
        raise ValueError('Code: capital letters, digits and dashes only (e.g. CT-HEAD-P).')
    if Study.objects.filter(code__iexact=code).exclude(id=s.id).exists():
        raise ValueError(f'A study with code {code} already exists.')
    from apps.billing.models import TariffMaster
    if not study_id and TariffMaster.objects.filter(code__iexact=code).exists():
        raise ValueError(f'Billing already has a tariff with code {code}; choose another code.')
    if study_id and code != s.code:
        raise ValueError('The code cannot change once Billing has the study (it is the tariff code).')
    name = _text(d, 'name', 150, True, 'Name')
    if Study.objects.filter(name__iexact=name, modality_id=d.get('modality')).exclude(id=s.id).exists():
        raise ValueError(f'{name} is already in the catalogue for this modality.')
    try:
        modality = Modality.objects.get(code=d.get('modality'), is_active=True)
    except Modality.DoesNotExist:
        raise ValueError('Choose the modality.')
    pndt = bool(d.get('pndt'))
    if pndt and not modality.pndt:
        raise ValueError('Only ultrasound studies fall under PC-PNDT.')
    try:
        price = Decimal(str(d.get('price', s.price if study_id else '')))
    except InvalidOperation:
        raise ValueError('Price must be a number.')
    if price < 0:
        raise ValueError('Price cannot be negative.')
    if study_id and price != s.price and 'price' in d:
        tariff = TariffMaster.objects.filter(code=s.code).first()
        if tariff and price != tariff.base_price:
            raise ValueError('Billing owns this price now: ask Billing to change the tariff.')
    before = {} if not study_id else study_dict(s, {})
    s.code, s.name, s.modality, s.pndt = code, name, modality, pndt
    s.body_part = _text(d, 'bodyPart', 80)
    s.contrast = bool(d.get('contrast'))
    s.preparation = _text(d, 'preparation', 2000)
    s.duration_minutes = _int(d.get('durationMinutes', 15), 'Duration', 1, 480)
    s.tat_hours = _int(d.get('tatHours', 24), 'Turnaround target', 1, 720)
    s.is_active = bool(d.get('active', True))
    if not study_id:
        s.price = price
    s.save()
    _audit(actor, 'STUDY_SAVED' if study_id else 'STUDY_ADDED', f'{"Changed" if study_id else "Added"} study {code} {name}', s.id,
           before=before, after=study_dict(s, {}))
    return s


MACHINE_FIELDS = (('make', 80), ('model', 80), ('aerbLicenceNo', 80), ('pndtRegistrationNo', 80), ('statusNote', 255))
ATTR = {'aerbLicenceNo': 'aerb_licence_no', 'pndtRegistrationNo': 'pndt_registration_no', 'statusNote': 'status_note',
        'aerbLicenceExpiry': 'aerb_licence_expiry', 'pndtRegistrationExpiry': 'pndt_registration_expiry',
        'qaDue': 'qa_due', 'maintenanceDue': 'maintenance_due'}


@transaction.atomic
def save_machine(actor, d, machine_id=None):
    from apps.organization.models import Room
    m = Machine.objects.select_for_update().get(id=machine_id) if machine_id else Machine()
    code = _text(d, 'code', 30, True, 'Code').upper()
    if not CODE.match(code):
        raise ValueError('Code: capital letters, digits and dashes only (e.g. CT-01).')
    if Machine.objects.filter(code__iexact=code).exclude(id=m.id).exists():
        raise ValueError(f'A machine with code {code} already exists.')
    serial = _text(d, 'serialNo', 80, True, 'Serial number')
    if Machine.objects.filter(serial_no__iexact=serial).exclude(id=m.id).exists():
        raise ValueError(f'Serial number {serial} is already registered to another machine.')
    try:
        modality = Modality.objects.get(code=d.get('modality'), is_active=True)
    except Modality.DoesNotExist:
        raise ValueError('Choose the modality.')
    room = None
    if d.get('roomId'):
        room = Room.objects.filter(id=d['roomId']).first()
        if not room:
            raise ValueError('That room does not exist on the campus.')
    status = d.get('status') or MachineStatus.IN_SERVICE
    if status not in MachineStatus.values:
        raise ValueError('Unknown status.')
    if status == MachineStatus.DOWN and not str(d.get('statusNote') or '').strip():
        raise ValueError('Say why the machine is down.')
    before = {} if not machine_id else machine_dict(m, timezone.localdate(), 0)
    m.code, m.name, m.modality, m.room, m.serial_no, m.status = code, _text(d, 'name', 120, True, 'Name'), modality, room, serial, status
    for key, limit in MACHINE_FIELDS:
        setattr(m, ATTR.get(key, key), _text(d, key, limit))
    for key, label in (('aerbLicenceExpiry', 'AERB licence expiry'), ('pndtRegistrationExpiry', 'PC-PNDT registration expiry'),
                       ('qaDue', 'QA due'), ('maintenanceDue', 'Maintenance due')):
        setattr(m, ATTR[key], _date(d.get(key), label))
    m.save()
    m = Machine.objects.select_related('modality', 'room').get(id=m.id)
    after = machine_dict(m, timezone.localdate(), 0)
    _audit(actor, 'MACHINE_SAVED' if machine_id else 'MACHINE_ADDED', f'{"Changed" if machine_id else "Added"} machine {code} {m.name}', m.id,
           before=before, after={k: v for k, v in after.items() if k != 'alerts'})
    return m


@transaction.atomic
def save_settings(actor, d):
    cfg = RadiologySettings.objects.select_for_update().get_or_create(pk=1)[0]
    before = {'rso': str(cfg.rso_id) if cfg.rso_id else None, 'warnDays': cfg.warn_days}
    if 'rsoId' in d:
        if d['rsoId']:
            u = User.objects.filter(id=d['rsoId'], is_active=True).first()
            if not u or u not in staff():
                raise ValueError('The RSO must be a member of Radiology staff.')
            cfg.rso = u
        else:
            cfg.rso = None
    if 'warnDays' in d:
        cfg.warn_days = _int(d['warnDays'], 'Warning window', 1, 180)
    if 'criticalAckMinutes' in d:
        cfg.critical_ack_minutes = _int(d['criticalAckMinutes'], 'Critical finding read-back window', 5, 240)
    cfg.updated_by = actor
    cfg.save()
    _audit(actor, 'SETTINGS_SAVED', 'Changed Radiology settings', 'settings', before=before,
           after={'rso': str(cfg.rso_id) if cfg.rso_id else None, 'warnDays': cfg.warn_days})
    return cfg


def history(limit=200):
    rows = AuditLog.objects.filter(action__startswith='RADIOLOGY_').select_related('performed_by').order_by('-created_at')[:limit]
    return [{'id': str(r.id), 'action': r.action, 'text': (r.details or {}).get('text', r.action), 'by': _name(r.performed_by),
             'at': r.created_at.isoformat()} for r in rows]
