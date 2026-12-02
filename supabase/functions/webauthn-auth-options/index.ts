import { generateAuthenticationOptions } from 'npm:@simplewebauthn/server@13.1.1';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';
import { enforceRateLimit } from '../_shared/rateLimit.ts';
import { CHALLENGE_TTL_MS, getWebAuthnConfig } from '../_shared/webauthnConfig.ts';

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

    const rate = await enforceRateLimit(supabaseAdmin, user.id, 'verify');
    if (!rate.allowed) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'WEBAUTHN_RATE_LIMITED',
        target_ref: 'webauthn_auth_options',
        outcome: 'rejected',
        metadata: { retry_after_seconds: rate.retryAfterSeconds },
      });
      return jsonResponse(
        {
          error: `Too many verification attempts. Try again in ${Math.ceil(
            (rate.retryAfterSeconds ?? 600) / 60,
          )} minute(s). Emergency care continues uninterrupted.`,
        },
        429,
        req,
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const candidateHealthRecordId =
      typeof body.health_record_id === 'string' && body.health_record_id.trim()
        ? body.health_record_id.trim().toUpperCase()
        : null;

    let allowCredentials: Array<{ id: string; transports?: string[] }> | undefined = undefined;
    if (candidateHealthRecordId) {
      const { data: creds } = await supabaseAdmin
        .from('webauthn_credentials')
        .select('credential_id, transports')
        .eq('subject_ref', candidateHealthRecordId)
        .is('revoked_at', null);

      if (!creds || creds.length === 0) {
        return jsonResponse(
          { error: 'No active platform fingerprint credential is enrolled for that candidate.' },
          404,
          req,
        );
      }
      allowCredentials = creds.map((c) => ({
        id: c.credential_id,
        transports: Array.isArray(c.transports) ? c.transports : ['internal'],
      }));
    }

    const { rpID } = getWebAuthnConfig();
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      allowCredentials,
    });

    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
    const { error: chErr } = await supabaseAdmin.from('webauthn_challenges').insert({
      subject_ref: candidateHealthRecordId ?? 'DISCOVERABLE',
      challenge: options.challenge,
      type: 'authenticate',
      expires_at: expiresAt,
      used: false,
    });

    if (chErr) {
      return jsonResponse({ error: 'Unable to issue WebAuthn authentication challenge.' }, 500, req);
    }

    await writeAuditLog(supabaseAdmin, {
      actor_id: user.id,
      actor_role: 'hospital',
      hospital_id: hospital.id,
      action: 'WEBAUTHN_AUTH_OPTIONS_ISSUED',
      target_ref: candidateHealthRecordId ?? 'DISCOVERABLE',
      outcome: 'success',
      metadata: { mode: candidateHealthRecordId ? '1_to_1_confirm' : 'discoverable' },
    });

    return jsonResponse({ options, expires_at: expiresAt }, 200, req);
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    return jsonResponse({ error: 'Failed to initialize fingerprint verification options.' }, 500, req);
  }
});
