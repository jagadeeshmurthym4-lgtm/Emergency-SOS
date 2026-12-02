import { getPublicSupabaseClient } from "./supabase";

export type PublicRecipient = {
  id: string;
  name: string;
  phone: string;
  status: "active";
};

export const PUBLIC_SOS_ATTESTATION_VERSION = "sender-attestation-v1";

export type PublicAlertMessage = {
  name: string;
  phone: string;
  status: "sending" | "accepted" | "delivered" | "failed" | "uncertain";
  delivery?: "queued" | "delivered" | "failed" | "uncertain";
  trackingAvailable?: boolean;
};

export type PublicAlertResult = {
  alertId: string;
  status: "accepted" | "failed" | "uncertain";
  message: string;
  messages: PublicAlertMessage[];
};

export async function ensurePublicAccessToken(captchaToken: string): Promise<string> {
  const supabase = getPublicSupabaseClient();
  if (!supabase) throw new Error("supabase_unavailable");

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error("session_unavailable");
  if (sessionData.session?.access_token) return sessionData.session.access_token;

  const registrationCheck = await fetch("/api/sos/registration", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!registrationCheck.ok) throw new Error("public_registration_unavailable");

  const { data, error } = await supabase.auth.signInAnonymously({
    options: { captchaToken },
  });
  if (error || !data.session?.access_token) throw new Error("anonymous_session_unavailable");
  return data.session.access_token;
}

export async function getPublicAccessToken(): Promise<string> {
  const supabase = getPublicSupabaseClient();
  if (!supabase) throw new Error("supabase_unavailable");
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) throw new Error("session_unavailable");
  return data.session.access_token;
}

export async function publicSosRequest<T>(
  path: string,
  method: "GET" | "POST" | "DELETE",
  body?: Record<string, unknown>,
): Promise<T> {
  const accessToken = await getPublicAccessToken();
  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    credentials: "same-origin",
    cache: "no-store",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof result === "object" && result !== null && "error" in result &&
      typeof result.error === "string"
      ? result.error
      : "Emergency messaging is temporarily unavailable.";
    throw new Error(message);
  }
  return result as T;
}
