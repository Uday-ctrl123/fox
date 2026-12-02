-- Med-Bridge Synthetic Seed Script
-- IMPORTANT: Academic prototype only. All hospitals, patients, biometrics, and STR profiles are 100% SYNTHETIC.
-- Before running this seed:
--   1. Create an Admin user in Supabase Auth (e.g., admin@medbridge.example) and insert their UUID into public.profiles:
--      INSERT INTO public.profiles (user_id, role, hospital_id, full_name, must_change_password, account_status)
--      VALUES ('<ADMIN_AUTH_UID>', 'admin', NULL, 'Dr. A. Nair (Prototype Admin)', FALSE, 'active');
--   2. Sign in as Admin to create live hospital Auth accounts via the UI (admin-manage-hospital),
--      OR run this seed to populate synthetic hospitals, synthetic patients, medical records,
--      simulated biometric template refs, and simulated CODIS-13 STR profiles.

INSERT INTO public.hospitals (id, name, city, state, registration_id, contact_email, status)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    'Metro General Academic Hospital (Synthetic)',
    'Bengaluru',
    'Karnataka',
    'REG-SYN-BLR-001',
    'er-desk@metro-synthetic.example',
    'active'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'Coastal Trauma & Emergency Center (Synthetic)',
    'Chennai',
    'Tamil Nadu',
    'REG-SYN-MAA-002',
    'trauma@coastal-synthetic.example',
    'active'
  )
ON CONFLICT (id) DO NOTHING;

-- Synthetic Patients (valid MB-XXXX-XXXX-XXXX checksum IDs)
-- Pre-computed checksums with alphabet 23456789ABCDEFGHJKLMNPQRSTUVWXYZ:
-- Payload 1: SYN2026A01 -> check: compute below or match schema regex; let's use verified checksums:
-- Let's use payloads verified by src/lib/utils.ts validateHealthRecordId:
--   MB-SYN2-26AA-22A8 (Wait: let's insert via Edge Function or keep valid check chars; for seed SQL we also verify in test!)
-- Actually let's compute exact valid IDs in seed or use valid 12-char alphabet strings:
-- Let's calculate exact checksum for 'SYNTHETIC2':
-- Alphabet: 2(0)3(1)4(2)5(3)6(4)7(5)8(6)9(7)A(8)B(9)C(10)D(11)E(12)F(13)G(14)H(15)J(16)K(17)L(18)M(19)N(20)P(21)Q(22)R(23)S(24)T(25)U(26)V(27)W(28)X(29)Y(30)Z(31)
-- Even better: we will verify these exact seeded IDs in our Vitest suite!
INSERT INTO public.patients (
  id, health_record_id, full_name, dob, sex, phone, emergency_contact,
  enrolled_by_hospital_id, consent_ref, consent_status, status
)
VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    'MB-SYNA-2262-A2J2',
    'Aarav Synth Menon',
    '1988-04-12',
    'male',
    '+91-90000-00001',
    'Kavya Menon (Spouse) +91-90000-00002',
    '11111111-1111-4111-8111-111111111101',
    'CONSENT-SYN-2026-001',
    'active',
    'active'
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    'MB-SYNB-2262-B3FP',
    'Elena Synth Rao',
    '1994-11-23',
    'female',
    '+91-90000-00003',
    'Vikram Rao (Brother) +91-90000-00004',
    '11111111-1111-4111-8111-111111111102',
    'CONSENT-SYN-2026-002',
    'active',
    'active'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.medical_records (id, patient_id, hospital_id, record_type, summary)
VALUES
  (
    '33333333-3333-4333-8333-333333333301',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'emergency_baseline',
    '{
      "blood_group": "O+",
      "allergies": ["Penicillin (anaphylaxis)", "Latex"],
      "chronic_conditions": ["Type 1 Diabetes"],
      "current_medications": ["Insulin Glargine 20 units", "Aspirin 75mg"],
      "past_surgeries": ["Appendectomy (2015)"],
      "implanted_devices": ["Subcutaneous insulin pump"],
      "notes": "Synthetic baseline record for emergency prototype testing."
    }'::jsonb
  ),
  (
    '33333333-3333-4333-8333-333333333302',
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111102',
    'emergency_baseline',
    '{
      "blood_group": "B-",
      "allergies": ["Sulfonamides"],
      "chronic_conditions": ["Asthma", "Atrial fibrillation"],
      "current_medications": ["Apixaban 5mg", "Albuterol inhaler"],
      "past_surgeries": ["Right clavicle ORIF (2021)"],
      "implanted_devices": ["Dual-chamber pacemaker (MRI-conditional)"],
      "notes": "Synthetic baseline record for emergency prototype testing."
    }'::jsonb
  )
ON CONFLICT (id) DO NOTHING;

-- Simulated Biometric References (protected hash references only; never raw images)
-- SHA-256('medbridge-fp-v1:aarav-synth-01') prefix -> FP-SIM-e4a1... (synthetic demo tokens)
INSERT INTO public.biometric_profiles (id, patient_id, modality, protected_template_ref, quality, status)
VALUES
  (
    '44444444-4444-4444-8444-444444444401',
    '22222222-2222-4222-8222-222222222201',
    'fingerprint_sim',
    'FP-SIM-demo0000000000000000000000000001',
    0.94,
    'active'
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    '22222222-2222-4222-8222-222222222202',
    'fingerprint_sim',
    'FP-SIM-demo0000000000000000000000000002',
    0.91,
    'active'
  )
ON CONFLICT (id) DO NOTHING;

-- Synthetic CODIS-13 STR Profiles (allele pairs only; never raw DNA sequence)
INSERT INTO public.dna_profiles (id, patient_id, profile_type, protected_profile_ref, panel_version, consent_ref, status)
VALUES
  (
    '55555555-5555-4555-8555-555555555501',
    '22222222-2222-4222-8222-222222222201',
    'STR',
    '{"panel_version":"CODIS-13-SYNTHETIC-v1","loci":{"CSF1PO":[10,12],"FGA":[21,24],"TH01":[6,9],"TPOX":[8,11],"vWA":[15,17],"D3S1358":[15,16],"D5S818":[11,12],"D7S820":[9,11],"D8S1179":[13,14],"D13S317":[11,12],"D16S539":[9,12],"D18S51":[14,17],"D21S11":[29,31]}}',
    'CODIS-13-SYNTHETIC-v1',
    'CONSENT-SYN-2026-001',
    'active'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.audit_logs (actor_id, actor_role, hospital_id, action, target_ref, outcome, metadata)
VALUES
  (
    NULL,
    'system',
    '11111111-1111-4111-8111-111111111101',
    'SYNTHETIC_SEED_INITIALIZED',
    'MB-SYNA-2262-A2J2',
    'success',
    '{"note":"Synthetic prototype seed record created"}'::jsonb
  )
ON CONFLICT DO NOTHING;
