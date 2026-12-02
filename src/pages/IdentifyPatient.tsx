import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Dna,
  Fingerprint,
  ShieldAlert,
} from 'lucide-react';
import type { BiometricCaptureOutcome } from '../lib/biometrics';
import { EdgeFunctionError, hospitalSupabase, invokeEdgeFunction } from '../lib/supabase';
import { generateProvisionalRef } from '../lib/utils';
import type {
  BiometricCandidate,
  BiometricModality,
  EmergencyCase,
  IdentifyBiometricResponse,
} from '../types/medbridge';
import { BiometricsScannerModal, type BiometricScanResult } from '../components/BiometricsScannerModal';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/Toast';

export function IdentifyPatient() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { addToast } = useToast();

  const existingCaseId = searchParams.get('caseId');
  const [activeCase, setActiveCase] = useState<EmergencyCase | null>(null);
  const [localFallbackRef] = useState(generateProvisionalRef);
  const [outageMessage, setOutageMessage] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [lookupResult, setLookupResult] = useState<IdentifyBiometricResponse | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [confirmingPatientId, setConfirmingPatientId] = useState<string | null>(null);
  const [confirmedPatientId, setConfirmedPatientId] = useState<string | null>(null);

  const openOrLoadCase = useCallback(async () => {
    setInitializing(true);
    setOutageMessage(null);
    try {
      if (existingCaseId) {
        const { data, error } = await hospitalSupabase
          .from('emergency_cases')
          .select('*')
          .eq('id', existingCaseId)
          .single<EmergencyCase>();
        if (error || !data) {
          throw new Error('Could not load existing emergency case.');
        }
        setActiveCase(data);
        if (data.status === 'resolved' && data.patient_id) {
          setConfirmedPatientId(data.patient_id);
        }
      } else {
        const res = await invokeEdgeFunction<{ case: EmergencyCase }>(
          hospitalSupabase,
          'identify-patient',
          {
            action: 'open_case',
            provisional_ref: localFallbackRef,
          },
        );
        setActiveCase(res.case);
      }
    } catch (err) {
      const msg =
        err instanceof EdgeFunctionError && err.isNetworkOrOutage
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to open emergency case in Supabase.';
      setOutageMessage(msg);
    } finally {
      setInitializing(false);
    }
  }, [existingCaseId, localFallbackRef]);

  useEffect(() => {
    void openOrLoadCase();
  }, [openOrLoadCase]);

  const handleBiometricCaptured = async (capture: {
    modality: BiometricModality;
    protectedTemplateRef: string;
    quality: number;
  }) => {
    setScannerOpen(false);
    setLookingUp(true);
    setOutageMessage(null);
    try {
      const res = await invokeEdgeFunction<IdentifyBiometricResponse>(
        hospitalSupabase,
        'identify-patient',
        {
          action: 'biometric_lookup',
          case_id: activeCase?.id,
          modality: capture.modality,
          protected_template_ref: capture.protectedTemplateRef,
          quality: capture.quality,
        },
      );
      setLookupResult(res);
      if (!activeCase && res.case_id) {
        setActiveCase({
          id: res.case_id,
          hospital_id: '',
          provisional_ref: res.provisional_ref,
          patient_id: null,
          status: 'open',
          identification_method: 'none',
          opened_by: '',
          opened_at: new Date().toISOString(),
          resolved_at: null,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Biometric lookup failed.';
      setOutageMessage(msg);
      addToast({ type: 'error', title: 'Lookup interrupted', description: msg });
    } finally {
      setLookingUp(false);
    }
  };

  const handleRealBiometricResult = (res: BiometricScanResult) => {
    setScannerOpen(false);
    const caseId = activeCase?.id ?? '';
    const provisionalRef = activeCase?.provisional_ref ?? localFallbackRef;

    if (res.outcome === 'confirmed_candidate' && res.candidates && res.candidates.length > 0) {
      setLookupResult({
        case_id: caseId,
        provisional_ref: provisionalRef,
        outcome: 'confirmed_candidate',
        threshold: 0.66,
        message:
          res.message ||
          'Candidate(s) verified. Human confirmation is required before linking or opening the record.',
        candidates: res.candidates,
      });
      return;
    }

    setLookupResult({
      case_id: caseId,
      provisional_ref: provisionalRef,
      outcome: res.outcome ?? 'not_confirmed',
      threshold: 0.66,
      message:
        res.message ||
        'Identity not confirmed. This does not mean the patient is unregistered; emergency case remains open/unresolved.',
      candidates: [],
    });
  };

  const handleCaptureFailed = (outcome: BiometricCaptureOutcome) => {
    setScannerOpen(false);
    setLookupResult({
      case_id: activeCase?.id ?? '',
      provisional_ref: activeCase?.provisional_ref ?? localFallbackRef,
      outcome: 'capture_failed',
      threshold: 0.85,
      message: outcome.message,
      candidates: [],
    });
  };

  const handleConfirmCandidate = async (candidate: BiometricCandidate) => {
    const caseId = activeCase?.id ?? lookupResult?.case_id;
    if (!caseId) return;
    setConfirmingPatientId(candidate.patient_id);
    try {
      await invokeEdgeFunction(hospitalSupabase, 'identify-patient', {
        action: 'confirm_match',
        case_id: caseId,
        patient_id: candidate.patient_id,
        modality: candidate.modality,
        confidence: candidate.confidence,
      });
      setConfirmedPatientId(candidate.patient_id);
      if (activeCase) {
        setActiveCase({ ...activeCase, status: 'resolved', patient_id: candidate.patient_id });
      }
      addToast({
        type: 'success',
        title: 'Identity confirmed & audited',
        description: `Linked ${candidate.health_record_id} to emergency case.`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Confirmation failed',
        description: err instanceof Error ? err.message : 'Unable to confirm candidate.',
      });
    } finally {
      setConfirmingPatientId(null);
    }
  };

  const handleKeepUnresolved = async () => {
    const caseId = activeCase?.id ?? lookupResult?.case_id;
    if (!caseId) return;
    try {
      await invokeEdgeFunction(hospitalSupabase, 'identify-patient', {
        action: 'mark_unresolved',
        case_id: caseId,
      });
      if (activeCase) setActiveCase({ ...activeCase, status: 'unresolved' });
      addToast({
        type: 'info',
        title: 'Case kept unresolved',
        description: 'Identity not confirmed. Emergency care continues uninterrupted.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Unable to update case status',
        description: err instanceof Error ? err.message : 'Case remains open locally.',
      });
    }
  };

  const biometricFailedOrInconclusive =
    lookupResult &&
    ['capture_failed', 'not_confirmed', 'low_confidence'].includes(lookupResult.outcome);

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Identify Emergency Patient</h1>
          <p className="text-sm text-slate-600 mt-1">
            Biometric-first lookup with human confirmation. Escalate to DNA/STR fallback only if
            biometrics fail or are inconclusive.
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500">Provisional Case Reference</p>
          <p className="font-mono text-sm font-bold text-slate-900">
            {activeCase?.provisional_ref ?? localFallbackRef}
          </p>
        </div>
      </div>

      {/* Persistent Parallel Treatment & Unresolved Safety Notice */}
      <div
        role="note"
        className="rounded-2xl bg-clinical-900 text-white p-4 flex items-start gap-3"
      >
        <Activity className="w-5 h-5 text-tealcare-100 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm">
          <p className="font-semibold">
            Treatment continues in parallel — never delay clinical stabilization.
          </p>
          <p className="text-clinical-100 text-xs mt-1">
            A non-match (&ldquo;Identity not confirmed&rdquo;) never means a patient is unregistered.
            Cases may remain open or unresolved indefinitely.
          </p>
        </div>
      </div>

      {outageMessage && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 border border-rose-300 p-4 flex items-start gap-3 text-rose-950"
        >
          <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-semibold">Service Unavailable — Case Kept Unresolved</p>
            <p className="mt-0.5 text-xs">{outageMessage}</p>
          </div>
        </div>
      )}

      <Card
        title="Step 1: Biometric Lookup (Primary Channel)"
        subtitle="Simulates fingerprint or transient camera capture; only protected template hashes leave the device."
        headerAction={
          activeCase ? <StatusBadge status={activeCase.status} /> : <StatusBadge status="open" />
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="lg"
            onClick={() => setScannerOpen(true)}
            loading={initializing || lookingUp}
            disabled={Boolean(confirmedPatientId)}
          >
            <Fingerprint className="w-5 h-5" aria-hidden="true" />
            {lookupResult ? 'Retry Biometric Scan' : 'Start Biometric Scan'}
          </Button>

          {!confirmedPatientId && activeCase && (
            <Button variant="outline" onClick={() => void handleKeepUnresolved()}>
              Keep Case Unresolved &amp; Continue Care
            </Button>
          )}
        </div>

        {lookupResult && (
          <div className="mt-5 space-y-4 border-t border-slate-100 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">Lookup Outcome:</span>
              <StatusBadge status={lookupResult.outcome} />
            </div>

            {lookupResult.outcome === 'not_confirmed' && (
              <div
                role="status"
                className="rounded-xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3 text-amber-950"
              >
                <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-sm">
                  <p className="font-bold">Identity not confirmed</p>
                  <p className="text-xs mt-1">{lookupResult.message}</p>
                </div>
              </div>
            )}

            {lookupResult.outcome === 'capture_failed' && (
              <div
                role="status"
                className="rounded-xl bg-rose-50 border border-rose-200 p-4 flex items-start gap-3 text-rose-950"
              >
                <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-sm">
                  <p className="font-bold">Capture failed</p>
                  <p className="text-xs mt-1">{lookupResult.message}</p>
                </div>
              </div>
            )}

            {lookupResult.outcome === 'low_confidence' && (
              <div
                role="status"
                className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-950"
              >
                <p className="font-bold">Low confidence — Identity not confirmed</p>
                <p className="text-xs mt-1">{lookupResult.message}</p>
              </div>
            )}

            {lookupResult.candidates.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Candidate Matches (Threshold: {Math.round(lookupResult.threshold * 100)}%) — Never Auto-Applied
                </p>
                {lookupResult.candidates.map((cand) => (
                  <div
                    key={cand.patient_id}
                    className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4 bg-slate-50"
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-slate-900">{cand.full_name}</p>
                        {cand.strong_match && <StatusBadge status="Strong match" variant="success" />}
                        {cand.band && <StatusBadge status={`${cand.band} confidence`} />}
                      </div>
                      <p className="text-xs font-mono text-clinical-800 mt-0.5">
                        {cand.health_record_id} · Score: {Math.round(cand.confidence * 100)}%
                      </p>
                    </div>
                    {cand.meets_threshold ? (
                      <Button
                        variant="secondary"
                        disabled={Boolean(confirmedPatientId)}
                        loading={confirmingPatientId === cand.patient_id}
                        onClick={() => void handleConfirmCandidate(cand)}
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        Confirm Match &amp; Unlock Record
                      </Button>
                    ) : (
                      <span className="text-xs font-medium text-amber-800">
                        Below threshold — cannot confirm
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Escalate to DNA fallback ONLY after biometric failure/inconclusive */}
            {biometricFailedOrInconclusive && !confirmedPatientId && (
              <div className="rounded-xl border border-tealcare-200 bg-tealcare-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-tealcare-900 max-w-lg">
                  <p className="font-semibold text-sm">Step 2 Available: Escalate to DNA Fallback</p>
                  <p className="mt-0.5">
                    Biometric identification was unavailable or inconclusive. Proceed to synthetic
                    13-locus CODIS STR verification.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() =>
                    navigate(
                      `/hospital/dna/verify?caseId=${encodeURIComponent(
                        activeCase?.id ?? lookupResult.case_id,
                      )}`,
                    )
                  }
                >
                  <Dna className="w-4 h-4" aria-hidden="true" />
                  Escalate to DNA fallback
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      {confirmedPatientId && (
        <Card title="Human Confirmation Recorded">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-emerald-900">
              Identity confirmed and audited. You may now open the emergency baseline record.
            </p>
            <Link
              to={`/hospital/records/${confirmedPatientId}`}
              className="inline-flex items-center px-5 py-2.5 rounded-xl bg-clinical-700 text-white text-sm font-semibold hover:bg-clinical-800"
            >
              Open Patient Record View &rarr;
            </Link>
          </div>
        </Card>
      )}

      <BiometricsScannerModal
        open={scannerOpen}
        mode="identify"
        onClose={() => setScannerOpen(false)}
        onCaptured={(res) => void handleBiometricCaptured(res)}
        onCaptureFailed={handleCaptureFailed}
        onResult={handleRealBiometricResult}
      />
    </div>
  );
}
