import { createClient, type SupabaseClient, type SupportedStorage } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseAnonKey.includes('your-supabase-anon-key'),
);

const resolvedUrl = supabaseUrl || 'https://placeholder.supabase.co';
const resolvedAnonKey = supabaseAnonKey || 'placeholder-anon-key';

const ADMIN_STORAGE_KEY = 'medbridge-admin-auth';
const HOSPITAL_STORAGE_KEY = 'medbridge-hospital-auth';

/**
 * Custom sessionStorage adapter for admin authentication.
 * Never persists tokens to localStorage so every new browser session/tab requires fresh sign-in.
 */
const adminSessionStorageAdapter: SupportedStorage = {
  getItem: (key: string) => {
    if (typeof window === 'undefined') return null;
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      // Ignore storage quota errors
    }
  },
  removeItem: (key: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore
    }
  },
};

export const hospitalSupabase: SupabaseClient = createClient(resolvedUrl, resolvedAnonKey, {
  auth: {
    storageKey: HOSPITAL_STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export const adminSupabase: SupabaseClient = createClient(resolvedUrl, resolvedAnonKey, {
  auth: {
    storageKey: ADMIN_STORAGE_KEY,
    storage: adminSessionStorageAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/**
 * Clears admin sessionStorage tokens cleanly on tab/window close so a closed tab
 * or new browser session never retains an admin session.
 */
export function registerAdminSessionCleanup(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  // Ensure no leftover admin token ever exists in localStorage
  try {
    window.localStorage.removeItem(ADMIN_STORAGE_KEY);
  } catch {
    // Ignore
  }

  const handleBeforeUnload = () => {
    try {
      // Clear sessionStorage auth key on tab close; browser also wipes sessionStorage on close
      window.sessionStorage.removeItem(ADMIN_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  window.addEventListener('unload', handleBeforeUnload);
  return () => {
    window.removeEventListener('unload', handleBeforeUnload);
  };
}

export function getSupabaseConfigStatus() {
  return {
    configured: isSupabaseConfigured,
    urlPresent: Boolean(supabaseUrl),
    anonKeyPresent: Boolean(supabaseAnonKey),
    urlPreview: supabaseUrl ? supabaseUrl.replace(/^https?:\/\//, '') : 'Not configured',
  };
}

export class EdgeFunctionError extends Error {
  status: number;
  isNetworkOrOutage: boolean;

  constructor(message: string, status = 500, isNetworkOrOutage = false) {
    super(message);
    this.name = 'EdgeFunctionError';
    this.status = status;
    this.isNetworkOrOutage = isNetworkOrOutage;
  }
}

export async function invokeEdgeFunction<TResponse>(
  client: SupabaseClient,
  functionName:
    | 'enroll-patient'
    | 'enroll-dna'
    | 'identify-patient'
    | 'verify-dna'
    | 'admin-manage-hospital'
    | 'webauthn-register-options'
    | 'webauthn-register-verify'
    | 'webauthn-auth-options'
    | 'webauthn-auth-verify'
    | 'face-enroll'
    | 'face-identify'
    | 'face-verify',
  payload: Record<string, unknown>,
): Promise<TResponse> {
  if (!isSupabaseConfigured) {
    throw new EdgeFunctionError(
      'Supabase environment variables are not configured. Emergency care continues; case remains open/unresolved.',
      503,
      true,
    );
  }

  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new EdgeFunctionError('Authentication required. Please sign in again.', 401, false);
  }

  let response: Response;
  try {
    response = await fetch(`${resolvedUrl}/functions/v1/${functionName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: resolvedAnonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new EdgeFunctionError(
      'Unable to reach Med-Bridge verification service (network or Supabase outage). Continue emergency care; case remains unresolved.',
      503,
      true,
    );
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await response.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }

  if (!response.ok) {
    const message =
      typeof parsed.error === 'string'
        ? parsed.error
        : `Request failed with status ${response.status}`;
    throw new EdgeFunctionError(message, response.status, response.status >= 500);
  }

  return parsed as TResponse;
}
