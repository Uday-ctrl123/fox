import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';
import { enforceRateLimit } from '../_shared/rateLimit.ts';
import {
  FaceServiceUnavailableError,
  callFaceService,
  distanceToConfidenceBand,
  getFaceServiceConfig,
  validateJpegFrames,
} from '../_shared/faceClient.ts';

interface ServiceIdentifyMatch {
  ref: string;
  distance: number;
}

interface ServiceIdentifyResponse {
  is_real: boolean;
  antispoof_score: number;
  matches: ServiceIdentifyMatch[];
}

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

    const rate = await enforceRateLimit(supabaseAdmin, user.id, 'identify');
    if (!rate.allowed) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'FACE_IDENTIFY_RATE_LIMITED',
        target_ref: 'face_identify',
        outcome: 'rejected',
        metadata: { retry_after_seconds: rate.retryAfterSeconds },
      });
      return jsonResponse(
        {
          ok: false,
          verified: false,
          confidence_band: 'low',
          candidates: [],
          reason: `Rate limit reached. Try again in ${Math.ceil(
            (rate.retryAfterSeconds ?? 600) / 60,
          )} minute(s). Emergency care continues uninterrupted.`,
          error: 'Rate limit reached.',
        },
        429,
        req,
      );
    }

    const body = (await req.json()) as Record<string, unknown>;
    const frameCheck = validateJpegFrames(body.frames);
    if (!frameCheck.valid) {
      return jsonResponse({ error: frameCheck.error }, 400, req);
    }

    const { data: templateRows, error: tmplErr } = await supabaseAdmin
      .from('face_templates')
      .select(
        'subject_ref, embedding, patients!inner(id, health_record_id, full_name, consent_status, status)',
      )
      .is('revoked_at', null)
      .eq('patients.consent_status', 'active')
      .eq('patients.status', 'active');

    if (tmplErr) {
      return jsonResponse({ error: 'Unable to load face templates.' }, 500, req);
    }

    if (!templateRows || templateRows.length === 0) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'FACE_IDENTIFY',
        target_ref: '1_to_n_search',
        outcome: 'not_confirmed',
        metadata: { reason: 'no_active_face_templates' },
      });
      return jsonResponse(
        {
          ok: true,
          verified: false,
          confidence_band: 'low',
          candidates: [],
          reason: 'Identity not confirmed. Case remains open/unresolved.',
        },
        200,
        req,
      );
    }

    const candidatePayload = templateRows.map((row) => ({
      ref: row.subject_ref,
      embedding: row.embedding,
    }));

    // Use the final stabilized frame from the 3-frame burst
    const probeFrame = frameCheck.frames[frameCheck.frames.length - 1];
    const svcRes = await callFaceService<ServiceIdentifyResponse>('/identify', {
      image_base64: probeFrame,
      candidates: candidatePayload,
    });

    if (!svcRes.is_real) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'FACE_IDENTIFY_SPOOF_REJECTED',
        target_ref: '1_to_n_search',
        outcome: 'rejected',
        metadata: { antispoof_score: svcRes.antispoof_score },
      });
      return jsonResponse(
        {
          ok: false,
          verified: false,
          confidence_band: 'low',
          candidates: [],
          reason: 'Spoof attempt detected by anti-spoofing check. Identity not confirmed.',
        },
        422,
        req,
      );
    }

    const { threshold } = getFaceServiceConfig();
    const patientMap = new Map<
      string,
      { id: string; health_record_id: string; full_name: string }
    >();
    for (const row of templateRows) {
      const pat = row.patients as unknown as {
        id: string;
        health_record_id: string;
        full_name: string;
      };
      patientMap.set(row.subject_ref, pat);
    }

    // Check which matched candidates also have an active platform fingerprint credential
    const matchedRefs = (svcRes.matches ?? []).slice(0, 3).map((m) => m.ref);
    const { data: fpRows } = matchedRefs.length
      ? await supabaseAdmin
          .from('webauthn_credentials')
          .select('subject_ref')
          .in('subject_ref', matchedRefs)
          .is('revoked_at', null)
      : { data: [] };
    const fpSet = new Set((fpRows ?? []).map((r) => r.subject_ref));

    const candidates = (svcRes.matches ?? [])
      .slice(0, 3)
      .map((match) => {
        const pat = patientMap.get(match.ref);
        if (!pat) return null;
        const band = distanceToConfidenceBand(match.distance, threshold);
        const meetsThreshold = match.distance <= threshold;
        // Convert cosine distance to an intuitive [0, 1] similarity score for existing candidate cards
        const confidence = Number(Math.max(0, Math.min(1, 1 - match.distance / 2)).toFixed(2));
        return {
          patient_id: pat.id,
          health_record_id: pat.health_record_id,
          full_name: pat.full_name,
          band,
          confidence,
          meets_threshold: meetsThreshold,
          modality: 'face_arcface' as const,
          has_fingerprint: fpSet.has(pat.health_record_id),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null && item.meets_threshold);

    const verified = candidates.length > 0;
    const topBand = candidates[0]?.band ?? 'low';

    await writeAuditLog(supabaseAdmin, {
      actor_id: user.id,
      actor_role: 'hospital',
      hospital_id: hospital.id,
      action: 'FACE_IDENTIFY',
      target_ref: candidates[0]?.health_record_id ?? '1_to_n_search',
      outcome: verified ? 'success' : 'not_confirmed',
      metadata: {
        candidate_count: candidates.length,
        top_band: topBand,
      },
    });

    return jsonResponse(
      {
        ok: true,
        verified,
        confidence_band: topBand,
        candidates,
        reason: verified
          ? 'Face candidate(s) within ArcFace threshold. Human confirmation required before unlocking record.'
          : 'Identity not confirmed. No enrolled face matched within threshold; case remains open.',
      },
      200,
      req,
    );
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    if (err instanceof FaceServiceUnavailableError) {
      return jsonResponse(
        {
          ok: false,
          verified: false,
          confidence_band: 'low',
          candidates: [],
          reason: err.message,
          error: err.message,
        },
        err.status,
        req,
      );
    }
    return jsonResponse({ error: 'Unexpected error during face identification.' }, 500, req);
  }
});
