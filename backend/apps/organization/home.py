"""Where a signed-in person lands, decided on the server from their role and their active department assignments
(never from an email address, a username or a login card). Shared by every department, and sent with the login and
/auth/me responses as `homeRoute` and `workspaces`; the frontend only follows it.

Rules:
  * Assigned to department(s): each assignment is a workspace. The primary one is the assignment matching the role's
    usual department (ROLE_HOME), otherwise the oldest assignment. The route comes from the department, then the role.
  * No assignment: the role's standard workspace.
  * Nothing valid (e.g. a Department Admin with no department, an unknown role): /unauthorized, never a guess."""
from apps.accounts.models import RoleType

from .departments_admin import ROLE_HOME

# a role's standard workspace when no department assignment says otherwise
ROLE_ROUTE = {
    RoleType.SUPER_ADMIN: '/admin', RoleType.HOSPITAL_ADMIN: '/admin', RoleType.PATIENT: '/patient',
    RoleType.RECEPTION_SUPERVISOR: '/reception', RoleType.RECEPTIONIST: '/reception',
    RoleType.DOCTOR: '/doctor', RoleType.DOCTOR_ASSISTANT: '/assistant',
    RoleType.SURGEON: '/ot', RoleType.ANESTHETIST: '/ot', RoleType.OT_MANAGER: '/ot',
    RoleType.WARD_MANAGER: '/ipd', RoleType.NURSE: '/nurse', RoleType.HOUSEKEEPING: '/housekeeping',
    RoleType.PATHOLOGIST: '/lab/pathologist', RoleType.LAB_TECH: '/lab/technician',
    RoleType.RADIOLOGIST: '/radiology', RoleType.RADIOGRAPHER: '/radiology', RoleType.RADIOLOGY_FRONT_DESK: '/radiology',
    RoleType.HR_ADMIN: '/hr', RoleType.HR_EXECUTIVE: '/hr', RoleType.PAYROLL_OFFICER: '/hr',
    RoleType.PHARMACIST: '/pharmacy',
    RoleType.INVENTORY_MANAGER: '/inventory', RoleType.STOREKEEPER: '/inventory/store',
    RoleType.PROCUREMENT_OFFICER: '/inventory/procurement', RoleType.STOCK_CONTROLLER: '/inventory/control',
    RoleType.FINANCE_MANAGER: '/accounts', RoleType.ACCOUNTS_EXECUTIVE: '/accounts', RoleType.ACCOUNTS_SUPERVISOR: '/accounts',
    RoleType.ACCOUNTS_MANAGER: '/accounts', RoleType.FINANCE_CONTROLLER: '/accounts', RoleType.CFO: '/accounts',
    RoleType.INTERNAL_AUDITOR: '/accounts/audit', RoleType.AUDITOR: '/accounts/audit',
    RoleType.CASHIER: '/billing', RoleType.BILLING_SUPERVISOR: '/billing/supervisor', RoleType.BILLING_MANAGER: '/billing/supervisor',
    RoleType.BILLING_ADMIN: '/billing/admin',
}
# a Department Admin's workspace for each department
ADMIN_ROUTE = {
    'BILLING': '/billing/admin', 'ACCOUNTS': '/accounts', 'LAB': '/department/lab', 'INVENTORY': '/inventory/admin',
    'PHARMACY': '/department/pharmacy', 'OPD': '/department/opd', 'RADIOLOGY': '/radiology/admin', 'HR': '/hr', 'IPD_WARD': '/ipd',
    'EMERGENCY': '/emergency', 'SURGERY': '/ot', 'HOUSEKEEPING': '/housekeeping',
}
# departments whose own workspace every member works in, whatever their role (role -> route exceptions inside)
DEPARTMENT_ROUTE = {
    'IPD_WARD': ('/ipd', {RoleType.PHARMACIST: '/pharmacy?tab=ipd-requests'}),
    'HR': ('/hr', {}),
    'EMERGENCY': ('/emergency', {}),   # one live board for every ED role (emergency plan rule E3)
    'SURGERY': ('/ot', {}),            # the OT team (ot plan D5): surgeons, anaesthetists, OT nurses, recovery
}
UNAUTHORIZED = '/unauthorized'
# template (OPD-style) departments: the admin has the department workspace; everyone else works on the OPD desks,
# where the department's doctors appear like any OPD doctor (clinics.py)
CLINIC_ROUTE = {RoleType.DOCTOR: '/doctor', RoleType.SURGEON: '/doctor', RoleType.NURSE: '/nurse',
                RoleType.DOCTOR_ASSISTANT: '/assistant', RoleType.RECEPTIONIST: '/reception'}


def route_for(role, code, clinic_codes=()):
    """The workspace a person with `role` uses in department `code`."""
    if code in clinic_codes:
        return f'/clinic/{code}' if role == RoleType.DEPARTMENT_ADMIN else CLINIC_ROUTE.get(role, UNAUTHORIZED)
    if role == RoleType.DEPARTMENT_ADMIN:
        return ADMIN_ROUTE.get(code, f'/department/{code.lower()}')
    if code in DEPARTMENT_ROUTE:
        default, by_role = DEPARTMENT_ROUTE[code]
        return by_role.get(role, default)
    return ROLE_ROUTE.get(role, UNAUTHORIZED)


def workspaces(user, assignments):
    """[(code, name, route)] for every active assignment, primary first. Doctor-access Phase 4 (the department switcher):
    each destination once (two clinics that both open the OPD doctor desk are one entry, their names joined), and the
    person's own role desk is kept in the list when another posting comes first (a doctor posted to the OT keeps the
    OPD desk). Nobody gets a route their role and postings do not already open."""
    usual = ROLE_HOME.get(user.role)
    ordered = sorted(assignments, key=lambda a: a[0] != usual)  # stable: the role's usual department first, then oldest
    from .clinics import clinic_codes
    clinics = clinic_codes() if ordered else ()
    out, by_route = [], {}
    for code, name in ordered:
        route = route_for(user.role, code, clinics)
        if route == UNAUTHORIZED:
            continue
        if route in by_route:
            by_route[route]['name'] += f' · {name}'
            continue
        by_route[route] = {'code': code, 'name': name, 'route': route}
        out.append(by_route[route])
    desk = ROLE_ROUTE.get(user.role)
    if out and desk and user.role != RoleType.DEPARTMENT_ADMIN and desk not in by_route:
        out.append({'code': 'DESK', 'name': f'My desk ({RoleType(user.role).label})', 'route': desk})
    return out


def home_route(user, assignments):
    if not user or not user.is_active:
        return '/login'
    spaces = workspaces(user, assignments)
    if spaces:
        return spaces[0]['route']
    if user.role == RoleType.DEPARTMENT_ADMIN:
        return UNAUTHORIZED  # an admin of nothing: never guess a department
    return ROLE_ROUTE.get(user.role, UNAUTHORIZED)
