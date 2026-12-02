import { NavLink } from 'react-router-dom';
import {
  Activity,
  Building2,
  ClipboardList,
  Dna,
  FileSearch,
  Home,
  LayoutDashboard,
  Settings,
  UserPlus,
} from 'lucide-react';
import type { UserRole } from '../types/medbridge';

interface SidebarProps {
  role: UserRole;
  open: boolean;
  onClose: () => void;
}

const adminLinks = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/hospitals', label: 'Hospitals', icon: Building2, end: false },
  { to: '/admin/cases', label: 'Cases Management', icon: Activity, end: false },
  { to: '/admin/audit', label: 'Audit Log', icon: ClipboardList, end: false },
  { to: '/admin/account', label: 'Account Settings', icon: Settings, end: false },
];

const hospitalLinks = [
  { to: '/hospital', label: 'Emergency Desk', icon: Home, end: true },
  { to: '/hospital/identify', label: 'Identify Patient', icon: FileSearch, end: false },
  { to: '/hospital/enrol', label: 'Patient Enrolment', icon: UserPlus, end: false },
  { to: '/hospital/dna/enrol', label: 'DNA STR Enrolment', icon: Dna, end: false },
  { to: '/hospital/dna/verify', label: 'DNA STR Verification', icon: Dna, end: false },
  { to: '/hospital/account', label: 'Account Settings', icon: Settings, end: false },
];

export function Sidebar({ role, open, onClose }: SidebarProps) {
  const links = role === 'admin' ? adminLinks : hospitalLinks;

  const navContent = (
    <nav aria-label={`${role} navigation`} className="p-4 space-y-1.5">
      <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {role === 'admin' ? 'System Administration' : 'Hospital Operations'}
      </p>
      {links.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onClose}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-clinical-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-100'
              }`
            }
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 bg-white min-h-[calc(100vh-6.5rem)]">
        {navContent}
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={onClose} aria-hidden="true" />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-white h-full shadow-xl border-r border-slate-200">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
