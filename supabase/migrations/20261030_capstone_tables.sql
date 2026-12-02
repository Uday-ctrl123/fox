-- Migration 2: 20261030_capstone_tables.sql
-- Medical records, simulated biometric template references, emergency cases, and immutable audit logs.

CREATE TABLE IF NOT EXISTS public.medical_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  hospital_id UUID NOT NULL REFERENCES public.hospitals(id) ON DELETE RESTRICT,
  record_type TEXT NOT NULL DEFAULT 'emergency_baseline' CHECK (record_type IN ('emergency_baseline', 'update')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.biometric_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  modality TEXT NOT NULL CHECK (modality IN ('fingerprint_sim', 'vision_sim')),
  -- Protected hash/template reference only; never raw fingerprint or face image
  protected_template_ref TEXT NOT NULL,
  quality NUMERIC(4, 2) NOT NULL CHECK (quality >= 0 AND quality <= 1),
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  CONSTRAINT biometric_unique_patient_modality UNIQUE (patient_id, modality)
);

CREATE TABLE IF NOT EXISTS public.emergency_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hospital_id UUID NOT NULL REFERENCES public.hospitals(id) ON DELETE RESTRICT,
  provisional_ref TEXT NOT NULL UNIQUE,
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'unresolved')),
  identification_method TEXT NOT NULL DEFAULT 'none' CHECK (
    identification_method IN ('none', 'biometric_fingerprint', 'biometric_vision', 'dna_str')
  ),
  opened_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL,
  hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_ref TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'rejected', 'not_confirmed')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_medical_records_patient ON public.medical_records(patient_id);
CREATE INDEX IF NOT EXISTS idx_biometric_template_ref ON public.biometric_profiles(protected_template_ref);
CREATE INDEX IF NOT EXISTS idx_biometric_patient ON public.biometric_profiles(patient_id);
CREATE INDEX IF NOT EXISTS idx_emergency_cases_hospital_status ON public.emergency_cases(hospital_id, status);
CREATE INDEX IF NOT EXISTS idx_emergency_cases_opened_at ON public.emergency_cases(opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_hospital ON public.audit_logs(hospital_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id);
