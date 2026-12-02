import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dna, Upload, Wand2 } from 'lucide-react';
import {
  CODIS_13_LOCI,
  STR_PANEL_VERSION,
  generateSyntheticStrProfile,
  validateStrProfile,
} from '../lib/strPanels';
import { hospitalSupabase } from '../lib/supabase';
import { enrollSyntheticDnaProfile } from '../services/dnaService';
import type { Patient, StrPanelProfile } from '../types/medbridge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { useToast } from '../components/Toast';

export function DnaEnrollmentPage() {
  const [searchParams] = useSearchParams();
  const { addToast } = useToast();

  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState(searchParams.get('patientId') ?? '');
  const [consentRef, setConsentRef] = useState(
    () => `DNA-CONSENT-SYN-${Math.floor(1000 + Math.random() * 9000)}`,
  );
  const [strProfile, setStrProfile] = useState<StrPanelProfile>(() =>
    generateSyntheticStrProfile(2026),
  );
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data } = await hospitalSupabase
        .from('patients')
        .select('*')
        .eq('consent_status', 'active')
        .order('created_at', { ascending: false });
      if (data) setPatients(data as Patient[]);
    })();
  }, []);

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
      if (!check.valid) {
        throw new Error(check.errors.join(' '));
      }
      setStrProfile({ panel_version: parsed.panel_version || STR_PANEL_VERSION, loci: parsed.loci });
      addToast({ type: 'success', title: 'Synthetic STR JSON loaded' });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Invalid STR JSON file',
        description: err instanceof Error ? err.message : 'Check CODIS-13 locus ranges.',
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) {
      addToast({ type: 'error', title: 'Select a patient first' });
      return;
    }
    const check = validateStrProfile(strProfile);
    if (!check.valid) {
      addToast({ type: 'error', title: 'Invalid STR values', description: check.errors[0] });
      return;
    }

    setSubmitting(true);
    try {
      const res = await enrollSyntheticDnaProfile({
        patient_id: selectedPatientId,
        consent_ref: consentRef,
        str_profile: strProfile,
      });
      addToast({
        type: 'success',
        title: 'Synthetic STR profile enrolled',
        description: res.message,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'DNA enrolment failed',
        description: err instanceof Error ? err.message : 'Unable to enrol STR reference.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <span className="inline-block px-2.5 py-0.5 rounded bg-amber-100 text-amber-900 text-xs font-bold uppercase mb-1">
          Simulated; Laboratory Process is External
        </span>
        <h1 className="text-2xl font-bold text-slate-900">DNA / STR Reference Enrolment</h1>
        <p className="text-sm text-slate-600 mt-1">
          Stores only synthetic CODIS-13 STR allele pair values—never raw DNA sequences.
        </p>
      </div>

      <Card title="13-Locus CODIS Synthetic STR Panel">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="dna-patient" className="block text-sm font-medium text-slate-800 mb-1">
                Enrolled Patient *
              </label>
              <select
                id="dna-patient"
                required
                value={selectedPatientId}
                onChange={(e) => setSelectedPatientId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
              >
                <option value="">Select patient...</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.health_record_id})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="dna-consent" className="block text-sm font-medium text-slate-800 mb-1">
                DNA Consent Reference *
              </label>
              <input
                id="dna-consent"
                required
                value={consentRef}
                onChange={(e) => setConsentRef(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStrProfile(generateSyntheticStrProfile())}
              >
                <Wand2 className="w-4 h-4" aria-hidden="true" />
                Randomize Synthetic Alleles
              </Button>
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-4 h-4" aria-hidden="true" />
                Upload STR JSON
                <input type="file" accept="application/json" onChange={handleJsonUpload} className="sr-only" />
              </label>
            </div>
            <span className="text-xs font-mono text-slate-500">{STR_PANEL_VERSION}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {CODIS_13_LOCI.map((locus) => {
              const pair = strProfile.loci[locus.name] ?? [locus.minRepeat, locus.minRepeat + 1];
              return (
                <div
                  key={locus.name}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5"
                >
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
            <Button type="submit" variant="secondary" size="lg" loading={submitting}>
              <Dna className="w-4 h-4" aria-hidden="true" />
              Enrol Synthetic STR Reference
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
