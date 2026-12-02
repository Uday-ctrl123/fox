import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { AuthGuardError, requireRole } from '../_shared/auth.ts';
import { writeAuditLog } from '../_shared/audit.ts';

interface CreateHospitalInput {
  name: string;
  city: string;
  state: string;
  registration_id: string;
  contact_email: string;
  temporary_password: string;
}

function validatePassword(pw: string): boolean {
  return (
    pw.length >= 10 &&
    /[A-Z]/.test(pw) &&
    /[a-z]/.test(pw) &&
    /[0-9]/.test(pw) &&
    /[^A-Za-z0-9]/.test(pw)
  );
}

async function createSingleHospital(
  supabaseAdmin: SupabaseClient,
  adminUserId: string,
  input: CreateHospitalInput,
) {
  const name = input.name?.trim() ?? '';
  const city = input.city?.trim() ?? '';
  const state = input.state?.trim() ?? '';
  const registrationId = input.registration_id?.trim() ?? '';
  const contactEmail = input.contact_email?.trim().toLowerCase() ?? '';
  const tempPassword = input.temporary_password ?? '';

  if (!name || !city || !state || !registrationId || !contactEmail.includes('@')) {
    throw new Error('All hospital fields (name, city, state, registration ID, contact email) are required.');
  }
  if (!validatePassword(tempPassword)) {
    throw new Error(
      'Temporary password must be at least 10 characters with upper, lower, digit, and symbol.',
    );
  }

  // 1. Create Auth user
  const { data: authCreated, error: authErr } = await supabaseAdmin.auth.admin.createUser({
    email: contactEmail,
    password: tempPassword,
    email_confirm: true,
    user_metadata: { full_name: `${name} Staff`, role: 'hospital' },
  });

  if (authErr || !authCreated.user) {
    throw new Error(authErr?.message || `Failed to provision auth account for ${contactEmail}.`);
  }

  const createdUserId = authCreated.user.id;

  // 2. Insert Hospital row (rollback Auth user on failure)
  const { data: hospital, error: hospErr } = await supabaseAdmin
    .from('hospitals')
    .insert({
      name,
      city,
      state,
      registration_id: registrationId,
      contact_email: contactEmail,
      status: 'active',
      created_by: adminUserId,
    })
    .select('*')
    .single();

  if (hospErr || !hospital) {
    await supabaseAdmin.auth.admin.deleteUser(createdUserId);
    throw new Error(hospErr?.message || 'Failed to insert hospital record.');
  }

  // 3. Insert Profile row (rollback hospital & auth user on failure)
  const { error: profErr } = await supabaseAdmin.from('profiles').insert({
    user_id: createdUserId,
    role: 'hospital',
    hospital_id: hospital.id,
    full_name: `${name} Emergency Desk`,
    must_change_password: true,
    account_status: 'active',
  });

  if (profErr) {
    await supabaseAdmin.from('hospitals').delete().eq('id', hospital.id);
    await supabaseAdmin.auth.admin.deleteUser(createdUserId);
    throw new Error('Failed to create hospital profile binding.');
  }

  await writeAuditLog(supabaseAdmin, {
    actor_id: adminUserId,
    actor_role: 'admin',
    hospital_id: hospital.id,
    action: 'HOSPITAL_CREATED',
    target_ref: hospital.registration_id,
    outcome: 'success',
    metadata: { hospital_name: hospital.name, city: hospital.city, state: hospital.state },
  });

  return hospital;
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  try {
    const { supabaseAdmin, user } = await requireRole(req, 'admin');
    const body = (await req.json()) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';

    if (action === 'create') {
      const hospital = await createSingleHospital(
        supabaseAdmin,
        user.id,
        body.hospital as CreateHospitalInput,
      );
      return jsonResponse({ hospital }, 201);
    }

    if (action === 'bulk_create') {
      const list = Array.isArray(body.hospitals)
        ? (body.hospitals as CreateHospitalInput[])
        : [];
      if (list.length === 0) {
        return jsonResponse({ error: 'Provide at least one hospital row for bulk creation.' }, 400);
      }
      const created: unknown[] = [];
      const errors: Array<{ index: number; registration_id: string; error: string }> = [];

      for (let i = 0; i < list.length; i++) {
        try {
          const hosp = await createSingleHospital(supabaseAdmin, user.id, list[i]);
          created.push(hosp);
        } catch (err) {
          errors.push({
            index: i,
            registration_id: list[i]?.registration_id ?? `row-${i + 1}`,
            error: err instanceof Error ? err.message : 'Creation failed.',
          });
        }
      }

      return jsonResponse({ created, errors }, created.length > 0 ? 201 : 400);
    }

    if (action === 'update') {
      const hospitalId = typeof body.hospital_id === 'string' ? body.hospital_id : '';
      const updates = (body.updates ?? {}) as Record<string, unknown>;
      if (!hospitalId) {
        return jsonResponse({ error: 'Hospital ID is required.' }, 400);
      }

      const patch: Record<string, string> = {};
      if (typeof updates.name === 'string' && updates.name.trim()) patch.name = updates.name.trim();
      if (typeof updates.city === 'string' && updates.city.trim()) patch.city = updates.city.trim();
      if (typeof updates.state === 'string' && updates.state.trim()) patch.state = updates.state.trim();
      if (typeof updates.registration_id === 'string' && updates.registration_id.trim()) {
        patch.registration_id = updates.registration_id.trim();
      }

      const { data: updated, error } = await supabaseAdmin
        .from('hospitals')
        .update(patch)
        .eq('id', hospitalId)
        .select('*')
        .single();

      if (error || !updated) {
        return jsonResponse({ error: 'Failed to update hospital details.' }, 400);
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'admin',
        hospital_id: updated.id,
        action: 'HOSPITAL_UPDATED',
        target_ref: updated.registration_id,
        outcome: 'success',
        metadata: { updated_fields: Object.keys(patch) },
      });

      return jsonResponse({ hospital: updated });
    }

    if (action === 'deactivate' || action === 'reactivate') {
      const hospitalId = typeof body.hospital_id === 'string' ? body.hospital_id : '';
      if (!hospitalId) {
        return jsonResponse({ error: 'Hospital ID is required.' }, 400);
      }
      const nextStatus = action === 'deactivate' ? 'deactivated' : 'active';

      const { data: hospital, error: hospErr } = await supabaseAdmin
        .from('hospitals')
        .update({ status: nextStatus })
        .eq('id', hospitalId)
        .select('*')
        .single();

      if (hospErr || !hospital) {
        return jsonResponse({ error: 'Hospital not found.' }, 404);
      }

      await supabaseAdmin
        .from('profiles')
        .update({ account_status: nextStatus })
        .eq('hospital_id', hospital.id);

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'admin',
        hospital_id: hospital.id,
        action: action === 'deactivate' ? 'HOSPITAL_DEACTIVATED' : 'HOSPITAL_REACTIVATED',
        target_ref: hospital.registration_id,
        outcome: 'success',
        metadata: { status: nextStatus },
      });

      return jsonResponse({ hospital });
    }

    if (action === 'reset_password') {
      const hospitalId = typeof body.hospital_id === 'string' ? body.hospital_id : '';
      const tempPassword = typeof body.temporary_password === 'string' ? body.temporary_password : '';

      if (!hospitalId || !validatePassword(tempPassword)) {
        return jsonResponse(
          { error: 'Valid hospital ID and strong temporary password are required.' },
          400,
        );
      }

      const { data: hospital } = await supabaseAdmin
        .from('hospitals')
        .select('id, registration_id')
        .eq('id', hospitalId)
        .single();

      const { data: profiles } = await supabaseAdmin
        .from('profiles')
        .select('user_id')
        .eq('hospital_id', hospitalId)
        .eq('role', 'hospital');

      if (!hospital || !profiles || profiles.length === 0) {
        return jsonResponse({ error: 'No hospital staff account found for this tenant.' }, 404);
      }

      for (const prof of profiles) {
        const { error: resetErr } = await supabaseAdmin.auth.admin.updateUserById(prof.user_id, {
          password: tempPassword,
        });
        if (resetErr) {
          return jsonResponse({ error: 'Failed to reset hospital user password.' }, 500);
        }
        await supabaseAdmin
          .from('profiles')
          .update({ must_change_password: true })
          .eq('user_id', prof.user_id);
      }

      await writeAuditLog(supabaseAdmin, {
        actor_id: user.id,
        actor_role: 'admin',
        hospital_id: hospital.id,
        action: 'HOSPITAL_PASSWORD_RESET',
        target_ref: hospital.registration_id,
        outcome: 'success',
        metadata: { must_change_password: true },
      });

      return jsonResponse({ message: 'Temporary password reset; password change enforced on next sign-in.' });
    }

    return jsonResponse({ error: 'Unsupported admin action.' }, 400);
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    return jsonResponse({
      error: err instanceof Error ? err.message : 'Admin hospital operation failed.',
    }, 400);
  }
});
