import { verifyAuthenticationResponse } from 'npm:@simplewebauthn/server@13.1.1';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';
import {
  base64UrlToBytes,
  bytesToUtf8,
  getWebAuthnConfig,
  isChallengeExpired,
} from '../_shared/webauthnConfig.ts';

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, req);
  }

  try {
    const { supabaseAdmin, user, hospital } = await requireRole(req, 'hospital');
    if (!hospital) {
      return jsonResponse({ error: 'Hospital context required.' }, 403, req);
    }

    const body = (await req.json()) as Record<string, unknown>;
    const challenge = typeof body.challenge === 'string' ? body.challenge.trim() : '';
    const assertionResponse = body.response as
      | {
          id?: string;
          response?: { userHandle?: string | null };
        }
      | undefined;

    if (!challenge || !assertionResponse || typeof assertionResponse.id !== 'string') {
      return jsonResponse({ error: 'Missing WebAuthn assertion payload.' }, 400, req);
    }

    const { data: challengeRow } = await supabaseAdmin
      .from('webauthn_challenges')
      .select('id, subject_ref, challenge, type, expires_at, used')
      .eq('challenge', challenge)
      .eq('type', 'authenticate')
      .maybeSingle();

    if (!challengeRow || challengeRow.used || isChallengeExpired(challengeRow.expires_at)) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'WEBAUTHN_AUTH_REJECTED',
        target_ref: 'challenge_check',
        outcome: 'rejected',
        metadata: { reason: 'expired_or_reused_challenge' },
      });
      return jsonResponse({ error: 'Authentication challenge is invalid, used, or expired.' }, 400, req);
    }

    await supabaseAdmin
      .from('webauthn_challenges')
      .update({ used: true })
      .eq('id', challengeRow.id);

    const { data: credRow } = await supabaseAdmin
      .from('webauthn_credentials')
      .select('id, subject_ref, credential_id, public_key, sign_count, transports, revoked_at')
      .eq('credential_id', assertionResponse.id)
      .maybeSingle();

    if (!credRow) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'WEBAUTHN_AUTH_NOT_CONFIRMED',
        target_ref: 'unknown_credential',
        outcome: 'not_confirmed',
      });
      return jsonResponse({
        ok: true,
        verified: false,
        confidence_band: 'low',
        candidates: [],
        reason: 'Identity not confirmed. Credential is not registered in Med-Bridge.',
      }, 200, req);
    }

    if (credRow.revoked_at) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'WEBAUTHN_REVOKED_CREDENTIAL_REJECTED',
        target_ref: credRow.subject_ref,
        outcome: 'rejected',
      });
      return jsonResponse({ error: 'This biometric credential has been revoked.' }, 403, req);
    }

    // If 1:1 candidate-bound challenge was issued, verify subject matches
    if (
      challengeRow.subject_ref !== 'DISCOVERABLE' &&
      challengeRow.subject_ref !== credRow.subject_ref
    ) {
      return jsonResponse({ error: 'Presented credential does not match expected candidate.' }, 403, req);
    }

    // Decode userHandle if supplied by platform authenticator
    const rawUserHandle = assertionResponse.response?.userHandle;
    if (typeof rawUserHandle === 'string' && rawUserHandle.length > 0) {
      const decodedSubject = bytesToUtf8(base64UrlToBytes(rawUserHandle));
      if (decodedSubject && decodedSubject !== credRow.subject_ref) {
        return jsonResponse({ error: 'Credential userHandle mismatch.' }, 403, req);
      }
    }

    const { rpID, expectedOrigins } = getWebAuthnConfig();
    const verification = await verifyAuthenticationResponse({
      response: assertionResponse as Parameters<typeof verifyAuthenticationResponse>[0]['response'],
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: credRow.credential_id,
        publicKey: base64UrlToBytes(credRow.public_key),
        counter: Number(credRow.sign_count),
        transports: Array.isArray(credRow.transports) ? credRow.transports : ['internal'],
      },
    });

    if (!verification.verified || !verification.authenticationInfo) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'WEBAUTHN_AUTH_FAILED',
        target_ref: credRow.subject_ref,
        outcome: 'failure',
      });
      return jsonResponse({ error: 'Fingerprint signature verification failed.' }, 401, req);
    }

    const prevCounter = Number(credRow.sign_count);
    const newCounter = verification.authenticationInfo.newCounter;

    // Reject counter regression when authenticator maintains a non-zero monotonic counter
    if (prevCounter > 0 && newCounter <= prevCounter) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'WEBAUTHN_COUNTER_REGRESSION_REJECTED',
        target_ref: credRow.subject_ref,
        outcome: 'rejected',
      });
      return jsonResponse({ error: 'Authenticator counter regression detected; verification rejected.' }, 403, req);
    }

    await supabaseAdmin
      .from('webauthn_credentials')
      .update({
        sign_count: newCounter,
        last_used_at: new Date().toISOString(),
      })
      .eq('id', credRow.id);

    const { data: patient } = await supabaseAdmin
      .from('patients')
      .select('id, health_record_id, full_name, consent_status, status')
      .eq('health_record_id', credRow.subject_ref)
      .single();

    if (!patient || patient.consent_status !== 'active' || patient.status !== 'active') {
      return jsonResponse({
        ok: true,
        verified: false,
        confidence_band: 'low',
        candidates: [],
        reason: 'Identity not confirmed. Patient consent is inactive.',
      }, 200, req);
    }

    await writeAuditLog(supabaseAdmin, {
      actor_id: user.id,
      actor_role: 'hospital',
      hospital_id: hospital.id,
      action: 'WEBAUTHN_FINGERPRINT_VERIFIED',
      target_ref: patient.health_record_id,
      outcome: 'success',
      metadata: { mode: challengeRow.subject_ref === 'DISCOVERABLE' ? 'discoverable' : '1_to_1_confirm' },
    });

    return jsonResponse(
      {
        ok: true,
        verified: true,
        confidence_band: 'high',
        candidates: [
          {
            patient_id: patient.id,
            health_record_id: patient.health_record_id,
            full_name: patient.full_name,
            band: 'high',
            confidence: 0.96,
            meets_threshold: true,
            modality: 'fingerprint_webauthn',
          },
        ],
        reason: 'Platform fingerprint verified. Human confirmation required before unlocking record.',
      },
      200,
      req,
    );
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Fingerprint verification failed.' },
      400,
      req,
    );
  }
});
