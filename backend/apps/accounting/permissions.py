"""
Role-based permission classes for the Accounts Department (F12).

Hierarchy & Access Rules:
- Non-finance roles (NURSE, DOCTOR, RECEPTIONIST, LAB_TECH, PHARMACIST, CASHIER, etc.) are blocked (403) from Accounts endpoints.
- AUDITOR / INTERNAL_AUDITOR have read-only access (GET, HEAD, OPTIONS) across financial records, journals, reports, and ledgers; writes are blocked (403).
- ACCOUNTS_EXECUTIVE: Maker role. Prepares journals, enters bills, reconciliations, receivables/payables. Cannot approve or close periods.
- ACCOUNTS_SUPERVISOR: Checker role (Level 2). Daily close, team task review, approvals up to supervisor limits.
- ACCOUNTS_MANAGER: Middle management (Level 3). Receivables review, high-value transaction review, budget control, cashflow projections.
- FINANCE_CONTROLLER: Controller governance (Level 4). Month-end close, period locks/reopens, payment batch release, bank freeze, tax returns, statement approvals.
- CFO: Executive strategy. Capex clearance, strategic risks, payment batch co-sign (> ₹1 Cr), board report pack approval and export.
- HOSPITAL_ADMIN / SUPER_ADMIN: Hospital-wide governance oversight.
"""
from rest_framework.permissions import BasePermission, SAFE_METHODS
from apps.accounts.models import RoleType

ADMIN_ROLES = {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}

# Finance roles by authority level
CFO_ROLES = {RoleType.CFO} | ADMIN_ROLES
CONTROLLER_ROLES = {RoleType.FINANCE_CONTROLLER, RoleType.FINANCE_MANAGER} | CFO_ROLES
MANAGER_ROLES = {RoleType.ACCOUNTS_MANAGER} | CONTROLLER_ROLES
SUPERVISOR_ROLES = {RoleType.ACCOUNTS_SUPERVISOR} | MANAGER_ROLES
EXECUTIVE_ROLES = {RoleType.ACCOUNTS_EXECUTIVE} | SUPERVISOR_ROLES

# Audit roles: read-only
AUDITOR_ROLES = {RoleType.AUDITOR, RoleType.INTERNAL_AUDITOR}

# All permitted accounts roles (including auditors for read)
ALL_ACCOUNTS_READERS = EXECUTIVE_ROLES | AUDITOR_ROLES


def get_user_role(user):
    if not user or not user.is_authenticated:
        return None
    return getattr(user, 'role', None)


class IsAccountsStaffOrReadOnly(BasePermission):
    """
    Standard Accounts operational endpoint permission:
    - Safe methods (GET, HEAD, OPTIONS) allowed for Accounts staff and Auditors.
    - Write methods (POST, PUT, PATCH, DELETE) allowed for Accounts staff (Executive and above).
    - Other hospital staff (Nurse, Doctor, etc.) receive 403.
    """
    message = 'Access restricted to Accounts Department personnel.'

    def has_permission(self, request, view):
        role = get_user_role(request.user)
        if not role:
            return False
        if getattr(request.user, 'is_superuser', False) or role in ADMIN_ROLES:
            return True
        if request.method in SAFE_METHODS:
            return role in ALL_ACCOUNTS_READERS
        return role in EXECUTIVE_ROLES


class IsAccountsSupervisorOrAbove(BasePermission):
    """
    Supervisor level governance (Daily close, routine approvals, team performance):
    - Write methods require ACCOUNTS_SUPERVISOR or higher.
    - Safe methods allowed for Supervisors/Managers/Controllers/CFO and Auditors.
    - Executives and non-finance roles are blocked (403).
    """
    message = 'Action requires Accounts Supervisor authority or above.'

    def has_permission(self, request, view):
        role = get_user_role(request.user)
        if not role:
            return False
        if getattr(request.user, 'is_superuser', False) or role in ADMIN_ROLES:
            return True
        if request.method in SAFE_METHODS:
            return role in (SUPERVISOR_ROLES | AUDITOR_ROLES)
        return role in SUPERVISOR_ROLES


class IsAccountsManagerOrAbove(BasePermission):
    """
    Manager level governance (High-value review, cashflow projection, budgets):
    - Write methods require ACCOUNTS_MANAGER or higher.
    - Safe methods allowed for Managers/Controllers/CFO and Auditors.
    - Supervisors, Executives and non-finance roles are blocked (403).
    """
    message = 'Action requires Accounts Manager authority or above.'

    def has_permission(self, request, view):
        role = get_user_role(request.user)
        if not role:
            return False
        if getattr(request.user, 'is_superuser', False) or role in ADMIN_ROLES:
            return True
        if request.method in SAFE_METHODS:
            return role in (MANAGER_ROLES | AUDITOR_ROLES)
        return role in MANAGER_ROLES


class IsFinanceControllerOrAbove(BasePermission):
    """
    Finance Controller level governance:
    - Month-end close, period lock/reopen, payment batch release, bank freeze, tax return approval.
    - Requires FINANCE_CONTROLLER or CFO.
    - Safe methods allowed for Controller, CFO, and Auditors.
    """
    message = 'Action requires Finance Controller authority or above.'

    def has_permission(self, request, view):
        role = get_user_role(request.user)
        if not role:
            return False
        if getattr(request.user, 'is_superuser', False) or role in ADMIN_ROLES:
            return True
        if request.method in SAFE_METHODS:
            return role in (CONTROLLER_ROLES | AUDITOR_ROLES)
        return role in CONTROLLER_ROLES


class IsCFOOnly(BasePermission):
    """
    CFO strategic operations:
    - CapEx approval, strategic risk directives, board pack approval & export, batch co-sign (> ₹1 Cr).
    - Requires CFO role (or Super Admin).
    - Auditors can read board pack / strategy in read-only mode.
    """
    message = 'Action requires Chief Financial Officer (CFO) authority.'

    def has_permission(self, request, view):
        role = get_user_role(request.user)
        if not role:
            return False
        if getattr(request.user, 'is_superuser', False) or role in ADMIN_ROLES:
            return True
        if request.method in SAFE_METHODS:
            return role in (CFO_ROLES | AUDITOR_ROLES)
        return role in CFO_ROLES


class IsAuditorOrFinanceReadOnly(BasePermission):
    """
    Audit & Compliance workspace:
    - Read-only for Auditors and Finance leaders.
    - Writes strictly forbidden (403) for all, maintaining WORM / read-only audit posture.
    """
    message = 'Auditor workspace is read-only.'

    def has_permission(self, request, view):
        role = get_user_role(request.user)
        if not role:
            return False
        if request.method not in SAFE_METHODS:
            return False
        return role in (ALL_ACCOUNTS_READERS | ADMIN_ROLES)
