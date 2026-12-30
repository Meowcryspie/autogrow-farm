/// <reference types="vite/client" />

export type AppRole = 'customer' | 'superadmin';

export interface AppSession {
  email: string;
  fullName: string;
  organization: string;
  role: AppRole;
  authMode: 'supabase' | 'local';
  signedInAt: string;
}

const SESSION_KEY = 'autogrow_scada_session_v1';
const USERS_KEY = 'autogrow_scada_approved_users_v1';

export const SUPERADMIN_EMAIL = 'admin@autogrow.com';

// Controlled by build env so dev quick-login buttons drop cleanly in prod when VITE_DISABLE_DEV_LOGIN=true
export const ENABLE_DEV_QUICK_LOGIN =
  import.meta.env.VITE_DISABLE_DEV_LOGIN !== 'true';

export interface ApprovedAccountRecord {
  email: string;
  fullName: string;
  organization: string;
  role: AppRole;
  approved: boolean;
  planTier: string;
  assignedFarm: string;
}

const DEFAULT_APPROVED_ACCOUNTS: ApprovedAccountRecord[] = [
  {
    email: 'admin@autogrow.com',
    fullName: 'Autogrow Superadmin',
    organization: 'Autogrow Global Engineering',
    role: 'superadmin',
    approved: true,
    planTier: 'Vendor Root',
    assignedFarm: 'All Farms',
  },
  {
    email: 'grower@greenhouse.com',
    fullName: 'Highlands Operations Manager',
    organization: 'Highlands Commercial Glasshouses',
    role: 'customer',
    approved: true,
    planTier: 'Commercial Pro',
    assignedFarm: 'Highlands Commercial Glasshouses',
  },
];

export function loadApprovedAccounts(): ApprovedAccountRecord[] {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) return DEFAULT_APPROVED_ACCOUNTS;
    const parsed = JSON.parse(raw) as ApprovedAccountRecord[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_APPROVED_ACCOUNTS;
  } catch {
    return DEFAULT_APPROVED_ACCOUNTS;
  }
}

export function saveApprovedAccounts(rows: ApprovedAccountRecord[]): void {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(rows));
  } catch {
    // ignore storage limits
  }
}

export function loadScadaSession(): AppSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppSession;
    if (!parsed?.email || (parsed.role !== 'customer' && parsed.role !== 'superadmin')) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveScadaSession(session: AppSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
      return;
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
}

export async function authenticateScadaUser(
  rawEmail: string,
  password: string
): Promise<{ ok: true; session: AppSession } | { ok: false; error: string }> {
  const email = rawEmail.trim().toLowerCase();
  if (!email || !password) {
    return { ok: false, error: 'Enter both email and password.' };
  }

  const sbUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const sbKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  const hasSupabase = Boolean(
    sbUrl &&
      sbKey &&
      !sbUrl.includes('placeholder') &&
      sbUrl !== 'https://your-project.supabase.co'
  );

  if (hasSupabase && sbUrl && sbKey) {
    try {
      const res = await fetch(`${sbUrl.replace(/\/+$/, '')}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          apikey: sbKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as {
        user?: { email?: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> };
        error_description?: string;
        msg?: string;
      };
      if (!res.ok || !json.user) {
        return { ok: false, error: json.error_description || json.msg || 'Invalid email or password.' };
      }
      const metaRole = String(
        json.user.app_metadata?.role || json.user.user_metadata?.role || ''
      ).toLowerCase();
      const role: AppRole =
        email === SUPERADMIN_EMAIL || metaRole === 'superadmin' || metaRole === 'admin'
          ? 'superadmin'
          : 'customer';
      const session: AppSession = {
        email,
        fullName: String(json.user.user_metadata?.full_name || (role === 'superadmin' ? 'Superadmin' : 'Farm Operator')),
        organization: String(json.user.user_metadata?.organization || 'Autogrow Commercial Farms'),
        role,
        authMode: 'supabase',
        signedInAt: new Date().toISOString(),
      };
      saveScadaSession(session);
      return { ok: true, session };
    } catch {
      return { ok: false, error: 'Unable to reach Cloud Auth server.' };
    }
  }

  // Fallback local check compatible with autogrow-web seed accounts when Supabase env is not configured yet
  if (email === 'admin@autogrow.com' && password === 'AdminPassword2026!') {
    const session: AppSession = {
      email,
      fullName: 'Autogrow Superadmin',
      organization: 'Autogrow Global Engineering',
      role: 'superadmin',
      authMode: 'local',
      signedInAt: new Date().toISOString(),
    };
    saveScadaSession(session);
    return { ok: true, session };
  }
  if (email === 'grower@greenhouse.com' && password === 'GrowerPassword2026!') {
    const session: AppSession = {
      email,
      fullName: 'Highlands Operations Manager',
      organization: 'Highlands Commercial Glasshouses',
      role: 'customer',
      authMode: 'local',
      signedInAt: new Date().toISOString(),
    };
    saveScadaSession(session);
    return { ok: true, session };
  }

  return {
    ok: false,
    error: 'Invalid credentials. In dev testing use Quick Enter below or AdminPassword2026! / GrowerPassword2026!.',
  };
}

export function quickEnterDevSession(role: AppRole): AppSession {
  const session: AppSession =
    role === 'superadmin'
      ? {
          email: 'admin@autogrow.com',
          fullName: 'Autogrow Superadmin (Dev)',
          organization: 'Autogrow Global Engineering',
          role: 'superadmin',
          authMode: 'local',
          signedInAt: new Date().toISOString(),
        }
      : {
          email: 'grower@greenhouse.com',
          fullName: 'Highlands Grower (Dev)',
          organization: 'Highlands Commercial Glasshouses',
          role: 'customer',
          authMode: 'local',
          signedInAt: new Date().toISOString(),
        };
  saveScadaSession(session);
  return session;
}
