import React from 'react';
import { ClientOr } from './pages/setup/ClientOr';
import { ClientMyProfilePage } from './pages/setup/ClientMyProfilePage';
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CurrencyProvider } from './config/currency';
import { ServerCurrencySync } from './config/ServerCurrencySync';
import { BrowserDataMove } from './config/BrowserDataMove';
import { AppLayout } from './components/layout/AppLayout';
import { ProtectedRoute } from './components/common/ProtectedRoute';

import { LoginGate } from './pages/auth/LoginGate';
import { OwnerOnboardPage } from './pages/owner/OwnerOnboardPage';
import { AdminSetupGate } from './pages/setup/AdminSetupGate';
import { LogoutPage } from './pages/auth/LogoutPage';
import { RegisterHospitalPage } from './pages/auth/RegisterHospitalPage';
import { InventoryAdminRoute, InventoryRoute } from './components/common/InventoryRoute';
import { RadiologyRoute } from './components/common/RadiologyRoute';
import { RoleType, BILLING_WORKSPACE_ROLES, ACCOUNTS_WORKSPACE_ROLES } from './types';
import { preferredHome } from './utils/workspaceMemory';

// Each department's screens load the first time they are opened (code splitting), instead of every department
// being downloaded at login in one bundle.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lazyPage = <T, K extends keyof T>(load: () => Promise<T>, name: K) =>
  React.lazy(() => load().then((m) => ({ default: m[name] as unknown as React.ComponentType<any> })));
// Kit gallery: development only (not routed in a production build)
const KitGallery = import.meta.env.DEV ? lazyPage(() => import('./pages/gallery/KitGallery'), 'KitGallery') : () => null;
const ChangePasswordModal = lazyPage(() => import('./pages/pharmacy/inventory/modals/ChangePasswordModal'), 'ChangePasswordModal');
const HospitalAdminWorkspace = lazyPage(() => import('./pages/admin/HospitalAdminWorkspace'), 'HospitalAdminWorkspace');
const ReceptionDeskWorkspace = lazyPage(() => import('./pages/reception/ReceptionDeskWorkspace'), 'ReceptionDeskWorkspace');
const DoctorWorkspace = lazyPage(() => import('./pages/doctor/DoctorWorkspace'), 'DoctorWorkspace');
const AssistantWorkspace = lazyPage(() => import('./pages/assistant/AssistantWorkspace'), 'AssistantWorkspace');
const NurseWorkspace = lazyPage(() => import('./pages/nurse/NurseWorkspace'), 'NurseWorkspace');
const InventoryWorkspace = lazyPage(() => import('./pages/inventory/InventoryWorkspace'), 'InventoryWorkspace');
const StorekeeperWorkspace = lazyPage(() => import('./pages/inventory/storekeeper/StorekeeperWorkspace'), 'StorekeeperWorkspace');
const ProcurementWorkspace = lazyPage(() => import('./pages/inventory/procurement/ProcurementWorkspace'), 'ProcurementWorkspace');
const StockControlWorkspace = lazyPage(() => import('./pages/inventory/control/StockControlWorkspace'), 'StockControlWorkspace');
const InventoryAdminWorkspace = lazyPage(() => import('./pages/inventory/deptadmin/InventoryAdminWorkspace'), 'InventoryAdminWorkspace');
const RadiologyAdminWorkspace = lazyPage(() => import('./pages/radiology/admin/RadiologyAdminWorkspace'), 'RadiologyAdminWorkspace');
const HrWorkspace = lazyPage(() => import('./pages/hr/HrWorkspace'), 'HrWorkspace');
const ControlledDrugRegisterWorkspace = lazyPage(() => import('./pages/pharmacy/controlled/ControlledDrugRegisterWorkspace'), 'ControlledDrugRegisterWorkspace');
const PharmacyAdminWorkspace = lazyPage(() => import('./pages/pharmacy/admin/PharmacyAdminWorkspace'), 'PharmacyAdminWorkspace');
const NewOTCSalePage = lazyPage(() => import('./pages/pharmacy/pharmacist/NewOTCSalePage'), 'NewOTCSalePage');
const LabDashboard = lazyPage(() => import('./pages/lab/LabDashboard'), 'LabDashboard');
const PathologistWorkspace = lazyPage(() => import('./pages/lab/pathologist/PathologistWorkspace'), 'PathologistWorkspace');
const TechnicianWorkspace = lazyPage(() => import('./pages/lab/technician/TechnicianWorkspace'), 'TechnicianWorkspace');
const OtDashboard = lazyPage(() => import('./pages/ot/OtDashboard'), 'OtDashboard');
const HousekeepingWorkspace = lazyPage(() => import('./pages/housekeeping/HousekeepingWorkspace'), 'HousekeepingWorkspace');
const ClinicWorkspace = lazyPage(() => import('./pages/clinic/ClinicWorkspace'), 'ClinicWorkspace');
const IpdDashboard = lazyPage(() => import('./pages/ipd/IpdDashboard'), 'IpdDashboard');
const IpdPatientPage = lazyPage(() => import('./pages/ipd/IpdPatientPage'), 'IpdPatientPage');
const EmergencyWorkspace = lazyPage(() => import('./pages/emergency/EmergencyWorkspace'), 'EmergencyWorkspace');
const BillingDepartmentContainer = lazyPage(() => import('./pages/billing/BillingDepartmentContainer'), 'BillingDepartmentContainer');
const AccountsDepartmentContainer = lazyPage(() => import('./pages/accounts/AccountsDepartmentContainer'), 'AccountsDepartmentContainer');
const PatientDashboard = lazyPage(() => import('./pages/patient/PatientDashboard'), 'PatientDashboard');
const DepartmentWorkspaceContainer = lazyPage(() => import('./pages/department/DepartmentWorkspaceContainer'), 'DepartmentWorkspaceContainer');
const UnifiedPharmacistWorkspace = lazyPage(() => import('./pages/pharmacy/pharmacist/UnifiedPharmacistWorkspace'), 'UnifiedPharmacistWorkspace');
const MyProfilePage = lazyPage(() => import('./pages/profile/MyProfilePage'), 'MyProfilePage');

const queryClient = new QueryClient();

const RoleHomeRedirect: React.FC = () => {
  const { role, user, isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // The server decides where each person lands (role + department assignments, organization/home.py); nothing is
  // guessed from a name or email. An older saved session without homeRoute gets a safe page, never a guessed workspace.
  void role;
  return <Navigate to={preferredHome(user)} replace />;   // last workspace opened, if still theirs (doctor-access Phase 4)
};

const PharmacyWorkspaceRouter: React.FC = () => {
  const { role, user } = useAuth();
  const searchParams = new URLSearchParams(window.location.search);
  const view = searchParams.get('view');

  // F16: the Pharmacy Admin is a Department Admin the server has assigned to Pharmacy
  const isPharmacyAdmin = role === RoleType.DEPARTMENT_ADMIN && (user?.assignedDepartments || []).includes('PHARMACY');
  if (view === 'admin' || isPharmacyAdmin) {
    return <PharmacyAdminWorkspace />;
  }
  if (view === 'cd' || view === 'controlled' || view === 'controlled-drugs') {
    return <ControlledDrugRegisterWorkspace />;
  }
  if (role === RoleType.INVENTORY_MANAGER || view === 'inventory') {
    return <Navigate to="/inventory" replace />;  // central inventory: its own department workspace now
  }
  return <UnifiedPharmacistWorkspace />;
};

/** Signed in with a temporary password (new login or admin reset): change it before using any workspace. */
const PasswordChangeGate: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated || !user?.mustChangePassword) return null;
  return <ChangePasswordModal isOpen forced onClose={() => undefined} />;
};

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <CurrencyProvider>
          <ServerCurrencySync />
          <BrowserDataMove />
          <BrowserRouter>
          <PasswordChangeGate />
          <React.Suspense fallback={<div style={{ padding: '2rem', color: '#64748b' }}>Loading…</div>}>
          <Routes>
            <Route path="/login" element={<LoginGate />} />
            <Route path="/owner" element={<OwnerOnboardPage />} />
            {/* asking for an account before sign-in (docs/HEALTHRAY_GAP.md section 27) */}
            <Route path="/register" element={<RegisterHospitalPage />} />
            <Route path="/logout" element={<LogoutPage />} />
            {import.meta.env.DEV && <Route path="/ui-gallery" element={<KitGallery />} />}

            {/* Department Workspace: Independent Dedicated Engine */}
            <Route
              element={
                <ProtectedRoute
                  allowedRoles={[
                    RoleType.DEPARTMENT_ADMIN,
                    RoleType.HOSPITAL_ADMIN,
                    RoleType.SUPER_ADMIN,
                  ]}
                />
              }
            >
              <Route path="/department/:deptId/*" element={<DepartmentWorkspaceContainer />} />
              <Route path="/department/*" element={<DepartmentWorkspaceContainer />} />
            </Route>

            {/* Lab Pathologist & Technician Workspaces: HMS shell (design bible Section 19) */}
            {/* Hospital Admin workspace: its own HMS shell (sidebar lists only the admin's sections) */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/admin" element={<AdminSetupGate workspace={<HospitalAdminWorkspace />} />} />
              <Route path="/setup" element={<Navigate to="/admin?tab=onboarding" replace />} />
            </Route>
            {/* Inventory (Materials Management): its own department workspace (central inventory plan §14.1) */}
            <Route element={<InventoryRoute />}>
              <Route path="/inventory" element={<InventoryWorkspace />} />
            </Route>
            <Route element={<InventoryAdminRoute />}>
              <Route path="/inventory/admin" element={<InventoryAdminWorkspace />} />
            </Route>
            {/* Inpatient Department (IPD): its own HMS shell, like the other department workspaces */}
            {/* bed-management Phase 2: Housekeeping staff, and anyone posted to the Housekeeping department (its admin) */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.HOUSEKEEPING]} department="HOUSEKEEPING" />}>
              <Route path="/housekeeping" element={<HousekeepingWorkspace />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={[RoleType.WARD_MANAGER]} department="IPD_WARD" />}>
              <Route path="/ipd" element={<IpdDashboard />} />
            </Route>
            {/* One inpatient for a doctor on their care team (doctor-access Phase 2): any doctor or surgeon may open the
                route; the server opens the record only when they are on that patient's care team */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.DOCTOR, RoleType.SURGEON, RoleType.DOCTOR_ASSISTANT, RoleType.WARD_MANAGER]} department="IPD_WARD" />}>
              <Route path="/ipd/patient/:id" element={<IpdPatientPage />} />
            </Route>
            {/* Operation Theatre: its own HMS shell, outside the generic layout. The OT team is the Surgery department
                (ot plan D5): OT Manager always, others by assignment */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.OT_MANAGER]} department="SURGERY" />}>
              <Route path="/ot" element={<OtDashboard />} />
            </Route>
            {/* Template departments created by the Hospital Admin (organization/clinics.py): own HMS shell, outside the
                generic layout; the server checks the posting */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.DEPARTMENT_ADMIN, RoleType.DOCTOR, RoleType.SURGEON, RoleType.NURSE, RoleType.DOCTOR_ASSISTANT, RoleType.RECEPTIONIST, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/clinic/:code" element={<ClinicWorkspace />} />
            </Route>
            {/* Emergency Department (emergency plan phase 2): one live board for every ED role, by EMERGENCY assignment */}
            <Route element={<ProtectedRoute allowedRoles={[]} department="EMERGENCY" />}>
              <Route path="/emergency" element={<EmergencyWorkspace />} />
            </Route>
            {/* Radiology & Imaging (radiology plan phase 1): the admin workspace; staff see it read-only until their own screens */}
            <Route element={<RadiologyRoute />}>
              <Route path="/radiology" element={<RadiologyAdminWorkspace />} />
              <Route path="/radiology/admin" element={<RadiologyAdminWorkspace />} />
            </Route>
            {/* Human Resources (hr-plan Phase 1): any staff login may open it; the server decides what each person sees */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.HR_ADMIN, RoleType.HR_EXECUTIVE, RoleType.PAYROLL_OFFICER, RoleType.FINANCE_CONTROLLER, RoleType.CFO, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN, RoleType.DEPARTMENT_ADMIN]} />}>
              <Route path="/hr" element={<HrWorkspace />} />
            </Route>
            {/* Central stores: the Storekeeper's own workspace */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.STOREKEEPER, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/inventory/store" element={<StorekeeperWorkspace />} />
            </Route>
            {/* Central purchasing: the Procurement Officer's own workspace */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.PROCUREMENT_OFFICER, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/inventory/procurement" element={<ProcurementWorkspace />} />
            </Route>
            {/* Stock control: the Stock Controller's own workspace */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.STOCK_CONTROLLER, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/inventory/control" element={<StockControlWorkspace />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={[RoleType.PATHOLOGIST, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/lab/pathologist" element={<PathologistWorkspace />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={[RoleType.LAB_TECH, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/lab/technician" element={<TechnicianWorkspace />} />
            </Route>

            {/* Pharmacy Workspaces: Unified Single Dashboard with Nested Navigation */}
            <Route
              element={
                <ProtectedRoute
                  allowedRoles={[
                    RoleType.PHARMACIST,
                    RoleType.INVENTORY_MANAGER,
                    RoleType.DEPARTMENT_ADMIN,
                    RoleType.SUPER_ADMIN,
                    RoleType.HOSPITAL_ADMIN,
                  ]}
                />
              }
            >
              <Route path="/pharmacy" element={<PharmacyWorkspaceRouter />} />
              <Route path="/pharmacy/admin" element={<PharmacyAdminWorkspace />} />
              <Route path="/pharmacy/opd" element={<UnifiedPharmacistWorkspace defaultModule="opd-queue" />} />
              <Route path="/pharmacy/otc-sale/new" element={<NewOTCSalePage />} />
              <Route path="/pharmacy/ipd" element={<UnifiedPharmacistWorkspace defaultModule="ipd-requests" />} />
              <Route path="/pharmacy/inventory" element={<Navigate to="/inventory" replace />} />
              <Route path="/pharmacy/controlled-drugs" element={<ControlledDrugRegisterWorkspace />} />
              <Route path="/pharmacy/controlled" element={<ControlledDrugRegisterWorkspace />} />
            </Route>

            {/* Billing Department Workspace: Independent Dedicated Engine */}
            <Route
              element={
                <ProtectedRoute
                  allowedRoles={[
                    ...BILLING_WORKSPACE_ROLES,
                    RoleType.DEPARTMENT_ADMIN,
                    RoleType.SUPER_ADMIN,
                    RoleType.HOSPITAL_ADMIN,
                  ]}
                />
              }
            >
              <Route path="/billing/*" element={<BillingDepartmentContainer />} />
            </Route>

            {/* Accounts & Financial Governance: Independent Dedicated Engine */}
            <Route
              element={
                <ProtectedRoute
                  allowedRoles={[
                    ...ACCOUNTS_WORKSPACE_ROLES,
                  ]}
                />
              }
            >
              <Route path="/accounts/*" element={<AccountsDepartmentContainer />} />
            </Route>

            {/* Front Desk & Reception: own HMS shell (design bible §19), outside the generic layout */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/reception" element={<ReceptionDeskWorkspace />} />
            </Route>

            {/* OPD Nurse station: own HMS shell (design bible §19), outside the generic layout */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.NURSE, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/nurse" element={<NurseWorkspace />} />
            </Route>

            {/* OPD Doctor Assistant (chamber desk): own HMS shell (design bible §19), outside the generic layout */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.DOCTOR_ASSISTANT, RoleType.DOCTOR, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/assistant" element={<AssistantWorkspace />} />
            </Route>

            {/* OPD Doctor: own HMS shell (design bible §19), outside the generic layout */}
            <Route element={<ProtectedRoute allowedRoles={[RoleType.DOCTOR, RoleType.SURGEON, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
              <Route path="/doctor" element={<DoctorWorkspace />} />
            </Route>

            {/* Dedicated Staff Profile Page: Accessible to all authenticated HMS staff */}
            <Route element={<ProtectedRoute />}>
              <Route path="/profile" element={<ClientOr client={<ClientMyProfilePage />} demo={<MyProfilePage />} />} />
            </Route>

            {/* Authenticated Role Workspaces Wrapped in Unified AppLayout */}
            <Route
              path="/*"
              element={
                <AppLayout>
                  <Routes>
                    <Route path="/" element={<RoleHomeRedirect />} />
                    





                    {/* 6. Lab Technician & Pathologist Workstation */}
                    <Route element={<ProtectedRoute allowedRoles={[RoleType.LAB_TECH, RoleType.PATHOLOGIST, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
                      <Route path="/lab" element={<LabDashboard />} />
                    </Route>

                    {/* 10. Patient Companion Portal */}
                    <Route element={<ProtectedRoute allowedRoles={[RoleType.PATIENT, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN]} />}>
                      <Route path="/patient" element={<ClientOr demo={<PatientDashboard />} client={<div style={{ maxWidth: 560, margin: '80px auto', padding: 24, fontFamily: 'Inter, sans-serif', color: '#111827' }}><h1 style={{ fontSize: 22 }}>Patient portal</h1><p style={{ color: '#4b5563' }}>The patient portal is not available yet for this hospital.</p></div>} />} />
                    </Route>

                    {/* Unauthorized Access Notice */}
                    <Route
                      path="/unauthorized"
                      element={
                        <div style={{ padding: '3rem', textAlign: 'center' }}>
                          <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--secondary)', marginBottom: '0.5rem' }}>
                            Access Restricted
                          </h2>
                          <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
                            Your active role does not have permission to access this departmental workspace.
                          </p>
                          {/* a link, never an automatic redirect: if home is refused too, a redirect here loops forever */}
                          <Link to="/" style={{ color: 'var(--primary)', fontWeight: 600 }}>Back to my workspace</Link>
                        </div>
                      }
                    />

                    {/* Catch-all fallback */}
                    <Route path="*" element={<RoleHomeRedirect />} />
                  </Routes>
                </AppLayout>
              }
            />
          </Routes>
          </React.Suspense>
        </BrowserRouter>
      </CurrencyProvider>
    </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
