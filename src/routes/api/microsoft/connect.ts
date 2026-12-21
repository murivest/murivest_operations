import { createFileRoute } from "@tanstack/react-router";
import {
  apiErrorResponse,
  ApiError,
  cryptography,
  jsonResponse,
  readJson,
  requireRequestAuth,
  sanitiseReturnPath,
  secureCookie,
  serverAdminClient,
} from "@/server/request-auth.server";
import {
  MICROSOFT_ATTEMPT_COOKIE,
  microsoftAuthority,
  microsoftRedirectUri,
  microsoftScopes,
  requireMicrosoftConfig,
} from "@/server/microsoft-config.server";

export const Route = createFileRoute("/api/microsoft/connect")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "files.manage");
          const body: { returnTo?: unknown } = await readJson<{ returnTo?: unknown }>(request).catch(() => ({}));
          requireMicrosoftConfig();

          const state = cryptography.randomToken(32);
          const attemptSecret = cryptography.randomToken(32);
          const verifier = cryptography.randomToken(48);
          const challenge = base64Url(
            await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
          );
          const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
          const { data: attempt, error } = await auth.admin
            .from("microsoft_oauth_attempts")
            .insert({
              user_id: auth.userId,
              attempt_secret_hash: await cryptography.sha256(attemptSecret),
              state_hash: await cryptography.sha256(state),
              code_verifier_encrypted: await cryptography.encrypt(verifier),
              return_to: sanitiseReturnPath(body.returnTo),
              expires_at: expiresAt,
            })
            .select("id")
            .single();
          if (error || !attempt) throw new ApiError(500, "Could not start Microsoft connection.");

          const connectUrl = new URL("/api/microsoft/connect", request.url);
          connectUrl.searchParams.set("attempt", `${attempt.id}.${attemptSecret}`);
          connectUrl.searchParams.set("state", state);
          connectUrl.searchParams.set("challenge", challenge);
          return jsonResponse({ connectUrl: connectUrl.toString() });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },

      GET: async ({ request }) => {
        try {
          requireMicrosoftConfig();
          const url = new URL(request.url);
          const attemptKey = url.searchParams.get("attempt") ?? "";
          const [attemptId, attemptSecret] = attemptKey.split(".");
          const challenge = url.searchParams.get("challenge") ?? "";
          if (!isUuid(attemptId) || !attemptSecret || !/^[A-Za-z0-9_-]{40,100}$/.test(challenge)) {
            throw new ApiError(400, "This Microsoft connection link is invalid or incomplete.");
          }

          const admin = serverAdminClient();
          const { data: attempt } = await admin
            .from("microsoft_oauth_attempts")
            .select("id, user_id, attempt_secret_hash, started_at, consumed_at, expires_at")
            .eq("id", attemptId)
            .maybeSingle();
          if (
            !attempt ||
            attempt.consumed_at ||
            attempt.started_at ||
            new Date(attempt.expires_at).getTime() <= Date.now() ||
            attempt.attempt_secret_hash !== (await cryptography.sha256(attemptSecret))
          ) {
            throw new ApiError(400, "This Microsoft connection link has expired. Start again.");
          }
          await admin
            .from("microsoft_oauth_attempts")
            .update({ started_at: new Date().toISOString() })
            .eq("id", attemptId)
            .is("started_at", null);

          const { data: stateRow } = await admin
            .from("microsoft_oauth_attempts")
            .select("state_hash")
            .eq("id", attemptId)
            .single();
          const state = url.searchParams.get("state");
          if (!state || (await cryptography.sha256(state)) !== stateRow?.state_hash) {
            throw new ApiError(400, "The OAuth state could not be verified. Start again.");
          }

          const authority = microsoftAuthority();
          const authorizeUrl = new URL(`${authority}/oauth2/v2.0/authorize`);
          authorizeUrl.searchParams.set("client_id", process.env['MICROSOFT_CLIENT_ID']!);
          authorizeUrl.searchParams.set("response_type", "code");
          authorizeUrl.searchParams.set("redirect_uri", microsoftRedirectUri(request));
          authorizeUrl.searchParams.set("response_mode", "query");
          authorizeUrl.searchParams.set("scope", microsoftScopes());
          authorizeUrl.searchParams.set("state", state);
          authorizeUrl.searchParams.set("code_challenge", challenge);
          authorizeUrl.searchParams.set("code_challenge_method", "S256");
          authorizeUrl.searchParams.set("prompt", "select_account");

          return new Response(null, {
            status: 302,
            headers: {
              Location: authorizeUrl.toString(),
              "Cache-Control": "no-store",
              "Set-Cookie": secureCookie(MICROSOFT_ATTEMPT_COOKIE, attemptKey, 600),
            },
          });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});

function isUuid(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function base64Url(value: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(value)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
