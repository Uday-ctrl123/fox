import { verifyRegistrationResponse } from 'npm:@simplewebauthn/server@13.1.1';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';
import {
  bytesToBase64Url,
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
    const healthRecordId =
      typeof body.health_record_id === 'string' ? body.health_record_id.trim().toUpperCase() : '';
    const challenge = typeof body.challenge === 'string' ? body.challenge.trim() : '';
    const deviceLabel =
      typeof body.device_label === 'string' && body.device_label.trim()
        ? body.device_label.trim().slice(0, 80)
        : 'Platform Authenticator (Windows Hello / Touch ID)';
    const attestationResponse = body.response;

    if (!healthRecordId || !challenge || !attestationResponse || typeof attestationResponse !== 'object') {
      return jsonResponse({ error: 'Missing WebAuthn registration verification payload.' }, 400, req);
    }

    const { data: patient } = await supabaseAdmin
      .from('patients')
      .select('id, health_record_id, enrolled_by_hospital_id, consent_status')
      .eq('health_record_id', healthRecordId)
      .single();

    if (!patient || patient.enrolled_by_hospital_id !== hospital.id || patient.consent_status !== 'active') {
      return jsonResponse({ error: 'Permitted active patient record not found.' }, 403, req);
    }

    const { data: challengeRow } = await supabaseAdmin
      .from('webauthn_challenges')
      .select('id, subject_ref, challenge, type, expires_at, used')
      .eq('challenge', challenge)
      .eq('subject_ref', healthRecordId)
      .eq('type', 'register')
      .maybeSingle();

    if (!challengeRow || challengeRow.used || isChallengeExpired(challengeRow.expires_at)) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'WEBAUTHN_REGISTER_REJECTED',
        target_ref: healthRecordId,
        outcome: 'rejected',
        metadata: { reason: 'expired_or_reused_challenge' },
      });
      return jsonResponse({ error: 'Registration challenge is invalid, used, or expired.' }, 400, req);
    }

    // Mark single-use challenge as consumed immediately
    await supabaseAdmin
      .from('webauthn_challenges')
      .update({ used: true })
      .eq('id', challengeRow.id);

    const { rpID, expectedOrigins } = getWebAuthnConfig();

    const verification = await verifyRegistrationResponse({
      response: attestationResponse as Parameters<typeof verifyRegistrationResponse>[0]['response'],
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'WEBAUTHN_REGISTER_FAILED',
        target_ref: healthRecordId,
        outcome: 'failure',
      });
      return jsonResponse({ error: 'Platform fingerprint verification failed.' }, 400, req);
    }

    const { credential } = verification.registrationInfo;
    const publicKeyB64 = bytesToBase64Url(credential.publicKey);
    const transports = Array.isArray(credential.transports) && credential.transports.length > 0
      ? credential.transports
      : ['internal'];

    const { error: credErr } = await supabaseAdmin.from('webauthn_credentials').insert({
      subject_ref: patient.health_record_id,
      credential_id: credential.id,
      public_key: publicKeyB64,
      sign_count: credential.counter,
      transports,
      device_label: deviceLabel,
    });

    if (credErr) {
      return jsonResponse({ error: 'Failed to store WebAuthn credential.' }, 500, req);
    }

    await writeAuditLog(supabaseAdmin, {
      actor_id: user.id,
      actor_role: 'hospital',
      hospital_id: hospital.id,
      action: 'WEBAUTHN_FINGERPRINT_ENROLLED',
      target_ref: patient.health_record_id,
      outcome: 'success',
      metadata: { device_label: deviceLabel, transports },
    });

    return jsonResponse(
      {
        ok: true,
        verified: true,
        health_record_id: patient.health_record_id,
        credential_id: credential.id,
      },
      201,
      req,
    );
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Fingerprint registration verification failed.' },
      400,
      req,
    );
  }
});
