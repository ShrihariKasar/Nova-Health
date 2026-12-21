import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';

/** Radiology opens for its staff, Hospital / Super Admins and the Department Admin assigned to Radiology.
 *  Who may change what is decided by the server. */
export const RadiologyRoute: React.FC = () => {
  const { isAuthenticated, role, user } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  const ok =
    [RoleType.RADIOLOGIST, RoleType.RADIOGRAPHER, RoleType.RADIOLOGY_FRONT_DESK, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN].includes(role as RoleType) ||
    (role === RoleType.DEPARTMENT_ADMIN && (user?.assignedDepartments || []).includes('RADIOLOGY'));
  return ok ? <Outlet /> : <Navigate to="/unauthorized" replace />;
};
