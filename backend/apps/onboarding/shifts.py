"""The hospital's shifts (decision 17 Nov 2026): one shift table, HR's ShiftTiming, used by attendance (late marks, half and
full day) and the duty roster. Shown in Hospital profile (Hospital Admin) and in HR › Attendance › Shifts.

Who may change what:
- Hospital Admin: anything, straight away.
- HR Admin: adds or changes a shift used by some departments only, straight away. Adding, changing or removing a
  hospital-wide shift becomes a request the Hospital Admin approves or rejects.
- The four built-in shifts (Morning, Evening, Night, General) can be changed but not removed: the roster and attendance of
  every department fall back on them."""
import datetime
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from .models import ShiftChange, ShiftRule

BUILT_IN = ['M', 'E', 'N', 'G']
RESERVED = set(BUILT_IN) | {'O', 'L'}            # O and L are the roster's Off and Leave
ADMINS = {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}
HR_EDIT = {RoleType.HR_ADMIN}
HR_VIEW = {RoleType.HR_ADMIN, RoleType.HR_EXECUTIVE}


class ShiftError(Exception):
    def __init__(self, errors, status=400):
        self.errors = {'': errors} if isinstance(errors, str) else errors
        self.status = status
        super().__init__('; '.join(self.errors.values()))


def _timing():
    from apps.hr.models import ShiftTiming
    from apps.hr.services import seed_default_shift_timings
    seed_default_shift_timings()
    return ShiftTiming


def _can_view(user):
    return bool(user and user.is_active and user.role in ADMINS | HR_VIEW)


def _audit(user, action, code, **details):
    AuditLog.objects.create(action=action, entity_name='ShiftTiming', entity_id=code or '-', performed_by=user, details=details)


def _departments():
    from apps.organization.models import Department
    return {d.code: d.name for d in Department.objects.filter(is_active=True).order_by('name')}


def _row(t, rules, names):
    deps = rules.get(t.code, [])
    return {'code': t.code, 'name': t.name, 'start': t.start_time.strftime('%H:%M'), 'end': t.end_time.strftime('%H:%M'),
            'grace': t.grace_period_minutes, 'halfDay': float(t.half_day_min_hours), 'fullDay': float(t.full_day_min_hours),
            'builtIn': t.code in BUILT_IN, 'crossesMidnight': t.end_time <= t.start_time,
            'departments': [{'code': c, 'name': names.get(c, c)} for c in deps], 'hospitalWide': not deps}


def listing(user):
    if not _can_view(user):
        raise ShiftError('Only the Hospital Admin and HR see the shift settings.', 403)
    T = _timing()
    rules = {r.code: r.departments for r in ShiftRule.objects.all()}
    names = _departments()
    pending = ShiftChange.objects.filter(status='PENDING').select_related('requested_by')
    return {
        'shifts': [_row(t, rules, names) for t in T.objects.filter(is_active=True).order_by('start_time', 'code')],
        'pending': [{'id': str(c.id), 'action': c.action, 'code': c.code, 'data': c.data, 'reason': c.reason,
                     'requestedBy': c.requested_by.get_full_name() or c.requested_by.email, 'at': c.created_at} for c in pending],
        'departments': [{'code': c, 'name': n} for c, n in names.items()],
        'canEdit': user.role in ADMINS | HR_EDIT, 'canApprove': user.role in ADMINS,
    }


def _clean(d, names):
    e = {}
    name = ' '.join(str(d.get('name') or '').split())[:60]
    if len(name) < 2:
        e['name'] = 'Name the shift, e.g. ICU 12-hour.'

    def time(k):
        try:
            return datetime.time.fromisoformat(str(d.get(k) or '')[:5])
        except ValueError:
            e[k] = 'Enter a time.'
            return None
    start, end = time('start'), time('end')
    if start and end and start == end:
        e['end'] = 'The shift must end at a different time from when it starts.'

    def number(k, lo, hi, label):
        try:
            v = Decimal(str(d.get(k)))
        except (InvalidOperation, TypeError, ValueError):
            e[k] = f'Enter {label}.'
            return None
        if not lo <= v <= hi:
            e[k] = f'{label.capitalize()} must be between {lo} and {hi}.'
        return v
    grace = number('grace', 0, 120, 'the late allowance in minutes')
    half = number('halfDay', 1, 12, 'the hours for a half day')
    full = number('fullDay', 1, 24, 'the hours for a full day')
    if half is not None and full is not None and 'halfDay' not in e and 'fullDay' not in e and half >= full:
        e['halfDay'] = 'A half day must be fewer hours than a full day.'
    deps = [str(x).upper() for x in (d.get('departments') if isinstance(d.get('departments'), list) else [])]
    unknown = [x for x in deps if x not in names]
    if unknown:
        e['departments'] = f"Unknown department: {', '.join(unknown)}."
    if e:
        raise ShiftError(e)
    return {'name': name, 'start': start.strftime('%H:%M'), 'end': end.strftime('%H:%M'), 'grace': int(grace),
            'halfDay': str(half), 'fullDay': str(full), 'departments': sorted(set(deps))}


def _new_code(T):
    taken = set(T.objects.values_list('code', flat=True)) | RESERVED
    for a in 'SABCDFHIJKPQRTUVWXYZ':
        for b in '123456789':
            if a + b not in taken:
                return a + b
    raise ShiftError('No more shift codes are free. Remove an unused shift first.')


def _apply(user, action, code, data):
    """Make the change in the shift table (and who uses it). Returns the shift code."""
    T = _timing()
    if action == 'REMOVE':
        T.objects.filter(code=code).update(is_active=False)
        ShiftRule.objects.filter(code=code).delete()
        return code
    fields = {'name': data['name'], 'start_time': datetime.time.fromisoformat(data['start']), 'end_time': datetime.time.fromisoformat(data['end']),
              'grace_period_minutes': data['grace'], 'half_day_min_hours': Decimal(data['halfDay']), 'full_day_min_hours': Decimal(data['fullDay'])}
    if action == 'ADD':
        code = _new_code(T)
        T.objects.create(code=code, is_active=True, **fields)
    else:
        T.objects.filter(code=code).update(**fields)
    if data['departments'] and code not in BUILT_IN:
        ShiftRule.objects.update_or_create(code=code, defaults={'departments': data['departments'], 'created_by': user})
    else:
        ShiftRule.objects.filter(code=code).delete()
    return code


@transaction.atomic
def change(user, action, code=None, data=None, reason=''):
    """Add, edit or remove a shift. Hospital Admin: done now. HR Admin: done now for department-only shifts, otherwise a
    request for the Hospital Admin. Returns {'done': code} or {'requested': request id}."""
    if not (user and user.is_active and user.role in ADMINS | HR_EDIT):
        raise ShiftError('Only the Hospital Admin and the HR Admin change shifts.', 403)
    T = _timing()
    action = str(action or '').upper()
    if action not in ('ADD', 'EDIT', 'REMOVE'):
        raise ShiftError('Unknown change.')
    current = None
    if action != 'ADD':
        current = T.objects.filter(code=code, is_active=True).first()
        if not current:
            raise ShiftError('That shift does not exist.', 404)
    if action == 'REMOVE' and code in BUILT_IN:
        raise ShiftError(f'{current.name} is a built-in shift: change its times instead of removing it.')
    clean = _clean(data or {}, _departments()) if action != 'REMOVE' else {}
    if clean and code in BUILT_IN and clean['departments']:
        raise ShiftError({'departments': 'Built-in shifts are hospital-wide.'})
    was_wide = action != 'ADD' and not ShiftRule.objects.filter(code=code).exclude(departments=[]).exists()
    wide = (action == 'REMOVE' and was_wide) or (clean and not clean['departments']) or was_wide
    if user.role in HR_EDIT and wide:
        req = ShiftChange.objects.create(action=action, code=code or '', data=clean, reason=str(reason or '')[:300], requested_by=user)
        _audit(user, 'SHIFT_CHANGE_REQUESTED', code, change=action, data=clean, request=str(req.id))
        return {'requested': str(req.id)}
    done = _apply(user, action, code, clean)
    _audit(user, f'SHIFT_{action}ED' if action != 'REMOVE' else 'SHIFT_REMOVED', done, data=clean,
           before=_row(current, {}, {}) if current else None)
    return {'done': done}


@transaction.atomic
def decide(user, request_id, approve, note=''):
    if not (user and user.is_active and user.role in ADMINS):
        raise ShiftError('Only the Hospital Admin approves shift changes.', 403)
    req = ShiftChange.objects.select_for_update().filter(id=request_id, status='PENDING').first()
    if not req:
        raise ShiftError('That request is not waiting for a decision.', 404)
    if approve:
        if req.action != 'ADD' and not _timing().objects.filter(code=req.code, is_active=True).exists():
            raise ShiftError('That shift no longer exists.')
        req.code = _apply(user, req.action, req.code, req.data)
    req.status, req.decided_by, req.decided_at, req.decision_note = ('APPROVED' if approve else 'REJECTED'), user, timezone.now(), str(note or '')[:300]
    req.save()
    _audit(user, 'SHIFT_CHANGE_APPROVED' if approve else 'SHIFT_CHANGE_REJECTED', req.code, request=str(req.id), change=req.action)
    return {'status': req.status, 'code': req.code}


def added_for_department(dept_code):
    """Shift codes added on top of the built-in ones that a department may use in its roster (hospital-wide ones too)."""
    T = _timing()
    rules = {r.code: r.departments for r in ShiftRule.objects.all()}
    return [c for c in T.objects.filter(is_active=True).exclude(code__in=RESERVED).values_list('code', flat=True)
            if not rules.get(c) or dept_code in rules[c]]
