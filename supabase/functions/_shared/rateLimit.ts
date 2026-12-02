import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const LOCKOUT_MS = 10 * 60 * 1000; // 10 minutes

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds?: number;
}

export async function enforceRateLimit(
  supabaseAdmin: SupabaseClient,
  userId: string,
  actionGroup: 'identify' | 'verify',
): Promise<RateLimitResult> {
  const now = new Date();
  const nowMs = now.getTime();

  const { data: row } = await supabaseAdmin
    .from('biometric_rate_limits')
    .select('id, window_start, attempts, locked_until')
    .eq('user_id', userId)
    .eq('action_group', actionGroup)
    .maybeSingle();

  if (!row) {
    await supabaseAdmin.from('biometric_rate_limits').insert({
      user_id: userId,
      action_group: actionGroup,
      window_start: now.toISOString(),
      attempts: 1,
      locked_until: null,
    });
    return { allowed: true, remaining: MAX_ATTEMPTS - 1 };
  }

  if (row.locked_until) {
    const lockedMs = new Date(row.locked_until).getTime();
    if (lockedMs > nowMs) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil((lockedMs - nowMs) / 1000),
      };
    }
  }

  const windowStartMs = new Date(row.window_start).getTime();
  if (nowMs - windowStartMs > WINDOW_MS || (row.locked_until && new Date(row.locked_until).getTime() <= nowMs)) {
    await supabaseAdmin
      .from('biometric_rate_limits')
      .update({
        window_start: now.toISOString(),
        attempts: 1,
        locked_until: null,
      })
      .eq('id', row.id);
    return { allowed: true, remaining: MAX_ATTEMPTS - 1 };
  }

  const nextAttempts = row.attempts + 1;
  if (nextAttempts > MAX_ATTEMPTS) {
    const lockedUntil = new Date(nowMs + LOCKOUT_MS).toISOString();
    await supabaseAdmin
      .from('biometric_rate_limits')
      .update({
        attempts: nextAttempts,
        locked_until: lockedUntil,
      })
      .eq('id', row.id);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000),
    };
  }

  await supabaseAdmin
    .from('biometric_rate_limits')
    .update({ attempts: nextAttempts })
    .eq('id', row.id);

  return { allowed: true, remaining: Math.max(0, MAX_ATTEMPTS - nextAttempts) };
}
