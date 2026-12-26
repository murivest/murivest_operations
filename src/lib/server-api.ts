import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export async function authorisedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your session has expired. Sign in again.");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

export async function apiRequest<T>(input: string, init: RequestInit = {}): Promise<T> {
  const response = await authorisedFetch(input, init);
  const payload = (await response.json().catch(() => null)) as
    | ({ error?: string } & T)
    | null;
  if (!response.ok) throw new Error(payload?.error || `Request failed (${response.status}).`);
  return payload as T;
}

export function jsonRequest(method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

async function aliasRequest(
  endpoint: "alias-login" | "alias-reset",
  email: string,
  password?: string,
): Promise<Response> {
  return fetch(`/api/auth/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, ...(password === undefined ? {} : { password }) }),
  });
}

export async function signInWithEmailAlias(
  email: string,
  password: string,
): Promise<Session | null> {
  const response = await aliasRequest("alias-login", email, password);
  if (!response.ok) return null;
  const payload = (await response.json()) as { session?: Session };
  if (!payload.session) return null;
  const { data, error } = await supabase.auth.setSession({
    access_token: payload.session.access_token,
    refresh_token: payload.session.refresh_token,
  });
  if (error) throw error;
  return data.session;
}

export async function requestEmailAliasPasswordReset(email: string): Promise<void> {
  // Backwards-compatible helper: the unified server endpoint resolves primary,
  // secondary and alias addresses and sends the reset link to the staff member.
  await fetch(`/api/auth/password-reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  }).catch(() => undefined);
}

export async function requestPasswordReset(email: string): Promise<void> {
  const response = await fetch(`/api/auth/password-reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!response.ok) throw new Error("Unable to request a password reset.");
}
