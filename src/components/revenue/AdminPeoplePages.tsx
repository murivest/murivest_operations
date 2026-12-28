import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Plus } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, friendlyError, text } from "@/lib/format";
import {
  COMMISSION_BASIS_LABELS,
  commissionBasisForCareerLevel,
  formatKsh,
  formatPct,
} from "@/lib/commission";
import { callRpc, newTables, rpcErrorMessage } from "@/lib/queries";
import {
  APPROVAL_STATUS_LABEL,
  CLASSIFICATION_LABEL,
  PERIOD_LABEL,
  TARGET_TYPE_LABEL,
  downloadCsv,
  labelize,
  statusTone,
} from "@/lib/revenue";
import { employeeDepartment } from "./analytics";
import {
  staffLabel,
  useAdminWorkspace,
  type AdminWorkspace,
  type CareerLevelRow,
  type RevenueSourceRow,
  type ScorecardRow,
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
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

function useInvalidateRevenue() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["revenue-admin-workspace"] });
    queryClient.invalidateQueries({ queryKey: ["revenue-own-workspace"] });
  };
}

function StatRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/70 py-2 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

function employeeMetrics(ws: AdminWorkspace, userId: string) {
  const ledger = ws.ledger.filter((l) => l.user_id === userId && l.status !== "rejected");
  const attributed = ledger.reduce((s, l) => s + Number(l.reporting_attributed_revenue_kes ?? 0), 0);
  const earned = ledger.reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
  const approved = ws.ledger
    .filter((l) => l.user_id === userId && ["approved", "partially_paid", "paid"].includes(l.status) && Number(l.reporting_commission_amount_kes) > 0)
    .reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
  const paid = ws.payments.filter((p) => p.user_id === userId && p.status !== "reversed").reduce((s, p) => s + Number(p.amount ?? 0), 0);
  const outstanding = Math.max(0, approved - paid);
  const participantDeals = new Set<string>();
  for (const d of ws.deals) {
    if ([d.deal_lead, d.originator_id, d.deal_owner, d.created_by].includes(userId)) participantDeals.add(d.id);
  }
  for (const a of ws.attributions) if (a.user_id === userId) participantDeals.add(a.deal_id);
  const originated = ws.deals.filter((d) => d.originator_id === userId || (d.originator_id === null && d.deal_lead === userId && d.created_by === userId)).length;
  const convertedDeals = new Set(
    ws.attributions.filter((a) => a.user_id === userId && a.role === "client_conversion" && ["verified", "approved"].includes(a.status)).map((a) => a.deal_id),
  ).size;
  const completed = ws.deals.filter((d) => d.stage === "completed" && participantDeals.has(d.id)).length;
  const comp = ws.compensation.find((c) => c.user_id === userId && c.effective_to === null)
    ?? ws.compensation.find((c) => c.user_id === userId);
  const dept = comp?.department || ws.profiles.find((p) => p.id === userId)?.department || "";
  const targets = ws.targets.filter(
    (t) => t.status === "active" && t.target_type === "revenue" && (
      (t.target_scope === "employee" && t.user_id === userId)
      || (t.target_scope === "department" && t.department === dept)
      || t.target_scope === "group"
    ),
  );
  const targetAmount = targets.reduce((s, t) => s + Number(t.target_amount ?? 0), 0);
  const achievement = targetAmount > 0 ? (attributed / targetAmount) * 100 : 0;
  const latestProgression = ws.progressions.find((p) => p.user_id === userId);
  return {
    attributed,
    earned,
    approved,
    paid,
    outstanding,
    participantDeals: participantDeals.size,
    originated,
    convertedDeals,
    completed,
    comp,
    dept,
    targetAmount,
    achievement,
    latestProgression,
  };
}

export function EmployeePerformancePage() {
  const { can } = useAuth();
  const allowed = can("performance.view_all") || can("revenue.view_all");
  const wsQ = useAdminWorkspace();
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  if (!allowed) return <EmptyState message="Employee performance is restricted to authorised managers." />;
  if (wsQ.isLoading) return <LoadingState label="Loading employee performance register…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load employee performance." />;
  const ws = wsQ.data;

  const departments = Array.from(new Set(ws.profiles.map((p) => p.department || employeeDepartment(ws as never, p.id)))).sort();
  const rows = ws.profiles
    .filter((p) => p.active)
    .map((p) => ({ profile: p, ...employeeMetrics(ws, p.id) }))
    .filter((r) => {
      if (department && r.dept !== department) return false;
      const needle = search.trim().toLowerCase();
      if (!needle) return true;
      return `${r.profile.full_name} ${r.profile.email} ${r.profile.employee_number ?? ""} ${r.profile.job_title} ${r.dept} ${r.comp?.career_levels?.name ?? ""}`.toLowerCase().includes(needle);
    });

  const selectedRow = selected ? rows.find((r) => r.profile.id === selected) ?? null : null;
  const exportRows = () =>
    downloadCsv(
      "murivest-employee-performance.csv",
      rows.map((r) => ({
        name: r.profile.full_name,
        employee_number: r.profile.employee_number,
        department: r.dept,
        position: r.profile.job_title,
        career_level: r.comp?.career_levels?.name ?? "",
        employment_classification: r.comp ? CLASSIFICATION_LABEL[r.comp.employment_classification] ?? r.comp.employment_classification : "",
        employment_start_date: r.profile.employment_start_date,
        assigned_target: r.targetAmount,
        attributed_revenue: r.attributed,
        collected_revenue_contribution: r.attributed,
        leads_originated: r.originated,
        clients_converted: r.convertedDeals,
        deals_supported: r.participantDeals,
        completed_transactions: r.completed,
        commission_earned: r.earned,
        commission_paid: r.paid,
        commission_outstanding: r.outstanding,
        target_achievement_percent: Math.round(r.achievement * 10) / 10,
        career_status: r.latestProgression?.md_approval_status ?? r.comp?.approval_status ?? "not_configured",
      })),
    );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employee Performance"
        description="Searchable employee performance register covering targets, attribution, leads, conversions, deals, commissions and career status."
        actions={
          <Button size="sm" variant="outline" onClick={exportRows}>
            <Download className="size-4" /> Export CSV
          </Button>
        }
      />
      <Panel>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search employee">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, number, role, department…" />
          </Field>
          <Field label="Department">
            <select className={SELECT} value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">All departments</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </Field>
        </div>
      </Panel>

      <Panel title="Employee performance register" description={`${rows.length} active employee(s)`}>
        {rows.length === 0 ? (
          <EmptyState message="No employees match your filters." />
        ) : (
          <DataTable columns={["Employee", "Department / position", "Career level", "Attributed revenue", "Commission earned", "Commission paid", "Outstanding", "Target achievement", "Completed deals", ""]}>
            {rows.map((r) => (
              <Row key={r.profile.id}>
                <Cell>
                  <p className="font-medium">{text(r.profile.full_name)}</p>
                  <p className="text-xs text-muted-foreground">{r.profile.employee_number ? `#${r.profile.employee_number} · ` : ""}{r.profile.email}</p>
                </Cell>
                <Cell muted>
                  <p>{r.dept || "Unassigned"}</p>
                  <p className="text-xs">{text(r.profile.job_title)}</p>
                </Cell>
                <Cell muted>
                  <p>{r.comp?.career_levels?.name ?? "Not configured"}</p>
                  <p className="text-xs">{r.comp ? CLASSIFICATION_LABEL[r.comp.employment_classification] : "—"} · {r.comp ? formatPct(Number(r.comp.commission_rate)) : "—"}</p>
                </Cell>
                <Cell className="tabular-nums">{formatKsh(r.attributed)}</Cell>
                <Cell className="tabular-nums">{formatKsh(r.earned)}</Cell>
                <Cell className="tabular-nums">{formatKsh(r.paid)}</Cell>
                <Cell className="tabular-nums">{formatKsh(r.outstanding)}</Cell>
                <Cell className="tabular-nums">{r.targetAmount > 0 ? `${Math.round(r.achievement)}%` : "—"}</Cell>
                <Cell muted>{r.completed}</Cell>
                <Cell>
                  <Button size="sm" variant="outline" onClick={() => setSelected(r.profile.id)}>Profile</Button>
                </Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          {selectedRow ? (
            <>
              <DialogHeader>
                <DialogTitle>{selectedRow.profile.full_name || selectedRow.profile.email}</DialogTitle>
                <DialogDescription>
                  {selectedRow.dept || "Unassigned"} · {selectedRow.profile.job_title || "Position not set"} · {selectedRow.comp?.career_levels?.name ?? "Career level not configured"}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <StatRow label="Employee number" value={selectedRow.profile.employee_number ?? "—"} />
                  <StatRow label="Employment classification" value={selectedRow.comp ? CLASSIFICATION_LABEL[selectedRow.comp.employment_classification] ?? selectedRow.comp.employment_classification : "—"} />
                  <StatRow label="Employment start" value={formatDate(selectedRow.profile.employment_start_date)} />
                  <StatRow label="Fixed salary" value={selectedRow.comp?.employment_classification === "commission_only" ? "Not applicable — commission-based" : selectedRow.comp?.fixed_salary != null ? formatKsh(Number(selectedRow.comp.fixed_salary)) : "Not configured"} />
                  <StatRow label="Commission rate" value={selectedRow.comp ? formatPct(Number(selectedRow.comp.commission_rate)) : "—"} />
                  <StatRow label="Agreement version" value={selectedRow.comp?.agreement_version ?? "—"} />
                  <StatRow label="Assigned revenue target" value={selectedRow.targetAmount > 0 ? formatKsh(selectedRow.targetAmount) : "—"} />
                </div>
                <div>
                  <StatRow label="Attributed revenue" value={formatKsh(selectedRow.attributed)} />
                  <StatRow label="Commission earned" value={formatKsh(selectedRow.earned)} />
                  <StatRow label="Commission approved" value={formatKsh(selectedRow.approved)} />
                  <StatRow label="Commission paid" value={formatKsh(selectedRow.paid)} />
                  <StatRow label="Commission outstanding" value={formatKsh(selectedRow.outstanding)} />
                  <StatRow label="Leads originated" value={selectedRow.originated} />
                  <StatRow label="Clients converted" value={selectedRow.convertedDeals} />
                  <StatRow label="Deals supported / completed" value={`${selectedRow.participantDeals} / ${selectedRow.completed}`} />
                </div>
              </div>

              <Panel title="Commission entries">
                {ws.ledger.filter((l) => l.user_id === selectedRow.profile.id).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No commission entries.</p>
                ) : (
                  <DataTable columns={["Deal", "Attributed", "Rate", "Commission", "Status", "Agreement"]}>
                    {ws.ledger.filter((l) => l.user_id === selectedRow.profile.id).map((l) => {
                      const deal = ws.deals.find((d) => d.id === l.deal_id);
                      return (
                        <Row key={l.id}>
                          <Cell>{deal?.deal_ref ?? l.deal_id.slice(0, 8)}</Cell>
                          <Cell className="tabular-nums">{formatKsh(Number(l.reporting_attributed_revenue_kes))}</Cell>
                          <Cell>{formatPct(Number(l.commission_rate))}</Cell>
                          <Cell className="tabular-nums">{formatKsh(Number(l.reporting_commission_amount_kes))}</Cell>
                          <Cell><StatusBadge tone={statusTone(l.status)}>{labelize(l.status)}</StatusBadge></Cell>
                          <Cell muted>{l.agreement_version}</Cell>
                        </Row>
                      );
                    })}
                  </DataTable>
                )}
              </Panel>

              <Panel title="Performance reviews & career progression">
                {selectedRow.latestProgression ? (
                  <p className="text-sm text-muted-foreground">
                    Latest career review: <span className="font-medium text-foreground">{labelize(selectedRow.latestProgression.md_approval_status)}</span>
                    {selectedRow.latestProgression.effective_date ? ` · effective ${formatDate(selectedRow.latestProgression.effective_date)}` : ""}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">No career review recorded.</p>
                )}
                {ws.reviews.filter((r) => r.user_id === selectedRow.profile.id).slice(0, 5).map((r) => (
                  <div key={r.id} className="mt-2 rounded border border-border p-2 text-xs">
                    <span className="font-medium">{r.review_period}</span> · Total score {Number(r.total_score).toFixed(1)}% · {labelize(r.status)}
                    {r.manager_comments ? <p className="mt-1 text-muted-foreground">{r.manager_comments}</p> : null}
                  </div>
                ))}
              </Panel>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function TargetsAdminPage() {
  const { can, profile } = useAuth();
  const allowed = can("targets.manage") || can("performance.review");
  const wsQ = useAdminWorkspace();
  const invalidate = useInvalidateRevenue();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TargetRow | null>(null);
  const [form, setForm] = useState({
    scope: "employee",
    userId: "",
    department: "",
    targetType: "revenue",
    title: "",
    targetAmount: "",
    unit: "KES",
    periodType: "monthly",
    periodStart: new Date().toISOString().slice(0, 10),
    periodEnd: new Date(new Date().setMonth(new Date().getMonth() + 1)).toISOString().slice(0, 10),
    description: "",
  });
  const [scoreOpen, setScoreOpen] = useState(false);
  const [scoreForm, setScoreForm] = useState<Partial<ScorecardRow>>({});
  const [scoreEditingId, setScoreEditingId] = useState<string | null>(null);

  const saveTarget = useMutation({
    mutationFn: async () => {
      if (!form.title.trim()) throw new Error("Title is required.");
      if (Number(form.targetAmount) < 0) throw new Error("Target amount cannot be negative.");
      if (form.periodEnd < form.periodStart) throw new Error("Period end must be on or after period start.");
      if (form.scope === "employee" && !form.userId) throw new Error("Select an employee for an employee target.");
      if (form.scope === "department" && !form.department.trim()) throw new Error("Enter a department for a department target.");
      const payload = {
        user_id: form.scope === "employee" ? form.userId : null,
        department: form.scope === "department" ? form.department.trim() : form.scope === "employee" ? employeeDepartment(wsQ.data as never, form.userId) : null,
        target_scope: form.scope,
        target_type: form.targetType,
        title: form.title.trim(),
        description: form.description.trim() || null,
        target_amount: Number(form.targetAmount) || 0,
        unit: form.unit,
        period_type: form.periodType,
        period_start: form.periodStart,
        period_end: form.periodEnd,
        updated_at: new Date().toISOString(),
      };
      if (editing) {
        const { error } = await newTables.from("employee_targets").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const { error } = await newTables.from("employee_targets").insert({ ...payload, created_by: profile?.id ?? null, status: "active" });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(editing ? "Target updated." : "Target created.");
      setOpen(false);
      setEditing(null);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to save target."),
  });

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await newTables.from("employee_targets").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Target status updated."); invalidate(); },
    onError: (e) => toast.error(friendlyError(e, "Unable to update target.")),
  });

  const saveScorecard = useMutation({
    mutationFn: async () => {
      const values = {
        position_name: (scoreForm.position_name ?? "default").trim(),
        revenue_weight: Number(scoreForm.revenue_weight ?? 0),
        new_business_weight: Number(scoreForm.new_business_weight ?? 0),
        conversion_weight: Number(scoreForm.conversion_weight ?? 0),
        client_service_weight: Number(scoreForm.client_service_weight ?? 0),
        operational_weight: Number(scoreForm.operational_weight ?? 0),
        active: scoreForm.active ?? true,
        updated_at: new Date().toISOString(),
      };
      const sum = values.revenue_weight + values.new_business_weight + values.conversion_weight + values.client_service_weight + values.operational_weight;
      if (!values.position_name) throw new Error("Position name is required.");
      if (sum !== 100) throw new Error(`Weights must equal 100% (currently ${sum}%).`);
      if (scoreEditingId) {
        const { error } = await newTables.from("performance_scorecards").update(values).eq("id", scoreEditingId);
        if (error) throw error;
      } else {
        const { error } = await newTables.from("performance_scorecards").insert(values);
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success("Scorecard weights saved."); setScoreOpen(false); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to save scorecard."),
  });

  if (!allowed) return <EmptyState message="Targets and KPIs are restricted to management." />;
  if (wsQ.isLoading) return <LoadingState label="Loading targets…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load targets." />;
  const ws = wsQ.data;

  function openTarget(t: TargetRow | null) {
    setEditing(t);
    setForm(t ? {
      scope: t.target_scope,
      userId: t.user_id ?? "",
      department: t.department ?? "",
      targetType: t.target_type,
      title: t.title,
      targetAmount: String(t.target_amount ?? ""),
      unit: t.unit,
      periodType: t.period_type,
      periodStart: t.period_start,
      periodEnd: t.period_end,
      description: t.description ?? "",
    } : {
      scope: "employee",
      userId: "",
      department: "",
      targetType: "revenue",
      title: "",
      targetAmount: "",
      unit: "KES",
      periodType: "monthly",
      periodStart: new Date().toISOString().slice(0, 10),
      periodEnd: new Date(new Date().setMonth(new Date().getMonth() + 1)).toISOString().slice(0, 10),
      description: "",
    });
    setOpen(true);
  }

  function openScore(card: ScorecardRow | null) {
    setScoreEditingId(card?.id ?? null);
    setScoreForm(card ?? {
      position_name: "",
      revenue_weight: 40,
      new_business_weight: 20,
      conversion_weight: 15,
      client_service_weight: 15,
      operational_weight: 10,
      active: true,
    });
    setScoreOpen(true);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Targets & KPIs"
        description="Group, department and individual revenue and activity targets with history, plus configurable performance scorecard weights."
        actions={<Button size="sm" onClick={() => openTarget(null)}><Plus className="size-4" /> Add target</Button>}
      />

      <Panel title="Target register" description="Archived and suspended targets remain visible as target history. Active recurring targets automatically send email, in-app and device reminders at period start, three days before period end and at period end.">
        {ws.targets.length === 0 ? (
          <EmptyState message="No targets have been created." hint="Create a group, department or employee target." />
        ) : (
          <DataTable columns={["Target", "Scope", "Period", "Target", "Status", "Actions"]}>
            {ws.targets.map((t) => (
              <Row key={t.id}>
                <Cell>
                  <p className="font-medium">{t.title}</p>
                  <p className="text-xs text-muted-foreground">{TARGET_TYPE_LABEL[t.target_type] ?? t.target_type}</p>
                </Cell>
                <Cell muted>{t.target_scope === "employee" ? staffLabel(ws.profiles, t.user_id) : t.target_scope === "department" ? t.department : "Group"}</Cell>
                <Cell muted>
                  <p>{PERIOD_LABEL[t.period_type] ?? t.period_type}</p>
                  <p className="text-xs">{formatDate(t.period_start)} → {formatDate(t.period_end)}</p>
                </Cell>
                <Cell className="tabular-nums">{t.target_type === "revenue" ? formatKsh(Number(t.target_amount)) : `${Number(t.target_amount).toLocaleString()} ${t.unit}`}</Cell>
                <Cell><StatusBadge tone={statusTone(t.status)}>{labelize(t.status)}</StatusBadge></Cell>
                <Cell>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="outline" onClick={() => openTarget(t)}>Edit</Button>
                    {t.status !== "suspended" && t.status !== "archived" ? (
                      <Button size="sm" variant="ghost" onClick={() => updateStatus.mutate({ id: t.id, status: "suspended" })}>Suspend</Button>
                    ) : t.status === "suspended" ? (
                      <Button size="sm" variant="ghost" onClick={() => updateStatus.mutate({ id: t.id, status: "active" })}>Activate</Button>
                    ) : null}
                    {t.status !== "archived" ? (
                      <Button size="sm" variant="ghost" onClick={() => updateStatus.mutate({ id: t.id, status: "archived" })}>Archive</Button>
                    ) : null}
                  </div>
                </Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>

      <Panel
        title="Performance scorecard weights"
        description="Configure weights per position. Total weights must equal 100%."
        actions={<Button size="sm" variant="outline" onClick={() => openScore(null)}>Add position</Button>}
      >
        <DataTable columns={["Position", "Revenue", "New business", "Conversion / execution", "Client / service", "Reporting / ops", "Total", "Active", ""]}>
          {ws.scorecards.map((s) => (
            <Row key={s.id}>
              <Cell>{s.position_name}</Cell>
              <Cell muted>{s.revenue_weight}%</Cell>
              <Cell muted>{s.new_business_weight}%</Cell>
              <Cell muted>{s.conversion_weight}%</Cell>
              <Cell muted>{s.client_service_weight}%</Cell>
              <Cell muted>{s.operational_weight}%</Cell>
              <Cell muted>{s.revenue_weight + s.new_business_weight + s.conversion_weight + s.client_service_weight + s.operational_weight}%</Cell>
              <Cell><StatusBadge tone={s.active ? "success" : "neutral"}>{s.active ? "Active" : "Inactive"}</StatusBadge></Cell>
              <Cell><Button size="sm" variant="outline" onClick={() => openScore(s)}>Edit</Button></Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setEditing(null); }}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit target" : "Add target"}</DialogTitle>
            <DialogDescription>Targets apply for the selected period; historical targets are retained when archived.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Scope">
              <select className={SELECT} value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })}>
                <option value="employee">Individual employee</option>
                <option value="department">Department</option>
                <option value="group">Group</option>
              </select>
            </Field>
            {form.scope === "employee" ? (
              <Field label="Employee">
                <select className={SELECT} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
                  <option value="">Select employee</option>
                  {ws.profiles.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                </select>
              </Field>
            ) : form.scope === "department" ? (
              <Field label="Department">
                <Input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
              </Field>
            ) : null}
            <Field label="Target type">
              <select className={SELECT} value={form.targetType} onChange={(e) => setForm({ ...form, targetType: e.target.value })}>
                {Object.entries(TARGET_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Target title">
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Q1 revenue contribution" />
            </Field>
            <Field label="Target amount">
              <Input type="number" min="0" value={form.targetAmount} onChange={(e) => setForm({ ...form, targetAmount: e.target.value })} />
            </Field>
            <Field label="Unit">
              <Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="KES / leads / deals" />
            </Field>
            <Field label="Period type">
              <select className={SELECT} value={form.periodType} onChange={(e) => setForm({ ...form, periodType: e.target.value })}>
                {Object.entries(PERIOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Period start">
              <Input type="date" value={form.periodStart} onChange={(e) => setForm({ ...form, periodStart: e.target.value })} />
            </Field>
            <Field label="Period end">
              <Input type="date" value={form.periodEnd} onChange={(e) => setForm({ ...form, periodEnd: e.target.value })} />
            </Field>
            <Field label="Description / notes" className="sm:col-span-2">
              <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => saveTarget.mutate()} disabled={saveTarget.isPending}>{saveTarget.isPending ? "Saving…" : "Save target"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={scoreOpen} onOpenChange={setScoreOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{scoreEditingId ? "Edit scorecard weights" : "Add position scorecard"}</DialogTitle>
            <DialogDescription>All five weights must total exactly 100%.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Position name" className="sm:col-span-2">
              <Input value={scoreForm.position_name ?? ""} onChange={(e) => setScoreForm({ ...scoreForm, position_name: e.target.value })} placeholder="default / Capital Analyst / Property Manager" />
            </Field>
            {([
              { key: "revenue_weight", label: "Revenue contribution" },
              { key: "new_business_weight", label: "New business generation" },
              { key: "conversion_weight", label: "Conversion & execution" },
              { key: "client_service_weight", label: "Client retention & service" },
              { key: "operational_weight", label: "Reporting & operational discipline" },
            ] as const).map(({ key, label }) => (
              <Field key={key} label={`${label} (%)`}>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  value={String(scoreForm[key] ?? 0)}
                  onChange={(e) => setScoreForm({ ...scoreForm, [key]: Number(e.target.value) })}
                />
              </Field>
            ))}
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Total:{" "}
              {Number(scoreForm.revenue_weight ?? 0) + Number(scoreForm.new_business_weight ?? 0) + Number(scoreForm.conversion_weight ?? 0) + Number(scoreForm.client_service_weight ?? 0) + Number(scoreForm.operational_weight ?? 0)}%
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setScoreOpen(false)}>Cancel</Button>
            <Button onClick={() => saveScorecard.mutate()} disabled={saveScorecard.isPending}>Save weights</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function CompensationAdminPage() {
  const { can, profile } = useAuth();
  const allowed = can("compensation.manage") || can("compensation.view_all");
  const wsQ = useAdminWorkspace();
  const invalidate = useInvalidateRevenue();
  const [agreementOpen, setAgreementOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState("");
  const [agreementForm, setAgreementForm] = useState({
    userId: "",
    careerLevelId: "",
    department: "",
    classification: "commission_only",
    engagementType: "standard_employment",
    fixedSalary: "",
    commissionRatePercent: "3",
    commissionBasis: "attributed_collected_revenue",
    agreementVersion: "v1",
    effectiveFrom: new Date().toISOString().slice(0, 10),
    documentPath: "",
  });
  const [recordForm, setRecordForm] = useState({
    userId: "",
    category: "fixed_salary",
    title: "",
    amount: "",
    currency: "KES",
    periodStart: new Date().toISOString().slice(0, 7) + "-01",
    periodEnd: new Date().toISOString().slice(0, 10),
    notes: "",
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  const createAgreement = useMutation({
    mutationFn: async () => {
      if (!agreementForm.userId) throw new Error("Select an employee.");
      if (!agreementForm.careerLevelId) throw new Error("Select a career level.");
      const rate = Number(agreementForm.commissionRatePercent) / 100;
      if (!Number.isFinite(rate) || rate < 0 || rate > 1) throw new Error("Commission rate must be between 0% and 100%.");
      if (agreementForm.classification === "commission_only" && agreementForm.fixedSalary.trim()) {
        throw new Error("Commission-based engagements cannot have a fixed monthly salary.");
      }
      const { error } = await newTables.from("employee_compensation").insert({
        user_id: agreementForm.userId,
        career_level_id: agreementForm.careerLevelId,
        department: agreementForm.department.trim() || null,
        employment_classification: agreementForm.classification,
        engagement_type: agreementForm.engagementType,
        fixed_salary: agreementForm.fixedSalary.trim() ? Number(agreementForm.fixedSalary) : null,
        commission_rate: rate,
        commission_basis: agreementForm.commissionBasis,
        agreement_version: agreementForm.agreementVersion.trim(),
        effective_from: agreementForm.effectiveFrom,
        agreement_document_path: agreementForm.documentPath.trim() || null,
        approval_status: "pending_approval",
        created_by: profile?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Compensation agreement submitted for approval.");
      setAgreementOpen(false);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to create compensation agreement."),
  });

  const decideComp = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: "approve" | "reject" }) => {
      const { error } = await callRpc("approve_employee_compensation", { _compensation_id: id, _decision: decision, _note: null });
      if (error) throw new Error(rpcErrorMessage(error, "Unable to update compensation agreement."));
    },
    onSuccess: (_d, vars) => { toast.success(vars.decision === "approve" ? "Compensation agreement approved." : "Compensation agreement rejected."); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to update compensation agreement."),
  });

  const createRecord = useMutation({
    mutationFn: async () => {
      if (!recordForm.userId || !recordForm.title.trim()) throw new Error("Select an employee and enter a title.");
      if (Number(recordForm.amount) <= 0) throw new Error("Enter a positive amount.");
      const { error } = await newTables.from("compensation_records").insert({
        user_id: recordForm.userId,
        category: recordForm.category,
        title: recordForm.title.trim(),
        amount: Number(recordForm.amount),
        currency: recordForm.currency,
        period_start: recordForm.periodStart || null,
        period_end: recordForm.periodEnd || null,
        notes: recordForm.notes.trim() || null,
        status: "pending",
        created_by: profile?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Compensation record created."); setRecordOpen(false); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to create record."),
  });

  const updateRecordStatus = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "approve" | "pay" | "reject" }) => {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (action === "approve") {
        patch["status"] = "approved";
        patch["approved_by"] = profile?.id ?? null;
        patch["approved_at"] = new Date().toISOString();
      } else if (action === "reject") {
        patch["status"] = "rejected";
      } else {
        patch["status"] = "paid";
        patch["paid_by"] = profile?.id ?? null;
        patch["paid_at"] = new Date().toISOString();
        patch["payment_reference"] = `COMP-${id.slice(0, 8).toUpperCase()}`;
      }
      const { error } = await newTables.from("compensation_records").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Compensation record updated."); invalidate(); },
    onError: (e) => toast.error(friendlyError(e, "Unable to update compensation record.")),
  });

  if (!allowed) return <EmptyState message="Compensation and payroll are restricted to authorised management." />;
  if (wsQ.isLoading) return <LoadingState label="Loading compensation…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load compensation." />;
  const ws = wsQ.data;

  const agreements = ws.compensation.filter((c) => !selectedUser || c.user_id === selectedUser);
  const records = ws.compRecords.filter((r) => !selectedUser || r.user_id === selectedUser);
  const associateLevel = ws.careerLevels.find((c) => c.name === "Associate Capital Analyst");
  const selectedLevel = ws.careerLevels.find((c) => c.id === agreementForm.careerLevelId);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Compensation & Payroll"
        description="Versioned compensation agreements, fixed salary, approved bonuses, other compensation, deductions and actual payments — kept separate from deal commissions and work-log earnings."
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setRecordOpen(true)}><Plus className="size-4" /> Add comp record</Button>
            <Button size="sm" onClick={() => setAgreementOpen(true)}><Plus className="size-4" /> New agreement version</Button>
          </div>
        }
      />

      <Panel>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Filter employee">
            <select className={SELECT} value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
              <option value="">All employees</option>
              {ws.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            </select>
          </Field>
          <StatCard label="Fixed salary records" value={formatKsh(ws.compRecords.filter((r) => r.category === "fixed_salary" && r.status !== "rejected").reduce((s, r) => s + Number(r.amount), 0))} />
          <StatCard label="Bonuses & other approved" value={formatKsh(ws.compRecords.filter((r) => ["bonus", "other_compensation"].includes(r.category) && ["approved", "paid"].includes(r.status)).reduce((s, r) => s + Number(r.amount), 0))} tone="success" />
          <StatCard label="Deal commissions are separate" value="Commission ledger" hint="Not merged with salary or work-log earnings" />
        </div>
      </Panel>

      <Panel title="Employee compensation profiles & agreements" description="Approved terms are versioned; create a new version for changes.">
        {agreements.length === 0 ? (
          <EmptyState message="No compensation agreements found." />
        ) : (
          <DataTable columns={["Employee", "Career level", "Classification", "Fixed salary", "Commission", "Basis", "Agreement", "Effective", "Approval", "Actions"]}>
            {agreements.map((c) => (
              <Row key={c.id}>
                <Cell>
                  <p className="font-medium">{staffLabel(ws.profiles, c.user_id)}</p>
                  <p className="text-xs text-muted-foreground">{c.department || employeeDepartment(ws as never, c.user_id)}</p>
                </Cell>
                <Cell muted>{c.career_levels?.name ?? "—"}</Cell>
                <Cell muted>{CLASSIFICATION_LABEL[c.employment_classification] ?? c.employment_classification}</Cell>
                <Cell className="tabular-nums">
                  {c.employment_classification === "commission_only"
                    ? "Not applicable — commission-based"
                    : c.fixed_salary != null ? formatKsh(Number(c.fixed_salary)) : "Not set in agreement"}
                </Cell>
                <Cell muted>{formatPct(Number(c.commission_rate))}</Cell>
                <Cell muted>{COMMISSION_BASIS_LABELS[c.commission_basis] ?? labelize(c.commission_basis)}</Cell>
                <Cell muted>
                  <p>{c.agreement_version}</p>
                  {c.agreement_document_path ? <p className="text-xs truncate max-w-[130px]" title={c.agreement_document_path}>{c.agreement_document_path}</p> : null}
                </Cell>
                <Cell muted>
                  <p>{formatDate(c.effective_from)}</p>
                  {c.effective_to ? <p className="text-xs">to {formatDate(c.effective_to)}</p> : null}
                </Cell>
                <Cell><StatusBadge tone={statusTone(c.approval_status)}>{APPROVAL_STATUS_LABEL[c.approval_status] ?? labelize(c.approval_status)}</StatusBadge></Cell>
                <Cell>
                  {can("compensation.manage") && ["draft", "pending_approval"].includes(c.approval_status) ? (
                    <div className="flex gap-1">
                      <Button size="sm" disabled={decideComp.isPending} onClick={() => decideComp.mutate({ id: c.id, decision: "approve" })}>Approve</Button>
                      <Button size="sm" variant="ghost" disabled={decideComp.isPending} onClick={() => decideComp.mutate({ id: c.id, decision: "reject" })}>Reject</Button>
                    </div>
                  ) : <span className="text-xs text-muted-foreground">Locked version</span>}
                </Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>

      <Panel title="Salary, bonus, other compensation & deductions" description="Records here are separate from commission ledger payments and work-log rate card earnings.">
        {records.length === 0 ? (
          <EmptyState message="No compensation records yet." />
        ) : (
          <DataTable columns={["Employee", "Category", "Title", "Period", "Amount", "Status", "Payment ref", "Actions"]}>
            {records.map((r) => (
              <Row key={r.id}>
                <Cell>{staffLabel(ws.profiles, r.user_id)}</Cell>
                <Cell muted>{labelize(r.category)}</Cell>
                <Cell>{r.title}</Cell>
                <Cell muted>{r.period_start ? `${formatDate(r.period_start)} → ${formatDate(r.period_end)}` : "—"}</Cell>
                <Cell className="tabular-nums">{formatKsh(Number(r.amount))}</Cell>
                <Cell><StatusBadge tone={statusTone(r.status)}>{labelize(r.status)}</StatusBadge></Cell>
                <Cell muted>{r.payment_reference ?? "—"}</Cell>
                <Cell>
                  {can("compensation.manage") ? (
                    <div className="flex flex-wrap gap-1">
                      {r.status === "pending" && <Button size="sm" onClick={() => updateRecordStatus.mutate({ id: r.id, action: "approve" })}>Approve</Button>}
                      {r.status === "pending" && <Button size="sm" variant="ghost" onClick={() => updateRecordStatus.mutate({ id: r.id, action: "reject" })}>Reject</Button>}
                      {r.status === "approved" && <Button size="sm" variant="outline" onClick={() => updateRecordStatus.mutate({ id: r.id, action: "pay" })}>Mark paid</Button>}
                    </div>
                  ) : null}
                </Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>

      <Dialog open={agreementOpen} onOpenChange={setAgreementOpen}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New compensation agreement version</DialogTitle>
            <DialogDescription>New versions take effect from their effective date and preserve historical rates on existing commission snapshots.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Employee">
              <select className={SELECT} value={agreementForm.userId} onChange={(e) => setAgreementForm({ ...agreementForm, userId: e.target.value })}>
                <option value="">Select employee</option>
                {ws.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </select>
            </Field>
            <Field label="Career level">
              <select
                className={SELECT}
                value={agreementForm.careerLevelId}
                onChange={(e) => {
                  const level = ws.careerLevels.find((c) => c.id === e.target.value);
                  const isAssociate = level?.name === "Associate Capital Analyst";
                  setAgreementForm({
                    ...agreementForm,
                    careerLevelId: e.target.value,
                    commissionRatePercent: level ? String(Number(level.commission_rate) * 100) : agreementForm.commissionRatePercent,
                    commissionBasis: commissionBasisForCareerLevel(level?.name),
                    classification: isAssociate ? "commission_only" : "salaried",
                    fixedSalary: isAssociate ? "" : agreementForm.fixedSalary,
                  });
                }}
              >
                <option value="">Select level</option>
                {ws.careerLevels.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Department">
              <Input value={agreementForm.department} onChange={(e) => setAgreementForm({ ...agreementForm, department: e.target.value })} />
            </Field>
            <Field label="Employment classification">
              <select className={SELECT} value={agreementForm.classification} onChange={(e) => setAgreementForm({ ...agreementForm, classification: e.target.value })} disabled={selectedLevel?.name === "Associate Capital Analyst"}>
                {Object.entries(CLASSIFICATION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Engagement type">
              <Input value={agreementForm.engagementType} onChange={(e) => setAgreementForm({ ...agreementForm, engagementType: e.target.value })} />
            </Field>
            <Field label="Fixed monthly salary (KES)" hint="Leave blank when no fixed salary applies.">
              <Input
                type="number"
                min="0"
                disabled={agreementForm.classification === "commission_only"}
                value={agreementForm.fixedSalary}
                onChange={(e) => setAgreementForm({ ...agreementForm, fixedSalary: e.target.value })}
                placeholder={agreementForm.classification === "commission_only" ? "Not applicable — commission-based" : ""}
              />
            </Field>
            <Field label="Commission rate (%)">
              <Input type="number" step="0.01" min="0" max="100" value={agreementForm.commissionRatePercent} onChange={(e) => setAgreementForm({ ...agreementForm, commissionRatePercent: e.target.value })} />
            </Field>
            <Field label="Commission basis" hint="Associate Capital Analyst commission is 3% of the collected Murivest fee; attributed revenue is used only for revenue-target tracking.">
              <select
                className={SELECT}
                value={agreementForm.commissionBasis}
                onChange={(e) => setAgreementForm({ ...agreementForm, commissionBasis: e.target.value })}
                disabled={selectedLevel?.name === "Associate Capital Analyst"}
              >
                {Object.entries(COMMISSION_BASIS_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </Field>
            <Field label="Agreement version">
              <Input value={agreementForm.agreementVersion} onChange={(e) => setAgreementForm({ ...agreementForm, agreementVersion: e.target.value })} />
            </Field>
            <Field label="Effective from">
              <Input type="date" value={agreementForm.effectiveFrom} onChange={(e) => setAgreementForm({ ...agreementForm, effectiveFrom: e.target.value })} />
            </Field>
            <Field label="Agreement document reference/path" className="sm:col-span-2">
              <Input value={agreementForm.documentPath} onChange={(e) => setAgreementForm({ ...agreementForm, documentPath: e.target.value })} placeholder="MURIVEST_MASTER path or storage document" />
            </Field>
            {selectedLevel ? (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Career guideline: {selectedLevel.name} — {selectedLevel.salary_min == null ? "no fixed salary" : formatKsh(Number(selectedLevel.salary_min))}
                {selectedLevel.salary_max ? ` to ${formatKsh(Number(selectedLevel.salary_max))}` : selectedLevel.salary_min != null ? "+ (negotiable)" : ""}; guideline commission {formatPct(Number(selectedLevel.commission_rate))}. Actual salary must follow the individual agreement.
                {associateLevel && selectedLevel.id === associateLevel.id ? " Associates are commission-based at 3% of the collected Murivest fee, must not receive a retainer, and use attributed revenue only for revenue-target tracking." : ""}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAgreementOpen(false)}>Cancel</Button>
            <Button onClick={() => createAgreement.mutate()} disabled={createAgreement.isPending}>Submit for approval</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={recordOpen} onOpenChange={setRecordOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add compensation record</DialogTitle>
            <DialogDescription>Fixed salary, bonus, other approved compensation or lawful salary deduction.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Employee">
              <select className={SELECT} value={recordForm.userId} onChange={(e) => setRecordForm({ ...recordForm, userId: e.target.value })}>
                <option value="">Select employee</option>
                {ws.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </select>
            </Field>
            <Field label="Category">
              <select className={SELECT} value={recordForm.category} onChange={(e) => setRecordForm({ ...recordForm, category: e.target.value })}>
                <option value="fixed_salary">Fixed salary</option>
                <option value="bonus">Approved bonus</option>
                <option value="other_compensation">Other approved compensation</option>
                <option value="salary_deduction">Salary deduction</option>
              </select>
            </Field>
            <Field label="Title" className="sm:col-span-2">
              <Input value={recordForm.title} onChange={(e) => setRecordForm({ ...recordForm, title: e.target.value })} placeholder="e.g. March 2027 salary / performance bonus" />
            </Field>
            <Field label="Amount">
              <Input type="number" min="0" step="0.01" value={recordForm.amount} onChange={(e) => setRecordForm({ ...recordForm, amount: e.target.value })} />
            </Field>
            <Field label="Currency">
              <Input value={recordForm.currency} onChange={(e) => setRecordForm({ ...recordForm, currency: e.target.value })} />
            </Field>
            <Field label="Period start">
              <Input type="date" value={recordForm.periodStart} onChange={(e) => setRecordForm({ ...recordForm, periodStart: e.target.value })} />
            </Field>
            <Field label="Period end">
              <Input type="date" value={recordForm.periodEnd} onChange={(e) => setRecordForm({ ...recordForm, periodEnd: e.target.value })} />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <Textarea rows={2} value={recordForm.notes} onChange={(e) => setRecordForm({ ...recordForm, notes: e.target.value })} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecordOpen(false)}>Cancel</Button>
            <Button onClick={() => createRecord.mutate()} disabled={createRecord.isPending}>Save record</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function CareerProgressionAdminPage() {
  const { can, profile } = useAuth();
  const allowed = can("career.manage") || can("compensation.manage") || can("performance.view_all");
  const wsQ = useAdminWorkspace();
  const invalidate = useInvalidateRevenue();
  const [levelOpen, setLevelOpen] = useState(false);
  const [levelForm, setLevelForm] = useState<Partial<CareerLevelRow>>({});
  const [levelEditingId, setLevelEditingId] = useState<string | null>(null);
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoForm, setPromoForm] = useState({
    userId: "",
    currentLevelId: "",
    recommendedLevelId: "",
    dateAppointed: "",
    reviewPeriod: "",
    revenueHistory: "",
    targetAchievement: "",
    trainingCompletion: "",
    performanceSummary: "",
    managerRecommendation: "",
    newTerms: "",
    effectiveDate: new Date().toISOString().slice(0, 10),
  });

  const saveLevel = useMutation({
    mutationFn: async () => {
      const name = (levelForm.name ?? "").trim();
      if (!name) throw new Error("Level name is required.");
      const rate = Number(levelForm.commission_rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 1) throw new Error("Commission rate must be between 0 and 1 (or enter percent in edit helper).");
      const payload = {
        name,
        salary_min: levelForm.salary_min == null || String(levelForm.salary_min) === "" ? null : Number(levelForm.salary_min),
        salary_max: levelForm.salary_max == null || String(levelForm.salary_max) === "" ? null : Number(levelForm.salary_max),
        commission_rate: rate,
        career_order: Number(levelForm.career_order) || 1,
        requirements: levelForm.requirements ?? null,
        active: levelForm.active ?? true,
      };
      if (levelEditingId) {
        const { error } = await newTables.from("career_levels").update(payload).eq("id", levelEditingId);
        if (error) throw error;
      } else {
        const { error } = await newTables.from("career_levels").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success("Career level saved."); setLevelOpen(false); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to save career level."),
  });

  const savePromotion = useMutation({
    mutationFn: async () => {
      if (!promoForm.userId || !promoForm.recommendedLevelId) throw new Error("Select an employee and recommended next grade.");
      const { error } = await newTables.from("career_progressions").insert({
        user_id: promoForm.userId,
        current_career_level_id: promoForm.currentLevelId || null,
        recommended_career_level_id: promoForm.recommendedLevelId,
        date_appointed_current_grade: promoForm.dateAppointed || null,
        review_period: promoForm.reviewPeriod.trim() || null,
        revenue_contribution_history: promoForm.revenueHistory.trim() || null,
        target_achievement: Number(promoForm.targetAchievement) || 0,
        training_completion: Number(promoForm.trainingCompletion) || 0,
        performance_summary: promoForm.performanceSummary.trim() || null,
        manager_recommendation: promoForm.managerRecommendation.trim() || null,
        recommended_by: profile?.id ?? null,
        md_approval_status: "pending",
        new_compensation_terms: promoForm.newTerms.trim() || null,
        effective_date: promoForm.effectiveDate || null,
        status: "pending",
        created_by: profile?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Promotion review submitted for Managing Director approval."); setPromoOpen(false); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to save promotion review."),
  });

  const decidePromotion = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: "approve" | "reject" }) => {
      const { error } = await newTables
        .from("career_progressions")
        .update({
          md_approval_status: decision === "approve" ? "approved" : "rejected",
          status: decision === "approve" ? "approved" : "rejected",
          md_approved_by: profile?.id ?? null,
          md_approved_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Promotion decision recorded."); invalidate(); },
    onError: (e) => toast.error(friendlyError(e, "Unable to update promotion review.")),
  });

  if (!allowed) return <EmptyState message="Career progression is restricted to authorised management." />;
  if (wsQ.isLoading) return <LoadingState label="Loading career progression…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load career progression." />;
  const ws = wsQ.data;
  const canDecide = can("career.manage") || can("compensation.manage");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Career Progression"
        description="Career grade framework, documented performance reviews, promotion recommendations and Managing Director approvals. Promotion is never automatic."
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => { setLevelEditingId(null); setLevelForm({ active: true, commission_rate: 0.03, career_order: 7 }); setLevelOpen(true); }}>
              <Plus className="size-4" /> Add grade
            </Button>
            <Button size="sm" onClick={() => setPromoOpen(true)}><Plus className="size-4" /> New promotion review</Button>
          </div>
        }
      />

      <Panel title="Career grades & compensation structure" description="Guides only: actual salary is stored in individual agreements; existing commission rates are not automatically changed on promotion.">
        <DataTable columns={["Level", "Salary range", "Commission rate", "Active", "Requirements", ""]}>
          {ws.careerLevels.map((level) => (
            <Row key={level.id}>
              <Cell>{level.name}</Cell>
              <Cell muted>
                {level.salary_min == null
                  ? level.name === "Associate Capital Analyst" ? "No fixed salary — commission-based" : "Not specified"
                  : `${formatKsh(Number(level.salary_min))}${level.salary_max ? ` – ${formatKsh(Number(level.salary_max))}` : "+ negotiable"}`}
              </Cell>
              <Cell muted>{formatPct(Number(level.commission_rate))}</Cell>
              <Cell><StatusBadge tone={level.active ? "success" : "neutral"}>{level.active ? "Active" : "Inactive"}</StatusBadge></Cell>
              <Cell muted className="max-w-xs text-xs">{text(level.requirements)}</Cell>
              <Cell>
                <Button size="sm" variant="outline" onClick={() => {
                  setLevelEditingId(level.id);
                  setLevelForm({ ...level, commission_rate: Number(level.commission_rate) });
                  setLevelOpen(true);
                }}>Edit</Button>
              </Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>

      <Panel title="Promotion reviews" description="Documented performance assessment and MD approval with an effective date; compensation terms are applied separately as a new agreement version.">
        {ws.progressions.length === 0 ? (
          <EmptyState message="No promotion reviews recorded." />
        ) : (
          <DataTable columns={["Employee", "Current grade", "Recommended", "Review period", "Target / training", "MD approval", "Effective date", "Actions"]}>
            {ws.progressions.map((p) => {
              const cur = ws.careerLevels.find((c) => c.id === p.current_career_level_id);
              const next = ws.careerLevels.find((c) => c.id === p.recommended_career_level_id);
              return (
                <Row key={p.id}>
                  <Cell>{staffLabel(ws.profiles, p.user_id)}</Cell>
                  <Cell muted>{cur?.name ?? "—"}</Cell>
                  <Cell muted>{next?.name ?? "—"}</Cell>
                  <Cell muted>{text(p.review_period)}</Cell>
                  <Cell muted>{Number(p.target_achievement ?? 0).toFixed(0)}% / {Number(p.training_completion ?? 0).toFixed(0)}%</Cell>
                  <Cell><StatusBadge tone={statusTone(p.md_approval_status)}>{labelize(p.md_approval_status)}</StatusBadge></Cell>
                  <Cell muted>{formatDate(p.effective_date)}</Cell>
                  <Cell>
                    {canDecide && p.md_approval_status === "pending" ? (
                      <div className="flex gap-1">
                        <Button size="sm" onClick={() => decidePromotion.mutate({ id: p.id, decision: "approve" })}>Approve</Button>
                        <Button size="sm" variant="ghost" onClick={() => decidePromotion.mutate({ id: p.id, decision: "reject" })}>Reject</Button>
                      </div>
                    ) : <span className="text-xs text-muted-foreground">—</span>}
                  </Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>

      <Dialog open={levelOpen} onOpenChange={setLevelOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{levelEditingId ? "Edit career grade" : "Add career grade"}</DialogTitle>
            <DialogDescription>Rates here are policy guidelines; historical commission snapshots keep their original rate.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2">
              <Input value={levelForm.name ?? ""} onChange={(e) => setLevelForm({ ...levelForm, name: e.target.value })} />
            </Field>
            <Field label="Career order">
              <Input type="number" value={String(levelForm.career_order ?? 1)} onChange={(e) => setLevelForm({ ...levelForm, career_order: Number(e.target.value) })} />
            </Field>
            <Field label="Commission rate (decimal)" hint="0.03 = 3%; 0.15 = 15%">
              <Input type="number" step="0.001" value={String(levelForm.commission_rate ?? "")} onChange={(e) => setLevelForm({ ...levelForm, commission_rate: Number(e.target.value) })} />
            </Field>
            <Field label="Salary min (KES)" hint="Leave blank for no fixed salary">
              <Input type="number" value={levelForm.salary_min == null ? "" : String(levelForm.salary_min)} onChange={(e) => setLevelForm({ ...levelForm, salary_min: e.target.value === "" ? null : Number(e.target.value) })} />
            </Field>
            <Field label="Salary max (KES)" hint="Leave blank when negotiable / no maximum">
              <Input type="number" value={levelForm.salary_max == null ? "" : String(levelForm.salary_max)} onChange={(e) => setLevelForm({ ...levelForm, salary_max: e.target.value === "" ? null : Number(e.target.value) })} />
            </Field>
            <Field label="Requirements" className="sm:col-span-2">
              <Textarea rows={3} value={levelForm.requirements ?? ""} onChange={(e) => setLevelForm({ ...levelForm, requirements: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={levelForm.active ?? true} onChange={(e) => setLevelForm({ ...levelForm, active: e.target.checked })} />
              Active grade
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLevelOpen(false)}>Cancel</Button>
            <Button onClick={() => saveLevel.mutate()} disabled={saveLevel.isPending}>Save grade</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={promoOpen} onOpenChange={setPromoOpen}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>New promotion review</DialogTitle>
            <DialogDescription>Submit documented evidence for MD approval. Reaching a target alone does not trigger promotion.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Employee">
              <select
                className={SELECT}
                value={promoForm.userId}
                onChange={(e) => {
                  const userId = e.target.value;
                  const comp = ws.compensation.find((c) => c.user_id === userId && c.effective_to === null) ?? ws.compensation.find((c) => c.user_id === userId);
                  setPromoForm({ ...promoForm, userId, currentLevelId: comp?.career_level_id ?? "", dateAppointed: comp?.effective_from ?? "" });
                }}
              >
                <option value="">Select employee</option>
                {ws.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </select>
            </Field>
            <Field label="Current career grade">
              <select className={SELECT} value={promoForm.currentLevelId} onChange={(e) => setPromoForm({ ...promoForm, currentLevelId: e.target.value })}>
                <option value="">Select current grade</option>
                {ws.careerLevels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Recommended next grade">
              <select className={SELECT} value={promoForm.recommendedLevelId} onChange={(e) => setPromoForm({ ...promoForm, recommendedLevelId: e.target.value })}>
                <option value="">Select next grade</option>
                {ws.careerLevels.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Date appointed to current grade">
              <Input type="date" value={promoForm.dateAppointed} onChange={(e) => setPromoForm({ ...promoForm, dateAppointed: e.target.value })} />
            </Field>
            <Field label="Review period">
              <Input value={promoForm.reviewPeriod} onChange={(e) => setPromoForm({ ...promoForm, reviewPeriod: e.target.value })} placeholder="e.g. 2026 annual review" />
            </Field>
            <Field label="Target achievement (%)">
              <Input type="number" min="0" max="100" value={promoForm.targetAchievement} onChange={(e) => setPromoForm({ ...promoForm, targetAchievement: e.target.value })} />
            </Field>
            <Field label="Training completion (%)">
              <Input type="number" min="0" max="100" value={promoForm.trainingCompletion} onChange={(e) => setPromoForm({ ...promoForm, trainingCompletion: e.target.value })} />
            </Field>
            <Field label="Effective date">
              <Input type="date" value={promoForm.effectiveDate} onChange={(e) => setPromoForm({ ...promoForm, effectiveDate: e.target.value })} />
            </Field>
            <Field label="Revenue contribution history" className="sm:col-span-2">
              <Textarea rows={2} value={promoForm.revenueHistory} onChange={(e) => setPromoForm({ ...promoForm, revenueHistory: e.target.value })} />
            </Field>
            <Field label="Performance summary" className="sm:col-span-2">
              <Textarea rows={2} value={promoForm.performanceSummary} onChange={(e) => setPromoForm({ ...promoForm, performanceSummary: e.target.value })} />
            </Field>
            <Field label="Manager recommendation" className="sm:col-span-2">
              <Textarea rows={2} value={promoForm.managerRecommendation} onChange={(e) => setPromoForm({ ...promoForm, managerRecommendation: e.target.value })} />
            </Field>
            <Field label="New compensation terms (separate agreement required)" className="sm:col-span-2">
              <Textarea rows={2} value={promoForm.newTerms} onChange={(e) => setPromoForm({ ...promoForm, newTerms: e.target.value })} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPromoOpen(false)}>Cancel</Button>
            <Button onClick={() => savePromotion.mutate()} disabled={savePromotion.isPending}>Submit review</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function RevenueSettingsPage() {
  const { can } = useAuth();
  const allowed = can("revenue.manage") || can("commission.manage");
  const wsQ = useAdminWorkspace();
  const invalidate = useInvalidateRevenue();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RevenueSourceRow | null>(null);
  const [form, setForm] = useState({
    code: "",
    name: "",
    description: "",
    method: "manual",
    defaultRatePercent: "0",
    defaultFixedFee: "0",
    currency: "KES",
    taxTreatment: "VAT as applicable",
    commissionEligible: true,
    approvalRequired: true,
    effectiveFrom: new Date().toISOString().slice(0, 10),
    active: true,
  });

  const saveSource = useMutation({
    mutationFn: async () => {
      if (!form.name.trim()) throw new Error("Source name is required.");
      const rate = Number(form.defaultRatePercent) / 100;
      if (!Number.isFinite(rate) || rate < 0) throw new Error("Default rate must be non-negative.");
      const code = (editing?.code ?? form.code.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")) || form.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
      if (!code) throw new Error("Code is required.");
      const payload = {
        code,
        name: form.name.trim(),
        description: form.description.trim() || null,
        fee_calculation_method: form.method,
        default_rate: rate,
        default_fixed_fee: Number(form.defaultFixedFee) || 0,
        currency: form.currency,
        tax_treatment: form.taxTreatment.trim() || null,
        commission_eligible: form.commissionEligible,
        approval_required: form.approvalRequired,
        effective_from: form.effectiveFrom,
        active: form.active,
        updated_at: new Date().toISOString(),
      };
      if (editing) {
        const { error } = await newTables.from("revenue_sources").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const { error } = await newTables.from("revenue_sources").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success("Revenue source saved."); setOpen(false); setEditing(null); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to save revenue source."),
  });

  if (!allowed) return <EmptyState message="Commission policies and revenue settings are restricted to authorised management." />;
  if (wsQ.isLoading) return <LoadingState label="Loading revenue settings…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load revenue settings." />;
  const ws = wsQ.data;

  function openSource(s: RevenueSourceRow | null) {
    setEditing(s);
    setForm(s ? {
      code: s.code,
      name: s.name,
      description: s.description ?? "",
      method: s.fee_calculation_method,
      defaultRatePercent: String(Number(s.default_rate) * 100),
      defaultFixedFee: String(s.default_fixed_fee ?? 0),
      currency: s.currency,
      taxTreatment: s.tax_treatment ?? "",
      commissionEligible: s.commission_eligible,
      approvalRequired: s.approval_required,
      effectiveFrom: s.effective_from,
      active: s.active,
    } : {
      code: "",
      name: "",
      description: "",
      method: "manual",
      defaultRatePercent: "0",
      defaultFixedFee: "0",
      currency: "KES",
      taxTreatment: "VAT as applicable",
      commissionEligible: true,
      approvalRequired: true,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      active: true,
    });
    setOpen(true);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Commission Policies & Settings"
        description="Administrator-managed revenue sources, fee defaults, tax treatment, commission eligibility, plus the career commission rate schedule."
        actions={<Button size="sm" onClick={() => openSource(null)}><Plus className="size-4" /> Add revenue source</Button>}
      />

      <Panel title="Revenue sources" description="Viewing defaults (KES 500 tenant / KES 10,000 buyer) and the 2% auction representation default are editable here.">
        <DataTable columns={["Source", "Method", "Default", "Currency", "Tax treatment", "Commission eligible", "Approval required", "Effective", "Active", ""]}>
          {ws.revenueSources.map((s) => (
            <Row key={s.id}>
              <Cell>
                <p className="font-medium">{s.name}</p>
                <p className="text-xs text-muted-foreground">{s.code}</p>
              </Cell>
              <Cell muted>{labelize(s.fee_calculation_method)}</Cell>
              <Cell muted>
                {s.fee_calculation_method === "percentage" ? formatPct(Number(s.default_rate))
                  : s.fee_calculation_method === "fixed" ? formatKsh(Number(s.default_fixed_fee))
                  : s.fee_calculation_method === "lease_owner_net" ? "Actual rent less service charge"
                  : "Per agreed terms"}
              </Cell>
              <Cell muted>{s.currency}</Cell>
              <Cell muted>{text(s.tax_treatment)}</Cell>
              <Cell><StatusBadge tone={s.commission_eligible ? "success" : "neutral"}>{s.commission_eligible ? "Yes" : "No"}</StatusBadge></Cell>
              <Cell muted>{s.approval_required ? "Yes" : "No"}</Cell>
              <Cell muted>{formatDate(s.effective_from)}</Cell>
              <Cell><StatusBadge tone={s.active ? "success" : "neutral"}>{s.active ? "Active" : "Inactive"}</StatusBadge></Cell>
              <Cell><Button size="sm" variant="outline" onClick={() => openSource(s)}>Edit</Button></Cell>
            </Row>
          ))}
        </DataTable>
        <p className="mt-3 text-xs text-muted-foreground">
          Lease fees are validated per agreed contract and payer arrangement. Only eligible, verified collections generate commission entitlements.
        </p>
      </Panel>

      <Panel title="Career commission rate schedule" description="Historical snapshots retain the rate in force when each collection was verified.">
        <DataTable columns={["Career level", "Commission rate", "Fixed salary guideline", "Active"]}>
          {ws.careerLevels.map((l) => (
            <Row key={l.id}>
              <Cell>{l.name}</Cell>
              <Cell muted>{formatPct(Number(l.commission_rate))}</Cell>
              <Cell muted>{l.salary_min == null ? "None" : `${formatKsh(Number(l.salary_min))}${l.salary_max ? ` – ${formatKsh(Number(l.salary_max))}` : "+"}`}</Cell>
              <Cell><StatusBadge tone={l.active ? "success" : "neutral"}>{l.active ? "Active" : "Inactive"}</StatusBadge></Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setEditing(null); }}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit revenue source" : "Add revenue source"}</DialogTitle>
            <DialogDescription>Settings affect future deals; existing commission snapshots are never overwritten.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Code" hint="Auto-generated from name for new sources">
              <Input value={form.code} disabled={!!editing} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </Field>
            <Field label="Fee calculation method">
              <select className={SELECT} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                <option value="percentage">Percentage</option>
                <option value="fixed">Fixed fee</option>
                <option value="lease_owner_net">Lease owner net</option>
                <option value="manual">Manual agreed fee</option>
              </select>
            </Field>
            <Field label="Default rate (%)" hint="For percentage / auction representation">
              <Input type="number" step="0.01" min="0" value={form.defaultRatePercent} onChange={(e) => setForm({ ...form, defaultRatePercent: e.target.value })} />
            </Field>
            <Field label="Default fixed fee">
              <Input type="number" min="0" step="0.01" value={form.defaultFixedFee} onChange={(e) => setForm({ ...form, defaultFixedFee: e.target.value })} />
            </Field>
            <Field label="Currency">
              <Input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
            </Field>
            <Field label="Tax treatment">
              <Input value={form.taxTreatment} onChange={(e) => setForm({ ...form, taxTreatment: e.target.value })} />
            </Field>
            <Field label="Effective from">
              <Input type="date" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} />
            </Field>
            <Field label="Description" className="sm:col-span-2">
              <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.commissionEligible} onChange={(e) => setForm({ ...form, commissionEligible: e.target.checked })} />
              Commission eligible
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.approvalRequired} onChange={(e) => setForm({ ...form, approvalRequired: e.target.checked })} />
              Approval required
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              Active
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => saveSource.mutate()} disabled={saveSource.isPending}>Save source</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
