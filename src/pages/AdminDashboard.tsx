import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Building2,
  Edit3,
  KeyRound,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import { adminSupabase, invokeEdgeFunction } from '../lib/supabase';
import { formatDateTime, generateTemporaryPassword } from '../lib/utils';
import type { Hospital } from '../types/medbridge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { StatusBadge } from '../components/StatusBadge';
import { Table } from '../components/Table';
import { useToast } from '../components/Toast';

interface AdminDashboardProps {
  mode?: 'overview' | 'hospitals';
}

interface HospitalDraftRow {
  name: string;
  city: string;
  state: string;
  registration_id: string;
  contact_email: string;
  temporary_password: string;
}

const emptyDraft = (): HospitalDraftRow => ({
  name: '',
  city: '',
  state: '',
  registration_id: '',
  contact_email: '',
  temporary_password: generateTemporaryPassword(),
});

export function AdminDashboard({ mode = 'overview' }: AdminDashboardProps) {
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [metrics, setMetrics] = useState({
    totalHospitals: 0,
    activeHospitals: 0,
    deactivatedHospitals: 0,
    totalPatients: 0,
    openCases: 0,
    resolvedCases: 0,
    identifications7d: 0,
  });

  // Single add form (supports adding repeatedly)
  const [singleForm, setSingleForm] = useState<HospitalDraftRow>(emptyDraft);
  const [addingSingle, setAddingSingle] = useState(false);

  // Bulk multi-row add form
  const [showBulkForm, setShowBulkForm] = useState(false);
  const [bulkRows, setBulkRows] = useState<HospitalDraftRow[]>([emptyDraft(), emptyDraft()]);
  const [addingBulk, setAddingBulk] = useState(false);

  // Per-row modals: edit, reset password, deactivate/reactivate confirm
  const [editingHospital, setEditingHospital] = useState<Hospital | null>(null);
  const [editPatch, setEditPatch] = useState({ name: '', city: '', state: '', registration_id: '' });
  const [resetHospital, setResetHospital] = useState<Hospital | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState(generateTemporaryPassword());
  const [toggleHospital, setToggleHospital] = useState<Hospital | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      const [hospRes, patCountRes, casesRes, id7dRes] = await Promise.all([
        adminSupabase.from('hospitals').select('*').order('created_at', { ascending: false }),
        adminSupabase.from('patients').select('id', { count: 'exact', head: true }),
        adminSupabase.from('emergency_cases').select('id, status'),
        adminSupabase
          .from('emergency_cases')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'resolved')
          .gte('resolved_at', sevenDaysAgo),
      ]);

      if (hospRes.error) throw new Error(hospRes.error.message);

      const hospList = (hospRes.data as Hospital[]) ?? [];
      const caseList = (casesRes.data as Array<{ id: string; status: string }>) ?? [];

      setHospitals(hospList);
      setMetrics({
        totalHospitals: hospList.length,
        activeHospitals: hospList.filter((h) => h.status === 'active').length,
        deactivatedHospitals: hospList.filter((h) => h.status === 'deactivated').length,
        totalPatients: patCountRes.count ?? 0,
        openCases: caseList.filter((c) => c.status === 'open' || c.status === 'unresolved').length,
        resolvedCases: caseList.filter((c) => c.status === 'resolved').length,
        identifications7d: id7dRes.count ?? 0,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Failed to load admin metrics',
        description: err instanceof Error ? err.message : 'Unable to query Supabase.',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const handleAddSingle = async (e: FormEvent) => {
    e.preventDefault();
    setAddingSingle(true);
    try {
      await invokeEdgeFunction(adminSupabase, 'admin-manage-hospital', {
        action: 'create',
        hospital: singleForm,
      });
      addToast({
        type: 'success',
        title: 'Hospital provisioned',
        description: `${singleForm.name} can now sign in at /hospital/login (password change enforced on first login).`,
      });
      setSingleForm(emptyDraft());
      await loadDashboardData();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Failed to create hospital',
        description: err instanceof Error ? err.message : 'Request rejected.',
      });
    } finally {
      setAddingSingle(false);
    }
  };

  const handleBulkAdd = async (e: FormEvent) => {
    e.preventDefault();
    setAddingBulk(true);
    try {
      const res = await invokeEdgeFunction<{
        created: Hospital[];
        errors: Array<{ index: number; registration_id: string; error: string }>;
      }>(adminSupabase, 'admin-manage-hospital', {
        action: 'bulk_create',
        hospitals: bulkRows,
      });
      addToast({
        type: res.errors.length > 0 ? 'warning' : 'success',
        title: `Bulk provisioning: ${res.created.length} created`,
        description:
          res.errors.length > 0
            ? `${res.errors.length} row(s) failed: ${res.errors.map((x) => `${x.registration_id}: ${x.error}`).join('; ')}`
            : 'All hospital accounts are immediately active.',
      });
      if (res.errors.length === 0) {
        setBulkRows([emptyDraft(), emptyDraft()]);
        setShowBulkForm(false);
      }
      await loadDashboardData();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Bulk provisioning failed',
        description: err instanceof Error ? err.message : 'Unable to provision hospitals.',
      });
    } finally {
      setAddingBulk(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingHospital) return;
    setActionLoading(true);
    try {
      await invokeEdgeFunction(adminSupabase, 'admin-manage-hospital', {
        action: 'update',
        hospital_id: editingHospital.id,
        updates: editPatch,
      });
      addToast({ type: 'success', title: 'Hospital updated' });
      setEditingHospital(null);
      await loadDashboardData();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to save changes.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetHospital) return;
    setActionLoading(true);
    try {
      await invokeEdgeFunction(adminSupabase, 'admin-manage-hospital', {
        action: 'reset_password',
        hospital_id: resetHospital.id,
        temporary_password: resetPasswordVal,
      });
      addToast({
        type: 'success',
        title: 'Temporary password reset',
        description: `${resetHospital.name} must change this password on next sign-in.`,
      });
      setResetHospital(null);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Password reset failed',
        description: err instanceof Error ? err.message : 'Unable to reset password.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleHospital) return;
    setActionLoading(true);
    const action = toggleHospital.status === 'active' ? 'deactivate' : 'reactivate';
    try {
      await invokeEdgeFunction(adminSupabase, 'admin-manage-hospital', {
        action,
        hospital_id: toggleHospital.id,
      });
      addToast({
        type: 'success',
        title: action === 'deactivate' ? 'Hospital deactivated' : 'Hospital reactivated',
        description:
          action === 'deactivate'
            ? 'Active sessions and future sign-ins for this hospital are now blocked.'
            : 'Hospital sign-in access restored.',
      });
      setToggleHospital(null);
      await loadDashboardData();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Status change failed',
        description: err instanceof Error ? err.message : 'Unable to update hospital status.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  if (mode === 'overview') {
    const cards = [
      {
        label: 'Total Hospitals Added',
        value: metrics.totalHospitals,
        sub: `${metrics.activeHospitals} active · ${metrics.deactivatedHospitals} deactivated`,
        icon: Building2,
      },
      {
        label: 'Total Enrolled Patients',
        value: metrics.totalPatients,
        sub: 'Synthetic consent-backed records',
        icon: Users,
      },
      {
        label: 'Emergency Cases',
        value: `${metrics.openCases} open`,
        sub: `${metrics.resolvedCases} resolved total`,
        icon: Activity,
      },
      {
        label: 'Identifications (Last 7 Days)',
        value: metrics.identifications7d,
        sub: 'Human-confirmed matches only',
        icon: KeyRound,
      },
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Administrator Overview</h1>
            <p className="text-sm text-slate-600 mt-1">
              Live operational telemetry from Supabase across enrolled hospitals and emergency cases.
            </p>
          </div>
          <Button variant="outline" onClick={() => void loadDashboardData()}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Refresh Metrics
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex items-start justify-between gap-3"
              >
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {card.label}
                  </p>
                  <p className="text-2xl font-bold text-slate-900 mt-2">
                    {loading ? '—' : card.value}
                  </p>
                  <p className="text-xs text-slate-600 mt-1">{card.sub}</p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-clinical-50 text-clinical-700 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
              </div>
            );
          })}
        </div>

        <Card
          title="Recent Provisioned Hospitals"
          subtitle="Manage hospitals, issue temporary credentials, or deactivate tenants in the Hospitals tab."
        >
          <Table
            loading={loading}
            data={hospitals.slice(0, 6)}
            rowKey={(h) => h.id}
            emptyMessage="No hospitals provisioned yet. Open the Hospitals tab to add one or more hospitals."
            columns={[
              { key: 'name', header: 'Hospital', render: (h) => <span className="font-medium">{h.name}</span> },
              {
                key: 'location',
                header: 'City / State',
                render: (h) => `${h.city}, ${h.state}`,
              },
              {
                key: 'reg',
                header: 'Registration ID',
                render: (h) => <span className="font-mono text-xs">{h.registration_id}</span>,
              },
              { key: 'status', header: 'Status', render: (h) => <StatusBadge status={h.status} /> },
            ]}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hospitals Management</h1>
          <p className="text-sm text-slate-600 mt-1">
            Provision single or multiple hospital accounts atomically (Auth user + hospital + profile).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setShowBulkForm((v) => !v)}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            {showBulkForm ? 'Hide Bulk-Add Form' : 'Bulk-Add Multiple Hospitals'}
          </Button>
          <Button variant="outline" onClick={() => void loadDashboardData()}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      <Card
        title="Add Hospital Account"
        subtitle="Submit to provision a hospital immediately; form resets so you can add as many hospitals as needed."
      >
        <form onSubmit={handleAddSingle} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label htmlFor="hosp-name" className="block text-xs font-medium text-slate-700 mb-1">
              Hospital Name *
            </label>
            <input
              id="hosp-name"
              required
              value={singleForm.name}
              onChange={(e) => setSingleForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. City Central Emergency"
              className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label htmlFor="hosp-city" className="block text-xs font-medium text-slate-700 mb-1">
              City *
            </label>
            <input
              id="hosp-city"
              required
              value={singleForm.city}
              onChange={(e) => setSingleForm((p) => ({ ...p, city: e.target.value }))}
              placeholder="Bengaluru"
              className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label htmlFor="hosp-state" className="block text-xs font-medium text-slate-700 mb-1">
              State *
            </label>
            <input
              id="hosp-state"
              required
              value={singleForm.state}
              onChange={(e) => setSingleForm((p) => ({ ...p, state: e.target.value }))}
              placeholder="Karnataka"
              className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label htmlFor="hosp-reg" className="block text-xs font-medium text-slate-700 mb-1">
              Registration ID *
            </label>
            <input
              id="hosp-reg"
              required
              value={singleForm.registration_id}
              onChange={(e) => setSingleForm((p) => ({ ...p, registration_id: e.target.value }))}
              placeholder="REG-SYN-003"
              className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="hosp-email" className="block text-xs font-medium text-slate-700 mb-1">
              Contact / Login Email *
            </label>
            <input
              id="hosp-email"
              type="email"
              required
              value={singleForm.contact_email}
              onChange={(e) => setSingleForm((p) => ({ ...p, contact_email: e.target.value }))}
              placeholder="desk@hospital.example"
              className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label htmlFor="hosp-pw" className="block text-xs font-medium text-slate-700 mb-1">
              Temporary Password *
            </label>
            <div className="flex gap-2">
              <input
                id="hosp-pw"
                required
                value={singleForm.temporary_password}
                onChange={(e) => setSingleForm((p) => ({ ...p, temporary_password: e.target.value }))}
                className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setSingleForm((p) => ({ ...p, temporary_password: generateTemporaryPassword() }))
                }
                title="Generate strong temporary password"
              >
                <Wand2 className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-2">
            <Button type="submit" loading={addingSingle}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Hospital
            </Button>
          </div>
        </form>
      </Card>

      {showBulkForm && (
        <Card
          title="Bulk-Add Multiple Hospitals"
          subtitle="Add several hospital rows at once; each receives an Auth account, hospital tenant, and forced password change."
        >
          <form onSubmit={handleBulkAdd} className="space-y-4">
            {bulkRows.map((row, idx) => (
              <div
                key={idx}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Name</label>
                  <input
                    required
                    value={row.name}
                    onChange={(e) =>
                      setBulkRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                      )
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                  <input
                    required
                    value={row.city}
                    onChange={(e) =>
                      setBulkRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, city: e.target.value } : item)),
                      )
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                  <input
                    required
                    value={row.state}
                    onChange={(e) =>
                      setBulkRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, state: e.target.value } : item)),
                      )
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Reg ID</label>
                  <input
                    required
                    value={row.registration_id}
                    onChange={(e) =>
                      setBulkRows((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, registration_id: e.target.value } : item,
                        ),
                      )
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm font-mono bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={row.contact_email}
                    onChange={(e) =>
                      setBulkRows((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, contact_email: e.target.value } : item,
                        ),
                      )
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <div className="flex gap-1.5">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Temp Password</label>
                    <input
                      required
                      value={row.temporary_password}
                      onChange={(e) =>
                        setBulkRows((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, temporary_password: e.target.value } : item,
                          ),
                        )
                      }
                      className="w-full min-h-[40px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white"
                    />
                  </div>
                  {bulkRows.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label="Remove hospital row"
                      onClick={() => setBulkRows((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="w-4 h-4 text-rose-600" />
                    </Button>
                  )}
                </div>
              </div>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBulkRows((prev) => [...prev, emptyDraft()])}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Another Row
              </Button>
              <Button type="submit" variant="secondary" loading={addingBulk}>
                Provision {bulkRows.length} Hospitals
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Table
        loading={loading}
        data={hospitals}
        rowKey={(h) => h.id}
        emptyMessage="No hospitals found."
        columns={[
          {
            key: 'name',
            header: 'Hospital',
            render: (h) => (
              <div>
                <p className="font-semibold text-slate-900">{h.name}</p>
                <p className="text-xs text-slate-500">{h.contact_email}</p>
              </div>
            ),
          },
          {
            key: 'loc',
            header: 'Location',
            render: (h) => `${h.city}, ${h.state}`,
          },
          {
            key: 'reg',
            header: 'Registration ID',
            render: (h) => <span className="font-mono text-xs">{h.registration_id}</span>,
          },
          {
            key: 'status',
            header: 'Status',
            render: (h) => <StatusBadge status={h.status} />,
          },
          {
            key: 'created',
            header: 'Created',
            render: (h) => <span className="text-xs text-slate-600">{formatDateTime(h.created_at)}</span>,
          },
          {
            key: 'actions',
            header: 'Actions',
            render: (h) => (
              <div className="flex flex-wrap gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingHospital(h);
                    setEditPatch({
                      name: h.name,
                      city: h.city,
                      state: h.state,
                      registration_id: h.registration_id,
                    });
                  }}
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  Edit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setResetHospital(h);
                    setResetPasswordVal(generateTemporaryPassword());
                  }}
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  Reset PW
                </Button>
                <Button
                  variant={h.status === 'active' ? 'danger' : 'secondary'}
                  size="sm"
                  onClick={() => setToggleHospital(h)}
                >
                  <Power className="w-3.5 h-3.5" aria-hidden="true" />
                  {h.status === 'active' ? 'Deactivate' : 'Reactivate'}
                </Button>
              </div>
            ),
          },
        ]}
      />

      {/* Edit Modal */}
      {editingHospital && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl shadow-xl max-w-md w-full border border-slate-200 p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-slate-900">Edit Hospital Details</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Name</label>
              <input
                required
                value={editPatch.name}
                onChange={(e) => setEditPatch((p) => ({ ...p, name: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                <input
                  required
                  value={editPatch.city}
                  onChange={(e) => setEditPatch((p) => ({ ...p, city: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                <input
                  required
                  value={editPatch.state}
                  onChange={(e) => setEditPatch((p) => ({ ...p, state: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Registration ID</label>
              <input
                required
                value={editPatch.registration_id}
                onChange={(e) => setEditPatch((p) => ({ ...p, registration_id: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditingHospital(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={actionLoading}>
                Save Changes
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetHospital && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <form
            onSubmit={handleResetPassword}
            className="bg-white rounded-2xl shadow-xl max-w-md w-full border border-slate-200 p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              Reset Password — {resetHospital.name}
            </h2>
            <p className="text-xs text-slate-600">
              Copy and deliver this temporary password securely. The hospital will be forced to set a
              new password on next sign-in.
            </p>
            <div className="flex gap-2">
              <input
                required
                value={resetPasswordVal}
                onChange={(e) => setResetPasswordVal(e.target.value)}
                className="flex-1 min-h-[42px] px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setResetPasswordVal(generateTemporaryPassword())}
              >
                <Wand2 className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setResetHospital(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={actionLoading}>
                Reset Password
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Deactivate/Reactivate Confirm Dialog */}
      {toggleHospital && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              {toggleHospital.status === 'active' ? 'Deactivate Hospital?' : 'Reactivate Hospital?'}
            </h2>
            <p className="text-sm text-slate-600">
              {toggleHospital.status === 'active'
                ? `Deactivating ${toggleHospital.name} immediately blocks sign-in and rejects existing sessions via RLS and Edge Functions.`
                : `Reactivating ${toggleHospital.name} restores authorised hospital access.`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setToggleHospital(null)}>
                Cancel
              </Button>
              <Button
                variant={toggleHospital.status === 'active' ? 'danger' : 'secondary'}
                onClick={handleConfirmToggle}
                loading={actionLoading}
              >
                Confirm
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
