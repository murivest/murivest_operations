import { createFileRoute } from "@tanstack/react-router";
import {
  apiErrorResponse,
  ApiError,
  cookieValue,
  cryptography,
  expiredCookie,
  serverAdminClient,
} from "@/server/request-auth.server";
import {
  MICROSOFT_ATTEMPT_COOKIE,
  encodedMicrosoftRootPath,
  microsoftAuthority,
  microsoftRedirectUri,
  microsoftRootPath,
  microsoftScopes,
  requireMicrosoftConfig,
} from "@/server/microsoft-config.server";

export const Route = createFileRoute("/api/microsoft/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          requireMicrosoftConfig();
          const url = new URL(request.url);
          if (url.searchParams.get("error")) return oauthResult(request, false);
          const code = url.searchParams.get("code") ?? "";
          const state = url.searchParams.get("state") ?? "";
          const attemptKey = cookieValue(request, MICROSOFT_ATTEMPT_COOKIE) ?? "";
          const [attemptId, attemptSecret] = attemptKey.split(".");
          if (!code || !state || !attemptId || !attemptSecret) return oauthResult(request, false);

          const admin = serverAdminClient();
          const { data: attempt } = await admin
            .from("microsoft_oauth_attempts")
            .select("*")
            .eq("id", attemptId)
            .maybeSingle();
          if (
            !attempt ||
            attempt.consumed_at ||
            new Date(attempt.expires_at).getTime() <= Date.now() ||
            attempt.attempt_secret_hash !== (await cryptography.sha256(attemptSecret)) ||
            attempt.state_hash !== (await cryptography.sha256(state))
          ) {
            return oauthResult(request, false);
          }

          const verifier = await cryptography.decrypt(attempt.code_verifier_encrypted);
          const tokenResponse = await fetch(`${microsoftAuthority()}/oauth2/v2.0/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: process.env['MICROSOFT_CLIENT_ID']!,
              client_secret: process.env['MICROSOFT_CLIENT_SECRET']!,
              grant_type: "authorization_code",
              code,
              redirect_uri: microsoftRedirectUri(request),
              code_verifier: verifier,
              scope: microsoftScopes(),
            }),
          });
          if (!tokenResponse.ok) {
            console.error("Microsoft token exchange failed", tokenResponse.status);
            return oauthResult(request, false);
          }
          const tokens = (await tokenResponse.json()) as MicrosoftTokenResponse;
          if (!tokens.access_token || !tokens.refresh_token) {
            return oauthResult(request, false);
          }

          const [account, drive] = await Promise.all([
            graphJson<MicrosoftAccount>(
              "https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName",
              tokens.access_token,
            ),
            graphJson<MicrosoftDrive>(
              "https://graph.microsoft.com/v1.0/me/drive?$select=id,name",
              tokens.access_token,
            ),
          ]);
          if (!account.id) return oauthResult(request, false);

          // Resolve the configured company folder immediately so the
          // connection is pinned to the real OneDrive folder before any file
          // listing. Fail the callback clearly if the folder is inaccessible.
          const rootPath = microsoftRootPath();
          let rootFolder: { id?: string; folder?: unknown };
          try {
            rootFolder = await graphJson<{ id?: string; folder?: unknown }>(
              `https://graph.microsoft.com/v1.0/me/drive/root:/${encodedMicrosoftRootPath()}?$select=id,name,folder`,
              tokens.access_token,
            );
          } catch (rootError) {
            console.error(
              "Microsoft OneDrive company folder could not be resolved",
              rootError instanceof Error ? rootError.message : "Unknown error",
            );
            return oauthResult(request, false);
          }
          if (!rootFolder.id || !rootFolder.folder) {
            console.error("Microsoft OneDrive company folder was not found or is not a folder");
            return oauthResult(request, false);
          }

          const connectionValues: Record<string, unknown> = {
            provider: "microsoft",
            connected_by: attempt.user_id,
            microsoft_account_id: account.id,
            microsoft_tenant_id: tokens.tenant_id ?? null,
            account_email: account.mail || account.userPrincipalName || null,
            account_display_name: account.displayName || null,
            drive_id: drive.id ?? null,
            drive_name: drive.name ?? null,
            root_item_id: rootFolder.id,
            root_path: rootPath,
            scopes: (tokens.scope || microsoftScopes()).split(" ").filter(Boolean),
            status: "active",
            token_expires_at: new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000).toISOString(),
            last_error: null,
          };

          const { data: connection, error: connectionError } = await admin
            .from("storage_connections")
            .upsert(connectionValues, { onConflict: "provider,microsoft_account_id" })
            .select("id")
            .single();
          if (connectionError || !connection) throw new ApiError(500, "Could not record the Microsoft connection.");

          const { error: credentialError } = await admin.from("storage_connection_credentials").upsert({
            connection_id: connection.id,
            access_token_encrypted: await cryptography.encrypt(tokens.access_token),
            refresh_token_encrypted: await cryptography.encrypt(tokens.refresh_token),
          });
          if (credentialError) throw new ApiError(500, "Could not secure the Microsoft tokens.");

          await admin
            .from("microsoft_oauth_attempts")
            .update({ consumed_at: new Date().toISOString() })
            .eq("id", attempt.id)
            .is("consumed_at", null);
          await admin.from("storage_audit_logs").insert({
            connection_id: connection.id,
            user_id: attempt.user_id,
            action: "connection_connected",
            item_name: account.displayName || account.mail || account.userPrincipalName || "Microsoft account",
          });

          const destination = new URL(
            typeof attempt.return_to === "string" && attempt.return_to.startsWith("/app/company-files")
              ? attempt.return_to
              : "/app/company-files",
            request.url,
          );
          destination.searchParams.set("microsoft", "connected");
          return redirectWithCookieClear(destination.toString());
        } catch (error) {
          console.error("Microsoft OAuth callback failed", error instanceof Error ? error.message : "Unknown error");
          if (error instanceof ApiError && error.status >= 500) return oauthResult(request, false);
          return apiErrorResponse(error);
        }
      },
    },
  },
});

type MicrosoftTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  tenant_id?: string;
};
type MicrosoftAccount = {
  id?: string;
  displayName?: string;
  mail?: string | null;
  userPrincipalName?: string | null;
};
type MicrosoftDrive = { id?: string; name?: string };

async function graphJson<T>(url: string, accessToken: string): Promise<T> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new ApiError(502, `Microsoft Graph returned ${response.status}.`);
  return (await response.json()) as T;
}

function oauthResult(request: Request, connected: boolean): Response {
  const destination = new URL("/app/company-files", request.url);
  destination.searchParams.set("microsoft", connected ? "connected" : "error");
  return redirectWithCookieClear(destination.toString());
}

function redirectWithCookieClear(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
      "Set-Cookie": expiredCookie(MICROSOFT_ATTEMPT_COOKIE),
    },
  });
}
