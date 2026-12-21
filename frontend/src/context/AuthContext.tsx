import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, RoleType } from '../types';
import api from '../services/api';

interface AuthContextType {
  user: User | null;
  role: RoleType;
  login: (token: string, user: User) => void;
  logout: () => void;
  /** Merge server changes into the signed-in user (e.g. after a password change). */
  updateUser: (changes: Partial<User>) => void;
  switchRolePreview: (newRole: RoleType) => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    // Nobody is signed in until the server says so (there used to be a built-in "Harsh Director" admin here).
    const saved = localStorage.getItem('user');
    const token = localStorage.getItem('token');
    return saved && token ? JSON.parse(saved) : null;
  });

  const [activeRole, setActiveRole] = useState<RoleType>(() => {
    return user?.role || RoleType.HOSPITAL_ADMIN;
  });

  useEffect(() => {
    if (user) {
      localStorage.setItem('user', JSON.stringify(user));
    } else {
      localStorage.removeItem('user');
    }
  }, [user]);

  // A saved session is refreshed from the server once on load, so role, department assignments and the home route
  // follow what the server says now (not what was true at sign-in). An expired token is handled by the API client.
  useEffect(() => {
    if (!localStorage.getItem('token')) return;
    api.get<Partial<User>>('/auth/me')
      .then((r) => {
        const s = r.data;
        setUser((u) => (u ? { ...u, role: (s.role as RoleType) || u.role, departmentCode: s.departmentCode || undefined, departmentName: s.departmentName || undefined,
          assignedDepartments: s.assignedDepartments || [], inventoryProfiles: s.inventoryProfiles || [], otRole: s.otRole, homeRoute: s.homeRoute, workspaces: s.workspaces || [],
          mustChangePassword: Boolean(s.mustChangePassword) } : u));
        if (s.role) setActiveRole(s.role as RoleType);
      })
      .catch(() => undefined);
  }, []);

  const login = (token: string, newUser: User) => {
    localStorage.setItem('token', token);
    setUser(newUser);
    setActiveRole(newUser.role);
  };

  const logout = () => {
    // Tell the server, so this login stops working on every device (security item 1). The header is set here because
    // the request goes out after the token below is removed; the answer is never waited on, and a failure (already
    // signed out, server unreachable) still signs this browser out.
    const token = localStorage.getItem('token');
    if (token) {
      api.post('/auth/logout', null, { headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
    }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };

  const updateUser = (changes: Partial<User>) => {
    setUser((u) => (u ? { ...u, ...changes } : u));
  };

  const switchRolePreview = (newRole: RoleType) => {
    setActiveRole(newRole);
    if (user) {
      setUser({ ...user, role: newRole });
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: activeRole,
        login,
        logout,
        updateUser,
        switchRolePreview,
        isAuthenticated: !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
