import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Mail, ShieldCheck } from 'lucide-react';
import { DisclaimerBanner } from '../components/DisclaimerBanner';
import { Navbar } from '../components/Navbar';
import { Button } from '../components/Button';
import { useToast } from '../components/Toast';
import { useAuth } from '../services/store';

export function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { signInAdmin } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await signInAdmin(email, password);
      addToast({
        type: 'success',
        title: 'Administrator authenticated',
        description: 'Session uses tab-scoped sessionStorage and clears on browser/tab close.',
      });
      navigate('/admin', { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to sign in.';
      setErrorMessage(message);
      addToast({ type: 'error', title: 'Admin sign-in rejected', description: message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <DisclaimerBanner />
      <Navbar portal="public" />

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-2 text-center">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-tealcare-50 border border-tealcare-100 flex items-center justify-center text-tealcare-700">
              <ShieldCheck className="w-6 h-6" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900">System Administrator Sign-In</h1>
            <p className="text-sm text-slate-600">
              Non-persistent session: closing this tab or starting a new browser session requires re-authentication.
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-sm text-rose-900"
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-email" className="block text-sm font-medium text-slate-800 mb-1.5">
                Administrator Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" aria-hidden="true" />
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@medbridge.example"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 border border-slate-300 rounded-xl text-sm focus:border-clinical-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" aria-hidden="true" />
                <input
                  id="admin-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter administrator password"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 border border-slate-300 rounded-xl text-sm focus:border-clinical-600"
                />
              </div>
            </div>

            <Button type="submit" variant="secondary" size="lg" className="w-full" loading={submitting}>
              Sign In as Administrator
            </Button>
          </form>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <Link to="/" className="hover:text-clinical-700 font-medium">
              &larr; Back to Overview
            </Link>
            <Link to="/hospital/login" className="hover:text-clinical-700 font-medium">
              Hospital Staff Sign-In &rarr;
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
