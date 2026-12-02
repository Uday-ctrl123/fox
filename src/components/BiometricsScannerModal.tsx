import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Fingerprint,
  Layers,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { BiometricCaptureOutcome } from '../lib/biometrics';
import {
  attachStreamToVideo,
  captureThreeFaceFrames,
  openCameraStream,
  stopCameraStream,
} from '../lib/faceCapture';
import { hospitalSupabase, invokeEdgeFunction } from '../lib/supabase';
import {
  authenticatePlatformFingerprint,
  isPlatformFingerprintAvailable,
  registerPlatformFingerprint,
} from '../lib/webauthnClient';
import type {
  BiometricCandidate,
  BiometricModality,
  ConfidenceBand,
  IdentificationOutcome,
} from '../types/medbridge';
import { Button } from './Button';
import { StatusBadge } from './StatusBadge';

export type ScannerScanMode = 'face_plus_fingerprint' | 'face' | 'fingerprint';

export interface BiometricScanResult {
  action: 'enrol' | 'identify';
  faceEnrolled?: boolean;
  fingerprintEnrolled?: boolean;
  faceQualityBand?: ConfidenceBand;
  outcome?: IdentificationOutcome;
  candidates?: BiometricCandidate[];
  message?: string;
}

interface BiometricsScannerModalProps {
  open: boolean;
  mode: 'enrol' | 'identify';
  defaultSubjectSeed?: string;
  subjectRef?: string;
  consentRef?: string;
  onClose: () => void;
  onCaptured: (result: {
    modality: BiometricModality;
    protectedTemplateRef: string;
    quality: number;
  }) => void;
  onCaptureFailed?: (outcome: BiometricCaptureOutcome) => void;
  onResult?: (result: BiometricScanResult) => void;
}

interface FaceEdgeResponse {
  ok: boolean;
  verified: boolean;
  confidence_band: ConfidenceBand;
  candidates: Array<{
    patient_id?: string;
    health_record_id: string;
    full_name?: string;
    band: ConfidenceBand;
    confidence?: number;
    meets_threshold?: boolean;
    has_fingerprint?: boolean;
  }>;
  reason: string;
}

export function BiometricsScannerModal({
  open,
  mode,
  defaultSubjectSeed = '',
  subjectRef,
  consentRef,
  onClose,
  onCaptured,
  onCaptureFailed,
  onResult,
}: BiometricsScannerModalProps) {
  const effectiveSubjectRef = subjectRef || defaultSubjectSeed;

  const [scanMode, setScanMode] = useState<ScannerScanMode>(
    mode === 'identify' ? 'face_plus_fingerprint' : 'face',
  );
  const [busy, setBusy] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Enrol statuses
  const [faceEnrolled, setFaceEnrolled] = useState(false);
  const [faceBand, setFaceBand] = useState<ConfidenceBand | null>(null);
  const [fpEnrolled, setFpEnrolled] = useState(false);

  // Two-step Face + Fingerprint identify state
  const [pendingFaceCandidate, setPendingFaceCandidate] = useState<BiometricCandidate | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopWebcam = useCallback(() => {
    stopCameraStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopWebcam();
      setBusy(false);
      setStatusMessage(null);
      setErrorMessage(null);
      setPendingFaceCandidate(null);
    } else {
      setScanMode(mode === 'identify' ? 'face_plus_fingerprint' : 'face');
    }
    return () => {
      stopWebcam();
    };
  }, [open, mode, stopWebcam]);

  if (!open) return null;

  const startWebcamPreview = async (): Promise<HTMLVideoElement | null> => {
    setErrorMessage(null);
    const cam = await openCameraStream();
    if (!cam.stream) {
      const msg = cam.message || 'Unable to access webcam.';
      setErrorMessage(msg);
      onCaptureFailed?.({
        success: false,
        modality: 'vision_sim',
        quality: 0,
        protectedTemplateRef: '',
        errorReason: cam.errorReason === 'permission_denied' ? 'permission_denied' : 'no_device',
        message: msg,
      });
      return null;
    }

    streamRef.current = cam.stream;
    setCameraActive(true);
    // Wait one animation frame for <video> element to mount
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));

    if (!videoRef.current) {
      stopWebcam();
      setErrorMessage('Video preview element failed to initialize.');
      return null;
    }

    await attachStreamToVideo(videoRef.current, cam.stream);
    return videoRef.current;
  };

  const handleFaceEnrol = async () => {
    if (!effectiveSubjectRef) {
      setErrorMessage('Health Record ID is required before enrolling face biometrics.');
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    setStatusMessage('Opening webcam — centre your face in good lighting...');

    try {
      const video = cameraActive && videoRef.current ? videoRef.current : await startWebcamPreview();
      if (!video) return;

      setStatusMessage('Capturing 3 live frames (~400 ms apart) for ArcFace & anti-spoof check...');
      const frames = await captureThreeFaceFrames(video, 400);
      stopWebcam();

      setStatusMessage('Computing ArcFace embedding and anti-spoof verification...');
      const res = await invokeEdgeFunction<FaceEdgeResponse>(hospitalSupabase, 'face-enroll', {
        health_record_id: effectiveSubjectRef,
        consent_ref: consentRef || 'CONSENT-ACTIVE',
        frames,
      });

      if (!res.ok || !res.verified) {
        setErrorMessage(res.reason || 'Face enrolment rejected.');
        return;
      }

      setFaceEnrolled(true);
      setFaceBand(res.confidence_band);
      setStatusMessage(res.reason);
      if (!onResult) {
        onCaptured({
          modality: 'face_arcface',
          protectedTemplateRef: effectiveSubjectRef,
          quality: res.confidence_band === 'high' ? 0.95 : 0.85,
        });
      }
      onResult?.({
        action: 'enrol',
        faceEnrolled: true,
        fingerprintEnrolled: fpEnrolled,
        faceQualityBand: res.confidence_band,
        message: res.reason,
      });
    } catch (err) {
      stopWebcam();
      setErrorMessage(err instanceof Error ? err.message : 'Face enrolment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFingerprintEnrol = async () => {
    if (!effectiveSubjectRef) {
      setErrorMessage('Health Record ID is required before registering fingerprint.');
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    setStatusMessage('Waiting for Windows Hello / Touch ID fingerprint prompt...');

    try {
      await registerPlatformFingerprint(effectiveSubjectRef);
      setFpEnrolled(true);
      setStatusMessage('Platform fingerprint credential registered (fingerprint never left device).');
      if (!onResult) {
        onCaptured({
          modality: 'fingerprint_webauthn',
          protectedTemplateRef: effectiveSubjectRef,
          quality: 0.95,
        });
      }
      onResult?.({
        action: 'enrol',
        faceEnrolled,
        fingerprintEnrolled: true,
        faceQualityBand: faceBand ?? undefined,
        message: 'Fingerprint credential registered.',
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Fingerprint registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFaceIdentify = async (confirmWithFingerprint: boolean) => {
    setBusy(true);
    setErrorMessage(null);
    setPendingFaceCandidate(null);
    setStatusMessage('Opening webcam — centre patient face in good lighting...');

    try {
      const video = cameraActive && videoRef.current ? videoRef.current : await startWebcamPreview();
      if (!video) return;

      setStatusMessage('Capturing 3 frames for ArcFace 1:N search & anti-spoofing...');
      const frames = await captureThreeFaceFrames(video, 400);
      stopWebcam();

      const res = await invokeEdgeFunction<FaceEdgeResponse>(hospitalSupabase, 'face-identify', {
        frames,
      });

      const mappedCandidates: BiometricCandidate[] = (res.candidates ?? []).map((c) => ({
        patient_id: c.patient_id ?? '',
        health_record_id: c.health_record_id,
        full_name: c.full_name ?? c.health_record_id,
        modality: 'face_arcface',
        confidence: c.confidence ?? (c.band === 'high' ? 0.92 : 0.78),
        meets_threshold: c.meets_threshold ?? true,
        band: c.band,
        has_fingerprint: c.has_fingerprint,
      }));

      if (!res.verified || mappedCandidates.length === 0) {
        const msg = res.reason || 'Identity not confirmed.';
        setStatusMessage(msg);
        onResult?.({
          action: 'identify',
          outcome: 'not_confirmed',
          candidates: [],
          message: msg,
        });
        return;
      }

      const top = mappedCandidates[0];

      if (confirmWithFingerprint) {
        setPendingFaceCandidate(top);
        setStatusMessage(
          `Face candidate ${top.health_record_id} (${top.band} band) found. Now tap fingerprint to confirm 1:1 Strong Match.`,
        );
        return;
      }

      onResult?.({
        action: 'identify',
        outcome: 'confirmed_candidate',
        candidates: mappedCandidates,
        message: res.reason,
      });
    } catch (err) {
      stopWebcam();
      const msg = err instanceof Error ? err.message : 'Face identification failed.';
      setErrorMessage(msg);
      onResult?.({
        action: 'identify',
        outcome: 'capture_failed',
        candidates: [],
        message: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFingerprintIdentify = async (candidateHealthRecordId?: string) => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(
      candidateHealthRecordId
        ? `Confirming ${candidateHealthRecordId} via Windows Hello / Touch ID...`
        : 'Waiting for platform fingerprint passkey verification...',
    );

    try {
      const cap = await isPlatformFingerprintAvailable();
      if (!cap.supported) {
        throw new Error(cap.reason || 'Platform fingerprint authenticator unavailable.');
      }

      const res = await authenticatePlatformFingerprint(candidateHealthRecordId);

      if (!res.verified || res.candidates.length === 0) {
        const msg = res.reason || 'Identity not confirmed.';
        setStatusMessage(msg);
        onResult?.({
          action: 'identify',
          outcome: 'not_confirmed',
          candidates: [],
          message: msg,
        });
        return;
      }

      const isStrongMatch = Boolean(candidateHealthRecordId);
      const candidates: BiometricCandidate[] = res.candidates.map((c) => ({
        ...c,
        modality: isStrongMatch ? 'face_plus_webauthn' : 'fingerprint_webauthn',
        strong_match: isStrongMatch,
        band: 'high',
      }));

      onResult?.({
        action: 'identify',
        outcome: 'confirmed_candidate',
        candidates,
        message: isStrongMatch
          ? 'Strong match: Face + Fingerprint both verified. Confirm below to unlock record.'
          : res.reason,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Fingerprint verification failed.';
      setErrorMessage(msg);
      onResult?.({
        action: 'identify',
        outcome: 'capture_failed',
        candidates: [],
        message: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bio-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="bg-white rounded-2xl shadow-xl max-w-xl w-full border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold uppercase tracking-wider mb-1">
              Academic Prototype · On-Device &amp; ArcFace
            </span>
            <h2 id="bio-modal-title" className="text-lg font-semibold text-slate-900">
              {mode === 'enrol'
                ? 'Capture Biometrics (Face & Fingerprint)'
                : 'Biometric-First Emergency Identification'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopWebcam();
              onClose();
            }}
            aria-label="Close biometric scanner"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm overflow-y-auto">
          <p className="text-xs text-slate-600 bg-clinical-50 border border-clinical-200 rounded-xl p-3">
            Privacy rule: Raw webcam images and raw fingerprints are <strong>never stored</strong>.
            Face stores only a 512-d ArcFace embedding; fingerprint stores only a device-bound WebAuthn public key.
          </p>

          {mode === 'enrol' ? (
            <div className="space-y-4">
              {/* Face Enrol Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Camera className="w-4 h-4 text-clinical-700" aria-hidden="true" />
                    <span>1. Face (Webcam + Anti-Spoof)</span>
                  </div>
                  {faceEnrolled && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Enrolled ({faceBand ?? 'good'} quality)
                    </span>
                  )}
                </div>

                {cameraActive && (
                  <div className="relative rounded-xl overflow-hidden bg-slate-900 border border-slate-300">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-56 object-cover scale-x-[-1]"
                    />
                    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-between p-3">
                      <span className="px-2.5 py-1 rounded-full bg-slate-900/75 text-white text-[11px] font-medium">
                        Centre face in oval · Good lighting · No photos/screens
                      </span>
                      <div className="w-36 h-44 rounded-full border-2 border-dashed border-tealcare-400/90" />
                      <span className="text-[10px] text-white/80">Capturing 3 live frames...</span>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void handleFaceEnrol()} loading={busy} className="flex-1">
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    {faceEnrolled ? 'Re-capture Face' : 'Capture Face (3 Frames)'}
                  </Button>
                  {cameraActive && (
                    <Button variant="outline" onClick={stopWebcam} disabled={busy}>
                      Stop Camera
                    </Button>
                  )}
                </div>
              </div>

              {/* Fingerprint Enrol Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Fingerprint className="w-4 h-4 text-tealcare-700" aria-hidden="true" />
                    <span>2. Fingerprint (Windows Hello / Touch ID)</span>
                  </div>
                  {fpEnrolled && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Enrolled
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  The person&apos;s finger must be enrolled in this laptop&apos;s Windows Hello/Touch ID.
                  The fingerprint never leaves the device.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => void handleFingerprintEnrol()}
                  loading={busy}
                  className="w-full"
                >
                  <Fingerprint className="w-4 h-4" aria-hidden="true" />
                  {fpEnrolled ? 'Register Another Finger / Re-do' : 'Register Platform Fingerprint'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* 3 Identify Modes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="tablist" aria-label="Identification mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scanMode === 'face_plus_fingerprint'}
                  onClick={() => {
                    stopWebcam();
                    setScanMode('face_plus_fingerprint');
                    setPendingFaceCandidate(null);
                    setErrorMessage(null);
                  }}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                    scanMode === 'face_plus_fingerprint'
                      ? 'bg-clinical-700 text-white border-clinical-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Face + Finger (Rec.)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scanMode === 'face'}
                  onClick={() => {
                    stopWebcam();
                    setScanMode('face');
                    setPendingFaceCandidate(null);
                    setErrorMessage(null);
                  }}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                    scanMode === 'face'
                      ? 'bg-clinical-700 text-white border-clinical-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Face Only
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scanMode === 'fingerprint'}
                  onClick={() => {
                    stopWebcam();
                    setScanMode('fingerprint');
                    setPendingFaceCandidate(null);
                    setErrorMessage(null);
                  }}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                    scanMode === 'fingerprint'
                      ? 'bg-clinical-700 text-white border-clinical-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Fingerprint className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Fingerprint Only
                </button>
              </div>

              {cameraActive && (
                <div className="relative rounded-xl overflow-hidden bg-slate-900 border border-slate-300">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-56 object-cover scale-x-[-1]"
                  />
                  <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-between p-3">
                    <span className="px-2.5 py-1 rounded-full bg-slate-900/75 text-white text-[11px] font-medium">
                      Centre patient face · Good lighting · Anti-spoof active
                    </span>
                    <div className="w-36 h-44 rounded-full border-2 border-dashed border-tealcare-400/90" />
                    <span className="text-[10px] text-white/80">Capturing 3 frames...</span>
                  </div>
                </div>
              )}

              {scanMode === 'face_plus_fingerprint' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs text-slate-600">
                    Step 1 finds the top candidate by ArcFace cosine search. Step 2 confirms that exact candidate 1:1 with the built-in fingerprint sensor for a <strong>Strong Match</strong>.
                  </p>
                  {!pendingFaceCandidate ? (
                    <Button
                      onClick={() => void handleFaceIdentify(true)}
                      loading={busy}
                      className="w-full"
                    >
                      <Camera className="w-4 h-4" aria-hidden="true" />
                      Step 1: Scan Face
                    </Button>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="rounded-lg bg-white border border-clinical-200 p-3 flex items-center justify-between">
                        <div>
                          <p className="font-semibold text-slate-900">{pendingFaceCandidate.full_name}</p>
                          <p className="font-mono text-xs text-clinical-800">
                            {pendingFaceCandidate.health_record_id}
                          </p>
                        </div>
                        <StatusBadge status={pendingFaceCandidate.band ?? 'medium'} />
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void handleFingerprintIdentify(pendingFaceCandidate.health_record_id)
                        }
                        loading={busy}
                        className="w-full"
                      >
                        <Fingerprint className="w-4 h-4" aria-hidden="true" />
                        Step 2: Confirm with Fingerprint (1:1 Strong Match)
                      </Button>
                      {!pendingFaceCandidate.has_fingerprint && (
                        <p className="text-[11px] text-amber-800">
                          Note: No fingerprint enrolled for this candidate; use Face Only or escalate to DNA fallback.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {scanMode === 'face' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs text-slate-600">
                    Captures 3 webcam frames, verifies liveness, and runs a 1:N ArcFace cosine search over consented embeddings.
                  </p>
                  <Button onClick={() => void handleFaceIdentify(false)} loading={busy} className="w-full">
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    Scan Face (1:N ArcFace Search)
                  </Button>
                </div>
              )}

              {scanMode === 'fingerprint' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs text-slate-600">
                    Uses a discoverable WebAuthn passkey. The browser may show a passkey chooser when several people are enrolled on this laptop.
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => void handleFingerprintIdentify(undefined)}
                    loading={busy}
                    className="w-full"
                  >
                    <Fingerprint className="w-4 h-4" aria-hidden="true" />
                    Scan Fingerprint (Windows Hello / Touch ID)
                  </Button>
                </div>
              )}
            </div>
          )}

          {statusMessage && !errorMessage && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950"
            >
              {statusMessage}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-950 flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            {mode === 'enrol' ? 'Both modalities are optional and skippable.' : 'Emergency care never waits.'}
          </span>
          <Button
            variant="outline"
            onClick={() => {
              stopWebcam();
              onClose();
            }}
          >
            {mode === 'enrol' && (faceEnrolled || fpEnrolled) ? 'Done' : 'Close'}
          </Button>
        </div>
      </div>
    </div>
  );
}
