import { useCallback, useEffect, useState } from 'react';
import { Eye, RefreshCw, X } from 'lucide-react';
import { adminSupabase } from '../lib/supabase';
import { formatDateTime } from '../lib/utils';
import type { EmergencyCase, Hospital } from '../types/medbridge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { StatusBadge } from '../components/StatusBadge';
import { Table } from '../components/Table';
import { useToast } from '../components/Toast';

export function CasesManagement() {
  const { addToast } = useToast();
  const [cases, setCases] = useState<EmergencyCase[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState('');
  const [hospitalFilter, setHospitalFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedCase, setSelectedCase] = useState<EmergencyCase | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: hospData }, { data: caseData, error: caseErr }] = await Promise.all([
        adminSupabase.from('hospitals').select('*').order('name'),
        adminSupabase
          .from('emergency_cases')
          .select('*, hospitals(id, name, city, state), patients(id, health_record_id, full_name)')
          .order('opened_at', { ascending: false }),
      ]);

      if (caseErr) throw new Error(caseErr.message);
      setHospitals((hospData as Hospital[]) ?? []);
      setCases((caseData as EmergencyCase[]) ?? []);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Unable to load emergency cases',
        description: err instanceof Error ? err.message : 'Query failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = cases.filter((c) => {
    if (statusFilter && c.status !== statusFilter) return false;
    if (hospitalFilter && c.hospital_id !== hospitalFilter) return false;
    if (dateFilter && !c.opened_at.startsWith(dateFilter)) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Emergency Cases Management</h1>
          <p className="text-sm text-slate-600 mt-1">
            Cross-hospital oversight of emergency identification cases. Unresolved cases remain open
            while clinical treatment runs independently in parallel.
          </p>
        </div>
        <Button variant="outline" onClick={() => void loadData()}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      <Card title="Filter Cases">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="case-status" className="block text-xs font-medium text-slate-700 mb-1">
              Case Status
            </label>
            <select
              id="case-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            >
              <option value="">All statuses</option>
              <option value="open">open</option>
              <option value="unresolved">unresolved</option>
              <option value="resolved">resolved</option>
            </select>
          </div>

          <div>
            <label htmlFor="case-hospital" className="block text-xs font-medium text-slate-700 mb-1">
              Hospital
            </label>
            <select
              id="case-hospital"
              value={hospitalFilter}
              onChange={(e) => setHospitalFilter(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            >
              <option value="">All hospitals</option>
              {hospitals.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="case-date" className="block text-xs font-medium text-slate-700 mb-1">
              Opened Date
            </label>
            <input
              id="case-date"
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
        </div>
      </Card>

      <Table
        loading={loading}
        data={filtered}
        rowKey={(row) => row.id}
        emptyMessage="No emergency cases match the selected filters."
        columns={[
          {
            key: 'provisional_ref',
            header: 'Provisional Ref',
            render: (row) => (
              <span className="font-mono text-xs font-semibold text-slate-900">
                {row.provisional_ref}
              </span>
            ),
          },
          {
            key: 'hospital',
            header: 'Hospital',
            render: (row) => (
              <div>
                <p className="font-medium text-slate-800">{row.hospitals?.name ?? row.hospital_id}</p>
                {row.hospitals && (
                  <p className="text-xs text-slate-500">
                    {row.hospitals.city}, {row.hospitals.state}
                  </p>
                )}
              </div>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            render: (row) => <StatusBadge status={row.status} />,
          },
          {
            key: 'method',
            header: 'Method',
            render: (row) => (
              <span className="text-xs text-slate-700">
                {row.identification_method.replace(/_/g, ' ')}
              </span>
            ),
          },
          {
            key: 'opened_at',
            header: 'Opened At',
            render: (row) => <span className="text-xs text-slate-600">{formatDateTime(row.opened_at)}</span>,
          },
          {
            key: 'actions',
            header: 'Detail',
            render: (row) => (
              <Button variant="outline" size="sm" onClick={() => setSelectedCase(row)}>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                View
              </Button>
            ),
          },
        ]}
      />

      {selectedCase && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="case-detail-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="case-detail-title" className="text-lg font-semibold text-slate-900">
                Case {selectedCase.provisional_ref}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedCase(null)}
                aria-label="Close case details"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Status</span>
                <StatusBadge status={selectedCase.status} />
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Hospital</span>
                <span className="font-medium text-slate-900">
                  {selectedCase.hospitals?.name ?? selectedCase.hospital_id}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Identification Method</span>
                <span className="text-slate-800">
                  {selectedCase.identification_method.replace(/_/g, ' ')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Linked Health Record ID</span>
                <span className="font-mono text-slate-900">
                  {selectedCase.patients?.health_record_id ?? 'Not confirmed'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Opened At</span>
                <span className="text-slate-700">{formatDateTime(selectedCase.opened_at)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Resolved At</span>
                <span className="text-slate-700">{formatDateTime(selectedCase.resolved_at)}</span>
              </div>
            </div>
            <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex justify-end">
              <Button onClick={() => setSelectedCase(null)}>Close</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
