import { createFileRoute } from "@tanstack/react-router";

import { apiErrorResponse, ApiError, jsonResponse, readJson, requireRequestAuth } from "@/server/request-auth.server";
import { buildAccountingReport } from "@/server/accounting-reports.server";
import { buildReportCsv, buildReportExcel, buildReportPdf } from "@/server/accounting-pdf.server";
import {
  bytesToBase64,
  reportMimeAndExtension,
  safeFileName,
  saveAccountingReportFile,
} from "@/server/accounting-export.server";

type ExportBody = {
  report?: string;
  format?: "pdf" | "excel" | "csv" | "json";
  from?: string;
  to?: string;
  save?: boolean;
};

export const Route = createFileRoute("/api/accounting/reports/export")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "accounting.reports");
          const body = await readJson<ExportBody>(request);
          const reportKey = body.report || "cfo_dashboard";
          const options: { from?: string; to?: string } = {};
          if (body.from) options.from = body.from;
          if (body.to) options.to = body.to;
          const doc = await buildAccountingReport(auth.admin, reportKey, options);
          if (body.format === "json" || !body.format) {
            return jsonResponse({ document: doc, folder: doc.folder });
          }
          const format = body.format;
          const bytes =
            format === "pdf"
              ? buildReportPdf(doc)
              : format === "excel"
                ? buildReportExcel(doc)
                : buildReportCsv(doc);
          const { mime, ext } = reportMimeAndExtension(format);
          const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 13);
          const period = `${(body.from || "ytd").replace(/-/g, "")}-${(body.to || "current").replace(/-/g, "")}`;
          const fileName = safeFileName(`${reportKey}_${period}_${stamp}.${ext}`);
          let saved = { saved: false as boolean, savedTo: null as string | null, notes: [] as string[] };
          if (body.save !== false) {
            saved = await saveAccountingReportFile(auth, doc.folder, fileName, bytes, mime);
          }
          if (saved.saved) {
            await auth.admin.from("accounting_sync_logs").insert({
              source_system: "accounting_reports",
              entity_type: "report",
              action: `export_${format}`,
              status: "success",
              message: `Saved ${fileName} to ${saved.savedTo}`,
              payload: { report: reportKey, format, folder: doc.folder, fileName },
              created_by: auth.userId,
            });
          }
          return jsonResponse({
            fileName,
            folder: doc.folder,
            folderPath: `08_FINANCE_AND_ACCOUNTING/${doc.folder}`,
            format,
            mimeType: mime,
            contentBase64: bytesToBase64(bytes),
            saved: saved.saved,
            savedTo: saved.savedTo,
            notes: saved.notes,
          });
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
