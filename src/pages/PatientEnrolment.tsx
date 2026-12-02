import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Dna, Fingerprint, ShieldCheck, UserPlus } from 'lucide-react';
import { hospitalSupabase, invokeEdgeFunction } from '../lib/supabase';
import { parseCommaSeparatedList, validateEnrolmentInput } from '../lib/utils';
import type { BiometricModality, Patient } from '../types/medbridge';
import { BiometricsScannerModal, type BiometricScanResult } from '../components/BiometricsScannerModal';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { useToast } from '../components/Toast';

export function PatientEnrolment() {
  const { addToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState<'female' | 'male' | 'other' | 'prefer_not_to_say'>('female');
  const [phone, setPhone] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [chronicConditions, setChronicConditions] = useState('');
  const [medications, setMedications] = useState('');
  const [surgeries, setSurgeries] = useState('');
  const [devices, setDevices] = useState('');
  const [consentGranted, setConsentGranted] = useState(false);
  const [consentRef, setConsentRef] = useState(
    () => `CONSENT-SYN-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
  );

  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [enrolledPatient, setEnrolledPatient] = useState<Patient | null>(null);

  const [bioModalOpen, setBioModalOpen] = useState(false);
  const [enrolledFace, setEnrolledFace] = useState<{ enrolled: boolean; band?: string }>({
    enrolled: false,
  });
  const [enrolledFingerprint, setEnrolledFingerprint] = useState(false);

  const handleEnrolSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validation = validateEnrolmentInput({
      full_name: fullName,
      dob,
      sex,
      emergency_contact: emergencyContact,
      consent_granted: consentGranted,
      consent_ref: consentRef,
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      addToast({
        type: 'error',
        title: 'Enrolment validation failed',
        description: 'Please complete all required fields and confirm revocable consent.',
      });
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await invokeEdgeFunction<{ patient: Patient; health_record_id: string }>(
        hospitalSupabase,
        'enroll-patient',
        {
          action: 'enroll',
          full_name: fullName.trim(),
          dob,
          sex,
          phone: phone.trim() || null,
          emergency_contact: emergencyContact.trim(),
          consent_granted: true,
          consent_ref: consentRef.trim(),
          medical_summary: {
            blood_group: bloodGroup.trim() || undefined,
            allergies: parseCommaSeparatedList(allergies),
            chronic_conditions: parseCommaSeparatedList(chronicConditions),
            current_medications: parseCommaSeparatedList(medications),
            past_surgeries: parseCommaSeparatedList(surgeries),
            implanted_devices: parseCommaSeparatedList(devices),
          },
        },
      );

      setEnrolledPatient(res.patient);
      addToast({
        type: 'success',
        title: 'Patient enrolled',
        description: `Health Record ID ${res.health_record_id} issued. Next: link biometrics or optional DNA/STR reference.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to enrol patient.';
      addToast({ type: 'error', title: 'Enrolment failed', description: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricCaptured = async (capture: {
    modality: BiometricModality;
    protectedTemplateRef: string;
    quality: number;
  }) => {
    if (!enrolledPatient) return;
    try {
      await invokeEdgeFunction(hospitalSupabase, 'enroll-patient', {
        action: 'enroll_biometric',
        patient_id: enrolledPatient.id,
        modality: capture.modality,
        protected_template_ref: capture.protectedTemplateRef,
        quality: capture.quality,
      });
      setEnrolledFace({ enrolled: false });
      setEnrolledFingerprint(false);
      setBioModalOpen(false);
      addToast({
        type: 'success',
        title: 'Protected biometric reference saved',
        description: 'Only protected references were stored—no raw image retained.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Biometric enrolment failed',
        description: err instanceof Error ? err.message : 'Unable to store biometric reference.',
      });
    }
  };

  const handleRealBiometricResult = (res: BiometricScanResult) => {
    if (res.faceEnrolled) {
      setEnrolledFace({ enrolled: true, band: res.faceQualityBand });
    }
    if (res.fingerprintEnrolled) {
      setEnrolledFingerprint(true);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Patient Enrolment (Synthetic Data Only)</h1>
        <p className="text-sm text-slate-600 mt-1">
          Issue a unique checksummed Health Record ID (<code className="font-mono">MB-XXXX-XXXX-XXXX</code>)
          with explicit, revocable consent.
        </p>
      </div>

      {enrolledPatient ? (
        <Card
          title="Enrolment Complete — Link Biometric & Optional DNA References"
          subtitle="Health Record ID issued and audited."
        >
          <div className="space-y-5">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase text-emerald-800">
                  Unique Health Record ID
                </p>
                <p className="text-2xl font-mono font-bold text-emerald-950 mt-1">
                  {enrolledPatient.health_record_id}
                </p>
                <p className="text-xs text-emerald-800 mt-1">
                  Patient: {enrolledPatient.full_name} · Consent Ref: {enrolledPatient.consent_ref}
                </p>
              </div>
              <CheckCircle2 className="w-8 h-8 text-emerald-600" aria-hidden="true" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="font-semibold text-slate-900">Step 2: Capture Biometrics</h3>
                  <div className="flex gap-1.5">
                    {enrolledFace.enrolled && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                        Face enrolled ({enrolledFace.band ?? 'good'})
                      </span>
                    )}
                    {enrolledFingerprint && (
                      <span className="px-2 py-0.5 rounded-full bg-tealcare-50 border border-tealcare-200 text-[11px] font-semibold text-tealcare-800">
                        Fingerprint enrolled
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-600">
                  Capture webcam face (ArcFace + anti-spoof) and/or laptop fingerprint (Windows Hello / Touch ID). Both are independently skippable and re-doable.
                </p>
                <Button onClick={() => setBioModalOpen(true)} className="w-full">
                  <Fingerprint className="w-4 h-4" aria-hidden="true" />
                  {enrolledFace.enrolled || enrolledFingerprint
                    ? 'Manage / Re-capture Biometrics'
                    : 'Capture Biometrics'}
                </Button>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="font-semibold text-slate-900">Step 3: Optional DNA / STR Reference</h3>
                <p className="text-xs text-slate-600">
                  Enrol a synthetic 13-locus CODIS STR profile for emergency fallback when biometrics fail.
                </p>
                <Link
                  to={`/hospital/dna/enrol?patientId=${enrolledPatient.id}`}
                  className="inline-flex items-center justify-center gap-2 w-full min-h-[44px] px-4 py-2 rounded-lg bg-tealcare-600 text-white text-sm font-medium hover:bg-tealcare-700"
                >
                  <Dna className="w-4 h-4" aria-hidden="true" />
                  Enrol Synthetic STR Profile
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <Link
                to={`/hospital/records/${enrolledPatient.id}`}
                className="text-sm font-semibold text-clinical-700 hover:underline"
              >
                Open Patient Record View &rarr;
              </Link>
              <Button
                variant="outline"
                onClick={() => {
                  setEnrolledPatient(null);
                  setEnrolledFace({ enrolled: false });
                  setEnrolledFingerprint(false);
                  setFullName('');
                  setDob('');
                  setPhone('');
                  setEmergencyContact('');
                  setBloodGroup('');
                  setAllergies('');
                  setChronicConditions('');
                  setMedications('');
                  setSurgeries('');
                  setDevices('');
                  setConsentGranted(false);
                }}
              >
                Enrol Another Synthetic Patient
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <Card title="Demographics, Emergency Baseline & Consent">
          <form onSubmit={handleEnrolSubmit} className="space-y-5" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="pat-name" className="block text-sm font-medium text-slate-800 mb-1">
                  Synthetic Full Name *
                </label>
                <input
                  id="pat-name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Priya Synth Verma"
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
                {errors.full_name && <p className="text-xs text-rose-600 mt-1">{errors.full_name}</p>}
              </div>

              <div>
                <label htmlFor="pat-dob" className="block text-sm font-medium text-slate-800 mb-1">
                  Date of Birth *
                </label>
                <input
                  id="pat-dob"
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
                {errors.dob && <p className="text-xs text-rose-600 mt-1">{errors.dob}</p>}
              </div>

              <div>
                <label htmlFor="pat-sex" className="block text-sm font-medium text-slate-800 mb-1">
                  Sex *
                </label>
                <select
                  id="pat-sex"
                  value={sex}
                  onChange={(e) =>
                    setSex(e.target.value as 'female' | 'male' | 'other' | 'prefer_not_to_say')
                  }
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </select>
              </div>

              <div>
                <label htmlFor="pat-phone" className="block text-sm font-medium text-slate-800 mb-1">
                  Phone (Synthetic)
                </label>
                <input
                  id="pat-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91-90000-00010"
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="pat-emg" className="block text-sm font-medium text-slate-800 mb-1">
                  Emergency Contact *
                </label>
                <input
                  id="pat-emg"
                  required
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder="Name, relationship, synthetic phone"
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
                {errors.emergency_contact && (
                  <p className="text-xs text-rose-600 mt-1">{errors.emergency_contact}</p>
                )}
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Emergency-Critical Baseline (Comma-Separated Lists)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pat-blood" className="block text-xs font-medium text-slate-700 mb-1">
                    Blood Group (Optional)
                  </label>
                  <input
                    id="pat-blood"
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    placeholder="e.g. O+"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pat-allergies" className="block text-xs font-medium text-slate-700 mb-1">
                    Allergies
                  </label>
                  <input
                    id="pat-allergies"
                    value={allergies}
                    onChange={(e) => setAllergies(e.target.value)}
                    placeholder="e.g. Penicillin, Latex"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pat-meds" className="block text-xs font-medium text-slate-700 mb-1">
                    Current Medications
                  </label>
                  <input
                    id="pat-meds"
                    value={medications}
                    onChange={(e) => setMedications(e.target.value)}
                    placeholder="e.g. Apixaban 5mg, Metformin"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pat-devices" className="block text-xs font-medium text-slate-700 mb-1">
                    Implanted Devices
                  </label>
                  <input
                    id="pat-devices"
                    value={devices}
                    onChange={(e) => setDevices(e.target.value)}
                    placeholder="e.g. Pacemaker, Insulin pump"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pat-chronic" className="block text-xs font-medium text-slate-700 mb-1">
                    Chronic Conditions
                  </label>
                  <input
                    id="pat-chronic"
                    value={chronicConditions}
                    onChange={(e) => setChronicConditions(e.target.value)}
                    placeholder="e.g. Type 1 Diabetes, Asthma"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pat-surgeries" className="block text-xs font-medium text-slate-700 mb-1">
                    Past Surgeries
                  </label>
                  <input
                    id="pat-surgeries"
                    value={surgeries}
                    onChange={(e) => setSurgeries(e.target.value)}
                    placeholder="e.g. Appendectomy (2018)"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-clinical-200 bg-clinical-50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-clinical-900">
                  <ShieldCheck className="w-4 h-4 text-clinical-700" aria-hidden="true" />
                  Explicit, Revocable Consent
                </span>
                <input
                  aria-label="Consent Reference Code"
                  value={consentRef}
                  onChange={(e) => setConsentRef(e.target.value)}
                  className="px-2.5 py-1 border border-clinical-200 rounded-lg text-xs font-mono bg-white"
                />
              </div>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentGranted}
                  onChange={(e) => setConsentGranted(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-clinical-700"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  I confirm that explicit, informed, and <strong>revocable consent</strong> has been
                  captured for this synthetic prototype participant to store a protected biometric
                  reference and emergency health summary. Consent can be revoked at any time from the
                  patient record view.
                </span>
              </label>
              {errors.consent_granted && (
                <p className="text-xs text-rose-600">{errors.consent_granted}</p>
              )}
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="lg" loading={submitting}>
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                Enrol Patient &amp; Issue Health Record ID
              </Button>
            </div>
          </form>
        </Card>
      )}

      <BiometricsScannerModal
        open={bioModalOpen}
        mode="enrol"
        defaultSubjectSeed={enrolledPatient?.health_record_id ?? 'aarav-synth-01'}
        subjectRef={enrolledPatient?.health_record_id}
        consentRef={enrolledPatient?.consent_ref}
        onClose={() => setBioModalOpen(false)}
        onCaptured={(res) => void handleBiometricCaptured(res)}
        onResult={handleRealBiometricResult}
      />
    </div>
  );
}
