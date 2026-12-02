import { hospitalSupabase, invokeEdgeFunction } from './supabase';
import type { ConfidenceBand } from './biometrics';

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function utf8ToBase64Url(value: string): string {
  return bytesToBase64Url(new TextEncoder().encode(value));
}

export function base64UrlToUtf8(base64url: string): string {
  return new TextDecoder().decode(base64UrlToBytes(base64url));
}

export function isChallengeExpired(expiresAtIso: string, nowMs = Date.now()): boolean {
  const exp = new Date(expiresAtIso).getTime();
  return Number.isNaN(exp) || exp <= nowMs;
}

export interface PlatformCapabilityCheck {
  supported: boolean;
  reason?: string;
}

export async function isPlatformFingerprintAvailable(): Promise<PlatformCapabilityCheck> {
  if (typeof window === 'undefined') {
    return { supported: false, reason: 'WebAuthn requires a browser environment.' };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: 'Fingerprint WebAuthn requires HTTPS in production or http://localhost in development.',
    };
  }
  if (typeof window.PublicKeyCredential === 'undefined' || !navigator.credentials) {
    return {
      supported: false,
      reason: 'This browser does not support WebAuthn platform authenticators.',
    };
  }

  try {
    const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    if (!available) {
      return {
        supported: false,
        reason: 'No built-in fingerprint / Windows Hello / Touch ID platform authenticator was detected.',
      };
    }
    return { supported: true };
  } catch {
    return {
      supported: false,
      reason: 'Unable to query built-in platform authenticator availability.',
    };
  }
}

export function mapWebAuthnError(err: unknown): {
  errorReason: 'permission_denied' | 'cancelled' | 'no_device' | 'insecure_context' | 'timeout' | 'failed';
  message: string;
} {
  if (err instanceof Error) {
    if (err.name === 'NotAllowedError') {
      return {
        errorReason: 'cancelled',
        message:
          'Fingerprint prompt was cancelled, timed out, or denied. Retry or continue care in parallel.',
      };
    }
    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      return {
        errorReason: 'timeout',
        message: 'Platform fingerprint prompt timed out before completion.',
      };
    }
    if (err.name === 'SecurityError') {
      return {
        errorReason: 'insecure_context',
        message:
          'WebAuthn origin/RP ID mismatch or insecure context. Ensure HTTPS (or http://localhost) and matching WEBAUTHN_RP_ID.',
      };
    }
    if (err.name === 'NotSupportedError' || err.name === 'InvalidStateError') {
      return {
        errorReason: 'no_device',
        message:
          err.name === 'InvalidStateError'
            ? 'This device already has an active credential registered for this Health Record ID.'
            : 'No compatible platform fingerprint sensor is available.',
      };
    }
    return { errorReason: 'failed', message: err.message };
  }
  return { errorReason: 'failed', message: 'Platform fingerprint verification failed.' };
}

interface ServerCreationOptions {
  challenge: string;
  rp: { name: string; id?: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: Array<{ alg: number; type: 'public-key' }>;
  timeout?: number;
  excludeCredentials?: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

interface ServerRequestOptions {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
  userVerification?: UserVerificationRequirement;
}

export async function registerPlatformFingerprint(healthRecordId: string): Promise<{
  ok: boolean;
  credentialId: string;
}> {
  const cap = await isPlatformFingerprintAvailable();
  if (!cap.supported) {
    throw new Error(cap.reason || 'Platform fingerprint sensor unavailable.');
  }

  const { options } = await invokeEdgeFunction<{ options: ServerCreationOptions }>(
    hospitalSupabase,
    'webauthn-register-options',
    { health_record_id: healthRecordId },
  );

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToBytes(options.challenge) as BufferSource,
    rp: options.rp,
    user: {
      id: base64UrlToBytes(options.user.id) as BufferSource,
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams,
    timeout: options.timeout ?? 60000,
    attestation: options.attestation ?? 'none',
    authenticatorSelection: options.authenticatorSelection ?? {
      authenticatorAttachment: 'platform',
      userVerification: 'required',
      residentKey: 'required',
    },
    excludeCredentials: (options.excludeCredentials ?? []).map((c) => ({
      id: base64UrlToBytes(c.id) as BufferSource,
      type: 'public-key',
      transports: c.transports,
    })),
  };

  let created: Credential | null;
  try {
    created = await navigator.credentials.create({ publicKey });
  } catch (err) {
    throw new Error(mapWebAuthnError(err).message);
  }

  if (!created || !(created instanceof PublicKeyCredential)) {
    throw new Error('No fingerprint credential was returned by the browser.');
  }

  const attResp = created.response as AuthenticatorAttestationResponse & {
    getTransports?: () => string[];
  };

  const verifyPayload = {
    health_record_id: healthRecordId,
    challenge: options.challenge,
    device_label: navigator.userAgent.includes('Windows')
      ? 'Windows Hello Platform Sensor'
      : 'Platform Touch ID / Biometric',
    response: {
      id: created.id,
      rawId: bytesToBase64Url(new Uint8Array(created.rawId)),
      type: created.type,
      authenticatorAttachment: created.authenticatorAttachment ?? 'platform',
      clientExtensionResults: created.getClientExtensionResults?.() ?? {},
      response: {
        clientDataJSON: bytesToBase64Url(new Uint8Array(attResp.clientDataJSON)),
        attestationObject: bytesToBase64Url(new Uint8Array(attResp.attestationObject)),
        transports: attResp.getTransports ? attResp.getTransports() : ['internal'],
      },
    },
  };

  const verified = await invokeEdgeFunction<{ ok: boolean; credential_id: string }>(
    hospitalSupabase,
    'webauthn-register-verify',
    verifyPayload,
  );

  return { ok: verified.ok, credentialId: verified.credential_id };
}

export interface WebAuthnAuthCandidate {
  patient_id: string;
  health_record_id: string;
  full_name: string;
  band: ConfidenceBand;
  confidence: number;
  meets_threshold: boolean;
  modality: 'fingerprint_webauthn';
}

export interface WebAuthnAuthResult {
  ok: boolean;
  verified: boolean;
  confidence_band: ConfidenceBand;
  candidates: WebAuthnAuthCandidate[];
  reason: string;
}

export async function authenticatePlatformFingerprint(
  candidateHealthRecordId?: string,
): Promise<WebAuthnAuthResult> {
  const cap = await isPlatformFingerprintAvailable();
  if (!cap.supported) {
    throw new Error(cap.reason || 'Platform fingerprint sensor unavailable.');
  }

  const { options } = await invokeEdgeFunction<{ options: ServerRequestOptions }>(
    hospitalSupabase,
    'webauthn-auth-options',
    candidateHealthRecordId ? { health_record_id: candidateHealthRecordId } : {},
  );

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToBytes(options.challenge) as BufferSource,
    timeout: options.timeout ?? 60000,
    rpId: options.rpId,
    userVerification: options.userVerification ?? 'required',
    allowCredentials: options.allowCredentials?.map((c) => ({
      id: base64UrlToBytes(c.id) as BufferSource,
      type: 'public-key',
      transports: c.transports,
    })),
  };

  let assertion: Credential | null;
  try {
    assertion = await navigator.credentials.get({ publicKey });
  } catch (err) {
    throw new Error(mapWebAuthnError(err).message);
  }

  if (!assertion || !(assertion instanceof PublicKeyCredential)) {
    throw new Error('No fingerprint assertion was returned.');
  }

  const authResp = assertion.response as AuthenticatorAssertionResponse;

  return invokeEdgeFunction<WebAuthnAuthResult>(hospitalSupabase, 'webauthn-auth-verify', {
    challenge: options.challenge,
    response: {
      id: assertion.id,
      rawId: bytesToBase64Url(new Uint8Array(assertion.rawId)),
      type: assertion.type,
      authenticatorAttachment: assertion.authenticatorAttachment ?? 'platform',
      clientExtensionResults: assertion.getClientExtensionResults?.() ?? {},
      response: {
        clientDataJSON: bytesToBase64Url(new Uint8Array(authResp.clientDataJSON)),
        authenticatorData: bytesToBase64Url(new Uint8Array(authResp.authenticatorData)),
        signature: bytesToBase64Url(new Uint8Array(authResp.signature)),
        userHandle: authResp.userHandle
          ? bytesToBase64Url(new Uint8Array(authResp.userHandle))
          : null,
      },
    },
  });
}
