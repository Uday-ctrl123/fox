import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../services/store';
import type { UserRole } from '../types/medbridge';

interface ProtectedRouteProps {
  role: UserRole;
  children: ReactNode;
}

export function ProtectedRoute({ role, children }: ProtectedRouteProps) {
  const { loading, hospitalAuth, adminAuth } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-slate-600 text-sm">
        Verifying session and tenant authorization...
      </div>
    );
  }

  if (role === 'admin') {
    if (!adminAuth.session || !adminAuth.profile) {
      return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
    }
    return <>{children}</>;
  }

  if (!hospitalAuth.session || !hospitalAuth.profile || !hospitalAuth.hospital) {
    return <Navigate to="/hospital/login" replace state={{ from: location.pathname }} />;
  }

  if (
    hospitalAuth.profile.must_change_password &&
    location.pathname !== '/hospital/account'
  ) {
    return <Navigate to="/hospital/account" replace state={{ forcedPasswordChange: true }} />;
  }

  return <>{children}</>;
}
