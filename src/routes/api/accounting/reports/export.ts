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

function fromLabel(value?: string): string {
  return value || "all";
}

export const Route = createFileRoute("/api/accounting/reports/export")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "accounting.reports");
          const body = await readJson<ExportBody>(request);
          const reportKey = body.report || "cfo_dashboard";
          const options: { from?: string; to?: string; preparedBy?: string } = {};
          if (body.from) options.from = body.from;
          if (body.to) options.to = body.to;
          if (auth.user.email) options.preparedBy = auth.user.email;
          const doc = await buildAccountingReport(auth.admin, reportKey, options);
          if (body.format === "json" || !body.format) {
            await auth.admin
              .from("accounting_report_access_logs")
              .insert({
                report_key: reportKey,
                report_label: doc.reportLabel,
                format: "preview",
                period_from: body.from || null,
                period_to: body.to || null,
                filters: {},
                exported: false,
                user_id: auth.userId,
              })
              .then(() => undefined, () => undefined);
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
          await auth.admin
            .from("accounting_report_access_logs")
            .insert({
              report_key: reportKey,
              report_label: doc.reportLabel,
              format,
              period_from: body.from || null,
              period_to: body.to || null,
              filters: { format },
              exported: true,
              saved_to: saved.savedTo,
              user_id: auth.userId,
            })
            .then(() => undefined, () => undefined);
          if (body.save !== false) {
            await auth.admin
              .rpc("accounting_emit_alert", {
                _event_type: "report_exported",
                _title: `Report exported: ${doc.reportLabel}`,
                _body: `${format.toUpperCase()} export by ${auth.user.email || auth.userId} (${fromLabel(body.from)} to ${fromLabel(body.to)}).`,
                _entity_ref: reportKey,
                _severity: "Info",
              })
              .then(() => undefined, () => undefined);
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
