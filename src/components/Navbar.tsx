import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Database, LogOut, Menu, ShieldCheck, Building2, X } from 'lucide-react';
import logoUrl from '../assets/medbridge-logo.svg';
import { useAuth } from '../services/store';
import { isSupabaseConfigured } from '../lib/supabase';
import { Button } from './Button';
import { SupabaseModal } from './SupabaseModal';

interface NavbarProps {
  portal?: 'public' | 'hospital' | 'admin';
  onToggleSidebar?: () => void;
  sidebarOpen?: boolean;
}

export function Navbar({ portal = 'public', onToggleSidebar, sidebarOpen }: NavbarProps) {
  const { hospitalAuth, adminAuth, signOutHospital, signOutAdmin } = useAuth();
  const [supabaseModalOpen, setSupabaseModalOpen] = useState(false);
  const navigate = useNavigate();

  const handleSignOut = async () => {
    if (portal === 'admin') {
      await signOutAdmin();
      navigate('/admin/login');
    } else if (portal === 'hospital') {
      await signOutHospital();
      navigate('/hospital/login');
    }
  };

  return (
    <>
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onToggleSidebar && (
              <button
                type="button"
                onClick={onToggleSidebar}
                aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
                className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
              >
                {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            )}
            <Link to="/" className="flex items-center gap-2.5 min-w-0">
              <img src={logoUrl} alt="Med-Bridge logo" className="w-9 h-9 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-slate-900 tracking-tight text-base sm:text-lg block leading-none">
                  Med-Bridge
                </span>
                <span className="text-[11px] text-slate-500 hidden sm:block mt-0.5 truncate">
                  Emergency Health Record Prototype
                </span>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSupabaseModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
              title="Inspect Supabase connection status"
            >
              <Database className="w-3.5 h-3.5 text-clinical-700" aria-hidden="true" />
              <span className="hidden sm:inline">Backend:</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  isSupabaseConfigured ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </button>

            {portal === 'hospital' && hospitalAuth.hospital && (
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-clinical-50 border border-clinical-200 text-xs text-clinical-900">
                <Building2 className="w-3.5 h-3.5 text-clinical-700" aria-hidden="true" />
                <span className="font-semibold truncate max-w-[180px]">
                  {hospitalAuth.hospital.name}
                </span>
              </div>
            )}

            {portal === 'admin' && adminAuth.profile && (
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-tealcare-50 border border-tealcare-100 text-xs text-tealcare-800">
                <ShieldCheck className="w-3.5 h-3.5 text-tealcare-700" aria-hidden="true" />
                <span className="font-semibold">Admin Session (Tab-Only)</span>
              </div>
            )}

            {portal === 'public' ? (
              <div className="flex items-center gap-2">
                <Link
                  to="/hospital/login"
                  className="px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-clinical-700 text-white hover:bg-clinical-800"
                >
                  Hospital Sign-In
                </Link>
                <Link
                  to="/admin/login"
                  className="px-3 py-2 rounded-lg text-xs sm:text-sm font-medium border border-slate-300 text-slate-800 hover:bg-slate-50"
                >
                  Admin
                </Link>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={handleSignOut}>
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sign Out</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      <SupabaseModal open={supabaseModalOpen} onClose={() => setSupabaseModalOpen(false)} />
    </>
  );
}
