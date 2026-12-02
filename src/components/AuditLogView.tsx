import { useCallback, useEffect, useState } from 'react';
import { Download, Filter, RefreshCw } from 'lucide-react';
import { adminSupabase, hospitalSupabase } from '../lib/supabase';
import { auditLogsToCsv, formatAuditLogRow } from '../lib/utils';
import type { AuditLog, Hospital } from '../types/medbridge';
import { Button } from './Button';
import { Card } from './Card';
import { StatusBadge } from './StatusBadge';
import { Table } from './Table';
import { useToast } from './Toast';

interface AuditLogViewProps {
  role?: 'admin' | 'hospital';
}

const PAGE_SIZE = 15;

export function AuditLogView({ role = 'admin' }: AuditLogViewProps) {
  const client = role === 'admin' ? adminSupabase : hospitalSupabase;
  const { addToast } = useToast();

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);

  const [actorFilter, setActorFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [hospitalFilter, setHospitalFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  useEffect(() => {
    if (role !== 'admin') return;
    void (async () => {
      const { data } = await client.from('hospitals').select('*').order('name');
      if (data) setHospitals(data as Hospital[]);
    })();
  }, [client, role]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      let query = client
        .from('audit_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false });

      if (actorFilter.trim()) {
        query = query.ilike('actor_role', `%${actorFilter.trim()}%`);
      }
      if (actionFilter.trim()) {
        query = query.ilike('action', `%${actionFilter.trim()}%`);
      }
      if (hospitalFilter) {
        query = query.eq('hospital_id', hospitalFilter);
      }
      if (outcomeFilter) {
        query = query.eq('outcome', outcomeFilter);
      }
      if (fromDate) {
        query = query.gte('created_at', `${fromDate}T00:00:00.000Z`);
      }
      if (toDate) {
        query = query.lte('created_at', `${toDate}T23:59:59.999Z`);
      }

      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, count, error } = await query.range(from, to);

      if (error) {
        throw new Error(error.message);
      }

      setLogs((data as AuditLog[]) ?? []);
      setTotalCount(count ?? 0);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Failed to load audit logs',
        description: err instanceof Error ? err.message : 'Unable to query audit_logs.',
      });
    } finally {
      setLoading(false);
    }
  }, [
    actionFilter,
    actorFilter,
    addToast,
    client,
    fromDate,
    hospitalFilter,
    outcomeFilter,
    page,
    toDate,
  ]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const handleExportCsv = async () => {
    try {
      let query = client
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000);

      if (actorFilter.trim()) query = query.ilike('actor_role', `%${actorFilter.trim()}%`);
      if (actionFilter.trim()) query = query.ilike('action', `%${actionFilter.trim()}%`);
      if (hospitalFilter) query = query.eq('hospital_id', hospitalFilter);
      if (outcomeFilter) query = query.eq('outcome', outcomeFilter);
      if (fromDate) query = query.gte('created_at', `${fromDate}T00:00:00.000Z`);
      if (toDate) query = query.lte('created_at', `${toDate}T23:59:59.999Z`);

      const { data, error } = await query;
      if (error) throw new Error(error.message);

      const csv = auditLogsToCsv((data as AuditLog[]) ?? []);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `medbridge-audit-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      addToast({ type: 'success', title: 'Audit CSV exported', description: 'Filtered audit rows downloaded.' });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'CSV export failed',
        description: err instanceof Error ? err.message : 'Unable to export audit logs.',
      });
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Audit Log</h1>
          <p className="text-sm text-slate-600 mt-1">
            Tamper-resistant server-side trail. Records actor, action, target reference, timestamp, and
            outcome—never raw biometrics, DNA sequences, or credentials.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => void fetchLogs()}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Refresh
          </Button>
          <Button variant="secondary" onClick={handleExportCsv}>
            <Download className="w-4 h-4" aria-hidden="true" />
            Export CSV
          </Button>
        </div>
      </div>

      <Card title="Filter Audit Trail" subtitle="Narrow events by actor role, action, hospital, outcome, or date range.">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label htmlFor="audit-actor" className="block text-xs font-medium text-slate-700 mb-1">
              Actor Role
            </label>
            <input
              id="audit-actor"
              type="text"
              placeholder="admin / hospital"
              value={actorFilter}
              onChange={(e) => {
                setPage(0);
                setActorFilter(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div>
            <label htmlFor="audit-action" className="block text-xs font-medium text-slate-700 mb-1">
              Action
            </label>
            <input
              id="audit-action"
              type="text"
              placeholder="e.g. MATCH_CONFIRMED"
              value={actionFilter}
              onChange={(e) => {
                setPage(0);
                setActionFilter(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          {role === 'admin' && (
            <div>
              <label htmlFor="audit-hospital" className="block text-xs font-medium text-slate-700 mb-1">
                Hospital
              </label>
              <select
                id="audit-hospital"
                value={hospitalFilter}
                onChange={(e) => {
                  setPage(0);
                  setHospitalFilter(e.target.value);
                }}
                className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="">All hospitals</option>
                {hospitals.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="audit-outcome" className="block text-xs font-medium text-slate-700 mb-1">
              Outcome
            </label>
            <select
              id="audit-outcome"
              value={outcomeFilter}
              onChange={(e) => {
                setPage(0);
                setOutcomeFilter(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">All outcomes</option>
              <option value="success">success</option>
              <option value="not_confirmed">not_confirmed</option>
              <option value="failure">failure</option>
              <option value="rejected">rejected</option>
            </select>
          </div>

          <div>
            <label htmlFor="audit-from" className="block text-xs font-medium text-slate-700 mb-1">
              From Date
            </label>
            <input
              id="audit-from"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setPage(0);
                setFromDate(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div>
            <label htmlFor="audit-to" className="block text-xs font-medium text-slate-700 mb-1">
              To Date
            </label>
            <input
              id="audit-to"
              type="date"
              value={toDate}
              onChange={(e) => {
                setPage(0);
                setToDate(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
            Showing {logs.length} of {totalCount} matching entries
          </span>
          <button
            type="button"
            onClick={() => {
              setActorFilter('');
              setActionFilter('');
              setHospitalFilter('');
              setOutcomeFilter('');
              setFromDate('');
              setToDate('');
              setPage(0);
            }}
            className="text-clinical-700 hover:underline font-medium"
          >
            Clear filters
          </button>
        </div>
      </Card>

      <Table
        loading={loading}
        data={logs}
        rowKey={(row) => row.id}
        emptyMessage="No audit entries match the current filters."
        columns={[
          {
            key: 'timestamp',
            header: 'Timestamp',
            render: (row) => (
              <span className="text-xs text-slate-600 whitespace-nowrap">
                {formatAuditLogRow(row).timestamp}
              </span>
            ),
          },
          {
            key: 'actor',
            header: 'Actor',
            render: (row) => (
              <span className="text-xs font-medium text-slate-800">{formatAuditLogRow(row).actor}</span>
            ),
          },
          {
            key: 'action',
            header: 'Action',
            render: (row) => (
              <span className="font-mono text-xs font-semibold text-clinical-900">{row.action}</span>
            ),
          },
          {
            key: 'target',
            header: 'Target Ref',
            render: (row) => <span className="font-mono text-xs text-slate-700">{row.target_ref}</span>,
          },
          {
            key: 'outcome',
            header: 'Outcome',
            render: (row) => <StatusBadge status={row.outcome} />,
          },
          {
            key: 'metadata',
            header: 'Sanitized Details',
            render: (row) => (
              <span className="text-xs text-slate-600 break-all">
                {formatAuditLogRow(row).metadataSummary}
              </span>
            ),
          },
        ]}
      />

      <div className="flex items-center justify-between text-sm">
        <span className="text-slate-600">
          Page {page + 1} of {totalPages}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
