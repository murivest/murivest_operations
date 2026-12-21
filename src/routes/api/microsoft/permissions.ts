import { createFileRoute } from "@tanstack/react-router";
import { apiErrorResponse, ApiError, jsonResponse, readJson, requireRequestAuth } from "@/server/request-auth.server";
import { storageContext, writeAudit } from "@/server/microsoft-storage.server";

export const Route = createFileRoute("/api/microsoft/permissions")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "files.permissions");
          const fileId = new URL(request.url).searchParams.get("fileId");
          if (!fileId) throw new ApiError(400, "Select a file or folder.");
          const [{ data: staff, error: staffError }, { data: permissions, error: permissionError }] = await Promise.all([
            auth.admin.from("profiles").select("id, full_name, email, job_title").eq("active", true).order("full_name"),
            auth.admin.from("storage_permissions").select("*").or(`file_id.eq.${fileId},folder_id.eq.${fileId}`),
          ]);
          if (staffError || permissionError) throw new ApiError(500, "Could not load access permissions.");
          return jsonResponse({ staff: staff ?? [], permissions: permissions ?? [] });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },

      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "files.permissions");
          const body = await readJson<{
            fileId?: string;
            userId?: string;
            can_view?: boolean;
            can_upload?: boolean;
            can_edit?: boolean;
            can_delete?: boolean;
            can_download?: boolean;
          }>(request);
          if (!body.fileId || !body.userId) throw new ApiError(400, "Select both a staff member and an item.");
          const { data: file } = await auth.admin.from("storage_files").select("*").eq("id", body.fileId).maybeSingle();
          const { data: target } = await auth.admin.from("profiles").select("id, active").eq("id", body.userId).maybeSingle();
          if (!file || !target?.active) throw new ApiError(404, "The staff member or file was not found.");
          const itemKey = file.item_kind === "folder" ? "folder_id" : "file_id";
          const values = {
            user_id: body.userId,
            [itemKey]: body.fileId,
            can_view: body.can_view !== false,
            can_upload: body.can_upload === true,
            can_edit: body.can_edit === true,
            can_delete: body.can_delete === true,
            can_download: body.can_download !== false,
            created_by: auth.userId,
          };
          const { data, error } = await auth.admin
            .from("storage_permissions")
            .upsert(values, { onConflict: itemKey === "file_id" ? "user_id,file_id" : "user_id,folder_id" })
            .select("*")
            .single();
          if (error) throw new ApiError(400, "Could not save this permission. Check for a duplicate user rule.");
          const context = await storageContext(auth, file.connection_id);
          await writeAudit(context, "permissions_updated", file, { target_user_id: body.userId }, request);
          return jsonResponse({ permission: data });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },

      DELETE: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "files.permissions");
          const body = await readJson<{ id?: string }>(request);
          if (!body.id) throw new ApiError(400, "Select a permission to remove.");
          const { data: existing } = await auth.admin.from("storage_permissions").select("*").eq("id", body.id).maybeSingle();
          const { error } = await auth.admin.from("storage_permissions").delete().eq("id", body.id);
          if (error) throw new ApiError(500, "Could not remove this permission.");
          const fileId = existing?.file_id || existing?.folder_id;
          if (fileId) {
            const { data: file } = await auth.admin.from("storage_files").select("*").eq("id", fileId).maybeSingle();
            if (file) {
              const context = await storageContext(auth, file.connection_id);
              await writeAudit(context, "permissions_removed", file, { target_user_id: existing.user_id }, request);
            }
          }
          return jsonResponse({ deleted: true });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
