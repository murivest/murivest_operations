import { createFileRoute } from "@tanstack/react-router";
import { apiErrorResponse, jsonResponse, requireRequestAuth } from "@/server/request-auth.server";

export const Route = createFileRoute("/api/properties/imported/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "properties.view");
          const url = new URL(request.url);
          const importId = url.searchParams.get("id");
          let query = auth.admin
            .from("imported_properties")
            .select("*, source:sanity_property_sources!imported_properties_source_id_fkey(source_key, display_name)")
            .eq("is_active", true)
            .order("featured", { ascending: false })
            .order("remote_updated_at", { ascending: false, nullsFirst: false })
            .order("title", { ascending: true });
          if (importId) query = query.eq("id", importId).limit(1);
          const [propertiesResult, sourcesResult] = await Promise.all([
            importId ? query : query.limit(5000),
            auth.admin.from("sanity_property_sources").select("source_key, display_name, project_id, dataset, is_active, last_sync_completed_at, last_error").eq("is_active", true).order("display_name"),
          ]);
          if (propertiesResult.error) throw propertiesResult.error;
          if (sourcesResult.error) throw sourcesResult.error;
          if (importId) {
            return jsonResponse({ property: propertiesResult.data?.[0] ?? null });
          }
          return jsonResponse({ properties: propertiesResult.data ?? [], sources: sourcesResult.data ?? [] });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
