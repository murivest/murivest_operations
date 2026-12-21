import { createFileRoute } from "@tanstack/react-router";
import { apiErrorResponse, ApiError, jsonResponse, readJson, requireRequestAuth } from "@/server/request-auth.server";
import {
  deleteItem,
  downloadItem,
  moveItem,
  renameItem,
  storageContext,
} from "@/server/microsoft-storage.server";

export const Route = createFileRoute("/api/microsoft/files/$itemId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const auth = await requireRequestAuth(request, "files.view");
          const url = new URL(request.url);
          const context = await storageContext(auth, url.searchParams.get("connectionId"));
          return await downloadItem(
            context,
            params.itemId,
            request,
            url.searchParams.get("preview") === "true",
          );
        } catch (error) {
          return apiErrorResponse(error);
        }
      },

      PATCH: async ({ request, params }) => {
        try {
          const auth = await requireRequestAuth(request, "files.view");
          const url = new URL(request.url);
          const context = await storageContext(auth, url.searchParams.get("connectionId"));
          const body = await readJson<{ name?: unknown; destinationFolderId?: unknown }>(request);
          let item;
          if (typeof body.name === "string") {
            item = await renameItem(context, params.itemId, body.name);
          } else if (typeof body.destinationFolderId === "string") {
            item = await moveItem(context, params.itemId, body.destinationFolderId);
          } else {
            throw new ApiError(400, "Provide a new name or destination folder.");
          }
          return jsonResponse({ item });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },

      DELETE: async ({ request, params }) => {
        try {
          const auth = await requireRequestAuth(request, "files.view");
          const url = new URL(request.url);
          const context = await storageContext(auth, url.searchParams.get("connectionId"));
          await deleteItem(context, params.itemId);
          return jsonResponse({ deleted: true });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
