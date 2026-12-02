import { useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DisclaimerBanner } from './components/DisclaimerBanner';
import { Navbar } from './components/Navbar';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Sidebar } from './components/Sidebar';
import { ToastProvider } from './components/Toast';
import { AuditLogView } from './components/AuditLogView';
import { AuthProvider } from './services/store';
import { AccountSettings } from './pages/AccountSettings';
import { AdminDashboard } from './pages/AdminDashboard';
import { AdminLogin } from './pages/AdminLogin';
import { CasesManagement } from './pages/CasesManagement';
import { DnaEnrollmentPage } from './pages/DnaEnrollmentPage';
import { DnaVerificationPage } from './pages/DnaVerificationPage';
import { HospitalHome } from './pages/HospitalHome';
import { HospitalLogin } from './pages/HospitalLogin';
import { IdentifyPatient } from './pages/IdentifyPatient';
import { Landing } from './pages/Landing';
import { PatientEnrolment } from './pages/PatientEnrolment';
import { PatientRecordView } from './pages/PatientRecordView';
import type { UserRole } from './types/medbridge';

function PortalShell({ role, children }: { role: UserRole; children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <DisclaimerBanner />
      <Navbar
        portal={role}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
      />
      <div className="flex-1 flex max-w-7xl w-full mx-auto">
        <Sidebar role={role} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/hospital/login" element={<HospitalLogin />} />
            <Route path="/admin/login" element={<AdminLogin />} />

            {/* Hospital Portal Routes */}
            <Route
              path="/hospital"
              element={
                <ProtectedRoute role="hospital">
                  <PortalShell role="hospital">
                    <HospitalHome />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hospital/enrol"
              element={
                <ProtectedRoute role="hospital">
                  <PortalShell role="hospital">
                    <PatientEnrolment />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hospital/identify"
              element={
                <ProtectedRoute role="hospital">
                  <PortalShell role="hospital">
                    <IdentifyPatient />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hospital/records/:patientId"
              element={
                <ProtectedRoute role="hospital">
                  <PortalShell role="hospital">
                    <PatientRecordView />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hospital/dna/enrol"
              element={
                <ProtectedRoute role="hospital">
                  <PortalShell role="hospital">
                    <DnaEnrollmentPage />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hospital/dna/verify"
              element={
                <ProtectedRoute role="hospital">
                  <PortalShell role="hospital">
                    <DnaVerificationPage />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hospital/account"
              element={
                <ProtectedRoute role="hospital">
                  <PortalShell role="hospital">
                    <AccountSettings role="hospital" />
                  </PortalShell>
                </ProtectedRoute>
              }
            />

            {/* Admin Portal Routes */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute role="admin">
                  <PortalShell role="admin">
                    <AdminDashboard mode="overview" />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/hospitals"
              element={
                <ProtectedRoute role="admin">
                  <PortalShell role="admin">
                    <AdminDashboard mode="hospitals" />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/cases"
              element={
                <ProtectedRoute role="admin">
                  <PortalShell role="admin">
                    <CasesManagement />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/audit"
              element={
                <ProtectedRoute role="admin">
                  <PortalShell role="admin">
                    <AuditLogView role="admin" />
                  </PortalShell>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/account"
              element={
                <ProtectedRoute role="admin">
                  <PortalShell role="admin">
                    <AccountSettings role="admin" />
                  </PortalShell>
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
