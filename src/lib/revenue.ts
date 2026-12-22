// Shared types, labels and display/export helpers for the revenue, commission,
// compensation, performance and career modules.

export const STAGE_LABEL: Record<string, string> = {
  lead: "Lead",
  qualified: "Qualified",
  client_converted: "Client Converted",
  mandate_secured: "Mandate Secured",
  negotiation: "Negotiation",
  due_diligence: "Due Diligence",
  closing: "Closing",
  completed: "Completed",
  lost: "Lost",
  withdrawn: "Withdrawn",
  on_hold: "On Hold",
  cancelled: "Cancelled",
  // legacy stages
  origination: "Origination",
  conversion: "Conversion",
};

export const COMMISSION_STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  pending_attribution_approval: "Pending Attribution Approval",
  pending_collection: "Pending Collection",
  eligible: "Eligible",
  pending_commission_approval: "Pending Commission Approval",
  approved: "Approved",
  partially_paid: "Partially Paid",
  paid: "Paid",
  rejected: "Rejected",
  reversed: "Reversed",
  disputed: "Disputed",
};

export const COLLECTION_STATUS_LABEL: Record<string, string> = {
  pending_verification: "Pending Verification",
  verified: "Verified",
  disputed: "Disputed",
  refunded: "Refunded",
  reversed: "Reversed",
};

export const REVENUE_STATUS_LABEL: Record<string, string> = {
  expected: "Expected",
  invoiced: "Invoiced",
  partially_collected: "Partially Collected",
  fully_collected: "Fully Collected",
  verified: "Verified",
  disputed: "Disputed",
  refunded: "Refunded",
  reversed: "Reversed",
  non_commissionable: "Non-commissionable",
};

export const APPROVAL_STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  pending_approval: "Pending Approval",
  approved: "Approved",
  rejected: "Rejected",
  superseded: "Superseded",
  pending: "Pending",
  completed: "Completed",
  cancelled: "Cancelled",
  active: "Active",
  suspended: "Suspended",
  archived: "Archived",
  paid: "Paid",
};

export const TARGET_TYPE_LABEL: Record<string, string> = {
  revenue: "Revenue contribution",
  leads: "Lead generation",
  conversion: "Client conversion",
  transaction_completion: "Transaction completion",
  property_management_service: "Property management service",
  other: "Other",
};

export const PERIOD_LABEL: Record<string, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  annual: "Annual",
};

export const CLASSIFICATION_LABEL: Record<string, string> = {
  commission_only: "Commission-based",
  salaried: "Salaried employment",
  other: "Other approved arrangement",
};

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  mpesa: "M-Pesa",
  bank_transfer: "Bank Transfer",
  cash: "Cash",
  cheque: "Cheque",
  other: "Other",
};

export const PAYMENT_TERM_LABEL: Record<string, string> = {
  collection: "Collection",
  refund: "Refund",
  reversal: "Reversal",
  adjustment: "Adjustment",
};

export const REQUEST_TYPE_LABEL: Record<string, string> = {
  new_deal: "New Deal",
  attribution_submission: "Attribution Submission",
  attribution_amendment: "Attribution Amendment",
  revenue_verification: "Revenue Verification",
  commission_approval: "Commission Approval",
  commission_payment: "Commission Payment",
  compensation_change: "Compensation Change",
  target_change: "Target Change",
  promotion: "Promotion",
  refund: "Refund",
  reversal: "Reversal",
};

export function statusTone(status: string | null | undefined): "success" | "warning" | "danger" | "info" | "neutral" | "gold" {
  const s = (status || "").toLowerCase();
  if (["verified", "approved", "paid", "completed", "active", "fully_collected", "recorded"].includes(s)) return "success";
  if (["eligible"].includes(s)) return "gold";
  if (["pending", "pending_verification", "pending_approval", "pending_review", "pending_commission_approval", "pending_attribution_approval", "pending_collection", "partially_collected", "partially_paid", "submitted", "invoiced", "draft"].includes(s)) return "warning";
  if (["rejected", "reversed", "disputed", "void", "cancelled", "lost", "withdrawn", "non_commissionable"].includes(s)) return "danger";
  if (["suspended", "on_hold", "refunded", "superseded", "archived"].includes(s)) return "neutral";
  return "info";
}

export const labelize = (value: string | null | undefined) =>
  (value || "—")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

export function periodRange(period: "month" | "quarter" | "year" | "lifetime" | "all") {
  const now = new Date();
  if (period === "lifetime" || period === "all") return { from: null as string | null, to: null as string | null };
  const from = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  if (period === "month") from.setUTCMonth(now.getUTCMonth(), 1);
  if (period === "quarter") from.setUTCMonth(Math.floor(now.getUTCMonth() / 3) * 3, 1);
  const to = now.toISOString().slice(0, 10);
  return { from: from.toISOString().slice(0, 10), to };
}

export function inDateRange(value: string | null | undefined, from: string | null, to: string | null) {
  if (!value) return !from && !to;
  const day = value.slice(0, 10);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) {
    const blob = new Blob(["No data\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const escape = (value: unknown) => {
    const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [
    headers.map(escape).join(","),
    ...rows.map((row) => headers.map((h) => escape(row[h])).join(",")),
  ].join("\n");
  const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function printStatement(title: string, subtitle: string, htmlTable: string) {
  const win = window.open("", "_blank", "noopener,noreferrer,width=1100,height=800");
  if (!win) return;
  win.document.write(`<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #111827; padding: 28px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p { color: #4b5563; margin: 0 0 18px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; text-transform: uppercase; font-size: 10px; letter-spacing: .03em; }
  tr:nth-child(even) td { background: #fafafa; }
</style></head>
<body><h1>${title}</h1><p>${subtitle}</p>${htmlTable}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
}

export function escapeHtml(value: unknown): string {
  return value == null
    ? ""
    : String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function tableHtml(headers: string[], rows: unknown[][]): string {
  return `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
<tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
