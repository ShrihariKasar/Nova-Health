"""Duty types on staff records (decision 17 Nov 2026): Shift duty, General duty, On call / visiting. HR sets them; HR's
attendance reads them through duty_of() (no row = SHIFT, so a copy that never sets one behaves as before)."""
from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from .models import StaffDuty

TYPES = {'SHIFT': 'Shift duty', 'GENERAL': 'General duty (office hours)', 'ON_CALL': 'On call / visiting'}
ABOUT = {
    'SHIFT': 'Rostered on the hospital shifts. Marked absent when a rostered shift is missed.',
    'GENERAL': 'Office hours (the General shift) unless the roster says otherwise. Marked absent when not in.',
    'ON_CALL': 'Comes when called or for booked work. Never marked absent for not being rostered, never marked late.',
}
EDIT = {RoleType.HR_ADMIN, RoleType.HR_EXECUTIVE, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}


def duty_of(worker):
    if not worker:
        return 'SHIFT'
    row = StaffDuty.objects.filter(worker_id=getattr(worker, 'id', worker)).only('duty_type').first()
    return row.duty_type if row else 'SHIFT'


def describe(worker_id):
    t = duty_of(worker_id)
    return {'duty': t, 'label': TYPES[t], 'about': ABOUT[t], 'types': [{'key': k, 'label': v, 'about': ABOUT[k]} for k, v in TYPES.items()]}


def set_duty(user, worker_id, duty):
    from apps.hr.models import WorkerRecord
    if not (user and user.is_active and user.role in EDIT):
        raise PermissionError('Only HR sets the duty type.')
    duty = str(duty or '').upper()
    if duty not in TYPES:
        raise ValueError('Choose shift duty, general duty or on call.')
    w = WorkerRecord.objects.filter(id=worker_id).first()
    if not w:
        raise LookupError('That staff record does not exist.')
    before = duty_of(w)
    StaffDuty.objects.update_or_create(worker=w, defaults={'duty_type': duty, 'updated_by': user})
    if before != duty:
        AuditLog.objects.create(action='STAFF_DUTY_TYPE_SET', entity_name='WorkerRecord', entity_id=str(w.id), performed_by=user,
                                details={'before': before, 'after': duty, 'worker': w.full_name})
    return describe(w.id)
