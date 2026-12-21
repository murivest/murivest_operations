import { ApiError } from "./request-auth.server";

export const MICROSOFT_ATTEMPT_COOKIE = "mv_ms_oauth_attempt";

export function requireMicrosoftConfig(): void {
  if (!process.env['MICROSOFT_CLIENT_ID'] || !process.env['MICROSOFT_CLIENT_SECRET']) {
    throw new ApiError(503, "Microsoft OAuth is not configured.");
  }
}

export function microsoftAuthority(): string {
  const raw = process.env['MICROSOFT_AUTHORITY'] || "https://login.microsoftonline.com/common";
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.hostname !== "login.microsoftonline.com") {
    throw new ApiError(503, "Microsoft authority is not configured correctly.");
  }
  return raw.replace(/\/$/, "").replace(/\/oauth2\/v2\.0$/i, "");
}

export function microsoftScopes(): string {
  const configured = (process.env['MICROSOFT_SCOPES'] || "").split(/[\s,]+/).filter(Boolean);
  return Array.from(
    new Set(["offline_access", "User.Read", "Files.ReadWrite.All", ...configured]),
  ).join(" ");
}

export function microsoftRedirectUri(request: Request): string {
  return (
    process.env['MICROSOFT_REDIRECT_URI'] ||
    new URL("/api/microsoft/callback", request.url).toString()
  );
}
