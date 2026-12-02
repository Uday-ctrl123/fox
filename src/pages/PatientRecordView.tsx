import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Dna, Fingerprint, ShieldOff, Trash2 } from 'lucide-react';
import { hospitalSupabase, invokeEdgeFunction } from '../lib/supabase';
import { formatDateTime, formatList, parseMedicalSummary } from '../lib/utils';
import { useAuth } from '../services/store';
import type { BiometricProfile, DnaProfile, MedicalRecord, Patient } from '../types/medbridge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/Toast';

export function PatientRecordView() {
  const { patientId } = useParams<{ patientId: string }>();
  const { hospitalAuth } = useAuth();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [records, setRecords] = useState<MedicalRecord[]>([]);
  const [biometrics, setBiometrics] = useState<BiometricProfile[]>([]);
  const [dnaProfile, setDnaProfile] = useState<DnaProfile | null>(null);
  const [bioStatus, setBioStatus] = useState<{
    face_enrolled: boolean;
    fingerprint_enrolled: boolean;
    fingerprint_count: number;
  }>({ face_enrolled: false, fingerprint_enrolled: false, fingerprint_count: 0 });
  const [revoking, setRevoking] = useState(false);
  const [deletingBiometrics, setDeletingBiometrics] = useState(false);

  const loadRecord = useCallback(async () => {
    if (!patientId) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      // Server-side audit check & log on every authorized view
      await invokeEdgeFunction(hospitalSupabase, 'enroll-patient', {
        action: 'log_record_view',
        patient_id: patientId,
      });

      const [patRes, recRes, bioRes, dnaRes, bioStatusRes] = await Promise.all([
        hospitalSupabase.from('patients').select('*').eq('id', patientId).single<Patient>(),
        hospitalSupabase
          .from('medical_records')
          .select('*')
          .eq('patient_id', patientId)
          .order('created_at', { ascending: false }),
        hospitalSupabase.from('biometric_profiles').select('*').eq('patient_id', patientId),
        hospitalSupabase.from('dna_profiles').select('*').eq('patient_id', patientId).maybeSingle(),
        invokeEdgeFunction<{
          face_enrolled: boolean;
          fingerprint_enrolled: boolean;
          fingerprint_count: number;
        }>(hospitalSupabase, 'enroll-patient', {
          action: 'biometrics_status',
          patient_id: patientId,
        }).catch(() => ({
          face_enrolled: false,
          fingerprint_enrolled: false,
          fingerprint_count: 0,
        })),
      ]);

      if (patRes.error || !patRes.data) {
        throw new Error('Access denied or patient record not found for your hospital.');
      }

      setPatient(patRes.data);
      setRecords((recRes.data as MedicalRecord[]) ?? []);
      setBiometrics((bioRes.data as BiometricProfile[]) ?? []);
      setDnaProfile((dnaRes.data as DnaProfile | null) ?? null);
      setBioStatus(bioStatusRes);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to retrieve patient record.',
      );
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  const handleRevokeConsent = async () => {
    if (!patient) return;
    setRevoking(true);
    try {
      await invokeEdgeFunction(hospitalSupabase, 'enroll-patient', {
        action: 'revoke_consent',
        patient_id: patient.id,
      });
      addToast({
        type: 'warning',
        title: 'Patient consent revoked',
        description: 'Biometric and DNA references have been deactivated and audited.',
      });
      await loadRecord();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Consent revocation failed',
        description: err instanceof Error ? err.message : 'Unable to revoke consent.',
      });
    } finally {
      setRevoking(false);
    }
  };

  const handleDeleteBiometrics = async () => {
    if (!patient) return;
    setDeletingBiometrics(true);
    try {
      await invokeEdgeFunction(hospitalSupabase, 'enroll-patient', {
        action: 'delete_biometrics',
        patient_id: patient.id,
      });
      addToast({
        type: 'warning',
        title: 'Biometrics deleted',
        description: 'Face embeddings and platform fingerprint credentials were revoked/removed.',
      });
      await loadRecord();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Delete biometrics failed',
        description: err instanceof Error ? err.message : 'Unable to delete biometrics.',
      });
    } finally {
      setDeletingBiometrics(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-sm text-slate-600">Loading emergency health record & writing audit trail...</div>;
  }

  if (errorMessage || !patient) {
    return (
      <div className="space-y-4 max-w-2xl">
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 border border-rose-200 p-5 flex items-start gap-3 text-rose-950"
        >
          <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h1 className="font-bold text-base">Record Access Unavailable</h1>
            <p className="text-sm mt-1">{errorMessage}</p>
          </div>
        </div>
        <Link to="/hospital" className="inline-flex items-center gap-2 text-sm font-semibold text-clinical-700">
          <ArrowLeft className="w-4 h-4" />
          Return to Emergency Desk
        </Link>
      </div>
    );
  }

  const latestSummary = parseMedicalSummary(records[0]?.summary);
  const canManageConsent = patient.enrolled_by_hospital_id === hospitalAuth.hospital?.id;

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/hospital" className="inline-flex items-center gap-1.5 text-xs font-semibold text-clinical-700 hover:underline mb-2">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Emergency Desk
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">{patient.full_name}</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Health Record ID: <span className="font-mono font-bold text-clinical-800">{patient.health_record_id}</span> · DOB: {patient.dob} · Sex: {patient.sex}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={patient.consent_status === 'active' ? 'active' : 'revoked'} />
          {canManageConsent && patient.consent_status === 'active' && (
            <Button variant="danger" size="sm" onClick={handleRevokeConsent} loading={revoking}>
              <ShieldOff className="w-4 h-4" aria-hidden="true" />
              Revoke Consent
            </Button>
          )}
        </div>
      </div>

      {/* Non-diagnostic boundary reminder */}
      <div className="rounded-xl bg-slate-100 border border-slate-200 px-4 py-3 text-xs text-slate-700">
        Factual emergency reference only (synthetic prototype). This view does not diagnose, prescribe,
        or direct treatment. Every record view is audited.
      </div>

      {/* Emergency-critical items shown first */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-rose-800">Allergies</p>
          <p className="text-sm font-semibold text-rose-950 mt-2">
            {formatList(latestSummary.allergies)}
          </p>
        </div>
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
            Current Medications
          </p>
          <p className="text-sm font-semibold text-amber-950 mt-2">
            {formatList(latestSummary.current_medications)}
          </p>
        </div>
        <div className="rounded-2xl border-2 border-clinical-300 bg-clinical-50 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-clinical-800">
            Implanted Devices
          </p>
          <p className="text-sm font-semibold text-clinical-950 mt-2">
            {formatList(latestSummary.implanted_devices)}
          </p>
        </div>
        <div className="rounded-2xl border-2 border-slate-300 bg-white p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Blood Group</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            {latestSummary.blood_group || 'Not provided'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card title="Additional Medical History">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Chronic Conditions</dt>
              <dd className="text-slate-900 mt-0.5">{formatList(latestSummary.chronic_conditions)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Past Surgeries</dt>
              <dd className="text-slate-900 mt-0.5">{formatList(latestSummary.past_surgeries)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Emergency Contact</dt>
              <dd className="text-slate-900 mt-0.5">{patient.emergency_contact}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Consent Reference</dt>
              <dd className="font-mono text-xs text-slate-700 mt-0.5">
                {patient.consent_ref} ({patient.consent_status})
              </dd>
            </div>
          </dl>
        </Card>

        <Card title="Linked Identity References (Protected Only)">
          <div className="space-y-3 text-sm">
            <div className="flex items-start gap-2.5">
              <Fingerprint className="w-4 h-4 text-clinical-700 mt-1 shrink-0" aria-hidden="true" />
              <div className="flex-1 space-y-2">
                <p className="font-semibold text-slate-900">Biometric Enrollment Status</p>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge
                    status={bioStatus.face_enrolled ? 'Face enrolled' : 'Face not enrolled'}
                    variant={bioStatus.face_enrolled ? 'success' : 'neutral'}
                  />
                  <StatusBadge
                    status={
                      bioStatus.fingerprint_enrolled
                        ? `Fingerprint enrolled (${bioStatus.fingerprint_count})`
                        : 'Fingerprint not enrolled'
                    }
                    variant={bioStatus.fingerprint_enrolled ? 'success' : 'neutral'}
                  />
                </div>
                {biometrics.length > 0 && (
                  <ul className="text-xs text-slate-700 space-y-1 mt-1">
                    {biometrics.map((b) => (
                      <li key={b.id}>
                        {b.modality} · Quality {Math.round(Number(b.quality) * 100)}% ·{' '}
                        <span className="font-semibold">{b.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {canManageConsent && (bioStatus.face_enrolled || bioStatus.fingerprint_enrolled) && (
                  <div className="pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDeleteBiometrics()}
                      loading={deletingBiometrics}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                      Delete this person&apos;s biometrics
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-start gap-2.5 pt-2 border-t border-slate-100">
              <Dna className="w-4 h-4 text-tealcare-700 mt-1 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold text-slate-900">DNA / STR Reference</p>
                {dnaProfile ? (
                  <p className="text-xs text-slate-700 mt-1">
                    {dnaProfile.panel_version} · Enrolled {formatDateTime(dnaProfile.enrolled_at)} ·{' '}
                    <span className="font-semibold">{dnaProfile.status}</span>
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">No synthetic STR reference enrolled.</p>
                )}
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
