-- Additive Migration: 20261203_real_biometrics_webauthn_face.sql
-- Adds WebAuthn platform fingerprint tables, ArcFace embedding storage, and per-user rate limiting.
-- Existing tables and columns are untouched.
-- RLS is enabled with NO client policies (deny-all to anon/authenticated; service_role Edge Functions only).

CREATE TABLE IF NOT EXISTS public.webauthn_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_ref TEXT NOT NULL,
  challenge TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('register', 'authenticate')),
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_challenge ON public.webauthn_challenges(challenge);
CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_expires ON public.webauthn_challenges(expires_at);

CREATE TABLE IF NOT EXISTS public.webauthn_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_ref TEXT NOT NULL REFERENCES public.patients(health_record_id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  sign_count BIGINT NOT NULL DEFAULT 0,
  transports TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  device_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_webauthn_credentials_subject ON public.webauthn_credentials(subject_ref);
CREATE INDEX IF NOT EXISTS idx_webauthn_credentials_cred_id ON public.webauthn_credentials(credential_id);

CREATE TABLE IF NOT EXISTS public.face_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_ref TEXT NOT NULL REFERENCES public.patients(health_record_id) ON DELETE CASCADE,
  embedding FLOAT8[] NOT NULL,
  model TEXT NOT NULL DEFAULT 'ArcFace' CHECK (model = 'ArcFace'),
  consent_ref TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_face_templates_subject ON public.face_templates(subject_ref);
CREATE INDEX IF NOT EXISTS idx_face_templates_active ON public.face_templates(subject_ref) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.biometric_rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action_group TEXT NOT NULL CHECK (action_group IN ('identify', 'verify')),
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  CONSTRAINT biometric_rate_limits_user_action UNIQUE (user_id, action_group)
);

-- Enforce RLS deny-all to clients on all new tables
ALTER TABLE public.webauthn_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webauthn_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.face_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.biometric_rate_limits ENABLE ROW LEVEL SECURITY;
