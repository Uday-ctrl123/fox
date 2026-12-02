import { createClient, type SupabaseClient, type User } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export interface AuthContextResult {
  supabaseAdmin: SupabaseClient;
  user: User;
  profile: {
    user_id: string;
    role: 'admin' | 'hospital';
    hospital_id: string | null;
    full_name: string;
    must_change_password: boolean;
    account_status: 'active' | 'deactivated';
  };
  hospital: {
    id: string;
    name: string;
    status: 'active' | 'deactivated';
  } | null;
}

export class AuthGuardError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new AuthGuardError('Server configuration error.', 500);
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function requireRole(
  req: Request,
  expectedRole: 'admin' | 'hospital',
): Promise<AuthContextResult> {
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    throw new AuthGuardError('Authentication token is required.', 401);
  }

  const supabaseAdmin = createServiceClient();
  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData.user) {
    throw new AuthGuardError('Invalid or expired session.', 401);
  }

  const { data: profile, error: profileErr } = await supabaseAdmin
    .from('profiles')
    .select('user_id, role, hospital_id, full_name, must_change_password, account_status')
    .eq('user_id', userData.user.id)
    .single();

  if (profileErr || !profile) {
    throw new AuthGuardError('Account profile not found.', 403);
  }

  if (profile.account_status !== 'active') {
    throw new AuthGuardError('Account is deactivated.', 403);
  }

  if (profile.role !== expectedRole) {
    throw new AuthGuardError('Access denied for this role.', 403);
  }

  let hospital: AuthContextResult['hospital'] = null;
  if (expectedRole === 'hospital') {
    if (!profile.hospital_id) {
      throw new AuthGuardError('Hospital assignment missing.', 403);
    }
    const { data: hosp, error: hospErr } = await supabaseAdmin
      .from('hospitals')
      .select('id, name, status')
      .eq('id', profile.hospital_id)
      .single();

    if (hospErr || !hosp || hosp.status !== 'active') {
      throw new AuthGuardError('Hospital tenant is deactivated or unavailable.', 403);
    }
    hospital = hosp;
  }

  return {
    supabaseAdmin,
    user: userData.user,
    profile,
    hospital,
  };
}
