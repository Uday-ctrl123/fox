import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Dna,
  FileHeart,
  Fingerprint,
  Globe,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { DisclaimerBanner } from '../components/DisclaimerBanner';
import { Navbar } from '../components/Navbar';

const SEVEN_STEPS = [
  {
    step: 1,
    title: 'Pre-Enrolment',
    desc: 'Capture revocable consent, minimal baseline summary, Health Record ID, and protected biometric/STR references.',
    icon: UserCheck,
  },
  {
    step: 2,
    title: 'Emergency Arrival',
    desc: 'Unidentified patient arrives; provisional case opens while clinical stabilisation starts immediately in parallel.',
    icon: Activity,
  },
  {
    step: 3,
    title: 'Biometric Attempt',
    desc: 'Authorised hospital staff attempt primary simulated fingerprint or transient vision template lookup.',
    icon: Fingerprint,
  },
  {
    step: 4,
    title: 'Biometric Failure',
    desc: 'Poor quality, timeout, or non-match shows "Identity not confirmed" and keeps the case open.',
    icon: ShieldCheck,
  },
  {
    step: 5,
    title: 'DNA Fallback',
    desc: 'Only after biometric failure/inconclusive result, escalate to simulated 13-locus CODIS STR verification.',
    icon: Dna,
  },
  {
    step: 6,
    title: 'Record Retrieval',
    desc: 'Above-threshold match requires explicit human confirmation before unlocking allergies, medications, and devices.',
    icon: FileHeart,
  },
  {
    step: 7,
    title: 'Audit & Merge',
    desc: 'Server-side immutable audit log records actor, action, target reference, and outcome without sensitive payloads.',
    icon: ClipboardCheck,
  },
];

const SAFETY_PRINCIPLES = [
  'A failed or no-match result never means "patient is unregistered" — displays "Identity not confirmed" and keeps the case open.',
  'Matches are never auto-applied: confidence threshold + explicit human confirmation step are required and audited.',
  'Non-diagnostic boundary: Med-Bridge never diagnoses, prescribes, or directs clinical treatment.',
  'No raw fingerprints, face images, or DNA sequences are stored — only protected template hashes and synthetic STR allele pairs.',
  'Audit logs record actor, action, target reference, timestamp, and outcome without passwords, tokens, or biometric/genetic payloads.',
  'Enrolment requires explicit, revocable patient consent captured prior to storing any protected reference.',
];

export function Landing() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <DisclaimerBanner />
      <Navbar portal="public" />

      <main className="flex-1">
        {/* Hero */}
        <section className="bg-gradient-to-br from-clinical-900 via-clinical-800 to-tealcare-800 text-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-semibold tracking-wide uppercase">
                Academic Prototype · Biometric-First + DNA Fallback
              </span>
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-tight">
                Med-Bridge: Seamless Health Record Identity for Medical Emergencies
              </h1>
              <p className="text-base sm:text-lg text-clinical-100 leading-relaxed max-w-2xl">
                When an unconscious or unidentified patient arrives, clinical care never waits.
                Med-Bridge resolves identity in parallel—starting with protected biometrics and
                escalating to simulated CODIS-13 STR fallback only when biometrics are unavailable
                or inconclusive.
              </p>

              <div className="flex flex-wrap gap-3 pt-2">
                <Link
                  to="/hospital/login"
                  className="inline-flex items-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-white text-clinical-900 font-semibold text-sm sm:text-base hover:bg-clinical-50 shadow-sm"
                >
                  <Building2 className="w-5 h-5" aria-hidden="true" />
                  Hospital Staff Portal
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/admin/login"
                  className="inline-flex items-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-tealcare-600 text-white font-semibold text-sm sm:text-base hover:bg-tealcare-700 border border-tealcare-500 shadow-sm"
                >
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                  System Admin Portal
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white/10 backdrop-blur border border-white/20 rounded-2xl p-6 space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-tealcare-100">
                Clinical Safety Guarantee
              </h2>
              <p className="text-xl font-bold leading-snug">
                Treatment NEVER waits for identification.
              </p>
              <p className="text-sm text-clinical-100 leading-relaxed">
                Emergency cases open with a provisional reference (<code className="font-mono">EMG-...</code>)
                and can remain open or unresolved indefinitely while stabilisation proceeds.
              </p>
              <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
                <div className="rounded-xl bg-white/10 p-3">
                  <p className="font-bold text-white">Primary Tier</p>
                  <p className="text-clinical-100 mt-0.5">Protected Biometric Hash</p>
                </div>
                <div className="rounded-xl bg-white/10 p-3">
                  <p className="font-bold text-white">Fallback Tier</p>
                  <p className="text-clinical-100 mt-0.5">Simulated 13-Loci STR</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 7-Step Flow Diagram */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-8">
          <div className="max-w-3xl">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
              7-Step Biometric-First &rarr; DNA-Fallback Ladder
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-2">
              Every identification runs asynchronously beside emergency triage, with human
              verification required at every match decision.
            </p>
          </div>

          <div
            aria-label="7-step Med-Bridge emergency workflow diagram"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-4"
          >
            {SEVEN_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3 relative"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="w-8 h-8 rounded-lg bg-clinical-700 text-white text-xs font-bold flex items-center justify-center">
                        {item.step}
                      </span>
                      <Icon className="w-5 h-5 text-tealcare-600" aria-hidden="true" />
                    </div>
                    <h3 className="font-bold text-slate-900 text-sm">{item.title}</h3>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Safety Principles & SDGs */}
        <section className="bg-white border-y border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-4">
              <h2 className="text-2xl font-bold text-slate-900">
                Non-Negotiable Safety &amp; Privacy Principles
              </h2>
              <ul className="space-y-3">
                {SAFETY_PRINCIPLES.map((rule) => (
                  <li key={rule} className="flex items-start gap-3 text-sm text-slate-700">
                    <CheckCircle2
                      className="w-5 h-5 text-tealcare-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-5 space-y-4">
              <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                <Globe className="w-6 h-6 text-clinical-700" aria-hidden="true" />
                UN SDG Alignment
              </h2>
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase text-emerald-700">SDG 3</p>
                  <p className="font-semibold text-slate-900">Good Health &amp; Well-Being</p>
                  <p className="text-xs text-slate-600 mt-1">
                    Reduces emergency treatment risks from unknown allergies, medications, and implants.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase text-clinical-700">SDG 9</p>
                  <p className="font-semibold text-slate-900">
                    Industry, Innovation &amp; Infrastructure
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    Resilient multi-tenant emergency identity infrastructure with graceful offline/outage handling.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase text-tealcare-700">SDG 16</p>
                  <p className="font-semibold text-slate-900">
                    Peace, Justice &amp; Strong Institutions
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    Enforces consent-first governance, strict RLS tenant isolation, and immutable audit trails.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-slate-900 text-slate-300 text-xs py-6 px-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <span>Med-Bridge — Academic Prototype. Not clinically validated. Synthetic data only.</span>
          <div className="flex items-center gap-4">
            <Link to="/hospital/login" className="hover:text-white">
              Hospital Login
            </Link>
            <Link to="/admin/login" className="hover:text-white">
              Admin Login
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
