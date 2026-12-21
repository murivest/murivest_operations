import { createFileRoute } from "@tanstack/react-router";
import { apiErrorResponse, ApiError, jsonResponse, readJson, requireRequestAuth } from "@/server/request-auth.server";
import {
  createFolder,
  listFolder,
  storageContext,
  uploadFile,
} from "@/server/microsoft-storage.server";

export const Route = createFileRoute("/api/microsoft/files/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "files.view");
          const url = new URL(request.url);
          const context = await storageContext(auth, url.searchParams.get("connectionId"));
          const result = await listFolder(
            context,
            url.searchParams.get("itemId"),
            url.searchParams.get("cursor"),
          );
          return jsonResponse(result);
        } catch (error) {
          return apiErrorResponse(error);
        }
      },

      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "files.view");
          const url = new URL(request.url);
          const context = await storageContext(auth, url.searchParams.get("connectionId"));
          const parentId = url.searchParams.get("itemId");
          const contentType = request.headers.get("content-type") ?? "";
          if (contentType.includes("multipart/form-data")) {
            const form = await request.formData();
            const file = form.get("file");
            if (!(file instanceof File)) throw new ApiError(400, "Choose a file to upload.");
            if (file.size > 100 * 1024 * 1024) {
              throw new ApiError(413, "This application accepts uploads up to 100 MB per file.");
            }
            const item = await uploadFile(context, parentId, file);
            return jsonResponse({ item }, 201);
          }
          const body = await readJson<{ operation?: string; name?: string }>(request);
          if (body.operation !== "create_folder" || typeof body.name !== "string") {
            throw new ApiError(400, "Specify the create_folder operation and folder name.");
          }
          const item = await createFolder(context, parentId, body.name);
          return jsonResponse({ item }, 201);
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
