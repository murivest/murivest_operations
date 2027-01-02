import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

export type RequestAuth = {
  user: User;
  userId: string;
  role: string;
  permissions: string[];
  admin: SupabaseClient;
};

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function serverAdminClient(): SupabaseClient {
  const url = process.env['SUPABASE_URL'] || process.env['SUPABASE_PROJECT_URL'];
  const serviceKey =
    process.env['SUPABASE_A_SERVICE_ROLE_KEY'] || process.env['SUPABASE_A_SERVICE_ROLE_KEY'];
  if (!url || !serviceKey) {
    throw new ApiError(503, "The server-side Supabase service is not configured.");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function serverAuthClient(): SupabaseClient {
  const url = process.env['SUPABASE_URL'] || process.env['SUPABASE_PROJECT_URL'];
  const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) {
    throw new ApiError(503, "The Supabase authentication service is not configured.");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function bearerToken(request: Request): string {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    throw new ApiError(401, "Sign in again to continue.");
  }
  const token = authorization.slice(7).trim();
  if (!token) throw new ApiError(401, "Sign in again to continue.");
  return token;
}

export async function requireRequestAuth(
  request: Request,
  permission?: string,
): Promise<RequestAuth> {
  const admin = serverAdminClient();
  const { data, error } = await admin.auth.getUser(bearerToken(request));
  if (error || !data.user) throw new ApiError(401, "Your session is no longer valid.");

  const userId = data.user.id;
  const [{ data: profile }, { data: roleRows, error: roleError }] = await Promise.all([
    admin.from("profiles").select("id, active").eq("id", userId).maybeSingle(),
    admin.from("user_roles").select("role").eq("user_id", userId).limit(1),
  ]);
  if (roleError) throw new ApiError(500, "Could not verify staff access.");
  if (!profile?.active || !roleRows?.[0]?.role) {
    throw new ApiError(403, "An active staff role is required.");
  }

  const role = roleRows[0].role as string;
  const { data: permissionRows, error: permissionError } = await admin
    .from("role_permissions")
    .select("permission")
    .eq("role", role);
  if (permissionError) throw new ApiError(500, "Could not verify staff permissions.");
  let permissions = (permissionRows ?? []).map((row) => row.permission);
  if (role === "managing_director") {
    // The Managing Director has full administrative and CRUD authority.
    const { data: allPermissions } = await admin.from("role_permissions").select("permission");
    permissions = Array.from(
      new Set([...permissions, ...(allPermissions ?? []).map((row) => row.permission)]),
    );
  }
  if (permission && role !== "managing_director" && !permissions.includes(permission)) {
    throw new ApiError(403, "Your role does not permit this action.");
  }

  return { user: data.user, userId, role, permissions, admin };
}

export function jsonResponse(value: unknown, status = 200, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  responseHeaders.set("Cache-Control", "no-store");
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(value), { status, headers: responseHeaders });
}

export function apiErrorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    return jsonResponse({ error: error.message }, error.status);
  }
  console.error("API request failed", error instanceof Error ? error.message : "Unknown error");
  return jsonResponse({ error: "The request could not be completed. Please try again." }, 500);
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new ApiError(400, "Send a valid JSON request body.");
  }
}

export function requestIp(request: Request): string | null {
  return request.headers.get("cf-connecting-ip") ?? null;
}

export const cryptography = {
  async sha256(value: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  },

  randomToken(bytes = 32): string {
    const raw = crypto.getRandomValues(new Uint8Array(bytes));
    return base64Url(raw);
  },

  async encrypt(value: string): Promise<string> {
    const key = await encryptionKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(value),
    );
    return `v1:${base64Url(iv)}:${base64Url(new Uint8Array(encrypted))}`;
  },

  async decrypt(value: string): Promise<string> {
    const [version, ivValue, encryptedValue] = value.split(":");
    if (version !== "v1" || !ivValue || !encryptedValue) {
      throw new ApiError(500, "Stored credentials have an invalid format.");
    }
    const key = await encryptionKey();
    try {
      const decrypted = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromBase64Url(ivValue) },
        key,
        fromBase64Url(encryptedValue),
      );
      return new TextDecoder().decode(decrypted);
    } catch {
      throw new ApiError(500, "Stored credentials could not be decrypted.");
    }
  },
};

async function encryptionKey(): Promise<CryptoKey> {
  const configured = process.env['MICROSOFT_TOKEN_ENCRYPTION_KEY'];
  if (!configured) throw new ApiError(503, "Microsoft token encryption is not configured.");
  let raw: Uint8Array;
  try {
    raw = /^[a-f0-9]{64}$/i.test(configured)
      ? new Uint8Array((configured.match(/.{2}/g) ?? []).map((pair) => Number.parseInt(pair, 16)))
      : fromBase64Url(configured.replace(/^base64:/, ""));
  } catch {
    throw new ApiError(503, "Microsoft token encryption is not configured correctly.");
  }
  if (raw.byteLength !== 32) {
    throw new ApiError(503, "Microsoft token encryption requires a 32-byte key.");
  }
  return crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

function base64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function cookieValue(request: Request, name: string): string | null {
  const entries = (request.headers.get("cookie") ?? "").split(";");
  for (const entry of entries) {
    const separator = entry.indexOf("=");
    if (separator < 0) continue;
    if (entry.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(entry.slice(separator + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function secureCookie(name: string, value: string, maxAge: number): string {
  const secure = process.env['NODE_ENV'] === "development" ? "" : "; Secure";
  return `${name}=${encodeURIComponent(value)}; Path=/api/microsoft; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function expiredCookie(name: string): string {
  return secureCookie(name, "", 0);
}

export function sanitiseReturnPath(value: unknown): string {
  return typeof value === "string" && /^\/app\/company-files(?:[?/][^\s]*)?$/.test(value)
    ? value
    : "/app/company-files";
}
