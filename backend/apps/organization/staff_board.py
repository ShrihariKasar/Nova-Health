"""Hospital Admin · Staff board (hospital-admin plan, phase 4). Read-only, every department at once.

Today across the hospital: who is on which shift (from each department's published roster) against the provisional
minimum, who is on leave, leave and swap requests still open, credentials expired or due within 30 days, and new
joiners waiting. The people list joins each login to its department, today's shift and its credential state.
A department not on the shared roster yet shows its staff, with "not on the shared roster" for duty.
"""
from datetime import timedelta

from django.utils import timezone

from apps.accounts.models import RoleType

from . import roster as R
from .models import (Department, DutyRoster, RosterShift, StaffCredential, StaffJoiningRequest, StaffLeaveRequest, StaffProfile,
                     StaffRequestStatus)

DUE_DAYS = 30  # provisional: a credential is "due" this many days before it expires


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def board():
    today = timezone.localdate()
    week = R.monday(today)
    published = set(DutyRoster.objects.filter(week_start=week, published=True).values_list('department__code', flat=True))
    shifts = {}
    for code, uid, shift in RosterShift.objects.filter(day=today, roster__published=True).values_list(
            'roster__department__code', 'user_id', 'code'):
        shifts[(code, str(uid))] = shift
    creds = {}
    for c in StaffCredential.objects.filter(is_active=True, expires_on__isnull=False):
        days = (c.expires_on - today).days
        state = 'expired' if days < 0 else 'due' if days <= DUE_DAYS else 'ok'
        rank = {'expired': 0, 'due': 1, 'ok': 2}[state]
        best = creds.get(str(c.user_id))
        if not best or rank < best['rank']:
            creds[str(c.user_id)] = {'rank': rank, 'state': state, 'kind': c.kind, 'expires_on': c.expires_on.isoformat(), 'days': days}
    profiles = {str(p.user_id): p for p in StaffProfile.objects.all()}
    leave_open = list(StaffLeaveRequest.objects.filter(status=StaffRequestStatus.PENDING).select_related('user', 'department'))
    on_leave = {(r.department.code, str(r.user_id)) for r in StaffLeaveRequest.objects.filter(
        status=StaffRequestStatus.APPROVED, kind='LEAVE', start__lte=today, end__gte=today).select_related('department')}

    # everyone and every department once (same rules as R.staff_of), grouped in memory instead of 3 queries per department
    from apps.accounts.models import User
    from .models import StaffDepartmentAssignment
    dept_of = {d.code: d for d in Department.objects.filter(code__in=list(R.DEPARTMENTS))}   # read-only: never created by looking
    users = list(User.objects.filter(is_active=True).exclude(role=RoleType.PATIENT).order_by('first_name', 'last_name'))
    posted = {}
    for code, uid in StaffDepartmentAssignment.objects.filter(is_active=True).values_list('department__code', 'user_id'):
        posted.setdefault(code, set()).add(uid)

    departments, people = [], []
    for code in sorted(R.DEPARTMENTS):
        dept = dept_of.get(code)
        dname = dept.name if dept else code.title()
        staff = [u for u in users if u.role in R.STAFF_ROLES[code] or u.id in posted.get(code, set())]
        on_roster = code in published
        counts = {s: 0 for s in R.SHIFTS[code]}
        for u in staff:
            sh = shifts.get((code, str(u.id)), '')
            if (code, str(u.id)) in on_leave:
                sh = 'L'
            if sh in counts:
                counts[sh] += 1
            cr = creds.get(str(u.id))
            p = profiles.get(str(u.id))
            people.append({'id': str(u.id), 'name': _name(u), 'email': u.email, 'role': u.role,
                           'role_label': RoleType(u.role).label if u.role in RoleType.values else u.role,
                           'department': code, 'department_name': dname, 'shift_today': sh if on_roster or sh == 'L' else None,
                           'on_leave': sh == 'L', 'credential': {k: v for k, v in cr.items() if k != 'rank'} if cr else None,
                           'phone': u.phone_number or '', 'designation': p.designation if p else '',
                           'last_login': u.last_login.isoformat() if u.last_login else None})
        gaps = [{'shift': s, 'have': counts[s], 'need': n} for s, n in R.MINIMUM[code].items() if on_roster and counts.get(s, 0) < n]
        departments.append({'code': code, 'name': dname, 'exists': bool(dept), 'staff': len(staff), 'on_roster': on_roster,
                            'on_duty': {s: n for s, n in counts.items()} if on_roster else None, 'minimum': R.MINIMUM[code],
                            'gaps': gaps, 'on_leave': sum(1 for c, _ in on_leave if c == code),
                            'leave_open': sum(1 for r in leave_open if r.department.code == code),
                            'credentials_due': sum(1 for u in staff if creds.get(str(u.id), {}).get('state') in ('due', 'expired'))})
    joining = StaffJoiningRequest.objects.filter(status=StaffRequestStatus.PENDING).count()
    return {'date': today.isoformat(), 'week_start': week.isoformat(), 'departments': departments, 'people': people,
            'counts': {'staff': len(people), 'on_leave_today': len(on_leave), 'leave_open': len(leave_open),
                       'credentials_expired': sum(1 for p in people if (p['credential'] or {}).get('state') == 'expired'),
                       'credentials_due': sum(1 for p in people if (p['credential'] or {}).get('state') == 'due'),
                       'gaps': sum(len(d['gaps']) for d in departments), 'joining': joining,
                       'not_on_roster': sum(1 for d in departments if not d['on_roster'])},
            'leave_requests': [{'id': str(r.id), 'department': r.department.code, 'name': _name(r.user), 'kind': r.kind,
                                'start': r.start.isoformat(), 'end': r.end.isoformat(), 'reason': r.reason,
                                'raised_at': r.raised_at.isoformat(),
                                'overdue': r.raised_at < timezone.now() - timedelta(hours=48)} for r in leave_open]}
