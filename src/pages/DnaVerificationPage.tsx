import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Dna, ShieldAlert, Upload, Wand2 } from 'lucide-react';
import {
  CODIS_13_LOCI,
  STR_PANEL_VERSION,
  generateSyntheticStrProfile,
  validateStrProfile,
} from '../lib/strPanels';
import { confirmDnaMatchForCase, verifySyntheticDnaProfile } from '../services/dnaService';
import type { DnaVerificationCandidate, DnaVerifyResponse, StrPanelProfile } from '../types/medbridge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/Toast';

// Matches the seeded synthetic STR profile for Aarav Synth Menon in supabase/seed.sql
const SEEDED_DEMO_STR_PROFILE: StrPanelProfile = {
  panel_version: STR_PANEL_VERSION,
  loci: {
    CSF1PO: [10, 12],
    FGA: [21, 24],
    TH01: [6, 9],
    TPOX: [8, 11],
    vWA: [15, 17],
    D3S1358: [15, 16],
    D5S818: [11, 12],
    D7S820: [9, 11],
    D8S1179: [13, 14],
    D13S317: [11, 12],
    D16S539: [9, 12],
    D18S51: [14, 17],
    D21S11: [29, 31],
  },
};

export function DnaVerificationPage() {
  const [searchParams] = useSearchParams();
  const caseId = searchParams.get('caseId') ?? undefined;
  const { addToast } = useToast();

  const [strProfile, setStrProfile] = useState<StrPanelProfile>(SEEDED_DEMO_STR_PROFILE);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<DnaVerifyResponse | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [confirmedPatientId, setConfirmedPatientId] = useState<string | null>(null);

  const handleAlleleChange = (locusName: string, index: 0 | 1, rawValue: string) => {
    const num = Number(rawValue);
    setStrProfile((prev) => {
      const current = prev.loci[locusName] ?? [10, 12];
      const next: [number, number] = index === 0 ? [num, current[1]] : [current[0], num];
      return {
        ...prev,
        loci: { ...prev.loci, [locusName]: next },
      };
    });
  };

  const handleJsonUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as StrPanelProfile;
      const check = validateStrProfile(parsed);
      if (!check.valid) throw new Error(check.errors.join(' '));
      setStrProfile({ panel_version: parsed.panel_version || STR_PANEL_VERSION, loci: parsed.loci });
      addToast({ type: 'success', title: 'STR JSON loaded for verification' });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Invalid STR JSON',
        description: err instanceof Error ? err.message : 'Check CODIS-13 values.',
      });
    }
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    const check = validateStrProfile(strProfile);
    if (!check.valid) {
      addToast({ type: 'error', title: 'Invalid STR values', description: check.errors[0] });
      return;
    }

    setVerifying(true);
    setResult(null);
    try {
      const res = await verifySyntheticDnaProfile({
        case_id: caseId,
        str_profile: strProfile,
      });
      setResult(res);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'DNA verification error',
        description: err instanceof Error ? err.message : 'Case remains unresolved.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleConfirmMatch = async (cand: DnaVerificationCandidate) => {
    if (!caseId) {
      setConfirmedPatientId(cand.patient_id);
      addToast({
        type: 'info',
        title: 'Standalone DNA check verified',
        description: 'Open an emergency case on Identify Patient to link this match to a case.',
      });
      return;
    }

    setConfirmingId(cand.patient_id);
    try {
      await confirmDnaMatchForCase({
        case_id: caseId,
        patient_id: cand.patient_id,
        match_score: cand.match_score,
      });
      setConfirmedPatientId(cand.patient_id);
      addToast({
        type: 'success',
        title: 'DNA match confirmed & audited',
        description: `Linked ${cand.health_record_id} to emergency case.`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Confirmation failed',
        description: err instanceof Error ? err.message : 'Unable to confirm DNA match.',
      });
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <span className="inline-block px-2.5 py-0.5 rounded bg-amber-100 text-amber-900 text-xs font-bold uppercase mb-1">
          Simulated; Laboratory Process is External
        </span>
        <h1 className="text-2xl font-bold text-slate-900">DNA / STR Fallback Verification</h1>
        <p className="text-sm text-slate-600 mt-1">
          Compares a synthetic 13-locus CODIS STR profile server-side against consented references.
          Matches require explicit human confirmation and never reveal patient details on non-match.
        </p>
      </div>

      <Card
        title="Submit Synthetic STR Profile"
        subtitle={caseId ? `Linked Emergency Case ID: ${caseId}` : 'Standalone verification mode'}
      >
        <form onSubmit={handleVerify} className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setStrProfile(SEEDED_DEMO_STR_PROFILE)}
            >
              Load Seeded Demo Profile
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setStrProfile(generateSyntheticStrProfile())}
            >
              <Wand2 className="w-4 h-4" aria-hidden="true" />
              Randomize Non-Matching Profile
            </Button>
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Upload className="w-4 h-4" aria-hidden="true" />
              Upload STR JSON
              <input type="file" accept="application/json" onChange={handleJsonUpload} className="sr-only" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {CODIS_13_LOCI.map((locus) => {
              const pair = strProfile.loci[locus.name] ?? [locus.minRepeat, locus.minRepeat + 1];
              return (
                <div key={locus.name} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-slate-900">{locus.name}</span>
                    <span className="text-slate-500">
                      {locus.minRepeat}–{locus.maxRepeat}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      aria-label={`${locus.name} allele 1`}
                      min={locus.minRepeat}
                      max={locus.maxRepeat}
                      value={pair[0]}
                      onChange={(e) => handleAlleleChange(locus.name, 0, e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm font-mono bg-white"
                    />
                    <input
                      type="number"
                      aria-label={`${locus.name} allele 2`}
                      min={locus.minRepeat}
                      max={locus.maxRepeat}
                      value={pair[1]}
                      onChange={(e) => handleAlleleChange(locus.name, 1, e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm font-mono bg-white"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="secondary" size="lg" loading={verifying}>
              <Dna className="w-4 h-4" aria-hidden="true" />
              Verify Synthetic STR Profile
            </Button>
          </div>
        </form>
      </Card>

      {result && (
        <Card title="Verification Result" headerAction={<StatusBadge status={result.outcome} />}>
          {result.outcome === 'not_confirmed' && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3 text-amber-950">
              <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-bold">Identity not confirmed</p>
                <p className="text-xs mt-1">{result.message}</p>
              </div>
            </div>
          )}

          {result.candidates.length > 0 && (
            <div className="space-y-3 mt-3">
              {result.candidates.map((cand) => (
                <div
                  key={cand.patient_id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{cand.full_name}</p>
                    <p className="text-xs font-mono text-clinical-800 mt-0.5">
                      {cand.health_record_id} · {cand.matched_loci}/{cand.total_loci} exact loci ·
                      Score: {Math.round(cand.match_score * 100)}% (Threshold:{' '}
                      {Math.round(result.threshold * 100)}%)
                    </p>
                  </div>
                  {cand.meets_threshold ? (
                    confirmedPatientId === cand.patient_id ? (
                      <Link
                        to={`/hospital/records/${cand.patient_id}`}
                        className="inline-flex items-center px-4 py-2 rounded-lg bg-clinical-700 text-white text-sm font-semibold"
                      >
                        Open Patient Record View &rarr;
                      </Link>
                    ) : (
                      <Button
                        variant="secondary"
                        loading={confirmingId === cand.patient_id}
                        onClick={() => void handleConfirmMatch(cand)}
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        Confirm DNA Match &amp; Unlock
                      </Button>
                    )
                  ) : (
                    <span className="text-xs font-medium text-amber-800">
                      Below threshold — Identity not confirmed
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
