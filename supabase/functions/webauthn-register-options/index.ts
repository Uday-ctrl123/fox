import { generateRegistrationOptions } from 'npm:@simplewebauthn/server@13.1.1';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';
import { CHALLENGE_TTL_MS, getWebAuthnConfig, utf8ToBytes } from '../_shared/webauthnConfig.ts';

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

    if (!healthRecordId) {
      return jsonResponse({ error: 'health_record_id is required.' }, 400, req);
    }

    const { data: patient } = await supabaseAdmin
      .from('patients')
      .select('id, health_record_id, full_name, enrolled_by_hospital_id, consent_status')
      .eq('health_record_id', healthRecordId)
      .single();

    if (!patient || patient.enrolled_by_hospital_id !== hospital.id) {
      return jsonResponse({ error: 'Patient record not found for this hospital.' }, 404, req);
    }

    if (patient.consent_status !== 'active') {
      return jsonResponse({ error: 'Patient consent is revoked; biometric registration blocked.' }, 403, req);
    }

    const { data: existingCreds } = await supabaseAdmin
      .from('webauthn_credentials')
      .select('credential_id, transports')
      .eq('subject_ref', patient.health_record_id)
      .is('revoked_at', null);

    const { rpName, rpID } = getWebAuthnConfig();

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userID: utf8ToBytes(patient.health_record_id),
      userName: patient.health_record_id,
      userDisplayName: patient.full_name,
      attestationType: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'required',
        requireResidentKey: true,
      },
      excludeCredentials: (existingCreds ?? []).map((c) => ({
        id: c.credential_id,
        transports: Array.isArray(c.transports) ? c.transports : ['internal'],
      })),
    });

    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
    const { error: chErr } = await supabaseAdmin.from('webauthn_challenges').insert({
      subject_ref: patient.health_record_id,
      challenge: options.challenge,
      type: 'register',
      expires_at: expiresAt,
      used: false,
    });

    if (chErr) {
      return jsonResponse({ error: 'Unable to issue WebAuthn registration challenge.' }, 500, req);
    }

    await writeAuditLog(supabaseAdmin, {
      actor_id: user.id,
      actor_role: 'hospital',
      hospital_id: hospital.id,
      action: 'WEBAUTHN_REGISTER_OPTIONS_ISSUED',
      target_ref: patient.health_record_id,
      outcome: 'success',
    });

    return jsonResponse({ options, expires_at: expiresAt }, 200, req);
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    return jsonResponse({ error: 'Failed to prepare fingerprint registration options.' }, 500, req);
  }
});
