"""Modules (client onboarding, decision D2): the built-in departments are switched on by the plan a hospital bought, not
built by hand. This file is the catalogue: what each module is, what it needs, and which departments, store locations
and cash counters belong to it. HospitalSetup.modules holds the keys that are on."""

# key: (name, always included, needs, [(department code, name, type)], [stock location codes], [billing counter codes], about)
CATALOGUE = {
    'FRONT_DESK': ('Front desk', True, [], [('RECEPTION', 'Front Desk & Reception', 'SUPPORT')], [], [],
                   'Registration, tokens and appointments'),
    'OPD': ('OPD', True, [], [('OPD', 'Outpatient Department', 'CLINICAL')], [], [],
            'Consultations; clinical departments are created from it'),
    'BILLING': ('Billing', True, [], [('BILLING', 'Billing & Cashier', 'SUPPORT')], [], [],
                'Prices, invoices, payments'),
    'ACCOUNTS': ('Accounts', True, [], [('ACCOUNTS', 'Accounts', 'SUPPORT')], [], [],
                 'Ledger, bank, approvals, payroll posting'),
    'HR': ('HR', True, [], [('HR', 'Human Resources', 'SUPPORT')], [], [],
           'Staff records, leave, attendance, payroll'),
    'INVENTORY': ('Central Inventory', False, [], [('INVENTORY', 'Central Inventory', 'SUPPORT')], ['CS', 'TRANSIT'], [],
                  'Stores, purchasing and stock'),
    'PHARMACY': ('Pharmacy', False, ['INVENTORY'], [('PHARMACY', 'Pharmacy', 'SUPPORT')],
                 ['PH-STORE', 'PH-CTR1', 'PH-CTR2', 'PH-VAULT'], ['PHARM-01', 'PHARM-02'], 'Dispensing and medicine stock'),
    'LAB': ('Lab', False, ['INVENTORY'], [('LAB', 'Diagnostic Laboratory', 'DIAGNOSTIC')], ['LAB-STORE'], [],
            'Tests, samples and reports'),
    'RADIOLOGY': ('Radiology', False, [], [('RADIOLOGY', 'Radiology & Imaging', 'DIAGNOSTIC')], ['RAD-STORE'], [],
                  'Scans, bookings and reports'),
    'EMERGENCY': ('Emergency', False, [], [('EMERGENCY', 'Emergency', 'CLINICAL')], [], ['ED-COUNTER'],
                  'Triage, emergency care and its cash desk'),
    'IPD': ('IPD', False, [], [('IPD_WARD', 'Inpatient Wards', 'INPATIENT'), ('HOUSEKEEPING', 'Housekeeping', 'SUPPORT')], [], [],
            'Wards, beds, admissions and housekeeping'),
    'OT': ('OT', False, ['IPD', 'INVENTORY'], [('SURGERY', 'Operation Theatre', 'CLINICAL')], ['OT-STORE'], [],
           'Theatres and surgery'),
}
ORDER = list(CATALOGUE)
ALWAYS = [k for k in ORDER if CATALOGUE[k][1]]
ADD_ONS = [k for k in ORDER if not CATALOGUE[k][1]]

PLANS = {
    'CLINIC': ('Clinic', ['PHARMACY', 'INVENTORY', 'LAB']),
    'HOSPITAL': ('Hospital', ['PHARMACY', 'INVENTORY', 'LAB', 'RADIOLOGY', 'IPD', 'EMERGENCY']),
    'FULL': ('Full', ['PHARMACY', 'INVENTORY', 'LAB', 'RADIOLOGY', 'IPD', 'EMERGENCY', 'OT']),
}


def name_of(key):
    return CATALOGUE[key][0]


def needs(key):
    return list(CATALOGUE[key][2])


def with_needs(keys):
    """The keys plus everything they need, in catalogue order, and the list of those that were added for a need."""
    on, added, todo = set(keys), [], list(keys)
    while todo:
        for n in needs(todo.pop()):
            if n not in on:
                on.add(n)
                added.append(n)
                todo.append(n)
    return [k for k in ORDER if k in on], [k for k in ORDER if k in added]


def resolve(plan, extras=()):
    """(modules on, modules added because another needs them) for a plan and the extra add-ons asked for."""
    if plan not in PLANS:
        raise ValueError('Choose a plan.')
    unknown = [e for e in extras if e not in ADD_ONS]
    if unknown:
        raise ValueError(f"Not an add-on module: {', '.join(unknown)}.")
    return with_needs(ALWAYS + PLANS[plan][1] + list(extras))


def departments_of(keys):
    return [d for k in ORDER if k in keys for d in CATALOGUE[k][3]]


def locations_of(keys):
    return [c for k in keys for c in CATALOGUE[k][4]]


def counters_of(keys):
    return [c for k in keys for c in CATALOGUE[k][5]]


def catalogue_for_form():
    return [{'key': k, 'name': v[0], 'always': v[1], 'needs': v[2], 'about': v[6]} for k, v in CATALOGUE.items()]


def plans_for_form():
    return [{'key': k, 'name': v[0], 'modules': with_needs(ALWAYS + v[1])[0]} for k, v in PLANS.items()]
