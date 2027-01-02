import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";

import { apiErrorResponse, ApiError, jsonResponse, readJson, requireRequestAuth } from "@/server/request-auth.server";

type JournalLineInput = {
  account_code?: string;
  description?: string;
  division?: string | null;
  country?: string | null;
  property_id?: string | null;
  client_id?: string | null;
  employee_id?: string | null;
  supplier_id?: string | null;
  currency?: string;
  fx_rate?: number | null;
  debit?: number;
  credit?: number;
  reference?: string | null;
  document?: string | null;
};

type ActionBody = {
  action?: string;
  payload?: {
    journalId?: string;
    reason?: string;
    assetId?: string;
    periodMonth?: string;
    journal?: {
      date?: string;
      description?: string;
      division?: string | null;
      country?: string | null;
      property_ref?: string | null;
      client_ref?: string | null;
      employee_ref?: string | null;
      reference?: string | null;
      document?: string | null;
      lines?: JournalLineInput[];
    };
  };
};

function userClient(request: Request) {
  const url = process.env["SUPABASE_URL"] || process.env["SUPABASE_PROJECT_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new ApiError(503, "Supabase authentication is not configured.");
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new ApiError(401, "Sign in again to continue.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

function messageOf(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "Action failed");
  }
  return error instanceof Error ? error.message : "Action failed";
}

export const Route = createFileRoute("/api/accounting/journals/actions")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "accounting.view");
          const body = await readJson<ActionBody>(request);
          const action = body.action || "";
          const payload = body.payload ?? {};
          const client = userClient(request);

          if (action === "create") {
            if (!auth.permissions.includes("accounting.create") && !auth.permissions.includes("accounting.manage")) {
              throw new ApiError(403, "Your role cannot create accounting journals.");
            }
            const journalInput = payload.journal;
            if (!journalInput?.lines?.length) throw new ApiError(400, "Add at least one debit and one credit line.");
            const lines = journalInput.lines;
            for (const line of lines) {
              if (!line.account_code) throw new ApiError(400, "Every journal line needs an account.");
              const debit = Number(line.debit ?? 0);
              const credit = Number(line.credit ?? 0);
              if ((debit > 0 && credit > 0) || (debit <= 0 && credit <= 0)) {
                throw new ApiError(400, "Each line must have either a debit or a credit amount.");
              }
            }
            const { data: journal, error: jErr } = await client
              .from("accounting_journals")
              .insert({
                jv_no: "",
                journal_date: journalInput.date || new Date().toISOString().slice(0, 10),
                description: journalInput.description?.trim() || "Manual journal",
                division: journalInput.division?.trim() || null,
                country: journalInput.country?.trim() || null,
                property_ref: journalInput.property_ref?.trim() || null,
                client_ref: journalInput.client_ref?.trim() || null,
                employee_ref: journalInput.employee_ref?.trim() || null,
                reference: journalInput.reference?.trim() || null,
                document: journalInput.document?.trim() || null,
                status: "draft",
                source_type: "manual",
                created_by: auth.userId,
              })
              .select("id, jv_no")
              .single();
            if (jErr || !journal) throw new ApiError(400, messageOf(jErr));
            const rows = lines.map((line, index) => ({
              journal_id: journal.id,
              line_no: index + 1,
              description: line.description?.trim() || "",
              account_code: line.account_code,
              division: line.division?.trim() || null,
              country: line.country?.trim() || null,
              property_id: line.property_id?.trim() || null,
              client_id: line.client_id?.trim() || null,
              employee_id: line.employee_id?.trim() || null,
              supplier_id: line.supplier_id?.trim() || null,
              currency: line.currency?.trim() || "KES",
              fx_rate: Number(line.fx_rate ?? 0) > 0 ? Number(line.fx_rate) : 1,
              debit_txn: Number(line.debit ?? 0),
              credit_txn: Number(line.credit ?? 0),
              reference: line.reference?.trim() || null,
              document: line.document?.trim() || null,
            }));
            const { error: lErr } = await client.from("accounting_journal_lines").insert(rows);
            if (lErr) {
              await client.from("accounting_journals").delete().eq("id", journal.id);
              throw new ApiError(400, messageOf(lErr));
            }
            const debit = rows.reduce((s, r) => s + r.debit_txn, 0);
            const credit = rows.reduce((s, r) => s + r.credit_txn, 0);
            return jsonResponse({
              journal,
              balanced: Math.abs(debit - credit) < 0.005,
              message: Math.abs(debit - credit) < 0.005 ? "Draft journal created." : "Draft created but the journal is unbalanced.",
            }, 201);
          }

          if (action === "submit") {
            if (!payload.journalId) throw new ApiError(400, "Journal ID is required.");
            const { error } = await client.rpc("accounting_submit_journal", { _journal_id: payload.journalId });
            if (error) throw new ApiError(400, messageOf(error));
            return jsonResponse({ message: "Journal submitted for approval." });
          }
          if (action === "approve") {
            if (!payload.journalId) throw new ApiError(400, "Journal ID is required.");
            const { error } = await client.rpc("accounting_approve_journal", { _journal_id: payload.journalId });
            if (error) throw new ApiError(400, messageOf(error));
            return jsonResponse({ message: "Journal approved." });
          }
          if (action === "reject") {
            if (!payload.journalId) throw new ApiError(400, "Journal ID is required.");
            if (!payload.reason?.trim()) throw new ApiError(400, "A rejection reason is required.");
            const { error } = await client.rpc("accounting_reject_journal", {
              _journal_id: payload.journalId,
              _reason: payload.reason.trim(),
            });
            if (error) throw new ApiError(400, messageOf(error));
            return jsonResponse({ message: "Journal returned to preparer with rejection reason." });
          }
          if (action === "post") {
            if (!payload.journalId) throw new ApiError(400, "Journal ID is required.");
            const { error } = await client.rpc("accounting_post_journal", { _journal_id: payload.journalId });
            if (error) throw new ApiError(400, messageOf(error));
            return jsonResponse({ message: "Journal posted." });
          }
          if (action === "reverse") {
            if (!payload.journalId) throw new ApiError(400, "Journal ID is required.");
            if (!payload.reason?.trim()) throw new ApiError(400, "A reversal reason is required.");
            const { data, error } = await client.rpc("accounting_reverse_journal", {
              _journal_id: payload.journalId,
              _reason: payload.reason.trim(),
            });
            if (error) throw new ApiError(400, messageOf(error));
            return jsonResponse({ reversalId: data, message: "Reversal journal posted." });
          }
          if (action === "create_depreciation") {
            if (!payload.assetId) throw new ApiError(400, "Asset ID is required.");
            const { data, error } = await client.rpc("accounting_depreciation_journal", {
              _asset_id: payload.assetId,
              _period_month: payload.periodMonth || null,
            });
            if (error) throw new ApiError(400, messageOf(error));
            return jsonResponse({ journalId: data, message: "Depreciation journal generated." });
          }
          if (action === "create_fx_revaluation") {
            const periodMonth = payload.periodMonth || new Date().toISOString().slice(0, 10);
            const { data, error } = await client.rpc("accounting_fx_revaluation_journal", {
              _period_month: periodMonth,
            });
            if (error) throw new ApiError(400, messageOf(error));
            return jsonResponse({ journalId: data, message: "FX revaluation journal generated as a draft." });
          }
          if (action === "delete") {
            if (!payload.journalId) throw new ApiError(400, "Journal ID is required.");
            if (
              !auth.permissions.includes("accounting.create") &&
              !auth.permissions.includes("accounting.manage") &&
              auth.role !== "managing_director"
            ) {
              throw new ApiError(403, "Your role cannot delete accounting journals.");
            }
            const { data, error } = await client
              .from("accounting_journals")
              .delete()
              .eq("id", payload.journalId)
              .select("id");
            if (error) throw new ApiError(400, messageOf(error));
            if (!data || data.length === 0) {
              throw new ApiError(400, "Only unposted journals that you are authorised to manage can be deleted.");
            }
            return jsonResponse({ message: "Journal deleted." });
          }
          throw new ApiError(400, "Unknown accounting journal action.");
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
