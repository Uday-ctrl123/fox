export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export function getWebAuthnConfig() {
  const rpID = (Deno.env.get('WEBAUTHN_RP_ID') ?? 'localhost').trim();
  const rawOrigins = Deno.env.get('WEBAUTHN_ORIGINS') ?? 'http://localhost:5173';
  const expectedOrigins = rawOrigins
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0);

  return {
    rpName: 'Med-Bridge Emergency Prototype',
    rpID,
    expectedOrigins: expectedOrigins.length > 0 ? expectedOrigins : ['http://localhost:5173'],
  };
}

export function isChallengeExpired(expiresAtIso: string, nowMs = Date.now()): boolean {
  const exp = new Date(expiresAtIso).getTime();
  return Number.isNaN(exp) || exp <= nowMs;
}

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

export function utf8ToBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}
