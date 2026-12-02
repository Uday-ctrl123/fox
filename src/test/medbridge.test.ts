import { describe, expect, it } from 'vitest';
import {
  auditLogsToCsv,
  formatAuditLogRow,
  generateHealthRecordId,
  sanitizeAuditMetadata,
  validateEnrolmentInput,
  validateHealthRecordId,
  validatePasswordStrength,
} from '../lib/utils';
import {
  CODIS_13_LOCI,
  DNA_MATCH_THRESHOLD,
  compareStrProfiles,
  generateSyntheticStrProfile,
  validateStrProfile,
} from '../lib/strPanels';
import { simulateFingerprintCapture } from '../lib/fingerprint';
import { mapDistanceToConfidenceBand } from '../lib/biometrics';
import {
  base64UrlToBytes,
  base64UrlToUtf8,
  bytesToBase64Url,
  isChallengeExpired,
  utf8ToBase64Url,
} from '../lib/webauthnClient';
import type { AuditLog } from '../types/medbridge';

describe('Health Record ID generator and checksum', () => {
  it('generates valid MB-XXXX-XXXX-XXXX identifiers with passing checksums', () => {
    for (let i = 0; i < 20; i++) {
      const id = generateHealthRecordId();
      expect(id).toMatch(/^MB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
      expect(validateHealthRecordId(id)).toBe(true);
    }
  });

  it('validates the seeded synthetic Health Record IDs', () => {
    expect(validateHealthRecordId('MB-SYNA-2262-A2J2')).toBe(true);
    expect(validateHealthRecordId('MB-SYNB-2262-B3FP')).toBe(true);
  });

  it('rejects tampered checksums or malformed IDs', () => {
    const id = generateHealthRecordId();
    const lastChar = id.slice(-1);
    const alteredLast = lastChar === '2' ? '3' : '2';
    expect(validateHealthRecordId(id.slice(0, -1) + alteredLast)).toBe(false);
    expect(validateHealthRecordId('MB-0000-1111-OOOO')).toBe(false);
  });
});

describe('Patient enrolment & password validators', () => {
  it('accepts valid synthetic enrolment with explicit revocable consent', () => {
    const res = validateEnrolmentInput({
      full_name: 'Riya Synth Das',
      dob: '1992-07-14',
      sex: 'female',
      emergency_contact: 'Arjun Das +91-90000-00099',
      consent_granted: true,
    });
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual({});
  });

  it('rejects missing demographics, future DOB, and missing consent', () => {
    const res = validateEnrolmentInput({
      full_name: '',
      dob: '2099-01-01',
      sex: 'invalid',
      emergency_contact: 'x',
      consent_granted: false,
    });
    expect(res.valid).toBe(false);
    expect(res.errors.full_name).toBeDefined();
    expect(res.errors.dob).toBeDefined();
    expect(res.errors.sex).toBeDefined();
    expect(res.errors.emergency_contact).toBeDefined();
    expect(res.errors.consent_granted).toBeDefined();
  });

  it('enforces strong password rules', () => {
    expect(validatePasswordStrength('weak').valid).toBe(false);
    expect(validatePasswordStrength('MedBridge#2026').valid).toBe(true);
  });
});

describe('CODIS-13 synthetic STR panel & matching', () => {
  it('defines 13 CODIS loci and validates generated profiles', () => {
    expect(CODIS_13_LOCI).toHaveLength(13);
    const profile = generateSyntheticStrProfile(101);
    const check = validateStrProfile(profile);
    expect(check.valid).toBe(true);
  });

  it('scores identical STR profiles at 1.0 (above threshold) and dissimilar below threshold', () => {
    const a = generateSyntheticStrProfile(42);
    const b = generateSyntheticStrProfile(42);
    const c = generateSyntheticStrProfile(99991);

    const selfMatch = compareStrProfiles(a, b);
    expect(selfMatch.matchedLoci).toBe(13);
    expect(selfMatch.score).toBe(1);
    expect(selfMatch.score >= DNA_MATCH_THRESHOLD).toBe(true);

    const nonMatch = compareStrProfiles(a, c);
    expect(nonMatch.score < DNA_MATCH_THRESHOLD).toBe(true);
  });
});

describe('Biometric simulation & audit sanitization', () => {
  it('produces hashed template references without raw payloads and handles poor quality', async () => {
    const ok = await simulateFingerprintCapture({ subjectSeed: 'synth-1', qualityOverride: 0.92 });
    expect(ok.success).toBe(true);
    expect(ok.protectedTemplateRef).toMatch(/^FP-SIM-/);

    const poor = await simulateFingerprintCapture({
      subjectSeed: 'synth-1',
      simulateFailure: 'poor_quality',
    });
    expect(poor.success).toBe(false);
    expect(poor.errorReason).toBe('poor_quality');
  });

  it('redacts sensitive fields from audit metadata and formats CSV cleanly', () => {
    const sanitized = sanitizeAuditMetadata({
      password: 'SecretPassword1!',
      token: 'jwt-secret',
      raw_fingerprint: 'raw-bytes',
      dna_sequence: 'ACGTACGT',
      modality: 'fingerprint_sim',
    });

    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.token).toBe('[REDACTED]');
    expect(sanitized.raw_fingerprint).toBe('[REDACTED]');
    expect(sanitized.dna_sequence).toBe('[REDACTED]');
    expect(sanitized.modality).toBe('fingerprint_sim');

    const log: AuditLog = {
      id: 'audit-1',
      actor_id: '12345678-1234-1234-1234-123456789012',
      actor_role: 'hospital',
      hospital_id: 'hosp-1',
      action: 'MATCH_CONFIRMED',
      target_ref: 'EMG-20261202-ABCD',
      outcome: 'success',
      metadata: { password: 'leak', modality: 'fingerprint_sim' },
      created_at: '2026-12-02T12:00:00.000Z',
    };

    const formatted = formatAuditLogRow(log);
    expect(formatted.actionLabel).toBe('MATCH CONFIRMED');
    expect(formatted.metadataSummary).toContain('[REDACTED]');

    const csv = auditLogsToCsv([log]);
    expect(csv).toContain('MATCH_CONFIRMED');
    expect(csv).not.toContain('leak');
  });
});

describe('WebAuthn base64url, challenge expiry, and ArcFace confidence-band mapping', () => {
  it('round-trips bytes and UTF-8 Health Record IDs through base64url without padding', () => {
    const raw = new Uint8Array([0, 15, 255, 128, 62, 63]);
    const b64u = bytesToBase64Url(raw);
    expect(b64u).not.toMatch(/[+/=]/);
    expect(Array.from(base64UrlToBytes(b64u))).toEqual(Array.from(raw));

    const hrId = 'MB-SYNA-2262-A2J2';
    const encoded = utf8ToBase64Url(hrId);
    expect(base64UrlToUtf8(encoded)).toBe(hrId);
  });

  it('correctly detects expired and valid 5-minute WebAuthn challenges', () => {
    const now = Date.UTC(2026, 11, 3, 1, 0, 0);
    const future = new Date(now + 5 * 60 * 1000).toISOString();
    const past = new Date(now - 1000).toISOString();
    const boundary = new Date(now).toISOString();

    expect(isChallengeExpired(future, now)).toBe(false);
    expect(isChallengeExpired(past, now)).toBe(true);
    expect(isChallengeExpired(boundary, now)).toBe(true);
    expect(isChallengeExpired('invalid-date', now)).toBe(true);
  });

  it('maps cosine distance to high, medium, and low confidence bands', () => {
    expect(mapDistanceToConfidenceBand(0.35, 0.68)).toBe('high');
    expect(mapDistanceToConfidenceBand(0.4896, 0.68)).toBe('high');
    expect(mapDistanceToConfidenceBand(0.55, 0.68)).toBe('medium');
    expect(mapDistanceToConfidenceBand(0.68, 0.68)).toBe('medium');
    expect(mapDistanceToConfidenceBand(0.75, 0.68)).toBe('low');
  });
});
