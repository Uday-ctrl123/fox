export interface FingerprintCaptureResult {
  success: boolean;
  modality: 'fingerprint_sim';
  quality: number;
  protectedTemplateRef: string;
  errorReason?: 'poor_quality' | 'timeout' | 'cancelled';
  message: string;
}

export const MIN_BIOMETRIC_QUALITY = 0.65;

/**
 * Computes a SHA-256 hex digest using Web Crypto API (or deterministic fallback in non-browser tests).
 */
export async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const buffer = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback for environments without subtle crypto
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return (part1 + part2).repeat(4);
}

/**
 * Simulated fingerprint scanner capture.
 * Never captures or stores raw fingerprint images; produces a protected template hash reference.
 */
export async function simulateFingerprintCapture(options: {
  subjectSeed: string;
  simulateFailure?: 'poor_quality' | 'timeout';
  qualityOverride?: number;
}): Promise<FingerprintCaptureResult> {
  if (options.simulateFailure === 'timeout') {
    return {
      success: false,
      modality: 'fingerprint_sim',
      quality: 0,
      protectedTemplateRef: '',
      errorReason: 'timeout',
      message: 'Simulated fingerprint sensor timed out before capture completed. Retry or escalate.',
    };
  }

  const quality =
    options.simulateFailure === 'poor_quality'
      ? 0.34
      : options.qualityOverride ?? Number((0.82 + Math.random() * 0.16).toFixed(2));

  if (quality < MIN_BIOMETRIC_QUALITY) {
    return {
      success: false,
      modality: 'fingerprint_sim',
      quality,
      protectedTemplateRef: '',
      errorReason: 'poor_quality',
      message: `Capture quality (${Math.round(quality * 100)}%) is below threshold (${Math.round(
        MIN_BIOMETRIC_QUALITY * 100,
      )}%). Please retry or escalate to DNA fallback.`,
    };
  }

  const normalizedSeed = options.subjectSeed.trim().toLowerCase();
  const digest = await sha256Hex(`medbridge-fp-v1:${normalizedSeed}`);

  return {
    success: true,
    modality: 'fingerprint_sim',
    quality,
    protectedTemplateRef: `FP-SIM-${digest.slice(0, 32)}`,
    message: 'Simulated fingerprint protected template generated (no raw image retained).',
  };
}
