"""Who holds which hospital-wide authority (hospital-admin plan, phase 5).

One list instead of role checks scattered through the code. HR is deferred: until an HR role exists, the Hospital
Admin holds the staff authorities below. When HR is introduced, add its role to those sets here; nothing else changes.
Financial limits are proposed by hospital management or Finance and approved only by Finance (CFO / Finance Controller).
"""
from apps.accounts.models import RoleType

ADMINS = {RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}

CAPABILITIES = {
    'approve_new_joiner': {
        'label': "Approve a new joiner's login and initiate onboarding",
        'roles': ADMINS | {RoleType.HR_ADMIN},
        'note': 'Hospital Admin authorizes headcount; HR approves and initiates onboarding.',
    },
    'decide_escalated_leave': {
        'label': "Decide leave the department admin cannot (their own, waiting too long, or policy exception)",
        'roles': ADMINS | {RoleType.HR_ADMIN},
        'note': 'Hospital Admin and HR Admin hold this.',
    },
    'decide_attendance_correction': {
        'label': "Decide an attendance correction or regularization request",
        'roles': ADMINS | {RoleType.HR_ADMIN, RoleType.DEPARTMENT_ADMIN},
        'note': 'Department Admin for department staff; HR Admin for escalations and hospital-wide.',
    },
    'propose_financial_limit': {
        'label': 'Propose an approval limit (or confirm the current one) for Finance to approve',
        'roles': ADMINS | {RoleType.CFO, RoleType.FINANCE_CONTROLLER, RoleType.FINANCE_MANAGER},
        'note': 'Hospital management or Finance proposes; the amount stays provisional until Finance approves it.',
    },
    'approve_financial_limit': {
        'label': 'Approve an approval limit (makes it final)',
        'roles': {RoleType.CFO, RoleType.FINANCE_CONTROLLER},
        'note': 'Finance, in consultation with hospital management; never the person who proposed it.',
    },
    'sanction_job_requisition': {
        'label': 'Sanction a departmental vacancy requisition and authorise headcount',
        'roles': {RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.HR_ADMIN},
        'note': 'Hospital Admin or HR Admin authorises the creation of a new or replacement position.',
    },
    'approve_worker_exit': {
        'label': 'Approve worker resignation / exit and authorize final access revocation',
        'roles': {RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.HR_ADMIN},
        'note': 'Hospital Admin or HR Admin approves worker departure and revokes system access.',
    },
    'approve_payroll_run': {
        'label': 'Authorize audited monthly payroll run and post double-entry journal to General Ledger',
        'roles': {RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.CFO, RoleType.FINANCE_CONTROLLER},
        'note': 'Finance or Hospital leadership authorizes salary disbursement and ledger posting.',
    },
}


def holds(user, capability):
    if not user or not getattr(user, 'is_authenticated', False) or not getattr(user, 'is_active', False):
        return False
    roles = CAPABILITIES[capability]['roles']
    has_role = getattr(user, 'role', '') in roles or (user.is_superuser and RoleType.SUPER_ADMIN in roles)
    if has_role:
        return True
    if capability == 'approve_new_joiner':
        from apps.hr import access as hr_access
        return hr_access.holds(user, 'hr.manage_onboarding')
    if capability == 'decide_escalated_leave':
        from apps.hr import access as hr_access
        return hr_access.holds(user, 'hr.manage_leave')
    if capability == 'decide_attendance_correction':
        from apps.hr import access as hr_access
        return hr_access.holds(user, 'hr.manage_attendance')
    if capability == 'verify_staff_credential':
        from apps.hr import access as hr_access
        return hr_access.holds(user, 'hr.verify_credentials')
    if capability == 'sanction_job_requisition':
        from apps.hr import access as hr_access
        return hr_access.holds(user, 'hr.approve_headcount')
    if capability == 'approve_worker_exit':
        from apps.hr import access as hr_access
        return hr_access.holds(user, 'hr.approve_exit')
    if capability == 'approve_payroll_run':
        from apps.hr import access as hr_access
        return hr_access.holds(user, 'hr.approve_payroll')
    return False


def require(user, capability):
    if not holds(user, capability):
        names = ', '.join(sorted(RoleType(r).label for r in CAPABILITIES[capability]['roles']))
        raise PermissionError(f'{CAPABILITIES[capability]["label"]}: only {names}.')


def listing():
    from apps.accounts.models import User
    out = []
    for key, c in CAPABILITIES.items():
        people = User.objects.filter(is_active=True, role__in=c['roles']).order_by('first_name')
        out.append({'key': key, 'label': c['label'], 'note': c['note'],
                    'roles': [{'role': r, 'label': RoleType(r).label} for r in sorted(c['roles'])],
                    'holders': [{'id': str(u.id), 'name': u.get_full_name() or u.username, 'role': RoleType(u.role).label} for u in people]})
    return out
