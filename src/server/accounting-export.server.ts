import { ApiError, type RequestAuth } from "./request-auth.server";
import { encodedMicrosoftRootPath } from "./microsoft-config.server";
import { graphFetch, storageContext } from "./microsoft-storage.server";
import {
  ACCOUNTING_FOLDER_ROOT,
  accountingFolderPath,
} from "./accounting-paths.server";

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function safeFileName(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/_+/g, "_").slice(0, 160);
}

export async function saveReportToLocalFolder(
  folder: string,
  fileName: string,
  bytes: Uint8Array,
): Promise<string | null> {
  try {
    const fs = await import(/* @vite-ignore */ "node:fs/promises");
    const path = await import(/* @vite-ignore */ "node:path");
    const root =
      process.env["ACCOUNTING_REPORT_LOCAL_ROOT"] ||
      "C:\\Users\\MARK\\OneDrive\\Desktop\\MURIVEST_MASTER\\08_FINANCE_AND_ACCOUNTING";
    const targetDir = path.join(root, folder);
    await fs.mkdir(targetDir, { recursive: true });
    const target = path.join(targetDir, fileName);
    await fs.writeFile(target, bytes);
    return target;
  } catch {
    return null;
  }
}

export async function saveReportToOneDriveFolder(
  auth: RequestAuth,
  folder: string,
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<{ path: string; itemId?: string; webUrl?: string } | null> {
  try {
    const context = await storageContext(auth, null);
    const relativePath = `${encodedMicrosoftRootPath()}/08_FINANCE_AND_ACCOUNTING/${folder}/${encodeURIComponent(fileName)}`;
    const response = await graphFetch(
      context,
      `/me/drive/root:/${relativePath}:/content`,
      {
        method: "PUT",
        headers: { "Content-Type": mimeType },
        body: bytes as BodyInit,
      },
    );
    const item = (await response.json()) as { id?: string; webUrl?: string };
    return {
      path: `OneDrive/${ACCOUNTING_FOLDER_ROOT}/${folder}/${fileName}`,
      ...(item.id ? { itemId: item.id } : {}),
      ...(item.webUrl ? { webUrl: item.webUrl } : {}),
    };
  } catch {
    return null;
  }
}

export async function saveAccountingReportFile(
  auth: RequestAuth,
  folder: string,
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<{ saved: boolean; savedTo: string | null; notes: string[] }> {
  const notes: string[] = [];
  const local = await saveReportToLocalFolder(folder, fileName, bytes);
  if (local) return { saved: true, savedTo: local, notes };
  notes.push("Local OneDrive folder is not writable from this server; trying Microsoft OneDrive.");
  const oneDrive = await saveReportToOneDriveFolder(auth, folder, fileName, bytes, mimeType);
  if (oneDrive) return { saved: true, savedTo: oneDrive.path, notes };
  notes.push("No active OneDrive connection or folder write failed; the file is available as a browser download.");
  return { saved: false, savedTo: null, notes };
}

export function reportMimeAndExtension(format: string): { mime: string; ext: string } {
  switch (format) {
    case "pdf":
      return { mime: "application/pdf", ext: "pdf" };
    case "excel":
      return { mime: "application/vnd.ms-excel", ext: "xls" };
    case "csv":
      return { mime: "text/csv;charset=utf-8", ext: "csv" };
    default:
      throw new ApiError(400, "Unsupported accounting export format.");
  }
}

export function accountingFolderDisplay(folder: string): string {
  const full = accountingFolderPath(folder);
  return full;
}
