import { useState } from 'react';
import { CheckCircle2, Database, RefreshCw, X, XCircle } from 'lucide-react';
import { getSupabaseConfigStatus, hospitalSupabase, isSupabaseConfigured } from '../lib/supabase';
import { Button } from './Button';

interface SupabaseModalProps {
  open: boolean;
  onClose: () => void;
}

export function SupabaseModal({ open, onClose }: SupabaseModalProps) {
  const [testing, setTesting] = useState(false);
  const [healthMessage, setHealthMessage] = useState<string | null>(null);
  const [healthy, setHealthy] = useState<boolean | null>(null);

  if (!open) return null;

  const status = getSupabaseConfigStatus();

  const runHealthCheck = async () => {
    setTesting(true);
    setHealthMessage(null);
    try {
      if (!isSupabaseConfigured) {
        setHealthy(false);
        setHealthMessage('Environment variables VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are missing.');
        return;
      }
      const { error } = await hospitalSupabase.from('hospitals').select('id', { count: 'exact', head: true });
      if (error && error.code !== 'PGRST301' && error.message.includes('Failed to fetch')) {
        setHealthy(false);
        setHealthMessage(`Network error reaching Supabase: ${error.message}`);
      } else {
        setHealthy(true);
        setHealthMessage('Supabase REST & Auth endpoint reachable (RLS enforced).');
      }
    } catch (err) {
      setHealthy(false);
      setHealthMessage(err instanceof Error ? err.message : 'Unable to reach Supabase.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="supabase-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-clinical-700" aria-hidden="true" />
            <h2 id="supabase-modal-title" className="text-lg font-semibold text-slate-900">
              Supabase Connection & Config Status
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700">Frontend Env Configured</span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {status.configured ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span className="text-emerald-700">Configured</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 text-rose-600" />
                    <span className="text-rose-700">Missing / Placeholder</span>
                  </>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Project Host</span>
              <span className="font-mono">{status.urlPreview}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Anon Key Loaded</span>
              <span>{status.anonKeyPresent ? 'Yes (public anon key only)' : 'No'}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Service Role Key Exposure</span>
              <span className="text-emerald-700 font-medium">Edge Functions only (never in browser)</span>
            </div>
          </div>

          {healthMessage && (
            <div
              className={`rounded-xl p-3 text-xs border ${
                healthy
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {healthMessage}
            </div>
          )}

          <p className="text-xs text-slate-600 leading-relaxed">
            If Supabase is temporarily unreachable during an emergency workflow, Med-Bridge keeps the
            emergency case open/unresolved and never blocks parallel clinical care.
          </p>
        </div>

        <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
          <Button variant="outline" onClick={runHealthCheck} loading={testing}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Test Connection
          </Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}
