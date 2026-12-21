import { RoleType } from '../../types';

export interface HospitalFacility {
  id: string;
  code: string;
  name: string;
  shortName: string;
  campusName: string;
  type: string;
  city: string;
  badge: string;
  tagline: string;
}

export type StaffCadre =
  | 'doctor'
  | 'nurse'
  | 'assistant'
  | 'receptionist'
  | 'technician'
  | 'admin'
  | 'pathologist'
  | 'pharmacist'
  | 'opd_pharmacist'
  | 'ipd_pharmacist'
  | 'inventory_manager'
  | 'storekeeper'
  | 'procurement_officer'
  | 'stock_controller'
  | 'billing_admin'
  | 'billing_supervisor'
  | 'cashier'
  | 'insurance_coordinator'
  | 'accounts_admin'
  | 'finance_manager'
  | 'internal_auditor'
  | 'accounts_executive'
  | 'accounts_supervisor'
  | 'accounts_manager'
  | 'finance_controller'
  | 'cfo'
  | 'hr_admin'
  | 'hr_executive'
  | 'payroll_officer'
  | 'ward_manager'
  | 'discharge_coordinator'
  | 'mrd_officer'
  | 'housekeeping'
  | 'staff';   // a role with no group of its own (decision 10 Nov 2026: every posted login shows)

export interface CadreMeta {
  key: StaffCadre;
  label: string;
  pluralLabel: string;
  iconKey: string;
  badgeColor: string;
}

export const CADRE_METADATA: Record<StaffCadre, CadreMeta> = {
  staff: {
    key: 'staff',
    label: 'Other staff',
    pluralLabel: 'Other staff',
    iconKey: 'Users',
    badgeColor: '#475569',
  },
  doctor: {
    key: 'doctor',
    label: 'Doctor / Consultant',
    pluralLabel: 'Doctors',
    iconKey: 'Stethoscope',
    badgeColor: '#0284c7',
  },
  pathologist: {
    key: 'pathologist',
    label: 'Consultant Pathologist',
    pluralLabel: 'Pathologists',
    iconKey: 'Microscope',
    badgeColor: '#7c3aed',
  },
  nurse: {
    key: 'nurse',
    label: 'Staff Nurse',
    pluralLabel: 'Nurses',
    iconKey: 'Activity',
    badgeColor: '#10b981',
  },
  assistant: {
    key: 'assistant',
    label: 'Doctor Clinical Assistant',
    pluralLabel: 'Assistants',
    iconKey: 'UserCheck',
    badgeColor: '#f59e0b',
  },
  receptionist: {
    key: 'receptionist',
    label: 'Front Desk / Intake',
    pluralLabel: 'Reception',
    iconKey: 'UserPlus',
    badgeColor: '#0d9488',
  },
  technician: {
    key: 'technician',
    label: 'Diagnostic Tech / Pharmacist',
    pluralLabel: 'Techs & Rx',
    iconKey: 'FlaskConical',
    badgeColor: '#8b5cf6',
  },
  admin: {
    key: 'admin',
    label: 'Department Administrator',
    pluralLabel: 'Administration',
    iconKey: 'ShieldCheck',
    badgeColor: '#059669',
  },
  pharmacist: {
    key: 'pharmacist',
    label: 'Pharmacist',
    pluralLabel: 'Pharmacists',
    iconKey: 'Pill',
    badgeColor: '#0284c7',
  },
  opd_pharmacist: {
    key: 'opd_pharmacist',
    label: 'Pharmacist',
    pluralLabel: 'Pharmacists',
    iconKey: 'Pill',
    badgeColor: '#0284c7',
  },
  ipd_pharmacist: {
    key: 'ipd_pharmacist',
    label: 'Pharmacist',
    pluralLabel: 'Pharmacists',
    iconKey: 'Pill',
    badgeColor: '#0284c7',
  },
  inventory_manager: {
    key: 'inventory_manager',
    label: 'Inventory Manager',
    pluralLabel: 'Inventory Manager',
    iconKey: 'Package',
    badgeColor: '#f97316',
  },
  storekeeper: {
    key: 'storekeeper',
    label: 'Storekeeper',
    pluralLabel: 'Storekeepers',
    iconKey: 'Package',
    badgeColor: '#ea580c',
  },
  procurement_officer: {
    key: 'procurement_officer',
    label: 'Procurement Officer',
    pluralLabel: 'Procurement',
    iconKey: 'FileText',
    badgeColor: '#7c3aed',
  },
  stock_controller: {
    key: 'stock_controller',
    label: 'Stock Controller',
    pluralLabel: 'Stock Control',
    iconKey: 'ShieldCheck',
    badgeColor: '#0f766e',
  },
  billing_admin: {
    key: 'billing_admin',
    label: 'Billing Admin',
    pluralLabel: 'Billing Admin',
    iconKey: 'ShieldCheck',
    badgeColor: '#059669',
  },
  billing_supervisor: {
    key: 'billing_supervisor',
    label: 'Billing Supervisor',
    pluralLabel: 'Supervisor',
    iconKey: 'UserCheck',
    badgeColor: '#2563eb',
  },
  cashier: {
    key: 'cashier',
    label: 'Billing Executive',
    pluralLabel: 'Cashier / OPD',
    iconKey: 'Receipt',
    badgeColor: '#10b981',
  },
  insurance_coordinator: {
    key: 'insurance_coordinator',
    label: 'IPD & TPA Billing',
    pluralLabel: 'IPD & TPA',
    iconKey: 'FileText',
    badgeColor: '#8b5cf6',
  },
  accounts_executive: {
    key: 'accounts_executive',
    label: 'Accounts Executive',
    pluralLabel: 'Executive (Maker)',
    iconKey: 'Receipt',
    badgeColor: '#0284c7',
  },
  accounts_supervisor: {
    key: 'accounts_supervisor',
    label: 'Accounts Supervisor',
    pluralLabel: 'Supervisor (Checker)',
    iconKey: 'UserCheck',
    badgeColor: '#2563eb',
  },
  accounts_manager: {
    key: 'accounts_manager',
    label: 'Accounts Manager',
    pluralLabel: 'Accounts Manager',
    iconKey: 'FileSpreadsheet',
    badgeColor: '#059669',
  },
  finance_controller: {
    key: 'finance_controller',
    label: 'Finance Controller',
    pluralLabel: 'Finance Controller',
    iconKey: 'ShieldCheck',
    badgeColor: '#7c3aed',
  },
  cfo: {
    key: 'cfo',
    label: 'Chief Financial Officer',
    pluralLabel: 'CFO Office',
    iconKey: 'TrendingUp',
    badgeColor: '#dc2626',
  },
  accounts_admin: {
    key: 'accounts_admin',
    label: 'Chief Accounts Officer',
    pluralLabel: 'Accounts Admin',
    iconKey: 'ShieldCheck',
    badgeColor: '#0284c7',
  },
  finance_manager: {
    key: 'finance_manager',
    label: 'Finance & Tax Accountant',
    pluralLabel: 'Finance & Tax',
    iconKey: 'FileSpreadsheet',
    badgeColor: '#059669',
  },
  internal_auditor: {
    key: 'internal_auditor',
    label: 'Internal Financial Auditor',
    pluralLabel: 'Auditors',
    iconKey: 'ScrollText',
    badgeColor: '#d97706',
  },
  hr_admin: {
    key: 'hr_admin',
    label: 'Chief HR Officer / HR Admin',
    pluralLabel: 'HR Admin',
    iconKey: 'ShieldCheck',
    badgeColor: '#059669',
  },
  hr_executive: {
    key: 'hr_executive',
    label: 'HR Executive (Talent & Ops)',
    pluralLabel: 'HR Executive',
    iconKey: 'UserCheck',
    badgeColor: '#0284c7',
  },
  payroll_officer: {
    key: 'payroll_officer',
    label: 'Payroll & Compensation Officer',
    pluralLabel: 'Payroll & Comp',
    iconKey: 'Receipt',
    badgeColor: '#10b981',
  },
  ward_manager: {
    key: 'ward_manager',
    label: 'Ward & Bed Operations Manager',
    pluralLabel: 'Ward Managers',
    iconKey: 'BedDouble',
    badgeColor: '#6366f1',
  },
  discharge_coordinator: {
    key: 'discharge_coordinator',
    label: 'Discharge Desk Sister',
    pluralLabel: 'Discharge Desk',
    iconKey: 'KeyRound',
    badgeColor: '#059669',
  },
  mrd_officer: {
    key: 'mrd_officer',
    label: 'MRD Custodian & ICD Coder',
    pluralLabel: 'MRD Archive',
    iconKey: 'ScrollText',
    badgeColor: '#d97706',
  },
  housekeeping: {
    key: 'housekeeping',
    label: 'Housekeeping',
    pluralLabel: 'Housekeeping',
    iconKey: 'Sparkles',
    badgeColor: '#06b6d4',
  },
};

export interface DemoStaffAccount {
  id: string;
  employeeId: string;
  name: string;
  designation: string;
  role: RoleType;
  cadre: StaffCadre;
  email: string;
  targetRoute: string;
  badge: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  avatarInitials: string;
}

export interface DepartmentNode {
  id: string;
  code: string;
  name: string;
  shortName: string;
  category: 'admin' | 'clinical' | 'emergency' | 'diagnostic' | 'support';
  iconKey: string;
  accentColor: string;
  bgLight: string;
  borderLight: string;
  badge: string;
  description: string;
  operatingHours: string;
  defaultRole: RoleType;
  defaultRoute: string;
  demoAccounts: DemoStaffAccount[];
}

export const HOSPITAL_FACILITIES: HospitalFacility[] = [
  {
    id: 'hosp-north-main',
    code: 'HOSP-NC-01',
    name: 'North Central Memorial Hospital',
    shortName: 'North Central Hospital',
    campusName: 'Main Campus (Central Tower & Pavilions)',
    type: 'Tertiary Care Teaching Hospital',
    city: 'Metro Medical District',
    badge: 'Primary Campus',
    tagline: '500+ Beds • 24/7 Level 1 Trauma Center',
  },
  {
    id: 'hosp-north-cardio',
    code: 'HOSP-NC-02',
    name: 'North Heart & Vascular Specialty Pavilion',
    shortName: 'North Heart Center',
    campusName: 'Cardiovascular Surgery Pavilion',
    type: 'Specialized Cardiac Institute',
    city: 'South Medical Quad',
    badge: 'Cardiac Specialty',
    tagline: 'CCU • Cath Labs • Advanced Arrhythmia Suite',
  },
  {
    id: 'hosp-north-ambulatory',
    code: 'HOSP-NC-03',
    name: 'Northmark Ambulatory & Day Surgery Care',
    shortName: 'Northmark Ambulatory',
    campusName: 'West Gateway Plaza',
    type: 'Outpatient & Day Surgery Block',
    city: 'West Suburbs Hub',
    badge: 'Ambulatory Care',
    tagline: 'Rapid OPD • Minor Surgeries • High-Speed Lab',
  },
];

export const DEPARTMENT_LOGIN_NODES: DepartmentNode[] = [
  {
    id: 'dept-opd',
    code: 'OPD',
    name: 'Outpatient Department (OPD)',
    shortName: 'OPD Clinic',
    category: 'clinical',
    iconKey: 'Stethoscope',
    accentColor: '#0284c7',
    bgLight: 'rgba(2, 132, 199, 0.08)',
    borderLight: 'rgba(2, 132, 199, 0.25)',
    badge: 'Clinical OPD',
    description: 'Consultations, SOAP clinical notes, token queues & e-prescriptions',
    operatingHours: '08:00 - 20:00 (Mon - Sat)',
    defaultRole: RoleType.DOCTOR,
    defaultRoute: '/doctor',
    demoAccounts: [
      {
        id: 'demo-opd-doc',
        employeeId: 'EMP-DOC-101',
        name: 'Dr. Sarah Jenkins',
        designation: 'Attending Physician (Chamber 101)',
        role: RoleType.DOCTOR,
        cadre: 'doctor',
        email: 'doctor@northhospital.com',
        targetRoute: '/doctor',
        badge: 'Physician',
        departmentId: 'dept-opd',
        departmentCode: 'OPD',
        departmentName: 'Outpatient Department (OPD)',
        avatarInitials: 'SJ',
      },
      {
        id: 'demo-opd-nur',
        employeeId: 'EMP-NUR-001',
        name: 'Nurse Priya Sharma',
        designation: 'Pre-Consultation Triage Staff Nurse',
        role: RoleType.NURSE,
        cadre: 'nurse',
        email: 'nurse@northhospital.com',
        targetRoute: '/nurse?tab=triage-queue',
        badge: 'OPD Triage',
        departmentId: 'dept-opd',
        departmentCode: 'OPD',
        departmentName: 'Outpatient Department (OPD)',
        avatarInitials: 'PS',
      },
      {
        id: 'demo-opd-ast',
        employeeId: 'EMP-AST-204',
        name: 'Dev Sharma',
        designation: 'Doctor Clinical Assistant (Chamber Desk)',
        role: RoleType.DOCTOR_ASSISTANT,
        cadre: 'assistant',
        email: 'assistant@northhospital.com',
        targetRoute: '/assistant',
        badge: 'Chamber Desk',
        departmentId: 'dept-opd',
        departmentCode: 'OPD',
        departmentName: 'Outpatient Department (OPD)',
        avatarInitials: 'DS',
      },
      {
        id: 'demo-opd-adm',
        employeeId: 'EMP-OPD-ADM',
        name: 'Dr. Sarah Jenkins',
        designation: 'OPD Department Head & Admin',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'admin',
        email: 'opd.admin@northhospital.com',
        targetRoute: '/department/opd',
        badge: 'OPD Admin',
        departmentId: 'dept-opd',
        departmentCode: 'OPD',
        departmentName: 'Outpatient Department (OPD)',
        avatarInitials: 'SJ',
      },
    ],
  },
  {
    id: 'dept-ipd',
    code: 'IPD',
    name: 'Inpatient Department (IPD)',
    shortName: 'Inpatient Care',
    category: 'clinical',
    iconKey: 'BedDouble',
    accentColor: '#6366f1',
    bgLight: 'rgba(99, 102, 241, 0.08)',
    borderLight: 'rgba(99, 102, 241, 0.25)',
    badge: '8 Station Suite',
    description: 'Ward bed board, clinical rounds, e-MAR charting, multi-gate discharge, housekeeping & MRD',
    operatingHours: '24/7 Inpatient Pavilion & ICUs',
    defaultRole: RoleType.WARD_MANAGER,
    defaultRoute: '/ipd',
    demoAccounts: [
      {
        id: 'demo-ipd-mgr',
        employeeId: 'EMP-IPD-001',
        name: 'Dr. Robert Vance',
        designation: 'Ward Bed Operations Manager',
        role: RoleType.WARD_MANAGER,
        cadre: 'ward_manager',
        email: 'ipd@northhospital.com',
        targetRoute: '/ipd',
        badge: 'Ward Head',
        departmentId: 'dept-ipd',
        departmentCode: 'IPD',
        departmentName: 'Inpatient Department (IPD)',
        avatarInitials: 'RV',
      },
      {
        id: 'demo-ipd-nur',
        employeeId: 'EMP-IPD-NUR',
        name: 'Nurse Kavita Verma',
        designation: 'Ward Charge Nurse & e-MAR Sister In-Charge',
        role: RoleType.NURSE,
        cadre: 'nurse',
        email: 'nurse.ipd@northhospital.com',
        targetRoute: '/ipd',
        badge: 'Charge Nurse',
        departmentId: 'dept-ipd',
        departmentCode: 'IPD',
        departmentName: 'Inpatient Department (IPD)',
        avatarInitials: 'KV',
      },
      {
        id: 'demo-ipd-doc',
        employeeId: 'EMP-IPD-DOC',
        name: 'Dr. Anand Joshi',
        designation: 'Senior Inpatient Consultant (Critical Care)',
        role: RoleType.DOCTOR,
        cadre: 'doctor',
        email: 'doctor.ipd@northhospital.com',
        targetRoute: '/ipd',
        badge: 'Consultant',
        departmentId: 'dept-ipd',
        departmentCode: 'IPD',
        departmentName: 'Inpatient Department (IPD)',
        avatarInitials: 'AJ',
      },
      {
        id: 'demo-ipd-disc',
        employeeId: 'EMP-IPD-DISC',
        name: 'Sister Sunita Rao',
        designation: 'Multi-Gate Discharge & Gate Pass Desk Sister',
        role: RoleType.WARD_MANAGER,
        cadre: 'discharge_coordinator',
        email: 'discharge.ipd@northhospital.com',
        targetRoute: '/ipd',
        badge: 'Discharge Desk',
        departmentId: 'dept-ipd',
        departmentCode: 'IPD',
        departmentName: 'Inpatient Department (IPD)',
        avatarInitials: 'SR',
      },
      {
        id: 'demo-ipd-mrd',
        employeeId: 'EMP-IPD-MRD',
        name: 'Pooja Deshmukh',
        designation: 'MRD Custodian & Statutory ICD-10 Coding Lead',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'mrd_officer',
        email: 'mrd.ipd@northhospital.com',
        targetRoute: '/ipd',
        badge: 'MRD Archive',
        departmentId: 'dept-ipd',
        departmentCode: 'IPD',
        departmentName: 'Inpatient Department (IPD)',
        avatarInitials: 'PD',
      },
      {
        id: 'demo-ipd-bill',
        employeeId: 'EMP-IPD-BILL',
        name: 'David Miller',
        designation: 'IPD Running Ledger, 24-Hr Bed Accrual & TPA Desk',
        role: RoleType.CASHIER,
        cadre: 'cashier',
        email: 'billing.ipd@northhospital.com',
        targetRoute: '/ipd',
        badge: 'IPD Cashier',
        departmentId: 'dept-ipd',
        departmentCode: 'IPD',
        departmentName: 'Inpatient Department (IPD)',
        avatarInitials: 'DM',
      },
      {
        id: 'demo-ipd-adm',
        employeeId: 'EMP-IPD-ADM',
        name: 'Dr. Ramesh Gupta',
        designation: 'Inpatient Department Head & Medical Superintendent',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'admin',
        email: 'admin.ipd@northhospital.com',
        targetRoute: '/ipd',
        badge: 'Dept Head',
        departmentId: 'dept-ipd',
        departmentCode: 'IPD',
        departmentName: 'Inpatient Department (IPD)',
        avatarInitials: 'RG',
      },
    ],
  },
  {
    id: 'dept-admin',
    code: 'ADMIN',
    name: 'Hospital Admin & Executive',
    shortName: 'Hospital Admin',
    category: 'admin',
    iconKey: 'ShieldCheck',
    accentColor: '#059669',
    bgLight: 'rgba(5, 150, 105, 0.08)',
    borderLight: 'rgba(5, 150, 105, 0.25)',
    badge: 'Executive',
    description: 'Hospital governance, master setups, buildings & staff directory',
    operatingHours: '08:00 - 18:00 (Corporate)',
    defaultRole: RoleType.HOSPITAL_ADMIN,
    defaultRoute: '/admin',
    demoAccounts: [
      {
        id: 'demo-adm-01',
        employeeId: 'EMP-ADM-001',
        name: 'Dr. Harsh Vardhan',
        designation: 'Hospital Director & Medical Administrator',
        role: RoleType.HOSPITAL_ADMIN,
        cadre: 'admin',
        email: 'admin@northhospital.com',
        targetRoute: '/admin',
        badge: 'Director',
        departmentId: 'dept-admin',
        departmentCode: 'ADMIN',
        departmentName: 'Hospital Admin & Executive',
        avatarInitials: 'HV',
      },
      {
        id: 'demo-adm-02',
        employeeId: 'EMP-ADM-002',
        name: 'Elena Rostova',
        designation: 'Enterprise Super Admin & Audit Lead',
        role: RoleType.SUPER_ADMIN,
        cadre: 'admin',
        email: 'admin@northhospital.com',
        targetRoute: '/admin',
        badge: 'Super Admin',
        departmentId: 'dept-admin',
        departmentCode: 'ADMIN',
        departmentName: 'Hospital Admin & Executive',
        avatarInitials: 'ER',
      },
    ],
  },
  {
    id: 'dept-hr',
    code: 'HR',
    name: 'Human Resources & People Operations',
    shortName: 'Human Resources',
    category: 'admin',
    iconKey: 'Users',
    accentColor: '#8b5cf6',
    bgLight: 'rgba(139, 92, 246, 0.08)',
    borderLight: 'rgba(139, 92, 246, 0.25)',
    badge: 'People Ops',
    description: 'Workforce records, onboarding, biometric attendance, leaves, payroll & performance appraisals',
    operatingHours: '08:30 - 18:00 (Corporate HR)',
    defaultRole: RoleType.HR_ADMIN,
    defaultRoute: '/hr',
    demoAccounts: [
      {
        id: 'demo-hr-adm',
        employeeId: 'EMP-HR-001',
        name: 'Dr. Ananya Roy',
        designation: 'Chief Human Resources Officer (CHRO) & Director',
        role: RoleType.HR_ADMIN,
        cadre: 'hr_admin',
        email: 'hr.admin@northhospital.com',
        targetRoute: '/hr',
        badge: 'CHRO · HR Admin',
        departmentId: 'dept-hr',
        departmentCode: 'HR',
        departmentName: 'Human Resources & People Operations',
        avatarInitials: 'AR',
      },
      {
        id: 'demo-hr-exec',
        employeeId: 'EMP-HR-002',
        name: 'Vikram Malhotra',
        designation: 'Senior HR Executive (Talent, Onboarding & Shifts)',
        role: RoleType.HR_EXECUTIVE,
        cadre: 'hr_executive',
        email: 'hr.executive@northhospital.com',
        targetRoute: '/hr',
        badge: 'Talent & Ops',
        departmentId: 'dept-hr',
        departmentCode: 'HR',
        departmentName: 'Human Resources & People Operations',
        avatarInitials: 'VM',
      },
      {
        id: 'demo-hr-pay',
        employeeId: 'EMP-HR-003',
        name: 'Neha Kapoor',
        designation: 'Payroll Officer & Compensation Specialist',
        role: RoleType.PAYROLL_OFFICER,
        cadre: 'payroll_officer',
        email: 'payroll.officer@northhospital.com',
        targetRoute: '/hr',
        badge: 'Payroll & Comp',
        departmentId: 'dept-hr',
        departmentCode: 'HR',
        departmentName: 'Human Resources & People Operations',
        avatarInitials: 'NK',
      },
      {
        id: 'demo-hr-hod',
        employeeId: 'EMP-HR-HOD',
        name: 'Suresh Nambiar',
        designation: 'HR Department Head & Admin',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'admin',
        email: 'hr.hod@northhospital.com',
        targetRoute: '/hr',
        badge: 'HR HOD',
        departmentId: 'dept-hr',
        departmentCode: 'HR',
        departmentName: 'Human Resources & People Operations',
        avatarInitials: 'SN',
      },
    ],
  },
  {
    // bed-management Phase 2 (decision 10 Nov 2026): Housekeeping is its own department (IPD bed cleaning first)
    id: 'dept-housekeeping',
    code: 'HOUSEKEEPING',
    name: 'Housekeeping',
    shortName: 'Housekeeping',
    category: 'support',
    iconKey: 'Sparkles',
    accentColor: '#0891b2',
    bgLight: 'rgba(8, 145, 178, 0.08)',
    borderLight: 'rgba(8, 145, 178, 0.25)',
    badge: 'Cleaning',
    description: 'Bed and area cleaning: IPD wards first, then OT, Emergency and OPD',
    operatingHours: '24/7 Housekeeping',
    defaultRole: RoleType.HOUSEKEEPING,
    defaultRoute: '/housekeeping',
    demoAccounts: ([
      ['staff', 'EMP-HK-01', 'Santosh Kumar', 'Housekeeping (IPD wards)', RoleType.HOUSEKEEPING, 'housekeeping', 'clean.ipd@northhospital.com', 'Housekeeping', 'SK'],
      ['admin', 'EMP-HK-ADM', 'Meena Iyer', 'Housekeeping Admin', RoleType.DEPARTMENT_ADMIN, 'admin', 'housekeeping.admin@northhospital.com', 'Housekeeping Admin', 'MI'],
    ] as const).map(([key, employeeId, name, designation, role, cadre, email, badge, avatarInitials]) => ({
      id: `demo-hk-${key}`, employeeId, name, designation, role, cadre, email, targetRoute: '/housekeeping', badge,
      departmentId: 'dept-housekeeping', departmentCode: 'HOUSEKEEPING', departmentName: 'Housekeeping', avatarInitials,
    })),
  },
  {
    id: 'dept-reception',
    code: 'RECEPTION',
    name: 'Front Desk & Reception',
    shortName: 'Reception',
    category: 'support',
    iconKey: 'UserPlus',
    accentColor: '#0d9488',
    bgLight: 'rgba(13, 148, 136, 0.08)',
    borderLight: 'rgba(13, 148, 136, 0.25)',
    badge: 'Front Desk',
    description: 'Patient check-in, token generation, demographic registration & scheduling',
    operatingHours: '24/7 Front Reception',
    defaultRole: RoleType.RECEPTIONIST,
    defaultRoute: '/reception',
    demoAccounts: [
      {
        id: 'demo-rec-01',
        employeeId: 'EMP-REC-001',
        name: 'Emma FrontDesk',
        designation: 'Lead Receptionist & Patient Intake',
        role: RoleType.RECEPTIONIST,
        cadre: 'receptionist',
        email: 'reception@northhospital.com',
        targetRoute: '/reception',
        badge: 'Front Desk',
        departmentId: 'dept-reception',
        departmentCode: 'RECEPTION',
        departmentName: 'Front Desk & Reception',
        avatarInitials: 'EF',
      },
      {
        id: 'demo-rec-sup',
        employeeId: 'EMP-REC-SUP',
        name: 'Marcus Brody',
        designation: 'Front Office Operations Supervisor',
        role: RoleType.RECEPTION_SUPERVISOR,
        cadre: 'receptionist',
        email: 'reception.supervisor@northhospital.com',
        targetRoute: '/reception',
        badge: 'Supervisor',
        departmentId: 'dept-reception',
        departmentCode: 'RECEPTION',
        departmentName: 'Front Desk & Reception',
        avatarInitials: 'MB',
      },
    ],
  },
  {
    id: 'dept-emergency',
    code: 'EMERGENCY',
    name: 'Emergency & Trauma (ER)',
    shortName: 'ER / Trauma',
    category: 'emergency',
    iconKey: 'Activity',
    accentColor: '#e11d48',
    bgLight: 'rgba(225, 29, 72, 0.08)',
    borderLight: 'rgba(225, 29, 72, 0.25)',
    badge: '6 Role Live Board',
    description: 'Zero-gate arrival, one-tap triage, live bay board with timers, Code Blue & patient identification',
    operatingHours: '24/7 Immediate Response',
    defaultRole: RoleType.NURSE,
    defaultRoute: '/emergency',
    // the 6 logins created by `seed_emergency_logins` (emergency plan phase 1)
    demoAccounts: ([
      ['reception', 'EMP-ED-REC', 'Neha Sharma', 'ED Registration Desk', RoleType.RECEPTIONIST, 'receptionist', 'reception.ed@northhospital.com', 'Registration', 'NS'],
      ['triage', 'EMP-ED-TRI', 'Nurse Priya Nair', 'ED Triage Nurse', RoleType.NURSE, 'nurse', 'triage.ed@northhospital.com', 'Triage', 'PN'],
      ['nurse', 'EMP-ED-NUR', 'Nurse Arjun Menon', 'ED Staff Nurse', RoleType.NURSE, 'nurse', 'nurse.ed@northhospital.com', 'ED Nurse', 'AM'],
      ['doctor', 'EMP-ED-DOC', 'Dr. Vikram Singh', 'Emergency Physician (CMO)', RoleType.DOCTOR, 'doctor', 'doctor.ed@northhospital.com', 'ED Doctor', 'VS'],
      ['billing', 'EMP-ED-BIL', 'Rahul Bose', 'ED Billing Counter', RoleType.CASHIER, 'cashier', 'billing.ed@northhospital.com', 'ED Billing', 'RB'],
      ['admin', 'EMP-ED-ADM', 'Meera Iyer', 'Emergency In-Charge', RoleType.DEPARTMENT_ADMIN, 'admin', 'admin.ed@northhospital.com', 'ED In-Charge', 'MI'],
    ] as const).map(([key, employeeId, name, designation, role, cadre, email, badge, avatarInitials]) => ({
      id: `demo-ed-${key}`, employeeId, name, designation, role, cadre, email, targetRoute: '/emergency', badge,
      departmentId: 'dept-emergency', departmentCode: 'EMERGENCY', departmentName: 'Emergency & Trauma (ER)', avatarInitials,
    })),
  },
  {
    id: 'dept-ot',
    code: 'OT',
    name: 'Operation Theatre (OT Suite)',
    shortName: 'Surgical OT',
    category: 'clinical',
    iconKey: 'Scissors',
    accentColor: '#d97706',
    bgLight: 'rgba(217, 119, 6, 0.08)',
    borderLight: 'rgba(217, 119, 6, 0.25)',
    badge: 'Surgeries',
    description: 'Surgical schedule, WHO surgical safety checklists & PACU recovery',
    operatingHours: '24/7 Elective & Emergency OT',
    defaultRole: RoleType.SURGEON,
    defaultRoute: '/ot',
    // the OT team (seed_ot): every role that works the theatre list, each with its own login
    demoAccounts: ([
      ['surg', 'EMP-SURG-01', 'Dr. Michael Chang', 'Consultant Surgeon', RoleType.SURGEON, 'doctor', 'surgeon@northhospital.com', 'Surgeon', 'MC'],
      ['anes', 'EMP-ANES-01', 'Dr. Vivek Rao', 'Consultant Anaesthetist', RoleType.ANESTHETIST, 'doctor', 'anaesthetist@northhospital.com', 'Anaesthetist', 'VR'],
      ['nurse', 'EMP-OT-NUR', 'Nurse Meera Pillai', 'OT Scrub / Circulating Nurse', RoleType.NURSE, 'nurse', 'ot.nurse@northhospital.com', 'OT Nurse', 'MP'],
      ['recovery', 'EMP-OT-REC', 'Nurse Asha Thomas', 'Recovery (PACU) Nurse', RoleType.NURSE, 'nurse', 'recovery@northhospital.com', 'Recovery', 'AT'],
      ['manager', 'EMP-OT-MGR', 'Lata Menon', 'OT Manager (theatre schedule)', RoleType.OT_MANAGER, 'admin', 'ot.manager@northhospital.com', 'OT Manager', 'LM'],
      ['admin', 'EMP-OT-ADM', 'Suresh Nair', 'OT In-Charge', RoleType.DEPARTMENT_ADMIN, 'admin', 'ot.admin@northhospital.com', 'OT Admin', 'SN'],
    ] as const).map(([key, employeeId, name, designation, role, cadre, email, badge, avatarInitials]) => ({
      id: `demo-ot-${key}`, employeeId, name, designation, role, cadre, email, targetRoute: '/ot', badge,
      departmentId: 'dept-ot', departmentCode: 'OT', departmentName: 'Operation Theatre (OT Suite)', avatarInitials,
    })),
  },
  {
    id: 'dept-icu',
    code: 'ICU',
    name: 'Intensive Care Unit (ICU / CCU)',
    shortName: 'Intensive Care',
    category: 'emergency',
    iconKey: 'HeartPulse',
    accentColor: '#7c3aed',
    bgLight: 'rgba(124, 58, 237, 0.08)',
    borderLight: 'rgba(124, 58, 237, 0.25)',
    badge: 'Critical Care',
    description: 'Ventilator management, 1:1 nurse monitoring, central telemetry & arterial lines',
    operatingHours: '24/7 Critical Monitoring',
    defaultRole: RoleType.DOCTOR,
    defaultRoute: '/doctor',
    demoAccounts: [
      {
        id: 'demo-icu-doc',
        employeeId: 'EMP-ICU-001',
        name: 'Dr. Michael Chang',
        designation: 'Intensivist & Critical Care Specialist',
        role: RoleType.DOCTOR,
        cadre: 'doctor',
        email: 'doctor@northhospital.com',
        targetRoute: '/doctor',
        badge: 'Intensivist',
        departmentId: 'dept-icu',
        departmentCode: 'ICU',
        departmentName: 'Intensive Care Unit (ICU / CCU)',
        avatarInitials: 'MC',
      },
      {
        id: 'demo-icu-nur',
        employeeId: 'EMP-ICU-NUR',
        name: 'Nurse Clara Adams',
        designation: 'Lead Critical Care / CCU Specialist Nurse',
        role: RoleType.NURSE,
        cadre: 'nurse',
        email: 'nurse@northhospital.com',
        targetRoute: '/nurse',
        badge: 'CCU Nurse',
        departmentId: 'dept-icu',
        departmentCode: 'ICU',
        departmentName: 'Intensive Care Unit (ICU / CCU)',
        avatarInitials: 'CA',
      },
    ],
  },
  {
    id: 'dept-billing',
    code: 'BILLING',
    name: 'Patient Billing & Cashier Desk',
    shortName: 'Billing & Cashier',
    category: 'support',
    iconKey: 'Receipt',
    accentColor: '#16a34a',
    bgLight: 'rgba(22, 163, 74, 0.08)',
    borderLight: 'rgba(22, 163, 74, 0.25)',
    badge: 'Cashier Counter',
    description: 'Cash counter, OPD token settlement, IPD running bills & discharge clearance',
    operatingHours: '24/7 Cashier Counter',
    defaultRole: RoleType.CASHIER,
    defaultRoute: '/billing',
    demoAccounts: [
      {
        id: 'demo-bill-adm',
        employeeId: 'EMP-BILL-ADM',
        name: 'Anita Desai',
        designation: 'Head of Billing & Revenue Operations',
        role: RoleType.BILLING_ADMIN,
        cadre: 'billing_admin',
        email: 'billing.admin@northhospital.com',
        targetRoute: '/billing/admin',
        badge: 'Billing Admin',
        departmentId: 'dept-billing',
        departmentCode: 'BILLING',
        departmentName: 'Patient Billing & Cashier Desk',
        avatarInitials: 'AD',
      },
      {
        id: 'demo-bill-sup',
        employeeId: 'EMP-BILL-SUP',
        name: 'Vikramaditya Rao',
        designation: 'Billing Shift Supervisor & Auditor',
        role: RoleType.BILLING_SUPERVISOR,
        cadre: 'billing_supervisor',
        email: 'billing.supervisor@northhospital.com',
        targetRoute: '/billing/supervisor',
        badge: 'Supervisor',
        departmentId: 'dept-billing',
        departmentCode: 'BILLING',
        departmentName: 'Patient Billing & Cashier Desk',
        avatarInitials: 'VR',
      },
      {
        id: 'demo-bill-cash',
        employeeId: 'EMP-CASH-01',
        name: 'Ritu Verma',
        designation: 'Senior OPD Cashier & Billing Executive',
        role: RoleType.CASHIER,
        cadre: 'cashier',
        email: 'cashier@northhospital.com',
        targetRoute: '/billing',
        badge: 'Cashier',
        departmentId: 'dept-billing',
        departmentCode: 'BILLING',
        departmentName: 'Patient Billing & Cashier Desk',
        avatarInitials: 'RV',
      },
      {
        id: 'demo-bill-tpa',
        employeeId: 'EMP-BILL-TPA',
        name: 'David Miller',
        designation: 'IPD & TPA Insurance Billing Officer',
        role: RoleType.CASHIER,
        cadre: 'insurance_coordinator',
        email: 'billing@northhospital.com',
        targetRoute: '/billing/ipd',
        badge: 'IPD & TPA',
        departmentId: 'dept-billing',
        departmentCode: 'BILLING',
        departmentName: 'Patient Billing & Cashier Desk',
        avatarInitials: 'DM',
      },
    ],
  },
  {
    id: 'dept-accounts',
    code: 'ACCOUNTS',
    name: 'Accounts & Financial Governance',
    shortName: 'Accounts & Finance',
    category: 'admin',
    iconKey: 'Building2',
    accentColor: '#0284c7',
    bgLight: 'rgba(2, 132, 199, 0.08)',
    borderLight: 'rgba(2, 132, 199, 0.25)',
    badge: 'Finance Desk',
    description: 'Hospital general ledger, revenue analytics, tax & GST filings, period close & audit trails',
    operatingHours: '09:00 - 18:00 (Corporate)',
    defaultRole: RoleType.FINANCE_MANAGER,
    defaultRoute: '/accounts',
    demoAccounts: [
      {
        id: 'demo-acc-ae',
        employeeId: 'EMP-ACC-AE',
        name: 'Priya Nair',
        designation: 'Accounts Executive & Voucher Maker',
        role: RoleType.ACCOUNTS_EXECUTIVE,
        cadre: 'accounts_executive',
        email: 'priya.nair@northhospital.com',
        targetRoute: '/accounts',
        badge: 'Maker · AE-01',
        departmentId: 'dept-accounts',
        departmentCode: 'ACCOUNTS',
        departmentName: 'Accounts & Financial Governance',
        avatarInitials: 'PN',
      },
      {
        id: 'demo-acc-as',
        employeeId: 'EMP-ACC-AS',
        name: 'Rahul Menon',
        designation: 'Accounts Supervisor & First Checker',
        role: RoleType.ACCOUNTS_SUPERVISOR,
        cadre: 'accounts_supervisor',
        email: 'rahul.menon@northhospital.com',
        targetRoute: '/accounts',
        badge: 'Checker · AS-01',
        departmentId: 'dept-accounts',
        departmentCode: 'ACCOUNTS',
        departmentName: 'Accounts & Financial Governance',
        avatarInitials: 'RM',
      },
      {
        id: 'demo-acc-am',
        employeeId: 'EMP-ACC-AM',
        name: 'Kavita Shah',
        designation: 'Accounts Manager (Receivables & Payables Control)',
        role: RoleType.ACCOUNTS_MANAGER,
        cadre: 'accounts_manager',
        email: 'kavita.shah@northhospital.com',
        targetRoute: '/accounts',
        badge: 'Ops Control · AM-01',
        departmentId: 'dept-accounts',
        departmentCode: 'ACCOUNTS',
        departmentName: 'Accounts & Financial Governance',
        avatarInitials: 'KS',
      },
      {
        id: 'demo-acc-fc',
        employeeId: 'EMP-ACC-FC',
        name: 'Anil Verma',
        designation: 'Finance Controller & Chief Accounts Officer',
        role: RoleType.FINANCE_CONTROLLER,
        cadre: 'finance_controller',
        email: 'anil.verma@northhospital.com',
        targetRoute: '/accounts',
        badge: 'Controller · FC-01',
        departmentId: 'dept-accounts',
        departmentCode: 'ACCOUNTS',
        departmentName: 'Accounts & Financial Governance',
        avatarInitials: 'AV',
      },
      {
        id: 'demo-acc-cfo',
        employeeId: 'EMP-ACC-CFO',
        name: 'Meera Rao',
        designation: 'Chief Financial Officer (CFO & Board Strategy)',
        role: RoleType.CFO,
        cadre: 'cfo',
        email: 'meera.rao@northhospital.com',
        targetRoute: '/accounts',
        badge: 'CFO · Board Strategy',
        departmentId: 'dept-accounts',
        departmentCode: 'ACCOUNTS',
        departmentName: 'Accounts & Financial Governance',
        avatarInitials: 'MR',
      },
      {
        id: 'demo-acc-aud',
        employeeId: 'EMP-ACC-AUD',
        name: 'Arun Mehta',
        designation: 'Senior Financial Auditor (Sharma & Associates)',
        role: RoleType.AUDITOR,
        cadre: 'internal_auditor',
        email: 'auditor@northhospital.com',
        targetRoute: '/accounts',
        badge: 'Statutory Auditor · AUD',
        departmentId: 'dept-accounts',
        departmentCode: 'ACCOUNTS',
        departmentName: 'Accounts & Financial Governance',
        avatarInitials: 'AM',
      },
    ],
  },
  {
    id: 'dept-lab',
    code: 'LAB',
    name: 'Diagnostic Laboratory',
    shortName: 'Pathology Lab',
    category: 'diagnostic',
    iconKey: 'FlaskConical',
    accentColor: '#0891b2',
    bgLight: 'rgba(8, 145, 178, 0.08)',
    borderLight: 'rgba(8, 145, 178, 0.25)',
    badge: 'Diagnostics',
    description: '8-step specimen pipeline, automated analyzers, barcodes & digital sign-off',
    operatingHours: '24/7 Pathology & Stat Lab',
    defaultRole: RoleType.LAB_TECH,
    defaultRoute: '/lab',
    demoAccounts: [
      {
        id: 'demo-lab-adm',
        employeeId: 'EMP-LAB-ADM',
        name: 'Dr. Marcus Vance',
        designation: 'Laboratory Director & Department Admin',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'admin',
        email: 'lab.admin@northhospital.com',
        targetRoute: '/department/lab',
        badge: 'Lab Admin',
        departmentId: 'lab',
        departmentCode: 'LAB',
        departmentName: 'Diagnostic Laboratory',
        avatarInitials: 'MV',
      },
      {
        id: 'demo-lab-doc',
        employeeId: 'EMP-PATH-01',
        name: 'Dr. Kavitha Menon',
        designation: 'Consultant Clinical Pathologist & Hematologist',
        role: RoleType.PATHOLOGIST,
        cadre: 'pathologist',
        email: 'pathologist@northhospital.com',
        targetRoute: '/lab/pathologist',
        badge: 'Pathologist',
        departmentId: 'lab',
        departmentCode: 'LAB',
        departmentName: 'Diagnostic Laboratory',
        avatarInitials: 'KM',
      },
      {
        id: 'demo-lab-tech',
        employeeId: 'EMP-LAB-01',
        name: 'Sarah Connor',
        designation: 'Senior Medical Lab Technologist (Bio-Chem)',
        role: RoleType.LAB_TECH,
        cadre: 'technician',
        email: 'lab@northhospital.com',
        targetRoute: '/lab/technician',
        badge: 'Lab Tech',
        departmentId: 'lab',
        departmentCode: 'LAB',
        departmentName: 'Diagnostic Laboratory',
        avatarInitials: 'SC',
      },
    ],
  },
  {
    id: 'dept-pharmacy',
    code: 'PHARMACY',
    name: 'Pharmacy & Dispensing Counter',
    shortName: 'Pharmacy',
    category: 'support',
    iconKey: 'Pill',
    accentColor: '#db2777',
    bgLight: 'rgba(219, 39, 119, 0.08)',
    borderLight: 'rgba(219, 39, 119, 0.25)',
    badge: 'Dispensing',
    description: 'Prescription queue, formulary barcode validation, dosage checking & billing',
    operatingHours: '24/7 Central Pharmacy',
    defaultRole: RoleType.PHARMACIST,
    defaultRoute: '/pharmacy',
    demoAccounts: [
      {
        id: 'demo-pharm-adm',
        employeeId: 'EMP-PH-ADM',
        name: 'Dr. Pooja Shah',
        designation: 'Pharmacy Admin · Chief Pharmacist',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'admin',
        email: 'dr.pooja.shah@northhospital.com',
        targetRoute: '/department/pharmacy',
        badge: 'Pharmacy Admin',
        departmentId: 'pharmacy',
        departmentCode: 'PHARMACY',
        departmentName: 'Pharmacy Department & Central Stores',
        avatarInitials: 'PS',
      },
      {
        id: 'demo-pharm-02',
        employeeId: 'EMP-PHARM-02',
        name: 'Arjun Varma',
        designation: 'Senior Clinical Pharmacist · Dispensing & Ward Supply',
        role: RoleType.PHARMACIST,
        cadre: 'pharmacist',
        email: 'arjun.varma@northhospital.com',
        targetRoute: '/pharmacy/opd',
        badge: 'Pharmacist',
        departmentId: 'dept-pharmacy',
        departmentCode: 'PHARMACY',
        departmentName: 'Pharmacy & Dispensing Counter',
        avatarInitials: 'AV',
      },
      {
        id: 'demo-pharm-03',
        employeeId: 'EMP-PHARM-03',
        name: 'Sneha Nair',
        designation: 'Clinical Pharmacist · Ward Supply & Dispensing',
        role: RoleType.PHARMACIST,
        cadre: 'pharmacist',
        email: 'sneha.nair@northhospital.com',
        targetRoute: '/pharmacy/ipd',
        badge: 'Pharmacist',
        departmentId: 'dept-pharmacy',
        departmentCode: 'PHARMACY',
        departmentName: 'Pharmacy & Dispensing Counter',
        avatarInitials: 'SN',
      },
    ],
  },
  {
    id: 'dept-inventory',
    code: 'INVENTORY',
    name: 'Central Inventory & Stores',
    shortName: 'Central Stores',
    category: 'support',
    iconKey: 'Package',
    accentColor: '#f97316',
    bgLight: 'rgba(249, 115, 22, 0.08)',
    borderLight: 'rgba(249, 115, 22, 0.25)',
    badge: 'Inventory',
    description: 'One stock ledger for every store: requisitions, transfers, purchasing, counts & expiry',
    operatingHours: '08:00 - 20:00 · Central Store',
    defaultRole: RoleType.INVENTORY_MANAGER,
    defaultRoute: '/inventory',
    demoAccounts: [
      {
        id: 'demo-inv-mgr',
        employeeId: 'EMP-INV-01',
        name: 'Rajesh Kumar',
        designation: 'Central Store & Inventory Manager',
        role: RoleType.INVENTORY_MANAGER,
        cadre: 'inventory_manager',
        email: 'rajesh.kumar@northhospital.com',
        targetRoute: '/inventory',
        badge: 'Inventory Mgr',
        departmentId: 'dept-inventory',
        departmentCode: 'INVENTORY',
        departmentName: 'Central Inventory & Stores',
        avatarInitials: 'RK',
      },
      {
        id: 'demo-inv-sk',
        employeeId: 'EMP-INV-02',
        name: 'Suresh Patil',
        designation: 'Storekeeper · Central Store',
        role: RoleType.STOREKEEPER,
        cadre: 'storekeeper',
        email: 'storekeeper@northhospital.com',
        targetRoute: '/inventory/store',
        badge: 'Storekeeper',
        departmentId: 'dept-inventory',
        departmentCode: 'INVENTORY',
        departmentName: 'Central Inventory & Stores',
        avatarInitials: 'SP',
      },
      {
        id: 'demo-inv-proc',
        employeeId: 'EMP-INV-03',
        name: 'Meera Iyer',
        designation: 'Procurement Officer · Central Purchasing',
        role: RoleType.PROCUREMENT_OFFICER,
        cadre: 'procurement_officer',
        email: 'procurement@northhospital.com',
        targetRoute: '/inventory/procurement',
        badge: 'Procurement',
        departmentId: 'dept-inventory',
        departmentCode: 'INVENTORY',
        departmentName: 'Central Inventory & Stores',
        avatarInitials: 'MI',
      },
      {
        id: 'demo-inv-sc',
        employeeId: 'EMP-INV-04',
        name: 'Farhan Qureshi',
        designation: 'Stock Controller · Counts & variances',
        role: RoleType.STOCK_CONTROLLER,
        cadre: 'stock_controller',
        email: 'stockcontrol@northhospital.com',
        targetRoute: '/inventory/control',
        badge: 'Stock Control',
        departmentId: 'dept-inventory',
        departmentCode: 'INVENTORY',
        departmentName: 'Central Inventory & Stores',
        avatarInitials: 'FQ',
      },
      {
        id: 'demo-inv-adm',
        employeeId: 'EMP-INV-ADM',
        name: 'Kavya Menon',
        designation: 'Head of Materials Management · Department Admin',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'admin',
        email: 'inventory.admin@northhospital.com',
        targetRoute: '/inventory/admin',
        badge: 'Inventory Admin',
        departmentId: 'dept-inventory',
        departmentCode: 'INVENTORY',
        departmentName: 'Central Inventory & Stores',
        avatarInitials: 'KM',
      },
    ],
  },
  {
    id: 'dept-radiology',
    code: 'RADIOLOGY',
    name: 'Radiology & Imaging Sciences',
    shortName: 'Radiology',
    category: 'diagnostic',
    iconKey: 'Radio',
    accentColor: '#9333ea',
    bgLight: 'rgba(147, 51, 234, 0.08)',
    borderLight: 'rgba(147, 51, 234, 0.25)',
    badge: 'Imaging',
    description: 'Digital X-Ray, Multi-slice CT, High-field MRI, Ultrasound & PACS integration',
    operatingHours: '24/7 Emergency Radiology',
    defaultRole: RoleType.RADIOGRAPHER,
    defaultRoute: '/radiology',
    demoAccounts: [
      {
        id: 'demo-radio-adm',
        employeeId: 'EMP-RAD-ADM',
        name: 'Dr. Arvind Rao',
        designation: 'Head of Radiology & Department Admin',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'admin',
        email: 'radiology.admin@northhospital.com',
        targetRoute: '/radiology/admin',
        badge: 'Radiology Admin',
        departmentId: 'dept-radiology',
        departmentCode: 'RADIOLOGY',
        departmentName: 'Radiology & Imaging Sciences',
        avatarInitials: 'AR',
      },
      {
        id: 'demo-radio-01',
        employeeId: 'EMP-RAD-01',
        name: 'Dr. Meera Iyer',
        designation: 'Consultant Radiologist',
        role: RoleType.RADIOLOGIST,
        cadre: 'doctor',
        email: 'radiologist@northhospital.com',
        targetRoute: '/radiology',
        badge: 'Radiologist',
        departmentId: 'dept-radiology',
        departmentCode: 'RADIOLOGY',
        departmentName: 'Radiology & Imaging Sciences',
        avatarInitials: 'MI',
      },
      {
        id: 'demo-radio-tech',
        employeeId: 'EMP-RAD-02',
        name: 'Kiran Patil',
        designation: 'Radiographer / Imaging Technologist',
        role: RoleType.RADIOGRAPHER,
        cadre: 'technician',
        email: 'radiographer@northhospital.com',
        targetRoute: '/radiology',
        badge: 'Radiographer',
        departmentId: 'dept-radiology',
        departmentCode: 'RADIOLOGY',
        departmentName: 'Radiology & Imaging Sciences',
        avatarInitials: 'KP',
      },
      {
        id: 'demo-radio-desk',
        employeeId: 'EMP-RAD-03',
        name: 'Neha Joshi',
        designation: 'Radiology Front Desk',
        role: RoleType.RADIOLOGY_FRONT_DESK,
        cadre: 'receptionist',
        email: 'radiology.desk@northhospital.com',
        targetRoute: '/radiology',
        badge: 'Front Desk',
        departmentId: 'dept-radiology',
        departmentCode: 'RADIOLOGY',
        departmentName: 'Radiology & Imaging Sciences',
        avatarInitials: 'NJ',
      },
    ],
  },
  {
    id: 'dept-cardiology',
    code: 'DEPT-CARDIO',
    name: 'Cardiology & Cardiovascular Sciences',
    shortName: 'Cardiology',
    category: 'clinical',
    iconKey: 'HeartPulse',
    accentColor: '#ef4444',
    bgLight: 'rgba(239, 68, 68, 0.08)',
    borderLight: 'rgba(239, 68, 68, 0.25)',
    badge: 'Pavilion Station',
    description: 'Tertiary cardiac OPD, CCU telemetry wards, cath labs & rapid triage bay',
    operatingHours: '24/7 Tertiary Cardiac Care',
    defaultRole: RoleType.DEPARTMENT_ADMIN,
    defaultRoute: '/department/dept-cardiology',
    demoAccounts: [
      {
        id: 'demo-card-doc',
        employeeId: 'DOC-CARDIO-101',
        name: 'Dr. Arthur Vance',
        designation: 'Department Head & Interventional Cardiologist',
        role: RoleType.DEPARTMENT_ADMIN,
        cadre: 'doctor',
        email: 'cardio.admin@northhospital.com',
        targetRoute: '/department/dept-cardiology',
        badge: 'Cardio HOD',
        departmentId: 'dept-cardiology',
        departmentCode: 'DEPT-CARDIO',
        departmentName: 'Cardiology & Cardiovascular Sciences',
        avatarInitials: 'AV',
      },
      {
        id: 'demo-card-nur',
        employeeId: 'EMP-CARD-NUR',
        name: 'Nurse Clara Adams',
        designation: 'Cardiac Telemetry & CCU Specialist Nurse',
        role: RoleType.NURSE,
        cadre: 'nurse',
        email: 'nurse@northhospital.com',
        targetRoute: '/nurse?tab=triage-queue',
        badge: 'CCU Nurse',
        departmentId: 'dept-cardiology',
        departmentCode: 'DEPT-CARDIO',
        departmentName: 'Cardiology & Cardiovascular Sciences',
        avatarInitials: 'CA',
      },
    ],
  },
];

// Helper to find staff by either employeeId or email
export function findDemoStaffByCredential(identifier: string): DemoStaffAccount | undefined {
  const query = identifier.trim().toLowerCase();
  for (const dept of DEPARTMENT_LOGIN_NODES) {
    const match = dept.demoAccounts.find(
      (a) =>
        a.employeeId.toLowerCase() === query ||
        a.email.toLowerCase() === query ||
        (a.email.split('@')[0] && a.email.split('@')[0].toLowerCase() === query)
      // exact matches only (11 Nov 2026): a part of a name ("RAJ") once matched "Rajesh Kumar" and signed in the wrong person
    );
    if (match) return match;
  }
  // Common aliases for IPD
  if (
    query === 'ipd' ||
    query === 'ward manager' ||
    query === 'ward head' ||
    query === 'robert vance' ||
    query === 'dr. robert vance' ||
    query === 'emp-ipd-001'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-ipd')?.demoAccounts.find((a) => a.id === 'demo-ipd-mgr');
  }
  if (
    query === 'ipd_nurse' ||
    query === 'ipd nurse' ||
    query === 'charge nurse' ||
    query === 'kavita verma' ||
    query === 'nurse kavita' ||
    query === 'emp-ipd-nur' ||
    query === 'nurse.ipd@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-ipd')?.demoAccounts.find((a) => a.id === 'demo-ipd-nur');
  }
  if (
    query === 'ipd_doctor' ||
    query === 'ipd doctor' ||
    query === 'anand joshi' ||
    query === 'dr. anand joshi' ||
    query === 'dr anand joshi' ||
    query === 'emp-ipd-doc' ||
    query === 'doctor.ipd@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-ipd')?.demoAccounts.find((a) => a.id === 'demo-ipd-doc');
  }
  if (
    query === 'ipd_discharge' ||
    query === 'discharge' ||
    query === 'discharge sister' ||
    query === 'sunita rao' ||
    query === 'sister sunita rao' ||
    query === 'emp-ipd-disc' ||
    query === 'discharge.ipd@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-ipd')?.demoAccounts.find((a) => a.id === 'demo-ipd-disc');
  }
  if (
    query === 'ipd_clean' ||
    query === 'clean' ||
    query === 'housekeeping' ||
    query === 'santosh kumar' ||
    query === 'emp-ipd-clean' ||
    query === 'clean.ipd@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-ipd')?.demoAccounts.find((a) => a.id === 'demo-ipd-clean');
  }
  if (
    query === 'ipd_mrd' ||
    query === 'mrd' ||
    query === 'mrd custodian' ||
    query === 'pooja deshmukh' ||
    query === 'emp-ipd-mrd' ||
    query === 'mrd.ipd@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-ipd')?.demoAccounts.find((a) => a.id === 'demo-ipd-mrd');
  }
  if (
    query === 'ipd_billing' ||
    query === 'ipd billing' ||
    query === 'david miller' ||
    query === 'emp-ipd-bill' ||
    query === 'billing.ipd@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-ipd')?.demoAccounts.find((a) => a.id === 'demo-ipd-bill');
  }
  if (
    query === 'ipd_admin' ||
    query === 'ipd admin' ||
    query === 'ramesh gupta' ||
    query === 'dr. ramesh gupta' ||
    query === 'emp-ipd-adm' ||
    query === 'admin.ipd@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-ipd')?.demoAccounts.find((a) => a.id === 'demo-ipd-adm');
  }
  // Common aliases for lab
  if (
    query === 'pathologist' ||
    query === 'pathology' ||
    query === 'kavitha' ||
    query === 'kavitha.menon' ||
    query === 'kavitha.menon@northhospital.com' ||
    query === 'emp-path-01'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-lab')?.demoAccounts.find((a) => a.cadre === 'pathologist');
  }
  if (
    query === 'lab' ||
    query === 'labtech' ||
    query === 'lab tech' ||
    query === 'technician' ||
    query === 'sarah' ||
    query === 'sarah connor' ||
    query === 'emp-lab-01' ||
    query === 'david'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-lab')?.demoAccounts.find((a) => a.cadre === 'technician');
  }
  if (
    query === 'labadmin' ||
    query === 'lab admin' ||
    query === 'marcus' ||
    query === 'marcus vance' ||
    query === 'emp-lab-adm' ||
    query === 'lab.admin@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-lab')?.demoAccounts.find((a) => a.cadre === 'admin');
  }
  if (
    query === 'sneha' ||
    query === 'sneha nair' ||
    query === 'sneha.nair@northhospital.com' ||
    query === 'emp-pharm-03' ||
    query === 'ipd pharmacist' ||
    query === 'ipd pharmacy' ||
    query === 'pharmacist'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-pharmacy')?.demoAccounts.find((a) => a.id === 'demo-pharm-03');
  }
  if (
    query === 'pooja' ||
    query === 'dr pooja shah' ||
    query === 'dr. pooja shah' ||
    query === 'pooja shah' ||
    query === 'pharmadmin' ||
    query === 'pharmacy admin' ||
    query === 'emp-ph-adm' ||
    query === 'dr.pooja.shah@northhospital.com'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-pharmacy')?.demoAccounts.find((a) => a.id === 'demo-pharm-adm');
  }
  if (
    query === 'arjun' ||
    query === 'arjun varma' ||
    query === 'arjun.varma@northhospital.com' ||
    query === 'emp-pharm-02' ||
    query === 'opd pharmacist' ||
    query === 'clinical pharmacist'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-pharmacy')?.demoAccounts.find((a) => a.id === 'demo-pharm-02');
  }
  if (
    query === 'grace' ||
    query === 'grace hopper' ||
    query === 'pharmacy@northhospital.com' ||
    query === 'emp-pharm-01' ||
    query === 'inventory' ||
    query === 'inventory manager'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-pharmacy')?.demoAccounts.find((a) => a.id === 'demo-pharm-01');
  }
  if (
    query === 'anita' ||
    query === 'anita desai' ||
    query === 'billing.admin@northhospital.com' ||
    query === 'emp-bill-adm' ||
    query === 'billing admin'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-billing')?.demoAccounts.find((a) => a.id === 'demo-bill-adm');
  }
  if (
    query === 'vikram' ||
    query === 'vikramaditya' ||
    query === 'vikramaditya rao' ||
    query === 'billing.supervisor@northhospital.com' ||
    query === 'emp-bill-sup' ||
    query === 'billing supervisor'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-billing')?.demoAccounts.find((a) => a.id === 'demo-bill-sup');
  }
  if (
    query === 'ritu' ||
    query === 'ritu verma' ||
    query === 'cashier@northhospital.com' ||
    query === 'emp-cash-01' ||
    query === 'cashier'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-billing')?.demoAccounts.find((a) => a.id === 'demo-bill-cash');
  }
  if (
    query === 'david' ||
    query === 'david miller' ||
    query === 'billing@northhospital.com' ||
    query === 'emp-bill-tpa' ||
    query === 'tpa' ||
    query === 'ipd billing'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-billing')?.demoAccounts.find((a) => a.id === 'demo-bill-tpa');
  }
  if (
    query === 'priya' ||
    query === 'priya nair' ||
    query === 'priya.nair@northhospital.com' ||
    query === 'emp-acc-ae' ||
    query === 'accounts executive' ||
    query === 'maker'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-accounts')?.demoAccounts.find((a) => a.id === 'demo-acc-ae');
  }
  if (
    query === 'rahul' ||
    query === 'rahul menon' ||
    query === 'rahul.menon@northhospital.com' ||
    query === 'emp-acc-as' ||
    query === 'accounts supervisor' ||
    query === 'checker'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-accounts')?.demoAccounts.find((a) => a.id === 'demo-acc-as');
  }
  if (
    query === 'kavita' ||
    query === 'kavita shah' ||
    query === 'kavita.shah@northhospital.com' ||
    query === 'emp-acc-am' ||
    query === 'accounts manager'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-accounts')?.demoAccounts.find((a) => a.id === 'demo-acc-am');
  }
  if (
    query === 'anil' ||
    query === 'anil verma' ||
    query === 'anil.verma@northhospital.com' ||
    query === 'emp-acc-fc' ||
    query === 'finance controller' ||
    query === 'controller'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-accounts')?.demoAccounts.find((a) => a.id === 'demo-acc-fc');
  }
  if (
    query === 'meera' ||
    query === 'meera rao' ||
    query === 'meera.rao@northhospital.com' ||
    query === 'emp-acc-cfo' ||
    query === 'cfo' ||
    query === 'chief financial officer'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-accounts')?.demoAccounts.find((a) => a.id === 'demo-acc-cfo');
  }
  if (
    query === 'arun' ||
    query === 'arun mehta' ||
    query === 'auditor@northhospital.com' ||
    query === 'emp-acc-aud' ||
    query === 'internal auditor' ||
    query === 'auditor'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-accounts')?.demoAccounts.find((a) => a.id === 'demo-acc-aud');
  }
  if (
    query === 'hr' ||
    query === 'hradmin' ||
    query === 'hr admin' ||
    query === 'ananya' ||
    query === 'ananya roy' ||
    query === 'hr.admin@northhospital.com' ||
    query === 'emp-hr-001'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-hr')?.demoAccounts.find((a) => a.id === 'demo-hr-adm');
  }
  if (
    query === 'hrexec' ||
    query === 'hr exec' ||
    query === 'hr executive' ||
    query === 'vikram' ||
    query === 'vikram malhotra' ||
    query === 'hr.executive@northhospital.com' ||
    query === 'emp-hr-002'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-hr')?.demoAccounts.find((a) => a.id === 'demo-hr-exec');
  }
  if (
    query === 'payroll' ||
    query === 'payrollofficer' ||
    query === 'payroll officer' ||
    query === 'neha' ||
    query === 'neha kapoor' ||
    query === 'payroll.officer@northhospital.com' ||
    query === 'emp-hr-003'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-hr')?.demoAccounts.find((a) => a.id === 'demo-hr-pay');
  }
  if (
    query === 'hrhod' ||
    query === 'hr hod' ||
    query === 'suresh' ||
    query === 'suresh nambiar' ||
    query === 'hr.hod@northhospital.com' ||
    query === 'emp-hr-hod'
  ) {
    return DEPARTMENT_LOGIN_NODES.find((d) => d.id === 'dept-hr')?.demoAccounts.find((a) => a.id === 'demo-hr-hod');
  }
  return undefined;
}

export function getCadrePluralLabel(cadreKey: StaffCadre, deptId?: string): string {
  const own = deptId ? SERVER_LABELS[deptId]?.[cadreKey] : undefined;
  if (own) return own;
  if (deptId === 'dept-lab') {
    if (cadreKey === 'pathologist') return 'Pathologists';
    if (cadreKey === 'technician') return 'Lab Techs';
    if (cadreKey === 'admin') return 'Administration';
  }
  if (deptId === 'dept-pharmacy') {
    if (cadreKey === 'admin') return 'Pharmacy Admin';
    if (cadreKey === 'pharmacist' || cadreKey === 'opd_pharmacist' || cadreKey === 'ipd_pharmacist') return 'Pharmacists';
    if (cadreKey === 'inventory_manager') return 'Inventory Manager';
  }
  if (deptId === 'dept-billing') {
    if (cadreKey === 'billing_admin' || cadreKey === 'admin') return 'Billing Admin';
    if (cadreKey === 'billing_supervisor') return 'Supervisor';
    if (cadreKey === 'cashier') return 'Cashier / OPD';
    if (cadreKey === 'insurance_coordinator') return 'IPD & TPA';
  }
  if (deptId === 'dept-accounts') {
    if (cadreKey === 'accounts_executive') return 'Executive (Maker)';
    if (cadreKey === 'accounts_supervisor') return 'Supervisor (Checker)';
    if (cadreKey === 'accounts_manager') return 'Accounts Manager';
    if (cadreKey === 'finance_controller' || cadreKey === 'accounts_admin' || cadreKey === 'admin') return 'Finance Controller';
    if (cadreKey === 'cfo') return 'Chief Financial Officer';
    if (cadreKey === 'internal_auditor') return 'Auditors';
    if (cadreKey === 'finance_manager') return 'Finance & Tax';
  }
  if (deptId === 'dept-hr') {
    if (cadreKey === 'hr_admin') return 'HR Admin';
    if (cadreKey === 'hr_executive') return 'HR Executive';
    if (cadreKey === 'payroll_officer') return 'Payroll & Comp';
    if (cadreKey === 'admin') return 'HR Leadership';
  }
  if (deptId === 'dept-ipd') {
    if (cadreKey === 'ward_manager') return 'Ward Managers';
    if (cadreKey === 'nurse') return 'Charge Nurses';
    if (cadreKey === 'doctor') return 'Consultants';
    if (cadreKey === 'discharge_coordinator') return 'Discharge Desk';
    if (cadreKey === 'housekeeping') return 'Housekeeping';
    if (cadreKey === 'mrd_officer') return 'MRD Archive';
    if (cadreKey === 'cashier') return 'Billing & TPA';
    if (cadreKey === 'admin') return 'Administration';
  }
  return CADRE_METADATA[cadreKey]?.pluralLabel || cadreKey;
}

export function getCadreSingleLabel(cadreKey: StaffCadre, deptId?: string): string {
  const own = deptId ? SERVER_LABELS[deptId]?.[cadreKey] : undefined;
  if (own) return own;
  if (deptId === 'dept-lab') {
    if (cadreKey === 'pathologist') return 'Consultant Pathologist';
    if (cadreKey === 'technician') return 'Medical Lab Technologist';
    if (cadreKey === 'admin') return 'Laboratory Administrator';
  }
  if (deptId === 'dept-pharmacy') {
    if (cadreKey === 'admin') return 'Chief Pharmacist / Admin';
    if (cadreKey === 'pharmacist' || cadreKey === 'opd_pharmacist' || cadreKey === 'ipd_pharmacist') return 'Clinical Pharmacist';
    if (cadreKey === 'inventory_manager') return 'Central Store & Inventory Manager';
  }
  if (deptId === 'dept-billing') {
    if (cadreKey === 'billing_admin' || cadreKey === 'admin') return 'Head of Billing & Revenue';
    if (cadreKey === 'billing_supervisor') return 'Billing Shift Supervisor';
    if (cadreKey === 'cashier') return 'Billing Executive / Cashier';
    if (cadreKey === 'insurance_coordinator') return 'IPD & TPA Insurance Billing Officer';
  }
  if (deptId === 'dept-accounts') {
    if (cadreKey === 'accounts_executive') return 'Accounts Executive (Voucher Maker)';
    if (cadreKey === 'accounts_supervisor') return 'Accounts Supervisor (First Checker)';
    if (cadreKey === 'accounts_manager') return 'Accounts Manager (Operations Control)';
    if (cadreKey === 'finance_controller' || cadreKey === 'accounts_admin' || cadreKey === 'admin') return 'Finance Controller & Chief Accounts Officer';
    if (cadreKey === 'cfo') return 'Chief Financial Officer & Strategic Finance';
    if (cadreKey === 'internal_auditor') return 'Senior Financial Auditor (Sharma & Associates)';
    if (cadreKey === 'finance_manager') return 'Senior Finance & Tax Accountant';
  }
  if (deptId === 'dept-hr') {
    if (cadreKey === 'hr_admin') return 'Chief Human Resources Officer (CHRO)';
    if (cadreKey === 'hr_executive') return 'Senior HR Executive (Talent & Ops)';
    if (cadreKey === 'payroll_officer') return 'Payroll & Compensation Officer';
    if (cadreKey === 'admin') return 'HR Department Head & Admin';
  }
  if (deptId === 'dept-ipd') {
    if (cadreKey === 'ward_manager') return 'Ward Bed Operations Manager';
    if (cadreKey === 'nurse') return 'Ward Charge Nurse & e-MAR Sister In-Charge';
    if (cadreKey === 'doctor') return 'Senior Inpatient Consultant (Critical Care)';
    if (cadreKey === 'discharge_coordinator') return 'Multi-Gate Discharge & Gate Pass Desk Sister';
    if (cadreKey === 'housekeeping') return 'Housekeeping staff';
    if (cadreKey === 'mrd_officer') return 'MRD Custodian & Statutory ICD-10 Coding Lead';
    if (cadreKey === 'cashier') return 'IPD Running Ledger, 24-Hr Bed Accrual & TPA Claims Desk';
    if (cadreKey === 'admin') return 'Inpatient Department Head & Medical Superintendent';
  }
  return CADRE_METADATA[cadreKey]?.label || cadreKey;
}

// Returns list of unique cadres available within a department
export function getDepartmentCadres(deptId: string): StaffCadre[] {
  const dept = DEPARTMENT_LOGIN_NODES.find((d) => d.id === deptId);
  if (!dept) return ['admin'];
  const cadres = new Set<StaffCadre>();
  dept.demoAccounts.forEach((acc) => cadres.add(acc.cadre));
  return Array.from(cadres);
}

// Returns staff filtered by department and cadre
export function getDepartmentStaffByCadre(deptId: string, cadre?: StaffCadre): DemoStaffAccount[] {
  const dept = DEPARTMENT_LOGIN_NODES.find((d) => d.id === deptId);
  if (!dept) return [];
  if (!cadre) return dept.demoAccounts;
  return dept.demoAccounts.filter((a) => a.cadre === cadre);
}

// ---------------------------------------------------------------- template departments (server: organization/clinics.py)
// Departments the Hospital Admin creates from the OPD-style template are not written here: the login screen reads them
// from GET /organization/login-departments and adds them to DEPARTMENT_LOGIN_NODES, with the admin's role names.

export interface ServerDepartmentCard {
  code: string;
  name: string;
  surgical: boolean;
  description: string;
  roles: { role: string; label: string }[];
  staff?: { name: string; email: string; role: string; label: string }[];
}

const SERVER_LABELS: Record<string, Partial<Record<StaffCadre, string>>> = {};
const CLINIC_CADRE: Record<string, StaffCadre> = {
  DEPARTMENT_ADMIN: 'admin', DOCTOR: 'doctor', SURGEON: 'doctor', NURSE: 'nurse', DOCTOR_ASSISTANT: 'assistant', RECEPTIONIST: 'receptionist',
};
const CLINIC_ROUTE: Record<string, string> = {
  DOCTOR: '/doctor', SURGEON: '/doctor', NURSE: '/nurse', DOCTOR_ASSISTANT: '/assistant', RECEPTIONIST: '/reception',
};

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

/** Replace the server-provided departments on the login screen; returns how many there are. */
export function registerServerDepartments(cards: ServerDepartmentCard[]): number {
  for (let i = DEPARTMENT_LOGIN_NODES.length - 1; i >= 0; i -= 1) {
    if (DEPARTMENT_LOGIN_NODES[i].id.startsWith('dept-clinic-')) DEPARTMENT_LOGIN_NODES.splice(i, 1);
  }
  cards.forEach((c) => {
    const id = `dept-clinic-${c.code.toLowerCase()}`;
    SERVER_LABELS[id] = {};
    c.roles.forEach((r) => {
      const cadre = CLINIC_CADRE[r.role];
      if (cadre && !SERVER_LABELS[id][cadre]) SERVER_LABELS[id][cadre] = r.label;
    });
    const accounts: DemoStaffAccount[] = (c.staff || []).map((s, i) => ({
      id: `${id}-${i}`, employeeId: s.email.split('@')[0].toUpperCase(), name: s.name, designation: s.label,
      role: s.role as RoleType, cadre: CLINIC_CADRE[s.role] || ROLE_CADRE[s.role] || 'staff', email: s.email,
      targetRoute: s.role === 'DEPARTMENT_ADMIN' ? `/clinic/${c.code}` : CLINIC_ROUTE[s.role] || '/doctor',
      badge: s.label, departmentId: id, departmentCode: c.code, departmentName: c.name, avatarInitials: initials(s.name),
    }));
    DEPARTMENT_LOGIN_NODES.push({
      id, code: c.code, name: c.name, shortName: c.name, category: 'clinical', iconKey: 'Stethoscope',
      accentColor: '#0f766e', bgLight: 'rgba(15, 118, 110, 0.08)', borderLight: 'rgba(15, 118, 110, 0.25)',
      badge: c.surgical ? 'Surgical clinic' : 'Clinic', description: c.description || `${c.name}: consultations, orders and prescriptions`,
      operatingHours: 'As per department roster', defaultRole: RoleType.DOCTOR, defaultRoute: '/doctor', demoAccounts: accounts,
    });
  });
  return cards.length;
}

// ---------------------------------------------------------------- built-in departments: staff from the server
// Decision 10 Nov 2026: a login posted to IPD, OT, Billing ... after this file was written shows on the one-click
// picker too. The server sends each department's posted staff (GET /organization/login-departments, `staff`); anyone
// not already listed here is added to the department's card, grouped by role.

/** Server department code -> login card code, where they differ. */
const SERVER_TO_CARD: Record<string, string> = { IPD_WARD: 'IPD', SURGERY: 'OT' };

/** Every role's group on the picker; a role not named here goes to "Other staff". */
const ROLE_CADRE: Record<string, StaffCadre> = {
  DOCTOR: 'doctor', SURGEON: 'doctor', ANESTHETIST: 'doctor', RADIOLOGIST: 'doctor', NURSE: 'nurse', DOCTOR_ASSISTANT: 'assistant',
  RECEPTIONIST: 'receptionist', RECEPTION_SUPERVISOR: 'receptionist', RADIOLOGY_FRONT_DESK: 'receptionist',
  LAB_TECH: 'technician', RADIOGRAPHER: 'technician', PATHOLOGIST: 'pathologist', PHARMACIST: 'pharmacist',
  DEPARTMENT_ADMIN: 'admin', HOSPITAL_ADMIN: 'admin', SUPER_ADMIN: 'admin', OT_MANAGER: 'admin', WARD_MANAGER: 'ward_manager',
  HOUSEKEEPING: 'housekeeping', CASHIER: 'cashier', BILLING_SUPERVISOR: 'billing_supervisor', BILLING_ADMIN: 'billing_admin', BILLING_MANAGER: 'billing_admin',
  INSURANCE_COORDINATOR: 'insurance_coordinator', INVENTORY_MANAGER: 'inventory_manager', STOREKEEPER: 'storekeeper',
  PROCUREMENT_OFFICER: 'procurement_officer', STOCK_CONTROLLER: 'stock_controller', ACCOUNTS_EXECUTIVE: 'accounts_executive',
  ACCOUNTS_SUPERVISOR: 'accounts_supervisor', ACCOUNTS_MANAGER: 'accounts_manager', FINANCE_CONTROLLER: 'finance_controller',
  CFO: 'cfo', AUDITOR: 'internal_auditor', HR_ADMIN: 'hr_admin', HR_EXECUTIVE: 'hr_executive', PAYROLL_OFFICER: 'payroll_officer',
};

export type ServerStaff = { name: string; email: string; role: string; label: string };

/** Add the server's posted staff to the built-in cards (once per person, matched by email). Returns how many were added. */
export function registerServerStaff(byDept: Record<string, ServerStaff[]>): number {
  let added = 0;
  Object.entries(byDept || {}).forEach(([code, staff]) => {
    const card = DEPARTMENT_LOGIN_NODES.find((d) => d.code === (SERVER_TO_CARD[code] || code));
    if (!card) return;
    const known = new Set(card.demoAccounts.map((a) => (a.email || '').toLowerCase()));
    staff.forEach((p) => {
      if (!p.email || known.has(p.email.toLowerCase())) return;
      known.add(p.email.toLowerCase());
      card.demoAccounts.push({
        id: `${card.id}-srv-${p.email}`, employeeId: p.email.split('@')[0].toUpperCase(), name: p.name, designation: p.label,
        role: p.role as RoleType, cadre: ROLE_CADRE[p.role] || 'staff', email: p.email, targetRoute: card.defaultRoute,
        badge: p.label, departmentId: card.id, departmentCode: card.code, departmentName: card.name, avatarInitials: initials(p.name),
      });
      added += 1;
    });
  });
  return added;
}
