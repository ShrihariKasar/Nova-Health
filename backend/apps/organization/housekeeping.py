"""Housekeeping department (bed-management plan Phase 2, decision 10 Nov 2026).

Housekeeping is its own department so it can serve every area. Its admin (a Department Admin posted to HOUSEKEEPING)
says where each Housekeeping staff member works: an area (IPD first; OT, Emergency, OPD later) and optionally one ward.
The cleaning work list itself comes in Phase 5. Assignments are ended, never deleted; every change is audit-logged.

GET  /organization/housekeeping       staff, their areas, and the wards that can be chosen
POST /organization/housekeeping       {action: assign, user_id, area, ward_id?} | {action: end, assignment_id, reason}
"""
from django.db import transaction
from django.utils import timezone
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import RoleType as R, User

from .access import is_assigned
from .models import HousekeepingAssignment, Ward

DEPARTMENT = 'HOUSEKEEPING'
AREAS = dict(HousekeepingAssignment.AREAS)


def is_housekeeping_admin(user) -> bool:
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    return bool(user.is_superuser or (user.role == R.DEPARTMENT_ADMIN and is_assigned(user, DEPARTMENT)))


def housekeeping_wards(user):
    """The wards a Housekeeping staff member cleans: None = every ward (an IPD area assignment with no ward)."""
    rows = HousekeepingAssignment.objects.filter(user=user, area='IPD', is_active=True)
    if rows.filter(ward__isnull=True).exists():
        return None
    return set(rows.values_list('ward_id', flat=True))


class HousekeepingRead(BasePermission):
    message = 'This is the Housekeeping department.'

    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and (u.role == R.HOUSEKEEPING or is_housekeeping_admin(u)
                                                   or u.role in (R.HOSPITAL_ADMIN, R.SUPER_ADMIN)))


def _row(a):
    return {'id': str(a.id), 'userId': str(a.user_id), 'name': a.user.get_full_name() or a.user.username, 'area': a.area,
            'areaLabel': AREAS.get(a.area, a.area), 'wardId': str(a.ward_id) if a.ward_id else None,
            'ward': f'{a.ward.code} · {a.ward.name}' if a.ward_id else None, 'since': a.assigned_at.isoformat()}


class HousekeepingView(APIView):
    permission_classes = [HousekeepingRead]

    def get(self, request):
        u = request.user
        rows = HousekeepingAssignment.objects.filter(is_active=True).select_related('user', 'ward')
        if u.role == R.HOUSEKEEPING:
            rows = rows.filter(user=u)
        staff = User.objects.filter(role=R.HOUSEKEEPING, is_active=True).order_by('first_name', 'last_name')
        return Response({
            'canAssign': is_housekeeping_admin(u),
            'areas': [{'code': c, 'label': l} for c, l in HousekeepingAssignment.AREAS],
            'liveAreas': ['IPD'],   # cleaning work lists: IPD now (Phase 5); the others later
            'staff': [{'id': str(s.id), 'name': s.get_full_name() or s.username, 'email': s.email} for s in staff] if u.role != R.HOUSEKEEPING else [],
            'assignments': [_row(a) for a in rows],
            'wards': [{'id': str(w.id), 'label': f'{w.code} · {w.name}'} for w in Ward.objects.filter(is_active=True).order_by('code')],
        })

    def post(self, request):
        if not is_housekeeping_admin(request.user):
            return Response({'error': 'Only the Housekeeping department admin assigns housekeeping staff.'}, status=403)
        from apps.audit.models import AuditLog
        d = request.data
        with transaction.atomic():
            if d.get('action') == 'assign':
                user = User.objects.filter(id=d.get('user_id'), is_active=True, role=R.HOUSEKEEPING).first()
                if not user:
                    return Response({'error': 'Choose a Housekeeping staff member.'}, status=400)
                area = str(d.get('area') or '')
                if area not in AREAS:
                    return Response({'error': f'Area is one of: {", ".join(AREAS.values())}.'}, status=400)
                ward = None
                if d.get('ward_id'):
                    if area != 'IPD':
                        return Response({'error': 'A ward is chosen only for the IPD area.'}, status=400)
                    ward = Ward.objects.filter(id=d.get('ward_id'), is_active=True).first()
                    if not ward:
                        return Response({'error': 'That ward no longer exists.'}, status=404)
                if HousekeepingAssignment.objects.filter(user=user, area=area, ward=ward, is_active=True).exists():
                    return Response({'error': f'{user.get_full_name()} already works there.'}, status=400)
                a = HousekeepingAssignment.objects.create(user=user, area=area, ward=ward, assigned_by=request.user)
                AuditLog.objects.create(action='HOUSEKEEPING_ASSIGNED', entity_name='HousekeepingAssignment', entity_id=str(a.id),
                                        performed_by=request.user, details={'staff': user.email, 'area': area, 'ward': ward.code if ward else None})
            elif d.get('action') == 'end':
                reason = str(d.get('reason') or '').strip()
                if len(reason) < 5:
                    return Response({'error': 'Give the reason (at least 5 characters).'}, status=400)
                a = HousekeepingAssignment.objects.select_for_update().filter(id=d.get('assignment_id'), is_active=True).first()
                if not a:
                    return Response({'error': 'That assignment has already ended.'}, status=404)
                a.is_active, a.ended_by, a.ended_at, a.reason = False, request.user, timezone.now(), reason[:255]
                a.save(update_fields=['is_active', 'ended_by', 'ended_at', 'reason'])
                AuditLog.objects.create(action='HOUSEKEEPING_UNASSIGNED', entity_name='HousekeepingAssignment', entity_id=str(a.id),
                                        performed_by=request.user, details={'staff': a.user.email, 'area': a.area, 'reason': reason})
            else:
                return Response({'error': 'Unknown action.'}, status=400)
        return self.get(request)
