import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';

const ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function computeChecksum(firstTen: string): [string, string] {
  let sum1 = 0;
  let sum2 = 0;
  for (let i = 0; i < firstTen.length; i++) {
    const idx = ID_ALPHABET.indexOf(firstTen[i]);
    sum1 = (sum1 + idx * (i + 3)) % ID_ALPHABET.length;
    sum2 = (sum2 + idx * (i + 7) + sum1) % ID_ALPHABET.length;
  }
  return [ID_ALPHABET[sum1], ID_ALPHABET[sum2]];
}

function generateHealthRecordId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const chars: string[] = [];
  for (let i = 0; i < 10; i++) {
    chars.push(ID_ALPHABET[bytes[i] % ID_ALPHABET.length]);
  }
  const [c1, c2] = computeChecksum(chars.join(''));
  const full = [...chars, c1, c2].join('');
  return `MB-${full.slice(0, 4)}-${full.slice(4, 8)}-${full.slice(8, 12)}`;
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
    const action = typeof body.action === 'string' ? body.action : 'enroll';

    if (action === 'enroll') {
      const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
      const dob = typeof body.dob === 'string' ? body.dob.trim() : '';
      const sex = typeof body.sex === 'string' ? body.sex.trim() : '';
      const phone = typeof body.phone === 'string' ? body.phone.trim() : null;
      const emergencyContact =
        typeof body.emergency_contact === 'string' ? body.emergency_contact.trim() : '';
      const consentGranted = body.consent_granted === true;
      const consentRef =
        typeof body.consent_ref === 'string' && body.consent_ref.trim().length > 0
          ? body.consent_ref.trim()
          : `CONSENT-${Date.now()}`;

      if (
        fullName.length < 2 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(dob) ||
        !['female', 'male', 'other', 'prefer_not_to_say'].includes(sex) ||
        emergencyContact.length < 4 ||
        !consentGranted
      ) {
        await writeAuditLog(supabaseAdmin, {
          actor_id: user.id,
          actor_role: 'hospital',
          hospital_id: hospital.id,
          action: 'PATIENT_ENROLMENT_REJECTED',
          target_ref: 'enrolment_validation',
          outcome: 'rejected',
          metadata: { reason: 'missing_required_fields_or_consent' },
        });
        return jsonResponse(
          { error: 'Required patient demographics and explicit revocable consent are mandatory.' },
          400,
        );
      }

      // Duplicate check
      const { data: existing } = await supabaseAdmin
        .from('patients')
        .select('id, health_record_id')
        .eq('full_name', fullName)
        .eq('dob', dob)
        .eq('emergency_contact', emergencyContact)
        .maybeSingle();

      if (existing) {
        await writeAuditLog(supabaseAdmin, {
          actor_id: user.id,
          actor_role: 'hospital',
          hospital_id: hospital.id,
          action: 'PATIENT_ENROLMENT_DUPLICATE',
          target_ref: existing.health_record_id,
          outcome: 'rejected',
          metadata: { reason: 'duplicate_patient_record' },
        });
        return jsonResponse(
          {
            error: `Duplicate enrolment blocked. A matching record already exists (${existing.health_record_id}).`,
          },
          409,
        );
      }

      const healthRecordId = generateHealthRecordId();
      const { data: patient, error: patErr } = await supabaseAdmin
        .from('patients')
        .insert({
          health_record_id: healthRecordId,
          full_name: fullName,
          dob,
          sex,
          phone: phone || null,
          emergency_contact: emergencyContact,
          enrolled_by_hospital_id: hospital.id,
          consent_ref: consentRef,
          consent_status: 'active',
          status: 'active',
        })
        .select('*')
        .single();

      if (patErr || !patient) {
        return jsonResponse({ error: 'Unable to create patient enrolment record.' }, 500);
      }

      const summary =
        body.medical_summary && typeof body.medical_summary === 'object'
          ? body.medical_summary
          : {};

      const { error: recErr } = await supabaseAdmin.from('medical_records').insert({
        patient_id: patient.id,
        hospital_id: hospital.id,
        record_type: 'emergency_baseline',
        summary,
      });

      if (recErr) {
        await supabaseAdmin.from('patients').delete().eq('id', patient.id);
        return jsonResponse({ error: 'Unable to store emergency baseline summary.' }, 500);
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'PATIENT_ENROLLED',
        target_ref: patient.health_record_id,
        outcome: 'success',
        metadata: { consent_ref: consentRef },
      });

      return jsonResponse({ patient, health_record_id: patient.health_record_id }, 201);
    }

    if (action === 'enroll_biometric') {
      const patientId = typeof body.patient_id === 'string' ? body.patient_id : '';
      const modality = typeof body.modality === 'string' ? body.modality : '';
      const templateRef =
        typeof body.protected_template_ref === 'string' ? body.protected_template_ref.trim() : '';
      const quality = typeof body.quality === 'number' ? body.quality : 0;

      if (
        !patientId ||
        !['fingerprint_sim', 'vision_sim'].includes(modality) ||
        templateRef.length < 16 ||
        quality < 0.65 ||
        quality > 1
      ) {
        return jsonResponse(
          { error: 'Valid patient ID, modality, quality (>= 0.65), and protected template hash are required.' },
          400,
        );
      }

      const { data: patient } = await supabaseAdmin
        .from('patients')
        .select('id, health_record_id, enrolled_by_hospital_id, consent_status')
        .eq('id', patientId)
        .single();

      if (!patient || patient.enrolled_by_hospital_id !== hospital.id) {
        return jsonResponse({ error: 'Patient not found within this hospital.' }, 404);
      }
      if (patient.consent_status !== 'active') {
        return jsonResponse({ error: 'Patient consent is revoked; biometric enrolment blocked.' }, 403);
      }

      const { data: bio, error: bioErr } = await supabaseAdmin
        .from('biometric_profiles')
        .upsert(
          {
            patient_id: patient.id,
            modality,
            protected_template_ref: templateRef,
            quality,
            status: 'active',
          },
          { onConflict: 'patient_id,modality' },
        )
        .select('id, patient_id, modality, quality, enrolled_at, status')
        .single();

      if (bioErr || !bio) {
        return jsonResponse({ error: 'Failed to store protected biometric reference.' }, 500);
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'BIOMETRIC_ENROLLED',
        target_ref: patient.health_record_id,
        outcome: 'success',
        metadata: { modality, quality },
      });

      return jsonResponse({ biometric_profile: bio });
    }

    if (action === 'revoke_consent') {
      const patientId = typeof body.patient_id === 'string' ? body.patient_id : '';
      if (!patientId) {
        return jsonResponse({ error: 'Patient ID is required.' }, 400);
      }

      const { data: patient } = await supabaseAdmin
        .from('patients')
        .select('id, health_record_id, enrolled_by_hospital_id')
        .eq('id', patientId)
        .single();

      if (!patient || patient.enrolled_by_hospital_id !== hospital.id) {
        return jsonResponse({ error: 'Permitted patient record not found.' }, 404);
      }

      await supabaseAdmin
        .from('patients')
        .update({ consent_status: 'revoked' })
        .eq('id', patient.id);

      await supabaseAdmin
        .from('biometric_profiles')
        .update({ status: 'revoked' })
        .eq('patient_id', patient.id);

      await supabaseAdmin
        .from('dna_profiles')
        .update({ status: 'revoked' })
        .eq('patient_id', patient.id);

      const nowIso = new Date().toISOString();
      await supabaseAdmin
        .from('face_templates')
        .update({ revoked_at: nowIso })
        .eq('subject_ref', patient.health_record_id)
        .is('revoked_at', null);

      await supabaseAdmin
        .from('webauthn_credentials')
        .update({ revoked_at: nowIso })
        .eq('subject_ref', patient.health_record_id)
        .is('revoked_at', null);


      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'CONSENT_REVOKED',
        target_ref: patient.health_record_id,
        outcome: 'success',
        metadata: { effect: 'biometric_and_dna_references_revoked' },
      });

      return jsonResponse({ message: 'Consent revoked and protected references deactivated.' });
    }

    if (action === 'log_record_view') {
      const patientId = typeof body.patient_id === 'string' ? body.patient_id : '';
      if (!patientId) {
        return jsonResponse({ error: 'Patient ID is required.' }, 400);
      }

      const { data: patient } = await supabaseAdmin
        .from('patients')
        .select('id, health_record_id, enrolled_by_hospital_id')
        .eq('id', patientId)
        .single();

      if (!patient) {
        return jsonResponse({ error: 'Patient record not found.' }, 404);
      }

      let permitted = patient.enrolled_by_hospital_id === hospital.id;
      if (!permitted) {
        const { data: resolvedCase } = await supabaseAdmin
          .from('emergency_cases')
          .select('id')
          .eq('patient_id', patient.id)
          .eq('hospital_id', hospital.id)
          .eq('status', 'resolved')
          .limit(1)
          .maybeSingle();
        permitted = Boolean(resolvedCase);
      }

      if (!permitted) {
        await writeAuditLog(supabaseAdmin, {
          actor_id: user.id,
          actor_role: 'hospital',
          hospital_id: hospital.id,
          action: 'RECORD_VIEW_DENIED',
          target_ref: patient.health_record_id,
          outcome: 'rejected',
          metadata: { reason: 'cross_hospital_access_denied' },
        });
        return jsonResponse({ error: 'Access denied to this patient record.' }, 403);
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'RECORD_VIEWED',
        target_ref: patient.health_record_id,
        outcome: 'success',
        metadata: { via: 'authorized_hospital_session' },
      });

      return jsonResponse({ audited: true });
    }

    if (action === 'biometrics_status') {
      const patientId = typeof body.patient_id === 'string' ? body.patient_id : '';
      if (!patientId) {
        return jsonResponse({ error: 'Patient ID is required.' }, 400, req);
      }

      const { data: patient } = await supabaseAdmin
        .from('patients')
        .select('id, health_record_id, enrolled_by_hospital_id')
        .eq('id', patientId)
        .single();

      if (!patient) {
        return jsonResponse({ error: 'Patient record not found.' }, 404, req);
      }

      let permitted = patient.enrolled_by_hospital_id === hospital.id;
      if (!permitted) {
        const { data: resolvedCase } = await supabaseAdmin
          .from('emergency_cases')
          .select('id')
          .eq('patient_id', patient.id)
          .eq('hospital_id', hospital.id)
          .eq('status', 'resolved')
          .limit(1)
          .maybeSingle();
        permitted = Boolean(resolvedCase);
      }

      if (!permitted) {
        return jsonResponse({ error: 'Access denied to this patient record.' }, 403, req);
      }

      const [{ count: faceCount }, { count: fpCount }] = await Promise.all([
        supabaseAdmin
          .from('face_templates')
          .select('id', { count: 'exact', head: true })
          .eq('subject_ref', patient.health_record_id)
          .is('revoked_at', null),
        supabaseAdmin
          .from('webauthn_credentials')
          .select('id', { count: 'exact', head: true })
          .eq('subject_ref', patient.health_record_id)
          .is('revoked_at', null),
      ]);

      return jsonResponse(
        {
          face_enrolled: (faceCount ?? 0) > 0,
          fingerprint_enrolled: (fpCount ?? 0) > 0,
          fingerprint_count: fpCount ?? 0,
        },
        200,
        req,
      );
    }

    if (action === 'delete_biometrics') {
      const patientId = typeof body.patient_id === 'string' ? body.patient_id : '';
      if (!patientId) {
        return jsonResponse({ error: 'Patient ID is required.' }, 400, req);
      }

      const { data: patient } = await supabaseAdmin
        .from('patients')
        .select('id, health_record_id, enrolled_by_hospital_id')
        .eq('id', patientId)
        .single();

      if (!patient || patient.enrolled_by_hospital_id !== hospital.id) {
        return jsonResponse({ error: 'Permitted patient record not found.' }, 404, req);
      }

      const nowIso = new Date().toISOString();
      await Promise.all([
        supabaseAdmin
          .from('face_templates')
          .update({ revoked_at: nowIso })
          .eq('subject_ref', patient.health_record_id)
          .is('revoked_at', null),
        supabaseAdmin
          .from('webauthn_credentials')
          .update({ revoked_at: nowIso })
          .eq('subject_ref', patient.health_record_id)
          .is('revoked_at', null),
        supabaseAdmin
          .from('biometric_profiles')
          .update({ status: 'revoked' })
          .eq('patient_id', patient.id),
      ]);

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'hospital',
        hospital_id: hospital.id,
        action: 'BIOMETRICS_DELETED',
        target_ref: patient.health_record_id,
        outcome: 'success',
        metadata: { removed: 'face_and_webauthn_biometrics' },
      });

      return jsonResponse({
        ok: true,
        face_enrolled: false,
        fingerprint_enrolled: false,
        message: 'All face embeddings and platform fingerprint credentials for this person were revoked/removed.',
      }, 200, req);
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    return jsonResponse({ error: 'Unexpected error processing request.' }, 500);
  }
});
