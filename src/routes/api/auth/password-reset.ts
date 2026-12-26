import { createFileRoute } from "@tanstack/react-router";

import { requestStaffPasswordReset, PASSWORD_RESET_GENERIC_MESSAGE } from "@/server/password-reset.server";
import { ApiError, jsonResponse, readJson } from "@/server/request-auth.server";

export const Route = createFileRoute("/api/auth/password-reset")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = await readJson<{ email?: unknown }>(request);
          const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
          if (email.length > 320) throw new ApiError(400, "Enter a valid email address.");
          if (email) {
            try {
              await requestStaffPasswordReset(new URL(request.url).origin, email);
            } catch (error) {
              console.error(
                "Password reset request failed",
                error instanceof Error ? error.message : "Unknown error",
              );
            }
          }
          return jsonResponse({ message: PASSWORD_RESET_GENERIC_MESSAGE });
        } catch (error) {
          if (error instanceof ApiError) {
            return jsonResponse({ error: error.message }, error.status);
          }
          return jsonResponse({ message: PASSWORD_RESET_GENERIC_MESSAGE });
        }
      },
    },
  },
});
