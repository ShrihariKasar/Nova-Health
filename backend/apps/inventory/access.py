"""Who may move stock at a location, and who gives Inventory profiles (central inventory plan §6.2, §8).

Location rules are enforced here, on the server, never from what the client sends. The stock service (a later step)
calls `check_location_access` before every movement; nothing calls it to change stock yet."""
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.organization.access import scoped_role

from .models import InventoryLocation, InventoryProfile, InventoryProfileAssignment

PROFILE_GIVERS = {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}
NEEDS_DEPARTMENT = {InventoryProfile.REQUESTER, InventoryProfile.APPROVER}

# Department staff who work their own department's stores (as today)
DEPARTMENT_ROLES = {
    'PHARMACY': {RoleType.PHARMACIST, RoleType.INVENTORY_MANAGER},
    'LAB': {RoleType.LAB_TECH, RoleType.PATHOLOGIST},
    'RADIOLOGY': {RoleType.RADIOGRAPHER, RoleType.RADIOLOGIST},   # radiology plan phase 4: contrast and consumables per scan
    'INVENTORY': {RoleType.INVENTORY_MANAGER, RoleType.STOREKEEPER},  # the storekeeper works the central stores
    'IPD_WARD': {RoleType.NURSE, RoleType.WARD_MANAGER},
    'SURGERY': {RoleType.NURSE, RoleType.OT_MANAGER},             # OT plan phase 7: consumables and implants per case
}
# the Inventory Manager oversees every store (plan §6.2), but never the vault through a profile (§12)
ALL_STORES_ROLES = {RoleType.INVENTORY_MANAGER}
# The vault: controlled drugs stay in Pharmacy's custody (plan §12). Only Pharmacy staff move stock in or out:
# pharmacists and the Pharmacy Admin (while assigned to Pharmacy). Nobody else, through any endpoint: not the
# Inventory Manager, no Inventory profile, not a Stock Controller. They may see vault totals only.
VAULT_ROLES = {RoleType.PHARMACIST}
VAULT_PROFILES = set()
STORE_PROFILES = {InventoryProfile.MANAGER, InventoryProfile.STOREKEEPER}


def active_profiles(user):
    """{(profile, department_code or None)} the person holds now."""
    if not user or not getattr(user, 'is_authenticated', False):
        return set()
    return {(p, d) for p, d in InventoryProfileAssignment.objects.filter(user=user, is_active=True)
            .values_list('profile', 'department__code')}


def check_location_access(user, location, action='move'):
    """Raise PermissionError unless `user` may `move` stock in or out of `location`, `count` it, or `request` stock for it."""
    if not user or not getattr(user, 'is_authenticated', False) or not user.is_active:
        raise PermissionError('Sign in to change stock.')
    if isinstance(location, str):
        location = InventoryLocation.objects.select_related('department').get(code=location)
    if not location.is_active:
        raise PermissionError(f'{location.name} is closed.')
    dept = location.department.code
    role = scoped_role(user, dept)  # a Department Admin counts only in a department they are assigned to
    profiles = active_profiles(user)
    names = {p for p, _ in profiles}
    # a Stock Controller (the login role, or the profile) counts any store, but never moves stock and never the vault
    if action == 'count' and (InventoryProfile.STOCK_CONTROLLER in names or getattr(user, 'role', None) == RoleType.STOCK_CONTROLLER) \
            and not location.is_restricted:
        return True
    if location.is_restricted:
        if role in VAULT_ROLES or names & VAULT_PROFILES or (role == RoleType.DEPARTMENT_ADMIN and dept == 'PHARMACY'):
            return True
        raise PermissionError(f'{location.name} is restricted: only pharmacists and the Pharmacy Admin move stock in or out.')
    if role in DEPARTMENT_ROLES.get(dept, set()) or role in ALL_STORES_ROLES or role == RoleType.DEPARTMENT_ADMIN:
        return True
    if names & STORE_PROFILES:
        return True
    # a Department Requester asks for stock for that department and confirms what arrives: never moves or counts it
    if action in ('request', 'receive') and (InventoryProfile.REQUESTER, dept) in profiles:
        return True
    raise PermissionError(f'You have no stock rights at {location.name}.')


def _audit(action, a, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='InventoryProfileAssignment', entity_id=str(a.id), performed_by=actor,
                            details={'user': a.user.email or a.user.username, 'profile': a.profile,
                                     'department': a.department.code if a.department_id else '', **details})


def _check_giver(actor, reason):
    if not actor or not getattr(actor, 'is_authenticated', False) or not (
            getattr(actor, 'role', None) in PROFILE_GIVERS or getattr(actor, 'is_superuser', False)):
        raise PermissionError('Only a Hospital Admin can give or end Inventory profiles.')
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')


@transaction.atomic
def assign_profile(user, profile, actor, reason, department_code=None):
    from apps.organization.models import Department
    _check_giver(actor, reason)
    if profile not in InventoryProfile.values:
        raise ValueError(f'Unknown profile {profile}.')
    if not user.is_active:
        raise ValueError(f'{user.get_full_name() or user.username} has no active login.')
    if profile in NEEDS_DEPARTMENT and not department_code:
        raise ValueError('Say which department this person requests or approves for.')
    if user.id == actor.id:
        raise PermissionError('Someone else must give you a profile.')
    dept = Department.objects.get(code=department_code, is_active=True) if department_code else None
    existing = InventoryProfileAssignment.objects.filter(user=user, profile=profile, department=dept, is_active=True).first()
    if existing:
        return existing
    a = InventoryProfileAssignment.objects.create(user=user, profile=profile, department=dept, assigned_by=actor,
                                                  reason=reason.strip()[:255])
    _audit('INVENTORY_PROFILE_GIVEN', a, actor, reason=reason.strip())
    return a


@transaction.atomic
def end_profile(assignment_id, actor, reason):
    _check_giver(actor, reason)
    a = InventoryProfileAssignment.objects.select_for_update().select_related('user', 'department').get(id=assignment_id)
    if not a.is_active:
        return a
    a.is_active, a.ended_by, a.ended_at = False, actor, timezone.now()
    a.save(update_fields=['is_active', 'ended_by', 'ended_at'])
    _audit('INVENTORY_PROFILE_ENDED', a, actor, reason=reason.strip())
    return a
