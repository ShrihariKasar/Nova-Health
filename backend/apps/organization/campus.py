"""Hospital Admin · Campus structure on the server (hospital-admin plan, phase 7).

Buildings → floors → wards and rooms, and where each bed is. Physical structure only. Inpatient operations wait for
the IPD department (built later): admitting a patient to a bed, ward nursing rosters, bed cleaning rounds and bed
tariffs are not set here. Bed status keeps working through the existing bed endpoints.
A Hospital Admin edits it; anything with something active inside cannot be deactivated; every change is audited.
"""
import re

from django.db import transaction
from django.db.models import Count, Q

from .models import Bed, BedStatus, Building, Department, Floor, Room, Ward

BUILDING_TYPES = ['Main Clinical Hospital Tower', 'Emergency & Trauma Center', 'Diagnostic & Oncology Pavilion',
                  'Surgical & Inpatient Block', 'Administration & Ambulatory Pavilion', 'Other']
WARD_TYPES = [
    'General Ward', 'Semi-Private (Twin Sharing)', 'Deluxe Suite', 'VIP Suite Ward',
    'High Dependency Unit (HDU)', 'Intensive Care Unit (ICU)', 'Medical ICU (MICU)',
    'Surgical ICU (SICU)', 'Coronary Care Unit (CCU)', 'Neonatal ICU (NICU)',
    'Pediatric ICU (PICU)', 'Negative Pressure Isolation', 'Positive Pressure Isolation',
    'Daycare / Short-Stay', 'ICU Ward', 'NICU Ward', 'Pediatric Ward', 'Male Ward',
    'Female Ward', 'Maternity Ward', 'Isolation Ward', 'Day Care'
]
ROOM_TYPES = ['Consultation Room', 'Procedure Room', 'Doctor Chamber', 'Private Inpatient Room', 'OT Suite', 'Daycare Unit',
              'Store', 'Office', 'Other']
NOC = ['APPROVED', 'RENEWAL_DUE', 'INSPECTION_PENDING']
# Bed types (the bill prices each from Billing's tariff, BED_TYPE_TARIFF) and the bed a ward of each type normally has
BED_TYPES = ['STANDARD', 'SEMI_PRIVATE', 'DELUXE_SUITE', 'ICU', 'ICU_VENTILATOR', 'HDU_MONITORED', 'INCUBATOR_WARMER',
             'ISOLATION_BARRIER', 'DAYCARE_CHAIR', 'VIP_SUITE', 'CCU', 'PICU']
WARD_BED_TYPE = {
    'Semi-Private (Twin Sharing)': 'SEMI_PRIVATE', 'Deluxe Suite': 'DELUXE_SUITE', 'VIP Suite Ward': 'VIP_SUITE',
    'High Dependency Unit (HDU)': 'HDU_MONITORED', 'Intensive Care Unit (ICU)': 'ICU_VENTILATOR', 'Medical ICU (MICU)': 'ICU_VENTILATOR',
    'Surgical ICU (SICU)': 'ICU_VENTILATOR', 'Coronary Care Unit (CCU)': 'CCU', 'Pediatric ICU (PICU)': 'PICU',
    'ICU Ward': 'ICU_VENTILATOR', 'Neonatal ICU (NICU)': 'INCUBATOR_WARMER', 'NICU Ward': 'INCUBATOR_WARMER',
    'Negative Pressure Isolation': 'ISOLATION_BARRIER', 'Positive Pressure Isolation': 'ISOLATION_BARRIER', 'Isolation Ward': 'ISOLATION_BARRIER',
    'Daycare / Short-Stay': 'DAYCARE_CHAIR', 'Day Care': 'DAYCARE_CHAIR',
}
WAITS_FOR_IPD = ['Admitting a patient to a bed', 'Ward nursing roster and nursing station work', 'Bed cleaning rounds',
                 'Bed tariffs', 'Bed board with patient names']


def _audit(action, obj, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name=type(obj).__name__, entity_id=str(obj.id), performed_by=actor, details=details)


def _check(actor):
    from apps.accounts.models import RoleType
    if not (actor and (actor.is_superuser or actor.role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN))):
        raise PermissionError('Only a Hospital Admin changes the campus structure.')


def _code(v, what, size=20):
    c = re.sub(r'\s+', '-', (v or '').strip().upper())
    if not c or not re.fullmatch(r'[A-Z0-9][A-Z0-9_\-]*', c) or len(c) > size:
        raise ValueError(f'{what}: letters, digits, "-" or "_" (up to {size}).')
    return c


def _text(v, what, minimum=2, size=120):
    t = (v or '').strip()
    if len(t) < minimum:
        raise ValueError(f'Give the {what}.')
    return t[:size]


def _int(v, what, low=0, high=10000):
    try:
        n = int(v)
    except (TypeError, ValueError):
        raise ValueError(f'{what} is a whole number.')
    if not low <= n <= high:
        raise ValueError(f'{what} is between {low} and {high}.')
    return n


def _choice(v, options, what):
    if v not in options:
        raise ValueError(f'{what} is one of: {", ".join(options)}.')
    return v


# ---------------------------------------------------------------- reading


def _bed_counts(qs):
    c = {r['status']: r['n'] for r in qs.values('status').annotate(n=Count('id'))}
    return {
        'total': sum(c.values()),
        'available': c.get(BedStatus.AVAILABLE, 0),
        'occupied': c.get(BedStatus.OCCUPIED, 0),
        'reserved': c.get(BedStatus.RESERVED, 0),
        'dirty_cleaning': c.get(BedStatus.DIRTY_CLEANING, 0),
        'maintenance': c.get(BedStatus.MAINTENANCE, 0)
    }


def _room(r):
    return {'id': str(r.id), 'number': r.room_number, 'type': r.room_type, 'capacity': r.max_occupancy, 'operational': r.is_operational,
            'department': r.department.code if r.department_id else None, 'department_name': r.department.name if r.department_id else None,
            'ward_id': str(r.ward_id) if r.ward_id else None, 'beds': _bed_counts(r.beds.all())}


def _ward(w):
    beds = Bed.objects.filter(Q(ward=w) | Q(room__ward=w))
    return {
        'id': str(w.id), 'code': w.code, 'name': w.name, 'type': w.ward_type, 'active': w.is_active,
        'planned_beds': w.planned_beds,
        'gender_allocation': getattr(w, 'gender_allocation', 'ALL'),
        'nurse_in_charge': getattr(w, 'nurse_in_charge', ''),
        'nurse_ratio': getattr(w, 'nurse_ratio', '1:5'),
        'acuity_level': getattr(w, 'acuity_level', 'STANDARD'),
        'department': w.department.code if w.department_id else None, 'department_name': w.department.name if w.department_id else None,
        'beds': _bed_counts(beds), 'bed_numbers': list(beds.order_by('bed_number').values_list('bed_number', flat=True)[:200]),
        'rooms': [_room(r) for r in w.rooms.select_related('department').order_by('room_number')]
    }


def _counts(statuses):
    """_bed_counts for beds already in memory (same keys, same order)."""
    c = {}
    for st in statuses:
        c[st] = c.get(st, 0) + 1
    return {'total': len(statuses), 'available': c.get(BedStatus.AVAILABLE, 0), 'occupied': c.get(BedStatus.OCCUPIED, 0),
            'reserved': c.get(BedStatus.RESERVED, 0), 'dirty_cleaning': c.get(BedStatus.DIRTY_CLEANING, 0),
            'maintenance': c.get(BedStatus.MAINTENANCE, 0)}


def tree():
    """The whole campus, loaded once (buildings, floors, wards, rooms, beds: one query each) and counted in memory.
    Same output as building it item by item, which ran several queries per building, floor, ward and room."""
    buildings = list(Building.objects.order_by('code'))
    floors = list(Floor.objects.order_by('level'))
    wards = list(Ward.objects.select_related('department').order_by('code'))
    rooms = list(Room.objects.select_related('department').order_by('room_number'))
    beds = list(Bed.objects.order_by('bed_number').values('id', 'bed_number', 'status', 'ward_id', 'room_id', 'bed_type'))
    room_of = {r.id: r for r in rooms}
    floor_of = {f.id: f for f in floors}
    ward_of = {w.id: w for w in wards}
    beds_in_room, beds_in_ward, beds_in_building = {}, {}, {}
    for b in beds:
        r = room_of.get(b['room_id'])
        if r:
            beds_in_room.setdefault(r.id, []).append(b)
        ward_ids = {b['ward_id'], r.ward_id if r else None} - {None}
        for wid in ward_ids:                                  # Q(ward=w) | Q(room__ward=w)
            beds_in_ward.setdefault(wid, []).append(b)
        bld = set()                                           # ward__floor__building | room__floor__building | room__ward__floor__building
        for wid in ward_ids:
            w = ward_of.get(wid)
            if w and w.floor_id in floor_of:
                bld.add(floor_of[w.floor_id].building_id)
        if r and r.floor_id in floor_of:
            bld.add(floor_of[r.floor_id].building_id)
        for bid in bld:
            beds_in_building.setdefault(bid, []).append(b)

    def room_dict(r):
        return {'id': str(r.id), 'number': r.room_number, 'type': r.room_type, 'capacity': r.max_occupancy, 'operational': r.is_operational,
                'department': r.department.code if r.department_id else None, 'department_name': r.department.name if r.department_id else None,
                'ward_id': str(r.ward_id) if r.ward_id else None, 'beds': _counts([b['status'] for b in beds_in_room.get(r.id, [])])}

    def ward_dict(w):
        wb = beds_in_ward.get(w.id, [])
        return {'id': str(w.id), 'code': w.code, 'name': w.name, 'type': w.ward_type, 'active': w.is_active, 'planned_beds': w.planned_beds,
                'gender_allocation': getattr(w, 'gender_allocation', 'ALL'), 'nurse_in_charge': getattr(w, 'nurse_in_charge', ''),
                'nurse_ratio': getattr(w, 'nurse_ratio', '1:5'), 'acuity_level': getattr(w, 'acuity_level', 'STANDARD'),
                'department': w.department.code if w.department_id else None, 'department_name': w.department.name if w.department_id else None,
                'beds': _counts([b['status'] for b in wb]), 'bed_numbers': [b['bed_number'] for b in wb][:200],
                'bed_list': [{'id': str(b['id']), 'number': b['bed_number'], 'status': b['status'], 'type': b['bed_type'],
                              'room': room_of[b['room_id']].room_number if b['room_id'] in room_of else None} for b in wb][:200],
                'bed_type': WARD_BED_TYPE.get(w.ward_type, 'STANDARD'),
                'rooms': [room_dict(r) for r in rooms if r.ward_id == w.id]}

    out = []
    for bld in buildings:
        fl = []
        for f in floors:
            if f.building_id != bld.id:
                continue
            fl.append({'id': str(f.id), 'code': f.code, 'level': f.level, 'label': f.label, 'wing': f.wing, 'access_zone': f.access_zone,
                       'active': f.is_active, 'wards': [ward_dict(w) for w in wards if w.floor_id == f.id],
                       'rooms': [room_dict(r) for r in rooms if r.floor_id == f.id and r.ward_id is None]})
        out.append({'id': str(bld.id), 'code': bld.code, 'name': bld.name, 'type': bld.building_type, 'active': bld.is_active,
                    'total_floors': bld.total_floors, 'basements': bld.basements, 'fire_noc_status': bld.fire_noc_status,
                    'fire_noc_valid_until': bld.fire_noc_valid_until.isoformat() if bld.fire_noc_valid_until else None,
                    'power_backup_kva': bld.power_backup_kva, 'central_oxygen': bld.central_oxygen, 'stretcher_lifts': bld.stretcher_lifts,
                    'intercom': bld.intercom, 'notes': bld.notes, 'floors': fl, 'beds': _counts([b['status'] for b in beds_in_building.get(bld.id, [])]),
                    'wards': sum(len(f['wards']) for f in fl), 'rooms': sum(len(f['rooms']) + sum(len(w['rooms']) for w in f['wards']) for f in fl)})
    unplaced = [b for b in beds if b['ward_id'] is None and (b['room_id'] is None or (room_of.get(b['room_id']) and
                room_of[b['room_id']].floor_id is None and room_of[b['room_id']].ward_id is None))]
    return {'buildings': out, 'unplaced_rooms': [room_dict(r) for r in rooms if r.floor_id is None and r.ward_id is None],
            'unplaced_beds': [{'id': str(b['id']), 'number': b['bed_number'], 'status': b['status'],
                               'room': room_of[b['room_id']].room_number if b['room_id'] in room_of else None} for b in unplaced],
            'all_beds': _counts([b['status'] for b in beds]),
            'departments': [{'code': d.code, 'name': d.name} for d in Department.objects.filter(is_active=True).order_by('name')],
            'rooms': room_choices(),
            'options': {'building_types': BUILDING_TYPES, 'ward_types': WARD_TYPES, 'room_types': ROOM_TYPES, 'noc': NOC,
                        'bed_types': BED_TYPES, 'ward_bed_type': WARD_BED_TYPE, 'bed_prices': bed_prices()},
            'waits_for_ipd': WAITS_FOR_IPD}


def bed_prices():
    """Each bed type's daily price from Billing's tariff list (shown, never typed here). Missing tariff: no price."""
    from apps.billing.models import TariffMaster
    from .models import BED_TYPE_TARIFF
    price = dict(TariffMaster.objects.filter(code__in=set(BED_TYPE_TARIFF.values()), is_active=True).values_list('code', 'base_price'))
    return {t: float(price[BED_TYPE_TARIFF[t]]) for t in BED_TYPES if BED_TYPE_TARIFF.get(t) in price}


# ---------------------------------------------------------------- changes


def _dept(code):
    return Department.objects.filter(code=code, is_active=True).first() if code else None


@transaction.atomic
def save_building(actor, data, building_id=None):
    _check(actor)
    b = Building.objects.select_for_update().get(id=building_id) if building_id else Building()
    if not building_id:
        b.code = _code(data.get('code'), 'Building code')
        if Building.objects.filter(code=b.code).exists():
            raise ValueError(f'Building {b.code} already exists.')
    b.name = _text(data.get('name', b.name), 'building name')
    # gap §30.11 HA4: a new building's type is chosen, never assumed; an edit that leaves it out keeps it
    b.building_type = _choice(data.get('type', b.building_type if building_id else None), BUILDING_TYPES, 'Building type')
    b.total_floors = _int(data.get('total_floors', b.total_floors), 'Floors', 1, 200)
    b.basements = _int(data.get('basements', b.basements), 'Basements', 0, 20)
    b.fire_noc_status = _choice(data.get('fire_noc_status', b.fire_noc_status), NOC, 'Fire NOC status')
    b.fire_noc_valid_until = data.get('fire_noc_valid_until', b.fire_noc_valid_until) or None
    b.power_backup_kva = _int(data.get('power_backup_kva', b.power_backup_kva), 'Power backup (kVA)', 0, 100000)
    b.central_oxygen = bool(data.get('central_oxygen', b.central_oxygen))
    b.stretcher_lifts = _int(data.get('stretcher_lifts', b.stretcher_lifts), 'Stretcher lifts', 0, 100)
    b.intercom = (data.get('intercom', b.intercom) or '').strip()[:30]
    b.notes = (data.get('notes', b.notes) or '').strip()[:255]
    b.save()
    _audit('CAMPUS_BUILDING_UPDATED' if building_id else 'CAMPUS_BUILDING_CREATED', b, actor, code=b.code, name=b.name)
    return b


@transaction.atomic
def save_floor(actor, data, floor_id=None):
    _check(actor)
    f = Floor.objects.select_for_update().get(id=floor_id) if floor_id else Floor(building=Building.objects.get(id=data.get('building_id'), is_active=True))
    if not floor_id:
        f.code = _code(data.get('code'), 'Floor code', 10)
        if Floor.objects.filter(building=f.building, code=f.code).exists():
            raise ValueError(f'{f.building.code} already has floor {f.code}.')
    f.level = _int(data.get('level', f.level), 'Level', -20, 200)
    f.label = (data.get('label', f.label) or '').strip()[:60]
    f.wing = (data.get('wing', f.wing) or '').strip()[:60]
    f.access_zone = (data.get('access_zone', f.access_zone) or '').strip()[:60]
    f.save()
    _audit('CAMPUS_FLOOR_UPDATED' if floor_id else 'CAMPUS_FLOOR_CREATED', f, actor, building=f.building.code, code=f.code)
    return f


@transaction.atomic
def save_ward(actor, data, ward_id=None):
    _check(actor)
    w = Ward.objects.select_for_update().get(id=ward_id) if ward_id else Ward(floor=Floor.objects.get(id=data.get('floor_id'), is_active=True))
    if not ward_id:
        w.code = _code(data.get('code'), 'Ward code', 30)
        if Ward.objects.filter(code=w.code).exists():
            raise ValueError(f'Ward {w.code} already exists.')
    w.name = _text(data.get('name', w.name), 'ward name')
    w.ward_type = _choice(data.get('type', w.ward_type), WARD_TYPES, 'Ward type')
    if 'department' in data:
        w.department = _dept(data.get('department'))
    w.planned_beds = _int(data.get('planned_beds', w.planned_beds), 'Planned beds', 0, 500)
    if 'nurse_in_charge' in data:
        w.nurse_in_charge = (data.get('nurse_in_charge') or '').strip()[:120]
    if ward_id:
        have = Bed.objects.filter(Q(ward=w) | Q(room__ward=w)).count()
        if w.planned_beds < have:
            raise ValueError(f'{w.code} already has {have} beds: planned beds cannot be fewer. Remove beds first.')
    w.save()
    _audit('CAMPUS_WARD_UPDATED' if ward_id else 'CAMPUS_WARD_CREATED', w, actor, code=w.code, floor=w.floor.code)
    return w


@transaction.atomic
def save_room(actor, data, room_id=None):
    _check(actor)
    r = Room.objects.select_for_update().get(id=room_id) if room_id else Room()
    if not room_id:
        r.room_number = _code(data.get('number'), 'Room number', 50)
        if Room.objects.filter(room_number=r.room_number).exists():
            raise ValueError(f'Room {r.room_number} already exists.')
    kind = data.get('type', r.room_type if room_id else None)
    if not (room_id and kind == r.room_type):   # an older room keeps its type (e.g. ICU) when only other details change
        r.room_type = _choice(kind, ROOM_TYPES + ['GENERAL_WARD'], 'Room type')
    r.max_occupancy = _int(data.get('capacity', r.max_occupancy), 'Capacity', 0, 200)
    if 'department' in data:
        dept = _dept(data.get('department'))
        if room_id and r.doctor_id and dept != r.department:   # Phase 7: the seated doctor belonged to the old department
            r.doctor = None
        r.department = dept
    if 'ward_id' in data or 'floor_id' in data:   # where the room is: in a ward, or straight on a floor
        r.ward = Ward.objects.get(id=data['ward_id']) if data.get('ward_id') else None
        r.floor = r.ward.floor if r.ward else (Floor.objects.get(id=data['floor_id']) if data.get('floor_id') else None)
    r.save()
    _audit('CAMPUS_ROOM_UPDATED' if room_id else 'CAMPUS_ROOM_CREATED', r, actor, number=r.room_number,
           floor=r.floor.code if r.floor_id else None, ward=r.ward.code if r.ward_id else None)
    return r


def _new_bed(number, ward, room, bed_type):
    """One empty, available bed with its type's Billing tariff code and price (the bed's own rate is only a fallback)."""
    from apps.billing.models import TariffMaster
    from .models import BED_TYPE_TARIFF
    code = BED_TYPE_TARIFF.get(bed_type, '')
    tariff = TariffMaster.objects.filter(code=code, is_active=True).first() if code else None
    return Bed.objects.create(bed_number=number, ward=ward, room=room, bed_type=bed_type, tariff_code=code,
                              daily_tariff=tariff.base_price if tariff else 1500)


def _bed_type(v, ward):
    return _choice(v or WARD_BED_TYPE.get(ward.ward_type, 'STANDARD'), BED_TYPES, 'Bed type')


@transaction.atomic
def add_beds(actor, ward_id, count, room_id=None, bed_type=None):
    """Adds physical beds to a ward (optionally inside one of its rooms), numbered WARD-B01 (or ROOM-B01) … Available,
    empty. Never past the ward's planned beds (decision 10 Nov 2026): raise the plan first."""
    _check(actor)
    w = Ward.objects.select_for_update().get(id=ward_id, is_active=True)
    room = Room.objects.get(id=room_id, ward=w) if room_id else None
    n = _int(count, 'Number of beds', 1, 100)
    have = Bed.objects.filter(Q(ward=w) | Q(room__ward=w)).count()
    if have + n > w.planned_beds:
        raise ValueError(f'{w.code} is planned for {w.planned_beds} beds and has {have}: '
                         + (f'room for {w.planned_beds - have} more. ' if w.planned_beds > have else '')
                         + 'Edit the ward to raise planned beds first.')
    kind = _bed_type(bed_type, w)
    prefix = room.room_number if room else w.code
    made, i = [], 1
    while len(made) < n:
        number = f'{prefix}-B{i:02d}'
        if not Bed.objects.filter(bed_number=number).exists():
            made.append(_new_bed(number, w, room, kind))
        i += 1
    _audit('CAMPUS_BEDS_ADDED', w, actor, ward=w.code, room=room.room_number if room else None, beds=[b.bed_number for b in made])
    return made


def bed_used(b):
    """Why a bed cannot be deleted: a patient in it now, or any record that ever named it (admission, bed move, cleaning
    ticket, device, pharmacy, day care ...). None when it was never used."""
    if b.status != BedStatus.AVAILABLE or b.current_patient_uhid:
        return f'{b.bed_number} is {b.get_status_display().lower()}.'
    for rel in Bed._meta.get_fields(include_hidden=True):
        if rel.one_to_many and rel.related_model and rel.related_model.objects.filter(**{rel.field.name: b}).exists():
            return f'{b.bed_number} has been used ({rel.related_model._meta.verbose_name}).'
    from apps.pharmacy.models import PharmacyDispenseOrder, PharmacyReturn
    from apps.accounting.models import IPDUnbilledTracker
    by_number = [PharmacyDispenseOrder.objects.filter(bed_number=b.bed_number), PharmacyReturn.objects.filter(bed_number=b.bed_number),
                 IPDUnbilledTracker.objects.filter(bed_number=b.bed_number)]
    try:
        from apps.opd.models import DaycareStay
        by_number.append(DaycareStay.objects.filter(Q(bed_ref=b.bed_number) | Q(bed_ref=str(b.id)) | Q(bed_label=b.bed_number)))
    except ImportError:
        pass
    if any(q.exists() for q in by_number):
        return f'{b.bed_number} has been used (pharmacy, billing or day-care records name it).'
    return None


@transaction.atomic
def remove_bed(actor, bed_id, reason):
    """Deletes a bed added by mistake: only a free bed that was never used (decision 10 Nov 2026). A bed with history
    stays for the records and old bills."""
    _check(actor)
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    b = Bed.objects.select_for_update().get(id=bed_id)
    why = bed_used(b)
    if why:
        raise ValueError(why + ' Only a free bed that was never used can be removed.')
    _audit('CAMPUS_BED_REMOVED', b, actor, bed=b.bed_number, ward=b.ward.code if b.ward_id else None, reason=reason.strip())
    b.delete()


@transaction.atomic
def provision(actor, data):
    """The building wizard (the old screen's flow, now on the server, decision 10 Nov 2026): one building with its floors,
    each floor's wards, each ward's rooms and beds, made together or not at all. Codes follow the old screen:
    ward BLD-F1-W1, room BLD-F1-W1-R1, bed BLD-F1-W1-R1-B01. The floor and basement counts come from the floors given;
    a ward's planned beds is the beds it gets."""
    _check(actor)
    floors = data.get('floors') or []
    if not floors:
        raise ValueError('Add at least one floor.')
    levels = [_int(f.get('level', i), 'Level', -20, 200) for i, f in enumerate(floors)]
    if len(set(levels)) != len(levels):
        raise ValueError('Two floors have the same level.')
    b = save_building(actor, {**data, 'total_floors': max(1, sum(1 for x in levels if x >= 0)), 'basements': sum(1 for x in levels if x < 0)})
    made = {'floors': 0, 'wards': 0, 'rooms': 0, 'beds': 0}
    for fd, level in zip(floors, levels):
        fcode = _code(fd.get('code') or (f'B{-level}' if level < 0 else f'F{level}'), 'Floor code', 10)
        f = save_floor(actor, {**fd, 'building_id': b.id, 'code': fcode, 'level': level})
        made['floors'] += 1
        for wd in fd.get('wards') or []:
            _ward_with_beds(actor, f, wd, made)
    _audit('CAMPUS_BUILDING_PROVISIONED', b, actor, code=b.code, **made)
    return made


def _next_ward_code(f):
    """BLD-F1-W1, W2 … : the first number not taken on this floor."""
    i = 1
    while Ward.objects.filter(code=f'{f.building.code}-{f.code}-W{i}').exists():
        i += 1
    return f'{f.building.code}-{f.code}-W{i}'


def _ward_with_beds(actor, f, wd, made):
    """One ward on floor f with its rooms and beds: beds spread over the rooms (the first rooms take one extra each), or
    straight in the ward (an open bay) when it has no rooms. Its planned beds is the beds it gets."""
    beds = _int(wd.get('beds', 0), 'Beds', 0, 500)
    rooms = _int(wd.get('rooms', 0), 'Rooms', 0, 100)
    if rooms > beds and beds:
        raise ValueError(f'{wd.get("name") or "A ward"}: more rooms than beds.')
    w = save_ward(actor, {'floor_id': f.id, 'code': wd.get('code') or _next_ward_code(f), 'name': wd.get('name'),
                          'type': wd.get('type'), 'department': wd.get('department') or None,   # chosen, never assumed (HA4)
                          'nurse_in_charge': wd.get('nurse_in_charge') or '', 'planned_beds': beds})
    made['wards'] += 1
    kind = _bed_type(wd.get('bed_type'), w)
    if rooms:
        for ri in range(1, rooms + 1):
            in_room = beds // rooms + (1 if ri <= beds % rooms else 0)
            r = save_room(actor, {'number': f'{w.code}-R{ri}', 'type': 'Private Inpatient Room' if in_room == 1 else 'Other',
                                  'capacity': in_room, 'department': wd.get('department') or None, 'ward_id': w.id})
            made['rooms'] += 1
            for bi in range(1, in_room + 1):
                _new_bed(f'{r.room_number}-B{bi:02d}', w, r, kind)
                made['beds'] += 1
    else:
        for bi in range(1, beds + 1):
            _new_bed(f'{w.code}-B{bi:02d}', w, None, kind)
            made['beds'] += 1
    return w


@transaction.atomic
def add_ward(actor, data):
    """A ward added to an existing floor, with its rooms and beds (same as one ward of the building wizard)."""
    _check(actor)
    f = Floor.objects.select_related('building').get(id=data.get('floor_id'), is_active=True)
    made = {'wards': 0, 'rooms': 0, 'beds': 0}
    _ward_with_beds(actor, f, data, made)
    return made


@transaction.atomic
def place_bed(actor, bed_id, ward_id=None, room_id=None):
    _check(actor)
    b = Bed.objects.select_for_update().get(id=bed_id)
    if b.status == BedStatus.OCCUPIED:
        raise ValueError(f'{b.bed_number} has a patient in it; move it when it is free.')
    room = Room.objects.get(id=room_id) if room_id else None
    ward = Ward.objects.get(id=ward_id) if ward_id else (room.ward if room else None)
    b.ward, b.room = ward, room
    b.save(update_fields=['ward', 'room', 'updated_at'])
    _audit('CAMPUS_BED_PLACED', b, actor, bed=b.bed_number, ward=ward.code if ward else None, room=room.room_number if room else None)
    return b


@transaction.atomic
def set_active(actor, kind, obj_id, active, reason):
    _check(actor)
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    model = {'building': Building, 'floor': Floor, 'ward': Ward}.get(kind)
    if not model:
        raise ValueError('Only a building, floor or ward is deactivated here.')
    o = model.objects.select_for_update().get(id=obj_id)
    if not active:
        if kind == 'building' and o.floors.filter(is_active=True).exists():
            raise ValueError(f'{o.code} still has active floors: deactivate them first.')
        if kind == 'floor' and o.wards.filter(is_active=True).exists():
            raise ValueError(f'Floor {o.code} still has active wards: deactivate them first.')
        if kind == 'ward' and Bed.objects.filter(Q(ward=o) | Q(room__ward=o), status=BedStatus.OCCUPIED).exists():
            raise ValueError(f'{o.code} has patients in its beds.')
    o.is_active = active
    o.save(update_fields=['is_active'])
    _audit(f'CAMPUS_{kind.upper()}_{"REACTIVATED" if active else "DEACTIVATED"}', o, actor, code=o.code, reason=reason.strip())
    return o


@transaction.atomic
def import_browser(actor, buildings):
    """One-time copy of the structure kept in the old browser-only screen: buildings, floors, wards (as places with their
    planned bed count) and rooms. Patient, nursing and bed-care details are not copied (they wait for IPD). Codes that
    already exist on the server are left as they are."""
    _check(actor)
    made = {'buildings': 0, 'floors': 0, 'wards': 0, 'rooms': 0, 'skipped': 0}
    for bd in buildings or []:
        try:
            code = _code(bd.get('code'), 'Building code')
        except ValueError:
            made['skipped'] += 1
            continue
        b = Building.objects.filter(code=code).first()
        if not b:
            b = Building.objects.create(code=code, name=(bd.get('name') or code)[:120],
                                        building_type=bd.get('buildingType') if bd.get('buildingType') in BUILDING_TYPES else 'Other',
                                        total_floors=max(1, int(bd.get('totalFloorsCount') or 1)), basements=int(bd.get('basementCount') or 0),
                                        fire_noc_status=bd.get('fireNocStatus') if bd.get('fireNocStatus') in NOC else 'INSPECTION_PENDING',
                                        power_backup_kva=int(bd.get('powerBackupKva') or 0), central_oxygen=bool(bd.get('hasCentralOxygen')),
                                        stretcher_lifts=int(bd.get('stretcherLifts') or 0), intercom=(bd.get('intercomExt') or '')[:30])
            made['buildings'] += 1
        for i, fd in enumerate(bd.get('floors') or []):
            try:
                fcode = _code(fd.get('code') or f'F{i}', 'Floor code', 10)
            except ValueError:
                made['skipped'] += 1
                continue
            f, created = Floor.objects.get_or_create(building=b, code=fcode, defaults={
                'level': i, 'label': (str(fd.get('floorNumber') or ''))[:60], 'wing': (fd.get('wing') or '')[:60], 'access_zone': (fd.get('accessZone') or '')[:60]})
            made['floors'] += created
            for wd in fd.get('wards') or []:
                wcode = re.sub(r'[^A-Z0-9_\-]', '', str(wd.get('code') or '').upper())[:30] or f'{b.code}-{fcode}-W{Ward.objects.count() + 1}'
                if Ward.objects.filter(code=wcode).exists():
                    made['skipped'] += 1
                    continue
                Ward.objects.create(floor=f, code=wcode, name=(wd.get('name') or wcode)[:120],
                                    ward_type=wd.get('wardType') if wd.get('wardType') in WARD_TYPES else 'General Ward',
                                    planned_beds=len(wd.get('beds') or []))
                made['wards'] += 1
            for rd in fd.get('rooms') or []:
                number = re.sub(r'\s+', '-', str(rd.get('roomNumber') or '').strip().upper())[:50]
                if not number or Room.objects.filter(room_number=number).exists():
                    made['skipped'] += 1
                    continue
                Room.objects.create(room_number=number, floor=f, room_type=rd.get('roomType') if rd.get('roomType') in ROOM_TYPES else 'Other',
                                    max_occupancy=int(rd.get('capacity') or 1))
                made['rooms'] += 1
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action='CAMPUS_IMPORTED_FROM_BROWSER', entity_name='Campus', entity_id='browser', performed_by=actor, details=made)
    return made



def post_room(actor, dept, room_id):
    """Bed-management Phase 7 (G1, 11 Nov 2026): a department's room is a real campus room. The room is posted to the
    department, and the department's room number and floor are taken from it (no more typed text). A room that belongs to
    another department is refused."""
    room = Room.objects.select_for_update().select_related('floor', 'ward__floor', 'department').filter(id=room_id).first()
    if not room:
        raise ValueError('That room no longer exists. Pick a room from Campus & beds.')
    if room.department_id and room.department_id != dept.id:
        raise ValueError(f'Room {room.room_number} belongs to {room.department.name}.')
    room.department = dept
    room.save(update_fields=['department', 'updated_at'])
    floor = room.floor or (room.ward.floor if room.ward_id else None)
    dept.room_number = room.room_number
    if floor:
        dept.floor_number = floor.level
    dept.save(update_fields=['room_number', 'floor_number', 'updated_at'])
    _audit('DEPARTMENT_ROOM_POSTED', room, actor, room=room.room_number, department=dept.code)
    return room


def room_choices():
    """Every campus room, with where it is and whom it belongs to, for the department forms' room picker."""
    out = []
    for r in Room.objects.select_related('floor__building', 'ward__floor__building', 'department').order_by('room_number'):
        f = r.floor or (r.ward.floor if r.ward_id else None)
        out.append({'id': str(r.id), 'number': r.room_number, 'type': r.room_type,
                    'place': f'{f.building.code} · {f.code}' if f else 'Not placed', 'ward': r.ward.code if r.ward_id else None,
                    'department': r.department.code if r.department_id else None,
                    'departmentName': r.department.name if r.department_id else None})
    return out
