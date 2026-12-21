import { createFileRoute } from "@tanstack/react-router";
import {
  apiErrorResponse,
  ApiError,
  jsonResponse,
  readJson,
  serverAdminClient,
  serverAuthClient,
} from "@/server/request-auth.server";

export const Route = createFileRoute("/api/auth/alias-login")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = await readJson<{ email?: unknown; password?: unknown }>(request);
          const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
          const password = typeof body.password === "string" ? body.password : "";
          if (!email || email.length > 320 || !password || password.length > 1024) {
            throw new ApiError(400, "Incorrect email address or password.");
          }

          const admin = serverAdminClient();
          const { data: alias } = await admin
            .from("staff_login_aliases")
            .select("user_id, alias_email")
            .eq("alias_email", email)
            .maybeSingle();
          if (!alias?.user_id) throw new ApiError(401, "Incorrect email address or password.");

          const { data: profile } = await admin
            .from("profiles")
            .select("id, email, active")
            .eq("id", alias.user_id)
            .maybeSingle();
          if (!profile?.active || !profile.email) {
            throw new ApiError(401, "Incorrect email address or password.");
          }

          // Credentials are used only for this immediate Supabase Auth request;
          // they are not logged or persisted by this application.
          const { data, error } = await serverAuthClient().auth.signInWithPassword({
            email: profile.email,
            password,
          });
          if (error || !data.session) {
            throw new ApiError(401, "Incorrect email address or password.");
          }
          return jsonResponse({ session: data.session });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
