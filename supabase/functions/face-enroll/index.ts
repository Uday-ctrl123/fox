import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';
import {
  FaceServiceUnavailableError,
  averageNormalizedEmbedding,
  callFaceService,
  validateJpegFrames,
} from '../_shared/faceClient.ts';

interface RepresentResponse {
  is_real: boolean;
  antispoof_score: number;
  face_confidence: number;
  embedding: number[];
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

    const body = (await req.json()) as Record<string, unknown>;
    const healthRecordId =
      typeof body.health_record_id === 'string' ? body.health_record_id.trim().toUpperCase() : '';
    const consentRef = typeof body.consent_ref === 'string' ? body.consent_ref.trim() : '';

    if (!healthRecordId || !consentRef) {
      return jsonResponse({ error: 'health_record_id and consent_ref are required.' }, 400, req);
    }

    const frameCheck = validateJpegFrames(body.frames);
    if (!frameCheck.valid) {
      return jsonResponse({ error: frameCheck.error }, 400, req);
    }

    const { data: patient } = await supabaseAdmin
      .from('patients')
      .select('id, health_record_id, enrolled_by_hospital_id, consent_status')
      .eq('health_record_id', healthRecordId)
      .single();

    if (!patient || patient.enrolled_by_hospital_id !== hospital.id) {
      return jsonResponse({ error: 'Patient record not found for this hospital.' }, 404, req);
    }
    if (patient.consent_status !== 'active') {
      return jsonResponse({ error: 'Patient consent is revoked; face enrolment blocked.' }, 403, req);
    }

    const embeddings: number[][] = [];
    let minFaceConf = 1;
    let minAntispoof = 1;

    for (const frame of frameCheck.frames) {
      const rep = await callFaceService<RepresentResponse>('/represent', {
        image_base64: frame,
      });

      if (!rep.is_real) {
        await writeAuditLog(supabaseAdmin, {
          actor_id: user.id,
          actor_role: 'hospital',
          hospital_id: hospital.id,
          action: 'FACE_ENROLL_SPOOF_REJECTED',
          target_ref: patient.health_record_id,
          outcome: 'rejected',
          metadata: { antispoof_score: rep.antispoof_score },
        });
        return jsonResponse(
          {
            ok: false,
            verified: false,
            confidence_band: 'low',
            candidates: [],
            reason: 'Anti-spoof check failed. Present a live face directly to the webcam.',
          },
          422,
          req,
        );
      }

      if (!Array.isArray(rep.embedding) || rep.embedding.length !== 512) {
        return jsonResponse(
          {
            ok: false,
            verified: false,
            confidence_band: 'low',
            candidates: [],
            reason: 'Unexpected ArcFace embedding dimension.',
          },
          422,
          req,
        );
      }

      embeddings.push(rep.embedding);
      minFaceConf = Math.min(minFaceConf, rep.face_confidence ?? 0.9);
      minAntispoof = Math.min(minAntispoof, rep.antispoof_score ?? 0.9);
    }

    const averaged = averageNormalizedEmbedding(embeddings);

    // Revoke any prior active face template for this subject before inserting the updated embedding
    await supabaseAdmin
      .from('face_templates')
      .update({ revoked_at: new Date().toISOString() })
      .eq('subject_ref', patient.health_record_id)
      .is('revoked_at', null);

    const { error: insErr } = await supabaseAdmin.from('face_templates').insert({
      subject_ref: patient.health_record_id,
      embedding: averaged,
      model: 'ArcFace',
      consent_ref: consentRef,
    });

    if (insErr) {
      return jsonResponse({ error: 'Failed to store face embedding.' }, 500, req);
    }

    const qualityBand = minFaceConf >= 0.95 && minAntispoof >= 0.7 ? 'high' : 'medium';

    await writeAuditLog(supabaseAdmin, {
      actor_id: user.id,
      actor_role: 'hospital',
      hospital_id: hospital.id,
      action: 'FACE_ENROLLED',
      target_ref: patient.health_record_id,
      outcome: 'success',
      metadata: {
        frames_processed: embeddings.length,
        quality_band: qualityBand,
        model: 'ArcFace',
      },
    });

    return jsonResponse(
      {
        ok: true,
        verified: true,
        confidence_band: qualityBand,
        candidates: [{ health_record_id: patient.health_record_id, band: qualityBand }],
        reason: `Face ArcFace embedding stored (${embeddings.length} live frames averaged, quality: ${qualityBand}).`,
      },
      201,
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
    return jsonResponse({ error: 'Unexpected error during face enrolment.' }, 500, req);
  }
});
