-- Migration 1: 20261008_dna_feature.sql
-- Core identity/tenant tables and synthetic STR DNA profile reference table.
-- Academic prototype only; synthetic data only; never store raw DNA sequences.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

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

CREATE TABLE IF NOT EXISTS public.dna_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL UNIQUE REFERENCES public.patients(id) ON DELETE CASCADE,
  profile_type TEXT NOT NULL DEFAULT 'STR' CHECK (profile_type = 'STR'),
  -- Stores protected STR allele reference JSON + commitment hash (never raw DNA sequence)
  protected_profile_ref TEXT NOT NULL,
  panel_version TEXT NOT NULL DEFAULT 'CODIS-13-SYNTHETIC-v1',
  consent_ref TEXT NOT NULL,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked'))
);

CREATE INDEX IF NOT EXISTS idx_patients_health_record_id ON public.patients(health_record_id);
CREATE INDEX IF NOT EXISTS idx_patients_hospital ON public.patients(enrolled_by_hospital_id);
CREATE INDEX IF NOT EXISTS idx_dna_profiles_patient ON public.dna_profiles(patient_id);
