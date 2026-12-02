-- Consolidated Schema for Med-Bridge (Academic Prototype)
-- Equivalent to applying migrations 20261008_dna_feature.sql, 20261030_capstone_tables.sql,
-- and 20261201_hospital_audit_tenant_isolation.sql in sequence.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Hospitals
CREATE TABLE IF NOT EXISTS public.hospitals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  registration_id TEXT NOT NULL UNIQUE,
  contact_email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deactivated')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. User Profiles (role & hospital binding enforced by RLS & Edge Functions)
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'hospital')),
  hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'deactivated')),
  CONSTRAINT profiles_hospital_role_check CHECK (
    (role = 'admin' AND hospital_id IS NULL) OR
    (role = 'hospital' AND hospital_id IS NOT NULL)
  )
);

-- 3. Patients (synthetic prototype records only)
CREATE TABLE IF NOT EXISTS public.patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  health_record_id TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  dob DATE NOT NULL,
  sex TEXT NOT NULL CHECK (sex IN ('female', 'male', 'other', 'prefer_not_to_say')),
  phone TEXT,
  emergency_contact TEXT NOT NULL,
  enrolled_by_hospital_id UUID NOT NULL REFERENCES public.hospitals(id) ON DELETE RESTRICT,
  consent_ref TEXT NOT NULL,
  consent_status TEXT NOT NULL DEFAULT 'active' CHECK (consent_status IN ('active', 'revoked')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT patients_health_record_id_format CHECK (
    health_record_id ~ '^MB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$'
  ),
  CONSTRAINT patients_duplicate_guard UNIQUE (full_name, dob, emergency_contact)
);

-- 4. Medical Records
CREATE TABLE IF NOT EXISTS public.medical_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  hospital_id UUID NOT NULL REFERENCES public.hospitals(id) ON DELETE RESTRICT,
  record_type TEXT NOT NULL DEFAULT 'emergency_baseline' CHECK (record_type IN ('emergency_baseline', 'update')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Biometric Profiles (protected template hash references only)
CREATE TABLE IF NOT EXISTS public.biometric_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  modality TEXT NOT NULL CHECK (modality IN ('fingerprint_sim', 'vision_sim')),
  protected_template_ref TEXT NOT NULL,
  quality NUMERIC(4, 2) NOT NULL CHECK (quality >= 0 AND quality <= 1),
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  CONSTRAINT biometric_unique_patient_modality UNIQUE (patient_id, modality)
);

-- 6. DNA/STR Profiles (protected synthetic CODIS-13 STR allele values only; never raw DNA sequences)
CREATE TABLE IF NOT EXISTS public.dna_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL UNIQUE REFERENCES public.patients(id) ON DELETE CASCADE,
  profile_type TEXT NOT NULL DEFAULT 'STR' CHECK (profile_type = 'STR'),
  protected_profile_ref TEXT NOT NULL,
  panel_version TEXT NOT NULL DEFAULT 'CODIS-13-SYNTHETIC-v1',
  consent_ref TEXT NOT NULL,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked'))
);

-- 7. Emergency Cases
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

-- 8. Audit Logs (insert-only via service role)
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

-- Indexes
CREATE INDEX IF NOT EXISTS idx_patients_health_record_id ON public.patients(health_record_id);
CREATE INDEX IF NOT EXISTS idx_patients_hospital ON public.patients(enrolled_by_hospital_id);
CREATE INDEX IF NOT EXISTS idx_dna_profiles_patient ON public.dna_profiles(patient_id);
CREATE INDEX IF NOT EXISTS idx_medical_records_patient ON public.medical_records(patient_id);
CREATE INDEX IF NOT EXISTS idx_biometric_template_ref ON public.biometric_profiles(protected_template_ref);
CREATE INDEX IF NOT EXISTS idx_biometric_patient ON public.biometric_profiles(patient_id);
CREATE INDEX IF NOT EXISTS idx_emergency_cases_hospital_status ON public.emergency_cases(hospital_id, status);
CREATE INDEX IF NOT EXISTS idx_emergency_cases_opened_at ON public.emergency_cases(opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_hospital ON public.audit_logs(hospital_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id);

-- Security Definer Helpers
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT role FROM public.profiles WHERE user_id = auth.uid() LIMIT 1; $$;

CREATE OR REPLACE FUNCTION public.current_user_hospital_id()
RETURNS UUID
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT hospital_id FROM public.profiles WHERE user_id = auth.uid() LIMIT 1; $$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid() AND p.role = 'admin' AND p.account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_hospital_staff()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.hospitals h ON h.id = p.hospital_id
    WHERE p.user_id = auth.uid()
      AND p.role = 'hospital'
      AND p.account_status = 'active'
      AND h.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.hospital_can_access_patient(target_patient_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.is_active_hospital_staff() AND (
    EXISTS (
      SELECT 1 FROM public.patients pat
      WHERE pat.id = target_patient_id
        AND pat.enrolled_by_hospital_id = public.current_user_hospital_id()
    )
    OR EXISTS (
      SELECT 1 FROM public.emergency_cases ec
      WHERE ec.patient_id = target_patient_id
        AND ec.hospital_id = public.current_user_hospital_id()
        AND ec.status = 'resolved'
    )
  );
$$;

-- Enable RLS
ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.biometric_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dna_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "admins_read_hospitals" ON public.hospitals
  FOR SELECT TO authenticated USING (public.is_active_admin());

CREATE POLICY "hospital_staff_read_own_hospital" ON public.hospitals
  FOR SELECT TO authenticated
  USING (id = public.current_user_hospital_id() AND public.is_active_hospital_staff());

CREATE POLICY "users_read_own_profile" ON public.profiles
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE POLICY "admins_read_all_profiles" ON public.profiles
  FOR SELECT TO authenticated USING (public.is_active_admin());

CREATE POLICY "hospital_update_own_password_flag" ON public.profiles
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND account_status = 'active')
  WITH CHECK (
    user_id = auth.uid()
    AND role = (SELECT p.role FROM public.profiles p WHERE p.user_id = auth.uid())
    AND hospital_id IS NOT DISTINCT FROM (SELECT p.hospital_id FROM public.profiles p WHERE p.user_id = auth.uid())
    AND account_status = (SELECT p.account_status FROM public.profiles p WHERE p.user_id = auth.uid())
  );

CREATE POLICY "hospital_read_permitted_patients" ON public.patients
  FOR SELECT TO authenticated USING (public.hospital_can_access_patient(id));

CREATE POLICY "admins_read_patients_overview" ON public.patients
  FOR SELECT TO authenticated USING (public.is_active_admin());

CREATE POLICY "hospital_read_permitted_medical_records" ON public.medical_records
  FOR SELECT TO authenticated USING (public.hospital_can_access_patient(patient_id));

CREATE POLICY "hospital_read_permitted_biometrics" ON public.biometric_profiles
  FOR SELECT TO authenticated USING (public.hospital_can_access_patient(patient_id));

CREATE POLICY "hospital_read_permitted_dna" ON public.dna_profiles
  FOR SELECT TO authenticated USING (public.hospital_can_access_patient(patient_id));

CREATE POLICY "admins_read_all_emergency_cases" ON public.emergency_cases
  FOR SELECT TO authenticated USING (public.is_active_admin());

CREATE POLICY "hospital_read_own_emergency_cases" ON public.emergency_cases
  FOR SELECT TO authenticated
  USING (public.is_active_hospital_staff() AND hospital_id = public.current_user_hospital_id());

CREATE POLICY "admins_read_audit_logs" ON public.audit_logs
  FOR SELECT TO authenticated USING (public.is_active_admin());

CREATE POLICY "hospital_read_own_audit_logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_active_hospital_staff() AND hospital_id = public.current_user_hospital_id());
