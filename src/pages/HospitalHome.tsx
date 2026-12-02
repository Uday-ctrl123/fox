import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  Dna,
  FileSearch,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { hospitalSupabase } from '../lib/supabase';
import { formatDateTime } from '../lib/utils';
import { useAuth } from '../services/store';
import type { EmergencyCase } from '../types/medbridge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { StatusBadge } from '../components/StatusBadge';
import { Table } from '../components/Table';
import { useToast } from '../components/Toast';

export function HospitalHome() {
  const { hospitalAuth } = useAuth();
  const { addToast } = useToast();
  const [cases, setCases] = useState<EmergencyCase[]>([]);
  const [loading, setLoading] = useState(true);

  const loadCases = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await hospitalSupabase
        .from('emergency_cases')
        .select('*, patients(id, health_record_id, full_name)')
        .order('opened_at', { ascending: false })
        .limit(20);

      if (error) throw new Error(error.message);
      setCases((data as EmergencyCase[]) ?? []);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Unable to fetch emergency cases',
        description: err instanceof Error ? err.message : 'Check network or Supabase connection.',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  const openCases = cases.filter((c) => c.status === 'open' || c.status === 'unresolved');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-clinical-700">
            Hospital Emergency Desk
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-0.5">
            {hospitalAuth.hospital?.name}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {hospitalAuth.hospital?.city}, {hospitalAuth.hospital?.state} · Registration{' '}
            <span className="font-mono">{hospitalAuth.hospital?.registration_id}</span>
          </p>
        </div>
        <Button variant="outline" onClick={() => void loadCases()}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Refresh Cases
        </Button>
      </div>

      {/* Mandatory Parallel Treatment Notice */}
      <div
        role="note"
        className="rounded-2xl bg-clinical-900 text-white p-5 flex items-start gap-3.5 shadow-sm"
      >
        <Activity className="w-6 h-6 text-tealcare-100 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-semibold text-base">
            Treatment NEVER waits for identification.
          </p>
          <p className="text-sm text-clinical-100 mt-1 leading-relaxed">
            Identity resolution runs strictly in parallel with emergency care. An unresolved or failed
            lookup never indicates an unregistered patient and never blocks clinical stabilisation.
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link
          to="/hospital/identify"
          className="group bg-white border-2 border-clinical-600 rounded-2xl p-5 shadow-sm hover:bg-clinical-50 transition-colors flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between">
            <span className="w-11 h-11 rounded-xl bg-clinical-700 text-white flex items-center justify-center">
              <FileSearch className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold text-clinical-700 uppercase">Step 1: Biometrics</span>
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Identify Unknown Patient</h2>
            <p className="text-sm text-slate-600 mt-1">
              Open a provisional emergency case and run biometric-first lookup (DNA fallback only if inconclusive).
            </p>
          </div>
        </Link>

        <Link
          to="/hospital/enrol"
          className="group bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:border-clinical-400 transition-colors flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between">
            <span className="w-11 h-11 rounded-xl bg-tealcare-600 text-white flex items-center justify-center">
              <UserPlus className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold text-tealcare-700 uppercase">Pre-Enrolment</span>
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Enrol Patient</h2>
            <p className="text-sm text-slate-600 mt-1">
              Capture revocable consent, issue a unique Health Record ID, and link biometric/DNA references.
            </p>
          </div>
        </Link>

        <Link
          to="/hospital/dna/verify"
          className="group bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:border-clinical-400 transition-colors flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between">
            <span className="w-11 h-11 rounded-xl bg-slate-800 text-white flex items-center justify-center">
              <Dna className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold text-slate-600 uppercase">Fallback</span>
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">DNA STR Fallback</h2>
            <p className="text-sm text-slate-600 mt-1">
              Verify simulated 13-locus CODIS STR profiles when biometrics are unavailable or inconclusive.
            </p>
          </div>
        </Link>
      </div>

      {/* Open Cases */}
      <Card
        title={`Open & Unresolved Emergency Cases (${openCases.length})`}
        subtitle="Cases remain open until a staff member explicitly confirms a candidate above threshold."
        headerAction={
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <AlertCircle className="w-4 h-4 text-amber-600" aria-hidden="true" />
            {cases.length} recent cases
          </span>
        }
      >
        <Table
          loading={loading}
          data={cases}
          rowKey={(c) => c.id}
          emptyMessage="No emergency cases recorded at this hospital yet."
          columns={[
            {
              key: 'ref',
              header: 'Provisional Ref',
              render: (c) => <span className="font-mono text-xs font-semibold">{c.provisional_ref}</span>,
            },
            {
              key: 'status',
              header: 'Status',
              render: (c) => <StatusBadge status={c.status} />,
            },
            {
              key: 'method',
              header: 'Method',
              render: (c) => (
                <span className="text-xs text-slate-700">
                  {c.identification_method.replace(/_/g, ' ')}
                </span>
              ),
            },
            {
              key: 'patient',
              header: 'Linked Record',
              render: (c) =>
                c.patients ? (
                  <span className="font-mono text-xs text-clinical-800">
                    {c.patients.health_record_id}
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">Identity not confirmed</span>
                ),
            },
            {
              key: 'opened',
              header: 'Opened',
              render: (c) => <span className="text-xs text-slate-600">{formatDateTime(c.opened_at)}</span>,
            },
            {
              key: 'action',
              header: 'Workflow',
              render: (c) =>
                c.status === 'resolved' && c.patient_id ? (
                  <Link
                    to={`/hospital/records/${c.patient_id}`}
                    className="inline-flex items-center px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                  >
                    View Record
                  </Link>
                ) : (
                  <Link
                    to={`/hospital/identify?caseId=${c.id}`}
                    className="inline-flex items-center px-3 py-1.5 rounded-lg bg-clinical-700 text-white text-xs font-semibold hover:bg-clinical-800"
                  >
                    Resume Lookup
                  </Link>
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
