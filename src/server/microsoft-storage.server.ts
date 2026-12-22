import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ApiError,
  cryptography,
  requestIp,
  type RequestAuth,
} from "./request-auth.server";
import {
  encodedMicrosoftRootPath,
  microsoftAuthority,
  microsoftRootPath,
  microsoftScopes,
} from "./microsoft-config.server";

const GRAPH_ROOT = "https://graph.microsoft.com/v1.0";
const ITEM_SELECT = [
  "id",
  "name",
  "size",
  "file",
  "folder",
  "createdDateTime",
  "lastModifiedDateTime",
  "createdBy",
  "lastModifiedBy",
  "parentReference",
  "webUrl",
  "eTag",
].join(",");

type ConnectionRow = {
  id: string;
  provider: string;
  connected_by: string | null;
  microsoft_account_id: string;
  account_email: string | null;
  account_display_name: string | null;
  drive_id: string | null;
  drive_name: string | null;
  root_item_id: string | null;
  root_path: string | null;
  status: string;
  token_expires_at: string | null;
  last_synced_at: string | null;
  created_at: string;
};

type CredentialsRow = {
  connection_id: string;
  access_token_encrypted: string;
  refresh_token_encrypted: string;
};

type RefreshTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
};

export type StorageContext = {
  auth: RequestAuth;
  admin: SupabaseClient;
  connection: ConnectionRow;
  accessToken: string;
};

export type RemoteIdentity = {
  displayName?: string | null;
  email?: string | null;
};

export type RemoteItem = {
  id: string;
  name: string;
  size?: number;
  file?: { mimeType?: string | null } | null;
  folder?: { childCount?: number } | null;
  createdDateTime?: string;
  lastModifiedDateTime?: string;
  createdBy?: { user?: RemoteIdentity } | null;
  lastModifiedBy?: { user?: RemoteIdentity } | null;
  parentReference?: { id?: string; path?: string; driveId?: string } | null;
  webUrl?: string;
  eTag?: string;
};

export type StoredFile = {
  id: string;
  connection_id: string;
  drive_item_id: string;
  parent_file_id: string | null;
  parent_drive_item_id: string | null;
  name: string;
  item_kind: "file" | "folder";
  extension: string | null;
  path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  web_url: string | null;
  etag: string | null;
  created_by_name: string | null;
  created_by_email: string | null;
  last_modified_by_name: string | null;
  last_modified_by_email: string | null;
  remote_created_at: string | null;
  remote_modified_at: string | null;
};

export async function storageContext(
  auth: RequestAuth,
  connectionId?: string | null,
): Promise<StorageContext> {
  let query = auth.admin
    .from("storage_connections")
    .select("*")
    .eq("provider", "microsoft")
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(1);
  if (connectionId) query = query.eq("id", connectionId);
  const { data: connection, error } = await query.maybeSingle();
  if (error) throw new ApiError(500, "Could not load the Microsoft connection.");
  if (!connection) {
    throw new ApiError(404, "No active Microsoft OneDrive connection is available.");
  }

  const { data: credentials } = await auth.admin
    .from("storage_connection_credentials")
    .select("*")
    .eq("connection_id", connection.id)
    .maybeSingle();
  if (!credentials) throw new ApiError(404, "The Microsoft connection needs to be reconnected.");

  let accessToken = await cryptography.decrypt(
    (credentials as CredentialsRow).access_token_encrypted,
  );
  const expiresAt = connection.token_expires_at
    ? new Date(connection.token_expires_at).getTime()
    : 0;
  if (expiresAt <= Date.now() + 5 * 60 * 1000) {
    accessToken = await refreshConnectionToken(
      auth.admin,
      connection as ConnectionRow,
      credentials as CredentialsRow,
    );
  }
  const context: StorageContext = {
    auth,
    admin: auth.admin,
    connection: connection as ConnectionRow,
    accessToken,
  };
  const configuredRootPath = microsoftRootPath();
  if (context.connection.root_path !== configuredRootPath || !context.connection.root_item_id) {
    const resolved = await graphJson<RemoteItem>(
      context,
      `/me/drive/root:/${encodedMicrosoftRootPath()}?$select=id,name,folder,parentReference`,
    );
    if (!resolved.folder) throw new ApiError(400, "The configured company-files root is not a folder.");
    context.connection.root_item_id = resolved.id;
    context.connection.root_path = configuredRootPath;
    await auth.admin
      .from("storage_connections")
      .update({ root_item_id: resolved.id, root_path: configuredRootPath })
      .eq("id", connection.id);
  }
  return context;
}

async function refreshConnectionToken(
  admin: SupabaseClient,
  connection: ConnectionRow,
  credentials: CredentialsRow,
): Promise<string> {
  const refreshToken = await cryptography.decrypt(credentials.refresh_token_encrypted);
  const response = await fetch(`${microsoftAuthority()}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env['MICROSOFT_CLIENT_ID'] || "",
      client_secret: process.env['MICROSOFT_CLIENT_SECRET'] || "",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      scope: microsoftScopes(),
    }),
  });
  if (!response.ok) {
    await admin
      .from("storage_connections")
      .update({ status: "degraded", last_error: "Microsoft token refresh failed; reconnect required." })
      .eq("id", connection.id);
    throw new ApiError(401, "The Microsoft connection expired. An administrator must reconnect it.");
  }
  const tokens = (await response.json()) as RefreshTokenResponse;
  if (!tokens.access_token) throw new ApiError(502, "Microsoft returned an invalid token response.");
  const nextRefreshToken = tokens.refresh_token || refreshToken;
  const expiresAt = new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000).toISOString();
  const { error } = await admin.from("storage_connection_credentials").update({
    access_token_encrypted: await cryptography.encrypt(tokens.access_token),
    refresh_token_encrypted: await cryptography.encrypt(nextRefreshToken),
  }).eq("connection_id", connection.id);
  if (error) throw new ApiError(500, "Could not save the refreshed Microsoft token.");
  await admin
    .from("storage_connections")
    .update({ token_expires_at: expiresAt, last_error: null })
    .eq("id", connection.id);
  return tokens.access_token;
}

export async function graphFetch(
  context: StorageContext,
  pathOrUrl: string,
  init: RequestInit = {},
): Promise<Response> {
  const url = pathOrUrl.startsWith("https://") ? new URL(pathOrUrl) : new URL(`${GRAPH_ROOT}${pathOrUrl}`);
  if (url.protocol !== "https:" || url.hostname !== "graph.microsoft.com") {
    throw new ApiError(400, "Only Microsoft Graph URLs are accepted.");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${context.accessToken}`);
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    // Do not return Graph response bodies: they can contain account or item
    // details that are not needed by the browser error state.
    console.error("Microsoft Graph request failed", response.status, detail.slice(0, 200));
    if (response.status === 401 || response.status === 403) {
      throw new ApiError(403, "Microsoft denied this OneDrive operation.");
    }
    if (response.status === 404) throw new ApiError(404, "The OneDrive item was not found.");
    if (response.status === 409) throw new ApiError(409, "An item with that name already exists.");
    if (response.status === 429) throw new ApiError(429, "Microsoft is temporarily rate limiting requests.");
    throw new ApiError(502, `Microsoft Graph could not complete the request (${response.status}).`);
  }
  return response;
}

async function graphJson<T>(context: StorageContext, pathOrUrl: string, init?: RequestInit): Promise<T> {
  const response = await graphFetch(context, pathOrUrl, init);
  return (await response.json()) as T;
}

export async function remoteItem(context: StorageContext, itemId?: string | null): Promise<RemoteItem> {
  const useDriveRoot = (!itemId || itemId === "root") && !context.connection.root_item_id;
  const effectiveItemId = !itemId || itemId === "root" ? context.connection.root_item_id : itemId;
  const path = useDriveRoot
    ? `/me/drive/root?$select=${ITEM_SELECT}`
    : `/me/drive/items/${encodeURIComponent(effectiveItemId!)}?$select=${ITEM_SELECT}`;
  const item = await graphJson<RemoteItem>(context, path);
  await assertWithinConfiguredRoot(context, item);
  return item;
}

async function assertWithinConfiguredRoot(context: StorageContext, item: RemoteItem): Promise<void> {
  const configuredRoot = context.connection.root_item_id;
  if (!configuredRoot || configuredRoot === "root") return;
  let current: RemoteItem | undefined = item;
  for (let depth = 0; current && depth < 32; depth += 1) {
    if (current.id === configuredRoot) return;
    const parentId: string | undefined = current.parentReference?.id;
    if (!parentId) break;
    current = await graphJson<RemoteItem>(
      context,
      `/me/drive/items/${encodeURIComponent(parentId)}?$select=id,name,parentReference`,
    );
  }
  throw new ApiError(403, "This item is outside the configured company-files folder.");
}

export async function syncItem(
  context: StorageContext,
  item: RemoteItem,
  parentFileId?: string | null,
): Promise<StoredFile> {
  const nameExtension = item.file ? extensionOf(item.name) : null;
  const values = {
    connection_id: context.connection.id,
    drive_item_id: item.id,
    parent_file_id: parentFileId ?? null,
    parent_drive_item_id: item.parentReference?.id ?? null,
    name: item.name,
    item_kind: item.folder ? "folder" : "file",
    extension: nameExtension,
    path: item.parentReference?.path ? `${item.parentReference.path}/${item.name}` : `/${item.name}`,
    mime_type: item.file?.mimeType ?? null,
    size_bytes: item.size ?? null,
    web_url: item.webUrl ?? null,
    etag: item.eTag ?? null,
    created_by_name: item.createdBy?.user?.displayName ?? null,
    created_by_email: item.createdBy?.user?.email ?? null,
    last_modified_by_name: item.lastModifiedBy?.user?.displayName ?? null,
    last_modified_by_email: item.lastModifiedBy?.user?.email ?? null,
    remote_created_at: item.createdDateTime ?? null,
    remote_modified_at: item.lastModifiedDateTime ?? null,
    synced_at: new Date().toISOString(),
    deleted_at: null,
  };
  const { data, error } = await context.admin
    .from("storage_files")
    .upsert(values, { onConflict: "connection_id,drive_item_id" })
    .select("*")
    .single();
  if (error || !data) throw new ApiError(500, "Could not synchronise the OneDrive item metadata.");
  return data as StoredFile;
}

export async function assertFilePermission(
  context: StorageContext,
  fileId: string,
  action: "view" | "download" | "upload" | "edit" | "delete",
): Promise<void> {
  const { data, error } = await context.admin.rpc("storage_user_can", {
    _user_id: context.auth.userId,
    _file_id: fileId,
    _action: action,
  });
  if (error) throw new ApiError(500, "Could not verify OneDrive item permissions.");
  if (data !== true) throw new ApiError(403, "You do not have permission for this OneDrive action.");
}

export async function getAccessibleItem(
  context: StorageContext,
  itemId: string | null | undefined,
  action: "view" | "download" | "upload" | "edit" | "delete",
): Promise<{ remote: RemoteItem; stored: StoredFile }> {
  const remote = await remoteItem(context, itemId);
  const parent = remote.parentReference?.id
    ? await findStoredByDriveId(context, remote.parentReference.id)
    : null;
  const stored = await syncItem(context, remote, parent?.id ?? null);
  await assertFilePermission(context, stored.id, action);
  return { remote, stored };
}

async function findStoredByDriveId(context: StorageContext, driveItemId: string): Promise<StoredFile | null> {
  const { data } = await context.admin
    .from("storage_files")
    .select("*")
    .eq("connection_id", context.connection.id)
    .eq("drive_item_id", driveItemId)
    .maybeSingle();
  return (data as StoredFile | null) ?? null;
}

export async function listFolder(
  context: StorageContext,
  itemId?: string | null,
  cursor?: string | null,
) {
  const parent = await getAccessibleItem(context, itemId, "view");
  if (parent.stored.item_kind !== "folder") throw new ApiError(400, "Select a folder, not a file.");
  const { data: job } = await context.admin
    .from("storage_sync_jobs")
    .insert({
      connection_id: context.connection.id,
      requested_by: context.auth.userId,
      drive_item_id: parent.remote.id,
      status: "running",
    })
    .select("id")
    .single();
  try {
    const path = cursor || `/me/drive/items/${encodeURIComponent(parent.remote.id)}/children?$top=200&$select=${ITEM_SELECT}`;
    const result = await graphJson<{ value?: RemoteItem[]; "@odata.nextLink"?: string }>(context, path);
    const storedItems: StoredFile[] = [];
    for (const item of result.value ?? []) {
      storedItems.push(await syncItem(context, item, parent.stored.id));
    }
    await context.admin.from("storage_connections").update({ last_synced_at: new Date().toISOString() }).eq("id", context.connection.id);
    if (job?.id) {
      await context.admin.from("storage_sync_jobs").update({
        status: "completed",
        item_count: storedItems.length,
        completed_at: new Date().toISOString(),
      }).eq("id", job.id);
    }
    await writeAudit(context, "folder_listed", parent.stored, { item_count: storedItems.length });
    return {
      connection: publicConnection(context.connection),
      parent: parent.stored,
      items: storedItems,
      nextCursor: result["@odata.nextLink"] ?? null,
    };
  } catch (error) {
    if (job?.id) {
      await context.admin.from("storage_sync_jobs").update({
        status: "failed",
        error_message: error instanceof Error ? error.message.slice(0, 500) : "Sync failed",
        completed_at: new Date().toISOString(),
      }).eq("id", job.id);
    }
    throw error;
  }
}

export async function createFolder(context: StorageContext, parentId: string | null | undefined, name: string) {
  const safeName = validateItemName(name);
  const parent = await getAccessibleItem(context, parentId, "upload");
  const response = await graphJson<RemoteItem>(context, `/me/drive/items/${encodeURIComponent(parent.remote.id)}/children`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: safeName, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }),
  });
  const stored = await syncItem(context, response, parent.stored.id);
  await writeAudit(context, "folder_created", stored, { parent_id: parent.stored.id });
  return stored;
}

export async function uploadFile(
  context: StorageContext,
  parentId: string | null | undefined,
  file: File,
) {
  const safeName = validateItemName(file.name);
  const parent = await getAccessibleItem(context, parentId, "upload");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encodedName = encodeURIComponent(safeName);
  let item: RemoteItem;
  if (bytes.byteLength <= 4 * 1024 * 1024) {
    item = await graphJson<RemoteItem>(
      context,
      `/me/drive/items/${encodeURIComponent(parent.remote.id)}:/${encodedName}:/content`,
      {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: bytes as BodyInit,
      },
    );
  } else {
    const session = await graphJson<{ uploadUrl?: string }>(
      context,
      `/me/drive/items/${encodeURIComponent(parent.remote.id)}:/${encodedName}:/createUploadSession`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace", name: safeName } }),
      },
    );
    if (!session.uploadUrl) throw new ApiError(502, "Microsoft did not create an upload session.");
    const uploadUrl = new URL(session.uploadUrl);
    const trustedUploadHost = ["microsoft.com", "sharepoint.com", "1drv.com"].some(
      (suffix) => uploadUrl.hostname === suffix || uploadUrl.hostname.endsWith(`.${suffix}`),
    );
    if (uploadUrl.protocol !== "https:" || !trustedUploadHost) {
      throw new ApiError(502, "Microsoft returned an invalid upload session URL.");
    }
    const chunkSize = 5 * 1024 * 1024;
    let completed: RemoteItem | null = null;
    for (let start = 0; start < bytes.byteLength; start += chunkSize) {
      const end = Math.min(start + chunkSize, bytes.byteLength);
      const chunk = bytes.slice(start, end);
      const response = await fetch(session.uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Length": String(chunk.byteLength),
          "Content-Range": `bytes ${start}-${end - 1}/${bytes.byteLength}`,
          "Content-Type": "application/octet-stream",
        },
        body: chunk as BodyInit,
      });
      if (!response.ok) throw new ApiError(502, `The large-file upload stopped at byte ${start}.`);
      const payload = (await response.json()) as RemoteItem;
      if (payload.id) completed = payload;
    }
    if (!completed) throw new ApiError(502, "The large-file upload did not return a completed item.");
    item = completed;
  }
  const stored = await syncItem(context, item, parent.stored.id);
  await writeAudit(context, bytes.byteLength > 4 * 1024 * 1024 ? "file_uploaded_session" : "file_uploaded", stored, {
    parent_id: parent.stored.id,
    size_bytes: bytes.byteLength,
  });
  return stored;
}

export async function renameItem(context: StorageContext, itemId: string, name: string) {
  const safeName = validateItemName(name);
  const current = await getAccessibleItem(context, itemId, "edit");
  const remote = await graphJson<RemoteItem>(context, `/me/drive/items/${encodeURIComponent(current.remote.id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(current.remote.eTag ? { "If-Match": current.remote.eTag } : {}) },
    body: JSON.stringify({ name: safeName }),
  });
  const stored = await syncItem(context, remote, current.stored.parent_file_id);
  await writeAudit(context, "item_renamed", stored, { previous_name: current.remote.name });
  return stored;
}

export async function moveItem(context: StorageContext, itemId: string, destinationFolderId: string) {
  const current = await getAccessibleItem(context, itemId, "edit");
  const destination = await getAccessibleItem(context, destinationFolderId, "upload");
  if (destination.stored.item_kind !== "folder") throw new ApiError(400, "The destination must be a folder.");
  if (destination.remote.id === current.remote.id) throw new ApiError(400, "An item cannot be moved into itself.");
  const remote = await graphJson<RemoteItem>(context, `/me/drive/items/${encodeURIComponent(current.remote.id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(current.remote.eTag ? { "If-Match": current.remote.eTag } : {}) },
    body: JSON.stringify({ parentReference: { id: destination.remote.id } }),
  });
  const stored = await syncItem(context, remote, destination.stored.id);
  await writeAudit(context, "item_moved", stored, { destination_id: destination.stored.id });
  return stored;
}

export async function deleteItem(context: StorageContext, itemId: string) {
  const current = await getAccessibleItem(context, itemId, "delete");
  await graphFetch(context, `/me/drive/items/${encodeURIComponent(current.remote.id)}`, { method: "DELETE" });
  await context.admin.from("storage_files").update({ deleted_at: new Date().toISOString() }).eq("id", current.stored.id);
  await writeAudit(context, "item_deleted", current.stored);
}

export async function downloadItem(context: StorageContext, itemId: string, request: Request, preview: boolean) {
  const current = await getAccessibleItem(context, itemId, "download");
  if (current.stored.item_kind !== "file") throw new ApiError(400, "Folders cannot be downloaded.");
  const response = await graphFetch(context, `/me/drive/items/${encodeURIComponent(current.remote.id)}/content`);
  await writeAudit(context, preview ? "file_previewed" : "file_downloaded", current.stored, {}, request);
  const mime = current.stored.mime_type || response.headers.get("content-type") || "application/octet-stream";
  const canPreview = mime === "application/pdf" || /^image\/(?:png|jpe?g|gif|webp|avif)$/i.test(mime);
  const safeName = current.stored.name.replace(/[\r\n"]/g, "_");
  const headers = new Headers({
    "Content-Type": mime,
    "Content-Disposition": `${preview && canPreview ? "inline" : "attachment"}; filename="${safeName}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  const length = response.headers.get("content-length");
  if (length) headers.set("Content-Length", length);
  return new Response(response.body, { status: 200, headers });
}

export async function writeAudit(
  context: StorageContext,
  action: string,
  file?: StoredFile,
  detail: Record<string, unknown> = {},
  request?: Request,
): Promise<void> {
  await context.admin.from("storage_audit_logs").insert({
    connection_id: context.connection.id,
    file_id: file?.id ?? null,
    user_id: context.auth.userId,
    action,
    item_name: file?.name ?? context.connection.drive_name ?? "OneDrive",
    detail,
    ip_address: request ? requestIp(request) : null,
    user_agent: request?.headers.get("user-agent")?.slice(0, 500) ?? null,
  });
}

export function publicConnection(connection: ConnectionRow) {
  return {
    id: connection.id,
    account_email: connection.account_email,
    account_display_name: connection.account_display_name,
    drive_name: connection.drive_name,
    root_item_id: connection.root_item_id,
    root_path: connection.root_path,
    status: connection.status,
    last_synced_at: connection.last_synced_at,
    connected_by: connection.connected_by,
  };
}

function extensionOf(name: string): string | null {
  const index = name.lastIndexOf(".");
  return index > 0 && index < name.length - 1 ? name.slice(index + 1).toLowerCase().slice(0, 20) : null;
}

export function validateItemName(name: string): string {
  const value = name.trim();
  if (!value || value.length > 255 || /[\\/:*?"<>|\u0000-\u001f]/.test(value) || value === "." || value === "..") {
    throw new ApiError(400, "Enter a valid file or folder name without slashes or reserved characters.");
  }
  return value;
}
