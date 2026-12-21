import { createFileRoute } from "@tanstack/react-router";
import {
  apiErrorResponse,
  jsonResponse,
  readJson,
  serverAdminClient,
  serverAuthClient,
} from "@/server/request-auth.server";

export const Route = createFileRoute("/api/auth/alias-reset")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = await readJson<{ email?: unknown }>(request);
          const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
          if (email && email.length <= 320) {
            const admin = serverAdminClient();
            const { data: alias } = await admin
              .from("staff_login_aliases")
              .select("user_id")
              .eq("alias_email", email)
              .maybeSingle();
            if (alias?.user_id) {
              const { data: profile } = await admin
                .from("profiles")
                .select("email, active")
                .eq("id", alias.user_id)
                .maybeSingle();
              if (profile?.active && profile.email) {
                await serverAuthClient().auth.resetPasswordForEmail(profile.email, {
                  redirectTo: `${new URL(request.url).origin}/auth/reset-password`,
                });
              }
            }
          }
          // Generic success prevents this endpoint from disclosing which
          // secondary aliases or primary addresses exist.
          return jsonResponse({
            message: "If this login is registered, a password-change email has been sent to the primary address.",
          });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
