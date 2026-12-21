"""Who may do what in HR (hr-plan §10.6). Enforced on the server, per data category.

Role holders come from the HR roles. Anyone else — the interim HR Admin in particular — holds a capability only
through an active, named HrAuthorityGrant. The Hospital Admin role alone grants nothing in HR. A Department Admin sees
the general fields of their own department's workers, read only."""
from apps.accounts.models import RoleType

CAPABILITIES = {
    'hr.view_general': 'See workers (general HR details)',
    'hr.edit_general': 'Change workers\' general HR details and create workers',
    'hr.confirm_record': 'Confirm a draft worker record',
    'hr.view_identity': 'See identity details (date of birth, address, PAN, Aadhaar last 4)',
    'hr.edit_identity': 'Change identity details',
    'hr.view_bank': 'See bank details',
    'hr.edit_bank': 'Change bank details',
    'hr.manage_grants': 'Grant, end and hand over HR authority',
    # Phase 2 (hr-plan §11)
    'hr.manage_onboarding': 'Manage onboarding tasks, complete onboarding and activate worker login',
    'hr.upload_documents': 'Upload worker personal and employment documents',
    'hr.view_documents': 'View worker personal and employment documents',
    # Phase 3 (hr-plan §12)
    'hr.manage_leave': 'Manage leave policies, quotas, and decide escalated leave requests',
    'hr.view_leave_balances': 'View worker leave quotas, balances and ledger',
    # Phase 4 (hr-plan §13)
    'hr.manage_attendance': 'Manage hospital attendance sheets, manual entries and corrections',
    'hr.view_attendance': 'View daily attendance registers, workforce tracking and statistics',
    # Phase 5 (hr-plan §14)
    'hr.manage_credentials': 'Manage hospital statutory credential types and staff credentials',
    'hr.view_credentials': 'View staff credential registries, expiry timeline and compliance',
    'hr.verify_credentials': 'Verify and approve staff submitted credential certificates and renewals',
    # Phase 6 (hr-plan §15)
    'hr.manage_recruitment': 'Manage job requisitions, candidate pipeline, interviews, and offers',
    'hr.approve_headcount': 'Sanction new headcount and approve job requisitions (Hospital Admin / HR Admin)',
    'hr.view_recruitment': 'View job requisitions, candidate pipeline, and recruitment analytics',
    # Phase 7 (hr-plan §16)
    'hr.manage_exits': 'Manage worker exit lifecycle, notice periods, and clearance checklists',
    'hr.approve_exit': 'Authorize resignations and final employee access revocation (Hospital Admin / HR Admin)',
    'hr.sign_clearance': 'Sign off or flag departmental property, keys, registers and dues',
    'hr.view_exit_restricted': 'View confidential exit interview feedback and restricted exit reasons',
    # Phase 8 (hr-plan §17)
    'hr.manage_compensation': 'Configure worker salary structures, allowances, and statutory applicability',
    'hr.view_compensation': 'View confidential worker salary structures, CTC, and individual compensation',
    'hr.run_payroll': 'Generate draft monthly payroll calculations, compute LOP, and review runs (Maker)',
    'hr.approve_payroll': 'Authorize audited payroll runs and send the payroll journal to Accounts for approval (Checker)',
    # Phase 9 (hr-plan §18)
    'hr.manage_appraisals': 'Configure appraisal cycles, normalize ratings and oversee reviews',
    'hr.view_appraisals': 'View worker appraisal evaluations and performance ratings',
    'hr.manage_training': 'Manage hospital training catalog, CME programs and schedule sessions',
    'hr.view_training': 'View training programs, scheduled sessions and worker attendance',
    'hr.view_analytics': 'View executive workforce analytics, retention, attrition and compliance trends',
}
ROLE_CAPABILITIES = {
    RoleType.HR_ADMIN: set(CAPABILITIES),
    RoleType.HR_EXECUTIVE: {
        'hr.view_general', 'hr.edit_general', 'hr.manage_onboarding', 'hr.upload_documents',
        'hr.view_documents', 'hr.view_leave_balances', 'hr.view_attendance',
        'hr.view_credentials', 'hr.verify_credentials',
        'hr.manage_recruitment', 'hr.view_recruitment',
        'hr.manage_exits', 'hr.sign_clearance',
        'hr.view_appraisals', 'hr.manage_training', 'hr.view_training', 'hr.view_analytics',
    },
    RoleType.HOSPITAL_ADMIN: {
        'hr.approve_headcount', 'hr.view_recruitment',
        'hr.approve_exit', 'hr.view_exit_restricted', 'hr.sign_clearance',
        # no hr.approve_payroll (Accounts approves and posts payroll) and no hr.view_compensation: the plan gives the
        # Hospital Admin oversight summaries, not individual salaries
        'hr.view_appraisals', 'hr.view_training', 'hr.view_analytics',
    },
    RoleType.DEPARTMENT_ADMIN: {
        'hr.sign_clearance', 'hr.view_appraisals', 'hr.view_training', 'hr.view_analytics',
    },
    RoleType.PAYROLL_OFFICER: {
        'hr.view_general', 'hr.view_bank', 'hr.manage_compensation', 'hr.view_compensation', 'hr.run_payroll',
        'hr.view_attendance', 'hr.view_leave_balances',   # read only: loss-of-pay comes from attendance and leave
    },
    RoleType.FINANCE_CONTROLLER: {'hr.approve_payroll', 'hr.view_compensation'},
    RoleType.CFO: {'hr.approve_payroll', 'hr.view_compensation'},
}
# granted to the interim HR Admin by default; identity and bank stay unassigned until a real HR Admin (decided 29 Oct 2026)
INTERIM_DEFAULT = [
    'hr.view_general', 'hr.edit_general', 'hr.confirm_record', 'hr.manage_grants',
    'hr.manage_onboarding', 'hr.upload_documents', 'hr.view_documents',
    'hr.manage_leave', 'hr.view_leave_balances',
    'hr.manage_attendance', 'hr.view_attendance',
    'hr.manage_credentials', 'hr.view_credentials', 'hr.verify_credentials',
    'hr.manage_recruitment', 'hr.approve_headcount', 'hr.view_recruitment',
    'hr.manage_exits', 'hr.approve_exit', 'hr.sign_clearance',
    # no salary or payroll capabilities: the interim holder is the Hospital Admin, who gets summaries, not salaries
    'hr.manage_appraisals', 'hr.view_appraisals', 'hr.manage_training', 'hr.view_training', 'hr.view_analytics',
]
RESTRICTED = {
    'hr.view_identity', 'hr.edit_identity', 'hr.view_bank', 'hr.edit_bank',
    'hr.view_exit_restricted', 'hr.view_compensation', 'hr.manage_compensation',
    'hr.manage_appraisals', 'hr.view_appraisals',
    # security fix AUD-17: payroll and handing on grant rights also need the HR Admin (or a Super Admin)
    'hr.run_payroll', 'hr.approve_payroll', 'hr.manage_grants',
}
# never granted to a Hospital Admin, by anyone (decision 3 Nov 2026: no payroll or salary access)
PAYROLL_CAPS = {'hr.run_payroll', 'hr.approve_payroll', 'hr.view_compensation', 'hr.manage_compensation'}
HR_ROLES = set(ROLE_CAPABILITIES)


def capabilities_of(user):
    if not user or not getattr(user, 'is_authenticated', False) or not user.is_active:
        return set()
    caps = set(ROLE_CAPABILITIES.get(user.role, set()))
    from .models import HrAuthorityGrant
    caps |= set(HrAuthorityGrant.objects.filter(user=user, ended_at__isnull=True).values_list('capability', flat=True))
    return caps


def holds(user, capability):
    return capability in capabilities_of(user)


def require(user, capability):
    if not holds(user, capability):
        raise PermissionError(f'{CAPABILITIES[capability]}: you do not hold this HR authority.')


def department_scope(user):
    """Departments whose workers a Department Admin may see (general fields, read only); empty for everyone else."""
    if getattr(user, 'role', None) != RoleType.DEPARTMENT_ADMIN:
        return []
    from apps.organization.models import StaffDepartmentAssignment
    return list(StaffDepartmentAssignment.objects.filter(user=user, is_active=True, department__is_active=True).values_list('department__code', flat=True))


# The HR sections (screens) a person may open, from their capabilities and department scope. The HR workspace menu is
# built from this list only, so changing someone's capabilities changes their menu; every endpoint still checks itself.
SECTION_RULES = [
    ('overview', set(), True),
    ('directory', {'hr.view_general'}, True),
    ('recruitment', {'hr.manage_recruitment', 'hr.view_recruitment', 'hr.approve_headcount'}, False),
    ('onboarding', {'hr.manage_onboarding'}, True),
    ('leave', {'hr.manage_leave', 'hr.view_leave_balances'}, True),
    ('attendance', {'hr.manage_attendance', 'hr.view_attendance'}, True),
    ('credentials', {'hr.manage_credentials', 'hr.view_credentials', 'hr.verify_credentials'}, True),
    ('exits', {'hr.manage_exits', 'hr.approve_exit', 'hr.sign_clearance'}, False),
    ('payroll', {'hr.run_payroll', 'hr.approve_payroll', 'hr.view_compensation', 'hr.manage_compensation'}, False),
    ('appraisals', {'hr.manage_appraisals', 'hr.view_appraisals', 'hr.manage_training', 'hr.view_training', 'hr.view_analytics'}, False),
    ('authority', {'hr.manage_grants'}, False),
]


def sections(user, caps=None):
    """Section keys in menu order. `overview` needs any HR capability or a department scope; a rule's third value lets
    a Department Admin open that section for their own department (the endpoint scopes the data)."""
    caps = capabilities_of(user) if caps is None else caps
    scoped = bool(department_scope(user))
    admin = getattr(user, 'role', None) in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN)
    if not (caps or scoped or admin):
        return []
    keys = [key for key, needs, dept_ok in SECTION_RULES if not needs or caps & needs or (dept_ok and scoped)]
    # doctor-access Phase 5 (decided 6 Nov 2026): HR Admin and HR Executive raise posting requests (the Hospital Admin
    # decides them); a role rule, like the request endpoint itself (organization/access_requests.py)
    if getattr(user, 'role', None) in (RoleType.HR_ADMIN, RoleType.HR_EXECUTIVE):
        keys.insert(keys.index('onboarding') + 1 if 'onboarding' in keys else len(keys), 'postings')
    return keys
