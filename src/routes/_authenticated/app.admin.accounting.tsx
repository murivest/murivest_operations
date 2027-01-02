import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { AlertTriangle, Bell, CheckCircle2, Download, FileText, Plus, RefreshCw, Send, Trash2, Upload, XCircle } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { apiRequest, jsonRequest } from "@/lib/server-api";
import { newTables } from "@/lib/queries";
import {
  ACCOUNTING_REGISTER_TYPES,
  ACCOUNTING_REPORT_OPTIONS,
  ACCOUNTING_STATUS_LABEL,
  base64ToBlob,
  formatAccountingMoney,
} from "@/lib/accounting";
import {
  Cell, DataTable, EmptyState, Field, LoadingState, PageHeader, Panel, Row, StatCard, StatusBadge, statusTone,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AnalyticsTab as AccountingAnalytics, DrillPanel, type AnalyticsContext, type DrillState } from "@/components/accounting/AccountingCharts";

export const Route = createFileRoute("/_authenticated/app/admin/accounting")({
  component: AccountingPage,
});

const TABS = [
  ["overview", "Dashboard"], ["analytics", "Charts & Analytics"], ["journals", "Journals"], ["approvals", "Approvals"],
  ["reconciliation", "Bank Reconciliation"], ["accounts", "Chart of Accounts"], ["registers", "Registers"], ["documents", "Document Vault"], ["reports", "Reports"],
  ["setup", "Setup & FX"], ["checks", "Checks"], ["close", "Month Close"], ["alerts", "Alerts & Logs"],
] as const;
type Tab = (typeof TABS)[number][0];

function AccountingPage() {
  const { can, profile } = useAuth();
  const allowed = can("accounting.view") || can("accounting.reports") || can("accounting.audit") || can("accounting.manage");
  const [tab, setTab] = useState<Tab>("overview");
  if (!allowed) return <EmptyState message="Accounting is restricted to authorised finance roles." hint="Ask the Managing Director for accounting.view permission." />;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounting & Financial Reports"
        description={`Double-entry accounting for Murivest Group Ltd. Reporting currency KES. Signed in as ${profile?.full_name || profile?.email || "staff"}.`}
      />
      <div className="flex flex-wrap gap-1 rounded-md border border-border bg-muted/40 p-1" role="tablist">
        {TABS.map(([key, label]) => (
          <Button key={key} type="button" size="sm" variant={tab === key ? "default" : "ghost"} onClick={() => setTab(key)}>
            {label}
          </Button>
        ))}
      </div>
      {tab === "overview" ? <OverviewTab /> : null}
      {tab === "analytics" ? <ChartsTab /> : null}
      {tab === "journals" ? <JournalsTab mode="all" /> : null}
      {tab === "approvals" ? <JournalsTab mode="approvals" /> : null}
      {tab === "reconciliation" ? <ReconciliationTab /> : null}
      {tab === "accounts" ? <AccountsTab /> : null}
      {tab === "registers" ? <RegistersTab /> : null}
      {tab === "documents" ? <DocumentsTab /> : null}
      {tab === "reports" ? <ReportsTab /> : null}
      {tab === "setup" ? <SetupTab /> : null}
      {tab === "checks" ? <ChecksTab /> : null}
      {tab === "close" ? <CloseTab /> : null}
      {tab === "alerts" ? <AlertsTab /> : null}
    </div>
  );
}

async function fetchAllRows(table: string, select = "*", order?: { column: string; ascending?: boolean }) {
  const rows: any[] = [];
  const page = 1000;
  for (let from = 0; from < 20000; from += page) {
    let query = newTables.from(table).select(select).range(from, from + page - 1);
    if (order) query = query.order(order.column, { ascending: order.ascending ?? false });
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return rows;
}

function useAccountingQueries() {
  return {
    settings: useQuery({ queryKey: ["accounting-settings"], queryFn: async () => (await newTables.from("accounting_settings").select("*").eq("id", 1).maybeSingle()).data ?? null }),
    accounts: useQuery({ queryKey: ["accounting-accounts"], queryFn: () => fetchAllRows("accounting_accounts", "*", { column: "code", ascending: true }) }),
    classes: useQuery({ queryKey: ["accounting-classes"], queryFn: () => fetchAllRows("accounting_reporting_classes", "*", { column: "sort_order", ascending: true }) }),
    fx: useQuery({ queryKey: ["accounting-fx"], queryFn: () => fetchAllRows("accounting_fx_rates", "*", { column: "period_month", ascending: false }) }),
    journals: useQuery({ queryKey: ["accounting-journals"], queryFn: () => fetchAllRows("accounting_journals", "*", { column: "journal_date", ascending: false }) }),
    lines: useQuery({ queryKey: ["accounting-lines"], queryFn: () => fetchAllRows("accounting_journal_lines_full") }),
    checks: useQuery({ queryKey: ["accounting-checks"], queryFn: async () => { const { data, error } = await newTables.rpc("accounting_validation_checks"); if (error) throw error; return (data ?? []) as any[]; } }),
    registers: useQuery({ queryKey: ["accounting-registers"], queryFn: () => fetchAllRows("accounting_registers", "*", { column: "created_at", ascending: false }) }),
    assets: useQuery({ queryKey: ["accounting-assets"], queryFn: () => fetchAllRows("accounting_fixed_assets", "*", { column: "created_at", ascending: false }) }),
    budgets: useQuery({ queryKey: ["accounting-budgets"], queryFn: () => fetchAllRows("accounting_budgets", "*", { column: "period_month", ascending: false }) }),
    closes: useQuery({ queryKey: ["accounting-closes"], queryFn: () => fetchAllRows("accounting_period_closes", "*", { column: "period_month", ascending: false }) }),
    syncLogs: useQuery({ queryKey: ["accounting-sync-logs"], queryFn: () => fetchAllRows("accounting_sync_logs", "*", { column: "created_at", ascending: false }) }),
    bankTxns: useQuery({ queryKey: ["accounting-bank-txns"], queryFn: () => fetchAllRows("accounting_bank_transactions", "*", { column: "transaction_date", ascending: false }) }),
    notifications: useQuery({ queryKey: ["accounting-notifications"], queryFn: () => fetchAllRows("accounting_notification_logs", "*", { column: "created_at", ascending: false }) }),
    reportLogs: useQuery({ queryKey: ["accounting-report-logs"], queryFn: () => fetchAllRows("accounting_report_access_logs", "*", { column: "created_at", ascending: false }) }),
    auditLogs: useQuery({ queryKey: ["accounting-audit-logs"], queryFn: () => fetchAllRows("accounting_audit_logs", "*", { column: "created_at", ascending: false }) }),
    documents: useQuery({ queryKey: ["accounting-documents"], queryFn: () => fetchAllRows("accounting_documents", "*", { column: "created_at", ascending: false }) }),
    approvalRules: useQuery({ queryKey: ["accounting-approval-rules"], queryFn: () => fetchAllRows("accounting_approval_rules", "*", { column: "min_amount_kes", ascending: true }) }),
  };
}

function OverviewTab() {
  const { can } = useAuth();
  const q = useAccountingQueries();
  const qc = useQueryClient();
  const sync = useMutation({
    mutationFn: (action: string) => apiRequest<{ message: string }>("/api/accounting/sync", jsonRequest("POST", { action })),
    onSuccess: (res) => { toast.success(res.message); qc.invalidateQueries(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Sync failed."),
  });
  if (q.settings.isLoading || q.lines.isLoading) return <LoadingState label="Loading accounting dashboard…" />;
  const settings = q.settings.data ?? {};
  const posted = (q.lines.data ?? []).filter((l: any) => l.status === "posted");
  const to = String(settings.current_period_end ?? new Date().toISOString().slice(0, 10));
  const yearStart = `${settings.reporting_year ?? 2027}-01-01`;
  const yearLines = posted.filter((l: any) => l.journal_date >= yearStart && l.journal_date <= to);
  const period = yearLines.length > 0 ? yearLines : posted.filter((l: any) => l.journal_date <= to);
  const revenue = period.filter((l: any) => l.reporting_category === "income").reduce((s: number, l: any) => s + Number(l.credit_kes) - Number(l.debit_kes), 0);
  const expenses = period.filter((l: any) => l.reporting_category === "expense").reduce((s: number, l: any) => s + Number(l.debit_kes) - Number(l.credit_kes), 0);
  const profit = revenue - expenses;
  const cash = posted.reduce((s: number, l: any) => s + (["MV-1001", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code) ? Number(l.debit_kes) - Number(l.credit_kes) : 0), 0);
  const trust = posted.reduce((s: number, l: any) => s + (["MV-1002", "MV-1003"].includes(l.account_code) ? Number(l.debit_kes) - Number(l.credit_kes) : 0), 0);
  const ar = posted.reduce((s: number, l: any) => s + (["MV-1020", "MV-1021"].includes(l.account_code) ? Number(l.debit_kes) - Number(l.credit_kes) : 0), 0);
  const ap = -posted.reduce((s: number, l: any) => s + (["MV-2001", "MV-2004"].includes(l.account_code) ? Number(l.debit_kes) - Number(l.credit_kes) : 0), 0);
  const checks = q.checks.data ?? [];
  const errors = checks.filter((c: any) => c.severity === "error");
  const byDiv = new Map<string, number>();
  for (const l of period.filter((x: any) => x.reporting_category === "income")) byDiv.set(l.division || "Unassigned", (byDiv.get(l.division || "Unassigned") ?? 0) + Number(l.credit_kes) - Number(l.debit_kes));
  const byCountry = new Map<string, number>();
  for (const l of period.filter((x: any) => x.reporting_category === "income")) byCountry.set(l.country || "Unassigned", (byCountry.get(l.country || "Unassigned") ?? 0) + Number(l.credit_kes) - Number(l.debit_kes));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {can("accounting.import") ? <Button size="sm" variant="outline" onClick={() => sync.mutate("sync_sanity")} disabled={sync.isPending}><RefreshCw className="mr-1 size-3.5" />Sync Sanity properties</Button> : null}
        {can("accounting.create") ? <Button size="sm" variant="outline" onClick={() => sync.mutate("run_automation")} disabled={sync.isPending}><RefreshCw className="mr-1 size-3.5" />Generate automatic journals</Button> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Revenue (period)" value={formatAccountingMoney(revenue)} tone="success" />
        <StatCard label="Expenses (period)" value={formatAccountingMoney(expenses)} />
        <StatCard label="Net profit / (loss)" value={formatAccountingMoney(profit)} tone={profit >= 0 ? "success" : "destructive"} />
        <StatCard label="Own cash & bank" value={formatAccountingMoney(cash)} tone="info" />
        <StatCard label="Trust bank funds" value={formatAccountingMoney(trust)} />
        <StatCard label="Trade receivables" value={formatAccountingMoney(ar)} />
        <StatCard label="Trade payables" value={formatAccountingMoney(ap)} />
        <StatCard label="Open control checks" value={String(checks.length)} tone={errors.length ? "destructive" : checks.length ? "warning" : "success"} />
      </div>
      {errors.length ? (
        <Panel title="Critical accounting checks" description="E1-E5 validation must be resolved before relying on reports.">
          <ul className="space-y-1 text-sm text-destructive">{errors.slice(0, 10).map((c: any, i: number) => <li key={i}>{c.code}: {c.message}</li>)}</ul>
        </Panel>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Revenue by division"><SimpleBars data={[...byDiv.entries()]} /></Panel>
        <Panel title="Revenue by country"><SimpleBars data={[...byCountry.entries()]} /></Panel>
      </div>
      <Panel title="Recent posted journals" description="Latest posted journals feeding the general ledger, trial balance and statements.">
        <DataTable columns={["JV No", "Date", "Description", "Division", "Status"]} empty={(q.journals.data ?? []).length === 0}>
          {(q.journals.data ?? []).filter((j: any) => j.status === "posted").slice(0, 10).map((j: any) => (
            <Row key={j.id}>
              <Cell>{j.jv_no}</Cell><Cell muted>{j.journal_date}</Cell><Cell muted>{j.description}</Cell><Cell muted>{j.division || "—"}</Cell>
              <Cell><StatusBadge tone={statusTone(j.status)}>{ACCOUNTING_STATUS_LABEL[j.status] ?? j.status}</StatusBadge></Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
      <Panel title="Integration & automation log">
        {(q.syncLogs.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No sync or automation events recorded yet.</p> : (
          <div className="space-y-2 text-xs">
            {(q.syncLogs.data ?? []).slice(0, 8).map((log: any) => (
              <div key={log.id} className="flex flex-wrap justify-between gap-2 rounded border border-border px-3 py-2">
                <span><strong>{log.source_system}</strong> · {log.action} · {log.message}</span>
                <span className="text-muted-foreground">{formatDateTime(log.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function SimpleBars({ data }: { data: [string, number][] }) {
  if (!data.length) return <p className="text-sm text-muted-foreground">No data for the selected period.</p>;
  const max = Math.max(1, ...data.map((d) => Math.abs(d[1])));
  return (
    <div className="space-y-2">
      {data.sort((a, b) => b[1] - a[1]).map(([name, value]) => (
        <div key={name}>
          <div className="flex justify-between text-xs"><span>{name}</span><span className="tabular-nums">{formatAccountingMoney(value)}</span></div>
          <div className="mt-1 h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, (Math.abs(value) / max) * 100)}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function ChartsTab() {
  const q = useAccountingQueries();
  const [drill, setDrill] = useState<DrillState | null>(null);
  if (q.lines.isLoading || q.settings.isLoading || q.accounts.isLoading) {
    return <LoadingState label="Loading accounting analytics…" />;
  }
  const latest = [
    ...(q.journals.data ?? []).map((j: any) => j.posted_at || j.updated_at || j.created_at),
    ...(q.syncLogs.data ?? []).map((l: any) => l.created_at),
  ].filter(Boolean).sort().at(-1) ?? new Date().toISOString();
  const ctx: AnalyticsContext = {
    settings: q.settings.data ?? {},
    lines: q.lines.data ?? [],
    journals: q.journals.data ?? [],
    registers: q.registers.data ?? [],
    budgets: q.budgets.data ?? [],
    closes: q.closes.data ?? [],
    checks: q.checks.data ?? [],
    fixedAssets: q.assets.data ?? [],
    accounts: q.accounts.data ?? [],
    syncLogs: q.syncLogs.data ?? [],
    freshness: latest,
  };
  return (
    <div className="space-y-4">
      <AccountingAnalytics ctx={ctx} setDrill={setDrill} />
      <DrillPanel drill={drill} onClose={() => setDrill(null)} />
    </div>
  );
}

function ReconciliationTab() {
  const { can, profile } = useAuth();
  const q = useAccountingQueries();
  const qc = useQueryClient();
  const [accountCode, setAccountCode] = useState("MV-1001");
  const [source, setSource] = useState("bank_csv");
  const [csv, setCsv] = useState("");
  const [matchChoice, setMatchChoice] = useState<Record<string, string>>({});
  const canWrite = can("accounting.create") || can("accounting.manage");
  const action = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiRequest<{ message: string }>("/api/accounting/reconciliation", jsonRequest("POST", body)),
    onSuccess: (res) => { toast.success(res.message); qc.invalidateQueries(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Reconciliation action failed."),
  });
  if (q.bankTxns.isLoading || q.lines.isLoading) return <LoadingState label="Loading reconciliation data…" />;
  const txns = q.bankTxns.data ?? [];
  const lines = (q.lines.data ?? []).filter((l: any) => l.status === "posted");
  const unmatched = txns.filter((t: any) => t.match_status === "unmatched");
  const matched = txns.filter((t: any) => t.match_status === "matched").slice(0, 100);
  const candidatesFor = (txn: any) => lines.filter((l: any) => l.account_code === txn.account_code && Math.abs((Number(l.debit_kes) - Number(l.credit_kes)) - Number(txn.amount)) < 0.05 && Math.abs((new Date(l.journal_date).getTime() - new Date(txn.transaction_date).getTime()) / 86400000) <= 60).slice(0, 25);
  const accountTotals = ["MV-1001", "MV-1002", "MV-1003", "MV-1004", "MV-1005", "MV-1010"].map((code) => ({
    code,
    book: lines.filter((l: any) => l.account_code === code).reduce((s: number, l: any) => s + Number(l.debit_kes) - Number(l.credit_kes), 0),
    imported: txns.filter((t: any) => t.account_code === code).reduce((s: number, t: any) => s + Number(t.amount), 0),
    unmatched: txns.filter((t: any) => t.account_code === code && t.match_status === "unmatched").length,
  }));
  return (
    <div className="space-y-5">
      <Panel title="Bank, M-Pesa & payment gateway reconciliation" description="Import CSV statements, auto-match by amount, account, date and reference, and manage the unmatched queue. Trust accounts MV-1002/MV-1003 are reconciled separately from own bank/M-Pesa accounts.">
        {canWrite ? (
          <div className="grid gap-3 lg:grid-cols-4">
            <Field label="Account">
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={accountCode} onChange={(e) => setAccountCode(e.target.value)}>
                {[
                  ["MV-1001", "MV-1001 Bank - own operations"], ["MV-1002", "MV-1002 Bank - client funds (trust)"],
                  ["MV-1003", "MV-1003 Bank - landlord funds (trust)"], ["MV-1004", "MV-1004 Bank - deposit/savings"],
                  ["MV-1005", "MV-1005 Mobile money (M-Pesa)"], ["MV-1010", "MV-1010 Cash on hand"],
                ].map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </Field>
            <Field label="Source">
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="bank_csv">Bank statement CSV</option>
                <option value="mpesa_csv">M-Pesa statement CSV</option>
                <option value="gateway_csv">Payment gateway CSV</option>
                <option value="manual">Manual import</option>
              </select>
            </Field>
            <Field label="Upload CSV file" className="lg:col-span-2">
              <Input type="file" accept=".csv,text/csv,text/plain" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setCsv(await file.text()); }} />
            </Field>
            <Field label="Statement CSV (date, reference, description, amount, external_id)" className="lg:col-span-4">
              <textarea className="min-h-28 w-full rounded-md border border-input bg-background p-2 font-mono text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="date,reference,description,amount,external_id&#10;2027-01-15,INV-001,Client fee received,125000,TXN001" />
            </Field>
            <div className="flex flex-wrap gap-2 lg:col-span-4">
              <Button size="sm" disabled={action.isPending || !csv.trim()} onClick={() => action.mutate({ action: "import", account_code: accountCode, source, csv })}><Upload className="mr-1 size-3.5" />Import & auto-match</Button>
              <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => action.mutate({ action: "auto_match" })}><RefreshCw className="mr-1 size-3.5" />Run auto-match</Button>
            </div>
          </div>
        ) : <p className="text-sm text-muted-foreground">Read-only: your role can view reconciliation status but cannot import or match transactions.</p>}
      </Panel>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {accountTotals.map((a) => (
          <div key={a.code} className="surface rounded-md p-3">
            <p className="font-mono text-xs font-semibold">{a.code}</p>
            <p className="mt-1 text-xs text-muted-foreground">Book balance (KES): <span className="font-semibold text-foreground tabular-nums">{formatAccountingMoney(a.book)}</span></p>
            <p className="text-xs text-muted-foreground">Imported statement total: <span className="tabular-nums">{formatAccountingMoney(a.imported)}</span></p>
            <p className="text-xs text-muted-foreground">Unmatched lines: <span className={a.unmatched ? "font-semibold text-destructive" : "font-semibold text-success"}>{a.unmatched}</span></p>
          </div>
        ))}
      </div>
      <Panel title={`Unmatched queue (${unmatched.length})`} description="Match each statement line to the corresponding posted ledger line; split transactions can be matched in parts across multiple ledger lines.">
        <DataTable columns={["Date", "Account", "Reference", "Description", "Amount KES", "Source", "Suggested ledger match", "Actions"]} empty={unmatched.length === 0}>
          {unmatched.map((t: any) => {
            const candidates = candidatesFor(t);
            const selected = matchChoice[t.id] ?? (candidates[0]?.line_id ?? "");
            return (
              <Row key={t.id}>
                <Cell muted>{t.transaction_date}</Cell>
                <Cell muted>{t.account_code}</Cell>
                <Cell>{t.reference || "—"}</Cell>
                <Cell muted>{t.description}</Cell>
                <Cell className="tabular-nums">{formatAccountingMoney(t.amount)}</Cell>
                <Cell muted>{String(t.source).replace(/_/g, " ")}</Cell>
                <Cell>
                  <select className="h-8 w-full min-w-[220px] rounded-md border border-input bg-background px-1 text-[11px]" value={selected} onChange={(e) => setMatchChoice({ ...matchChoice, [t.id]: e.target.value })}>
                    <option value="">Select ledger line…</option>
                    {candidates.map((l: any) => <option key={l.line_id} value={l.line_id}>{l.journal_date} {l.jv_no} · {l.line_description || l.journal_description} · {formatAccountingMoney(Number(l.debit_kes) - Number(l.credit_kes))}</option>)}
                  </select>
                </Cell>
                <Cell>
                  {canWrite ? (
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="outline" disabled={!selected || action.isPending} onClick={() => action.mutate({ action: "match", txnId: t.id, lineId: selected })}>Match</Button>
                      <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => action.mutate({ action: "ignore", txnId: t.id })}>Ignore</Button>
                    </div>
                  ) : null}
                </Cell>
              </Row>
            );
          })}
        </DataTable>
      </Panel>
      <Panel title={`Matched transactions (${matched.length})`} description="Statement lines linked to general ledger journal lines.">
        <DataTable columns={["Date", "Account", "Reference", "Description", "Amount KES", "Rule", "Actions"]} empty={matched.length === 0}>
          {matched.map((t: any) => (
            <Row key={t.id}>
              <Cell muted>{t.transaction_date}</Cell>
              <Cell muted>{t.account_code}</Cell>
              <Cell>{t.reference || "—"}</Cell>
              <Cell muted>{t.description}</Cell>
              <Cell className="tabular-nums">{formatAccountingMoney(t.amount)}</Cell>
              <Cell muted>{String(t.match_rule || "manual").replace(/_/g, " ")}</Cell>
              <Cell>{canWrite ? <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => action.mutate({ action: "unmatch", txnId: t.id })}>Unmatch</Button> : null}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

function AlertsTab() {
  const { profile, can } = useAuth();
  const q = useAccountingQueries();
  const qc = useQueryClient();
  const [severity, setSeverity] = useState("all");
  const [auditSearch, setAuditSearch] = useState("");
  const scan = useMutation({
    mutationFn: () => apiRequest<{ message: string }>("/api/accounting/reconciliation", jsonRequest("POST", { action: "run_alerts" })),
    onSuccess: (res) => { toast.success(res.message); qc.invalidateQueries(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Alert scan failed."),
  });
  const ack = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await newTables.from("accounting_notification_logs").update({ acknowledged_by: profile?.id ?? null, acknowledged_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Alert acknowledged."); qc.invalidateQueries({ queryKey: ["accounting-notifications"] }); },
  });
  if (q.notifications.isLoading || q.auditLogs.isLoading) return <LoadingState label="Loading alerts & logs…" />;
  const notifications = (q.notifications.data ?? []).filter((n: any) => severity === "all" || n.severity === severity);
  const audit = (q.auditLogs.data ?? []).filter((a: any) => {
    if (!auditSearch.trim()) return true;
    const needle = auditSearch.trim().toLowerCase();
    return `${a.entity_type} ${a.entity_id} ${a.action} ${a.actor_role || ""}`.toLowerCase().includes(needle);
  }).slice(0, 300);
  const reportLogs = q.reportLogs.data ?? [];
  const syncLogs = q.syncLogs.data ?? [];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => scan.mutate()} disabled={scan.isPending}><RefreshCw className="mr-1 size-3.5" />Run accounting alert scan</Button>
        <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={severity} onChange={(e) => setSeverity(e.target.value)}>
          <option value="all">All severities</option><option value="Info">Info</option><option value="Warning">Warning</option><option value="Critical">Critical</option>
        </select>
        <StatusBadge tone={notifications.some((n: any) => n.severity === "Critical") ? "danger" : notifications.length ? "warning" : "success"}>{notifications.length} alert(s)</StatusBadge>
        <span className="text-xs text-muted-foreground">Critical alerts route to in-app, email and device push; external WhatsApp/SMS/Slack/Teams remains an on-call integration hook.</span>
      </div>
      <Panel title="Notification log" description="Journal lifecycle, integration failures, period close, validation, tax, invoice and payroll alerts. Alerts are deduplicated by event and entity within 24 hours.">
        <DataTable columns={["When", "Severity", "Event", "Title", "Body", "Acknowledge"]} empty={notifications.length === 0}>
          {notifications.slice(0, 200).map((n: any) => (
            <Row key={n.id}>
              <Cell muted className="whitespace-nowrap text-xs">{formatDateTime(n.created_at)}</Cell>
              <Cell><StatusBadge tone={n.severity === "Critical" ? "danger" : n.severity === "Warning" ? "warning" : "info"}>{n.severity}</StatusBadge></Cell>
              <Cell muted>{String(n.event_type).replace(/_/g, " ")}</Cell>
              <Cell>{n.title}</Cell>
              <Cell muted>{n.body || "—"}</Cell>
              <Cell>{n.acknowledged_at ? <span className="text-xs text-success">Acknowledged</span> : can("accounting.view") ? <Button size="sm" variant="outline" onClick={() => ack.mutate(n.id)} disabled={ack.isPending}>Acknowledge</Button> : "—"}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
      <Panel title="Approval matrix" description="Configurable approval rules by amount band, division and reporting class used by finance administrators to assign approval authority.">
        <DataTable columns={["Rule", "Min KES", "Max KES", "Division", "Class", "Required role", "Stage"]} empty={(q.approvalRules.data ?? []).length === 0}>
          {(q.approvalRules.data ?? []).map((r: any) => (
            <Row key={r.id}>
              <Cell>{r.name}</Cell><Cell className="tabular-nums">{formatAccountingMoney(r.min_amount_kes)}</Cell>
              <Cell className="tabular-nums">{r.max_amount_kes != null ? formatAccountingMoney(r.max_amount_kes) : "No cap"}</Cell>
              <Cell muted>{r.division || "All"}</Cell><Cell muted>{r.reporting_class || "All"}</Cell><Cell muted>{String(r.required_role).replace(/_/g, " ")}</Cell><Cell muted>{r.approval_stage}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
      <Panel title="Report access log" description="Every report preview and PDF/Excel/CSV export is logged with user, period, format, filter and saved location.">
        <DataTable columns={["When", "Report", "Format", "Period", "Exported", "Saved to"]} empty={reportLogs.length === 0}>
          {reportLogs.slice(0, 200).map((l: any) => (
            <Row key={l.id}>
              <Cell muted className="whitespace-nowrap text-xs">{formatDateTime(l.created_at)}</Cell>
              <Cell>{l.report_label || l.report_key}</Cell>
              <Cell muted>{String(l.format).toUpperCase()}</Cell>
              <Cell muted>{l.period_from || "—"} to {l.period_to || "—"}</Cell>
              <Cell><StatusBadge tone={l.exported ? "info" : "neutral"}>{l.exported ? "Exported" : "Preview"}</StatusBadge></Cell>
              <Cell muted className="text-xs">{l.saved_to || "—"}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
      <Panel title="Append-only accounting audit trail" description="Immutable record of creates, edits, deletes, journal status changes, approvals and system keys with before/after values, actor role, source and correlation ID." actions={<Input className="h-8 w-44 text-xs" placeholder="Search entity/action/role" value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} />}>
        <DataTable columns={["When", "Entity", "Action", "Actor role", "Source", "Correlation / key", "Before → After"]} empty={audit.length === 0}>
          {audit.slice(0, 150).map((a: any) => (
            <Row key={a.id}>
              <Cell muted className="whitespace-nowrap text-xs">{formatDateTime(a.created_at)}</Cell>
              <Cell muted className="text-xs">{a.entity_type} {a.entity_id ? `· ${String(a.entity_id).slice(0, 8)}` : ""}</Cell>
              <Cell>{a.action}</Cell>
              <Cell muted>{a.actor_role || "—"}</Cell>
              <Cell muted>{a.source || "—"}</Cell>
              <Cell muted className="font-mono text-[10px]">{a.correlation_id || "—"}</Cell>
              <Cell muted className="max-w-[260px] truncate text-[10px]"><span title={JSON.stringify({ before: a.previous_values, after: a.new_values })}>{a.previous_values ? `${JSON.stringify(a.previous_values).slice(0, 60)} → ` : ""}{a.new_values ? JSON.stringify(a.new_values).slice(0, 90) : "—"}</span></Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
      <Panel title="Integration log" description="Sanity sync, statement imports, automation runs and report exports.">
        <DataTable columns={["When", "Source", "Action", "Status", "Message", "Payload"]} empty={syncLogs.length === 0}>
          {syncLogs.slice(0, 150).map((l: any) => (
            <Row key={l.id}>
              <Cell muted className="whitespace-nowrap text-xs">{formatDateTime(l.created_at)}</Cell>
              <Cell muted>{l.source_system}</Cell><Cell muted>{l.action}</Cell>
              <Cell><StatusBadge tone={l.status === "success" ? "success" : l.status === "failed" ? "danger" : "warning"}>{l.status}</StatusBadge></Cell>
              <Cell muted>{l.message || "—"}</Cell>
              <Cell muted className="max-w-[220px] truncate text-[10px]">{JSON.stringify(l.payload ?? {})}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

function DocumentsTab() {
  const { can } = useAuth();
  const q = useAccountingQueries();
  const qc = useQueryClient();
  const canWrite = can("accounting.create") || can("accounting.manage");
  const [form, setForm] = useState({ entity_type: "journal", entity_id: "", journal_id: "", sanity_id: "", document_type: "invoice", file_name: "", external_url: "", storage_path: "", retention_until: "", file_hash: "" });
  const add = useMutation({
    mutationFn: async () => {
      if (!form.file_name.trim()) throw new Error("Enter a document file name.");
      const { error } = await newTables.from("accounting_documents").insert({
        entity_type: form.entity_type, entity_id: form.entity_id || null, journal_id: form.journal_id || null,
        sanity_id: form.sanity_id || null, document_type: form.document_type, file_name: form.file_name.trim(),
        external_url: form.external_url || null, storage_path: form.storage_path || null,
        retention_until: form.retention_until || null, file_hash: form.file_hash || null,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Document linked to vault."); setForm({ ...form, file_name: "", external_url: "", storage_path: "", file_hash: "", entity_id: "", sanity_id: "" }); qc.invalidateQueries({ queryKey: ["accounting-documents"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Unable to add document."),
  });
  const del = useMutation({
    mutationFn: async (id: string) => { const { error } = await newTables.from("accounting_documents").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { toast.success("Document record removed."); qc.invalidateQueries({ queryKey: ["accounting-documents"] }); },
  });
  return (
    <div className="space-y-5">
      <Panel title="Document vault" description="Attach invoices, contracts, bank statements, payroll files, tax filings and property documents to journals, journal lines, Sanity records and clients. Records store file hash, retention date and metadata for audit and KRA/BRS retention policy.">
        {canWrite ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={form.entity_type} onChange={(e) => setForm({ ...form, entity_type: e.target.value })}>
              {["journal", "journal_line", "invoice", "payroll", "commission", "property", "client", "supplier", "tax", "bank", "report", "other"].map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
            </select>
            <Input placeholder="Entity ID / reference" value={form.entity_id} onChange={(e) => setForm({ ...form, entity_id: e.target.value })} />
            <Input placeholder="Journal UUID (optional)" value={form.journal_id} onChange={(e) => setForm({ ...form, journal_id: e.target.value })} />
            <Input placeholder="Sanity ID (optional)" value={form.sanity_id} onChange={(e) => setForm({ ...form, sanity_id: e.target.value })} />
            <Input placeholder="Document type e.g. invoice" value={form.document_type} onChange={(e) => setForm({ ...form, document_type: e.target.value })} />
            <Input placeholder="File name *" value={form.file_name} onChange={(e) => setForm({ ...form, file_name: e.target.value })} />
            <Input placeholder="External URL / OneDrive path" value={form.external_url} onChange={(e) => setForm({ ...form, external_url: e.target.value })} />
            <Input type="date" title="Retention until" value={form.retention_until} onChange={(e) => setForm({ ...form, retention_until: e.target.value })} />
            <Input placeholder="Storage path (optional)" value={form.storage_path} onChange={(e) => setForm({ ...form, storage_path: e.target.value })} />
            <Input type="file" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setForm((prev) => ({ ...prev, file_name: prev.file_name || file.name, retention_until: prev.retention_until || `${new Date().getFullYear() + 7}-12-31` }));
              try {
                const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
                const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
                setForm((prev) => ({ ...prev, file_name: prev.file_name || file.name, file_hash: hash }));
              } catch { /* hash optional */ }
            }} />
            <Input placeholder="SHA-256 hash (auto from file)" value={form.file_hash} onChange={(e) => setForm({ ...form, file_hash: e.target.value })} className="lg:col-span-2" />
            <div className="flex items-end"><Button size="sm" onClick={() => add.mutate()} disabled={add.isPending}><Plus className="mr-1 size-3.5" />Add vault record</Button></div>
          </div>
        ) : <p className="text-sm text-muted-foreground">Read-only document vault.</p>}
      </Panel>
      <Panel title="Vault documents" description="Document metadata linked to accounting and Sanity records.">
        <DataTable columns={["Added", "Entity", "Type", "File", "Sanity / Journal", "URL / path", "Hash", "Retention", "Actions"]} empty={(q.documents.data ?? []).length === 0}>
          {(q.documents.data ?? []).slice(0, 300).map((d: any) => (
            <Row key={d.id}>
              <Cell muted className="text-xs">{formatDateTime(d.created_at)}</Cell>
              <Cell muted>{String(d.entity_type).replace(/_/g, " ")} {d.entity_id ? `· ${String(d.entity_id).slice(0, 8)}` : ""}</Cell>
              <Cell muted>{d.document_type}</Cell>
              <Cell>{d.file_name}</Cell>
              <Cell muted className="font-mono text-[10px]">{d.sanity_id || (d.journal_id ? String(d.journal_id).slice(0, 8) : "—")}</Cell>
              <Cell muted className="max-w-[220px] truncate text-[10px]">{d.external_url || d.storage_path || "—"}</Cell>
              <Cell muted className="font-mono text-[9px]">{d.file_hash ? `${String(d.file_hash).slice(0, 12)}…` : "—"}</Cell>
              <Cell muted className="text-xs">{d.retention_until || "—"}</Cell>
              <Cell>{canWrite ? <Button size="sm" variant="ghost" onClick={() => del.mutate(d.id)} disabled={del.isPending}><Trash2 className="size-3.5" /></Button> : null}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

type LineDraft = { account_code: string; description: string; debit: string; credit: string; currency: string; division: string; country: string };

function JournalsTab({ mode }: { mode: "all" | "approvals" }) {
  const { can } = useAuth();
  const q = useAccountingQueries();
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [showCreate, setShowCreate] = useState(false);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [division, setDivision] = useState("Murivest Group - Corporate HQ");
  const [country, setCountry] = useState("Kenya");
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([
    { account_code: "", description: "", debit: "", credit: "", currency: "KES", division: "", country: "" },
    { account_code: "", description: "", debit: "", credit: "", currency: "KES", division: "", country: "" },
  ]);
  const action = useMutation({
    mutationFn: (body: { action: string; payload: any }) => apiRequest<{ message: string }>("/api/accounting/journals/actions", jsonRequest("POST", body)),
    onSuccess: (res) => {
      toast.success(res.message);
      qc.invalidateQueries({ queryKey: ["accounting"] });
      qc.invalidateQueries({ queryKey: ["accounting-journals"] });
      qc.invalidateQueries({ queryKey: ["accounting-lines"] });
      qc.invalidateQueries({ queryKey: ["accounting-checks"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Journal action failed."),
  });
  const filtered = useMemo(() => {
    const rows = q.journals.data ?? [];
    return rows.filter((j: any) => {
      if (mode === "approvals" && !["draft", "pending_approval"].includes(j.status)) return false;
      if (statusFilter !== "all" && j.status !== statusFilter) return false;
      return true;
    });
  }, [q.journals.data, mode, statusFilter]);
  const linesFor = (journalId: string) => (q.lines.data ?? []).filter((l: any) => l.journal_id === journalId);
  const totalDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const accounts = q.accounts.data ?? [];

  const createJournal = () => {
    if (!description.trim()) { toast.error("Enter a journal description."); return; }
    const validLines = lines.filter((l) => l.account_code && ((Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0));
    if (validLines.length < 2) { toast.error("Add at least two journal lines."); return; }
    if (Math.abs(totalDebit - totalCredit) > 0.005) { toast.error(`Journal is unbalanced: debit ${totalDebit} vs credit ${totalCredit}.`); return; }
    action.mutate({
      action: "create",
      payload: {
        journal: {
          date, description, division, country, reference,
          lines: validLines.map((l) => ({
            account_code: l.account_code, description: l.description || description,
            division: l.division || null, country: l.country || null,
            currency: l.currency || "KES", debit: Number(l.debit) || 0, credit: Number(l.credit) || 0,
          })),
        },
      },
    }, { onSuccess: () => { setShowCreate(false); setDescription(""); setReference(""); setLines([{ account_code: "", description: "", debit: "", credit: "", currency: "KES", division: "", country: "" }, { account_code: "", description: "", debit: "", credit: "", currency: "KES", division: "", country: "" }]); } });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {mode === "all" ? (
          <>
            <select className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              {Object.entries(ACCOUNTING_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            {can("accounting.create") ? <Button size="sm" onClick={() => setShowCreate((v) => !v)}><Plus className="mr-1 size-4" />{showCreate ? "Close journal form" : "New journal"}</Button> : null}
          </>
        ) : <p className="text-sm text-muted-foreground">Journals awaiting submission, approval or posting. Preparers cannot approve their own journal; the Managing Director has full authority to approve, post, reverse and manage any journal, including their own.</p>}
        <Button size="sm" variant="outline" onClick={() => { q.journals.refetch(); q.lines.refetch(); }}><RefreshCw className="mr-1 size-3.5" />Refresh</Button>
      </div>

      {showCreate ? (
        <Panel title="New manual journal" description="Double-entry journal. Posted journals are immutable; corrections use reversal + repost.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Description" className="lg:col-span-2"><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Office rent accrual" /></Field>
            <Field label="Division"><Input value={division} onChange={(e) => setDivision(e.target.value)} /></Field>
            <Field label="Country"><Input value={country} onChange={(e) => setCountry(e.target.value)} /></Field>
            <Field label="Reference / document" className="lg:col-span-2"><Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Invoice / voucher / document reference" /></Field>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead><tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="py-2">Account</th><th className="py-2">Line description</th><th className="py-2">Currency</th><th className="py-2">Debit</th><th className="py-2">Credit</th><th /></tr></thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={index} className="border-b border-border/60">
                    <td className="py-2 pr-2">
                      <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs" value={line.account_code} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, account_code: e.target.value } : l))}>
                        <option value="">Select account…</option>
                        {accounts.map((a: any) => <option key={a.code} value={a.code}>{a.code} - {a.description}</option>)}
                      </select>
                    </td>
                    <td className="py-2 pr-2"><Input value={line.description} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, description: e.target.value } : l))} /></td>
                    <td className="py-2 pr-2"><Input className="w-20" value={line.currency} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, currency: e.target.value.toUpperCase() } : l))} /></td>
                    <td className="py-2 pr-2"><Input className="w-28" type="number" min="0" step="0.01" value={line.debit} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, debit: e.target.value } : l))} /></td>
                    <td className="py-2 pr-2"><Input className="w-28" type="number" min="0" step="0.01" value={line.credit} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, credit: e.target.value } : l))} /></td>
                    <td className="py-2"><Button type="button" size="sm" variant="ghost" onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}><Trash2 className="size-3.5" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setLines((prev) => [...prev, { account_code: "", description: "", debit: "", credit: "", currency: "KES", division: "", country: "" }])}><Plus className="mr-1 size-3.5" />Add line</Button>
              <span className={`text-xs ${Math.abs(totalDebit - totalCredit) < 0.005 ? "text-success" : "text-destructive"}`}>Debit {formatAccountingMoney(totalDebit)} · Credit {formatAccountingMoney(totalCredit)} · {Math.abs(totalDebit - totalCredit) < 0.005 ? "Balanced OK" : "UNBALANCED"}</span>
            </div>
            <Button size="sm" onClick={createJournal} disabled={action.isPending}>{action.isPending ? "Saving…" : "Save draft journal"}</Button>
          </div>
        </Panel>
      ) : null}

      <Panel title={mode === "approvals" ? "Approval queue" : "Journal register"} description="Every journal must balance (total debits = total credits). E1 flags unbalanced journals.">
        <DataTable columns={["JV No", "Date", "Description", "Status", "Lines", "Debit KES", "Credit KES", "Check", "Actions"]} empty={filtered.length === 0}>
          {filtered.map((j: any) => {
            const jl = linesFor(j.id);
            const debit = jl.reduce((s: number, l: any) => s + Number(l.debit_kes ?? 0), 0);
            const credit = jl.reduce((s: number, l: any) => s + Number(l.credit_kes ?? 0), 0);
            const balanced = Math.abs(debit - credit) < 0.01;
            return (
              <Row key={j.id}>
                <Cell><p className="font-mono text-xs font-medium">{j.jv_no}</p><p className="text-xs text-muted-foreground">{j.source_type || "manual"}</p></Cell>
                <Cell muted>{j.journal_date}</Cell>
                <Cell><p className="max-w-xs truncate">{j.description}</p><p className="text-xs text-muted-foreground">{j.division || "—"} {j.country ? `· ${j.country}` : ""}</p></Cell>
                <Cell><StatusBadge tone={j.status === "posted" ? "success" : j.status === "reversed" || j.status === "rejected" ? "danger" : j.status === "pending_approval" ? "warning" : "neutral"}>{ACCOUNTING_STATUS_LABEL[j.status] ?? j.status}</StatusBadge>{j.approved_at ? <p className="mt-1 text-[10px] text-muted-foreground">Approved {formatDateTime(j.approved_at)}</p> : null}{j.rejected_at ? <p className="mt-1 max-w-[180px] text-[10px] text-destructive">Rejected: {j.rejection_reason}</p> : null}</Cell>
                <Cell muted>{jl.length}</Cell>
                <Cell className="tabular-nums">{formatAccountingMoney(debit)}</Cell>
                <Cell className="tabular-nums">{formatAccountingMoney(credit)}</Cell>
                <Cell><StatusBadge tone={balanced ? "success" : "danger"}>{balanced ? "OK" : "UNBALANCED"}</StatusBadge></Cell>
                <Cell>
                  <div className="flex flex-wrap gap-1">
                    {["draft", "rejected"].includes(j.status) && (can("accounting.create") || can("accounting.post")) ? <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => action.mutate({ action: "submit", payload: { journalId: j.id } })}><Send className="mr-1 size-3" />{j.status === "rejected" ? "Resubmit" : "Submit"}</Button> : null}
                    {j.status === "pending_approval" && !j.approved_by && can("accounting.approve") ? <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => action.mutate({ action: "approve", payload: { journalId: j.id } })}>Approve</Button> : null}
                    {j.status === "pending_approval" && can("accounting.approve") ? <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => { const reason = window.prompt("Rejection reason (returned to preparer for correction):"); if (reason?.trim()) action.mutate({ action: "reject", payload: { journalId: j.id, reason } }); }}><XCircle className="mr-1 size-3" />Reject</Button> : null}
                    {j.status === "pending_approval" && j.approved_by && can("accounting.post") ? <Button size="sm" disabled={action.isPending} onClick={() => action.mutate({ action: "post", payload: { journalId: j.id } })}>Post</Button> : null}
                    {j.status === "posted" && can("accounting.reverse") ? <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => { const reason = window.prompt("Reversal reason (posted journals are immutable):"); if (reason?.trim()) action.mutate({ action: "reverse", payload: { journalId: j.id, reason } }); }}>Reverse</Button> : null}
                    {["draft", "pending_approval", "rejected"].includes(j.status) && (can("accounting.create") || can("accounting.manage")) ? <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => { if (window.confirm(`Delete ${j.jv_no}? This removes the unposted journal and its lines.`)) action.mutate({ action: "delete", payload: { journalId: j.id } }); }}><Trash2 className="mr-1 size-3" />Delete</Button> : null}
                  </div>
                </Cell>
              </Row>
            );
          })}
        </DataTable>
      </Panel>
    </div>
  );
}

function AccountsTab() {
  const q = useAccountingQueries();
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (q.accounts.data ?? []).filter((a: any) => {
      if (classFilter !== "all" && a.reporting_class !== classFilter) return false;
      if (!needle) return true;
      return `${a.code} ${a.description} ${a.reporting_class} ${a.analysis_group}`.toLowerCase().includes(needle);
    });
  }, [q.accounts.data, search, classFilter]);
  if (q.accounts.isLoading) return <LoadingState label="Loading chart of accounts…" />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Input className="w-72" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search account code or description…" />
        <select className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
          <option value="all">All reporting classes</option>
          {(q.classes.data ?? []).map((c: any) => <option key={c.code} value={c.code}>{c.code} - {c.description}</option>)}
        </select>
        <StatusBadge tone="info">{rows.length} of {(q.accounts.data ?? []).length} accounts</StatusBadge>
      </div>
      <Panel title="Murivest chart of accounts (MV-xxxx)" description="Seeded from the workbook Key sheet with reporting classes and analysis groups preserved. Capacity supports 250+ accounts.">
        <DataTable columns={["Account", "Description", "Reporting class", "Class description", "Analysis group", "Type", "Trust", "Active"]} empty={rows.length === 0}>
          {rows.map((a: any) => (
            <Row key={a.code}>
              <Cell><span className="font-mono text-xs font-medium">{a.code}</span></Cell>
              <Cell muted>{a.description}</Cell>
              <Cell muted>{a.reporting_class}</Cell>
              <Cell muted>{(q.classes.data ?? []).find((c: any) => c.code === a.reporting_class)?.description ?? "—"}</Cell>
              <Cell muted>{a.analysis_group || "—"}</Cell>
              <Cell muted>{a.account_type}</Cell>
              <Cell>{a.is_trust ? <StatusBadge tone="warning">Trust</StatusBadge> : "—"}</Cell>
              <Cell>{a.active ? <StatusBadge tone="success">Active</StatusBadge> : <StatusBadge tone="neutral">Inactive</StatusBadge>}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

function RegistersTab() {
  const { can } = useAuth();
  const q = useAccountingQueries();
  const qc = useQueryClient();
  const [type, setType] = useState<string>("all");
  const [form, setForm] = useState({ register_type: "properties", entry_date: new Date().toISOString().slice(0, 10), reference: "", description: "", amount_kes: "", debit_account: "", credit_account: "", status: "active" });
  const [assetForm, setAssetForm] = useState({ asset_code: "", description: "", category: "Office equipment", acquisition_date: new Date().toISOString().slice(0, 10), cost_kes: "", useful_life_years: "5", residual_value_kes: "0" });
  const addEntry = useMutation({
    mutationFn: async () => {
      const payload: { debit_account_code?: string; credit_account_code?: string } = {};
      if (form.debit_account.trim() && form.credit_account.trim()) {
        payload.debit_account_code = form.debit_account.trim();
        payload.credit_account_code = form.credit_account.trim();
      }
      const { error } = await newTables.from("accounting_registers").insert({
        register_type: form.register_type, entry_date: form.entry_date, reference: form.reference || null,
        description: form.description || form.register_type, amount_kes: Number(form.amount_kes) || 0, status: form.status, currency: "KES", payload,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Register entry saved."); setForm({ ...form, reference: "", description: "", amount_kes: "", debit_account: "", credit_account: "" }); qc.invalidateQueries({ queryKey: ["accounting-registers"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Unable to save register entry."),
  });
  const addAsset = useMutation({
    mutationFn: async () => {
      if (!assetForm.asset_code.trim() || !assetForm.description.trim()) throw new Error("Enter an asset code and description.");
      const cost = Number(assetForm.cost_kes) || 0;
      const { error } = await newTables.from("accounting_fixed_assets").insert({
        asset_code: assetForm.asset_code.trim(), description: assetForm.description.trim(), category: assetForm.category,
        acquisition_date: assetForm.acquisition_date, cost, currency: "KES", fx_rate: 1, cost_kes: cost,
        useful_life_years: Number(assetForm.useful_life_years) || 5, residual_value_kes: Number(assetForm.residual_value_kes) || 0,
        asset_account_code: "MV-1030", accum_account_code: "MV-1040", depreciation_account_code: "MV-6801", status: "active",
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Fixed asset added."); setAssetForm({ ...assetForm, asset_code: "", description: "", cost_kes: "" }); qc.invalidateQueries({ queryKey: ["accounting-assets"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Unable to add fixed asset."),
  });
  const dep = useMutation({
    mutationFn: (assetId: string) => apiRequest<{ message: string }>("/api/accounting/journals/actions", jsonRequest("POST", { action: "create_depreciation", payload: { assetId } })),
    onSuccess: (res) => { toast.success(res.message); qc.invalidateQueries({ queryKey: ["accounting"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Unable to run depreciation."),
  });
  const registers = (q.registers.data ?? []).filter((r: any) => type === "all" || r.register_type === type);
  return (
    <div className="space-y-5">
      <Panel title="Registers & subledgers" description="Operational registers including commissions, revenue, properties, lettings, rent collection, auctions, expenses, employees, payroll, suppliers, clients, FX, banks, tax, fixed assets, AR/AP, reconciliation and profitability.">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <select className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All registers</option>
            {ACCOUNTING_REGISTER_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
          </select>
          {can("accounting.create") ? (
            <>
              <Input className="w-36" value={form.register_type} onChange={(e) => setForm({ ...form, register_type: e.target.value })} placeholder="register type" />
              <Input className="w-36" type="date" value={form.entry_date} onChange={(e) => setForm({ ...form, entry_date: e.target.value })} />
              <Input className="w-44" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="Reference / property ID" />
              <Input className="w-64" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description" />
              <Input className="w-32" type="number" value={form.amount_kes} onChange={(e) => setForm({ ...form, amount_kes: e.target.value })} placeholder="Amount KES" />
              <Input className="w-32" value={form.debit_account} onChange={(e) => setForm({ ...form, debit_account: e.target.value })} placeholder="Debit a/c (optional)" />
              <Input className="w-32" value={form.credit_account} onChange={(e) => setForm({ ...form, credit_account: e.target.value })} placeholder="Credit a/c (optional)" />
              <Button size="sm" onClick={() => addEntry.mutate()} disabled={addEntry.isPending}><Plus className="mr-1 size-3.5" />Add register entry</Button>
            </>
          ) : null}
        </div>
        <DataTable columns={["Type", "Date", "Reference", "Description", "Amount KES", "Status", "Sanity / External ID"]} empty={registers.length === 0}>
          {registers.slice(0, 300).map((r: any) => (
            <Row key={r.id}>
              <Cell muted>{String(r.register_type).replace(/_/g, " ")}</Cell>
              <Cell muted>{r.entry_date}</Cell>
              <Cell>{r.reference || "—"}</Cell>
              <Cell muted>{r.description}</Cell>
              <Cell className="tabular-nums">{formatAccountingMoney(r.amount_kes)}</Cell>
              <Cell><StatusBadge tone={statusTone(r.status)}>{String(r.status).replace(/_/g, " ")}</StatusBadge></Cell>
              <Cell muted><span className="font-mono text-[11px]">{r.sanity_id || r.external_id || "—"}</span></Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
      <Panel title="Fixed assets & depreciation" description="Asset purchases and monthly straight-line depreciation journals.">
        {can("accounting.create") ? (
          <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
            <Input value={assetForm.asset_code} onChange={(e) => setAssetForm({ ...assetForm, asset_code: e.target.value })} placeholder="Asset code" />
            <Input className="lg:col-span-2" value={assetForm.description} onChange={(e) => setAssetForm({ ...assetForm, description: e.target.value })} placeholder="Description" />
            <Input type="date" value={assetForm.acquisition_date} onChange={(e) => setAssetForm({ ...assetForm, acquisition_date: e.target.value })} />
            <Input type="number" value={assetForm.cost_kes} onChange={(e) => setAssetForm({ ...assetForm, cost_kes: e.target.value })} placeholder="Cost KES" />
            <Input type="number" value={assetForm.useful_life_years} onChange={(e) => setAssetForm({ ...assetForm, useful_life_years: e.target.value })} placeholder="Life (yrs)" />
            <Button size="sm" onClick={() => addAsset.mutate()} disabled={addAsset.isPending}>Add asset</Button>
          </div>
        ) : null}
        <DataTable columns={["Asset", "Description", "Acquired", "Cost KES", "Life", "Accum. dep.", "Net book", "Action"]} empty={(q.assets.data ?? []).length === 0}>
          {(q.assets.data ?? []).map((a: any) => (
            <Row key={a.id}>
              <Cell><span className="font-mono text-xs">{a.asset_code}</span></Cell>
              <Cell muted>{a.description}</Cell>
              <Cell muted>{a.acquisition_date}</Cell>
              <Cell className="tabular-nums">{formatAccountingMoney(a.cost_kes)}</Cell>
              <Cell muted>{a.useful_life_years} yrs</Cell>
              <Cell className="tabular-nums">{formatAccountingMoney(a.accumulated_depreciation_kes)}</Cell>
              <Cell className="tabular-nums">{formatAccountingMoney(Number(a.cost_kes) - Number(a.accumulated_depreciation_kes))}</Cell>
              <Cell>{can("accounting.create") ? <Button size="sm" variant="outline" onClick={() => dep.mutate(a.id)} disabled={dep.isPending}>Run depreciation</Button> : null}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
      <Panel title="Budgets" description="Budget by account and month for Budget vs Actual reporting.">
        <DataTable columns={["Month", "Account", "Budget KES", "Notes"]} empty={(q.budgets.data ?? []).length === 0}>
          {(q.budgets.data ?? []).slice(0, 100).map((b: any) => (
            <Row key={b.id}><Cell muted>{String(b.period_month).slice(0, 7)}</Cell><Cell>{b.account_code}</Cell><Cell className="tabular-nums">{formatAccountingMoney(b.budget_amount_kes)}</Cell><Cell muted>{b.notes || "—"}</Cell></Row>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

type PreviewSection = { title?: string; columns: string[]; rows: any[][] };

function ReportsTab() {
  const { can } = useAuth();
  const settingsQ = useQuery({ queryKey: ["accounting-settings"], queryFn: async () => (await newTables.from("accounting_settings").select("*").eq("id", 1).maybeSingle()).data ?? null });
  const [report, setReport] = useState("cfo_dashboard");
  const [format, setFormat] = useState<"pdf" | "excel" | "csv">("pdf");
  const [from, setFrom] = useState(`${new Date().getFullYear() - 1}-01-01`);
  const [to, setTo] = useState(`${new Date().getFullYear()}-12-31`);
  const [preview, setPreview] = useState<{ title: string; subtitle?: string; sections: PreviewSection[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = ACCOUNTING_REPORT_OPTIONS.find((r) => r.key === report);

  const run = async (exportFormat: "json" | "pdf" | "excel" | "csv") => {
    setBusy(true);
    try {
      const res = await apiRequest<any>("/api/accounting/reports/export", jsonRequest("POST", { report, format: exportFormat, from, to, save: exportFormat !== "json" }));
      if (exportFormat === "json") {
        setPreview(res.document);
        toast.success("Report preview refreshed.");
      } else {
        const blob = base64ToBlob(res.contentBase64, res.mimeType);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = res.fileName; a.click();
        URL.revokeObjectURL(url);
        if (res.saved) toast.success(`Saved to ${res.savedTo}`);
        else toast.warning(`Downloaded ${res.fileName}. ${res.notes?.[res.notes.length - 1] ?? "Folder save was not available."}`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to export report.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Panel title="Report downloads & saved folders" description="PDF, Excel and CSV reports download to the browser and are saved directly to the matching OneDrive folder under 08_FINANCE_AND_ACCOUNTING (or via the connected Microsoft OneDrive account).">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <Field label="Report" className="lg:col-span-2">
            <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={report} onChange={(e) => { setReport(e.target.value); setPreview(null); }}>
              {ACCOUNTING_REPORT_OPTIONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </Field>
          <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {selected ? (
          <p className="mt-3 text-xs text-muted-foreground">Target folder: <span className="font-mono text-foreground">08_FINANCE_AND_ACCOUNTING/{selected.folder}</span> · Reporting currency KES · Posted journals only.</p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <select className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={format} onChange={(e) => setFormat(e.target.value as any)}>
            <option value="pdf">PDF</option><option value="excel">Excel (.xls)</option><option value="csv">CSV</option>
          </select>
          <Button size="sm" variant="outline" onClick={() => run("json")} disabled={busy}>Preview data</Button>
          {can("accounting.reports") ? <Button size="sm" onClick={() => run(format)} disabled={busy}><Download className="mr-1 size-4" />{busy ? "Preparing…" : `Download ${format.toUpperCase()} & save to folder`}</Button> : null}
          <span className="text-xs text-muted-foreground">Default period: {settingsQ.data?.current_period_end ?? "current period"} · amounts KES</span>
        </div>
      </Panel>
      {preview ? (
        <Panel title={preview.title} description={preview.subtitle ?? ""}>
          <div className="space-y-5">
            {preview.sections.map((section, sIndex) => (
              <div key={sIndex}>
                {section.title ? <h3 className="mb-2 text-sm font-semibold">{section.title}</h3> : null}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-sm">
                    <thead><tr className="border-b border-border bg-muted/50 text-left">{section.columns.map((c) => <th key={c} className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{c}</th>)}</tr></thead>
                    <tbody>{section.rows.slice(0, 250).map((row, rIndex) => (
                      <tr key={rIndex} className="border-b border-border/60">{row.map((cell, cIndex) => <td key={cIndex} className="px-3 py-2 text-xs">{cell === null || cell === undefined ? "—" : typeof cell === "number" ? cell.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(cell)}</td>)}</tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

function SetupTab() {
  const { can } = useAuth();
  const q = useAccountingQueries();
  const qc = useQueryClient();
  const [form, setForm] = useState<any>(null);
  const settings = q.settings.data;
  const current = form ?? settings ?? {};
  const update = (patch: Record<string, any>) => setForm({ ...current, ...patch });
  const save = useMutation({
    mutationFn: async () => {
      if (!settings) return;
      const { error } = await newTables.from("accounting_settings").update({
        business_name: current.business_name,
        reporting_year: Number(current.reporting_year) || 2027,
        current_period_end: current.current_period_end,
        prior_period_end: current.prior_period_end,
        vat_rate: Number(current.vat_rate),
        letting_service_charge_rate: Number(current.letting_service_charge_rate),
        auction_buyer_brokerage_rate: Number(current.auction_buyer_brokerage_rate),
        month_locked_through: current.month_locked_through || null,
        year_locked: current.year_locked === true,
        legal_name: current.legal_name || "Murivest Group Ltd",
        trading_name: current.trading_name || current.legal_name || "Murivest Group Ltd",
        entity_type: current.entity_type || "real_estate_company",
        kra_pin: current.kra_pin || "Registration pending",
        brs_registration_number: current.brs_registration_number || "Registration pending",
        vat_registration_number: current.vat_registration_number || "Registration pending",
        registered_address: current.registered_address || "Nairobi, Kenya",
        physical_address: current.physical_address || "",
        phone: current.phone || "",
        email: current.email || "",
        website: current.website || "murivest.com",
        logo_url: current.logo_url || "/logo.webp",
        corporate_tax_rate: Number(current.corporate_tax_rate ?? 0.3),
        compliance_notes: current.compliance_notes || "",
        updated_at: new Date().toISOString(),
      }).eq("id", 1);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Accounting setup saved."); qc.invalidateQueries({ queryKey: ["accounting-settings"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Unable to save setup."),
  });
  const [fxForm, setFxForm] = useState({ currency: "AED", period_month: "2027-01-31", rate_to_kes: "", source: "Manual" });
  const addFx = useMutation({
    mutationFn: async () => {
      const rate = Number(fxForm.rate_to_kes);
      if (!fxForm.currency || !fxForm.period_month || !(rate > 0)) throw new Error("Enter currency, month and a positive rate.");
      const { error } = await newTables.from("accounting_fx_rates").upsert({
        currency: fxForm.currency.toUpperCase(), period_month: fxForm.period_month, rate_to_kes: rate, source: fxForm.source,
      }, { onConflict: "currency,period_month" });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("FX rate saved."); setFxForm({ ...fxForm, rate_to_kes: "" }); qc.invalidateQueries({ queryKey: ["accounting-fx"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Unable to save FX rate."),
  });
  const [fxPeriod, setFxPeriod] = useState(String(settings?.current_period_end ?? new Date().toISOString().slice(0, 10)));
  const fxReval = useMutation({
    mutationFn: () => apiRequest<{ message: string }>("/api/accounting/journals/actions", jsonRequest("POST", { action: "create_fx_revaluation", payload: { periodMonth: fxPeriod } })),
    onSuccess: (res) => { toast.success(res.message); qc.invalidateQueries(); },
    onError: (e: any) => toast.error(e?.message ?? "Unable to run FX revaluation."),
  });
  if (q.settings.isLoading) return <LoadingState label="Loading setup…" />;
  return (
    <div className="space-y-5">
      <Panel title="Legal & statutory letterhead (KRA / BRS compliance)" description="These legal details are printed on every PDF report letterhead and included in Excel/CSV exports. Enter the actual KRA PIN, BRS registration number and VAT number once issued; 'Registration pending' is shown until updated.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Legal name"><Input value={current.legal_name ?? ""} onChange={(e) => update({ legal_name: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Trading name"><Input value={current.trading_name ?? ""} onChange={(e) => update({ trading_name: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Entity type">
            <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={current.entity_type ?? "real_estate_company"} onChange={(e) => update({ entity_type: e.target.value })} disabled={!can("accounting.manage")}>
              <option value="real_estate_company">Real estate & property services company</option>
              <option value="company">Limited liability company</option>
            </select>
          </Field>
          <Field label="KRA PIN"><Input value={current.kra_pin ?? ""} onChange={(e) => update({ kra_pin: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="BRS registration number"><Input value={current.brs_registration_number ?? ""} onChange={(e) => update({ brs_registration_number: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="VAT registration number"><Input value={current.vat_registration_number ?? ""} onChange={(e) => update({ vat_registration_number: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Registered office address"><Input value={current.registered_address ?? ""} onChange={(e) => update({ registered_address: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Physical address"><Input value={current.physical_address ?? ""} onChange={(e) => update({ physical_address: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Phone"><Input value={current.phone ?? ""} onChange={(e) => update({ phone: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Email"><Input value={current.email ?? ""} onChange={(e) => update({ email: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Website"><Input value={current.website ?? ""} onChange={(e) => update({ website: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Corporate income tax rate (%)"><Input type="number" step="0.01" value={Number(current.corporate_tax_rate ?? 0.3) * 100} onChange={(e) => update({ corporate_tax_rate: Number(e.target.value) / 100 })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Compliance notes (optional override)" className="sm:col-span-2 lg:col-span-4"><textarea className="min-h-20 w-full rounded-md border border-input bg-background p-2 text-xs" value={current.compliance_notes ?? ""} onChange={(e) => update({ compliance_notes: e.target.value })} disabled={!can("accounting.manage")} placeholder="Leave blank to use the standard KRA / BRS / Companies Act / IFRS for SMEs and real estate trust compliance statement." /></Field>
        </div>
        {can("accounting.manage") ? <div className="mt-4"><Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving legal details…" : "Save legal & statutory details"}</Button></div> : null}
      </Panel>
      <Panel title="Accounting setup" description="Company, reporting year, current and prior periods, VAT and default commission policies from the workbook Setup sheet.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Business name"><Input value={current.business_name ?? ""} onChange={(e) => update({ business_name: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Reporting year"><Input type="number" value={current.reporting_year ?? ""} onChange={(e) => update({ reporting_year: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Current period end"><Input type="date" value={current.current_period_end ?? ""} onChange={(e) => update({ current_period_end: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Prior-year period end"><Input type="date" value={current.prior_period_end ?? ""} onChange={(e) => update({ prior_period_end: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="VAT rate (%)"><Input type="number" step="0.01" value={Number(current.vat_rate ?? 0.16) * 100} onChange={(e) => update({ vat_rate: Number(e.target.value) / 100 })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Letting service-charge deduction (%)"><Input type="number" step="0.01" value={Number(current.letting_service_charge_rate ?? 0.3) * 100} onChange={(e) => update({ letting_service_charge_rate: Number(e.target.value) / 100 })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Auction buyer brokerage (%)"><Input type="number" step="0.01" value={Number(current.auction_buyer_brokerage_rate ?? 0.02) * 100} onChange={(e) => update({ auction_buyer_brokerage_rate: Number(e.target.value) / 100 })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Month locked through"><Input type="date" value={current.month_locked_through ?? ""} onChange={(e) => update({ month_locked_through: e.target.value })} disabled={!can("accounting.manage")} /></Field>
          <Field label="Year lock"><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={current.year_locked ? "yes" : "no"} onChange={(e) => update({ year_locked: e.target.value === "yes" })} disabled={!can("accounting.manage")}><option value="no">Open</option><option value="yes">Year locked</option></select></Field>
        </div>
        {can("accounting.manage") ? <div className="mt-4"><Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save accounting setup"}</Button></div> : null}
      </Panel>
      <Panel title="FX register (KES per 1 unit)" description="Every foreign transaction uses the monthly FX rate; missing rates are flagged by validation checks.">
        {can("accounting.manage") ? (
          <div className="mb-4 grid gap-2 sm:grid-cols-5">
            <Input value={fxForm.currency} onChange={(e) => setFxForm({ ...fxForm, currency: e.target.value.toUpperCase() })} placeholder="Currency e.g. AED" />
            <Input type="date" value={fxForm.period_month} onChange={(e) => setFxForm({ ...fxForm, period_month: e.target.value })} />
            <Input type="number" step="0.000001" value={fxForm.rate_to_kes} onChange={(e) => setFxForm({ ...fxForm, rate_to_kes: e.target.value })} placeholder="Rate to KES" />
            <Input value={fxForm.source} onChange={(e) => setFxForm({ ...fxForm, source: e.target.value })} placeholder="Source" />
            <Button size="sm" onClick={() => addFx.mutate()} disabled={addFx.isPending}>Save FX rate</Button>
          </div>
        ) : null}
        {can("accounting.create") ? (
          <div className="mb-3 flex flex-wrap items-end gap-2 rounded border border-border p-2">
            <Field label="FX revaluation month-end"><Input type="date" value={fxPeriod} onChange={(e) => setFxPeriod(e.target.value)} /></Field>
            <Button size="sm" variant="outline" onClick={() => fxReval.mutate()} disabled={fxReval.isPending}>Generate FX revaluation draft journal</Button>
            <span className="text-[11px] text-muted-foreground">Creates a draft unrealised FX gain/loss journal (MV-4091 / MV-6706) using month-end closing rates. Idempotent per month.</span>
          </div>
        ) : null}
        <DataTable columns={["Currency", "Month", "KES per unit", "Source"]} empty={(q.fx.data ?? []).length === 0}>
          {(q.fx.data ?? []).slice(0, 300).map((r: any) => (
            <Row key={`${r.currency}-${r.period_month}`}>
              <Cell>{r.currency}</Cell><Cell muted>{String(r.period_month).slice(0, 7)}</Cell><Cell className="tabular-nums">{Number(r.rate_to_kes).toLocaleString("en-US", { maximumFractionDigits: 6 })}</Cell><Cell muted>{r.source || "—"}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

function ChecksTab() {
  const q = useAccountingQueries();
  const checks = q.checks.data ?? [];
  return (
    <div className="space-y-5">
      <Panel title="Validation & controls" description="E1 trial balance does not balance · E2 missing reporting key · E3 account not in chart · E4 blank reporting class · E5 duplicate key · plus operational controls.">
        <div className="mb-3 flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => q.checks.refetch()} disabled={q.checks.isFetching}><RefreshCw className={`mr-1 size-3.5 ${q.checks.isFetching ? "animate-spin" : ""}`} />Re-run checks</Button>
          <StatusBadge tone={checks.length === 0 ? "success" : "warning"}>{checks.length === 0 ? "All checks passed" : `${checks.length} item(s) need attention`}</StatusBadge>
        </div>
        <DataTable columns={["Code", "Severity", "Message", "Entity"]} empty={checks.length === 0}>
          {checks.map((c: any, index: number) => (
            <Row key={`${c.code}-${index}`}>
              <Cell><span className="font-mono text-xs font-semibold">{c.code}</span></Cell>
              <Cell><StatusBadge tone={c.severity === "error" ? "danger" : c.severity === "warning" ? "warning" : "info"}>{c.severity}</StatusBadge></Cell>
              <Cell muted>{c.message}</Cell><Cell muted><span className="font-mono text-xs">{c.entity_ref}</span></Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

function CloseTab() {
  const q = useAccountingQueries();
  const qc = useQueryClient();
  const [month, setMonth] = useState(`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-01`);
  const upsert = useMutation({
    mutationFn: async (status: string) => {
      const { error } = await newTables.from("accounting_period_closes").upsert({
        period_month: month, status, closed_by: status === "closed" ? (await newTables.auth.getUser()).data.user?.id ?? null : null,
        closed_at: status === "closed" ? new Date().toISOString() : null,
        checklist: {
          trial_balance_balanced: (q.checks.data ?? []).every((c: any) => c.code !== "E1"),
          no_critical_errors: (q.checks.data ?? []).every((c: any) => c.severity !== "error"),
          journals_posted: (q.journals.data ?? []).filter((j: any) => j.status === "pending_approval").length === 0,
          trust_reconciled: (q.checks.data ?? []).every((c: any) => c.code !== "TRUST_NEGATIVE"),
          fx_rates_complete: (q.checks.data ?? []).every((c: any) => c.code !== "MISSING_FX"),
        },
        updated_at: new Date().toISOString(),
      }, { onConflict: "period_month" });
      if (error) throw error;
      if (status === "closed") {
        const { error: sErr } = await newTables.from("accounting_settings").update({ month_locked_through: month, updated_at: new Date().toISOString() }).eq("id", 1);
        if (sErr) throw sErr;
      }
    },
    onSuccess: () => { toast.success("Period close status updated."); qc.invalidateQueries({ queryKey: ["accounting-closes"] }); qc.invalidateQueries({ queryKey: ["accounting-settings"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Unable to update period close."),
  });
  return (
    <div className="space-y-5">
      <Panel title="Month & year close" description="Close checks include trial balance balance, critical errors, posted journals, trust reconciliation and missing FX rates. Closing locks the period.">
        <div className="mb-4 flex flex-wrap items-end gap-2">
          <Field label="Period month"><Input type="date" value={month} onChange={(e) => setMonth(e.target.value.slice(0, 8) + "01")} /></Field>
          <Button size="sm" variant="outline" onClick={() => upsert.mutate("ready")} disabled={upsert.isPending}>Mark ready for close</Button>
          <Button size="sm" onClick={() => { if (window.confirm("Close this period and lock it? Posted journals in this period cannot be changed.")) upsert.mutate("closed"); }} disabled={upsert.isPending}>Close & lock period</Button>
        </div>
        <DataTable columns={["Period", "Status", "Closed at", "Checklist"]} empty={(q.closes.data ?? []).length === 0}>
          {(q.closes.data ?? []).map((p: any) => (
            <Row key={p.id}>
              <Cell muted>{String(p.period_month).slice(0, 7)}</Cell>
              <Cell><StatusBadge tone={p.status === "closed" ? "success" : p.status === "ready" ? "warning" : "neutral"}>{p.status}</StatusBadge></Cell>
              <Cell muted>{p.closed_at ? formatDateTime(p.closed_at) : "—"}</Cell>
              <Cell muted><span className="text-xs">{Object.entries(p.checklist ?? {}).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v ? "OK" : "pending"}`).join(" · ") || "—"}</span></Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}
