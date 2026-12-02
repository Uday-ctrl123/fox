-- Migration 3: 20261201_hospital_audit_tenant_isolation.sql
-- Strict Row Level Security (RLS), active-tenant enforcement, and insert-only service-role audit logs.

-- Helper functions (SECURITY DEFINER to avoid recursive RLS lookups on profiles/hospitals)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_hospital_id()
RETURNS UUID
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT hospital_id FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND p.role = 'admin'
      AND p.account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_hospital_staff()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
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
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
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

-- Enable RLS on all tables
ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.biometric_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dna_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- HOSPITALS policies
DROP POLICY IF EXISTS "admins_read_hospitals" ON public.hospitals;
CREATE POLICY "admins_read_hospitals" ON public.hospitals
  FOR SELECT TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "hospital_staff_read_own_hospital" ON public.hospitals;
CREATE POLICY "hospital_staff_read_own_hospital" ON public.hospitals
  FOR SELECT TO authenticated
  USING (id = public.current_user_hospital_id() AND public.is_active_hospital_staff());

-- PROFILES policies
DROP POLICY IF EXISTS "users_read_own_profile" ON public.profiles;
CREATE POLICY "users_read_own_profile" ON public.profiles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "admins_read_all_profiles" ON public.profiles;
CREATE POLICY "admins_read_all_profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "hospital_update_own_password_flag" ON public.profiles;
CREATE POLICY "hospital_update_own_password_flag" ON public.profiles
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND account_status = 'active')
  WITH CHECK (
    user_id = auth.uid()
    AND role = (SELECT p.role FROM public.profiles p WHERE p.user_id = auth.uid())
    AND hospital_id IS NOT DISTINCT FROM (SELECT p.hospital_id FROM public.profiles p WHERE p.user_id = auth.uid())
    AND account_status = (SELECT p.account_status FROM public.profiles p WHERE p.user_id = auth.uid())
  );

-- PATIENTS policies (writes happen via Edge Functions; reads scoped by tenant or confirmed emergency case)
DROP POLICY IF EXISTS "hospital_read_permitted_patients" ON public.patients;
CREATE POLICY "hospital_read_permitted_patients" ON public.patients
  FOR SELECT TO authenticated
  USING (public.hospital_can_access_patient(id));

DROP POLICY IF EXISTS "admins_read_patients_overview" ON public.patients;
CREATE POLICY "admins_read_patients_overview" ON public.patients
  FOR SELECT TO authenticated
  USING (public.is_active_admin());

-- MEDICAL_RECORDS policies
DROP POLICY IF EXISTS "hospital_read_permitted_medical_records" ON public.medical_records;
CREATE POLICY "hospital_read_permitted_medical_records" ON public.medical_records
  FOR SELECT TO authenticated
  USING (public.hospital_can_access_patient(patient_id));

-- BIOMETRIC_PROFILES policies
DROP POLICY IF EXISTS "hospital_read_permitted_biometrics" ON public.biometric_profiles;
CREATE POLICY "hospital_read_permitted_biometrics" ON public.biometric_profiles
  FOR SELECT TO authenticated
  USING (public.hospital_can_access_patient(patient_id));

-- DNA_PROFILES policies
DROP POLICY IF EXISTS "hospital_read_permitted_dna" ON public.dna_profiles;
CREATE POLICY "hospital_read_permitted_dna" ON public.dna_profiles
  FOR SELECT TO authenticated
  USING (public.hospital_can_access_patient(patient_id));

-- EMERGENCY_CASES policies
DROP POLICY IF EXISTS "admins_read_all_emergency_cases" ON public.emergency_cases;
CREATE POLICY "admins_read_all_emergency_cases" ON public.emergency_cases
  FOR SELECT TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "hospital_read_own_emergency_cases" ON public.emergency_cases;
CREATE POLICY "hospital_read_own_emergency_cases" ON public.emergency_cases
  FOR SELECT TO authenticated
  USING (
    public.is_active_hospital_staff()
    AND hospital_id = public.current_user_hospital_id()
  );

-- AUDIT_LOGS policies: insert-only via service role (no client INSERT/UPDATE/DELETE policy),
-- read-only for active admins (all) and active hospital staff (own hospital only).
DROP POLICY IF EXISTS "admins_read_audit_logs" ON public.audit_logs;
CREATE POLICY "admins_read_audit_logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "hospital_read_own_audit_logs" ON public.audit_logs;
CREATE POLICY "hospital_read_own_audit_logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    public.is_active_hospital_staff()
    AND hospital_id = public.current_user_hospital_id()
  );
