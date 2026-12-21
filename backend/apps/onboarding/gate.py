"""Modules that are off stay off (client onboarding Phase 4). Only on a client copy; the demo has every module on.

  * module_off_for_department / module_off_for_role: used by the departments and staff screens' server code so an off
    module's department is not reactivated by hand and nobody is given one of its roles.
  * ModuleGateMiddleware: an off module's server routes answer 403 "not in your plan" (the screens are hidden anyway;
    this stops a typed address too).
  * add_module: the Hospital Admin switches an add-on on (simulated: no payment until the payment phase)."""
from django.conf import settings
from django.db import transaction
from django.http import JsonResponse

from apps.audit.models import AuditLog

from . import modules as M

# module -> the server routes that belong only to it
ROUTES = {
    'LAB': ['/api/v1/lab'], 'RADIOLOGY': ['/api/v1/radiology/'], 'EMERGENCY': ['/api/v1/emergency/'],
    'OT': ['/api/v1/ot'], 'IPD': ['/api/v1/ipd'], 'PHARMACY': ['/api/v1/pharmacy', '/api/pharmacy'], 'INVENTORY': ['/api/v1/inventory/'],
}


def _client():
    from .brand import is_client   # Job 3: per hospital
    return is_client()


def modules_on():
    """The module keys that are on, or None when every module is on (the demo, or a copy not set up yet)."""
    if not _client():
        return None
    from .models import HospitalSetup
    s = HospitalSetup.objects.only('modules').first()
    return set(s.modules) if s else None


def _module_of_department(code):
    return next((k for k in M.ORDER if any(d[0] == code for d in M.CATALOGUE[k][3])), None)


def module_off_for_department(code):
    """The module's name when `code` is a built-in department whose module is off on this client copy, else ''."""
    on = modules_on()
    key = _module_of_department(code)
    return M.name_of(key) if on is not None and key and key not in on else ''


def module_off_for_role(role):
    from apps.organization.departments_admin import ROLE_HOME
    home = ROLE_HOME.get(role)
    return module_off_for_department(home) if home else ''


class ModuleGateMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path
        if getattr(settings, 'HMS_MULTI_HOSPITAL', False):
            # Job 3: with no hospital chosen yet (the login itself, the owner form) there is no plan to check, and the
            # default database is not a hospital's; inside a hospital the gate works as before
            from apps.tenancy.db import current_hospital
            if current_hospital() is None:
                return self.get_response(request)
        if _client() and path.startswith('/api/'):
            on = modules_on()
            if on is not None:
                for key, prefixes in ROUTES.items():
                    if key not in on and any(path.startswith(p) for p in prefixes):
                        return JsonResponse({'error': f'{M.name_of(key)} is not in your plan.', 'module': key, 'notInPlan': True}, status=403)
        return self.get_response(request)


@transaction.atomic
def add_module(user, key):
    """Switch an add-on on, with what it needs. Simulated purchase (no payment). Returns (on, added)."""
    from apps.accounts.models import RoleType
    from .models import HospitalSetup
    from .setup import apply_modules
    if not (user and user.is_active and user.role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN)):
        raise PermissionError('Only the Hospital Admin adds a module.')
    s = HospitalSetup.objects.select_for_update().first()
    if not s:
        raise ValueError('No hospital is set up on this system yet.')
    key = str(key or '').upper()
    if key not in M.ADD_ONS:
        raise ValueError('That is not a module that can be added.')
    if key in s.modules:
        raise ValueError(f'{M.name_of(key)} is already on.')
    on, _ = M.with_needs(s.modules + [key])
    added = [k for k in on if k not in s.modules]
    s.modules = on
    s.save(update_fields=['modules', 'updated_at'])
    apply_modules(on)
    AuditLog.objects.create(action='MODULE_ADDED', entity_name='HospitalSetup', entity_id=str(s.id), performed_by=user,
                            details={'module': key, 'added': added, 'purchase': s.purchase_mode})
    return on, added


def status():
    """Every module with whether it is on, for the Departments screen."""
    on = modules_on()
    return [{'key': k, 'name': v[0], 'always': v[1], 'needs': v[2], 'about': v[6], 'on': on is None or k in on,
             'departments': [d[0] for d in v[3]]} for k, v in M.CATALOGUE.items()]
