import { hospitalSupabase, invokeEdgeFunction } from '../lib/supabase';
import type { DnaVerifyResponse, StrPanelProfile } from '../types/medbridge';

export interface EnrollDnaPayload {
  patient_id: string;
  consent_ref: string;
  str_profile: StrPanelProfile;
}

export interface EnrollDnaResponse {
  dna_profile_id: string;
  patient_id: string;
  panel_version: string;
  message: string;
}

export async function enrollSyntheticDnaProfile(
  payload: EnrollDnaPayload,
): Promise<EnrollDnaResponse> {
  return invokeEdgeFunction<EnrollDnaResponse>(hospitalSupabase, 'enroll-dna', {
    action: 'enroll',
    ...payload,
  });
}

export async function verifySyntheticDnaProfile(payload: {
  case_id?: string;
  str_profile: StrPanelProfile;
}): Promise<DnaVerifyResponse> {
  return invokeEdgeFunction<DnaVerifyResponse>(hospitalSupabase, 'verify-dna', {
    action: 'verify',
    ...payload,
  });
}

export async function confirmDnaMatchForCase(payload: {
  case_id: string;
  patient_id: string;
  match_score: number;
}): Promise<{ case_id: string; patient_id: string; status: 'resolved'; message: string }> {
  return invokeEdgeFunction(hospitalSupabase, 'verify-dna', {
    action: 'confirm_dna_match',
    ...payload,
  });
}
