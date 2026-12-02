import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';
import {
  compareStrProfiles,
  DNA_MATCH_THRESHOLD,
  type StrPanelProfile,
  validateStrProfile,
} from '../_shared/strPanels.ts';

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
    const action = typeof body.action === 'string' ? body.action : 'verify';

    if (action === 'verify') {
      const caseId = typeof body.case_id === 'string' ? body.case_id : undefined;
      const validation = validateStrProfile(body.str_profile);
      if (!validation.valid || !validation.normalized) {
        return jsonResponse(
          { error: `Invalid synthetic STR profile: ${validation.errors.join(' ')}` },
          400,
        );
      }

      const { data: dnaProfiles, error: queryErr } = await supabaseAdmin
        .from('dna_profiles')
        .select(
          'id, patient_id, protected_profile_ref, patients!inner(id, health_record_id, full_name, consent_status, status)',
        )
        .eq('status', 'active')
        .eq('patients.consent_status', 'active')
        .eq('patients.status', 'active');

      if (queryErr) {
        return jsonResponse({ error: 'Unable to query enrolled STR references.' }, 500);
      }

      const candidates: Array<{
        patient_id: string;
        health_record_id: string;
        full_name: string;
        matched_loci: number;
        total_loci: number;
        match_score: number;
        meets_threshold: boolean;
      }> = [];

      for (const row of dnaProfiles ?? []) {
        let refProfile: StrPanelProfile;
        try {
          refProfile = JSON.parse(row.protected_profile_ref) as StrPanelProfile;
        } catch {
          continue;
        }
        const { matchedLoci, totalLoci, score } = compareStrProfiles(
          validation.normalized,
          refProfile,
        );
        if (score >= 0.65) {
          const pat = row.patients as unknown as {
            id: string;
            health_record_id: string;
            full_name: string;
          };
          candidates.push({
            patient_id: pat.id,
            health_record_id: pat.health_record_id,
            full_name: pat.full_name,
            matched_loci: matchedLoci,
            total_loci: totalLoci,
            match_score: score,
            meets_threshold: score >= DNA_MATCH_THRESHOLD,
          });
        }
      }

      candidates.sort((a, b) => b.match_score - a.match_score);
      const top = candidates.slice(0, 3);
      const best = top[0];

      let outcome: 'confirmed_candidate' | 'low_confidence' | 'not_confirmed' = 'not_confirmed';
      let message =
        'Identity not confirmed. No STR match met threshold; this does not indicate the patient is unregistered.';

      if (best && best.meets_threshold) {
        outcome = 'confirmed_candidate';
        message =
          'Synthetic STR candidate above threshold found (simulated; laboratory process is external). Explicit human confirmation is required before linking.';
      } else if (best) {
        outcome = 'low_confidence';
        message =
          'Partial STR allele overlap below threshold. Identity not confirmed; human review required.';
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'DNA_VERIFIED',
        target_ref: caseId ?? 'standalone_dna_verify',
        outcome: outcome === 'confirmed_candidate' ? 'success' : 'not_confirmed',
        metadata: {
          result_state: outcome,
          candidate_count: top.length,
        },
      });

      return jsonResponse({
        case_id: caseId,
        outcome,
        threshold: DNA_MATCH_THRESHOLD,
        message,
        candidates: top,
      });
    }

    if (action === 'confirm_dna_match') {
      const caseId = typeof body.case_id === 'string' ? body.case_id : '';
      const patientId = typeof body.patient_id === 'string' ? body.patient_id : '';
      const matchScore = typeof body.match_score === 'number' ? body.match_score : 0;

      if (!caseId || !patientId || matchScore < DNA_MATCH_THRESHOLD) {
        return jsonResponse(
          { error: 'Explicit confirmation requires a valid case, patient, and score >= threshold.' },
          400,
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

      const { error: updErr } = await supabaseAdmin
        .from('emergency_cases')
        .update({
          patient_id: patient.id,
          status: 'resolved',
          identification_method: 'dna_str',
          resolved_at: new Date().toISOString(),
        })
        .eq('id', existingCase.id);

      if (updErr) {
        return jsonResponse({ error: 'Failed to link verified DNA match to emergency case.' }, 500);
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'DNA_MATCH_CONFIRMED',
        target_ref: existingCase.provisional_ref,
        outcome: 'success',
        metadata: {
          patient_health_record_id: patient.health_record_id,
          match_score: matchScore,
        },
      });

      return jsonResponse({
        case_id: existingCase.id,
        patient_id: patient.id,
        status: 'resolved',
        message: 'DNA fallback match confirmed and linked to emergency case.',
      });
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    return jsonResponse({ error: 'Unexpected error during synthetic DNA verification.' }, 500);
  }
});
