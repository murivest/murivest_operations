import { createFileRoute } from "@tanstack/react-router";
import { apiErrorResponse, ApiError, jsonResponse, requireRequestAuth } from "@/server/request-auth.server";

export const Route = createFileRoute("/api/microsoft/activity")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "files.view");
          const url = new URL(request.url);
          const fileId = url.searchParams.get("fileId");
          if (!auth.permissions.includes("files.audit")) {
            throw new ApiError(403, "Your role cannot review the full file audit history.");
          }
          let query = auth.admin
            .from("storage_audit_logs")
            .select("id, connection_id, file_id, user_id, action, item_name, detail, created_at")
            .order("created_at", { ascending: false })
            .limit(100);
          if (fileId) query = query.eq("file_id", fileId);
          const { data, error } = await query;
          if (error) throw error;
          return jsonResponse({ activity: data ?? [] });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
