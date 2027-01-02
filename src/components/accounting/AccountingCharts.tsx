import { useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Sankey,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
} from "recharts";
import { Download, HelpCircle, Table2, PieChart as PieIcon } from "lucide-react";
import { toast } from "sonner";

import { base64ToBlob, formatAccountingMoney } from "@/lib/accounting";
import { apiRequest, jsonRequest } from "@/lib/server-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/app/ui-kit";

type AnyRow = any;
const TreemapAny = Treemap as any;

const COLORS = [
  "#1f6f54", "#c9a15f", "#3b82f6", "#8b5cf6", "#ef4444",
  "#14b8a6", "#f59e0b", "#64748b", "#ec4899", "#84cc16",
];

type DrillLine = {
  journal_id: string; jv_no: string; journal_date: string; period_month: string;
  journal_description: string; status: string; source_type: string | null; source_id: string | null;
  line_id: string; line_no: number; line_description: string; account_code: string;
  account_description: string; reporting_class: string; reporting_class_description: string; reporting_category: string;
  analysis_group: string | null; division: string | null; country: string | null;
  property_id: string | null; client_id: string | null; employee_id: string | null;
  currency: string; fx_rate: number; debit_txn: number; credit_txn: number;
  debit_kes: number; credit_kes: number; reference: string | null; document: string | null;
};

export type DrillState = {
  title: string;
  explanation: string;
  lines: DrillLine[];
  genericRows?: (string | number | null | undefined)[][];
  genericColumns?: string[];
};

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const money = (v: unknown) => formatAccountingMoney(v);
const monthOf = (date: string | null | undefined) => String(date ?? "").slice(0, 7);

export function normalizeDivision(value: string | null | undefined): string {
  const v = (value || "").toLowerCase();
  if (v.includes("research")) return "Research";
  if (v.includes("invest")) return "Investor Suite";
  if (v.includes("property") || v.includes("lett") || v.includes("rent") || v.includes("management")) return "Property Management";
  if (v.includes("advis") || v.includes("consult") || v.includes("valuation")) return "Advisory";
  if (v.includes("broker") || v.includes("auction") || v.includes("sale") || v.includes("transaction") || v.includes("commission")) return "Brokerage";
  return value || "Other";
}

export function normalizeCountry(value: string | null | undefined): string {
  const v = (value || "").toLowerCase();
  if (v.includes("kenya") || v.includes("nairobi")) return "Kenya";
  if (v.includes("united kingdom") || v === "uk" || v.includes("london") || v.includes("britain")) return "United Kingdom";
  if (v.includes("uae") || v.includes("emirat") || v.includes("dubai") || v.includes("abu dhabi")) return "UAE";
  return "Other";
}

export function expenseBucket(line: AnyRow): string {
  const group = String(line.analysis_group || "").toLowerCase();
  const desc = String(line.account_description || "").toLowerCase();
  if (line.reporting_class === "I-02G") return "Direct transaction costs";
  if (group.includes("payroll") || group.includes("human") || desc.includes("salar") || desc.includes("wage") || desc.includes("commission")) return "Payroll";
  if (group.includes("technology") || desc.includes("software") || desc.includes("hosting") || desc.includes("website")) return "Technology";
  if (group.includes("marketing") || desc.includes("marketing") || desc.includes("advertis")) return "Marketing";
  if (group.includes("professional") || group.includes("compliance") || desc.includes("audit") || desc.includes("legal") || desc.includes("insurance")) return "Professional & compliance";
  if (group.includes("office") || group.includes("admin") || group.includes("rent") || group.includes("utilit") || group.includes("bank")) return "Office & administration";
  return "Other operating expenses";
}

function agingBucket(date: string, asOf: string): string {
  const days = Math.max(0, Math.floor((new Date(asOf).getTime() - new Date(date).getTime()) / 86400000));
  return days <= 30 ? "Current (0-30)" : days <= 60 ? "31-60 days" : days <= 90 ? "61-90 days" : "90+ days";
}

function Sparkline({ values, color = "#1f6f54" }: { values: number[]; color?: string }) {
  if (values.length < 2) return <span className="text-[10px] text-muted-foreground">No series</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const points = values
    .map((v, i) => `${(i / (values.length - 1)) * 92},${27 - ((v - min) / range) * 24}`)
    .join(" ");
  return (
    <svg viewBox="0 0 92 30" className="mt-2 h-7 w-24" aria-hidden="true">
      <polyline fill="none" stroke={color} strokeWidth="2" points={points} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function KpiCard({
  label, value, hint, spark, tone = "default", onClick,
}: {
  label: string; value: string; hint?: string; spark?: number[]; tone?: string; onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="surface rounded-md p-3 text-left transition-colors hover:bg-accent/40"
    >
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-lg font-semibold tabular-nums ${tone === "success" ? "text-success" : tone === "danger" ? "text-destructive" : "text-foreground"}`}>{value}</p>
      {hint ? <p className="mt-0.5 text-[10px] text-muted-foreground">{hint}</p> : null}
      {spark ? <Sparkline values={spark} /> : null}
    </button>
  );
}

function ChartFrame({
  title, meta, chart, table, explanation, reportKey, from, to, empty, onTableRowClick, children,
}: {
  title: string;
  meta: string;
  chart?: ReactNode;
  table: { columns: string[]; rows: (string | number | null | undefined)[][] };
  explanation: string;
  reportKey: string;
  from: string;
  to: string;
  empty?: boolean;
  onTableRowClick?: (rowIndex: number) => void;
  children?: ReactNode;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [explain, setExplain] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const exportChart = async (format: "pdf" | "excel" | "csv") => {
    setBusy(format);
    try {
      const res = await apiRequest<any>(
        "/api/accounting/reports/export",
        jsonRequest("POST", { report: reportKey, format, from, to, save: false }),
      );
      const blob = base64ToBlob(res.contentBase64, res.mimeType);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.fileName;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${res.fileName}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to export chart.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="surface rounded-md p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-[10px] text-muted-foreground">{meta}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant={view === "chart" ? "default" : "ghost"} onClick={() => setView("chart")}><PieIcon className="mr-1 size-3" />Chart</Button>
          <Button size="sm" variant={view === "table" ? "default" : "ghost"} onClick={() => setView("table")}><Table2 className="mr-1 size-3" />Table</Button>
          <Button size="sm" variant="ghost" onClick={() => setExplain((v) => !v)}><HelpCircle className="mr-1 size-3" />Explain</Button>
          {(["pdf", "excel", "csv"] as const).map((f) => (
            <Button key={f} size="sm" variant="outline" disabled={busy !== null} onClick={() => exportChart(f)}>
              <Download className="mr-1 size-3" />{busy === f ? "…" : f.toUpperCase()}
            </Button>
          ))}
        </div>
      </div>
      {explain ? (
        <div className="mt-3 rounded border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">Explain this number: </span>{explanation}
        </div>
      ) : null}
      {empty ? (
        <div className="mt-4 rounded border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
          No data for this chart — the selected period may not be posted yet, or the relevant register has no entries.
        </div>
      ) : view === "chart" ? (
        <div className="mt-3">{chart ?? children}</div>
      ) : (
        <div className="mt-3 max-h-80 overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left">
                {table.columns.map((c) => <th key={c} className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {(showAll ? table.rows : table.rows.slice(0, 120)).map((row, i) => (
                <tr
                  key={i}
                  className={`border-b border-border/50 ${onTableRowClick ? "cursor-pointer hover:bg-accent/40" : ""}`}
                  onClick={() => onTableRowClick?.(i)}
                >
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2 py-1.5 text-foreground">
                      {typeof cell === "number" ? cell.toLocaleString("en-US", { maximumFractionDigits: 2 }) : cell ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {table.rows.length > 120 && !showAll ? (
            <button type="button" className="mt-2 text-xs text-primary underline" onClick={() => setShowAll(true)}>
              Show all {table.rows.length} rows
            </button>
          ) : null}
        </div>
      )}
      {children}
    </div>
  );
}

function Donut({
  data, centerLabel, centerValue, onDrill,
}: {
  data: { name: string; value: number }[];
  centerLabel: string;
  centerValue: string;
  onDrill?: (name: string) => void;
}) {
  const positive = data.filter((d) => d.value > 0.005);
  return (
    <div className="relative h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={positive}
            dataKey="value"
            nameKey="name"
            innerRadius="58%"
            outerRadius="82%"
            paddingAngle={2}
            onClick={(entry: any) => onDrill?.(entry?.name ?? entry?.payload?.name)}
          >
            {positive.map((entry, index) => (
              <Cell key={entry.name} fill={COLORS[index % COLORS.length]} cursor={onDrill ? "pointer" : "default"} />
            ))}
          </Pie>
          <Tooltip formatter={(value: any) => money(value)} />
          <Legend verticalAlign="bottom" height={24} formatter={(value: any) => <span className="text-[10px]">{value}</span>} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-x-0 top-[34%] text-center">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{centerLabel}</p>
        <p className="text-sm font-semibold tabular-nums text-foreground">{centerValue}</p>
      </div>
    </div>
  );
}

function RadialCard({
  label, value, caption, color = "#1f6f54", onClick,
}: {
  label: string; value: number; caption: string; color?: string; onClick?: () => void;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <button type="button" onClick={onClick} className="rounded-md border border-border p-3 text-left transition-colors hover:bg-accent/30">
      <div className="relative mx-auto h-28 w-28">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart innerRadius="70%" outerRadius="100%" startAngle={90} endAngle={-270} data={[{ name: label, value: pct, fill: color }]}>
            <RadialBar background dataKey="value" cornerRadius={8} />
          </RadialBarChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="text-lg font-semibold tabular-nums text-foreground">{Math.round(pct)}%</span>
        </div>
      </div>
      <p className="mt-2 text-center text-xs font-medium text-foreground">{label}</p>
      <p className="text-center text-[10px] text-muted-foreground">{caption}</p>
    </button>
  );
}

function Waterfall({ rows, onDrill }: { rows: { name: string; value: number }[]; onDrill?: (name: string) => void }) {
  let running = 0;
  const data = rows.map((r) => {
    const start = running;
    running += r.value;
    return {
      name: r.name,
      base: Math.min(start, running),
      value: Math.abs(r.value),
      delta: r.value,
      fill: r.value >= 0 ? "#1f6f54" : "#c9a15f",
    };
  });
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 48 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
          <XAxis dataKey="name" interval={0} angle={-28} textAnchor="end" height={56} tick={{ fontSize: 9 }} />
          <YAxis tick={{ fontSize: 9 }} tickFormatter={(v: any) => Number(v).toLocaleString("en-US", { notation: "compact" })} />
          <Tooltip formatter={(_v: any, _n: any, p: any) => money(p?.payload?.delta ?? 0)} />
          <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
          <Bar dataKey="value" stackId="w" onClick={(entry: any) => onDrill?.(entry?.name)} cursor="pointer">
            {data.map((d, i) => <Cell key={i} fill={d.fill} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function Gauge({ label, value, max = 100, caption, color = "#1f6f54", onClick }: {
  label: string; value: number; max?: number; caption: string; color?: string; onClick?: () => void;
}) {
  const pct = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <button type="button" onClick={onClick} className="rounded-md border border-border p-3 text-left transition-colors hover:bg-accent/30">
      <div className="relative mx-auto h-28 w-full max-w-[210px]">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart innerRadius="72%" outerRadius="100%" startAngle={180} endAngle={0} data={[{ name: label, value: pct, fill: color }]}>
            <RadialBar background dataKey="value" cornerRadius={6} />
          </RadialBarChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-x-0 bottom-3 text-center">
          <p className="text-lg font-semibold tabular-nums text-foreground">{value.toLocaleString("en-US", { maximumFractionDigits: 1 })}</p>
        </div>
      </div>
      <p className="mt-1 text-center text-xs font-medium text-foreground">{label}</p>
      <p className="text-center text-[10px] text-muted-foreground">{caption}</p>
    </button>
  );
}

export type AnalyticsContext = {
  settings: AnyRow;
  lines: AnyRow[];
  journals: AnyRow[];
  registers: AnyRow[];
  budgets: AnyRow[];
  closes: AnyRow[];
  checks: AnyRow[];
  fixedAssets: AnyRow[];
  accounts: AnyRow[];
  syncLogs: AnyRow[];
  freshness: string;
};

export function AnalyticsTab({
  ctx, setDrill,
}: {
  ctx: AnalyticsContext;
  setDrill: (value: DrillState | null) => void;
}) {
  const { settings, lines, journals, registers, budgets, closes, checks, syncLogs } = ctx;
  const [viewMode, setViewMode] = useState<"analytics" | "dashboard">("analytics");
  const [from, setFrom] = useState(`${new Date().getFullYear() - 1}-01-01`);
  const [to, setTo] = useState(String(settings.current_period_end || new Date().toISOString().slice(0, 10)));
  const [divisionFilter, setDivisionFilter] = useState("all");
  const [countryFilter, setCountryFilter] = useState("all");
  const [comparison, setComparison] = useState("Budget");
  const [savedName, setSavedName] = useState("");
  const [savedViews, setSavedViews] = useState<{ name: string; from: string; to: string; division: string; country: string }[]>(() => {
    try {
      if (typeof window !== "undefined") return JSON.parse(window.localStorage.getItem("mv-accounting-saved-views") ?? "[]");
    } catch { /* ignore */ }
    return [];
  });

  const posted = useMemo(() => (lines as DrillLine[]).filter((l) => l.status === "posted"), [lines]);
  const filteredPosted = useMemo(
    () => posted.filter((l) => {
      if (l.journal_date < from || l.journal_date > to) return false;
      if (divisionFilter !== "all" && normalizeDivision(l.division) !== divisionFilter) return false;
      if (countryFilter !== "all" && normalizeCountry(l.country) !== countryFilter) return false;
      return true;
    }),
    [posted, from, to, divisionFilter, countryFilter],
  );
  const periodLines = filteredPosted;
  const postedTo = useMemo(() => posted.filter((l) => l.journal_date <= to), [posted, to]);
  const revenueLines = periodLines.filter((l) => l.reporting_category === "income");
  const expenseLines = periodLines.filter((l) => l.reporting_category === "expense");
  const totalRevenue = revenueLines.reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
  const totalExpense = expenseLines.reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
  const netProfit = totalRevenue - totalExpense;
  const months = useMemo(() => [...new Set(periodLines.map((l) => monthOf(l.journal_date)))].sort(), [periodLines]);
  const revenueByMonth = months.map((m) => revenueLines.filter((l) => monthOf(l.journal_date) === m).reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0));
  const expenseByMonth = months.map((m) => expenseLines.filter((l) => monthOf(l.journal_date) === m).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0));
  const balanceOf = (codes: string[], source = postedTo) => source.filter((l) => codes.includes(l.account_code)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
  const ownCash = balanceOf(["MV-1001", "MV-1004", "MV-1010"]);
  const mpesa = balanceOf(["MV-1005"]);
  const trustBank = balanceOf(["MV-1002", "MV-1003"]);
  const trustLiabilities = -balanceOf(["MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"]);
  const totalCash = ownCash + mpesa + trustBank;
  const arBalance = balanceOf(["MV-1020", "MV-1021"]);
  const apBalance = -balanceOf(["MV-2001", "MV-2004"]);
  const taxDue = -balanceOf(["MV-2011", "MV-2012", "MV-2013", "MV-2014", "MV-2015", "MV-2016", "MV-2017"]);
  const commissionPayable = -balanceOf(["MV-2003"]);
  const commissionNet = periodLines.filter((l) => l.reporting_class === "I-01G").reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
  const deduction = Math.max(0, periodLines.filter((l) => l.account_code === "MV-2006").reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0));
  const commissionGross = commissionNet + deduction;
  const meta = `As at ${to} · Period ${from} to ${to} · Currency KES · Source: Posted general ledger (accounting_journal_lines_full) · Data freshness: ${ctx.freshness}`;
  const freshnessChecked = new Date(ctx.freshness).toLocaleString();

  const drillLines = (title: string, explanation: string, predicate: (l: DrillLine) => boolean, sourceLines: DrillLine[] = periodLines) => {
    setDrill({ title, explanation, lines: sourceLines.filter(predicate) });
  };

  const saveView = () => {
    const name = savedName.trim() || `${from} to ${to}`;
    const next = [...savedViews.filter((v) => v.name !== name), { name, from, to, division: divisionFilter, country: countryFilter }];
    setSavedViews(next);
    try { window.localStorage.setItem("mv-accounting-saved-views", JSON.stringify(next)); } catch { /* ignore */ }
    toast.success(`Saved view "${name}"`);
    setSavedName("");
  };

  // Revenue donut
  const [revenueDim, setRevenueDim] = useState<"division" | "country" | "service">("division");
  void comparison;
  const revenueData = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of revenueLines) {
      const key = revenueDim === "division" ? normalizeDivision(l.division) : revenueDim === "country" ? normalizeCountry(l.country) : l.analysis_group || "Other";
      map.set(key, (map.get(key) ?? 0) + num(l.credit_kes) - num(l.debit_kes));
    }
    return [...map.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [revenueLines, revenueDim]);

  // Commission donut
  const commissionData = [
    { name: "Net Murivest commission", value: commissionNet },
    { name: "30% service-charge deduction (MV-2006)", value: deduction },
  ];
  const lettingSplit = periodLines.filter((l) => ["MV-4003", "MV-4006"].includes(l.account_code)).reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
  const auctionSplit = periodLines.filter((l) => l.account_code === "MV-4005").reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
  const otherSplit = Math.max(0, commissionNet - lettingSplit - auctionSplit);

  // Expense composition
  const expenseData = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of expenseLines) {
      const key = expenseBucket(l);
      map.set(key, (map.get(key) ?? 0) + num(l.debit_kes) - num(l.credit_kes));
    }
    return [...map.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [expenseLines]);

  // Aging
  const agingData = (codes: string[]) => {
    const buckets = ["Current (0-30)", "31-60 days", "61-90 days", "90+ days"];
    const map = new Map<string, number>();
    for (const l of postedTo.filter((x) => codes.includes(x.account_code))) {
      const bal = num(l.debit_kes) - num(l.credit_kes);
      if (Math.abs(bal) < 0.01) continue;
      const b = agingBucket(l.journal_date, to);
      map.set(b, (map.get(b) ?? 0) + bal);
    }
    return buckets.map((b) => ({ name: b, value: map.get(b) ?? 0 }));
  };
  const arAging = agingData(["MV-1020", "MV-1021"]);
  const apAging = agingData(["MV-2001", "MV-2004"]).map((r) => ({ ...r, value: Math.abs(r.value) }));

  // Close / recon / budget / payroll / tax radial and gauge data
  const closeRecord = closes.find((c) => String(c.period_month).slice(0, 7) === to.slice(0, 7));
  const closeChecklist = (closeRecord?.checklist ?? {}) as Record<string, boolean>;
  const closePct = Object.keys(closeChecklist).length
    ? (Object.values(closeChecklist).filter(Boolean).length / Object.values(closeChecklist).length) * 100
    : ["E1", "UNBALANCED", "MISSING_FX", "TRUST_NEGATIVE"].every((code) => !checks.some((c) => c.code === code)) && ["draft", "pending_approval", "rejected"].every((s) => !journals.some((j) => j.status === s))
      ? 100
      : 50;
  const periodErrors = checks.filter((c) => c.severity === "error").length;
  const periodWarnings = checks.filter((c) => c.severity !== "error").length;
  const reconHealth = Math.max(0, 100 - periodErrors * 25 - periodWarnings * 5);
  const trustCoverage = trustLiabilities > 0 ? (trustBank / trustLiabilities) * 100 : trustBank >= 0 ? 100 : 0;
  const bankTxns = registers.filter((r) => r.register_type === "bank_transaction" || r.register_type === "reconciliation");
  const bankReconPct = bankTxns.length
    ? (bankTxns.filter((r) => ["matched", "reconciled", "active"].includes(String(r.status))).length / bankTxns.length) * 100
    : trustBank >= 0 ? 100 : 0;
  const budgetRows = budgets.filter((b) => b.period_month >= from && b.period_month <= to);
  const budgetTotal = budgetRows.reduce((s, b) => s + num(b.budget_amount_kes), 0);
  const budgetUtil = budgetTotal ? (totalExpense / budgetTotal) * 100 : 0;
  const payrollApproved = (registers.filter((r) => r.register_type === "payroll").length);
  const payrollPaid = registers.filter((r) => r.register_type === "payroll" && String(r.status).toLowerCase().includes("paid")).length;
  const taxControlBalance = taxDue;
  const taxPct = taxDue > 0 ? Math.min(100, 100 - Math.min(100, taxDue / 100000)) : 100;
  const journalCounts: any = journals.reduce((acc: any, j: any) => {
    acc[j.status] = (acc[j.status] ?? 0) + 1;
    return acc;
  }, {});
  const unbalancedDrafts = journals.filter((j) => ["draft", "pending_approval", "rejected"].includes(j.status)).filter((j) => {
    const jl = (lines as AnyRow[]).filter((l) => l.journal_id === j.id);
    return Math.abs(jl.reduce((s, l) => s + num(l.debit_kes), 0) - jl.reduce((s, l) => s + num(l.credit_kes), 0)) > 0.01;
  }).length;
  const activeMonths = Math.max(1, months.length);
  const avgBurn = expenseByMonth.length ? expenseByMonth.reduce((s, v) => s + v, 0) / activeMonths : 0;
  const ownCashOnly = ownCash + mpesa;
  const runwayMonths = avgBurn > 0 ? ownCashOnly / avgBurn : 0;

  // Monthly expense heatmap vs budget
  const expenseAccounts = useMemo(() => {
    const map = new Map<string, { desc: string; total: number }>();
    for (const l of expenseLines) {
      const row = map.get(l.account_code) ?? { desc: l.account_description, total: 0 };
      row.total += num(l.debit_kes) - num(l.credit_kes);
      map.set(l.account_code, row);
    }
    return [...map.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 10);
  }, [expenseLines]);

  // Profitability heatmap
  const profitabilityRows = useMemo(() => {
    const dims = [...new Set(periodLines.map((l) => `${normalizeDivision(l.division)} · ${normalizeCountry(l.country)}`))].sort();
    return dims.map((dim) => {
      const [div, ctry] = dim.split(" · ");
      const ls = periodLines.filter((l) => normalizeDivision(l.division) === div && normalizeCountry(l.country) === ctry);
      const rev = ls.filter((l) => l.reporting_category === "income").reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
      const exp = ls.filter((l) => l.reporting_category === "expense").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
      return { dim, div: div!, country: ctry!, revenue: rev, expense: exp, margin: rev - exp };
    });
  }, [periodLines]);

  // Treemap cost breakdown by account group
  const treemapData = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of expenseLines) {
      const key = l.analysis_group || l.reporting_class_description || "Other";
      map.set(key, (map.get(key) ?? 0) + num(l.debit_kes) - num(l.credit_kes));
    }
    return [...map.entries()].map(([name, size]) => ({ name, size: Math.abs(size) })).filter((d) => d.size > 0);
  }, [expenseLines]);

  // Cashflow waterfall
  const cashFlowRows = useMemo(() => {
    const start = balanceOf(["MV-1001", "MV-1002", "MV-1003", "MV-1004", "MV-1005", "MV-1010"], posted.filter((l) => l.journal_date < from));
    const receipts = periodLines.filter((l) => ["MV-1001", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code) && num(l.debit_kes) > num(l.credit_kes)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
    const trustIn = periodLines.filter((l) => ["MV-1002", "MV-1003"].includes(l.account_code) && num(l.debit_kes) > num(l.credit_kes)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
    const trustOut = -periodLines.filter((l) => ["MV-1002", "MV-1003"].includes(l.account_code) && num(l.credit_kes) > num(l.debit_kes)).reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
    const trustLiabPay = -periodLines.filter((l) => ["MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"].includes(l.account_code) && num(l.debit_kes) > num(l.credit_kes)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
    const operatingPayments = -periodLines.filter((l) => l.reporting_category === "expense" && ["MV-1001", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code)).reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
    const closing = totalCash;
    return [
      { name: "Opening cash", value: start },
      { name: "Own receipts", value: receipts },
      { name: "Trust receipts", value: trustIn },
      { name: "Trust payments", value: -Math.abs(trustOut) },
      { name: "Landlord/client payouts", value: -Math.abs(trustLiabPay) },
      { name: "Operating payments", value: -Math.abs(operatingPayments || totalExpense) },
      { name: "Closing cash", value: closing - (start + receipts + trustIn - Math.abs(trustOut) - Math.abs(trustLiabPay) - Math.abs(operatingPayments || totalExpense)) },
    ];
  }, [periodLines, posted, from, to]);

  const plWaterfallRows = [
    { name: "Revenue", value: totalRevenue },
    { name: "Direct costs", value: -expenseLines.filter((l) => l.reporting_class === "I-02G").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0) },
    { name: "Payroll", value: -expenseLines.filter((l) => expenseBucket(l) === "Payroll").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0) },
    { name: "Operating expenses", value: -expenseLines.filter((l) => expenseBucket(l) !== "Payroll" && l.reporting_class !== "I-02G").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0) },
    { name: "Net profit", value: netProfit },
  ];

  // Budget bullet rows
  const budgetActual = useMemo(() => {
    const map = new Map<string, { code: string; desc: string; budget: number; actual: number }>();
    for (const b of budgetRows) {
      const code = String(b.account_code);
      const row = map.get(code) ?? { code, desc: ctx.accounts.find((a: any) => a.code === code)?.description ?? code, budget: 0, actual: 0 };
      row.budget += num(b.budget_amount_kes);
      map.set(code, row);
    }
    for (const l of expenseLines) {
      const row = map.get(l.account_code);
      if (row) row.actual += num(l.debit_kes) - num(l.credit_kes);
    }
    return [...map.values()].sort((a, b) => b.budget - a.budget).slice(0, 10);
  }, [budgetRows, expenseLines, ctx.accounts]);

  // Sankey data (illustrative cash and commission flow)
  const sankeyData = useMemo(() => {
    const trustIn = periodLines.filter((l) => ["MV-1002", "MV-1003"].includes(l.account_code) && num(l.debit_kes) > num(l.credit_kes)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
    const ownIn = periodLines.filter((l) => ["MV-1001", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code) && num(l.debit_kes) > num(l.credit_kes)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
    const trustPay = periodLines.filter((l) => ["MV-1002", "MV-1003"].includes(l.account_code) && num(l.credit_kes) > num(l.debit_kes)).reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
    const deductionOut = Math.max(0, periodLines.filter((l) => l.account_code === "MV-2006").reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0));
    const rev = Math.max(0, totalRevenue);
    const opex = Math.max(0, totalExpense);
    const totalIn = Math.max(1, trustIn + ownIn + deductionOut);
    const link = (source: number, target: number, value: number) => ({ source, target, value: Math.max(0, Math.min(Math.max(1, value), totalIn)) });
    return {
      nodes: [
        { name: "Cash receipts" },
        { name: "Trust accounts" },
        { name: "Own cash / revenue" },
        { name: "Landlord & client payouts" },
        { name: "Service charge MV-2006" },
        { name: "Operating expenses" },
        { name: "Closing cash / surplus" },
      ],
      links: [
        link(0, 1, trustIn),
        link(0, 2, ownIn),
        link(1, 3, trustPay),
        link(1, 4, deductionOut),
        link(1, 2, rev),
        link(2, 5, opex),
        link(2, 6, Math.max(0, rev + ownIn - opex)),
      ],
    };
  }, [periodLines, totalRevenue, totalExpense]);

  const periodDrill = (predicate: (l: DrillLine) => boolean, title: string, explanation: string) => drillLines(title, explanation, predicate);

  const revenueSliceDrill = (name: string) => {
    periodDrill(
      (l) => l.reporting_category === "income" && (revenueDim === "division" ? normalizeDivision(l.division) : revenueDim === "country" ? normalizeCountry(l.country) : l.analysis_group || "Other") === name,
      `Revenue - ${name}`,
      "Sum of credit minus debit on posted income reporting classes (I-01G, I-09G) filtered by the selected segment and period. Drill lines trace to journal entries and source documents.",
    );
  };

  return (
    <div className="space-y-4">
      <div className="surface rounded-md p-3">
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Period from</p>
            <Input type="date" className="h-8 w-36" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">As at / To</p>
            <Input type="date" className="h-8 w-36" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Division</p>
            <select className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={divisionFilter} onChange={(e) => setDivisionFilter(e.target.value)}>
              <option value="all">All divisions</option>
              {["Brokerage", "Advisory", "Property Management", "Investor Suite", "Research", "Other"].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Country</p>
            <select className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)}>
              <option value="all">All countries</option>
              {["Kenya", "United Kingdom", "UAE", "Other"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Compare</p>
            <select className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={comparison} onChange={(e) => setComparison(e.target.value)}>
              <option>Budget</option><option>Prior year</option><option>Forecast</option>
            </select>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Input className="h-8 w-36 text-xs" placeholder="Save view name" value={savedName} onChange={(e) => setSavedName(e.target.value)} />
            <Button size="sm" variant="outline" onClick={saveView}>Save view</Button>
            {savedViews.slice(-3).map((v) => (
              <Button key={v.name} size="sm" variant="ghost" onClick={() => { setFrom(v.from); setTo(v.to); setDivisionFilter(v.division); setCountryFilter(v.country); }}>{v.name}</Button>
            ))}
            <Button size="sm" variant={viewMode === "analytics" ? "default" : "ghost"} onClick={() => setViewMode("analytics")}>Role dashboards</Button>
            <Button size="sm" variant={viewMode === "dashboard" ? "default" : "ghost"} onClick={() => setViewMode("dashboard")}>Control room</Button>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          As at {to} · Period {from} to {to} · Currency KES · Source: posted general ledger · Data freshness: {freshnessChecked}
        </p>
      </div>

      {viewMode === "dashboard" ? (
        <div className="surface rounded-md p-4">
          <h3 className="text-sm font-semibold">Role-based dashboard views</h3>
          <p className="mt-1 text-xs text-muted-foreground">Use the tabs and filters to focus each role: CFO (P&L, cash, trust, AR/AP, payroll, tax, close), Accountant (journals, reconciliation, unposted items, checks), Payroll officer (payroll runs, statutory due, net pay), Property manager (rent collection, landlord funds, service charge), Auditor (read-only audit trail, reports), Commission approver (commission pipeline and approvals).</p>
          <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["CFO", `Net profit ${money(netProfit)} · Own cash ${money(ownCashOnly)} · Trust bank ${money(trustBank)}`],
              ["Accountant", `${journalCounts.draft ?? 0} draft · ${journalCounts.pending_approval ?? 0} pending · ${unbalancedDrafts} unbalanced · ${checks.length} open checks`],
              ["Payroll officer", `${payrollApproved} payroll record(s) · ${payrollPaid} paid · PAYE/NSSF/SHIF/levy balances ${money(taxDue)}`],
              ["Property manager", `Trust bank ${money(trustBank)} vs landlord/client payable ${money(trustLiabilities)} · coverage ${trustCoverage.toFixed(1)}%`],
              ["Auditor", `${syncLogs.length} integration log entries · ${journals.length} journals · read-only review via Reports and Checks tabs`],
              ["Commission approver", `Net commission ${money(commissionNet)} · deduction ${money(deduction)} · payable ${money(commissionPayable)}`],
            ].map(([role, desc]) => (
              <div key={role} className="rounded border border-border p-2"><p className="font-semibold text-foreground">{role}</p><p className="mt-0.5 text-muted-foreground">{desc}</p></div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Revenue" value={money(totalRevenue)} hint={`${from} to ${to}`} spark={revenueByMonth} onClick={() => periodDrill((l) => l.reporting_category === "income", "Revenue ledger lines", "Sum of credit minus debit on income reporting classes.")} />
        <KpiCard label="Net profit" value={money(netProfit)} hint={`Gross margin ${totalRevenue ? ((netProfit / totalRevenue) * 100).toFixed(1) : "0"}%`} spark={revenueByMonth.map((v, i) => v - (expenseByMonth[i] ?? 0))} tone={netProfit >= 0 ? "success" : "danger"} onClick={() => periodDrill((l) => l.reporting_category === "income" || l.reporting_category === "expense", "Profit & loss lines", "Income less expenses for the selected period.")} />
        <KpiCard label="Own cash" value={money(ownCashOnly)} hint="Excludes trust funds" spark={months.map((m) => postedTo.filter((l) => monthOf(l.journal_date) === m && ["MV-1001", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0))} onClick={() => periodDrill((l) => ["MV-1001", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code), "Own cash ledger lines", "Movements in own bank, deposit, M-Pesa and cash accounts.")} />
        <KpiCard label="Trust bank" value={money(trustBank)} hint={`Liabilities ${money(trustLiabilities)} · coverage ${trustCoverage.toFixed(1)}%`} tone={trustBank < 0 ? "danger" : "default"} onClick={() => periodDrill((l) => ["MV-1002", "MV-1003", "MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"].includes(l.account_code), "Trust ledger lines", "Trust bank accounts MV-1002/MV-1003 and trust liability accounts MV-2006 to MV-2010.")} />
        <KpiCard label="Trade receivables" value={money(arBalance)} spark={months.map((m) => postedTo.filter((l) => monthOf(l.journal_date) === m && ["MV-1020", "MV-1021"].includes(l.account_code)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0))} onClick={() => periodDrill((l) => ["MV-1020", "MV-1021"].includes(l.account_code), "Receivables ledger lines", "Posted movements on MV-1020 and MV-1021.")} />
        <KpiCard label="Trade payables" value={money(apBalance)} onClick={() => periodDrill((l) => ["MV-2001", "MV-2004"].includes(l.account_code), "Payables ledger lines", "Posted movements on MV-2001 and MV-2004.")} />
        <KpiCard label="Commission payable" value={money(commissionPayable)} hint="MV-2003 accrual" onClick={() => periodDrill((l) => l.account_code === "MV-2003", "Accrued commission lines", "Credits less debits on accrued employee commissions MV-2003.")} />
        <KpiCard label="Tax due" value={money(taxDue)} hint="VAT, PAYE, NSSF, SHIF, levy, WHT, CIT controls" onClick={() => periodDrill((l) => ["MV-2011", "MV-2012", "MV-2013", "MV-2014", "MV-2015", "MV-2016", "MV-2017"].includes(l.account_code), "Tax control account lines", "Liability balances on VAT, PAYE, NSSF, SHIF, housing levy, withholding tax and corporate tax control accounts.")} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartFrame
          title="Revenue donut"
          meta={meta}
          reportKey="revenue_analysis"
          from={from}
          to={to}
          empty={revenueData.length === 0}
          explanation="Revenue is the sum of credit minus debit on posted income classes for the period, grouped by division, country or service line (analysis group). Click a slice to list the underlying general-ledger lines, journal, source document and Sanity/property references."
          table={{ columns: [revenueDim === "division" ? "Division" : revenueDim === "country" ? "Country" : "Service line", "Revenue (KES)", "Share"], rows: revenueData.map((r) => [r.name, r.value, totalRevenue ? `${((r.value / totalRevenue) * 100).toFixed(1)}%` : "0%"]) }}
          onTableRowClick={(i) => revenueData[i] && revenueSliceDrill(revenueData[i]!.name)}
        >
          <div className="mb-2 flex gap-1">
            {(["division", "country", "service"] as const).map((d) => (
              <Button key={d} size="sm" variant={revenueDim === d ? "default" : "ghost"} onClick={() => setRevenueDim(d)}>{d === "service" ? "Service line" : d === "country" ? "Country" : "Division"}</Button>
            ))}
          </div>
          <Donut data={revenueData} centerLabel="Total revenue" centerValue={money(totalRevenue)} onDrill={revenueSliceDrill} />
        </ChartFrame>

        <ChartFrame
          title="Commission donut — gross, 30% deduction and net"
          meta={meta}
          reportKey="commission_analysis"
          from={from}
          to={to}
          empty={commissionGross <= 0 && commissionPayable <= 0}
          explanation="Gross commission = net commission revenue (income class I-01G) + service-charge deduction credits to MV-2006 (letting policy default 30%). Net Murivest commission revenue excludes the deduction. Click a slice to inspect the underlying ledger lines."
          table={{ columns: ["Component", "Amount (KES)"], rows: [["Gross commission", commissionGross], ["30% service-charge deduction", deduction], ["Net Murivest commission", commissionNet], ["Letting / tenant placement", lettingSplit], ["Auction buyer brokerage", auctionSplit], ["Other brokerage", otherSplit], ["Accrued commission payable (MV-2003)", commissionPayable]] }}
          onTableRowClick={(i) => {
            if (i === 1) periodDrill((l) => l.account_code === "MV-2006", "Service-charge deduction lines", "Credits to trust liability MV-2006 represent letting service-charge deductions held pending beneficiary settlement.");
            else periodDrill((l) => l.reporting_class === "I-01G", "Commission revenue lines", "Posted commission revenue class I-01G.");
          }}
        >
          <Donut data={commissionData} centerLabel="Gross commission" centerValue={money(commissionGross)} onDrill={(name) => name.includes("deduction") ? periodDrill((l) => l.account_code === "MV-2006", "Service-charge deduction lines", "Credits to MV-2006.") : periodDrill((l) => l.reporting_class === "I-01G", "Commission revenue lines", "Posted commission revenue class I-01G.")} />
          <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded border border-border p-2"><p className="text-muted-foreground">Gross</p><p className="font-semibold tabular-nums">{money(commissionGross)}</p></div>
            <div className="rounded border border-border p-2"><p className="text-muted-foreground">Deduction</p><p className="font-semibold tabular-nums">{money(deduction)}</p></div>
            <div className="rounded border border-border p-2"><p className="text-muted-foreground">Net revenue</p><p className="font-semibold tabular-nums">{money(commissionNet)}</p></div>
          </div>
        </ChartFrame>

        <ChartFrame
          title="Expense composition donut"
          meta={meta}
          reportKey="expense_analysis"
          from={from}
          to={to}
          empty={expenseData.length === 0}
          explanation="Expenses are debit minus credit on posted expense reporting classes, grouped into direct transaction costs, payroll, office/admin, technology, marketing, professional/compliance and other. Click a slice to drill to MV-5xxx/MV-6xxx journal lines."
          table={{ columns: ["Expense category", "Amount (KES)", "Share"], rows: expenseData.map((d) => [d.name, d.value, totalExpense ? `${((d.value / totalExpense) * 100).toFixed(1)}%` : "0%"]) }}
          onTableRowClick={(i) => expenseData[i] && periodDrill((l) => l.reporting_category === "expense" && expenseBucket(l) === expenseData[i]!.name, `Expense - ${expenseData[i]!.name}`, "Expense lines grouped by analysis category.")}
        >
          <Donut data={expenseData} centerLabel="Total expenses" centerValue={money(totalExpense)} onDrill={(name) => periodDrill((l) => l.reporting_category === "expense" && expenseBucket(l) === name, `Expense - ${name}`, "Expense lines grouped by analysis category.")} />
        </ChartFrame>

        <ChartFrame
          title="Cash & trust rings"
          meta={meta}
          reportKey="cash_trust_analysis"
          from={from}
          to={to}
          empty={Math.abs(totalCash) < 0.01 && Math.abs(trustLiabilities) < 0.01}
          explanation="Own cash = MV-1001 bank + MV-1004 deposit + MV-1010 cash; M-Pesa = MV-1005; trust bank = MV-1002/MV-1003. Trust coverage compares trust bank balances to client/landlord liabilities MV-2006 to MV-2010. A negative trust balance or coverage below 100% is a critical control exception."
          table={{ columns: ["Account", "Balance (KES)"], rows: [["Own cash", ownCash], ["M-Pesa wallet", mpesa], ["Trust bank", trustBank], ["Trust liabilities", trustLiabilities], ["Trust gap", trustBank - trustLiabilities]] }}
          onTableRowClick={(i) => periodDrill((l) => i === 2 || i === 3 || i === 4 ? ["MV-1002", "MV-1003", "MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"].includes(l.account_code) : ["MV-1001", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code), "Cash & trust ledger lines", "Movements in own cash, M-Pesa and trust accounts.")}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Donut data={[{ name: "Own bank", value: Math.max(0, ownCash) }, { name: "M-Pesa wallet", value: Math.max(0, mpesa) }, { name: "Trust bank", value: Math.max(0, trustBank) }]} centerLabel="Total cash" centerValue={money(totalCash)} onDrill={(name) => periodDrill((l) => name === "Trust bank" ? ["MV-1002", "MV-1003"].includes(l.account_code) : name === "M-Pesa wallet" ? l.account_code === "MV-1005" : ["MV-1001", "MV-1004", "MV-1010"].includes(l.account_code), `Cash - ${name}`, "Cash account ledger lines.")} />
            <div className="flex flex-col justify-center">
              <RadialCard label="Trust coverage" value={trustCoverage} caption={`${money(trustBank)} trust bank vs ${money(trustLiabilities)} liabilities`} color={trustBank < 0 ? "#ef4444" : trustCoverage >= 100 ? "#1f6f54" : "#f59e0b"} onClick={() => periodDrill((l) => ["MV-1002", "MV-1003", "MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"].includes(l.account_code), "Trust ledger lines", "Trust bank and trust liability movements.")} />
              {trustBank < 0 || trustCoverage < 100 ? (
                <div className="mt-2 rounded border border-destructive/40 bg-destructive/10 p-2 text-center text-[11px] text-destructive">Negative or under-covered trust warning: {money(trustBank - trustLiabilities)} gap</div>
              ) : null}
            </div>
          </div>
        </ChartFrame>

        <ChartFrame
          title="AR aging ring"
          meta={meta}
          reportKey="aging_analysis"
          from={from}
          to={to}
          empty={arAging.every((r) => Math.abs(r.value) < 0.01)}
          explanation="Receivables (MV-1020 trade receivables and MV-1021 other receivables) are bucketed by days from journal date to the as-at date: current 0-30, 31-60, 61-90 and 90+ days. Click a slice to drill to the ledger lines."
          table={{ columns: ["Bucket", "Balance (KES)"], rows: arAging.map((r) => [r.name, r.value]) }}
          onTableRowClick={(i) => periodDrill((l) => ["MV-1020", "MV-1021"].includes(l.account_code) && agingBucket(l.journal_date, to) === arAging[i]!.name, `AR aging - ${arAging[i]!.name}`, "Receivable ledger lines aged by journal date.")}
        >
          <Donut data={arAging.map((r) => ({ name: r.name, value: Math.abs(r.value) }))} centerLabel="Total AR" centerValue={money(arBalance)} onDrill={(name) => periodDrill((l) => ["MV-1020", "MV-1021"].includes(l.account_code) && agingBucket(l.journal_date, to) === name, `AR aging - ${name}`, "Receivable ledger lines aged by journal date.")} />
        </ChartFrame>

        <ChartFrame
          title="AP aging ring & aging bars"
          meta={meta}
          reportKey="aging_analysis"
          from={from}
          to={to}
          empty={apAging.every((r) => r.value < 0.01)}
          explanation="Payables (MV-2001 trade payables and MV-2004 other payables) and aging bars for AR, AP, trust liabilities and accrued commission payable. Click a slice or bar to drill to posted ledger lines."
          table={{ columns: ["Bucket", "AP balance (KES)"], rows: apAging.map((r) => [r.name, r.value]) }}
          onTableRowClick={(i) => periodDrill((l) => ["MV-2001", "MV-2004"].includes(l.account_code) && agingBucket(l.journal_date, to) === apAging[i]!.name, `AP aging - ${apAging[i]!.name}`, "Payable ledger lines aged by journal date.")}
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart layout="vertical" data={[
                ...apAging.map((a) => ({ name: `AP ${a.name}`, value: a.value, codes: ["MV-2001", "MV-2004"], bucket: a.name })),
                { name: "Trust liabilities", value: Math.max(0, trustLiabilities), codes: ["MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"], bucket: "" },
                { name: "Commission payable", value: Math.max(0, commissionPayable), codes: ["MV-2003"], bucket: "" },
              ]} margin={{ top: 4, right: 16, left: 90, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={(v: any) => Number(v).toLocaleString("en-US", { notation: "compact" })} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={86} />
                <Tooltip formatter={(v: any) => money(v)} />
                <Bar dataKey="value" fill="#c9a15f" onClick={(entry: any) => periodDrill((l) => (entry?.codes ?? []).includes(l.account_code), `Aging - ${entry?.name}`, "Posted ledger lines for the selected aging bucket.")} cursor="pointer" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartFrame>
      </div>

      <div className="surface rounded-md p-4">
        <h3 className="text-sm font-semibold">Radial progress & control rings</h3>
        <p className="mt-0.5 text-[10px] text-muted-foreground">{meta}</p>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <RadialCard label="Month-end close" value={closePct} caption={`${closeRecord?.status ?? "open"} · ${to.slice(0, 7)}`} onClick={() => setDrill({ title: `Month-end close checklist - ${to.slice(0, 7)}`, explanation: "Checklist completion = completed checklist items divided by total checklist items; when no close record exists, derived from validation checks and unposted journals.", lines: [], genericColumns: ["Check", "Status"], genericRows: Object.entries(closeChecklist).map(([k, v]) => [k.replace(/_/g, " "), v ? "Done" : "Pending"]) })} />
          <RadialCard label="Bank reconciliation" value={bankReconPct} caption={`${bankTxns.length} imported / reconciled`} color="#3b82f6" onClick={() => setDrill({ title: "Bank & M-Pesa reconciliation", explanation: "Imported statement transactions matched to posted ledger lines by amount, account, date and reference.", lines: periodLines.filter((l) => ["MV-1001", "MV-1005", "MV-1002", "MV-1003"].includes(l.account_code)).slice(0, 200) })} />
          <RadialCard label="Trust reconciliation" value={trustCoverage} caption={`${money(trustBank)} vs ${money(trustLiabilities)}`} color={trustCoverage >= 100 ? "#1f6f54" : "#f59e0b"} onClick={() => periodDrill((l) => ["MV-1002", "MV-1003", "MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"].includes(l.account_code), "Trust reconciliation lines", "Trust bank and liability ledger lines.")} />
          <RadialCard label="Budget utilisation" value={budgetTotal ? Math.min(150, budgetUtil) : 0} caption={budgetTotal ? `${money(totalExpense)} / ${money(budgetTotal)}` : "No budget entered"} color={budgetUtil > 100 ? "#ef4444" : "#1f6f54"} onClick={() => setDrill({ title: "Budget utilisation", explanation: "Actual expenses for the period divided by budgeted amount for the period across all accounts.", lines: periodLines.filter((l) => l.reporting_category === "expense"), genericRows: budgetRows.map((b) => [String(b.period_month).slice(0, 7), b.account_code, num(b.budget_amount_kes)]), genericColumns: ["Month", "Account", "Budget (KES)"] } as DrillState)} />
          <RadialCard label="Payroll approval/posting" value={payrollApproved ? (payrollPaid / payrollApproved) * 100 : 100} caption={`${payrollPaid} of ${payrollApproved} posted`} color="#8b5cf6" onClick={() => periodDrill((l) => ["MV-6002", "MV-6003", "MV-6005", "MV-2002", "MV-2003"].includes(l.account_code), "Payroll & compensation ledger lines", "Salary, bonus, commission payroll and accrual accounts.")} />
          <RadialCard label="Tax filing status" value={taxPct} caption={taxDue > 0 ? `Tax payable ${money(taxDue)}` : "No tax control balance"} color={taxDue > 0 ? "#f59e0b" : "#1f6f54"} onClick={() => periodDrill((l) => ["MV-2011", "MV-2012", "MV-2013", "MV-2014", "MV-2015", "MV-2016", "MV-2017"].includes(l.account_code), "Tax control lines", "VAT, PAYE, NSSF, SHIF, housing levy, WHT and corporate tax control accounts.")} />
        </div>
      </div>

      <div className="surface rounded-md p-4">
        <h3 className="text-sm font-semibold">Gauges</h3>
        <p className="mt-0.5 text-[10px] text-muted-foreground">{meta}</p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Gauge label="Reconciliation health" value={reconHealth} max={100} caption={`${periodErrors} errors · ${periodWarnings} warnings`} color={reconHealth < 60 ? "#ef4444" : reconHealth < 85 ? "#f59e0b" : "#1f6f54"} onClick={() => setDrill({ title: "Reconciliation & validation health", explanation: "Health score starts at 100 and deducts 25 per critical validation error and 5 per warning.", lines: [], genericColumns: ["Code", "Severity", "Message", "Entity"], genericRows: checks.map((c: any) => [c.code, c.severity, c.message, c.entity_ref]) })} />
          <Gauge label="Journal balance health" value={unbalancedDrafts} max={Math.max(1, journals.length)} caption={`${journalCounts.posted ?? 0} posted · ${journalCounts.draft ?? 0} draft · ${journalCounts.pending_approval ?? 0} pending · ${unbalancedDrafts} unbalanced`} color={unbalancedDrafts > 0 ? "#ef4444" : "#1f6f54"} onClick={() => periodDrill((l) => l.status !== "posted" || true, "Unposted & unbalanced journal lines", "Journals in draft, pending approval, rejected or reversed status with their lines.")} />
          <Gauge label="Budget vs actual variance" value={budgetTotal ? Math.abs(((totalExpense - budgetTotal) / budgetTotal) * 100) : 0} max={100} caption={budgetTotal ? `${totalExpense > budgetTotal ? "Over" : "Under"} budget by ${money(Math.abs(totalExpense - budgetTotal))}` : "No budget"} color={totalExpense > budgetTotal ? "#ef4444" : "#1f6f54"} onClick={() => setDrill({ title: "Budget vs actual variance", explanation: "Variance = (actual expenses - budget) divided by budget for the period.", lines: periodLines.filter((l) => l.reporting_category === "expense"), genericRows: budgetActual.map((r) => [r.code, r.desc, r.budget, r.actual, r.actual - r.budget]), genericColumns: ["Account", "Description", "Budget (KES)", "Actual (KES)", "Variance"] } as DrillState)} />
          <Gauge label="Cash runway / burn" value={runwayMonths} max={24} caption={`Own cash ${money(ownCashOnly)} · avg monthly burn ${money(avgBurn)}`} color={runwayMonths < 3 ? "#ef4444" : runwayMonths < 6 ? "#f59e0b" : "#1f6f54"} onClick={() => periodDrill((l) => ["MV-1001", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code) || l.reporting_category === "expense", "Cash runway & burn lines", "Own cash balances and operating expense payments used to calculate runway.")} />
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartFrame
          title="Cash flow waterfall"
          meta={meta}
          reportKey="cash_trust_analysis"
          from={from}
          to={to}
          empty={Math.abs(totalCash) < 0.01 && periodLines.length === 0}
          explanation="Opening cash (posted before the period) + own receipts + trust receipts - trust payments - landlord/client payouts - operating payments = closing cash. Trust movements are separated from own funds. Click a bar to drill to the related ledger lines."
          table={{ columns: ["Cash flow step", "Amount (KES)"], rows: cashFlowRows.map((r) => [r.name, r.value]) }}
          onTableRowClick={(i) => {
            const row = cashFlowRows[i];
            if (!row) return;
            if (row.name.includes("Trust") || row.name.includes("Landlord")) periodDrill((l) => ["MV-1002", "MV-1003", "MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"].includes(l.account_code), `Cash flow - ${row.name}`, "Trust bank and trust liability ledger lines.");
            else if (row.name.includes("Operating")) periodDrill((l) => l.reporting_category === "expense", `Cash flow - ${row.name}`, "Operating expense ledger lines.");
            else periodDrill((l) => ["MV-1001", "MV-1002", "MV-1003", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code), `Cash flow - ${row.name}`, "Cash and bank ledger lines.");
          }}
        >
          <Waterfall rows={cashFlowRows} onDrill={(name) => {
            if (name.includes("Trust") || name.includes("Landlord")) periodDrill((l) => ["MV-1002", "MV-1003", "MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"].includes(l.account_code), `Cash flow - ${name}`, "Trust bank and trust liability ledger lines.");
            else if (name.includes("Operating")) periodDrill((l) => l.reporting_category === "expense", `Cash flow - ${name}`, "Operating expense ledger lines.");
            else periodDrill((l) => ["MV-1001", "MV-1002", "MV-1003", "MV-1004", "MV-1005", "MV-1010"].includes(l.account_code), `Cash flow - ${name}`, "Cash and bank ledger lines.");
          }} />
        </ChartFrame>

        <ChartFrame
          title="P&L waterfall"
          meta={meta}
          reportKey="income_statement"
          from={from}
          to={to}
          empty={periodLines.length === 0}
          explanation="Revenue less direct transaction costs, payroll and operating expenses equals net profit for the period. Click a bar to drill to income or expense ledger lines."
          table={{ columns: ["P&L step", "Amount (KES)"], rows: plWaterfallRows.map((r) => [r.name, r.value]) }}
          onTableRowClick={(i) => {
            const row = plWaterfallRows[i];
            if (!row) return;
            if (row.name === "Revenue") periodDrill((l) => l.reporting_category === "income", "P&L - Revenue", "Income ledger lines.");
            else if (row.name === "Net profit") periodDrill((l) => l.reporting_category === "income" || l.reporting_category === "expense", "P&L - Net profit", "Income and expense ledger lines.");
            else periodDrill((l) => l.reporting_category === "expense" && (row.name === "Payroll" ? expenseBucket(l) === "Payroll" : row.name === "Direct costs" ? l.reporting_class === "I-02G" : expenseBucket(l) !== "Payroll" && l.reporting_class !== "I-02G"), `P&L - ${row.name}`, "Expense ledger lines for the selected P&L step.");
          }}
        >
          <Waterfall rows={plWaterfallRows} onDrill={(name) => {
            if (name === "Revenue") periodDrill((l) => l.reporting_category === "income", "P&L - Revenue", "Income ledger lines.");
            else if (name === "Net profit") periodDrill((l) => l.reporting_category === "income" || l.reporting_category === "expense", "P&L - Net profit", "Income and expense ledger lines.");
            else periodDrill((l) => l.reporting_category === "expense" && (name === "Payroll" ? expenseBucket(l) === "Payroll" : name === "Direct costs" ? l.reporting_class === "I-02G" : expenseBucket(l) !== "Payroll" && l.reporting_class !== "I-02G"), `P&L - ${name}`, "Expense ledger lines for the selected P&L step.");
          }} />
        </ChartFrame>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartFrame
          title="Budget vs actual bullet chart"
          meta={meta}
          reportKey="budget_vs_actual"
          from={from}
          to={to}
          empty={budgetActual.length === 0}
          explanation="Budget by account for the selected period compared with posted actual expenses. Click a row to drill into the account's expense ledger lines."
          table={{ columns: ["Account", "Description", "Budget (KES)", "Actual (KES)", "Variance"], rows: budgetActual.map((r) => [r.code, r.desc, r.budget, r.actual, r.actual - r.budget]) }}
          onTableRowClick={(i) => budgetActual[i] && periodDrill((l) => l.account_code === budgetActual[i]!.code, `Budget vs actual - ${budgetActual[i]!.code}`, "Posted expense lines for the selected account.")}
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart layout="vertical" data={budgetActual.map((r) => ({ ...r, remaining: Math.max(0, r.budget - r.actual), over: Math.max(0, r.actual - r.budget) }))} margin={{ top: 4, right: 16, left: 96, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={(v: any) => Number(v).toLocaleString("en-US", { notation: "compact" })} />
                <YAxis type="category" dataKey="code" tick={{ fontSize: 9 }} width={90} />
                <Tooltip formatter={(v: any, n: any) => [money(v), n === "over" ? "Over budget" : n === "remaining" ? "Remaining budget" : n]} />
                <Bar dataKey="remaining" stackId="b" fill="#1f6f54" cursor="pointer" onClick={(entry: any) => periodDrill((l) => l.account_code === entry?.code, `Budget vs actual - ${entry?.code}`, "Posted expense lines for the account.")} />
                <Bar dataKey="over" stackId="b" fill="#ef4444" cursor="pointer" onClick={(entry: any) => periodDrill((l) => l.account_code === entry?.code, `Budget vs actual - ${entry?.code}`, "Posted expense lines for the account.")} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartFrame>

        <ChartFrame
          title="Monthly expense heatmap"
          meta={meta}
          reportKey="expense_analysis"
          from={from}
          to={to}
          empty={expenseAccounts.length === 0}
          explanation="Expense accounts (top 10 by value) across months. Red cells exceed the monthly average or budget benchmark, amber is near benchmark, green is below. Click a cell to drill into that account's expense lines."
          table={{ columns: ["Account", "Description", "Total (KES)", ...months], rows: expenseAccounts.map(([code, row]) => [code, row.desc, row.total, ...months.map((m) => expenseLines.filter((l) => l.account_code === code && monthOf(l.journal_date) === m).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0))]) }}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-[10px]">
              <thead><tr><th className="px-1 py-1 text-left">Account</th>{months.map((m) => <th key={m} className="px-1 py-1 text-right">{m}</th>)}</tr></thead>
              <tbody>
                {expenseAccounts.map(([code, row]) => {
                  const vals = months.map((m) => expenseLines.filter((l) => l.account_code === code && monthOf(l.journal_date) === m).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0));
                  const avg = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
                  return (
                    <tr key={code}>
                      <td className="max-w-[160px] truncate px-1 py-1" title={`${code} ${row.desc}`}>{code} {row.desc}</td>
                      {vals.map((v, i) => {
                        const ratio = avg > 0 ? v / avg : 0;
                        const bg = ratio > 1.15 ? "bg-destructive/25" : ratio > 0.85 ? "bg-warning/25" : v > 0 ? "bg-success/20" : "bg-muted/30";
                        return (
                          <td key={i} className={`cursor-pointer px-1 py-1 text-right tabular-nums ${bg}`} onClick={() => periodDrill((l) => l.account_code === code && monthOf(l.journal_date) === months[i], `Expense heatmap - ${code} ${months[i]}`, "Posted expense lines for the selected account and month.")}>
                            {v ? v.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }) : "—"}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ChartFrame>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartFrame
          title="Profitability heatmap by division and country"
          meta={meta}
          reportKey="profitability"
          from={from}
          to={to}
          empty={profitabilityRows.length === 0}
          explanation="Profitability margin = revenue (income class) less expenses for each division/country combination. Green is positive margin, red is a loss. Click a cell to drill to all ledger lines for that combination."
          table={{ columns: ["Division / country", "Revenue (KES)", "Expenses (KES)", "Margin (KES)"], rows: profitabilityRows.map((r) => [r.dim, r.revenue, r.expense, r.margin]) }}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {profitabilityRows.map((r) => (
              <button key={r.dim} type="button" onClick={() => periodDrill((l) => normalizeDivision(l.division) === r.div && normalizeCountry(l.country) === r.country, `Profitability - ${r.dim}`, "Income and expense ledger lines for the selected division and country.")} className={`rounded border p-3 text-left transition-colors hover:opacity-90 ${r.margin >= 0 ? "border-success/40 bg-success/10" : "border-destructive/40 bg-destructive/10"}`}>
                <p className="text-xs font-semibold text-foreground">{r.dim}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">Revenue {money(r.revenue)} · Expenses {money(r.expense)}</p>
                <p className={`mt-1 text-sm font-semibold tabular-nums ${r.margin >= 0 ? "text-success" : "text-destructive"}`}>{money(r.margin)}</p>
              </button>
            ))}
          </div>
        </ChartFrame>

        <ChartFrame
          title="Cost treemap & Sankey flow"
          meta={meta}
          reportKey="expense_analysis"
          from={from}
          to={to}
          empty={treemapData.length === 0 && periodLines.length === 0}
          explanation="Treemap sizes are posted expense amounts grouped by analysis group; the Sankey illustrates cash receipts flowing through trust accounts, landlord/client payouts, service-charge deductions, operating expenses and closing cash/revenue. Click a treemap block to drill into expense lines."
          table={{ columns: ["Cost group", "Amount (KES)"], rows: treemapData.map((d) => [d.name, d.size]) }}
          onTableRowClick={(i) => treemapData[i] && periodDrill((l) => l.reporting_category === "expense" && (l.analysis_group || l.reporting_class_description || "Other") === treemapData[i]!.name, `Cost group - ${treemapData[i]!.name}`, "Expense ledger lines for the selected analysis group.")}
        >
          <div className="grid gap-2 lg:grid-cols-2">
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <TreemapAny
                  data={treemapData}
                  dataKey="size"
                  nameKey="name"
                  stroke="#fff"
                  content={(props: any) => {
                    const { x, y, width, height, name, value } = props;
                    return (
                      <g>
                        <rect x={x} y={y} width={width} height={height} fill={COLORS[Math.abs(String(name).length) % COLORS.length]} stroke="#fff" cursor="pointer" onClick={() => periodDrill((l) => l.reporting_category === "expense" && (l.analysis_group || l.reporting_class_description || "Other") === name, `Cost group - ${name}`, "Expense ledger lines for the selected analysis group.")} />
                        {width > 60 && height > 28 ? <text x={x + 4} y={y + 14} fontSize={9} fill="#fff">{String(name).slice(0, Math.max(4, Math.floor(width / 7)))}</text> : null}
                        {width > 60 && height > 42 ? <text x={x + 4} y={y + 26} fontSize={8} fill="#fff">{money(value).replace("KES ", "")}</text> : null}
                      </g>
                    );
                  }}
                />
              </ResponsiveContainer>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <Sankey data={sankeyData} nodePadding={16} margin={{ top: 8, right: 70, bottom: 8, left: 70 }} link={{ stroke: "#94a3b8" }} node={{ stroke: "#1f6f54", strokeWidth: 2 }} onClick={(entry: any) => {
                  const name = entry?.name || entry?.payload?.name || "";
                  if (name) periodDrill((l) => l.reporting_category === "income" || l.reporting_category === "expense" || ["MV-1001", "MV-1002", "MV-1003", "MV-1004", "MV-1005", "MV-1010", "MV-2006"].includes(l.account_code), `Flow - ${name}`, "Illustrative cash and commission flow; drill to the supporting ledger lines.");
                }}>
                  <Tooltip formatter={(v: any) => money(v)} />
                </Sankey>
              </ResponsiveContainer>
            </div>
          </div>
        </ChartFrame>
      </div>

      <div className="surface rounded-md p-4">
        <h3 className="text-sm font-semibold">Aging bars</h3>
        <p className="mt-0.5 text-[10px] text-muted-foreground">{meta}</p>
        <div className="mt-3 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={[
              { name: "AR", value: Math.max(0, arBalance), codes: ["MV-1020", "MV-1021"] },
              { name: "AP", value: Math.max(0, apBalance), codes: ["MV-2001", "MV-2004"] },
              { name: "Rent collection", value: registers.filter((r) => r.register_type === "rent_collection" && r.status === "active").reduce((s, r) => s + Math.abs(num(r.amount_kes)), 0), codes: [] },
              { name: "Commission payable", value: Math.max(0, commissionPayable), codes: ["MV-2003"] },
              { name: "Trust liabilities", value: Math.max(0, trustLiabilities), codes: ["MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"] },
            ]} margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
              <XAxis dataKey="name" tick={{ fontSize: 9 }} />
              <YAxis tick={{ fontSize: 9 }} tickFormatter={(v: any) => Number(v).toLocaleString("en-US", { notation: "compact" })} />
              <Tooltip formatter={(v: any) => money(v)} />
              <Bar dataKey="value" fill="#3b82f6" cursor="pointer" onClick={(entry: any) => periodDrill((l) => (entry?.codes ?? []).includes(l.account_code), `Aging bars - ${entry?.name}`, "Posted ledger lines related to the selected aging bar.")} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="surface rounded-md p-4">
        <h3 className="text-sm font-semibold">Open checks, alerts & integration log</h3>
        <p className="mt-0.5 text-[10px] text-muted-foreground">{meta}</p>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold">Validation checks</p>
            {checks.length === 0 ? <p className="text-xs text-muted-foreground">All validation checks pass.</p> : (
              <div className="space-y-1">
                {checks.slice(0, 12).map((c: any, i: number) => (
                  <button key={i} type="button" className="flex w-full items-center justify-between gap-2 rounded border border-border px-2 py-1.5 text-left text-xs hover:bg-accent/40" onClick={() => setDrill({ title: `Check ${c.code}`, explanation: c.message, lines: periodLines.filter((l) => c.entity_ref?.includes(l.jv_no) || c.entity_ref?.includes(l.account_code)) })}>
                    <span><span className="font-mono font-semibold">{c.code}</span> · {c.message}</span>
                    <StatusBadge tone={c.severity === "error" ? "danger" : "warning"}>{c.severity}</StatusBadge>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold">Recent integration / automation log</p>
            {syncLogs.length === 0 ? <p className="text-xs text-muted-foreground">No sync events yet.</p> : (
              <div className="space-y-1">
                {syncLogs.slice(0, 8).map((log: any) => (
                  <div key={log.id} className="rounded border border-border px-2 py-1.5 text-[11px]">
                    <span className="font-semibold">{log.source_system}</span> · {log.action} · {log.message}
                    <span className="ml-2 text-muted-foreground">{String(log.created_at).slice(0, 16).replace("T", " ")}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DrillPanel({ drill, onClose }: { drill: DrillState | null; onClose: () => void }) {
  const [selected, setSelected] = useState<DrillLine | null>(null);
  if (!drill) return null;
  const lineTotalDebit = drill.lines.reduce((s, l) => s + num(l.debit_kes), 0);
  const lineTotalCredit = drill.lines.reduce((s, l) => s + num(l.credit_kes), 0);
  return (
    <div className="surface mt-4 rounded-md border-2 border-primary/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Drilldown: {drill.title}</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{drill.explanation}</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => { setSelected(null); onClose(); }}>Close drilldown</Button>
      </div>
      {drill.genericRows?.length ? (
        <div className="mt-3 max-h-64 overflow-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-border bg-muted/40 text-left">{(drill.genericColumns ?? []).map((c) => <th key={c} className="px-2 py-1.5 text-[10px] uppercase text-muted-foreground">{c}</th>)}</tr></thead>
            <tbody>
              {drill.genericRows.map((row, i) => (
                <tr key={i} className="border-b border-border/50">{row.map((cell, j) => <td key={j} className="px-2 py-1.5">{typeof cell === "number" ? cell.toLocaleString("en-US", { maximumFractionDigits: 2 }) : cell ?? "—"}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {drill.lines.length > 0 ? (
        <>
          <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
            <span>{drill.lines.length} ledger line(s)</span>
            <span>Debit {money(lineTotalDebit)}</span>
            <span>Credit {money(lineTotalCredit)}</span>
            <span>Click a row to open source document / Sanity / client / employee lineage</span>
          </div>
          <div className="mt-2 max-h-96 overflow-auto">
            <table className="w-full min-w-[980px] text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left">
                  {["Date", "JV No", "Account", "Description", "Division", "Country", "Debit KES", "Credit KES", "Source", "Property / Client / Employee"].map((c) => (
                    <th key={c} className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {drill.lines.slice(0, 500).map((l) => (
                  <tr key={l.line_id} className={`cursor-pointer border-b border-border/50 hover:bg-accent/40 ${selected?.line_id === l.line_id ? "bg-accent/60" : ""}`} onClick={() => setSelected(l)}>
                    <td className="px-2 py-1.5 text-muted-foreground">{l.journal_date}</td>
                    <td className="px-2 py-1.5 font-mono text-[10px] font-medium">{l.jv_no}</td>
                    <td className="px-2 py-1.5 text-[10px]">{l.account_code}</td>
                    <td className="max-w-[240px] truncate px-2 py-1.5" title={l.line_description || l.journal_description}>{l.line_description || l.journal_description}</td>
                    <td className="px-2 py-1.5 text-[10px]">{l.division || "—"}</td>
                    <td className="px-2 py-1.5 text-[10px]">{l.country || "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{num(l.debit_kes) ? num(l.debit_kes).toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{num(l.credit_kes) ? num(l.credit_kes).toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}</td>
                    <td className="px-2 py-1.5 text-[10px] text-muted-foreground">{l.source_type || "manual"}{l.source_id ? ` · ${String(l.source_id).slice(0, 8)}` : ""}</td>
                    <td className="px-2 py-1.5 text-[10px]">
                      {l.property_id ? <a className="mr-1 text-primary underline" href={`/app/properties/imported/${encodeURIComponent(l.property_id)}`} onClick={(e) => e.stopPropagation()}>Property</a> : null}
                      {l.client_id ? <a className="mr-1 text-primary underline" href="/app/contacts" onClick={(e) => e.stopPropagation()}>Client</a> : null}
                      {l.employee_id ? <a className="text-primary underline" href="/app/users" onClick={(e) => e.stopPropagation()}>Employee</a> : null}
                      {!l.property_id && !l.client_id && !l.employee_id ? "—" : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : !drill.genericRows?.length ? (
        <p className="mt-3 text-xs text-muted-foreground">No ledger lines found for this drilldown selection.</p>
      ) : null}
      {selected ? (
        <div className="mt-3 rounded border border-border bg-muted/30 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Source & lineage — {selected.jv_no} line {selected.line_no}</p>
            <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Close line</Button>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <p><span className="text-muted-foreground">Journal: </span>{selected.journal_date} · {selected.journal_description}</p>
            <p><span className="text-muted-foreground">Account: </span>{selected.account_code} {selected.account_description}</p>
            <p><span className="text-muted-foreground">Reporting class: </span>{selected.reporting_class} ({selected.reporting_category})</p>
            <p><span className="text-muted-foreground">Analysis group: </span>{selected.analysis_group || "—"}</p>
            <p><span className="text-muted-foreground">Original currency: </span>{selected.currency} @ {selected.fx_rate} = KES {money(num(selected.debit_kes) - num(selected.credit_kes))}</p>
            <p><span className="text-muted-foreground">Reference / document: </span>{selected.reference || "—"} / {selected.document || "—"}</p>
            <p><span className="text-muted-foreground">Source record: </span>{selected.source_type || "manual"} {selected.source_id || ""}</p>
            <p><span className="text-muted-foreground">Sanity / property: </span>{selected.property_id || "—"}</p>
            <p><span className="text-muted-foreground">Client / employee: </span>{selected.client_id || "—"} / {selected.employee_id || "—"}</p>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {selected.property_id ? <a className="text-primary underline" href={`/app/properties/imported/${encodeURIComponent(selected.property_id)}`}>Open property record</a> : null}
            {selected.property_id ? <a className="text-primary underline" href="/app/properties">Search Sanity property portfolio</a> : null}
            {selected.client_id ? <a className="text-primary underline" href="/app/contacts">Open client / contact</a> : null}
            {selected.employee_id ? <a className="text-primary underline" href="/app/users">Open employee record</a> : null}
            {selected.journal_id ? <a className="text-primary underline" href={`/app/admin/accounting?journal=${encodeURIComponent(selected.journal_id)}`}>Open journal in accounting</a> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
