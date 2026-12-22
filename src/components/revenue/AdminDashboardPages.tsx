import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Download, Printer } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, text } from "@/lib/format";
import { formatPct, formatKsh } from "@/lib/commission";
import {
  REQUEST_TYPE_LABEL,
  TARGET_TYPE_LABEL,
  downloadCsv,
  labelize,
  printStatement,
  statusTone,
  tableHtml,
} from "@/lib/revenue";
import {
  buildFinanceAnalytics,
  dealDepartment,
  employeeDepartment,
  uniqueDepartments,
  type FinanceFilters,
} from "./analytics";
import {
  staffLabel,
  useAdminWorkspace,
  type AdminWorkspace,
  type TargetRow,
} from "./hooks";
import {
  Cell,
  DataTable,
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  Panel,
  Row,
  StatCard,
  StatusBadge,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

export function RevenueFilterBar({
  filters,
  setFilters,
  workspace,
  showEmployee = true,
  showSource = true,
}: {
  filters: FinanceFilters;
  setFilters: (next: FinanceFilters) => void;
  workspace: ReturnType<typeof useAdminWorkspace>["data"];
  showEmployee?: boolean;
  showSource?: boolean;
}) {
  if (!workspace) return null;
  const departments = uniqueDepartments(workspace as never);
  const currencies = Array.from(
    new Set([
      "KES",
      ...workspace.deals.map((d) => d.currency),
      ...workspace.invoices.map((i) => i.currency),
      ...workspace.collections.map((c) => c.currency),
    ]),
  );
  return (
    <Panel title="Filters" description="All dashboards use live Supabase records; filters apply to the figures below.">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Field label="From">
          <Input type="date" value={filters.from ?? ""} onChange={(e) => setFilters({ ...filters, from: e.target.value || null })} />
        </Field>
        <Field label="To">
          <Input type="date" value={filters.to ?? ""} onChange={(e) => setFilters({ ...filters, to: e.target.value || null })} />
        </Field>
        <Field label="Department">
          <select className={SELECT} value={filters.department ?? ""} onChange={(e) => setFilters({ ...filters, department: e.target.value || undefined })}>
            <option value="">All departments</option>
            {departments.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </Field>
        {showEmployee ? (
          <Field label="Employee">
            <select className={SELECT} value={filters.employeeId ?? ""} onChange={(e) => setFilters({ ...filters, employeeId: e.target.value || undefined })}>
              <option value="">All employees</option>
              {workspace.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            </select>
          </Field>
        ) : null}
        {showSource ? (
          <Field label="Revenue source">
            <select className={SELECT} value={filters.source ?? ""} onChange={(e) => setFilters({ ...filters, source: e.target.value || undefined })}>
              <option value="">All sources</option>
              {workspace.revenueSources.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </Field>
        ) : null}
        <Field label="Currency">
          <select className={SELECT} value={filters.currency ?? ""} onChange={(e) => setFilters({ ...filters, currency: e.target.value || undefined })}>
            <option value="">All currencies (KES reporting)</option>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
      </div>
    </Panel>
  );
}

export function PerformanceOverviewPage() {
  const { can } = useAuth();
  const allowed = can("revenue.view_all") || can("revenue.view") || can("training.manage");
  const workspaceQ = useAdminWorkspace();
  const [filters, setFilters] = useState<FinanceFilters>({});
  const ws = workspaceQ.data;

  const analytics = useMemo(() => (ws ? buildFinanceAnalytics(ws as never, filters) : null), [ws, filters]);

  if (!allowed) {
    return (
      <div className="space-y-5">
        <PageHeader title="Performance Overview" />
        <EmptyState message="This dashboard is restricted to authorised management." hint="Revenue view all permission is required." />
      </div>
    );
  }
  if (workspaceQ.isLoading) return <LoadingState label="Loading group revenue performance…" />;
  if (workspaceQ.isError || !ws || !analytics) {
    return <EmptyState message="Unable to load the revenue workspace." hint={workspaceQ.error instanceof Error ? workspaceQ.error.message : "Refresh and try again."} />;
  }

  const exportOverview = () => {
    downloadCsv("murivest-performance-overview.csv", [
      {
        invoiced: analytics.invoiced,
        collected: analytics.collected,
        outstanding: analytics.outstanding,
        attributed: analytics.attributedRevenue,
        commission_earned: analytics.commissionEarned,
        commission_approved: analytics.commissionApproved,
        commission_paid: analytics.commissionPaid,
        unpaid_liability: analytics.unpaidLiability,
        retained_after_commissions: analytics.retained,
        completed_deals: analytics.completedDeals.length,
        active_deals: analytics.activeDeals.length,
        avg_revenue_per_transaction: analytics.avgRevenuePerTransaction,
      },
    ]);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Performance Overview"
        description="Group-wide company revenue, invoiced and collected figures, employee attribution, commissions and retained revenue — all from live records."
        actions={
          <Button size="sm" variant="outline" onClick={exportOverview}>
            <Download className="size-4" /> Export CSV
          </Button>
        }
      />
      <RevenueFilterBar filters={filters} setFilters={setFilters} workspace={ws} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Company revenue collected" value={formatKsh(analytics.collected)} tone="success" hint="Verified collections net of refunds/reversals" />
        <StatCard label="Revenue invoiced" value={formatKsh(analytics.invoiced)} tone="info" />
        <StatCard label="Revenue outstanding" value={formatKsh(analytics.outstanding)} tone={analytics.outstanding > 0 ? "warning" : "default"} />
        <StatCard label="Retained after employee commissions" value={formatKsh(analytics.retained)} hint="Before other operating expenses and taxes" />
        <StatCard label="Employee attributed revenue" value={formatKsh(analytics.attributedRevenue)} />
        <StatCard label="Employee commissions accrued" value={formatKsh(analytics.commissionEarned)} tone="gold" />
        <StatCard label="Approved commission payable" value={formatKsh(analytics.commissionApproved)} tone="success" />
        <StatCard label="Commission already paid" value={formatKsh(analytics.commissionPaid)} tone="info" />
        <StatCard label="Unpaid commission liability" value={formatKsh(analytics.unpaidLiability)} tone={analytics.unpaidLiability > 0 ? "destructive" : "default"} />
        <StatCard label="Completed deals" value={analytics.completedDeals.length} tone="success" />
        <StatCard label="Active deals" value={analytics.activeDeals.length} />
        <StatCard label="Average collected revenue / transacting deal" value={formatKsh(analytics.avgRevenuePerTransaction)} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Actuals versus targets and pipeline" description="Targets and expected fees are shown separately from collected company revenue.">
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard label="Active revenue targets" value={formatKsh(analytics.targetTotal)} hint="Targets are not collected revenue" />
            <StatCard label="Pipeline expected company fees" value={formatKsh(analytics.pipelineExpected)} hint="Projection only — not revenue until collected" />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Actual figures above are based on verified collections, verified attribution records and commission ledger snapshots. Targets and expected pipeline fees are never added to collected revenue.
          </p>
        </Panel>

        <Panel title="Employee attribution & commission" description="Collected eligible revenue credited to employees and the commission accrued.">
          {analytics.byEmployee.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attributed revenue yet.</p>
          ) : (
            <DataTable columns={["Employee", "Deals", "Attributed revenue", "Commission"]}>
              {analytics.byEmployee
                .sort((a, b) => b.commission - a.commission)
                .map((row) => (
                  <Row key={row.user_id}>
                    <Cell>{staffLabel(ws.profiles, row.user_id)}</Cell>
                    <Cell muted>{row.deals}</Cell>
                    <Cell className="tabular-nums">{formatKsh(row.attributed)}</Cell>
                    <Cell className="tabular-nums">{formatKsh(row.commission)}</Cell>
                  </Row>
                ))}
            </DataTable>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Revenue by department">
          {analytics.byDepartment.length === 0 ? (
            <p className="text-sm text-muted-foreground">No department activity yet.</p>
          ) : (
            <DataTable columns={["Department", "Completed deals", "Collected", "Attributed", "Commission", "Outstanding"]}>
              {analytics.byDepartment.map((row) => (
                <Row key={row.department}>
                  <Cell>{row.department}</Cell>
                  <Cell muted>{row.deals}</Cell>
                  <Cell className="tabular-nums">{formatKsh(row.collected)}</Cell>
                  <Cell className="tabular-nums">{formatKsh(row.attributed)}</Cell>
                  <Cell className="tabular-nums">{formatKsh(row.commission)}</Cell>
                  <Cell className="tabular-nums">{formatKsh(row.outstanding)}</Cell>
                </Row>
              ))}
            </DataTable>
          )}
        </Panel>
        <Panel title="Revenue by client">
          {analytics.byClient.length === 0 ? (
            <p className="text-sm text-muted-foreground">No client records yet.</p>
          ) : (
            <DataTable columns={["Client", "Deals", "Collected"]}>
              {analytics.byClient
                .sort((a, b) => b.collected - a.collected)
                .slice(0, 20)
                .map((row) => (
                  <Row key={row.client}>
                    <Cell>{row.client}</Cell>
                    <Cell muted>{row.deals}</Cell>
                    <Cell className="tabular-nums">{formatKsh(row.collected)}</Cell>
                  </Row>
                ))}
            </DataTable>
          )}
        </Panel>
      </div>

      <Panel title="Monthly performance" description="Verified company collections by month; quarterly and annual views are available in Financial Reports.">
        {analytics.byMonth.length === 0 ? (
          <p className="text-sm text-muted-foreground">No verified collections in the selected period.</p>
        ) : (
          <DataTable columns={["Month", "Collected company revenue"]}>
            {analytics.byMonth.map((row) => (
              <Row key={row.month}>
                <Cell>{row.month}</Cell>
                <Cell className="tabular-nums">{formatKsh(row.collected)}</Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>
    </div>
  );
}

export function DepartmentPerformancePage() {
  const { can } = useAuth();
  const allowed = can("performance.view_all") || can("revenue.view_all");
  const workspaceQ = useAdminWorkspace();
  const [filters, setFilters] = useState<FinanceFilters>({});
  const ws = workspaceQ.data;
  const analytics = useMemo(() => (ws ? buildFinanceAnalytics(ws as never, filters) : null), [ws, filters]);

  if (!allowed) return <EmptyState message="Department performance is restricted to authorised managers." />;
  if (workspaceQ.isLoading) return <LoadingState label="Loading department performance…" />;
  if (!ws || !analytics) return <EmptyState message="Unable to load department performance." />;

  const staffByDept = new Map<string, { id: string; name: string; attributed: number; commission: number; deals: number }[]>();
  for (const row of analytics.byEmployee) {
    const dept = employeeDepartment(ws as never, row.user_id);
    const list = staffByDept.get(dept) ?? [];
    list.push({
      id: row.user_id,
      name: staffLabel(ws.profiles, row.user_id),
      attributed: row.attributed,
      commission: row.commission,
      deals: row.deals,
    });
    staffByDept.set(dept, list);
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Department Performance" description="Department-level revenue, collections, attribution, commissions, targets, completed deals and staff comparison." />
      <RevenueFilterBar filters={filters} setFilters={setFilters} workspace={ws} showEmployee={false} />

      <Panel title="Department scorecard">
        {analytics.byDepartment.length === 0 ? (
          <EmptyState message="No department records yet." hint="Assign departments to deals or employee compensation profiles." />
        ) : (
          <DataTable columns={["Department", "Revenue generated / collected", "Attributed", "Commission earned", "Commission target", "Target achievement", "Completed deals", "Outstanding"]}>
            {analytics.byDepartment.map((row) => {
              const deptTargets = analytics.activeTargets.filter(
                (t) => t.target_type === "revenue" && (t.department === row.department || t.target_scope === "group"),
              );
              const target = deptTargets.reduce((sum, t) => sum + Number(t.target_amount), 0);
              return (
                <Row key={row.department}>
                  <Cell>{row.department}</Cell>
                  <Cell className="tabular-nums">{formatKsh(row.collected)}</Cell>
                  <Cell className="tabular-nums">{formatKsh(row.attributed)}</Cell>
                  <Cell className="tabular-nums">{formatKsh(row.commission)}</Cell>
                  <Cell className="tabular-nums">{target > 0 ? formatKsh(target) : "—"}</Cell>
                  <Cell className="tabular-nums">{target > 0 ? formatPct(row.collected / target) : "—"}</Cell>
                  <Cell muted>{row.deals}</Cell>
                  <Cell className="tabular-nums">{formatKsh(row.outstanding)}</Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>

      {Array.from(staffByDept.entries()).map(([dept, staff]) => (
        <Panel key={dept} title={`${dept} — staff comparison`}>
          <DataTable columns={["Employee", "Deals", "Attributed revenue", "Commission"]}>
            {staff.map((s) => (
              <Row key={s.id}>
                <Cell>{s.name}</Cell>
                <Cell muted>{s.deals}</Cell>
                <Cell className="tabular-nums">{formatKsh(s.attributed)}</Cell>
                <Cell className="tabular-nums">{formatKsh(s.commission)}</Cell>
              </Row>
            ))}
          </DataTable>
        </Panel>
      ))}
    </div>
  );
}

type ReportKey =
  | "employee_monthly"
  | "employee_quarterly"
  | "employee_annual"
  | "department_revenue"
  | "group_revenue"
  | "commission_payable"
  | "commission_paid"
  | "outstanding_commission"
  | "revenue_collection"
  | "deal_attribution"
  | "career_progression"
  | "target_achievement"
  | "client_acquisition";

const REPORT_OPTIONS: { value: ReportKey; label: string }[] = [
  { value: "employee_monthly", label: "Employee monthly revenue contribution" },
  { value: "employee_quarterly", label: "Employee quarterly performance" },
  { value: "employee_annual", label: "Employee annual performance" },
  { value: "department_revenue", label: "Department revenue" },
  { value: "group_revenue", label: "Group revenue" },
  { value: "commission_payable", label: "Commission payable" },
  { value: "commission_paid", label: "Commission paid" },
  { value: "outstanding_commission", label: "Outstanding commission" },
  { value: "revenue_collection", label: "Revenue collection" },
  { value: "deal_attribution", label: "Deal attribution" },
  { value: "career_progression", label: "Career progression" },
  { value: "target_achievement", label: "Target achievement" },
  { value: "client_acquisition", label: "Client acquisition" },
];

function quarterOf(date: string) {
  const month = Number(date.slice(5, 7));
  return `${date.slice(0, 4)} Q${Math.floor((month - 1) / 3) + 1}`;
}

export function FinancialReportsPage() {
  const { can } = useAuth();
  const allowed = can("revenue.view_all") || can("commission.view_all") || can("performance.view_all");
  const wsQ = useAdminWorkspace();
  const [report, setReport] = useState<ReportKey>("group_revenue");
  const [filters, setFilters] = useState<FinanceFilters>({});

  const ready = !!wsQ.data && allowed;
  const rows = useMemo<Record<string, unknown>[]>(() => {
    if (!wsQ.data || !ready) return [];
    const ws = wsQ.data as AdminWorkspace;
    const a = buildFinanceAnalytics(ws, filters);
    const profiles = ws.profiles;
    const ledger = a.ledger;
    const ledgerPayments = a.payments;

    switch (report) {
      case "employee_monthly":
      case "employee_quarterly":
      case "employee_annual": {
        const grouped = new Map<string, { employee: string; period: string; attributed: number; commission: number; entries: number }>();
        for (const l of ledger) {
          if (l.status === "rejected") continue;
          const date = l.created_at.slice(0, 10);
          const period = report === "employee_monthly" ? date.slice(0, 7) : report === "employee_quarterly" ? quarterOf(date) : date.slice(0, 4);
          const key = `${l.user_id}|${period}`;
          const current = grouped.get(key) ?? { employee: staffLabel(profiles, l.user_id), period, attributed: 0, commission: 0, entries: 0 };
          current.attributed += Number(l.reporting_attributed_revenue_kes ?? 0);
          current.commission += Number(l.reporting_commission_amount_kes ?? 0);
          current.entries += 1;
          grouped.set(key, current);
        }
        return Array.from(grouped.values()).sort((x, y) => `${x.employee}${x.period}`.localeCompare(`${y.employee}${y.period}`));
      }
      case "department_revenue":
        return a.byDepartment.map((d) => ({
          department: d.department,
          completed_deals: d.deals,
          revenue_collected: d.collected,
          employee_attributed: d.attributed,
          commission_earned: d.commission,
          outstanding_receivables: d.outstanding,
        }));
      case "group_revenue":
        return [
          {
            invoiced_revenue: a.invoiced,
            collected_company_revenue: a.collected,
            outstanding_receivables: a.outstanding,
            employee_attributed_revenue: a.attributedRevenue,
            commission_accrued: a.commissionEarned,
            commission_approved: a.commissionApproved,
            commission_paid: a.commissionPaid,
            unpaid_commission_liability: a.unpaidLiability,
            retained_after_commissions: a.retained,
            completed_deals: a.completedDeals.length,
            active_deals: a.activeDeals.length,
          },
        ];
      case "commission_payable":
        return ledger
          .filter((l) => ["approved", "partially_paid"].includes(l.status))
          .map((l) => {
            const paid = ledgerPayments.filter((p) => p.commission_ledger_id === l.id && p.status !== "reversed").reduce((s, p) => s + Number(p.amount), 0);
            return {
              employee: staffLabel(profiles, l.user_id),
              deal_id: l.deal_id,
              agreement_version: l.agreement_version,
              commission_rate: l.commission_rate,
              commission_approved: l.reporting_commission_amount_kes,
              paid,
              outstanding: Math.max(0, Number(l.reporting_commission_amount_kes) - paid),
              status: l.status,
            };
          });
      case "commission_paid":
        return ledgerPayments
          .filter((p) => p.status !== "reversed")
          .map((p) => {
            const l = ws.ledger.find((x) => x.id === p.commission_ledger_id);
            return {
              employee: staffLabel(profiles, p.user_id),
              deal_id: l?.deal_id ?? "",
              amount: p.amount,
              payment_method: p.payment_method,
              reference: p.payment_reference,
              paid_at: p.paid_at,
            };
          });
      case "outstanding_commission":
        return ledger
          .filter((l) => ["approved", "partially_paid"].includes(l.status))
          .map((l) => {
            const paid = ledgerPayments.filter((p) => p.commission_ledger_id === l.id && p.status !== "reversed").reduce((s, p) => s + Number(p.amount), 0);
            const outstanding = Math.max(0, Number(l.reporting_commission_amount_kes) - paid);
            return {
              employee: staffLabel(profiles, l.user_id),
              deal_id: l.deal_id,
              approved_amount: l.reporting_commission_amount_kes,
              paid_amount: paid,
              outstanding_amount: outstanding,
            };
          })
          .filter((r) => r.outstanding_amount > 0.005);
      case "revenue_collection":
        return a.collections.map((c) => {
          const deal = ws.deals.find((d) => d.id === c.deal_id);
          const inv = ws.invoices.find((i) => i.id === c.invoice_id);
          return {
            deal_ref: deal?.deal_ref ?? "",
            invoice_number: inv?.invoice_number ?? "",
            entry_type: c.entry_type,
            amount: c.amount,
            currency: c.currency,
            exchange_rate: c.exchange_rate,
            reporting_amount_kes: c.reporting_amount_kes,
            payment_method: c.payment_method,
            payment_reference: c.payment_reference,
            received_date: c.received_date,
            status: c.status,
          };
        });
      case "deal_attribution":
        return ws.attributions.filter((at) => a.deals.some((d) => d.id === at.deal_id)).map((at) => {
          const deal = ws.deals.find((d) => d.id === at.deal_id);
          return {
            deal_ref: deal?.deal_ref ?? "",
            deal_title: deal?.title ?? "",
            employee: staffLabel(profiles, at.user_id),
            role: at.role,
            share: at.share,
            attributed_revenue: at.attributed_revenue,
            status: at.status,
            approved_at: at.approved_at,
          };
        });
      case "career_progression":
        return ws.progressions.map((p) => {
          const cur = ws.careerLevels.find((c) => c.id === p.current_career_level_id);
          const next = ws.careerLevels.find((c) => c.id === p.recommended_career_level_id);
          return {
            employee: staffLabel(profiles, p.user_id),
            current_grade: cur?.name ?? "",
            recommended_grade: next?.name ?? "",
            review_period: p.review_period,
            target_achievement: p.target_achievement,
            training_completion: p.training_completion,
            md_approval_status: p.md_approval_status,
            effective_date: p.effective_date,
          };
        });
      case "target_achievement": {
        const targetRows: TargetRow[] = a.activeTargets;
        return targetRows.map((t) => {
          let actual = 0;
          if (t.target_type === "revenue") {
            if (t.target_scope === "employee" && t.user_id) {
              actual = ledger.filter((l) => l.user_id === t.user_id).reduce((s, l) => s + Number(l.reporting_attributed_revenue_kes ?? 0), 0);
            } else if (t.target_scope === "department" && t.department) {
              actual = a.byDepartment.find((d) => d.department === t.department)?.collected ?? 0;
            } else {
              actual = a.collected;
            }
          } else if (t.target_type === "leads") {
            actual = a.deals.filter((d) => !t.user_id || d.originator_id === t.user_id || d.created_by === t.user_id).length;
          } else if (t.target_type === "transaction_completion") {
            actual = a.completedDeals.filter((d) => !t.user_id || dealDepartment(ws, d) === employeeDepartment(ws, t.user_id)).length;
          } else if (t.target_type === "conversion") {
            actual = ws.attributions.filter((at) => at.role === "client_conversion" && (!t.user_id || at.user_id === t.user_id) && at.status === "verified").length;
          }
          return {
            target: t.title,
            scope: t.target_scope,
            employee_department: t.user_id ? staffLabel(profiles, t.user_id) : t.department ?? "Group",
            target_type: TARGET_TYPE_LABEL[t.target_type] ?? t.target_type,
            period: `${t.period_start} → ${t.period_end}`,
            target_amount: t.target_amount,
            actual_amount: actual,
            achievement_percent: Number(t.target_amount) > 0 ? `${round2((actual / Number(t.target_amount)) * 100)}%` : "—",
          };
        });
      }
      case "client_acquisition":
        return a.byClient.map((c) => ({
          client: c.client,
          deals: c.deals,
          collected_revenue: c.collected,
        }));
    }
  }, [wsQ.data, ready, report, filters]);

  if (!allowed) return <EmptyState message="Financial reports are restricted to authorised management." />;
  if (wsQ.isLoading) return <LoadingState label="Loading financial reports…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load reports." />;

  const reportLabel = REPORT_OPTIONS.find((o) => o.value === report)?.label ?? report;
  const headers = rows.length > 0 ? Object.keys(rows[0] ?? {}) : [];
  const subtitle = `Report: ${reportLabel}. Filters: ${filters.from ?? "start"} to ${filters.to ?? "today"}, department ${filters.department ?? "all"}, employee ${filters.employeeId ? staffLabel(wsQ.data.profiles, filters.employeeId) : "all"}. Generated ${formatDateTime(new Date().toISOString())}.`;
  const print = () => printStatement(`Murivest — ${reportLabel}`, subtitle, tableHtml(headers, rows.map((r) => headers.map((h) => r[h]))));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial Reports"
        description="Live revenue, collection, attribution, commission, performance and career reports with CSV and PDF (print) export."
        actions={
          <>
            <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv(`murivest-${report}.csv`, rows)}>
              <Download className="size-4" /> CSV
            </Button>
            <Button size="sm" variant="outline" disabled={!rows.length} onClick={print}>
              <Printer className="size-4" /> PDF / Print
            </Button>
          </>
        }
      />
      <Panel title="Report options">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Report">
            <select className={SELECT} value={report} onChange={(e) => setReport(e.target.value as ReportKey)}>
              {REPORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          <Field label="From">
            <Input type="date" value={filters.from ?? ""} onChange={(e) => setFilters({ ...filters, from: e.target.value || null })} />
          </Field>
          <Field label="To">
            <Input type="date" value={filters.to ?? ""} onChange={(e) => setFilters({ ...filters, to: e.target.value || null })} />
          </Field>
          <Field label="Department">
            <select className={SELECT} value={filters.department ?? ""} onChange={(e) => setFilters({ ...filters, department: e.target.value || undefined })}>
              <option value="">All departments</option>
              {uniqueDepartments(wsQ.data as never).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </Field>
          <Field label="Employee">
            <select className={SELECT} value={filters.employeeId ?? ""} onChange={(e) => setFilters({ ...filters, employeeId: e.target.value || undefined })}>
              <option value="">All employees</option>
              {wsQ.data.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            </select>
          </Field>
        </div>
      </Panel>

      <Panel title={reportLabel} description={`${rows.length} row(s) — permissions and filters applied.`}>
        {rows.length === 0 ? (
          <EmptyState message="No data for this report and filter." />
        ) : (
          <DataTable columns={headers.map((h) => labelize(h))}>
            {rows.map((row, i) => (
              <Row key={i}>
                {headers.map((h) => (
                  <Cell key={h} className={typeof row[h] === "number" ? "tabular-nums" : ""}>
                    {typeof row[h] === "number"
                      ? /amount|revenue|commission|collected|outstanding|paid|fee|attributed|approved|liability|retained|invoiced/i.test(h)
                        ? formatKsh(row[h] as number)
                        : String(round2(row[h] as number))
                      : /status/.test(h)
                        ? <StatusBadge tone={statusTone(String(row[h]))}>{labelize(String(row[h]))}</StatusBadge>
                        : h.includes("_at") || h.includes("date")
                          ? formatDate(String(row[h] ?? ""))
                          : text(String(row[h] ?? ""))}
                  </Cell>
                ))}
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>
    </div>
  );
}

function round2(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function RevenueAuditPage() {
  const { can } = useAuth();
  const allowed = can("revenue.audit") || can("revenue.view_all") || can("commission.review");
  const wsQ = useAdminWorkspace();
  const [entityFilter, setEntityFilter] = useState("");

  if (!allowed) return <EmptyState message="Audit and approvals are restricted to authorised management." />;
  if (wsQ.isLoading) return <LoadingState label="Loading approvals and audit history…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load audit workspace." />;
  const ws = wsQ.data;

  const pendingCollections = ws.collections.filter((c) => c.status === "pending_verification");
  const pendingLedger = ws.ledger.filter((l) => ["eligible", "pending_commission_approval"].includes(l.status) && Number(l.commission_amount) > 0);
  const pendingComp = ws.compensation.filter((c) => ["draft", "pending_approval"].includes(c.approval_status));
  const pendingProgressions = ws.progressions.filter((p) => p.status === "pending" || p.md_approval_status === "pending");
  const pendingDeals = ws.deals.filter((d) => ["draft", "submitted", "rejected"].includes(d.attribution_status) && !d.cancelled_at);
  const pendingRequests = ws.approvals.filter((r) => r.status === "pending");

  const queue = [
    ...pendingDeals.map((d) => ({
      type: "Attribution / deal approval",
      title: `${d.deal_ref} — ${d.title}`,
      status: d.attribution_status,
      date: d.created_at,
      to: "/app/admin/revenue-attribution",
    })),
    ...pendingCollections.map((c) => {
      const deal = ws.deals.find((d) => d.id === c.deal_id);
      return { type: "Revenue verification", title: `${deal?.deal_ref ?? ""} — ${formatKsh(Number(c.reporting_amount_kes))} ${c.entry_type}`, status: c.status, date: c.created_at, to: "/app/admin/revenue-collections" };
    }),
    ...pendingLedger.map((l) => {
      const deal = ws.deals.find((d) => d.id === l.deal_id);
      return { type: "Commission approval", title: `${deal?.deal_ref ?? ""} — ${staffLabel(ws.profiles, l.user_id)} — ${formatKsh(Number(l.reporting_commission_amount_kes))}`, status: l.status, date: l.created_at, to: "/app/admin/commission" };
    }),
    ...pendingComp.map((c) => ({
      type: "Compensation change",
      title: `${staffLabel(ws.profiles, c.user_id)} — ${c.agreement_version} (${formatPct(Number(c.commission_rate))})`,
      status: c.approval_status,
      date: c.created_at,
      to: "/app/admin/compensation",
    })),
    ...pendingProgressions.map((p) => ({
      type: "Promotion / career review",
      title: `${staffLabel(ws.profiles, p.user_id)} — ${p.review_period ?? "Review"}`,
      status: p.md_approval_status,
      date: p.created_at,
      to: "/app/admin/career-progression",
    })),
    ...pendingRequests.map((r) => ({
      type: REQUEST_TYPE_LABEL[r.request_type] ?? r.request_type,
      title: r.title,
      status: r.status,
      date: r.requested_at,
      to: r.related_deal_id ? "/app/admin/revenue-attribution" : "/app/admin/revenue-audit",
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const auditRows = ws.audits.filter((a) => !entityFilter || a.entity_type === entityFilter);
  const entities = Array.from(new Set(ws.audits.map((a) => a.entity_type))).sort();
  const exportAudit = () =>
    downloadCsv(
      "murivest-revenue-audit.csv",
      auditRows.map((a) => ({
        timestamp: a.created_at,
        entity_type: a.entity_type,
        entity_id: a.entity_id,
        action: a.action,
        reason: a.reason,
        performed_by: staffLabel(ws.profiles, a.performed_by),
        previous_values: a.previous_values,
        new_values: a.new_values,
      })),
    );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit & Approvals"
        description="Central approval queue across deals, attributions, revenue verification, commissions, compensation and promotions, with an append-only audit trail."
        actions={
          <Button size="sm" variant="outline" onClick={exportAudit}>
            <Download className="size-4" /> Export audit CSV
          </Button>
        }
      />

      <Panel title="Pending approvals" description={`${queue.length} item(s) awaiting a decision.`}>
        {queue.length === 0 ? (
          <EmptyState message="No approvals are pending." />
        ) : (
          <DataTable columns={["Type", "Item", "Status", "Submitted / created", ""]}>
            {queue.map((item, index) => (
              <Row key={`${item.type}-${index}`}>
                <Cell>{item.type}</Cell>
                <Cell>{item.title}</Cell>
                <Cell><StatusBadge tone={statusTone(item.status)}>{labelize(item.status)}</StatusBadge></Cell>
                <Cell muted>{formatDateTime(item.date)}</Cell>
                <Cell>
                  <Button asChild size="sm" variant="outline">
                    <Link to={item.to}>Review</Link>
                  </Button>
                </Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>

      <Panel
        title="Approval requests log"
        description="Explicit approvals requested by staff or management."
      >
        {ws.approvals.length === 0 ? (
          <p className="text-sm text-muted-foreground">No explicit approval requests have been raised.</p>
        ) : (
          <DataTable columns={["Type", "Title", "Requested by", "Requested", "Status", "Decision note"]}>
            {ws.approvals.map((r) => (
              <Row key={r.id}>
                <Cell>{REQUEST_TYPE_LABEL[r.request_type] ?? labelize(r.request_type)}</Cell>
                <Cell>{r.title}</Cell>
                <Cell muted>{staffLabel(ws.profiles, r.requested_by)}</Cell>
                <Cell muted>{formatDateTime(r.requested_at)}</Cell>
                <Cell><StatusBadge tone={statusTone(r.status)}>{labelize(r.status)}</StatusBadge></Cell>
                <Cell muted>{text(r.decision_note)}</Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>

      <Panel
        title="Revenue audit history"
        description="Append-only record of sensitive financial changes, approvals, reversals and amendments."
        actions={
          <select className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)}>
            <option value="">All entities</option>
            {entities.map((e) => <option key={e} value={e}>{labelize(e)}</option>)}
          </select>
        }
      >
        {auditRows.length === 0 ? (
          <EmptyState message="No audit entries yet." />
        ) : (
          <DataTable columns={["Timestamp", "Entity", "Action", "Reason", "Performed by", "New values"]}>
            {auditRows.slice(0, 250).map((a) => (
              <Row key={a.id}>
                <Cell muted>{formatDateTime(a.created_at)}</Cell>
                <Cell muted>{labelize(a.entity_type)}{a.entity_id ? ` · ${a.entity_id.slice(0, 8)}` : ""}</Cell>
                <Cell><StatusBadge tone={statusTone(a.action)}>{labelize(a.action)}</StatusBadge></Cell>
                <Cell muted>{text(a.reason)}</Cell>
                <Cell muted>{staffLabel(ws.profiles, a.performed_by)}</Cell>
                <Cell muted className="max-w-xs truncate font-mono text-[11px]">
                  {a.new_values ? JSON.stringify(a.new_values).slice(0, 160) : "—"}
                </Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>
    </div>
  );
}
