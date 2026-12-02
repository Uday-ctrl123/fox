import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  adminSupabase,
  hospitalSupabase,
  isSupabaseConfigured,
  registerAdminSessionCleanup,
} from '../lib/supabase';
import type { Hospital, Profile, UserRole } from '../types/medbridge';

interface AuthIdentity {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  hospital: Hospital | null;
}

interface AuthContextValue {
  loading: boolean;
  hospitalAuth: AuthIdentity;
  adminAuth: AuthIdentity;
  signInHospital: (email: string, password: string) => Promise<{ mustChangePassword: boolean }>;
  signInAdmin: (email: string, password: string) => Promise<void>;
  signOutHospital: () => Promise<void>;
  signOutAdmin: () => Promise<void>;
  refreshProfile: (role: UserRole) => Promise<void>;
}

const emptyIdentity: AuthIdentity = {
  session: null,
  user: null,
  profile: null,
  hospital: null,
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchProfileAndHospital(
  roleExpected: UserRole,
  session: Session | null,
): Promise<{ identity: AuthIdentity; rejectionReason?: string }> {
  if (!session?.user) {
    return { identity: emptyIdentity };
  }

  const client = roleExpected === 'admin' ? adminSupabase : hospitalSupabase;
  const { data: profile, error: profileErr } = await client
    .from('profiles')
    .select('*')
    .eq('user_id', session.user.id)
    .single<Profile>();

  if (profileErr || !profile) {
    return {
      identity: emptyIdentity,
      rejectionReason: 'No valid Med-Bridge profile found for this account.',
    };
  }

  if (profile.role !== roleExpected) {
    return {
      identity: emptyIdentity,
      rejectionReason:
        roleExpected === 'admin'
          ? 'Access denied: Hospital accounts cannot sign into the Admin portal. Use Hospital Sign-In.'
          : 'Access denied: Admin accounts cannot sign into the Hospital portal. Use Admin Sign-In.',
    };
  }

  if (profile.account_status !== 'active') {
    return {
      identity: emptyIdentity,
      rejectionReason: 'This account has been deactivated by an administrator.',
    };
  }

  let hospital: Hospital | null = null;
  if (roleExpected === 'hospital') {
    if (!profile.hospital_id) {
      return {
        identity: emptyIdentity,
        rejectionReason: 'Hospital profile is missing an assigned hospital tenant.',
      };
    }

    const { data: hosp, error: hospErr } = await client
      .from('hospitals')
      .select('*')
      .eq('id', profile.hospital_id)
      .single<Hospital>();

    if (hospErr || !hosp || hosp.status !== 'active') {
      return {
        identity: emptyIdentity,
        rejectionReason: 'This hospital is currently deactivated. Sign-in and active sessions are blocked.',
      };
    }
    hospital = hosp;
  }

  return {
    identity: {
      session,
      user: session.user,
      profile,
      hospital,
    },
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [hospitalAuth, setHospitalAuth] = useState<AuthIdentity>(emptyIdentity);
  const [adminAuth, setAdminAuth] = useState<AuthIdentity>(emptyIdentity);

  const syncHospitalSession = useCallback(async (session: Session | null) => {
    const result = await fetchProfileAndHospital('hospital', session);
    if (result.rejectionReason && session) {
      await hospitalSupabase.auth.signOut();
      setHospitalAuth(emptyIdentity);
      return;
    }
    setHospitalAuth(result.identity);
  }, []);

  const syncAdminSession = useCallback(async (session: Session | null) => {
    const result = await fetchProfileAndHospital('admin', session);
    if (result.rejectionReason && session) {
      await adminSupabase.auth.signOut();
      setAdminAuth(emptyIdentity);
      return;
    }
    setAdminAuth(result.identity);
  }, []);

  useEffect(() => {
    const unregisterCleanup = registerAdminSessionCleanup();

    if (!isSupabaseConfigured) {
      setLoading(false);
      return () => unregisterCleanup();
    }

    let mounted = true;
    (async () => {
      try {
        const [hospRes, adminRes] = await Promise.all([
          hospitalSupabase.auth.getSession(),
          adminSupabase.auth.getSession(),
        ]);
        if (!mounted) return;
        await Promise.all([
          syncHospitalSession(hospRes.data.session),
          syncAdminSession(adminRes.data.session),
        ]);
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    const { data: hospListener } = hospitalSupabase.auth.onAuthStateChange((_event, session) => {
      void syncHospitalSession(session);
    });
    const { data: adminListener } = adminSupabase.auth.onAuthStateChange((_event, session) => {
      void syncAdminSession(session);
    });

    return () => {
      mounted = false;
      unregisterCleanup();
      hospListener.subscription.unsubscribe();
      adminListener.subscription.unsubscribe();
    };
  }, [syncHospitalSession, syncAdminSession]);

  const signInHospital = useCallback(async (email: string, password: string) => {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
    }
    const { data, error } = await hospitalSupabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error || !data.session) {
      throw new Error(error?.message || 'Invalid hospital credentials.');
    }
    const check = await fetchProfileAndHospital('hospital', data.session);
    if (check.rejectionReason) {
      await hospitalSupabase.auth.signOut();
      setHospitalAuth(emptyIdentity);
      throw new Error(check.rejectionReason);
    }
    setHospitalAuth(check.identity);
    return { mustChangePassword: Boolean(check.identity.profile?.must_change_password) };
  }, []);

  const signInAdmin = useCallback(async (email: string, password: string) => {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
    }
    const { data, error } = await adminSupabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error || !data.session) {
      throw new Error(error?.message || 'Invalid administrator credentials.');
    }
    const check = await fetchProfileAndHospital('admin', data.session);
    if (check.rejectionReason) {
      await adminSupabase.auth.signOut();
      setAdminAuth(emptyIdentity);
      throw new Error(check.rejectionReason);
    }
    setAdminAuth(check.identity);
  }, []);

  const signOutHospital = useCallback(async () => {
    await hospitalSupabase.auth.signOut();
    setHospitalAuth(emptyIdentity);
  }, []);

  const signOutAdmin = useCallback(async () => {
    await adminSupabase.auth.signOut();
    setAdminAuth(emptyIdentity);
  }, []);

  const refreshProfile = useCallback(
    async (role: UserRole) => {
      if (role === 'hospital') {
        const { data } = await hospitalSupabase.auth.getSession();
        await syncHospitalSession(data.session);
      } else {
        const { data } = await adminSupabase.auth.getSession();
        await syncAdminSession(data.session);
      }
    },
    [syncHospitalSession, syncAdminSession],
  );

  return createElement(
    AuthContext.Provider,
    {
      value: {
        loading,
        hospitalAuth,
        adminAuth,
        signInHospital,
        signInAdmin,
        signOutHospital,
        signOutAdmin,
        refreshProfile,
      },
    },
    children,
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
