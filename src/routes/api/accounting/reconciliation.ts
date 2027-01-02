import { createFileRoute } from "@tanstack/react-router";

import { apiErrorResponse, ApiError, jsonResponse, readJson, requireRequestAuth } from "@/server/request-auth.server";

type ReconBody = {
  action?: string;
  account_code?: string;
  source?: string;
  csv?: string;
  txnId?: string;
  lineId?: string;
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (ch === "," && !quoted) {
      out.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

function parseAmount(raw: string): number {
  const cleaned = String(raw ?? "").replace(/[, ]/g, "").replace(/^\((.*)\)$/, "-$1");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseDate(raw: string): string {
  const value = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const m = value.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    const day = m[1]!.padStart(2, "0");
    const month = m[2]!.padStart(2, "0");
    return `${m[3]}-${month}-${day}`;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
}

function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export const Route = createFileRoute("/api/accounting/reconciliation")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "accounting.view");
          const body = await readJson<ReconBody>(request);
          const action = body.action || "auto_match";
          const canWrite =
            auth.permissions.includes("accounting.create") ||
            auth.permissions.includes("accounting.manage") ||
            auth.role === "managing_director";
          if (action !== "auto_match" && !canWrite) {
            throw new ApiError(403, "Your role cannot update bank reconciliation records.");
          }
          const admin = auth.admin;

          if (action === "import") {
            if (!canWrite) throw new ApiError(403, "Not authorised to import statements.");
            const accountCode = (body.account_code || "").trim();
            const source = (body.source || "bank_csv").trim();
            if (!accountCode) throw new ApiError(400, "Select the bank/M-Pesa account for the statement.");
            if (!body.csv || !body.csv.trim()) throw new ApiError(400, "Paste or upload a CSV statement.");
            const lines = body.csv
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean);
            if (lines.length === 0) throw new ApiError(400, "The CSV statement is empty.");
            const headers = parseCsvLine(lines[0]!).map((h) => h.toLowerCase());
            const isHeader = headers.some((h) => ["date", "transaction_date", "amount", "reference", "description", "narration"].includes(h));
            const idx = (names: string[], fallback: number) => {
              for (const name of names) {
                const i = headers.indexOf(name);
                if (i >= 0) return i;
              }
              return fallback;
            };
            const dateIdx = isHeader ? idx(["date", "transaction_date", "value_date", "posting_date"], 0) : 0;
            const refIdx = isHeader ? idx(["reference", "ref", "receipt", "transaction_code", "mpesa_code"], 1) : 1;
            const descIdx = isHeader ? idx(["description", "narrative", "details", "particulars"], 2) : 2;
            const amountIdx = isHeader ? idx(["amount", "value", "credit", "debit"], 3) : 3;
            const extIdx = isHeader ? idx(["external_id", "transaction_id", "txn_id", "receipt_no"], -1) : -1;
            const rows = (isHeader ? lines.slice(1) : lines).map((line, index) => {
              const cols = parseCsvLine(line);
              const date = parseDate(cols[dateIdx] ?? "");
              const reference = (cols[refIdx] ?? "").trim() || null;
              const description = (cols[descIdx] ?? "").trim();
              const amount = parseAmount(cols[amountIdx] ?? "0");
              const externalId =
                (extIdx >= 0 ? (cols[extIdx] ?? "").trim() : "") ||
                `IMP-${simpleHash(`${accountCode}|${date}|${amount}|${reference ?? ""}|${index}`)}`;
              return {
                account_code: accountCode,
                transaction_date: date,
                reference,
                description: description || reference || "Imported statement transaction",
                amount,
                currency: "KES",
                source,
                external_id: externalId,
                match_status: "unmatched",
                raw: { cols, line },
                imported_by: auth.userId,
              };
            }).filter((r) => r.amount !== 0);
            if (rows.length === 0) throw new ApiError(400, "No valid transactions with non-zero amounts were found.");
            const { error } = await admin
              .from("accounting_bank_transactions")
              .upsert(rows, { onConflict: "source,external_id" });
            if (error) throw new ApiError(400, error.message);
            const { data: matched, error: matchError } = await admin.rpc("accounting_auto_match_bank_transactions");
            if (matchError) throw new ApiError(400, matchError.message);
            await admin.from("accounting_sync_logs").insert({
              source_system: "bank_reconciliation",
              entity_type: "bank_statement",
              action: "import_statement",
              status: "success",
              message: `Imported ${rows.length} statement line(s) for ${accountCode}; matched ${matched ?? 0}.`,
              payload: { accountCode, source, imported: rows.length, matched: matched ?? 0 },
              created_by: auth.userId,
            });
            return jsonResponse({ imported: rows.length, matched: Number(matched ?? 0), message: `Imported ${rows.length} transaction(s) and matched ${matched ?? 0}.` });
          }

          if (action === "auto_match") {
            const { data, error } = await admin.rpc("accounting_auto_match_bank_transactions");
            if (error) throw new ApiError(400, error.message);
            return jsonResponse({ matched: Number(data ?? 0), message: `Auto-match matched ${data ?? 0} transaction(s).` });
          }

          if (action === "match" || action === "unmatch" || action === "ignore") {
            if (!body.txnId) throw new ApiError(400, "Transaction ID is required.");
            if (action === "match") {
              if (!body.lineId) throw new ApiError(400, "Select the matching journal line.");
              const { data: line, error: lineError } = await admin
                .from("accounting_journal_lines")
                .select("id, journal_id, account_code")
                .eq("id", body.lineId)
                .maybeSingle();
              if (lineError || !line) throw new ApiError(400, "Journal line not found.");
              const { error } = await admin
                .from("accounting_bank_transactions")
                .update({
                  matched_line_id: line.id,
                  matched_journal_id: line.journal_id,
                  match_status: "matched",
                  match_rule: "manual",
                  updated_at: new Date().toISOString(),
                })
                .eq("id", body.txnId);
              if (error) throw new ApiError(400, error.message);
              return jsonResponse({ message: "Transaction matched to journal line." });
            }
            const { error } = await admin
              .from("accounting_bank_transactions")
              .update({
                matched_line_id: null,
                matched_journal_id: null,
                match_status: action === "ignore" ? "ignored" : "unmatched",
                match_rule: action === "ignore" ? "ignored_by_user" : null,
                updated_at: new Date().toISOString(),
              })
              .eq("id", body.txnId);
            if (error) throw new ApiError(400, error.message);
            return jsonResponse({ message: action === "ignore" ? "Transaction ignored." : "Transaction unmatched." });
          }

          if (action === "run_alerts") {
            const { data, error } = await admin.rpc("accounting_run_alert_scan");
            if (error) throw new ApiError(400, error.message);
            return jsonResponse({ alerts: Number(data ?? 0), message: `Alert scan generated ${data ?? 0} new alert(s).` });
          }

          throw new ApiError(400, "Unknown reconciliation action.");
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
