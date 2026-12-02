import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';

const BIOMETRIC_CONFIDENCE_THRESHOLD = 0.85;
const MIN_CAPTURE_QUALITY = 0.65;

function generateProvisionalRef(): string {
  const d = new Date();
  const stamp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
  const rand = crypto.randomUUID().slice(0, 6).toUpperCase();
  return `EMG-${stamp}-${rand}`;
}

function computeTemplateSimilarity(queryRef: string, storedRef: string): number {
  if (queryRef === storedRef) return 0.98;
  // Compare hex suffix similarity purely as a prototype simulation metric
  const qHex = queryRef.split('-').pop() ?? '';
  const sHex = storedRef.split('-').pop() ?? '';
  if (!qHex || qHex.length !== sHex.length) return 0;
  let same = 0;
  for (let i = 0; i < qHex.length; i++) {
    if (qHex[i] === sHex[i]) same++;
  }
  const ratio = same / qHex.length;
  // Require near-exact token match for high confidence; minor overlap stays low confidence / no match
  return ratio >= 0.75 ? Number((0.6 + ratio * 0.2).toFixed(2)) : 0;
}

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
    const action = typeof body.action === 'string' ? body.action : 'biometric_lookup';

    if (action === 'open_case') {
      const provisionalRef =
        typeof body.provisional_ref === 'string' && body.provisional_ref.trim().length > 0
          ? body.provisional_ref.trim()
          : generateProvisionalRef();

      const { data: created, error } = await supabaseAdmin
        .from('emergency_cases')
        .insert({
          hospital_id: hospital.id,
          provisional_ref: provisionalRef,
          status: 'open',
          identification_method: 'none',
          opened_by: user.id,
        })
        .select('*')
        .single();

      if (error || !created) {
        return jsonResponse({ error: 'Failed to open emergency case.' }, 500);
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'EMERGENCY_CASE_OPENED',
        target_ref: created.provisional_ref,
        outcome: 'success',
        metadata: { case_id: created.id },
      });

      return jsonResponse({ case: created }, 201);
    }

    if (action === 'biometric_lookup') {
      let caseId = typeof body.case_id === 'string' ? body.case_id : '';
      let provisionalRef = '';

      if (!caseId) {
        provisionalRef = generateProvisionalRef();
        const { data: newCase, error: caseErr } = await supabaseAdmin
          .from('emergency_cases')
          .insert({
            hospital_id: hospital.id,
            provisional_ref: provisionalRef,
            status: 'open',
            identification_method: 'none',
            opened_by: user.id,
          })
          .select('id, provisional_ref')
          .single();

        if (caseErr || !newCase) {
          return jsonResponse({ error: 'Unable to initialize emergency case.' }, 500);
        }
        caseId = newCase.id;
        provisionalRef = newCase.provisional_ref;
      } else {
        const { data: existingCase } = await supabaseAdmin
          .from('emergency_cases')
          .select('id, hospital_id, provisional_ref')
          .eq('id', caseId)
          .single();
        if (!existingCase || existingCase.hospital_id !== hospital.id) {
          return jsonResponse({ error: 'Emergency case not found for this hospital.' }, 404);
        }
        provisionalRef = existingCase.provisional_ref;
      }

      const modality = typeof body.modality === 'string' ? body.modality : '';
      const templateRef =
        typeof body.protected_template_ref === 'string' ? body.protected_template_ref.trim() : '';
      const quality = typeof body.quality === 'number' ? body.quality : 0;

      if (!['fingerprint_sim', 'vision_sim'].includes(modality)) {
        return jsonResponse({ error: 'Valid biometric modality is required.' }, 400);
      }

      if (!templateRef || quality < MIN_CAPTURE_QUALITY) {
        await writeAuditLog(supabaseAdmin, {
          actor_id: user.id,
          actor_role: 'hospital',
          hospital_id: hospital.id,
          action: 'BIOMETRIC_LOOKUP',
          target_ref: provisionalRef,
          outcome: 'failure',
          metadata: { modality, quality, reason: 'capture_failed_or_poor_quality' },
        });

        return jsonResponse({
          case_id: caseId,
          provisional_ref: provisionalRef,
          outcome: 'capture_failed',
          threshold: BIOMETRIC_CONFIDENCE_THRESHOLD,
          message:
            'Biometric capture failed or quality is too low. Identity not confirmed; case remains open.',
          candidates: [],
        });
      }

      const { data: profiles } = await supabaseAdmin
        .from('biometric_profiles')
        .select(
          'patient_id, modality, protected_template_ref, patients!inner(id, health_record_id, full_name, consent_status, status)',
        )
        .eq('modality', modality)
        .eq('status', 'active')
        .eq('patients.consent_status', 'active')
        .eq('patients.status', 'active');

      const scored: Array<{
        patient_id: string;
        health_record_id: string;
        full_name: string;
        modality: 'fingerprint_sim' | 'vision_sim';
        confidence: number;
        meets_threshold: boolean;
      }> = [];

      for (const row of profiles ?? []) {
        const pat = row.patients as unknown as {
          id: string;
          health_record_id: string;
          full_name: string;
        };
        const confidence = computeTemplateSimilarity(templateRef, row.protected_template_ref);
        if (confidence >= 0.6) {
          scored.push({
            patient_id: pat.id,
            health_record_id: pat.health_record_id,
            full_name: pat.full_name,
            modality: row.modality as 'fingerprint_sim' | 'vision_sim',
            confidence,
            meets_threshold: confidence >= BIOMETRIC_CONFIDENCE_THRESHOLD,
          });
        }
      }

      scored.sort((a, b) => b.confidence - a.confidence);
      const top = scored.slice(0, 3);
      const best = top[0];

      let outcome: 'confirmed_candidate' | 'low_confidence' | 'not_confirmed' = 'not_confirmed';
      let message =
        'Identity not confirmed. This does not mean the patient is unregistered. Emergency case remains open; escalate to DNA fallback if appropriate.';

      if (best && best.meets_threshold) {
        outcome = 'confirmed_candidate';
        message =
          'Candidate above confidence threshold found. Human verification and explicit confirmation are required before linking or viewing the record.';
      } else if (best) {
        outcome = 'low_confidence';
        message =
          'Low-confidence candidate only (below threshold). Identity not confirmed; do not rely on unconfirmed match.';
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'BIOMETRIC_LOOKUP',
        target_ref: provisionalRef,
        outcome: outcome === 'confirmed_candidate' ? 'success' : 'not_confirmed',
        metadata: {
          modality,
          quality,
          result_state: outcome,
          candidate_count: top.length,
        },
      });

      return jsonResponse({
        case_id: caseId,
        provisional_ref: provisionalRef,
        outcome,
        threshold: BIOMETRIC_CONFIDENCE_THRESHOLD,
        message,
        candidates: top,
      });
    }

    if (action === 'confirm_match') {
      const caseId = typeof body.case_id === 'string' ? body.case_id : '';
      const patientId = typeof body.patient_id === 'string' ? body.patient_id : '';
      const modality = typeof body.modality === 'string' ? body.modality : 'fingerprint_sim';
      const confidence = typeof body.confidence === 'number' ? body.confidence : 0;
      const isRealChannel = [
        'face_arcface',
        'fingerprint_webauthn',
        'face_plus_webauthn',
      ].includes(modality);
      const minRequiredConfidence = isRealChannel ? 0.65 : BIOMETRIC_CONFIDENCE_THRESHOLD;

      if (!caseId || !patientId || confidence < minRequiredConfidence) {
        return jsonResponse(
          { error: 'Explicit confirmation requires a valid case, patient, and confidence >= threshold.' },
          400,
          req,
        );
      }

      const { data: existingCase } = await supabaseAdmin
        .from('emergency_cases')
        .select('id, hospital_id, provisional_ref')
        .eq('id', caseId)
        .single();

      if (!existingCase || existingCase.hospital_id !== hospital.id) {
        return jsonResponse({ error: 'Emergency case not found for this hospital.' }, 404);
      }

      const { data: patient } = await supabaseAdmin
        .from('patients')
        .select('id, health_record_id, consent_status')
        .eq('id', patientId)
        .single();

      if (!patient || patient.consent_status !== 'active') {
        return jsonResponse({ error: 'Patient record unavailable or consent revoked.' }, 403);
      }

      const method =
        modality === 'vision_sim' ||
        modality === 'face_arcface' ||
        modality === 'face_plus_webauthn'
          ? 'biometric_vision'
          : 'biometric_fingerprint';

      const { error: updErr } = await supabaseAdmin
        .from('emergency_cases')
        .update({
          patient_id: patient.id,
          status: 'resolved',
          identification_method: method,
          resolved_at: new Date().toISOString(),
        })
        .eq('id', existingCase.id);

      if (updErr) {
        return jsonResponse({ error: 'Failed to confirm and link patient record.' }, 500, req);
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'MATCH_CONFIRMED',
        target_ref: existingCase.provisional_ref,
        outcome: 'success',
        metadata: {
          patient_health_record_id: patient.health_record_id,
          identification_method: method,
          biometric_channel: modality,
          confidence,
        },
      });

      return jsonResponse({
        case_id: existingCase.id,
        patient_id: patient.id,
        health_record_id: patient.health_record_id,
        status: 'resolved',
      });
    }

    if (action === 'mark_unresolved') {
      const caseId = typeof body.case_id === 'string' ? body.case_id : '';
      if (!caseId) {
        return jsonResponse({ error: 'Case ID is required.' }, 400);
      }

      const { data: existingCase } = await supabaseAdmin
        .from('emergency_cases')
        .select('id, hospital_id, provisional_ref')
        .eq('id', caseId)
        .single();

      if (!existingCase || existingCase.hospital_id !== hospital.id) {
        return jsonResponse({ error: 'Emergency case not found for this hospital.' }, 404);
      }

      await supabaseAdmin
        .from('emergency_cases')
        .update({ status: 'unresolved' })
        .eq('id', existingCase.id);

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'CASE_KEPT_UNRESOLVED',
        target_ref: existingCase.provisional_ref,
        outcome: 'not_confirmed',
        metadata: { reason: 'identity_not_confirmed_care_continues_in_parallel' },
      });

      return jsonResponse({ case_id: existingCase.id, status: 'unresolved' });
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    return jsonResponse({ error: 'Unexpected error during patient identification.' }, 500);
  }
});
