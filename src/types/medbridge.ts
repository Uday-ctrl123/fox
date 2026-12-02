export type UserRole = 'admin' | 'hospital';

export type HospitalStatus = 'active' | 'deactivated';

export type AccountStatus = 'active' | 'deactivated';

export type CaseStatus = 'open' | 'resolved' | 'unresolved';

export type BiometricModality =
  | 'fingerprint_sim'
  | 'vision_sim'
  | 'face_arcface'
  | 'fingerprint_webauthn'
  | 'face_plus_webauthn';

export type ConfidenceBand = 'high' | 'medium' | 'low';

export type IdentificationOutcome =
  | 'confirmed_candidate'
  | 'low_confidence'
  | 'not_confirmed'
  | 'capture_failed';

export interface Hospital {
  id: string;
  name: string;
  city: string;
  state: string;
  registration_id: string;
  contact_email: string;
  status: HospitalStatus;
  created_by: string | null;
  created_at: string;
}

export interface Profile {
  user_id: string;
  role: UserRole;
  hospital_id: string | null;
  full_name: string;
  must_change_password: boolean;
  account_status: AccountStatus;
}

export interface Patient {
  id: string;
  health_record_id: string;
  full_name: string;
  dob: string;
  sex: 'female' | 'male' | 'other' | 'prefer_not_to_say';
  phone: string | null;
  emergency_contact: string;
  enrolled_by_hospital_id: string;
  consent_ref: string;
  consent_status: 'active' | 'revoked';
  status: 'active' | 'archived';
  created_at: string;
}

export interface StructuredMedicalSummary {
  blood_group?: string;
  allergies: string[];
  chronic_conditions: string[];
  current_medications: string[];
  past_surgeries: string[];
  implanted_devices: string[];
  notes?: string;
}

export interface MedicalRecord {
  id: string;
  patient_id: string;
  hospital_id: string;
  record_type: 'emergency_baseline' | 'update';
  summary: StructuredMedicalSummary;
  created_at: string;
}

export interface BiometricProfile {
  id: string;
  patient_id: string;
  modality: BiometricModality;
  protected_template_ref: string;
  quality: number;
  enrolled_at: string;
  status: 'active' | 'revoked';
}

export type StrAllelePair = [number, number];

export interface StrPanelProfile {
  panel_version: string;
  loci: Record<string, StrAllelePair>;
}

export interface DnaProfile {
  id: string;
  patient_id: string;
  profile_type: 'STR';
  protected_profile_ref: string;
  panel_version: string;
  consent_ref: string;
  enrolled_at: string;
  status: 'active' | 'revoked';
}

export interface EmergencyCase {
  id: string;
  hospital_id: string;
  provisional_ref: string;
  patient_id: string | null;
  status: CaseStatus;
  identification_method: 'none' | 'biometric_fingerprint' | 'biometric_vision' | 'dna_str';
  opened_by: string;
  opened_at: string;
  resolved_at: string | null;
  hospitals?: Pick<Hospital, 'id' | 'name' | 'city' | 'state'> | null;
  patients?: Pick<Patient, 'id' | 'health_record_id' | 'full_name'> | null;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  actor_role: string;
  hospital_id: string | null;
  action: string;
  target_ref: string;
  outcome: 'success' | 'failure' | 'rejected' | 'not_confirmed';
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface BiometricCandidate {
  patient_id: string;
  health_record_id: string;
  full_name: string;
  modality: BiometricModality;
  confidence: number;
  meets_threshold: boolean;
  band?: ConfidenceBand;
  has_fingerprint?: boolean;
  strong_match?: boolean;
}

export interface IdentifyBiometricResponse {
  case_id: string;
  provisional_ref: string;
  outcome: IdentificationOutcome;
  threshold: number;
  message: string;
  candidates: BiometricCandidate[];
}

export interface DnaVerificationCandidate {
  patient_id: string;
  health_record_id: string;
  full_name: string;
  matched_loci: number;
  total_loci: number;
  match_score: number;
  meets_threshold: boolean;
}

export interface DnaVerifyResponse {
  case_id?: string;
  outcome: 'confirmed_candidate' | 'low_confidence' | 'not_confirmed';
  threshold: number;
  message: string;
  candidates: DnaVerificationCandidate[];
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  description?: string;
}
