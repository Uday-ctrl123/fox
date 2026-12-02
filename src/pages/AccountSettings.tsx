import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, KeyRound } from 'lucide-react';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { useToast } from '../components/Toast';
import { adminSupabase, hospitalSupabase } from '../lib/supabase';
import { validatePasswordStrength } from '../lib/utils';
import { useAuth } from '../services/store';
import type { UserRole } from '../types/medbridge';

interface AccountSettingsProps {
  role: UserRole;
}

export function AccountSettings({ role }: AccountSettingsProps) {
  const { hospitalAuth, adminAuth, refreshProfile } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const auth = role === 'admin' ? adminAuth : hospitalAuth;
  const client = role === 'admin' ? adminSupabase : hospitalSupabase;
  const mustChange = Boolean(auth.profile?.must_change_password);
  const forcedFromState = Boolean(
    (location.state as { forcedPasswordChange?: boolean } | null)?.forcedPasswordChange,
  );

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const strength = validatePasswordStrength(newPassword);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!auth.user?.email) {
      setErrorMessage('No authenticated user email available.');
      return;
    }
    if (!currentPassword) {
      setErrorMessage('Please enter your current password.');
      return;
    }
    if (!strength.valid) {
      setErrorMessage(`New password does not meet strength requirements: ${strength.reasons.join(', ')}.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMessage('New password must be different from your current password.');
      return;
    }

    setSaving(true);
    try {
      // Verify current password before updating
      const { error: verifyErr } = await client.auth.signInWithPassword({
        email: auth.user.email,
        password: currentPassword,
      });
      if (verifyErr) {
        throw new Error('Current password is incorrect.');
      }

      const { error: updateErr } = await client.auth.updateUser({ password: newPassword });
      if (updateErr) {
        throw new Error(updateErr.message);
      }

      if (mustChange) {
        const { error: profileErr } = await client
          .from('profiles')
          .update({ must_change_password: false })
          .eq('user_id', auth.user.id);
        if (profileErr) {
          throw new Error(profileErr.message);
        }
        await refreshProfile(role);
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      addToast({
        type: 'success',
        title: 'Password updated',
        description: 'Your account password has been changed securely.',
      });

      if (mustChange && role === 'hospital') {
        navigate('/hospital', { replace: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update password.';
      setErrorMessage(msg);
      addToast({ type: 'error', title: 'Password update failed', description: msg });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Account Settings</h1>
        <p className="text-sm text-slate-600 mt-1">
          Manage credentials for {auth.profile?.full_name} ({auth.user?.email}).
        </p>
      </div>

      {(mustChange || forcedFromState) && (
        <div
          role="alert"
          className="rounded-xl bg-amber-50 border border-amber-300 p-4 flex items-start gap-3 text-amber-950"
        >
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-semibold">Temporary Password Change Required</p>
            <p className="mt-0.5 text-amber-900">
              You signed in with an administrator-issued temporary password. You must set a personal
              password before accessing hospital emergency workflows.
            </p>
          </div>
        </div>
      )}

      <Card
        title="Change Password"
        subtitle="Use a strong, unique password for this academic prototype account."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-900"
            >
              {errorMessage}
            </div>
          )}

          <div>
            <label htmlFor="current-pw" className="block text-sm font-medium text-slate-800 mb-1.5">
              Current Password
            </label>
            <input
              id="current-pw"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>

          <div>
            <label htmlFor="new-pw" className="block text-sm font-medium text-slate-800 mb-1.5">
              New Password
            </label>
            <input
              id="new-pw"
              type="password"
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
            <p className="font-semibold text-slate-700 mb-1">Password strength rules:</p>
            {[
              { label: 'At least 10 characters', ok: newPassword.length >= 10 },
              { label: 'At least one uppercase letter', ok: /[A-Z]/.test(newPassword) },
              { label: 'At least one lowercase letter', ok: /[a-z]/.test(newPassword) },
              { label: 'At least one number', ok: /[0-9]/.test(newPassword) },
              { label: 'At least one special character', ok: /[^A-Za-z0-9]/.test(newPassword) },
            ].map((rule) => (
              <div
                key={rule.label}
                className={`flex items-center gap-2 ${
                  rule.ok ? 'text-emerald-700 font-medium' : 'text-slate-600'
                }`}
              >
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${rule.ok ? 'text-emerald-600' : 'text-slate-300'}`}
                  aria-hidden="true"
                />
                <span>{rule.label}</span>
              </div>
            ))}
          </div>

          <div>
            <label htmlFor="confirm-pw" className="block text-sm font-medium text-slate-800 mb-1.5">
              Confirm New Password
            </label>
            <input
              id="confirm-pw"
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>

          <div className="pt-2">
            <Button type="submit" loading={saving}>
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              Update Password
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
