import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';
import { STR_PANEL_VERSION, validateStrProfile } from '../_shared/strPanels.ts';

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  try {
    const { supabaseAdmin, user, hospital } = await requireRole(req, 'hospital');
    if (!hospital) {
      return jsonResponse({ error: 'Hospital context required.' }, 403);
    }

    const body = (await req.json()) as Record<string, unknown>;
    const patientId = typeof body.patient_id === 'string' ? body.patient_id.trim() : '';
    const consentRef = typeof body.consent_ref === 'string' ? body.consent_ref.trim() : '';

    if (!patientId || consentRef.length < 3) {
      return jsonResponse({ error: 'Patient ID and explicit consent reference are required.' }, 400);
    }

    const validation = validateStrProfile(body.str_profile);
    if (!validation.valid || !validation.normalized) {
      return jsonResponse(
        { error: `Invalid synthetic STR profile: ${validation.errors.join(' ')}` },
        400,
      );
    }

    const { data: patient } = await supabaseAdmin
      .from('patients')
      .select('id, health_record_id, enrolled_by_hospital_id, consent_status')
      .eq('id', patientId)
      .single();

    if (!patient || patient.enrolled_by_hospital_id !== hospital.id) {
      return jsonResponse({ error: 'Patient not found in this hospital.' }, 404);
    }

    if (patient.consent_status !== 'active') {
      return jsonResponse({ error: 'Patient consent is revoked; DNA enrolment blocked.' }, 403);
    }

    const { data: dnaRow, error: dnaErr } = await supabaseAdmin
      .from('dna_profiles')
      .upsert(
        {
          patient_id: patient.id,
          profile_type: 'STR',
          protected_profile_ref: JSON.stringify(validation.normalized),
          panel_version: validation.normalized.panel_version || STR_PANEL_VERSION,
          consent_ref: consentRef,
          status: 'active',
        },
        { onConflict: 'patient_id' },
      )
      .select('id, patient_id, panel_version, enrolled_at')
      .single();

    if (dnaErr || !dnaRow) {
      return jsonResponse({ error: 'Failed to store synthetic DNA/STR reference.' }, 500);
    }

    await writeAuditLog(supabaseAdmin, {
      actor_id: user.id,
      actor_role: 'hospital',
      hospital_id: hospital.id,
      action: 'DNA_ENROLLED',
      target_ref: patient.health_record_id,
      outcome: 'success',
      metadata: {
        panel_version: dnaRow.panel_version,
        consent_ref: consentRef,
      },
    });

    return jsonResponse({
      dna_profile_id: dnaRow.id,
      patient_id: dnaRow.patient_id,
      panel_version: dnaRow.panel_version,
      message: 'Synthetic STR profile reference enrolled (laboratory process external/simulated).',
    });
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    return jsonResponse({ error: 'Unexpected error enrolling synthetic DNA profile.' }, 500);
  }
});
