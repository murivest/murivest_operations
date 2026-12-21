import { createFileRoute } from "@tanstack/react-router";
import { apiErrorResponse, jsonResponse, requireRequestAuth } from "@/server/request-auth.server";

export const Route = createFileRoute("/api/microsoft/status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "files.view");
          const { data, error } = await auth.admin
            .from("storage_connections")
            .select("id, account_email, account_display_name, drive_name, root_item_id, root_path, status, last_synced_at, connected_by")
            .eq("provider", "microsoft")
            .neq("status", "disconnected")
            .order("created_at", { ascending: true });
          if (error) throw error;
          return jsonResponse({ connections: data ?? [] });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
