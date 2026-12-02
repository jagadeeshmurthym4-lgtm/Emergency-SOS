import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const oauthReturnKey = "emergency-sos:oauth-return-started-at";
const oauthReturnMaxAgeMs = 10 * 60 * 1000;

function isAllowedSupabaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const localHttp = import.meta.env.DEV &&
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

    return (url.protocol === "https:" || localHttp) &&
      url.pathname === "/" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash;
  } catch {
    return false;
  }
}

function createConfiguredClient(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? "";
  if (!url || !anonKey || !isAllowedSupabaseUrl(url)) return null;

  return createClient(url, anonKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      flowType: "pkce",
    },
  });
}

function createConfiguredPublicClient(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? "";
  if (!url || !anonKey || !isAllowedSupabaseUrl(url)) return null;

  return createClient(url, anonKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      storageKey: "emergency-sos:public-anonymous-session",
    },
  });
}

const client = createConfiguredClient();
const publicClient = createConfiguredPublicClient();

export function getSupabaseClient(): SupabaseClient | null {
  return client;
}

export function getPublicSupabaseClient(): SupabaseClient | null {
  return publicClient;
}

export function prepareOAuthReturnToActions(): void {
  try {
    window.sessionStorage.setItem(oauthReturnKey, String(Date.now()));
  } catch {
    // Authentication can still proceed if this browser blocks session storage.
  }
}

export function shouldReturnToActionsAfterOAuth(): boolean {
  try {
    const storedValue = window.sessionStorage.getItem(oauthReturnKey);
    if (!storedValue) return false;
    const startedAt = Number(storedValue);
    const age = Date.now() - startedAt;
    return Number.isSafeInteger(startedAt) && age >= 0 && age <= oauthReturnMaxAgeMs;
  } catch {
    return false;
  }
}

export function clearOAuthReturnToActions(): void {
  try {
    window.sessionStorage.removeItem(oauthReturnKey);
  } catch {
    // Storage cleanup is best-effort; the timestamp also expires automatically.
  }
}
