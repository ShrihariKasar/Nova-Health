"""Who runs which beds (bed-management plan Phase 2, decisions 10 Nov 2026).

- IPD Department Admin (a Department Admin posted to IPD_WARD): every ward; assigns Ward Managers to wards.
- Ward Manager: only the wards assigned to them (WardManagerAssignment).
- Hospital Admin: builds wards and beds, but does not run them (no status, equipment or assignments here).
Every assignment change is audit-logged; assignments are ended, never deleted.

GET  /ipd/ward-managers                  wards with their managers, and the Ward Managers who can be assigned
POST /ipd/ward-managers {action: assign, ward_id, user_id, reason?} | {action: end, assignment_id, reason}
"""
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import RoleType as R, User
from apps.organization.access import is_assigned
from apps.organization.models import Bed, Ward

from .models import WardManagerAssignment
from .permissions import IPD_DEPARTMENT, is_ipd_member


def is_ipd_admin(user) -> bool:
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    return bool(user.is_superuser or (user.role == R.DEPARTMENT_ADMIN and is_assigned(user, IPD_DEPARTMENT)))


def managed_ward_ids(user):
    """The wards this person may run: None means every ward (IPD admin); otherwise a set of ward ids (empty: none)."""
    if is_ipd_admin(user):
        return None
    if getattr(user, 'role', None) != R.WARD_MANAGER:
        return set()
    return set(WardManagerAssignment.objects.filter(user=user, is_active=True, ward__is_active=True).values_list('ward_id', flat=True))


def bed_ward_id(bed):
    return bed.ward_id or (bed.room.ward_id if bed.room_id else None)


def can_manage_ward(user, ward_id) -> bool:
    wards = managed_ward_ids(user)
    return wards is None or (ward_id is not None and ward_id in wards)


def can_manage_bed(user, bed: Bed) -> bool:
    """The one server rule for running a bed (status, equipment, reservation, release)."""
    return can_manage_ward(user, bed_ward_id(bed))


def _audit(action, obj, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name=type(obj).__name__, entity_id=str(obj.id), performed_by=actor, details=details)


def _person(u):
    return {'id': str(u.id), 'name': u.get_full_name() or u.username, 'email': u.email}


class IpdMemberRead(BasePermission):
    message = 'Ward assignments are for the IPD team.'

    def has_permission(self, request, view):
        return is_ipd_member(request.user)


class WardManagersView(APIView):
    permission_classes = [IpdMemberRead]

    def get(self, request):
        active = WardManagerAssignment.objects.filter(is_active=True).select_related('user')
        by_ward = {}
        for a in active:
            by_ward.setdefault(a.ward_id, []).append({**_person(a.user), 'assignmentId': str(a.id), 'since': a.assigned_at.isoformat()})
        wards = Ward.objects.filter(is_active=True, floor__is_active=True).select_related('floor__building').order_by('floor__building__code', 'floor__level', 'code')
        managers = User.objects.filter(role=R.WARD_MANAGER, is_active=True).order_by('first_name', 'last_name')
        mine = managed_ward_ids(request.user)
        return Response({
            'canAssign': is_ipd_admin(request.user),
            'myWards': None if mine is None else [str(w) for w in mine],
            'wards': [{'id': str(w.id), 'code': w.code, 'name': w.name, 'type': w.ward_type,
                       'place': f'{w.floor.building.code} · {w.floor.code}', 'managers': by_ward.get(w.id, [])} for w in wards],
            'candidates': [_person(u) for u in managers],
        })

    def post(self, request):
        if not is_ipd_admin(request.user):
            return Response({'error': 'Only the IPD Department Admin assigns Ward Managers to wards.'}, status=403)
        d = request.data
        try:
            with transaction.atomic():
                if d.get('action') == 'assign':
                    ward = Ward.objects.get(id=d.get('ward_id'), is_active=True)
                    user = User.objects.get(id=d.get('user_id'), is_active=True)
                    if user.role != R.WARD_MANAGER:
                        return Response({'error': f'{user.get_full_name() or user.email} is not a Ward Manager.'}, status=400)
                    if WardManagerAssignment.objects.filter(ward=ward, user=user, is_active=True).exists():
                        return Response({'error': f'{user.get_full_name()} already manages {ward.code}.'}, status=400)
                    a = WardManagerAssignment.objects.create(ward=ward, user=user, assigned_by=request.user,
                                                             reason=str(d.get('reason') or '').strip()[:255])
                    _audit('WARD_MANAGER_ASSIGNED', a, request.user, ward=ward.code, manager=user.email)
                elif d.get('action') == 'end':
                    reason = str(d.get('reason') or '').strip()
                    if len(reason) < 5:
                        return Response({'error': 'Give the reason (at least 5 characters).'}, status=400)
                    a = WardManagerAssignment.objects.select_for_update().get(id=d.get('assignment_id'), is_active=True)
                    a.is_active, a.ended_by, a.ended_at, a.reason = False, request.user, timezone.now(), reason[:255]
                    a.save(update_fields=['is_active', 'ended_by', 'ended_at', 'reason'])
                    _audit('WARD_MANAGER_UNASSIGNED', a, request.user, ward=a.ward.code, manager=a.user.email, reason=reason)
                else:
                    return Response({'error': 'Unknown action.'}, status=400)
        except (Ward.DoesNotExist, User.DoesNotExist, WardManagerAssignment.DoesNotExist):
            return Response({'error': 'That ward, person or assignment no longer exists.'}, status=404)
        except IntegrityError:
            return Response({'error': 'That Ward Manager already manages this ward.'}, status=400)
        return self.get(request)
