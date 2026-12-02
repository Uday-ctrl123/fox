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

interface ServiceVerifyResponse {
  is_real: boolean;
  antispoof_score: number;
  distance: number;
  verified: boolean;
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

    const rate = await enforceRateLimit(supabaseAdmin, user.id, 'verify');
    if (!rate.allowed) {
      return jsonResponse(
        {
          ok: false,
          verified: false,
          confidence_band: 'low',
          candidates: [],
          reason: 'Verification rate limit reached. Try again later; emergency care continues.',
          error: 'Rate limit reached.',
        },
        429,
        req,
      );
    }

    const body = (await req.json()) as Record<string, unknown>;
    const healthRecordId =
      typeof body.health_record_id === 'string' ? body.health_record_id.trim().toUpperCase() : '';
    if (!healthRecordId) {
      return jsonResponse({ error: 'health_record_id is required.' }, 400, req);
    }

    const frameCheck = validateJpegFrames(body.frames);
    if (!frameCheck.valid) {
      return jsonResponse({ error: frameCheck.error }, 400, req);
    }

    const { data: templateRow } = await supabaseAdmin
      .from('face_templates')
      .select('subject_ref, embedding, patients!inner(id, health_record_id, consent_status, status)')
      .eq('subject_ref', healthRecordId)
      .is('revoked_at', null)
      .eq('patients.consent_status', 'active')
      .eq('patients.status', 'active')
      .maybeSingle();

    if (!templateRow) {
      return jsonResponse(
        {
          ok: true,
          verified: false,
          confidence_band: 'low',
          candidates: [],
          reason: 'Identity not confirmed.',
        },
        200,
        req,
      );
    }

    const probeFrame = frameCheck.frames[frameCheck.frames.length - 1];
    const svcRes = await callFaceService<ServiceVerifyResponse>('/verify', {
      image_base64: probeFrame,
      reference_embedding: templateRow.embedding,
    });

    if (!svcRes.is_real) {
      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'FACE_VERIFY_SPOOF_REJECTED',
        target_ref: healthRecordId,
        outcome: 'rejected',
      });
      return jsonResponse(
        {
          ok: false,
          verified: false,
          confidence_band: 'low',
          candidates: [],
          reason: 'Anti-spoofing rejected the camera frame.',
        },
        422,
        req,
      );
    }

    const { threshold } = getFaceServiceConfig();
    const verified = svcRes.distance <= threshold;
    const band = distanceToConfidenceBand(svcRes.distance, threshold);

    await writeAuditLog(supabaseAdmin, {
      actor_id: user.id,
      actor_role: 'hospital',
      hospital_id: hospital.id,
      action: 'FACE_VERIFY',
      target_ref: healthRecordId,
      outcome: verified ? 'success' : 'not_confirmed',
      metadata: { band },
    });

    return jsonResponse(
      {
        ok: true,
        verified,
        confidence_band: band,
        candidates: verified ? [{ health_record_id: healthRecordId, band }] : [],
        reason: verified ? 'Face verified within threshold.' : 'Identity not confirmed.',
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
    return jsonResponse({ error: 'Unexpected error during face verification.' }, 500, req);
  }
});
