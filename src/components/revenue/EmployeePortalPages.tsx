import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Plus, Printer } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, text } from "@/lib/format";
import {
  calculateEmployeeAttribution,
  calculateEmployeeCommission,
  companyRevenue,
  dealRoleLabel,
  formatKsh,
  formatPct,
} from "@/lib/commission";
import { newTables } from "@/lib/queries";
import {
  COLLECTION_STATUS_LABEL,
  COMMISSION_STATUS_LABEL,
  CLASSIFICATION_LABEL,
  PAYMENT_METHOD_LABEL,
  PERIOD_LABEL,
  STAGE_LABEL,
  TARGET_TYPE_LABEL,
  downloadCsv,
  labelize,
  printStatement,
  periodRange,
  statusTone,
  tableHtml,
} from "@/lib/revenue";
import { useOwnWorkspace, type TargetRow } from "./hooks";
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

function useOwnData() {
  const { session, profile } = useAuth();
  const userId = session?.user.id ?? null;
  const q = useOwnWorkspace(userId);
  return { userId, profile, ...q };
}

function useInvalidateOwn() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["revenue-own-workspace"] });
    qc.invalidateQueries({ queryKey: ["revenue-admin-workspace"] });
  };
}

function ownStats(ws: NonNullable<ReturnType<typeof useOwnData>["data"]>, from: string | null, to: string | null) {
  const inRange = (value: string | null | undefined) => {
    if (!from && !to) return true;
    if (!value) return false;
    const day = value.slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  };
  const ledger = ws.ledger.filter((l) => inRange(l.created_at) && l.status !== "rejected");
  const attributed = ledger.reduce((s, l) => s + Number(l.reporting_attributed_revenue_kes ?? 0), 0);
  const earned = ledger.reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
  const approved = ws.ledger
    .filter((l) => ["approved", "partially_paid", "paid"].includes(l.status) && Number(l.reporting_commission_amount_kes) > 0)
    .reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
  const paid = ws.payments.filter((p) => p.status !== "reversed" && inRange(p.paid_at)).reduce((s, p) => s + Number(p.amount ?? 0), 0);
  const outstanding = Math.max(0, approved - paid);
  const pending = ws.ledger
    .filter((l) => ["eligible", "pending_commission_attribution_approval", "pending_commission_approval"].includes(l.status) && Number(l.reporting_commission_amount_kes) > 0)
    .reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
  const activeDeals = ws.deals.filter((d) => !d.cancelled_at && !["completed", "lost", "withdrawn", "cancelled"].includes(d.stage));
  const completedDeals = ws.deals.filter((d) => d.stage === "completed" && !d.cancelled_at);
  const leadsOriginated = ws.deals.filter((d) => d.originator_id === ws.profile?.id || (d.originator_id === null && d.deal_lead === ws.profile?.id && d.created_by === ws.profile?.id)).length;
  const converted = new Set(
    ws.attributions.filter((a) => a.role === "client_conversion" && ["verified", "approved"].includes(a.status)).map((a) => a.deal_id),
  ).size;
  const currentComp = ws.compensation.find((c) => c.effective_to === null && c.approval_status === "approved") ?? ws.compensation.find((c) => c.effective_to === null) ?? ws.compensation[0];
  const currentLevel = currentComp?.career_levels ?? ws.careerLevels.find((c) => c.id === currentComp?.career_level_id);
  const nextLevel = currentLevel ? ws.careerLevels.find((c) => c.career_order === currentLevel.career_order + 1) : undefined;
  const relevantTargets = ws.targets.filter((t) => {
    if (t.status !== "active") return false;
    if (t.target_scope === "employee") return t.user_id === ws.profile?.id;
    if (t.target_scope === "department") return t.department === (currentComp?.department ?? ws.profile?.department);
    return t.target_scope === "group";
  });
  const revenueTargets = relevantTargets.filter((t) => t.target_type === "revenue");
  const targetAmount = revenueTargets.reduce((s, t) => s + Number(t.target_amount), 0);
  const achievement = targetAmount > 0 ? (attributed / targetAmount) * 100 : 0;
  return {
    ledger,
    attributed,
    earned,
    approved,
    paid,
    outstanding,
    pending,
    activeDeals,
    completedDeals,
    leadsOriginated,
    converted,
    currentComp,
    currentLevel,
    nextLevel,
    relevantTargets,
    revenueTargets,
    targetAmount,
    achievement,
  };
}

function targetActual(ws: NonNullable<ReturnType<typeof useOwnData>["data"]>, t: TargetRow) {
  const inPeriod = (value: string | null | undefined) => {
    if (!value) return false;
    const day = value.slice(0, 10);
    return day >= t.period_start && day <= t.period_end;
  };
  const userLedger = ws.ledger.filter((l) => inPeriod(l.created_at) && l.status !== "rejected");
  if (t.target_type === "revenue") {
    return t.target_scope === "employee"
      ? userLedger.reduce((s, l) => s + Number(l.reporting_attributed_revenue_kes ?? 0), 0)
      : ws.dealRevenue.filter((r) => inPeriod(r.collection_date)).reduce((s, r) => s + Number(r.collected_kes ?? 0), 0);
  }
  if (t.target_type === "leads") return ws.deals.filter((d) => inPeriod(d.created_at) && (d.originator_id === ws.profile?.id || d.created_by === ws.profile?.id)).length;
  if (t.target_type === "conversion") return ws.attributions.filter((a) => a.role === "client_conversion" && ["verified", "approved"].includes(a.status) && inPeriod(a.approved_at ?? a.created_at)).length;
  if (t.target_type === "transaction_completion") return ws.deals.filter((d) => d.stage === "completed" && inPeriod(d.completed_at ?? d.updated_at)).length;
  return 0;
}

export function MyPerformanceOverviewPage() {
  const { data: ws, isLoading, isError, error } = useOwnData();
  const [period, setPeriod] = useState<"month" | "quarter" | "year" | "lifetime">("month");
  if (isLoading) return <LoadingState label="Loading your performance overview…" />;
  if (isError || !ws) return <EmptyState message="Unable to load your performance overview." hint={error instanceof Error ? error.message : "Refresh and try again."} />;
  const range = periodRange(period);
  const stats = ownStats(ws, range.from, range.to);
  const allTime = ownStats(ws, null, null);
  const comp = stats.currentComp;

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Overview"
        description="Your private performance, revenue contribution, commission, targets and career summary. Only you and authorised management can view these records."
        actions={
          <select className={SELECT} value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
            <option value="month">This month</option>
            <option value="quarter">This quarter</option>
            <option value="year">This year</option>
            <option value="lifetime">Lifetime</option>
          </select>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Attributed revenue (period)" value={formatKsh(stats.attributed)} tone="success" hint="Collected eligible company revenue × approved share" />
        <StatCard label="Cumulative attributed revenue" value={formatKsh(allTime.attributed)} />
        <StatCard label="Commission earned (period)" value={formatKsh(stats.earned)} tone="gold" />
        <StatCard label="Commission approved" value={formatKsh(stats.approved)} tone="info" />
        <StatCard label="Commission paid" value={formatKsh(stats.paid)} tone="success" />
        <StatCard label="Outstanding commission" value={formatKsh(stats.outstanding)} tone={stats.outstanding > 0 ? "warning" : "default"} />
        <StatCard label="Commission pending" value={formatKsh(stats.pending)} tone="warning" hint="Awaiting approval or eligibility" />
        <StatCard label="Target achievement" value={stats.targetAmount > 0 ? `${Math.round(stats.achievement)}%` : "—"} hint={stats.targetAmount > 0 ? `${formatKsh(stats.attributed)} of ${formatKsh(stats.targetAmount)}` : "No active revenue target"} />
        <StatCard label="Active deals" value={stats.activeDeals.length} />
        <StatCard label="Completed deals" value={stats.completedDeals.length} tone="success" />
        <StatCard label="Leads originated" value={stats.leadsOriginated} />
        <StatCard label="Clients converted" value={stats.converted} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Current career grade">
          <div className="space-y-2 text-sm">
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Career grade</span><span className="font-medium">{stats.currentLevel?.name ?? "Not configured"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Role / position</span><span className="font-medium">{ws.profile?.job_title || "—"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Commission rate</span><span className="font-medium">{comp ? formatPct(Number(comp.commission_rate)) : "—"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Fixed salary</span><span className="font-medium">{!comp ? "—" : comp.employment_classification === "commission_only" ? "Not applicable — commission-based" : comp.fixed_salary != null ? formatKsh(Number(comp.fixed_salary)) : "Per agreement"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Agreement version</span><span className="font-medium">{comp?.agreement_version ?? "—"}</span></div>
          </div>
        </Panel>
        <Panel title="Next career milestone" description="Progress towards the next grade is a guide — promotion requires documented assessment and management approval.">
          {stats.nextLevel ? (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-2"><span className="text-muted-foreground">Next level</span><span className="font-medium">{stats.nextLevel.name}</span></div>
              <div className="flex justify-between gap-2"><span className="text-muted-foreground">Guideline commission rate</span><span className="font-medium">{formatPct(Number(stats.nextLevel.commission_rate))}</span></div>
              <div className="flex justify-between gap-2"><span className="text-muted-foreground">Salary guideline</span><span className="font-medium text-right">{stats.nextLevel.salary_min == null ? "None" : `${formatKsh(Number(stats.nextLevel.salary_min))}${stats.nextLevel.salary_max ? ` – ${formatKsh(Number(stats.nextLevel.salary_max))}` : "+"}`}</span></div>
              <p className="text-xs text-muted-foreground">{stats.nextLevel.requirements || "No additional grade requirements documented."}</p>
            </div>
          ) : <p className="text-sm text-muted-foreground">No next career level is configured for your current grade.</p>}
        </Panel>
      </div>
    </div>
  );
}

export function MyRevenueContributionPage() {
  const { data: ws, isLoading, isError } = useOwnData();
  const [roleFilter, setRoleFilter] = useState("");
  if (isLoading) return <LoadingState label="Loading your revenue contribution…" />;
  if (isError || !ws) return <EmptyState message="Unable to load your revenue contribution." />;

  const revenueByDeal = new Map(ws.dealRevenue.map((r) => [r.deal_id, r]));
  const rows = ws.attributions
    .filter((a) => !roleFilter || a.role === roleFilter)
    .map((a) => {
      const deal = ws.deals.find((d) => d.id === a.deal_id);
      const rev = revenueByDeal.get(a.deal_id);
      const collected = Number(rev?.collected_kes ?? 0);
      const attributed = ["verified", "approved"].includes(a.status) ? calculateEmployeeAttribution(collected, Number(a.share)) : 0;
      const ledger = ws.ledger.filter((l) => l.attribution_id === a.id && l.status !== "rejected");
      const commission = ledger.reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
      const collectionStatus = rev?.verification_status ?? "expected";
      const commissionStatus = ledger.length ? ledger.map((l) => COMMISSION_STATUS_LABEL[l.status] ?? labelize(l.status)).join(", ") : a.status === "pending" ? "Awaiting attribution approval" : "No commission yet";
      return {
        attribution: a,
        deal,
        collected,
        attributed,
        commission,
        collectionStatus,
        commissionStatus,
        source: ws.revenueSources.find((s) => s.code === deal?.revenue_source)?.name ?? deal?.revenue_source ?? "—",
      };
    });

  const roleSummary = ["origination", "investor_acquisition", "client_conversion", "deal_execution", "negotiation", "closing"].map((role) => {
    const roleRows = rows.filter((r) => r.attribution.role === role);
    return {
      role,
      count: roleRows.length,
      attributed: roleRows.reduce((s, r) => s + r.attributed, 0),
      commission: roleRows.reduce((s, r) => s + r.commission, 0),
    };
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Revenue Contribution"
        description="Your contribution by transaction and role. Employee attributed revenue (used for revenue-target tracking) is shown separately from commission, which follows your approved compensation basis."
        actions={
          <select className={SELECT} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="">All contribution roles</option>
            {["origination", "investor_acquisition", "client_conversion", "deal_execution", "negotiation", "closing"].map((r) => <option key={r} value={r}>{dealRoleLabel(r)}</option>)}
          </select>
        }
      />
      <Panel title="Summary by contribution role">
        <DataTable columns={["Contribution role", "Transactions", "Attributed revenue", "Commission"]}>
          {roleSummary.map((r) => (
            <Row key={r.role}>
              <Cell>{dealRoleLabel(r.role)}</Cell>
              <Cell muted>{r.count}</Cell>
              <Cell className="tabular-nums">{formatKsh(r.attributed)}</Cell>
              <Cell className="tabular-nums">{formatKsh(r.commission)}</Cell>
            </Row>
          ))}
        </DataTable>
      </Panel>
      <Panel title="Transaction contribution detail">
        {rows.length === 0 ? <EmptyState message="No contribution records yet." /> : (
          <DataTable columns={["Transaction", "Client / property", "Source", "Role", "Share", "Eligible collected company revenue", "Attributed revenue", "Collection", "Commission", "Commission status", "Date / approved"]}>
            {rows.map((r) => (
              <Row key={r.attribution.id}>
                <Cell>
                  <p className="font-medium">{r.deal?.deal_ref ?? "—"}</p>
                  <p className="text-xs text-muted-foreground">{r.deal?.title}</p>
                </Cell>
                <Cell muted>{text(r.deal?.client_name)}{r.deal?.property_id ? ` · ${r.deal.property_id.slice(0, 8)}` : ""}</Cell>
                <Cell muted>{r.source}</Cell>
                <Cell muted>{dealRoleLabel(r.attribution.role)}</Cell>
                <Cell className="tabular-nums">{formatPct(Number(r.attribution.share))}</Cell>
                <Cell className="tabular-nums">{formatKsh(r.collected)}</Cell>
                <Cell className="tabular-nums">{formatKsh(r.attributed)}</Cell>
                <Cell><StatusBadge tone={statusTone(r.collectionStatus)}>{labelize(r.collectionStatus)}</StatusBadge></Cell>
                <Cell className="tabular-nums">{formatKsh(r.commission)}</Cell>
                <Cell muted>{r.commissionStatus}</Cell>
                <Cell muted>
                  <p>{formatDate(r.deal?.created_at)}</p>
                  <p className="text-xs">{r.attribution.approved_at ? formatDate(r.attribution.approved_at) : "Not approved"}</p>
                </Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>
    </div>
  );
}

export function MyDealsAttributionPage() {
  const { userId, data: ws, isLoading, isError } = useOwnData();
  const invalidate = useInvalidateOwn();
  const [createOpen, setCreateOpen] = useState(false);
  const [correction, setCorrection] = useState<{ dealId: string; reason: string } | null>(null);
  const [form, setForm] = useState({
    dealRef: "",
    title: "",
    clientName: "",
    sourceCode: "property_sale",
    transactionValue: "",
    ratePercent: "",
    manualFee: "",
    expectedFee: "",
    agreedFee: "",
  });

  const source = ws?.revenueSources.find((s) => s.code === form.sourceCode);
  const ratePercent = Number(form.ratePercent) || Number(source?.default_rate ?? 0) * 100;
  const computedFee = source?.fee_calculation_method === "percentage"
    ? companyRevenue(Number(form.transactionValue) || 0, ratePercent / 100)
    : source?.fee_calculation_method === "fixed" ? Number(source.default_fixed_fee ?? 0) : Number(form.manualFee) || 0;

  const createLead = useMutation({
    mutationFn: async () => {
      if (!userId || !ws) throw new Error("Sign in again.");
      if (!form.dealRef.trim() || !form.title.trim()) throw new Error("Deal reference and title are required.");
      const expected = form.expectedFee.trim() ? Number(form.expectedFee) : computedFee;
      const agreed = form.agreedFee.trim() ? Number(form.agreedFee) : expected;
      if (expected <= 0 && computedFee <= 0) throw new Error("Enter the expected fee or fee basis.");
      const feeBasis = computedFee > 0 ? (source?.fee_calculation_method === "percentage" ? Number(form.transactionValue) || 0 : computedFee) : expected;
      const commissionRate = source?.fee_calculation_method === "percentage" ? ratePercent / 100 : feeBasis > 0 ? expected / feeBasis : 0;
      const { data: deal, error } = await newTables.from("deals").insert({
        deal_ref: form.dealRef.trim(),
        title: form.title.trim(),
        client_name: form.clientName.trim() || null,
        revenue_source: form.sourceCode,
        transaction_value: Number(form.transactionValue) || 0,
        fee_basis: feeBasis,
        commission_rate: commissionRate,
        expected_company_fee: expected,
        agreed_company_fee: agreed,
        currency: "KES",
        exchange_rate: 1,
        deal_lead: userId,
        originator_id: userId,
        deal_owner: userId,
        department: ws.profile?.department ?? null,
        deal_lead_rank: 1,
        stage: "lead",
        attribution_status: "draft",
        created_by: userId,
      }).select("id").single();
      if (error) throw error;
      const dealId = deal.id as string;
      const { error: attrError } = await newTables.from("deal_attributions").insert({
        deal_id: dealId,
        user_id: userId,
        role: "origination",
        share: 1,
        status: "pending",
        attributed_revenue: 0,
      });
      if (attrError) throw attrError;
      const { error: submitError } = await newTables.from("deals").update({ attribution_status: "submitted", updated_at: new Date().toISOString() }).eq("id", dealId);
      if (submitError) throw submitError;
    },
    onSuccess: () => {
      toast.success("Lead registered with permanent origination credit and submitted for review.");
      setCreateOpen(false);
      setForm({ dealRef: "", title: "", clientName: "", sourceCode: "property_sale", transactionValue: "", ratePercent: "", manualFee: "", expectedFee: "", agreedFee: "" });
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to register lead."),
  });

  const requestCorrection = useMutation({
    mutationFn: async () => {
      if (!correction || !userId) throw new Error("No deal selected.");
      if (!correction.reason.trim()) throw new Error("Describe the correction requested.");
      const { error } = await newTables.from("approval_requests").insert({
        request_type: "attribution_amendment",
        entity_type: "deal_attributions",
        entity_id: correction.dealId,
        title: `Attribution correction requested for deal ${correction.dealId.slice(0, 8)}`,
        details: { reason: correction.reason.trim() },
        requested_by: userId,
        related_deal_id: correction.dealId,
        status: "pending",
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Correction request sent to management."); setCorrection(null); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to send correction request."),
  });

  if (isLoading) return <LoadingState label="Loading your deals and attribution…" />;
  if (isError || !ws) return <EmptyState message="Unable to load your deals." />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Deals & Attribution"
        description="Register leads and opportunities, track your originating leads and assigned transactions, view responsibilities and request attribution corrections. Approved revenue figures cannot be edited by employees."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="size-4" /> Register lead / opportunity</Button>}
      />

      <Panel title="My deals" description={`${ws.deals.length} deal(s) you originated, own or are assigned to.`}>
        {ws.deals.length === 0 ? <EmptyState message="No deals registered yet." hint="Register a lead to begin." /> : (
          <DataTable columns={["Deal", "Client", "Stage", "Expected / agreed fee", "Collected (verified)", "Attribution", "My roles", "Actions"]}>
            {ws.deals.map((d) => {
              const rev = ws.dealRevenue.find((r) => r.deal_id === d.id);
              const myAttrs = ws.attributions.filter((a) => a.deal_id === d.id);
              return (
                <Row key={d.id}>
                  <Cell>
                    <p className="font-medium">{d.deal_ref}</p>
                    <p className="text-xs text-muted-foreground">{d.title}</p>
                  </Cell>
                  <Cell muted>{text(d.client_name)}</Cell>
                  <Cell><StatusBadge tone={statusTone(d.stage)}>{STAGE_LABEL[d.stage] ?? labelize(d.stage)}</StatusBadge></Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(d.expected_company_fee))} / {formatKsh(Number(d.agreed_company_fee))}</Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(rev?.collected_kes ?? 0))}</Cell>
                  <Cell><StatusBadge tone={statusTone(d.attribution_status)}>{labelize(d.attribution_status)}</StatusBadge></Cell>
                  <Cell muted>{myAttrs.length ? myAttrs.map((a) => `${dealRoleLabel(a.role)} ${formatPct(Number(a.share))} (${labelize(a.status)})`).join("; ") : d.originator_id === userId ? "Originator (recorded)" : "Participant"}</Cell>
                  <Cell>
                    <Button size="sm" variant="outline" onClick={() => setCorrection({ dealId: d.id, reason: "" })}>Request correction</Button>
                  </Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Register lead / opportunity</DialogTitle>
            <DialogDescription>You are recorded as the original originator. This credit is not removed if the deal is escalated to another analyst.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Deal reference *"><Input value={form.dealRef} onChange={(e) => setForm({ ...form, dealRef: e.target.value })} placeholder="MV-2026-001" /></Field>
            <Field label="Title *"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Client name"><Input value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} /></Field>
            <Field label="Revenue source">
              <select className={SELECT} value={form.sourceCode} onChange={(e) => setForm({ ...form, sourceCode: e.target.value, expectedFee: "", agreedFee: "" })}>
                {ws.revenueSources.filter((s) => s.active).map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Transaction value"><Input type="number" min="0" value={form.transactionValue} onChange={(e) => setForm({ ...form, transactionValue: e.target.value, expectedFee: "", agreedFee: "" })} /></Field>
            {source?.fee_calculation_method === "percentage" ? (
              <Field label="Fee rate (%)"><Input type="number" step="0.01" min="0" value={form.ratePercent || String(Number(source.default_rate) * 100)} onChange={(e) => setForm({ ...form, ratePercent: e.target.value, expectedFee: "", agreedFee: "" })} /></Field>
            ) : null}
            {source?.fee_calculation_method === "manual" ? (
              <Field label="Agreed fee basis"><Input type="number" min="0" value={form.manualFee} onChange={(e) => setForm({ ...form, manualFee: e.target.value, expectedFee: "", agreedFee: "" })} /></Field>
            ) : null}
            <Field label="Expected company fee" hint={`Calculated: ${formatKsh(computedFee)}`}><Input type="number" min="0" value={form.expectedFee} onChange={(e) => setForm({ ...form, expectedFee: e.target.value, agreedFee: form.agreedFee || e.target.value })} /></Field>
            <Field label="Agreed company fee"><Input type="number" min="0" value={form.agreedFee} onChange={(e) => setForm({ ...form, agreedFee: e.target.value })} /></Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={() => createLead.mutate()} disabled={createLead.isPending}>Register and submit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!correction} onOpenChange={(o) => !o && setCorrection(null)}>
        <DialogContent className="sm:max-w-md">
          {correction ? (
            <>
              <DialogHeader>
                <DialogTitle>Request attribution correction</DialogTitle>
                <DialogDescription>Management will review your request. Approved revenue figures remain unchanged unless a controlled amendment is approved.</DialogDescription>
              </DialogHeader>
              <Field label="What needs correcting? *">
                <Textarea rows={4} value={correction.reason} onChange={(e) => setCorrection({ ...correction, reason: e.target.value })} />
              </Field>
              <DialogFooter>
                <Button variant="outline" onClick={() => setCorrection(null)}>Cancel</Button>
                <Button onClick={() => requestCorrection.mutate()} disabled={requestCorrection.isPending}>Send request</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function commissionExplanation(status: string) {
  switch (status) {
    case "eligible":
    case "pending_commission_approval":
      return "Your attribution and the collection are verified. Commission is awaiting management approval.";
    case "approved":
    case "partially_paid":
      return "Approved. Payment is pending or partially paid.";
    case "paid":
      return "Paid in full.";
    case "rejected":
      return "Not approved — review the audit note or contact management.";
    case "reversed":
    case "disputed":
      return "Related collection or attribution was reversed or disputed.";
    default:
      return "Awaiting earlier workflow steps.";
  }
}

export function MyCommissionPage() {
  const { data: ws, isLoading, isError } = useOwnData();
  if (isLoading) return <LoadingState label="Loading your commission statement…" />;
  if (isError || !ws) return <EmptyState message="Unable to load your commission." />;
  const stats = ownStats(ws, null, null);
  const currentComp = stats.currentComp;

  const exportRows = () =>
    ws.ledger.map((l) => {
      const deal = ws.deals.find((d) => d.id === l.deal_id);
      const attribution = ws.attributions.find((a) => a.id === l.attribution_id);
      const collection = ws.collections.find((c) => c.id === l.revenue_collection_id);
      const paid = ws.payments.filter((p) => p.commission_ledger_id === l.id && p.status !== "reversed").reduce((s, p) => s + Number(p.amount), 0);
      return {
        deal: deal?.deal_ref ?? "",
        title: deal?.title ?? "",
        role: attribution ? dealRoleLabel(attribution.role) : "",
        share: attribution?.share ?? "",
        attributed_revenue_targets: l.reporting_attributed_revenue_kes,
        commission_basis: l.commission_basis ?? "attributed_collected_revenue",
        commission_base_kes: l.commission_base_kes ?? l.reporting_attributed_revenue_kes,
        rate: l.commission_rate,
        commission: l.reporting_commission_amount_kes,
        paid,
        outstanding: Math.max(0, Number(l.reporting_commission_amount_kes) - paid),
        agreement_version: l.agreement_version,
        collection_reference: collection?.payment_reference ?? "",
        status: l.status,
        created_at: l.created_at,
        approved_at: l.approved_at,
      };
    });

  const print = () => {
    const data = exportRows();
    const headers = data.length ? Object.keys(data[0] ?? {}) : [];
    printStatement(
      "Murivest — My Commission Statement",
      `${ws.profile?.full_name ?? ws.profile?.email ?? "Employee"} · ${currentComp?.career_levels?.name ?? "Career grade not configured"} · rate ${currentComp ? formatPct(Number(currentComp.commission_rate)) : "—"} · agreement ${currentComp?.agreement_version ?? "—"}. Generated ${formatDateTime(new Date().toISOString())}.`,
      tableHtml(headers, data.map((r) => headers.map((h) => (r as Record<string, unknown>)[h]))),
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Commission"
        description={
          currentComp?.commission_basis === "collected_murivest_fee"
            ? "Your commission terms and transaction-by-transaction statement. Associate Capital Analyst commission is based on the verified collected Murivest fee; attributed revenue is tracked for revenue targets only."
            : "Your commission terms and transaction-by-transaction statement. Commission is based on your approved compensation agreement and verified collected company revenue."
        }
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => downloadCsv("my-commission-statement.csv", exportRows())}><Download className="size-4" /> CSV</Button>
            <Button size="sm" variant="outline" onClick={print}><Printer className="size-4" /> PDF / Print</Button>
          </>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Career commission rate" value={currentComp ? formatPct(Number(currentComp.commission_rate)) : "Not configured"} hint={currentComp?.agreement_version ?? ""} tone="gold" />
        <StatCard label="Attributed revenue (targets)" value={formatKsh(stats.attributed)} />
        <StatCard label="Commission calculated" value={formatKsh(stats.earned)} />
        <StatCard label="Commission approved" value={formatKsh(stats.approved)} tone="success" />
        <StatCard label="Commission paid / outstanding" value={`${formatKsh(stats.paid)} / ${formatKsh(stats.outstanding)}`} />
      </div>

      <Panel title="Commission terms">
        <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><span className="text-muted-foreground">Career level:</span> {currentComp?.career_levels?.name ?? "—"}</div>
          <div><span className="text-muted-foreground">Agreement version:</span> {currentComp?.agreement_version ?? "—"}</div>
          <div><span className="text-muted-foreground">Basis:</span> {currentComp ? labelize(currentComp.commission_basis) : "—"}</div>
          <div><span className="text-muted-foreground">Effective from:</span> {formatDate(currentComp?.effective_from)}</div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {currentComp?.commission_basis === "collected_murivest_fee"
            ? "Associate Capital Analyst commission is 3% of the verified collected Murivest fee; attributed revenue is used only to measure revenue targets and never to calculate commission."
            : "Commission is payable only on verified eligible collections matched to approved attribution and the compensation agreement in force at the collection date."}
        </p>
      </Panel>

      <Panel title="Commission statement">
        {ws.ledger.length === 0 ? <EmptyState message="No commission entries yet." hint="Commission appears after a collection is verified against your approved attribution." /> : (
          <DataTable columns={["Deal", "Attributed revenue (targets)", "Commission base", "Rate", "Commission", "Paid", "Outstanding", "Agreement", "Status / explanation"]}>
            {ws.ledger.map((l) => {
              const deal = ws.deals.find((d) => d.id === l.deal_id);
              const paid = ws.payments.filter((p) => p.commission_ledger_id === l.id && p.status !== "reversed").reduce((s, p) => s + Number(p.amount), 0);
              return (
                <Row key={l.id}>
                  <Cell>
                    <p className="font-medium">{deal?.deal_ref ?? l.deal_id.slice(0, 8)}</p>
                    <p className="text-xs text-muted-foreground">{deal?.title} · {formatDate(l.created_at)}</p>
                  </Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(l.reporting_attributed_revenue_kes))}</Cell>
                  <Cell>
                    <p className="tabular-nums">{formatKsh(Number(l.commission_base_kes ?? l.reporting_attributed_revenue_kes))}</p>
                    <p className="text-xs text-muted-foreground">{labelize(l.commission_basis ?? "attributed_collected_revenue")}</p>
                  </Cell>
                  <Cell muted>{formatPct(Number(l.commission_rate))}</Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(l.reporting_commission_amount_kes))}</Cell>
                  <Cell className="tabular-nums">{formatKsh(paid)}</Cell>
                  <Cell className="tabular-nums">{formatKsh(Math.max(0, Number(l.reporting_commission_amount_kes) - paid))}</Cell>
                  <Cell muted>{l.agreement_version}</Cell>
                  <Cell>
                    <StatusBadge tone={statusTone(l.status)}>{COMMISSION_STATUS_LABEL[l.status] ?? labelize(l.status)}</StatusBadge>
                    <p className="mt-1 max-w-xs text-[11px] text-muted-foreground">{commissionExplanation(l.status)}</p>
                  </Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>
    </div>
  );
}

export function MyTargetsPage() {
  const { data: ws, isLoading, isError } = useOwnData();
  const [periodFilter, setPeriodFilter] = useState("");
  if (isLoading) return <LoadingState label="Loading your targets…" />;
  if (isError || !ws) return <EmptyState message="Unable to load your targets." />;
  const stats = ownStats(ws, null, null);
  const targets = stats.relevantTargets.filter((t) => !periodFilter || t.period_type === periodFilter);
  const monthly = targets.filter((t) => t.period_type === "monthly");
  const quarterly = targets.filter((t) => t.period_type === "quarterly");
  const annual = targets.filter((t) => t.period_type === "annual");

  const section = (title: string, list: TargetRow[]) => (
    <Panel title={title}>
      {list.length === 0 ? <p className="text-sm text-muted-foreground">No {title.toLowerCase()} targets assigned.</p> : (
        <div className="space-y-3">
          {list.map((t) => {
            const actual = targetActual(ws, t);
            const pct = Number(t.target_amount) > 0 ? Math.min(100, (actual / Number(t.target_amount)) * 100) : 0;
            return (
              <div key={t.id} className="rounded border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{t.title}</p>
                    <p className="text-xs text-muted-foreground">{TARGET_TYPE_LABEL[t.target_type] ?? t.target_type} · {t.target_scope === "employee" ? "Individual" : t.target_scope === "department" ? t.department : "Group"} · {formatDate(t.period_start)} → {formatDate(t.period_end)}</p>
                  </div>
                  <StatusBadge tone={statusTone(t.status)}>{labelize(t.status)}</StatusBadge>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2 flex justify-between text-xs">
                  <span className="text-muted-foreground">Actual: {t.target_type === "revenue" ? formatKsh(actual) : `${actual.toLocaleString()} ${t.unit}`}</span>
                  <span className="font-medium">{Number(t.target_amount) > 0 ? `${Math.round(pct)}% achieved` : "—"} · Target: {t.target_type === "revenue" ? formatKsh(Number(t.target_amount)) : `${Number(t.target_amount).toLocaleString()} ${t.unit}`}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Targets"
        description="Your monthly, quarterly and annual targets with live actual performance and historical target outcomes. Automated email, in-app and device reminders are sent at period start, three days before period end and at period end."
        actions={
          <select className={SELECT} value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value)}>
            <option value="">All periods</option>
            {Object.entries(PERIOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        }
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Monthly revenue target" value={monthly.filter((t) => t.target_type === "revenue").length ? formatKsh(monthly.filter((t) => t.target_type === "revenue").reduce((s, t) => s + Number(t.target_amount), 0)) : "—"} />
        <StatCard label="Quarterly revenue target" value={quarterly.filter((t) => t.target_type === "revenue").length ? formatKsh(quarterly.filter((t) => t.target_type === "revenue").reduce((s, t) => s + Number(t.target_amount), 0)) : "—"} />
        <StatCard label="Annual revenue target" value={annual.filter((t) => t.target_type === "revenue").length ? formatKsh(annual.filter((t) => t.target_type === "revenue").reduce((s, t) => s + Number(t.target_amount), 0)) : "—"} />
      </div>
      {section("Monthly targets", monthly)}
      {section("Quarterly targets", quarterly)}
      {section("Annual targets", annual)}
      {section("Other targets", targets.filter((t) => !["monthly", "quarterly", "annual"].includes(t.period_type)))}
    </div>
  );
}

export function MyCareerPage() {
  const { userId, data: ws, isLoading, isError } = useOwnData();
  const trainingQ = useQuery({
    queryKey: ["my-training-progress", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_progress")
        .select("id, status, score, training_modules(title, is_mandatory)")
        .eq("user_id", userId);
      if (error) return [];
      return data as any[];
    },
  });

  if (isLoading) return <LoadingState label="Loading your career progress…" />;
  if (isError || !ws) return <EmptyState message="Unable to load career progress." />;
  const stats = ownStats(ws, null, null);
  const comp = stats.currentComp;
  const current = stats.currentLevel;
  const next = stats.nextLevel;
  const latestProgression = ws.progressions[0];
  const training = trainingQ.data ?? [];
  const completedTraining = training.filter((t) => t.status === "completed").length;
  const requiredTraining = training.filter((t) => t.training_modules?.is_mandatory);

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Career Progress"
        description="Your current grade, compensation terms, performance history, training, promotion criteria and review status. Promotion is not automatic or guaranteed."
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Current appointment & compensation">
          <div className="space-y-2 text-sm">
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Current grade</span><span className="font-medium">{current?.name ?? "Not configured"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Role / position</span><span className="font-medium">{ws.profile?.job_title || "—"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Department</span><span className="font-medium">{comp?.department || ws.profile?.department || "Unassigned"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Employment classification</span><span className="font-medium">{comp ? CLASSIFICATION_LABEL[comp.employment_classification] ?? comp.employment_classification : "—"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Fixed monthly salary</span><span className="font-medium">{!comp ? "—" : comp.employment_classification === "commission_only" ? "Not applicable — commission-based" : comp.fixed_salary != null ? formatKsh(Number(comp.fixed_salary)) : "Per individual agreement"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Commission rate</span><span className="font-medium">{comp ? formatPct(Number(comp.commission_rate)) : "—"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Agreement version</span><span className="font-medium">{comp?.agreement_version ?? "—"}</span></div>
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">Date appointed / effective from</span><span className="font-medium">{formatDate(latestProgression?.date_appointed_current_grade ?? comp?.effective_from)}</span></div>
          </div>
        </Panel>

        <Panel title="Next career level & criteria">
          {next ? (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-2"><span className="text-muted-foreground">Next level</span><span className="font-medium">{next.name}</span></div>
              <div className="flex justify-between gap-2"><span className="text-muted-foreground">Guideline salary</span><span className="font-medium">{next.salary_min == null ? "None" : `${formatKsh(Number(next.salary_min))}${next.salary_max ? ` – ${formatKsh(Number(next.salary_max))}` : "+ negotiable"}`}</span></div>
              <div className="flex justify-between gap-2"><span className="text-muted-foreground">Guideline commission rate</span><span className="font-medium">{formatPct(Number(next.commission_rate))}</span></div>
              <p className="whitespace-pre-wrap text-xs text-muted-foreground">{next.requirements || "No documented criteria for the next level yet."}</p>
            </div>
          ) : <p className="text-sm text-muted-foreground">No next level configured.</p>}
          <div className="mt-4 rounded border border-border p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Promotion review status</p>
            {latestProgression ? (
              <p className="mt-1">{labelize(latestProgression.md_approval_status)} · {latestProgression.review_period || "Review"} {latestProgression.effective_date ? `· effective ${formatDate(latestProgression.effective_date)}` : ""}</p>
            ) : <p className="mt-1">No active promotion review. Management reviews documented performance, training and business need before approving any promotion.</p>}
          </div>
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Performance history">
          {ws.reviews.length === 0 ? <p className="text-sm text-muted-foreground">No performance reviews recorded yet.</p> : (
            <DataTable columns={["Period", "Revenue", "Conversion", "Client service", "Operational", "Total", "Status", "Comments"]}>
              {ws.reviews.map((r) => (
                <Row key={r.id}>
                  <Cell>{r.review_period}</Cell>
                  <Cell muted>{Number(r.revenue_score).toFixed(0)}%</Cell>
                  <Cell muted>{Number(r.conversion_score).toFixed(0)}%</Cell>
                  <Cell muted>{Number(r.client_service_score).toFixed(0)}%</Cell>
                  <Cell muted>{Number(r.operational_score).toFixed(0)}%</Cell>
                  <Cell className="tabular-nums">{Number(r.total_score).toFixed(1)}%</Cell>
                  <Cell><StatusBadge tone={statusTone(r.status)}>{labelize(r.status)}</StatusBadge></Cell>
                  <Cell muted>{text(r.manager_comments)}</Cell>
                </Row>
              ))}
            </DataTable>
          )}
        </Panel>
        <Panel title="Training completion" description={`${completedTraining} of ${training.length} module(s) completed; ${requiredTraining.length} mandatory module(s) on record.`}>
          {training.length === 0 ? <p className="text-sm text-muted-foreground">No training progress records yet.</p> : (
            <DataTable columns={["Module", "Mandatory", "Status", "Score"]}>
              {training.map((t) => (
                <Row key={t.id}>
                  <Cell>{t.training_modules?.title ?? "Module"}</Cell>
                  <Cell muted>{t.training_modules?.is_mandatory ? "Yes" : "No"}</Cell>
                  <Cell><StatusBadge tone={statusTone(t.status)}>{labelize(t.status)}</StatusBadge></Cell>
                  <Cell muted>{t.score != null ? `${t.score}%` : "—"}</Cell>
                </Row>
              ))}
            </DataTable>
          )}
        </Panel>
      </div>
    </div>
  );
}

export function MyStatementsPage() {
  const { data: ws, isLoading, isError } = useOwnData();
  if (isLoading) return <LoadingState label="Loading your statements…" />;
  if (isError || !ws) return <EmptyState message="Unable to load statements." />;

  const commissionRows = ws.payments.map((p) => {
    const l = ws.ledger.find((x) => x.id === p.commission_ledger_id);
    const deal = ws.deals.find((d) => d.id === l?.deal_id);
    return {
      category: "Deal commission",
      reference: deal?.deal_ref ?? p.commission_ledger_id.slice(0, 8),
      amount: Number(p.amount),
      method: PAYMENT_METHOD_LABEL[p.payment_method] ?? p.payment_method,
      payment_reference: p.payment_reference ?? "",
      paid_at: p.paid_at,
      status: p.status,
    };
  });
  const compRows = ws.compRecords.map((r) => ({
    category: labelize(r.category),
    reference: r.title,
    amount: Number(r.amount),
    method: "Payroll / compensation",
    payment_reference: r.payment_reference ?? "",
    paid_at: r.paid_at ?? r.created_at,
    status: r.status,
  }));
  const statementRows = [...commissionRows, ...compRows].sort((a, b) => (b.paid_at || "").localeCompare(a.paid_at || ""));
  const commissionPaid = commissionRows.filter((r) => r.status !== "reversed").reduce((s, r) => s + r.amount, 0);
  const compPaid = compRows.filter((r) => r.status === "paid").reduce((s, r) => s + r.amount, 0);

  const print = () => {
    const headers = statementRows.length ? Object.keys(statementRows[0] ?? {}) : [];
    printStatement(
      "Murivest — My Earnings Statement",
      `${ws.profile?.full_name ?? ws.profile?.email ?? "Employee"}. Categories are kept separate: deal commissions are not merged with salary or work-log earnings. Work-log earnings remain in your Wallet.`,
      tableHtml(headers, statementRows.map((r) => headers.map((h) => (r as Record<string, unknown>)[h]))),
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Statements"
        description="Your commission and compensation payment history. Work-log earnings and the upload rate-card wallet remain separate under My Wallet."
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => downloadCsv("my-earnings-statement.csv", statementRows)}><Download className="size-4" /> CSV</Button>
            <Button size="sm" variant="outline" onClick={print}><Printer className="size-4" /> PDF / Print</Button>
            <Button size="sm" asChild><Link to="/app/wallet">Open My Wallet</Link></Button>
          </>
        }
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Deal commissions paid" value={formatKsh(commissionPaid)} tone="success" />
        <StatCard label="Salary / bonus / other compensation paid" value={formatKsh(compPaid)} tone="info" />
        <StatCard label="Work-log earnings" value="See My Wallet" hint="Kept separate from deal commissions and salary" />
      </div>
      <Panel title="Payment statement">
        {statementRows.length === 0 ? <EmptyState message="No payments recorded yet." /> : (
          <DataTable columns={["Category", "Reference / title", "Amount", "Method", "Payment ref", "Date", "Status"]}>
            {statementRows.map((r, i) => (
              <Row key={`${r.category}-${i}`}>
                <Cell>{r.category}</Cell>
                <Cell muted>{r.reference}</Cell>
                <Cell className="tabular-nums">{formatKsh(r.amount)}</Cell>
                <Cell muted>{r.method}</Cell>
                <Cell muted>{text(r.payment_reference)}</Cell>
                <Cell muted>{formatDate(r.paid_at)}</Cell>
                <Cell><StatusBadge tone={statusTone(r.status)}>{labelize(r.status)}</StatusBadge></Cell>
              </Row>
            ))}
          </DataTable>
        )}
      </Panel>
    </div>
  );
}
