import { createFileRoute } from "@tanstack/react-router";
import { apiErrorResponse, jsonResponse, requireRequestAuth } from "@/server/request-auth.server";
import { synchronisePropertyPortfolio } from "@/server/sanity-properties.server";

export const Route = createFileRoute("/api/properties/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "properties.import");
          const summary = await synchronisePropertyPortfolio(auth.admin, auth.userId);
          await auth.admin.from("audit_logs").insert({
            user_id: auth.userId,
            action: "Property portfolio synchronised",
            module: "properties",
            record_id: summary.runId,
            record_label: `${summary.upserted} imported; ${summary.deactivated} deactivated`,
            new_value: summary.status,
          });
          return jsonResponse(summary, summary.status === "failed" ? 502 : 200);
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
