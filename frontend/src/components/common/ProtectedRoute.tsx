import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';

interface ProtectedRouteProps {
  /** Roles that may always open the route. */
  allowedRoles?: RoleType[];
  /** A department code: anyone the server has assigned to it may open the route too (whatever their role).
   *  With `department` set, roles outside `allowedRoles` need that assignment, so a role alone is not enough. */
  department?: string;
}

// The menu and routes only follow the server: every API still checks permissions itself.
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ allowedRoles, department }) => {
  const { isAuthenticated, role, user } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const admin = role === RoleType.SUPER_ADMIN || role === RoleType.HOSPITAL_ADMIN;
  const byRole = !allowedRoles || allowedRoles.includes(role);
  const byDepartment = !!department && [...(user?.assignedDepartments || []), ...(user?.workspaceAccess || [])].includes(department);
  if (!admin && !(department ? (allowedRoles?.includes(role) || byDepartment) : byRole)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <Outlet />;
};
