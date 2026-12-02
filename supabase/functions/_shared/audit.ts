import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const BLOCKED_KEYS = new Set([
  'password',
  'temporary_password',
  'new_password',
  'token',
  'access_token',
  'refresh_token',
  'secret',
  'raw_image',
  'raw_fingerprint',
  'fingerprint_data',
  'face_image',
  'dna_sequence',
  'protected_template_ref',
  'protected_profile_ref',
  'template',
  'vector',
  'alleles',
  'loci',
  'str_profile',
  'challenge',
  'embedding',
  'embeddings',
  'image_base64',
  'frames',
  'public_key',
]);

export function sanitizeMetadata(input?: Record<string, unknown>): Record<string, unknown> {
  if (!input) return {};
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (BLOCKED_KEYS.has(key.toLowerCase())) {
      result[key] = '[REDACTED]';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = sanitizeMetadata(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export async function writeAuditLog(
  supabaseAdmin: SupabaseClient,
  entry: {
    actor_id: string | null;
    actor_role: string;
    hospital_id: string | null;
    action: string;
    target_ref: string;
    outcome: 'success' | 'failure' | 'rejected' | 'not_confirmed';
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await supabaseAdmin.from('audit_logs').insert({
    actor_id: entry.actor_id,
    actor_role: entry.actor_role,
    hospital_id: entry.hospital_id,
    action: entry.action,
    target_ref: entry.target_ref,
    outcome: entry.outcome,
    metadata: sanitizeMetadata(entry.metadata),
  });

  if (error) {
    console.error('Audit log insert failed:', error.code);
  }
}
