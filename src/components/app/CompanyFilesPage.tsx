import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  Check,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  Eye,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  History,
  Loader2,
  MoreHorizontal,
  Move,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { formatDateTime, text } from "@/lib/format";
import { apiRequest, authorisedFetch, jsonRequest } from "@/lib/server-api";
import {
  Cell,
  DataTable,
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  Panel,
  Row,
  SearchInput,
  StatusBadge,
} from "@/components/app/ui-kit";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type MicrosoftConnection = {
  id: string;
  account_email: string | null;
  account_display_name: string | null;
  drive_name: string | null;
  root_item_id: string | null;
  root_path: string | null;
  status: string;
  last_synced_at: string | null;
  connected_by: string | null;
};

export type CompanyFileItem = {
  id: string;
  drive_item_id: string;
  name: string;
  item_kind: "file" | "folder";
  extension: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  created_by_name: string | null;
  last_modified_by_name: string | null;
  remote_modified_at: string | null;
  parent_file_id?: string | null;
  parent_drive_item_id?: string | null;
  path?: string | null;
};

type ConnectionsResponse = { connections: MicrosoftConnection[] };
type FolderResponse = {
  connection: MicrosoftConnection;
  parent: CompanyFileItem;
  items: CompanyFileItem[];
  nextCursor: string | null;
};
type FileFilter = "all" | "folders" | "documents" | "spreadsheets" | "images" | "other";
type StaffMember = {
  id: string;
  full_name: string | null;
  email: string | null;
  job_title: string | null;
};
type StoredPermission = {
  id: string;
  user_id: string;
  file_id: string | null;
  folder_id: string | null;
  can_view: boolean;
  can_upload: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_download: boolean;
};
type FileActivity = {
  id: string;
  action: string;
  item_name: string | null;
  created_at: string;
  file_id: string | null;
  user_id: string | null;
  detail?: Record<string, unknown>;
};
type Breadcrumb = { id: string; name: string };

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

function readableError(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

async function blobResponseError(response: Response, fallback: string) {
  const payload = (await response.json().catch(() => null)) as { error?: unknown } | null;
  if (typeof payload?.error === "string" && payload.error.trim()) {
    return new Error(payload.error);
  }
  return new Error(`${fallback} (${response.status}).`);
}

function filesEndpoint(connectionId: string, itemId?: string | null, cursor?: string | null) {
  const params = new URLSearchParams({ connectionId });
  if (itemId) params.set("itemId", itemId);
  if (cursor) params.set("cursor", cursor);
  return `/api/microsoft/files?${params.toString()}`;
}

function itemEndpoint(connectionId: string, itemId: string, preview = false) {
  const params = new URLSearchParams({ connectionId });
  if (preview) params.set("preview", "true");
  return `/api/microsoft/files/${encodeURIComponent(itemId)}?${params.toString()}`;
}

function validateItemName(value: string) {
  const name = value.trim();
  if (!name) throw new Error("Enter a file or folder name.");
  const hasControlCharacters = Array.from(name).some((character) => character.charCodeAt(0) < 32);
  if (
    name.length > 255 ||
    /[\\/:*?"<>|]/.test(name) ||
    hasControlCharacters ||
    name === "." ||
    name === ".."
  ) {
    throw new Error("Use a valid OneDrive name without slashes or reserved characters.");
  }
  return name;
}

function formatBytes(bytes: number | null) {
  if (bytes === null || !Number.isFinite(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toLocaleString("en-GB", {
    maximumFractionDigits: index === 0 ? 0 : value >= 10 ? 1 : 2,
  })} ${units[index]}`;
}

function extensionOf(item: CompanyFileItem) {
  if (item.extension) return item.extension.toLowerCase().replace(/^\./, "");
  const index = item.name.lastIndexOf(".");
  return index > 0 ? item.name.slice(index + 1).toLowerCase() : "";
}

function itemCategory(item: CompanyFileItem): Exclude<FileFilter, "all"> {
  if (item.item_kind === "folder") return "folders";
  const extension = extensionOf(item);
  const mime = item.mime_type?.toLowerCase() ?? "";
  if (
    mime.startsWith("image/") ||
    ["avif", "bmp", "gif", "heic", "jpeg", "jpg", "png", "svg", "tif", "tiff", "webp"].includes(
      extension,
    )
  ) {
    return "images";
  }
  if (
    /spreadsheet|excel|csv/.test(mime) ||
    ["csv", "ods", "xls", "xlsb", "xlsm", "xlsx"].includes(extension)
  ) {
    return "spreadsheets";
  }
  if (
    /pdf|msword|wordprocessingml|presentation|plain|rtf/.test(mime) ||
    ["doc", "docx", "key", "odp", "odt", "pdf", "ppt", "pptx", "rtf", "txt"].includes(extension)
  ) {
    return "documents";
  }
  return "other";
}

function isPreviewable(item: CompanyFileItem) {
  if (item.item_kind !== "file") return false;
  const extension = extensionOf(item);
  return (
    item.mime_type === "application/pdf" || extension === "pdf" || itemCategory(item) === "images"
  );
}

function ItemTypeIcon({ item }: { item: CompanyFileItem }) {
  const category = itemCategory(item);
  const Icon: LucideIcon =
    item.item_kind === "folder"
      ? Folder
      : category === "images"
        ? FileImage
        : category === "spreadsheets"
          ? FileSpreadsheet
          : category === "documents"
            ? FileText
            : File;
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

function itemTypeLabel(item: CompanyFileItem) {
  if (item.item_kind === "folder") return "Folder";
  const extension = extensionOf(item);
  if (extension) return `${extension.toUpperCase()} file`;
  if (item.mime_type) return item.mime_type;
  return "File";
}

function actionLabel(action: string) {
  return action.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function CompanyFilesPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [activityTarget, setActivityTarget] = useState<CompanyFileItem | "all" | null>(null);

  const connectionsQuery = useQuery({
    queryKey: ["microsoft", "connections"],
    queryFn: () => apiRequest<ConnectionsResponse>("/api/microsoft/status"),
    refetchOnWindowFocus: true,
  });

  const connectMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest<{ connectUrl?: string }>(
        "/api/microsoft/connect",
        jsonRequest("POST", { returnTo: "/app/company-files" }),
      );
      if (!response.connectUrl) {
        throw new Error("Microsoft did not return a connection link. Please try again.");
      }
      window.location.assign(response.connectUrl);
    },
    onError: (error) => {
      toast.error(readableError(error, "Could not start the Microsoft OneDrive connection."));
    },
  });

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("microsoft");
    if (!result) return;
    if (result === "connected") {
      toast.success("Microsoft OneDrive connected successfully.");
      void queryClient.invalidateQueries({ queryKey: ["microsoft", "connections"] });
    } else {
      toast.error("Microsoft OneDrive could not be connected. Please try again.");
    }
    url.searchParams.delete("microsoft");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [queryClient]);

  const connections = connectionsQuery.data?.connections ?? [];
  const selectedConnection =
    connections.find((connection) => connection.id === selectedConnectionId) ??
    connections.find((connection) => connection.status === "active") ??
    connections[0] ??
    null;
  const activeConnection = selectedConnection?.status === "active" ? selectedConnection : null;
  const canManage = can("files.manage");

  const connectButton = canManage ? (
    <Button
      type="button"
      size="sm"
      onClick={() => connectMutation.mutate()}
      disabled={connectMutation.isPending}
    >
      {connectMutation.isPending ? <Loader2 className="animate-spin" /> : <Cloud />}
      {connectMutation.isPending
        ? "Opening Microsoft…"
        : activeConnection
          ? "Reconnect OneDrive"
          : "Connect Microsoft OneDrive"}
    </Button>
  ) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="MURIVEST_MASTER"
        description="Browse and manage live Microsoft OneDrive content. Changes are applied directly to the connected company drive."
        actions={
          <>
            {can("files.audit") ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setActivityTarget("all")}
              >
                <History /> Activity
              </Button>
            ) : null}
            {connectButton}
          </>
        }
      />

      <Panel
        title="Microsoft OneDrive connection"
        description="The account and company folder currently used for live file operations."
        actions={
          connections.length > 1 ? (
            <Select value={selectedConnection?.id ?? ""} onValueChange={setSelectedConnectionId}>
              <SelectTrigger className="w-52" aria-label="Select OneDrive connection">
                <SelectValue placeholder="Select connection" />
              </SelectTrigger>
              <SelectContent>
                {connections.map((connection) => (
                  <SelectItem key={connection.id} value={connection.id}>
                    {connection.drive_name || connection.account_email || "OneDrive connection"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null
        }
      >
        {connectionsQuery.isLoading ? (
          <LoadingState label="Checking Microsoft OneDrive connection…" />
        ) : connectionsQuery.isError ? (
          <div className="space-y-3">
            <EmptyState
              message="Could not check the OneDrive connection."
              hint={readableError(
                connectionsQuery.error,
                "Check your internet connection and try again.",
              )}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => connectionsQuery.refetch()}
            >
              <RefreshCw /> Try again
            </Button>
          </div>
        ) : !selectedConnection ? (
          <EmptyState
            message="Microsoft OneDrive is not connected."
            hint={
              canManage
                ? "Connect a Microsoft account to make the company drive available here."
                : "Ask an administrator to connect the company Microsoft OneDrive account."
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="label-caps">Drive</p>
                <p className="mt-1.5 flex items-center gap-2 font-medium text-foreground">
                  <Cloud className="size-4 text-muted-foreground" />
                  {text(selectedConnection.drive_name)}
                </p>
              </div>
              <div>
                <p className="label-caps">Microsoft account</p>
                <p className="mt-1.5 font-medium text-foreground">
                  {text(
                    selectedConnection.account_display_name || selectedConnection.account_email,
                  )}
                </p>
                {selectedConnection.account_display_name && selectedConnection.account_email ? (
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {selectedConnection.account_email}
                  </p>
                ) : null}
              </div>
              <div>
                <p className="label-caps">Company folder</p>
                <p className="mt-1.5 break-words font-medium text-foreground">
                  {text(selectedConnection.root_path || selectedConnection.drive_name)}
                </p>
              </div>
              <div>
                <p className="label-caps">Last live sync</p>
                <p className="mt-1.5 font-medium text-foreground">
                  {formatDateTime(selectedConnection.last_synced_at)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <StatusBadge
                tone={
                  selectedConnection.status === "active"
                    ? "success"
                    : selectedConnection.status === "degraded"
                      ? "warning"
                      : "neutral"
                }
              >
                {selectedConnection.status === "active" ? <Check className="mr-1 size-3" /> : null}
                {actionLabel(selectedConnection.status)}
              </StatusBadge>
              <span className="text-xs text-muted-foreground">
                Access is verified again for every OneDrive operation.
              </span>
            </div>
          </div>
        )}
      </Panel>

      {activeConnection ? (
        <FolderExplorer
          key={activeConnection.id}
          connection={activeConnection}
          onActivity={(item) => setActivityTarget(item)}
        />
      ) : selectedConnection && !connectionsQuery.isLoading ? (
        <div className="space-y-3">
          <EmptyState
            message="The Microsoft OneDrive connection needs attention."
            hint={
              canManage
                ? "Reconnect the Microsoft account to restore live file access."
                : "This connection is not active. Ask an administrator to reconnect Microsoft OneDrive."
            }
          />
        </div>
      ) : null}

      {can("files.audit") && activityTarget !== null ? (
        <ActivityDialog
          item={activityTarget === "all" ? null : activityTarget}
          onClose={() => setActivityTarget(null)}
        />
      ) : null}
    </div>
  );
}

function FolderExplorer({
  connection,
  onActivity,
}: {
  connection: MicrosoftConnection;
  onActivity: (item: CompanyFileItem) => void;
}) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const rootItemId = connection.root_item_id || "root";
  const [breadcrumbs, setBreadcrumbs] = useState<Breadcrumb[]>([
    { id: rootItemId, name: "MURIVEST_MASTER" },
  ]);
  const currentFolderId = breadcrumbs[breadcrumbs.length - 1]?.id ?? rootItemId;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FileFilter>("all");
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [renameItem, setRenameItem] = useState<CompanyFileItem | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [moveItem, setMoveItem] = useState<CompanyFileItem | null>(null);
  const [destinationFolderId, setDestinationFolderId] = useState("");
  const [deleteItem, setDeleteItem] = useState<CompanyFileItem | null>(null);
  const [previewItem, setPreviewItem] = useState<CompanyFileItem | null>(null);
  const [permissionItem, setPermissionItem] = useState<CompanyFileItem | null>(null);
  const canContribute = can("files.contribute") || can("files.manage");

  const filesQuery = useInfiniteQuery({
    queryKey: ["microsoft", "files", connection.id, currentFolderId],
    queryFn: ({ pageParam }) =>
      apiRequest<FolderResponse>(filesEndpoint(connection.id, currentFolderId, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(currentFolderId),
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });

  const items = useMemo(() => {
    const unique = new Map<string, CompanyFileItem>();
    for (const page of filesQuery.data?.pages ?? []) {
      for (const item of page.items) unique.set(item.drive_item_id, item);
    }
    return [...unique.values()].sort((a, b) => {
      if (a.item_kind !== b.item_kind) return a.item_kind === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
  }, [filesQuery.data]);

  const visibleItems = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return items.filter((item) => {
      if (filter !== "all" && itemCategory(item) !== filter) return false;
      if (!needle) return true;
      return [item.name, item.extension, item.mime_type, item.created_by_name]
        .filter((value): value is string => typeof value === "string")
        .some((value) => value.toLocaleLowerCase().includes(needle));
    });
  }, [filter, items, search]);

  const invalidateFiles = () => {
    void queryClient.invalidateQueries({ queryKey: ["microsoft", "files", connection.id] });
    void queryClient.invalidateQueries({ queryKey: ["microsoft", "connections"] });
    void queryClient.invalidateQueries({ queryKey: ["microsoft", "activity"] });
  };

  const createFolderMutation = useMutation({
    mutationFn: (name: string) =>
      apiRequest<{ item: CompanyFileItem }>(
        filesEndpoint(connection.id, currentFolderId),
        jsonRequest("POST", { operation: "create_folder", name: validateItemName(name) }),
      ),
    onSuccess: () => {
      toast.success("Folder created in OneDrive.");
      setCreateFolderOpen(false);
      setFolderName("");
      invalidateFiles();
    },
    onError: (error) => toast.error(readableError(error, "Could not create this folder.")),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: globalThis.File) => {
      const form = new FormData();
      form.append("file", file);
      return apiRequest<{ item: CompanyFileItem }>(filesEndpoint(connection.id, currentFolderId), {
        method: "POST",
        body: form,
      });
    },
    onSuccess: (_data, file) => {
      toast.success(`${file.name} uploaded to OneDrive.`);
      invalidateFiles();
    },
    onError: (error) => toast.error(readableError(error, "Could not upload this file.")),
  });

  const renameMutation = useMutation({
    mutationFn: ({ item, name }: { item: CompanyFileItem; name: string }) =>
      apiRequest<{ item: CompanyFileItem }>(
        itemEndpoint(connection.id, item.drive_item_id),
        jsonRequest("PATCH", { name: validateItemName(name) }),
      ),
    onSuccess: () => {
      toast.success("OneDrive item renamed.");
      setRenameItem(null);
      invalidateFiles();
    },
    onError: (error) => toast.error(readableError(error, "Could not rename this item.")),
  });

  const moveMutation = useMutation({
    mutationFn: ({ item, destination }: { item: CompanyFileItem; destination: string }) => {
      const destinationId = destination.trim();
      if (!destinationId) throw new Error("Enter the destination folder's OneDrive item ID.");
      return apiRequest<{ item: CompanyFileItem }>(
        itemEndpoint(connection.id, item.drive_item_id),
        jsonRequest("PATCH", { destinationFolderId: destinationId }),
      );
    },
    onSuccess: () => {
      toast.success("Item moved in OneDrive.");
      setMoveItem(null);
      setDestinationFolderId("");
      invalidateFiles();
    },
    onError: (error) => toast.error(readableError(error, "Could not move this item.")),
  });

  const deleteMutation = useMutation({
    mutationFn: (item: CompanyFileItem) =>
      apiRequest<{ deleted: boolean }>(itemEndpoint(connection.id, item.drive_item_id), {
        method: "DELETE",
      }),
    onSuccess: (_data, item) => {
      toast.success(`${item.name} deleted from OneDrive.`);
      setDeleteItem(null);
      invalidateFiles();
    },
    onError: (error) => toast.error(readableError(error, "Could not delete this item.")),
  });

  const downloadMutation = useMutation({
    mutationFn: async (item: CompanyFileItem) => {
      const response = await authorisedFetch(itemEndpoint(connection.id, item.drive_item_id));
      if (!response.ok) throw await blobResponseError(response, "Could not download this file.");
      return { item, blob: await response.blob() };
    },
    onSuccess: ({ item, blob }) => {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = item.name;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      void queryClient.invalidateQueries({ queryKey: ["microsoft", "activity"] });
    },
    onError: (error) => toast.error(readableError(error, "Could not download this file.")),
  });

  function navigateToFolder(item: CompanyFileItem) {
    setBreadcrumbs((current) => [...current, { id: item.drive_item_id, name: item.name }]);
    setSearch("");
    setFilter("all");
  }

  function navigateToBreadcrumb(index: number) {
    setBreadcrumbs((current) => current.slice(0, index + 1));
    setSearch("");
    setFilter("all");
  }

  async function copyCurrentFolderId() {
    try {
      await navigator.clipboard.writeText(currentFolderId);
      toast.success("OneDrive folder ID copied.");
    } catch {
      toast.error("Could not copy the folder ID. Your browser may have blocked clipboard access.");
    }
  }

  function selectUpload(file: globalThis.File | undefined) {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error("This application accepts uploads up to 100 MB per file.");
      return;
    }
    uploadMutation.mutate(file);
  }

  return (
    <section className="space-y-4" aria-label="OneDrive folder explorer">
      <div className="surface rounded-md">
        <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <nav aria-label="Folder breadcrumbs" className="min-w-0">
            <ol className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
              {breadcrumbs.map((breadcrumb, index) => {
                const current = index === breadcrumbs.length - 1;
                return (
                  <li key={`${breadcrumb.id}-${index}`} className="flex min-w-0 items-center gap-1">
                    {index > 0 ? (
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : null}
                    {current ? (
                      <span
                        aria-current="location"
                        className="max-w-64 truncate font-medium text-foreground"
                      >
                        {breadcrumb.name}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigateToBreadcrumb(index)}
                        className="max-w-52 truncate rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {breadcrumb.name}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
          <Button type="button" size="sm" variant="ghost" onClick={copyCurrentFolderId}>
            <Copy /> Copy folder ID
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search loaded files…" />
          <Select value={filter} onValueChange={(value) => setFilter(value as FileFilter)}>
            <SelectTrigger className="w-44" aria-label="Filter files by type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All item types</SelectItem>
              <SelectItem value="folders">Folders</SelectItem>
              <SelectItem value="documents">Documents</SelectItem>
              <SelectItem value="spreadsheets">Spreadsheets</SelectItem>
              <SelectItem value="images">Images</SelectItem>
              <SelectItem value="other">Other files</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => filesQuery.refetch()}
            disabled={filesQuery.isFetching}
          >
            <RefreshCw className={filesQuery.isFetching ? "animate-spin" : undefined} />
            {filesQuery.isFetching && !filesQuery.isFetchingNextPage ? "Refreshing…" : "Refresh"}
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {canContribute ? (
              <>
                <input
                  ref={uploadInputRef}
                  type="file"
                  className="sr-only"
                  aria-label="Choose a file to upload to OneDrive"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    selectUpload(file);
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => uploadInputRef.current?.click()}
                  disabled={uploadMutation.isPending || createFolderMutation.isPending}
                >
                  {uploadMutation.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
                  {uploadMutation.isPending ? "Uploading…" : "Upload"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setCreateFolderOpen(true)}
                  disabled={createFolderMutation.isPending || uploadMutation.isPending}
                >
                  <FolderPlus /> Create folder
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>
          {visibleItems.length === items.length
            ? `${items.length} loaded ${items.length === 1 ? "item" : "items"}`
            : `${visibleItems.length} of ${items.length} loaded items`}
          {filesQuery.hasNextPage ? " · More items are available" : ""}
        </p>
        <p>Folders appear first · Live OneDrive metadata</p>
      </div>

      {filesQuery.isLoading ? (
        <LoadingState label="Loading live OneDrive files…" />
      ) : filesQuery.isError && items.length === 0 ? (
        <div className="space-y-3">
          <EmptyState
            message="Could not load this OneDrive folder."
            hint={readableError(
              filesQuery.error,
              "Try refreshing the folder or reconnecting OneDrive.",
            )}
          />
          <Button type="button" size="sm" variant="outline" onClick={() => filesQuery.refetch()}>
            <RefreshCw /> Try again
          </Button>
        </div>
      ) : (
        <>
          {filesQuery.isError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>
                {readableError(filesQuery.error, "Some OneDrive items could not be refreshed.")}
              </span>
            </div>
          ) : null}

          {visibleItems.length === 0 ? (
            <EmptyState
              message={
                items.length === 0 ? "This OneDrive folder is empty." : "No loaded items match."
              }
              hint={
                items.length === 0
                  ? canContribute
                    ? "Upload a file or create a folder to add content."
                    : "There are no visible files or folders in this location."
                  : filesQuery.hasNextPage
                    ? "Change your filters, clear search, or load the next page."
                    : "Change the file type filter or clear your search."
              }
            />
          ) : (
            <div className="[&_table]:min-w-[1050px]">
              <DataTable
                columns={["Name", "Owner", "Last modified by", "Last modified", "Size", "Type", ""]}
              >
                {visibleItems.map((item) => (
                  <Row key={item.drive_item_id}>
                    <Cell className="min-w-64 max-w-80">
                      <div className="flex items-center gap-2.5">
                        <ItemTypeIcon item={item} />
                        {item.item_kind === "folder" ? (
                          <button
                            type="button"
                            onClick={() => navigateToFolder(item)}
                            className="min-w-0 rounded-sm text-left font-medium text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          >
                            <span className="block truncate">{item.name}</span>
                          </button>
                        ) : isPreviewable(item) ? (
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="min-w-0 rounded-sm text-left font-medium text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          >
                            <span className="block truncate">{item.name}</span>
                          </button>
                        ) : (
                          <span
                            className="min-w-0 truncate font-medium text-foreground"
                            title={item.name}
                          >
                            {item.name}
                          </span>
                        )}
                      </div>
                    </Cell>
                    <Cell muted>{text(item.created_by_name)}</Cell>
                    <Cell muted>{text(item.last_modified_by_name)}</Cell>
                    <Cell muted className="whitespace-nowrap text-xs">
                      {formatDateTime(item.remote_modified_at)}
                    </Cell>
                    <Cell muted className="whitespace-nowrap">
                      {item.item_kind === "folder" ? "—" : formatBytes(item.size_bytes)}
                    </Cell>
                    <Cell>
                      <StatusBadge tone={item.item_kind === "folder" ? "gold" : "neutral"}>
                        {itemTypeLabel(item)}
                      </StatusBadge>
                    </Cell>
                    <Cell className="w-12 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            aria-label={`Actions for ${item.name}`}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          {item.item_kind === "folder" ? (
                            <DropdownMenuItem onSelect={() => navigateToFolder(item)}>
                              <FolderOpen /> Open folder
                            </DropdownMenuItem>
                          ) : (
                            <>
                              {isPreviewable(item) ? (
                                <DropdownMenuItem onSelect={() => setPreviewItem(item)}>
                                  <Eye /> Preview
                                </DropdownMenuItem>
                              ) : null}
                              <DropdownMenuItem onSelect={() => downloadMutation.mutate(item)}>
                                {downloadMutation.isPending &&
                                downloadMutation.variables?.id === item.id ? (
                                  <Loader2 className="animate-spin" />
                                ) : (
                                  <Download />
                                )}
                                Download
                              </DropdownMenuItem>
                            </>
                          )}
                          {item.item_kind === "folder" ? (
                            <DropdownMenuItem
                              onSelect={() => {
                                void navigator.clipboard
                                  .writeText(item.drive_item_id)
                                  .then(() => toast.success("OneDrive folder ID copied."))
                                  .catch(() => toast.error("Could not copy the folder ID."));
                              }}
                            >
                              <Copy /> Copy OneDrive ID
                            </DropdownMenuItem>
                          ) : null}
                          {canContribute ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onSelect={() => {
                                  setRenameItem(item);
                                  setRenameValue(item.name);
                                }}
                              >
                                <Pencil /> Rename
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => {
                                  setMoveItem(item);
                                  setDestinationFolderId("");
                                }}
                              >
                                <Move /> Move to folder…
                              </DropdownMenuItem>
                            </>
                          ) : null}
                          {can("files.permissions") ? (
                            <DropdownMenuItem onSelect={() => setPermissionItem(item)}>
                              <ShieldCheck /> Permissions
                            </DropdownMenuItem>
                          ) : null}
                          {can("files.audit") ? (
                            <DropdownMenuItem onSelect={() => onActivity(item)}>
                              <Activity /> History
                            </DropdownMenuItem>
                          ) : null}
                          {canContribute ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onSelect={() => setDeleteItem(item)}
                              >
                                <Trash2 /> Delete…
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </Cell>
                  </Row>
                ))}
              </DataTable>
            </div>
          )}

          {filesQuery.hasNextPage ? (
            <div className="flex justify-center">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => filesQuery.fetchNextPage()}
                disabled={filesQuery.isFetchingNextPage}
              >
                {filesQuery.isFetchingNextPage ? <Loader2 className="animate-spin" /> : null}
                {filesQuery.isFetchingNextPage ? "Loading next page…" : "Load next page"}
              </Button>
            </div>
          ) : null}
        </>
      )}

      <Dialog
        open={createFolderOpen}
        onOpenChange={(open) => {
          setCreateFolderOpen(open);
          if (!open && !createFolderMutation.isPending) setFolderName("");
        }}
      >
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create OneDrive folder</DialogTitle>
            <DialogDescription>
              Create a new folder inside{" "}
              {breadcrumbs[breadcrumbs.length - 1]?.name ?? "this folder"}.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              createFolderMutation.mutate(folderName);
            }}
          >
            <Field label="Folder name" hint="Do not use slashes or OneDrive reserved characters.">
              <Input
                autoFocus
                required
                maxLength={255}
                value={folderName}
                onChange={(event) => setFolderName(event.target.value)}
                placeholder="e.g. Board reports"
              />
            </Field>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateFolderOpen(false)}
                disabled={createFolderMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createFolderMutation.isPending || !folderName.trim()}>
                {createFolderMutation.isPending ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <FolderPlus />
                )}
                {createFolderMutation.isPending ? "Creating…" : "Create folder"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={renameItem !== null}
        onOpenChange={(open) => {
          if (!open && !renameMutation.isPending) setRenameItem(null);
        }}
      >
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename OneDrive {renameItem?.item_kind ?? "item"}</DialogTitle>
            <DialogDescription>
              Confirm a new name. This changes the item directly in Microsoft OneDrive.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (renameItem) renameMutation.mutate({ item: renameItem, name: renameValue });
            }}
          >
            <Field label="New name">
              <Input
                autoFocus
                required
                maxLength={255}
                value={renameValue}
                onChange={(event) => setRenameValue(event.target.value)}
              />
            </Field>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenameItem(null)}
                disabled={renameMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  renameMutation.isPending ||
                  !renameValue.trim() ||
                  renameValue === renameItem?.name
                }
              >
                {renameMutation.isPending ? <Loader2 className="animate-spin" /> : <Pencil />}
                {renameMutation.isPending ? "Renaming…" : "Confirm rename"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={moveItem !== null}
        onOpenChange={(open) => {
          if (!open && !moveMutation.isPending) {
            setMoveItem(null);
            setDestinationFolderId("");
          }
        }}
      >
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Move {moveItem?.name ?? "item"}</DialogTitle>
            <DialogDescription>
              Confirm an existing destination folder. The item will be moved there in Microsoft
              OneDrive.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (moveItem) {
                moveMutation.mutate({ item: moveItem, destination: destinationFolderId });
              }
            }}
          >
            <Field
              label="Destination folder OneDrive item ID"
              hint="Open the destination in MURIVEST_MASTER and choose Copy folder ID, then paste it here. Enter an existing OneDrive folder ID, not a folder name or web link."
            >
              <Input
                autoFocus
                required
                spellCheck={false}
                value={destinationFolderId}
                onChange={(event) => setDestinationFolderId(event.target.value)}
                placeholder="Paste the destination folder ID"
                className="font-mono text-xs"
              />
            </Field>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setMoveItem(null)}
                disabled={moveMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={moveMutation.isPending || !destinationFolderId.trim()}
              >
                {moveMutation.isPending ? <Loader2 className="animate-spin" /> : <Move />}
                {moveMutation.isPending ? "Moving…" : "Confirm move"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteItem !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteItem(null);
        }}
      >
        <AlertDialogContent className="w-[calc(100%-2rem)] sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {deleteItem?.item_kind === "folder" ? "folder" : "file"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{deleteItem?.name}</span> will be
              deleted from Microsoft OneDrive.
              {deleteItem?.item_kind === "folder"
                ? " Its contents may also be deleted. This action cannot be undone here."
                : " This action cannot be undone here."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteItem) deleteMutation.mutate(deleteItem);
              }}
            >
              {deleteMutation.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />}
              {deleteMutation.isPending ? "Deleting…" : "Delete from OneDrive"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {previewItem ? (
        <PreviewDialog
          key={previewItem.id}
          item={previewItem}
          connectionId={connection.id}
          downloading={
            downloadMutation.isPending && downloadMutation.variables?.id === previewItem.id
          }
          onDownload={() => downloadMutation.mutate(previewItem)}
          onClose={() => setPreviewItem(null)}
        />
      ) : null}

      {can("files.permissions") && permissionItem ? (
        <PermissionsDialog item={permissionItem} onClose={() => setPermissionItem(null)} />
      ) : null}
    </section>
  );
}

function PreviewDialog({
  item,
  connectionId,
  downloading,
  onDownload,
  onClose,
}: {
  item: CompanyFileItem;
  connectionId: string;
  downloading: boolean;
  onDownload: () => void;
  onClose: () => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;
    let active = true;
    setLoading(true);
    setError(null);
    setPreviewUrl(null);

    async function loadPreview() {
      try {
        const response = await authorisedFetch(
          itemEndpoint(connectionId, item.drive_item_id, true),
          {
            signal: controller.signal,
          },
        );
        if (!response.ok) throw await blobResponseError(response, "Could not load this preview.");
        const blob = await response.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      } catch (loadError) {
        if (active && !controller.signal.aborted) {
          setError(readableError(loadError, "Could not load this preview."));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadPreview();
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [connectionId, item]);

  const image = itemCategory(item) === "images";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100%-2rem)] flex-col overflow-hidden sm:max-w-5xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate">{item.name}</DialogTitle>
          <DialogDescription>
            Secure OneDrive preview · {itemTypeLabel(item)} · {formatBytes(item.size_bytes)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-md border border-border bg-muted/40">
          {loading ? (
            <LoadingState label="Loading secure preview…" />
          ) : error ? (
            <div className="p-5">
              <EmptyState message="Preview unavailable" hint={error} />
            </div>
          ) : previewUrl && image ? (
            <img
              src={previewUrl}
              alt={`Preview of ${item.name}`}
              className="max-h-[68vh] max-w-full object-contain p-2"
            />
          ) : previewUrl ? (
            <iframe
              src={previewUrl}
              title={`PDF preview of ${item.name}`}
              className="h-[68vh] min-h-96 w-full bg-card"
            />
          ) : null}
        </div>
        <DialogFooter className="gap-2 sm:items-center sm:justify-between sm:space-x-0">
          <p className="text-left text-xs text-muted-foreground">
            The file is fetched with your authenticated staff session. No access token is added to
            the URL.
          </p>
          <Button type="button" variant="outline" onClick={onDownload} disabled={downloading}>
            {downloading ? <Loader2 className="animate-spin" /> : <Download />}
            {downloading ? "Preparing download…" : "Download"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const CAPABILITIES = [
  { key: "can_view", label: "View" },
  { key: "can_upload", label: "Upload" },
  { key: "can_edit", label: "Edit" },
  { key: "can_delete", label: "Delete" },
  { key: "can_download", label: "Download" },
] as const;
type Capability = (typeof CAPABILITIES)[number]["key"];
type PermissionDraft = Record<Capability, boolean>;
const DEFAULT_PERMISSIONS: PermissionDraft = {
  can_view: true,
  can_upload: false,
  can_edit: false,
  can_delete: false,
  can_download: true,
};

function PermissionsDialog({ item, onClose }: { item: CompanyFileItem; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [staffId, setStaffId] = useState("");
  const [draft, setDraft] = useState<PermissionDraft>(DEFAULT_PERMISSIONS);

  const permissionsQuery = useQuery({
    queryKey: ["microsoft", "permissions", item.id],
    queryFn: () =>
      apiRequest<{ staff: StaffMember[]; permissions: StoredPermission[] }>(
        `/api/microsoft/permissions?${new URLSearchParams({ fileId: item.id }).toString()}`,
      ),
  });

  const saveMutation = useMutation({
    mutationFn: ({ userId, values }: { userId: string; values: PermissionDraft }) =>
      apiRequest<{ permission: StoredPermission }>(
        "/api/microsoft/permissions",
        jsonRequest("POST", { fileId: item.id, userId, ...values }),
      ),
    onSuccess: () => {
      toast.success("Item access permissions saved.");
      setStaffId("");
      setDraft(DEFAULT_PERMISSIONS);
      void queryClient.invalidateQueries({ queryKey: ["microsoft", "permissions", item.id] });
      void queryClient.invalidateQueries({ queryKey: ["microsoft", "activity"] });
    },
    onError: (error) => toast.error(readableError(error, "Could not save this permission.")),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ deleted: boolean }>("/api/microsoft/permissions", jsonRequest("DELETE", { id })),
    onSuccess: () => {
      toast.success("Custom item access removed. Role access now applies.");
      void queryClient.invalidateQueries({ queryKey: ["microsoft", "permissions", item.id] });
      void queryClient.invalidateQueries({ queryKey: ["microsoft", "activity"] });
    },
    onError: (error) => toast.error(readableError(error, "Could not remove this permission.")),
  });

  const staff = permissionsQuery.data?.staff ?? [];
  const permissions = permissionsQuery.data?.permissions ?? [];

  function selectStaff(userId: string) {
    setStaffId(userId);
    const existing = permissions.find((permission) => permission.user_id === userId);
    setDraft(
      existing
        ? {
            can_view: existing.can_view,
            can_upload: existing.can_upload,
            can_edit: existing.can_edit,
            can_delete: existing.can_delete,
            can_download: existing.can_download,
          }
        : DEFAULT_PERMISSIONS,
    );
  }

  function setCapability(capability: Capability, checked: boolean) {
    setDraft((current) => {
      if (capability === "can_view" && !checked) {
        return {
          can_view: false,
          can_upload: false,
          can_edit: false,
          can_delete: false,
          can_download: false,
        };
      }
      if (capability !== "can_view" && checked) {
        return { ...current, can_view: true, [capability]: true };
      }
      return { ...current, [capability]: checked };
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Access permissions · {item.name}</DialogTitle>
          <DialogDescription>
            Set staff-specific controls for this {item.item_kind}. These rules override role access
            {item.item_kind === "folder" ? " for this folder and its contents" : ""}.
          </DialogDescription>
        </DialogHeader>

        {permissionsQuery.isLoading ? (
          <LoadingState label="Loading staff and permissions…" />
        ) : permissionsQuery.isError ? (
          <div className="space-y-3">
            <EmptyState
              message="Could not load item permissions."
              hint={readableError(permissionsQuery.error, "Try opening permissions again.")}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => permissionsQuery.refetch()}
            >
              <RefreshCw /> Try again
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-4 rounded-md border border-border bg-muted/30 p-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Add or update staff access
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Download, upload, edit and delete access also require View access.
                </p>
              </div>
              <Field label="Staff member">
                <Select value={staffId} onValueChange={selectStaff}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a member of staff" />
                  </SelectTrigger>
                  <SelectContent>
                    {staff.map((member) => (
                      <SelectItem key={member.id} value={member.id}>
                        {member.full_name || member.email || "Staff member"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <fieldset disabled={!staffId || saveMutation.isPending} className="space-y-3">
                <legend className="label-caps">Item capabilities</legend>
                <div className="grid gap-2 sm:grid-cols-5">
                  {CAPABILITIES.map((capability) => (
                    <label
                      key={capability.key}
                      htmlFor={`permission-${capability.key}`}
                      className="flex cursor-pointer items-center gap-2 rounded-sm border border-border bg-background px-3 py-2 text-sm"
                    >
                      <Checkbox
                        id={`permission-${capability.key}`}
                        checked={draft[capability.key]}
                        onCheckedChange={(checked) =>
                          setCapability(capability.key, checked === true)
                        }
                      />
                      {capability.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={!staffId || saveMutation.isPending}
                  onClick={() => saveMutation.mutate({ userId: staffId, values: draft })}
                >
                  {saveMutation.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
                  {saveMutation.isPending ? "Saving…" : "Save staff access"}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Custom staff rules</h3>
                <p className="text-xs text-muted-foreground">
                  Staff not listed here inherit their standard role permissions.
                </p>
              </div>
              {permissions.length === 0 ? (
                <EmptyState
                  message="No custom access rules for this item."
                  hint="Select a staff member above to add a rule."
                />
              ) : (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {permissions.map((permission) => {
                    const member = staff.find((candidate) => candidate.id === permission.user_id);
                    const enabled = CAPABILITIES.filter((capability) => permission[capability.key]);
                    return (
                      <li
                        key={permission.id}
                        className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            {member?.full_name ||
                              member?.email ||
                              "Former or inactive staff member"}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {member?.job_title || member?.email || "Custom item access"}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {enabled.length ? (
                              enabled.map((capability) => (
                                <StatusBadge key={capability.key} tone="info">
                                  {capability.label}
                                </StatusBadge>
                              ))
                            ) : (
                              <StatusBadge tone="danger">No access</StatusBadge>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => selectStaff(permission.user_id)}
                          >
                            <Pencil /> Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            disabled={removeMutation.isPending}
                            onClick={() => removeMutation.mutate(permission.id)}
                          >
                            {removeMutation.isPending &&
                            removeMutation.variables === permission.id ? (
                              <Loader2 className="animate-spin" />
                            ) : (
                              <Trash2 />
                            )}
                            Remove
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ActivityDialog({ item, onClose }: { item: CompanyFileItem | null; onClose: () => void }) {
  const query = useQuery({
    queryKey: ["microsoft", "activity", item?.id ?? "all"],
    queryFn: () => {
      const queryString = item ? `?${new URLSearchParams({ fileId: item.id }).toString()}` : "";
      return apiRequest<{ activity: FileActivity[] }>(`/api/microsoft/activity${queryString}`);
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[88vh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {item ? `File history · ${item.name}` : "MURIVEST_MASTER activity"}
          </DialogTitle>
          <DialogDescription>
            {item
              ? "Recorded OneDrive operations for this item."
              : "The latest recorded OneDrive connection, file and access-control operations."}
          </DialogDescription>
        </DialogHeader>
        {query.isLoading ? (
          <LoadingState label="Loading file activity…" />
        ) : query.isError ? (
          <div className="space-y-3">
            <EmptyState
              message="Could not load MURIVEST_MASTER activity."
              hint={readableError(query.error, "Try opening the activity log again.")}
            />
            <Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>
              <RefreshCw /> Try again
            </Button>
          </div>
        ) : (query.data?.activity ?? []).length === 0 ? (
          <EmptyState
            message="No file activity recorded yet."
            hint={
              item
                ? "Operations on this item will appear here."
                : "OneDrive operations will appear here."
            }
          />
        ) : (
          <ol className="divide-y divide-border rounded-md border border-border">
            {(query.data?.activity ?? []).map((entry) => (
              <li key={entry.id} className="flex items-start gap-3 p-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-sm bg-muted">
                  {entry.action.includes("permission") ? (
                    <ShieldCheck className="size-4 text-muted-foreground" />
                  ) : entry.action.includes("folder") ? (
                    <Folder className="size-4 text-muted-foreground" />
                  ) : entry.action.includes("connection") ? (
                    <Cloud className="size-4 text-muted-foreground" />
                  ) : (
                    <FileText className="size-4 text-muted-foreground" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-foreground">
                      {actionLabel(entry.action)}
                    </p>
                    <StatusBadge
                      tone={
                        entry.action.includes("deleted") || entry.action.includes("removed")
                          ? "danger"
                          : entry.action.includes("created") ||
                              entry.action.includes("uploaded") ||
                              entry.action.includes("connected")
                            ? "success"
                            : "neutral"
                      }
                    >
                      OneDrive
                    </StatusBadge>
                  </div>
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">
                    {text(entry.item_name)}
                  </p>
                </div>
                <time
                  dateTime={entry.created_at}
                  className="shrink-0 text-xs text-muted-foreground"
                >
                  {formatDateTime(entry.created_at)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
