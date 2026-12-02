import type { AuditLog, StructuredMedicalSummary } from '../types/medbridge';

// Safe uppercase alphabet excluding ambiguous characters (0/O, 1/I)
const ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Generates a unique-format Health Record ID: MB-XXXX-XXXX-XXXX.
 * Characters 1..10 are random from ID_ALPHABET; characters 11..12 form a
 * deterministic mod-32 weighted checksum over the first 10 characters.
 */
export function generateHealthRecordId(): string {
  const chars: string[] = [];
  const bytes = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 10; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  for (let i = 0; i < 10; i++) {
    chars.push(ID_ALPHABET[bytes[i] % ID_ALPHABET.length]);
  }

  const [c1, c2] = computeHealthRecordChecksum(chars.join(''));
  const full = [...chars, c1, c2].join('');
  return `MB-${full.slice(0, 4)}-${full.slice(4, 8)}-${full.slice(8, 12)}`;
}

export function computeHealthRecordChecksum(firstTenChars: string): [string, string] {
  let sum1 = 0;
  let sum2 = 0;
  for (let i = 0; i < firstTenChars.length; i++) {
    const idx = ID_ALPHABET.indexOf(firstTenChars[i]);
    if (idx === -1) {
      throw new Error(`Invalid character in Health Record ID payload: ${firstTenChars[i]}`);
    }
    sum1 = (sum1 + idx * (i + 3)) % ID_ALPHABET.length;
    sum2 = (sum2 + idx * (i + 7) + sum1) % ID_ALPHABET.length;
  }
  return [ID_ALPHABET[sum1], ID_ALPHABET[sum2]];
}

export function validateHealthRecordId(id: string): boolean {
  const match = /^MB-([2-9A-HJ-NP-Z]{4})-([2-9A-HJ-NP-Z]{4})-([2-9A-HJ-NP-Z]{4})$/.exec(
    id.trim().toUpperCase(),
  );
  if (!match) return false;
  const raw = `${match[1]}${match[2]}${match[3]}`;
  const payload = raw.slice(0, 10);
  const actualCheck = raw.slice(10, 12);
  const [e1, e2] = computeHealthRecordChecksum(payload);
  return actualCheck === `${e1}${e2}`;
}

export interface EnrolmentValidationInput {
  full_name: string;
  dob: string;
  sex: string;
  emergency_contact: string;
  consent_granted: boolean;
  consent_ref?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateEnrolmentInput(input: EnrolmentValidationInput): ValidationResult {
  const errors: Record<string, string> = {};

  if (!input.full_name || input.full_name.trim().length < 2) {
    errors.full_name = 'Full name is required (at least 2 characters).';
  }
  if (!input.dob || !/^\d{4}-\d{2}-\d{2}$/.test(input.dob)) {
    errors.dob = 'Valid date of birth (YYYY-MM-DD) is required.';
  } else {
    const parsed = new Date(input.dob);
    const now = new Date();
    if (Number.isNaN(parsed.getTime()) || parsed > now) {
      errors.dob = 'Date of birth cannot be in the future.';
    }
  }
  if (!['female', 'male', 'other', 'prefer_not_to_say'].includes(input.sex)) {
    errors.sex = 'Please select a valid sex option.';
  }
  if (!input.emergency_contact || input.emergency_contact.trim().length < 4) {
    errors.emergency_contact = 'Emergency contact information is required.';
  }
  if (!input.consent_granted) {
    errors.consent_granted = 'Explicit, revocable patient consent is required before enrolment.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (password.length < 10) reasons.push('At least 10 characters');
  if (!/[A-Z]/.test(password)) reasons.push('At least one uppercase letter');
  if (!/[a-z]/.test(password)) reasons.push('At least one lowercase letter');
  if (!/[0-9]/.test(password)) reasons.push('At least one number');
  if (!/[^A-Za-z0-9]/.test(password)) reasons.push('At least one special character');
  return { valid: reasons.length === 0, reasons };
}

export function generateTemporaryPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(symbols),
    pick(symbols),
  ];
  for (let i = 0; i < 6; i++) {
    chars.push(pick(all));
  }
  return chars.sort(() => Math.random() - 0.5).join('');
}

export function parseCommaSeparatedList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function formatList(items?: string[]): string {
  if (!items || items.length === 0) return 'None reported';
  return items.join(', ');
}

export function parseMedicalSummary(raw: unknown): StructuredMedicalSummary {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return {
      blood_group: typeof obj.blood_group === 'string' ? obj.blood_group : undefined,
      allergies: Array.isArray(obj.allergies) ? obj.allergies.map(String) : [],
      chronic_conditions: Array.isArray(obj.chronic_conditions)
        ? obj.chronic_conditions.map(String)
        : [],
      current_medications: Array.isArray(obj.current_medications)
        ? obj.current_medications.map(String)
        : [],
      past_surgeries: Array.isArray(obj.past_surgeries) ? obj.past_surgeries.map(String) : [],
      implanted_devices: Array.isArray(obj.implanted_devices)
        ? obj.implanted_devices.map(String)
        : [],
      notes: typeof obj.notes === 'string' ? obj.notes : undefined,
    };
  }
  return {
    allergies: [],
    chronic_conditions: [],
    current_medications: [],
    past_surgeries: [],
    implanted_devices: [],
  };
}

const SENSITIVE_AUDIT_KEYS = new Set([
  'password',
  'temporary_password',
  'token',
  'access_token',
  'refresh_token',
  'secret',
  'raw_image',
  'raw_fingerprint',
  'fingerprint_data',
  'face_image',
  'dna_sequence',
  'raw_template',
  'vector',
  'alleles',
  'loci',
]);

export function sanitizeAuditMetadata(
  input: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!input) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    const lower = key.toLowerCase();
    if (SENSITIVE_AUDIT_KEYS.has(lower)) {
      clean[key] = '[REDACTED]';
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      clean[key] = sanitizeAuditMetadata(val as Record<string, unknown>);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

export function formatAuditLogRow(row: AuditLog): {
  timestamp: string;
  actor: string;
  actionLabel: string;
  target: string;
  outcome: string;
  metadataSummary: string;
} {
  const safeMeta = sanitizeAuditMetadata(row.metadata);
  const metaPairs = Object.entries(safeMeta).map(([k, v]) => `${k}=${String(v)}`);
  return {
    timestamp: new Date(row.created_at).toLocaleString(),
    actor: `${row.actor_role}${row.actor_id ? ` (${row.actor_id.slice(0, 8)})` : ''}`,
    actionLabel: row.action.replace(/_/g, ' '),
    target: row.target_ref,
    outcome: row.outcome.toUpperCase(),
    metadataSummary: metaPairs.length > 0 ? metaPairs.join('; ') : '—',
  };
}

export function auditLogsToCsv(logs: AuditLog[]): string {
  const headers = ['id', 'created_at', 'actor_id', 'actor_role', 'hospital_id', 'action', 'target_ref', 'outcome', 'metadata'];
  const escapeCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = [headers.join(',')];
  for (const log of logs) {
    const safeMeta = JSON.stringify(sanitizeAuditMetadata(log.metadata));
    const row = [
      log.id,
      log.created_at,
      log.actor_id ?? '',
      log.actor_role,
      log.hospital_id ?? '',
      log.action,
      log.target_ref,
      log.outcome,
      safeMeta,
    ].map((cell) => escapeCell(String(cell)));
    lines.push(row.join(','));
  }
  return lines.join('\n');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function generateProvisionalRef(): string {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(
    now.getUTCDate(),
  ).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `EMG-${stamp}-${rand}`;
}
