import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';

/** The Inventory workspace opens for the Inventory Manager, Hospital / Super Admins, the Department Admin assigned to
 * Inventory, and anyone holding an Inventory profile. What each person can do is decided by the server. */
export const InventoryRoute: React.FC = () => {
  const { isAuthenticated, role, user } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  const ok =
    role === RoleType.INVENTORY_MANAGER ||
    role === RoleType.HOSPITAL_ADMIN ||
    role === RoleType.SUPER_ADMIN ||
    (role === RoleType.DEPARTMENT_ADMIN && (user?.assignedDepartments || []).includes('INVENTORY')) ||
    (user?.inventoryProfiles || []).length > 0;
  return ok ? <Outlet /> : <Navigate to="/unauthorized" replace />;
};

/** The Inventory admin workspace: only the Department Admin assigned to Inventory and Hospital / Super Admins. */
export const InventoryAdminRoute: React.FC = () => {
  const { isAuthenticated, role, user } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  const ok =
    role === RoleType.HOSPITAL_ADMIN ||
    role === RoleType.SUPER_ADMIN ||
    (role === RoleType.DEPARTMENT_ADMIN && (user?.assignedDepartments || []).includes('INVENTORY'));
  return ok ? <Outlet /> : <Navigate to="/unauthorized" replace />;
};
