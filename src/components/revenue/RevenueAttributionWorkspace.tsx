import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Plus, Trash2 } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, friendlyError, text } from "@/lib/format";
import {
  DEAL_ROLES,
  DEAL_STAGES,
  calculateEmployeeAttribution,
  calculateEmployeeCommission,
  companyRevenue,
  dealRoleLabel,
  formatKsh,
  formatPct,
  validateAttributionSchedule,
} from "@/lib/commission";
import { callRpc, newTables, rpcErrorMessage } from "@/lib/queries";
import {
  STAGE_LABEL,
  downloadCsv,
  labelize,
  statusTone,
} from "@/lib/revenue";
import {
  staffLabel,
  useAdminWorkspace,
  type AdminWorkspace,
  type AttributionRow,
  type DealRow,
  type RevenueSourceRow,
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

function feeFromSource(
  source: RevenueSourceRow | undefined,
  input: { transactionValue: number; ratePercent: number; serviceCharge: number; manualFee: number },
) {
  if (!source) {
    return { feeBasis: input.manualFee, rate: input.manualFee > 0 ? 1 : 0, expected: input.manualFee };
  }
  if (source.fee_calculation_method === "percentage") {
    const rate = Math.max(0, input.ratePercent) / 100;
    const basis = Math.max(0, input.transactionValue);
    return { feeBasis: basis, rate, expected: companyRevenue(basis, rate) };
  }
  if (source.fee_calculation_method === "fixed") {
    const fixed = Number(source.default_fixed_fee || 0);
    return { feeBasis: fixed, rate: 1, expected: fixed };
  }
  if (source.fee_calculation_method === "lease_owner_net") {
    const basis = Math.max(0, input.transactionValue - input.serviceCharge);
    return { feeBasis: basis, rate: 1, expected: basis };
  }
  return { feeBasis: Math.max(0, input.manualFee), rate: input.manualFee > 0 ? 1 : 0, expected: Math.max(0, input.manualFee) };
}

function useInvalidateRevenue() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["revenue-admin-workspace"] });
    queryClient.invalidateQueries({ queryKey: ["revenue-own-workspace"] });
    queryClient.invalidateQueries({ queryKey: ["deal-verification-deals"] });
    queryClient.invalidateQueries({ queryKey: ["deal-verification-attributions"] });
    queryClient.invalidateQueries({ queryKey: ["training-leaderboard"] });
  };
}

export function RevenueAttributionWorkspace({ mode = "attribution" }: { mode?: "attribution" | "deals" }) {
  const { can, profile } = useAuth();
  const wsQ = useAdminWorkspace();
  const invalidate = useInvalidateRevenue();
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [openDealId, setOpenDealId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState("overview");
  const [attributionDraft, setAttributionDraft] = useState({ userId: "", role: "origination", sharePercent: "25" });
  const [unallocatedPercent, setUnallocatedPercent] = useState("0");
  const [amending, setAmending] = useState<{ row: AttributionRow; newUserId: string; newRole: string; newSharePercent: string; reason: string } | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const canView = can("attribution.view_all") || can("revenue.view_all") || can("training.manage") || can("training.admin");
  const canManageDeals = can("training.admin") || can("revenue.manage") || can("attribution.manage") || can("training.manage");
  const canCreate = can("revenue.create") || can("attribution.create") || can("training.manage") || can("attribution.manage");
  const canApprove = can("attribution.approve") || can("training.admin");

  const [createForm, setCreateForm] = useState({
    dealRef: "",
    title: "",
    clientName: "",
    propertyId: "",
    sourceCode: "property_sale",
    currency: "KES",
    exchangeRate: "1",
    transactionValue: "",
    ratePercent: "",
    serviceCharge: "",
    manualFee: "",
    expectedOverride: "",
    agreedFee: "",
    department: "",
    originatorId: "",
    dealLeadId: "",
    dealOwnerId: "",
    stage: "lead",
    unallocatedPercent: "0",
  });

  const ws = wsQ.data;
  const source = ws?.revenueSources.find((s) => s.code === createForm.sourceCode);
  const createFee = feeFromSource(source, {
    transactionValue: Number(createForm.transactionValue) || 0,
    ratePercent: Number(createForm.ratePercent) || Number(source?.default_rate ?? 0) * 100,
    serviceCharge: Number(createForm.serviceCharge) || 0,
    manualFee: Number(createForm.manualFee) || 0,
  });

  const createDeal = useMutation({
    mutationFn: async () => {
      if (!profile?.id) throw new Error("Sign in again.");
      if (!createForm.dealRef.trim() || !createForm.title.trim()) throw new Error("Deal reference and title are required.");
      if (!createForm.originatorId) throw new Error("Select the originating employee.");
      if (!createForm.dealLeadId) throw new Error("Select the deal lead.");
      if (createForm.expectedOverride.trim() && Number(createForm.expectedOverride) < 0) throw new Error("Expected fee cannot be negative.");
      const expected = createForm.expectedOverride.trim() ? Number(createForm.expectedOverride) : createFee.expected;
      const agreed = createForm.agreedFee.trim() ? Number(createForm.agreedFee) : expected;
      if (expected <= 0 && createFee.feeBasis <= 0) throw new Error("Enter the fee basis so Murivest's expected fee can be calculated.");
      const unallocated = Math.min(1, Math.max(0, (Number(createForm.unallocatedPercent) || 0) / 100));
      const feeBasis = createFee.feeBasis > 0 ? createFee.feeBasis : expected;
      const rate = createFee.rate > 0 ? createFee.rate : expected > 0 && feeBasis > 0 ? expected / feeBasis : 0;
      const { data, error } = await newTables
        .from("deals")
        .insert({
          deal_ref: createForm.dealRef.trim(),
          title: createForm.title.trim(),
          client_name: createForm.clientName.trim() || null,
          property_id: createForm.propertyId || null,
          revenue_source: createForm.sourceCode,
          transaction_value: Number(createForm.transactionValue) || 0,
          fee_basis: feeBasis,
          commission_rate: rate,
          expected_company_fee: expected,
          agreed_company_fee: agreed,
          currency: createForm.currency.trim().toUpperCase() || "KES",
          exchange_rate: Number(createForm.exchangeRate) || 1,
          department: createForm.department.trim() || null,
          originator_id: createForm.originatorId,
          deal_lead: createForm.dealLeadId,
          deal_owner: createForm.dealOwnerId || createForm.dealLeadId,
          deal_lead_rank: 1,
          stage: createForm.stage,
          unallocated_share: unallocated,
          attribution_status: "draft",
          created_by: profile.id,
        })
        .select("id")
        .single();
      if (error) throw error;
      return data.id as string;
    },
    onSuccess: (dealId) => {
      toast.success("Deal created. Add contributors and submit the attribution schedule.");
      setCreateOpen(false);
      invalidate();
      setOpenDealId(dealId);
      setDetailTab("attribution");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to create deal."),
  });

  if (!canView) {
    return <EmptyState message="Revenue attribution is restricted to authorised management and deal participants." />;
  }
  if (wsQ.isLoading) return <LoadingState label="Loading transactions and attribution…" />;
  if (wsQ.isError || !ws) return <EmptyState message="Unable to load revenue attribution." hint={wsQ.error instanceof Error ? wsQ.error.message : "Refresh and try again."} />;

  const deals = ws.deals.filter((d) => {
    if (stageFilter && d.stage !== stageFilter) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return `${d.deal_ref} ${d.title} ${d.client_name ?? ""} ${d.department ?? ""}`.toLowerCase().includes(needle);
  });
  const openDeal = openDealId ? ws.deals.find((d) => d.id === openDealId) ?? null : null;
  const openAttributions = openDeal ? ws.attributions.filter((a) => a.deal_id === openDeal.id) : [];
  const openRevenue = openDeal ? ws.dealRevenue.find((r) => r.deal_id === openDeal.id) : null;
  const openInvoices = openDeal ? ws.invoices.filter((i) => i.deal_id === openDeal.id) : [];
  const openCollections = openDeal ? ws.collections.filter((c) => c.deal_id === openDeal.id) : [];
  const openLedger = openDeal ? ws.ledger.filter((l) => l.deal_id === openDeal.id) : [];
  const openAudits = openDeal
    ? ws.audits.filter((a) => a.entity_id === openDeal.id || openAttributions.some((at) => at.id === a.entity_id) || (a.new_values && JSON.stringify(a.new_values).includes(openDeal.id)))
    : [];
  const eligibleCollected = Number(openRevenue?.collected_kes ?? 0);

  function currentComp(userId: string) {
    return ws!.compensation.find((c) => c.user_id === userId && c.effective_to === null && c.approval_status === "approved")
      ?? ws!.compensation.find((c) => c.user_id === userId);
  }

  function openCreate() {
    setCreateForm({
      dealRef: "",
      title: "",
      clientName: "",
      propertyId: "",
      sourceCode: ws!.revenueSources.find((s) => s.active)?.code ?? "property_sale",
      currency: "KES",
      exchangeRate: "1",
      transactionValue: "",
      ratePercent: "",
      serviceCharge: "",
      manualFee: "",
      expectedOverride: "",
      agreedFee: "",
      department: profile?.id ? "" : "",
      originatorId: "",
      dealLeadId: "",
      dealOwnerId: "",
      stage: "lead",
      unallocatedPercent: "0",
    });
    setCreateOpen(true);
  }

  const addAttribution = useMutation({
    mutationFn: async () => {
      if (!openDeal) throw new Error("No deal selected.");
      const share = Number(attributionDraft.sharePercent) / 100;
      if (!attributionDraft.userId) throw new Error("Select an employee.");
      if (!Number.isFinite(share) || share <= 0 || share > 1) throw new Error("Share must be between 0% and 100%.");
      const { error } = await newTables.from("deal_attributions").insert({
        deal_id: openDeal.id,
        user_id: attributionDraft.userId,
        role: attributionDraft.role,
        share,
        status: "pending",
        attributed_revenue: 0,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Contributor added to attribution draft.");
      setAttributionDraft({ userId: "", role: "origination", sharePercent: "25" });
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to add contributor."),
  });

  const removeAttribution = useMutation({
    mutationFn: async (row: AttributionRow) => {
      const { error } = await newTables.from("deal_attributions").delete().eq("id", row.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Attribution removed."); invalidate(); },
    onError: (e) => toast.error(friendlyError(e, "Unable to remove attribution.")),
  });

  const saveDeal = useMutation({
    mutationFn: async (patch: Record<string, unknown>) => {
      if (!openDeal) throw new Error("No deal selected.");
      const { error } = await newTables.from("deals").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", openDeal.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Deal updated."); invalidate(); },
    onError: (e) => toast.error(friendlyError(e, "Unable to update deal.")),
  });

  const saveUnallocated = useMutation({
    mutationFn: async () => {
      if (!openDeal) throw new Error("No deal selected.");
      const value = Number(unallocatedPercent) / 100;
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error("Unallocated share must be between 0% and 100%.");
      const { error } = await newTables.from("deals").update({ unallocated_share: value, updated_at: new Date().toISOString() }).eq("id", openDeal.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Firm-retained unallocated share updated."); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to update unallocated share."),
  });

  const submitAttribution = useMutation({
    mutationFn: async () => {
      if (!openDeal) throw new Error("No deal selected.");
      const { error } = await newTables.from("deals").update({ attribution_status: "submitted", updated_at: new Date().toISOString() }).eq("id", openDeal.id);
      if (error) throw error;
      await newTables.from("approval_requests").insert({
        request_type: "attribution_submission",
        entity_type: "deal_attributions",
        entity_id: openDeal.id,
        title: `${openDeal.deal_ref} — attribution approval`,
        requested_by: profile?.id ?? null,
        related_deal_id: openDeal.id,
        status: "pending",
      });
    },
    onSuccess: () => { toast.success("Attribution schedule submitted for approval."); invalidate(); },
    onError: (e) => toast.error(friendlyError(e, "Unable to submit attribution.")),
  });

  const approveAttribution = useMutation({
    mutationFn: async () => {
      if (!openDeal) throw new Error("No deal selected.");
      const { error } = await callRpc("approve_attribution_schedule", { _deal_id: openDeal.id, _note: null });
      if (error) throw new Error(rpcErrorMessage(error, "Unable to approve attribution schedule."));
    },
    onSuccess: () => { toast.success("Attribution schedule approved."); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to approve attribution schedule."),
  });

  const rejectAttribution = useMutation({
    mutationFn: async () => {
      if (!openDeal) throw new Error("No deal selected.");
      const { error } = await newTables.from("deals").update({ attribution_status: "rejected", updated_at: new Date().toISOString() }).eq("id", openDeal.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Attribution returned for amendment."); invalidate(); },
    onError: (e) => toast.error(friendlyError(e, "Unable to reject attribution.")),
  });

  const amendAttribution = useMutation({
    mutationFn: async () => {
      if (!amending) throw new Error("No attribution selected.");
      const share = Number(amending.newSharePercent) / 100;
      if (!amending.reason.trim()) throw new Error("An amendment reason is required.");
      const { error } = await callRpc("amend_deal_attribution", {
        _attribution_id: amending.row.id,
        _new_share: share,
        _new_user_id: amending.newUserId,
        _new_role: amending.newRole,
        _reason: amending.reason.trim(),
      });
      if (error) throw new Error(rpcErrorMessage(error, "Unable to amend attribution."));
    },
    onSuccess: () => { toast.success("Attribution amended and logged."); setAmending(null); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to amend attribution."),
  });

  const cancelDeal = useMutation({
    mutationFn: async () => {
      if (!openDeal) throw new Error("No deal selected.");
      if (!cancelReason.trim()) throw new Error("A cancellation reason is required.");
      const { error } = await newTables.from("deals").update({
        stage: "cancelled",
        cancelled_at: new Date().toISOString(),
        cancellation_reason: cancelReason.trim(),
        updated_at: new Date().toISOString(),
      }).eq("id", openDeal.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Deal cancelled with audit record."); setCancelReason(""); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to cancel deal."),
  });

  const exportAttribution = () =>
    downloadCsv(
      "murivest-deal-attribution.csv",
      ws.deals.flatMap((deal): Record<string, unknown>[] => {
        const rows = ws.attributions.filter((a) => a.deal_id === deal.id);
        if (rows.length === 0) {
          return [{
            deal_ref: deal.deal_ref,
            title: deal.title,
            client: deal.client_name,
            stage: deal.stage,
            revenue_source: deal.revenue_source,
            agreed_fee: deal.agreed_company_fee,
            collected_kes: ws.dealRevenue.find((r) => r.deal_id === deal.id)?.collected_kes ?? 0,
            attribution_status: deal.attribution_status,
            employee: "",
            role: "",
            share: "",
            attributed_revenue: "",
            attribution_approval: "",
          }];
        }
        return rows.map((a) => ({
          deal_ref: deal.deal_ref,
          title: deal.title,
          client: deal.client_name,
          stage: deal.stage,
          revenue_source: deal.revenue_source,
          agreed_fee: deal.agreed_company_fee,
          collected_kes: ws.dealRevenue.find((r) => r.deal_id === deal.id)?.collected_kes ?? 0,
          attribution_status: deal.attribution_status,
          employee: staffLabel(ws.profiles, a.user_id),
          role: dealRoleLabel(a.role),
          share: a.share,
          attributed_revenue: a.attributed_revenue,
          attribution_approval: a.status,
        }));
      }),
    );

  const scheduleValidation = openDeal
    ? validateAttributionSchedule(
        openAttributions.filter((a) => !["rejected", "void"].includes(a.status)).map((a) => ({ userId: a.user_id, role: a.role as never, share: Number(a.share) })),
        { allowUnallocated: true, unallocatedShare: Number(openDeal.unallocated_share ?? 0) },
      )
    : null;

  const detailTabs = [
    ["overview", "Overview"],
    ["client", "Client & Property"],
    ["attribution", "Contribution & Attribution"],
    ["revenue", "Revenue & Collections"],
    ["commission", "Commission"],
    ["documents", "Documents"],
    ["activity", "Activity & Audit History"],
  ] as const;

  return (
    <div className="space-y-5">
      <PageHeader
        title={mode === "deals" ? "Transactions & Deals" : "Revenue Attribution"}
        description="Win transactions, record client/property associations, allocate contribution shares across six roles, validate 100% schedules and control attribution approvals with full audit history."
        actions={
          <>
            <Button size="sm" variant="outline" onClick={exportAttribution}>
              <Download className="size-4" /> Export attribution CSV
            </Button>
            {canCreate ? <Button size="sm" onClick={openCreate}><Plus className="size-4" /> Create deal</Button> : null}
          </>
        }
      />

      <Panel>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Search deal">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, title, client, department…" />
          </Field>
          <Field label="Stage">
            <select className={SELECT} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
              <option value="">All stages</option>
              {Array.from(new Set([...DEAL_STAGES, ...ws.deals.map((d) => d.stage)])).map((s) => (
                <option key={s} value={s}>{STAGE_LABEL[s] ?? labelize(s)}</option>
              ))}
            </select>
          </Field>
          <div className="flex items-end gap-2 text-xs text-muted-foreground">
            <span>{deals.length} deal(s). Originators remain recorded even after escalation.</span>
          </div>
        </div>
      </Panel>

      <Panel title="Deal register" description="Every transaction has a unique deal reference. Revenue is recognised only when verified collections are recorded.">
        {deals.length === 0 ? (
          <EmptyState message="No deals match the current filters." />
        ) : (
          <DataTable columns={["Deal", "Client / property", "Source", "Agreed fee", "Collected (verify)", "Stage", "Attribution", "Originator", ""]}>
            {deals.map((deal) => {
              const rev = ws.dealRevenue.find((r) => r.deal_id === deal.id);
              const sourceName = ws.revenueSources.find((s) => s.code === deal.revenue_source)?.name ?? deal.revenue_source;
              const property = ws.properties.find((p) => p.id === deal.property_id);
              return (
                <Row key={deal.id}>
                  <Cell>
                    <p className="font-medium">{deal.deal_ref}</p>
                    <p className="text-xs text-muted-foreground">{deal.title}</p>
                  </Cell>
                  <Cell muted>
                    <p>{text(deal.client_name)}</p>
                    <p className="text-xs">{property ? property.name : deal.property_id ? "Linked property" : "No property linked"}</p>
                  </Cell>
                  <Cell muted>{sourceName}</Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(deal.agreed_company_fee || deal.company_revenue || 0))}</Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(rev?.collected_kes ?? 0))}</Cell>
                  <Cell><StatusBadge tone={statusTone(deal.stage)}>{STAGE_LABEL[deal.stage] ?? labelize(deal.stage)}</StatusBadge></Cell>
                  <Cell><StatusBadge tone={statusTone(deal.attribution_status)}>{labelize(deal.attribution_status)}</StatusBadge></Cell>
                  <Cell muted>{staffLabel(ws.profiles, deal.originator_id ?? deal.deal_lead)}</Cell>
                  <Cell>
                    <Button size="sm" variant="outline" onClick={() => { setOpenDealId(deal.id); setDetailTab("overview"); setUnallocatedPercent(String(Number(deal.unallocated_share ?? 0) * 100)); }}>
                      Open
                    </Button>
                  </Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>

      {/* Create deal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Create deal</DialogTitle>
            <DialogDescription>Lead registration and transaction economics. Employee contribution shares are added in the deal detail screen.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Unique deal reference *">
              <Input value={createForm.dealRef} onChange={(e) => setCreateForm({ ...createForm, dealRef: e.target.value })} placeholder="MV-2026-001" />
            </Field>
            <Field label="Deal title *">
              <Input value={createForm.title} onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })} />
            </Field>
            <Field label="Client name">
              <Input value={createForm.clientName} onChange={(e) => setCreateForm({ ...createForm, clientName: e.target.value })} />
            </Field>
            <Field label="Property association">
              <select className={SELECT} value={createForm.propertyId} onChange={(e) => setCreateForm({ ...createForm, propertyId: e.target.value })}>
                <option value="">None / not linked</option>
                {ws.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Revenue source">
              <select
                className={SELECT}
                value={createForm.sourceCode}
                onChange={(e) => {
                  const next = ws.revenueSources.find((s) => s.code === e.target.value);
                  setCreateForm({
                    ...createForm,
                    sourceCode: e.target.value,
                    ratePercent: next ? String(Number(next.default_rate) * 100) : createForm.ratePercent,
                    expectedOverride: "",
                    agreedFee: "",
                  });
                }}
              >
                {ws.revenueSources.filter((s) => s.active || s.code === createForm.sourceCode).map((s) => (
                  <option key={s.code} value={s.code}>{s.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Department">
              <Input value={createForm.department} onChange={(e) => setCreateForm({ ...createForm, department: e.target.value })} />
            </Field>
            <Field label="Originating employee *">
              <select className={SELECT} value={createForm.originatorId} onChange={(e) => setCreateForm({ ...createForm, originatorId: e.target.value })}>
                <option value="">Select originator</option>
                {ws.profiles.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </select>
            </Field>
            <Field label="Deal lead / handler *">
              <select className={SELECT} value={createForm.dealLeadId} onChange={(e) => setCreateForm({ ...createForm, dealLeadId: e.target.value })}>
                <option value="">Select deal lead</option>
                {ws.profiles.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </select>
            </Field>
            <Field label="Deal owner">
              <select className={SELECT} value={createForm.dealOwnerId} onChange={(e) => setCreateForm({ ...createForm, dealOwnerId: e.target.value })}>
                <option value="">Same as deal lead</option>
                {ws.profiles.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </select>
            </Field>
            <Field label="Stage">
              <select className={SELECT} value={createForm.stage} onChange={(e) => setCreateForm({ ...createForm, stage: e.target.value })}>
                {DEAL_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s] ?? labelize(s)}</option>)}
              </select>
            </Field>
            <Field label="Currency">
              <Input value={createForm.currency} onChange={(e) => setCreateForm({ ...createForm, currency: e.target.value })} />
            </Field>
            <Field label="Exchange rate to KES">
              <Input type="number" min="0.0001" step="0.0001" value={createForm.exchangeRate} onChange={(e) => setCreateForm({ ...createForm, exchangeRate: e.target.value })} />
            </Field>
            <Field label={source?.fee_calculation_method === "lease_owner_net" ? "Monthly rent (transaction value)" : "Transaction value"}>
              <Input type="number" min="0" value={createForm.transactionValue} onChange={(e) => setCreateForm({ ...createForm, transactionValue: e.target.value, expectedOverride: "", agreedFee: "" })} />
            </Field>
            {source?.fee_calculation_method === "percentage" ? (
              <Field label="Fee rate (%)">
                <Input type="number" step="0.01" min="0" value={createForm.ratePercent || String(Number(source.default_rate) * 100)} onChange={(e) => setCreateForm({ ...createForm, ratePercent: e.target.value, expectedOverride: "", agreedFee: "" })} />
              </Field>
            ) : null}
            {source?.fee_calculation_method === "lease_owner_net" ? (
              <Field label="Service charge included in rent">
                <Input type="number" min="0" value={createForm.serviceCharge} onChange={(e) => setCreateForm({ ...createForm, serviceCharge: e.target.value, expectedOverride: "", agreedFee: "" })} />
              </Field>
            ) : null}
            {source?.fee_calculation_method === "manual" ? (
              <Field label="Agreed fee basis (manual)">
                <Input type="number" min="0" value={createForm.manualFee} onChange={(e) => setCreateForm({ ...createForm, manualFee: e.target.value, expectedOverride: "", agreedFee: "" })} />
              </Field>
            ) : null}
            <Field label="Expected company fee" hint={`Calculated: ${formatKsh(createFee.expected)}`}>
              <Input type="number" min="0" value={createForm.expectedOverride} onChange={(e) => setCreateForm({ ...createForm, expectedOverride: e.target.value, agreedFee: createForm.agreedFee || e.target.value })} placeholder={String(createFee.expected)} />
            </Field>
            <Field label="Agreed company fee" hint="Contracted fee; actual revenue is recognised only when collected.">
              <Input type="number" min="0" value={createForm.agreedFee} onChange={(e) => setCreateForm({ ...createForm, agreedFee: e.target.value })} placeholder={String(createForm.expectedOverride || createFee.expected)} />
            </Field>
            <Field label="Firm-retained unallocated share (%)" hint="Only set when management explicitly retains an unallocated share." className="sm:col-span-2">
              <Input type="number" min="0" max="100" step="0.01" value={createForm.unallocatedPercent} onChange={(e) => setCreateForm({ ...createForm, unallocatedPercent: e.target.value })} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={() => createDeal.mutate()} disabled={createDeal.isPending}>{createDeal.isPending ? "Creating…" : "Create deal"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Deal detail */}
      <Dialog open={!!openDeal} onOpenChange={(o) => !o && setOpenDealId(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
          {openDeal ? (
            <>
              <DialogHeader>
                <DialogTitle>{openDeal.deal_ref} — {openDeal.title}</DialogTitle>
                <DialogDescription>
                  {text(openDeal.client_name)} · {STAGE_LABEL[openDeal.stage] ?? labelize(openDeal.stage)} · Attribution: {labelize(openDeal.attribution_status)}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-wrap gap-1 border-b border-border pb-2">
                {detailTabs.map(([key, label]) => (
                  <Button key={key} size="sm" variant={detailTab === key ? "default" : "ghost"} onClick={() => setDetailTab(key)}>
                    {label}
                  </Button>
                ))}
              </div>

              {detailTab === "overview" ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <StatCard label="Transaction value" value={formatKsh(Number(openDeal.transaction_value))} />
                    <StatCard label="Expected company fee" value={formatKsh(Number(openDeal.expected_company_fee))} />
                    <StatCard label="Agreed company fee" value={formatKsh(Number(openDeal.agreed_company_fee))} />
                    <StatCard label="Collected eligible revenue" value={formatKsh(eligibleCollected)} tone="success" />
                    <StatCard label="Invoiced" value={formatKsh(Number(openRevenue?.invoiced_kes ?? 0))} tone="info" />
                    <StatCard label="Outstanding" value={formatKsh(Number(openRevenue?.outstanding_kes ?? 0))} tone={Number(openRevenue?.outstanding_kes ?? 0) > 0 ? "warning" : "default"} />
                    <StatCard label="Revenue status" value={labelize(openRevenue?.verification_status ?? "expected")} />
                    <StatCard label="Firm-retained unallocated share" value={formatPct(Number(openDeal.unallocated_share ?? 0))} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Deal stage">
                      <div className="flex gap-2">
                        <select className={SELECT} value={openDeal.stage} onChange={(e) => saveDeal.mutate({ stage: e.target.value, completed_at: e.target.value === "completed" ? new Date().toISOString() : null })} disabled={!canManageDeals || !!openDeal.cancelled_at}>
                          {DEAL_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s] ?? labelize(s)}</option>)}
                        </select>
                      </div>
                    </Field>
                    <Field label="Cancel deal (audited)">
                      <div className="flex gap-2">
                        <Input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Cancellation reason" disabled={!canManageDeals || !!openDeal.cancelled_at} />
                        <Button variant="destructive" disabled={!canManageDeals || !!openDeal.cancelled_at || cancelDeal.isPending} onClick={() => cancelDeal.mutate()}>Cancel deal</Button>
                      </div>
                    </Field>
                  </div>
                  {openDeal.cancelled_at ? <p className="text-xs text-destructive">Cancelled {formatDateTime(openDeal.cancelled_at)} — {text(openDeal.cancellation_reason)}</p> : null}
                </div>
              ) : null}

              {detailTab === "client" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Deal title"><Input defaultValue={openDeal.title} onBlur={(e) => e.target.value.trim() && e.target.value !== openDeal.title && saveDeal.mutate({ title: e.target.value.trim() })} disabled={!canManageDeals} /></Field>
                  <Field label="Client name"><Input defaultValue={openDeal.client_name ?? ""} onBlur={(e) => e.target.value !== (openDeal.client_name ?? "") && saveDeal.mutate({ client_name: e.target.value.trim() || null })} disabled={!canManageDeals} /></Field>
                  <Field label="Property association">
                    <select className={SELECT} value={openDeal.property_id ?? ""} onChange={(e) => saveDeal.mutate({ property_id: e.target.value || null })} disabled={!canManageDeals}>
                      <option value="">None / not linked</option>
                      {ws.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Department"><Input defaultValue={openDeal.department ?? ""} onBlur={(e) => e.target.value !== (openDeal.department ?? "") && saveDeal.mutate({ department: e.target.value.trim() || null })} disabled={!canManageDeals} /></Field>
                  <Field label="Originating employee (permanent)" className="sm:col-span-2">
                    <p className="text-sm">{staffLabel(ws.profiles, openDeal.originator_id ?? openDeal.deal_lead)} — attached to this deal and its audit history.</p>
                  </Field>
                </div>
              ) : null}

              {detailTab === "attribution" ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      Approved allocations are immutable except through a controlled amendment that records the previous value, new value, reason, user and timestamp.
                    </p>
                    <div className="flex gap-1">
                      {canManageDeals && openDeal.attribution_status !== "approved" ? (
                        <Button size="sm" variant="outline" onClick={() => submitAttribution.mutate()} disabled={submitAttribution.isPending || !scheduleValidation?.valid}>Submit for approval</Button>
                      ) : null}
                      {canApprove && openDeal.attribution_status !== "approved" ? (
                        <Button size="sm" onClick={() => approveAttribution.mutate()} disabled={approveAttribution.isPending || !scheduleValidation?.valid}>Approve attribution</Button>
                      ) : null}
                      {canApprove && openDeal.attribution_status !== "approved" ? (
                        <Button size="sm" variant="ghost" onClick={() => rejectAttribution.mutate()}>Return for amendment</Button>
                      ) : null}
                    </div>
                  </div>

                  <DataTable columns={["Employee", "Role", "Share", "Eligible collected revenue", "Attributed revenue (targets)", "Rate / basis", "Preview commission", "Status", "Action"]}>
                    {openAttributions.map((a) => {
                      const comp = currentComp(a.user_id);
                      const attributed = calculateEmployeeAttribution(eligibleCollected, Number(a.share));
                      const commission = calculateEmployeeCommission(attributed, Number(comp?.commission_rate ?? 0), {
                        commissionBasis: comp?.commission_basis,
                        eligibleCollectedCompanyRevenue: eligibleCollected,
                      });
                      const locked = ["verified", "approved", "reversed", "void"].includes(a.status);
                      return (
                        <Row key={a.id}>
                          <Cell>{staffLabel(ws.profiles, a.user_id)}</Cell>
                          <Cell muted>{dealRoleLabel(a.role)}</Cell>
                          <Cell className="tabular-nums">{formatPct(Number(a.share))}</Cell>
                          <Cell className="tabular-nums">{formatKsh(eligibleCollected)}</Cell>
                          <Cell className="tabular-nums">{formatKsh(Number(a.attributed_revenue ?? attributed))}</Cell>
                          <Cell muted>
                            <p>{comp ? `${formatPct(Number(comp.commission_rate))} · ${comp.agreement_version}` : "No agreement"}</p>
                            {comp ? <p className="text-xs">{labelize(comp.commission_basis)}</p> : null}
                          </Cell>
                          <Cell className="tabular-nums">{formatKsh(commission)}</Cell>
                          <Cell><StatusBadge tone={statusTone(a.status)}>{labelize(a.status)}</StatusBadge>{a.amendment_reason ? <p className="mt-1 text-[11px] text-muted-foreground">Amended: {a.amendment_reason}</p> : null}</Cell>
                          <Cell>
                            <div className="flex flex-wrap gap-1">
                              {!locked && canManageDeals ? (
                                <Button size="sm" variant="ghost" onClick={() => removeAttribution.mutate(a)}><Trash2 className="size-3.5" /></Button>
                              ) : null}
                              {locked && can("attribution.manage") ? (
                                <Button size="sm" variant="outline" onClick={() => setAmending({ row: a, newUserId: a.user_id, newRole: a.role, newSharePercent: String(Number(a.share) * 100), reason: "" })}>Amend</Button>
                              ) : null}
                            </div>
                          </Cell>
                        </Row>
                      );
                    })}
                  </DataTable>

                  <p className={`text-xs ${scheduleValidation?.valid ? "text-muted-foreground" : "font-medium text-destructive"}`}>
                    Allocated: {formatPct(scheduleValidation?.totalShare ?? 0)} · Firm-retained unallocated: {formatPct(Number(openDeal.unallocated_share ?? 0))} required: {formatPct(1 - Number(openDeal.unallocated_share ?? 0))}
                    {scheduleValidation?.errors.length ? ` — ${scheduleValidation.errors.join(" ")}` : " — schedule totals are valid."}
                  </p>

                  {canManageDeals && openDeal.attribution_status !== "approved" ? (
                    <div className="rounded border border-border p-3">
                      <h4 className="mb-2 text-xs font-semibold">Add contributor to draft schedule</h4>
                      <div className="grid gap-2 sm:grid-cols-[2fr_2fr_1fr_auto]">
                        <select className={SELECT} value={attributionDraft.userId} onChange={(e) => setAttributionDraft({ ...attributionDraft, userId: e.target.value })}>
                          <option value="">Select employee</option>
                          {ws.profiles.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                        </select>
                        <select className={SELECT} value={attributionDraft.role} onChange={(e) => setAttributionDraft({ ...attributionDraft, role: e.target.value })}>
                          {DEAL_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label} (default {formatPct(r.defaultShare)})</option>)}
                        </select>
                        <Input type="number" min="0" max="100" step="0.01" value={attributionDraft.sharePercent} onChange={(e) => setAttributionDraft({ ...attributionDraft, sharePercent: e.target.value })} placeholder="Share %" />
                        <Button onClick={() => addAttribution.mutate()} disabled={addAttribution.isPending}><Plus className="size-4" /> Add</Button>
                      </div>
                    </div>
                  ) : null}

                  {canManageDeals && openDeal.attribution_status !== "approved" ? (
                    <div className="flex flex-wrap items-end gap-2 rounded border border-border p-3">
                      <Field label="Firm-retained unallocated share (%)" className="w-64">
                        <Input type="number" min="0" max="100" step="0.01" value={unallocatedPercent} onChange={(e) => setUnallocatedPercent(e.target.value)} />
                      </Field>
                      <Button variant="outline" size="sm" onClick={() => saveUnallocated.mutate()} disabled={saveUnallocated.isPending}>Save unallocated share</Button>
                      <p className="text-xs text-muted-foreground">Only management can explicitly record a firm-retained share; it is displayed separately from employee attributions.</p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {detailTab === "revenue" ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <StatCard label="Invoiced (KES)" value={formatKsh(Number(openRevenue?.invoiced_kes ?? 0))} tone="info" />
                    <StatCard label="Verified collected (KES)" value={formatKsh(eligibleCollected)} tone="success" />
                    <StatCard label="Outstanding (KES)" value={formatKsh(Number(openRevenue?.outstanding_kes ?? 0))} tone={Number(openRevenue?.outstanding_kes ?? 0) > 0 ? "warning" : "default"} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Invoices and receipts are recorded in <Link to="/app/admin/revenue-collections" className="text-primary underline" onClick={() => setOpenDealId(null)}>Revenue Collection</Link>. A completed deal is not treated as collected revenue until finance verifies the receipt.
                  </p>
                  <DataTable columns={["Invoice", "Issued", "Amount", "Status"]}>
                    {openInvoices.map((inv) => (
                      <Row key={inv.id}>
                        <Cell>{inv.invoice_number}</Cell>
                        <Cell muted>{formatDate(inv.issued_date)}</Cell>
                        <Cell className="tabular-nums">{formatKsh(Number(inv.reporting_amount_kes))}</Cell>
                        <Cell><StatusBadge tone={statusTone(inv.status)}>{labelize(inv.status)}</StatusBadge></Cell>
                      </Row>
                    ))}
                  </DataTable>
                  <DataTable columns={["Date", "Type", "Reference", "Amount (KES)", "Status"]}>
                    {openCollections.map((c) => (
                      <Row key={c.id}>
                        <Cell muted>{formatDate(c.received_date)}</Cell>
                        <Cell muted>{labelize(c.entry_type)}</Cell>
                        <Cell muted>{text(c.payment_reference)}</Cell>
                        <Cell className="tabular-nums">{formatKsh(Number(c.reporting_amount_kes))}</Cell>
                        <Cell><StatusBadge tone={statusTone(c.status)}>{labelize(c.status)}</StatusBadge></Cell>
                      </Row>
                    ))}
                  </DataTable>
                </div>
              ) : null}

              {detailTab === "commission" ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Commission ledger entries are generated per verified collection and approved attribution, using the basis and agreement rate applicable at collection. Associate Capital Analyst commission is calculated on the collected Murivest fee; attributed revenue is tracked for revenue targets only. Review approvals and payments in <Link to="/app/admin/commission" className="text-primary underline" onClick={() => setOpenDealId(null)}>Commission Management</Link>.
                  </p>
                  {openLedger.length === 0 ? <EmptyState message="No commission entries for this deal yet." hint="Approve the attribution schedule and verify an eligible collection." /> : (
                    <DataTable columns={["Employee", "Attributed revenue (targets)", "Commission base", "Basis", "Rate", "Commission", "Agreement", "Status"]}>
                      {openLedger.map((l) => (
                        <Row key={l.id}>
                          <Cell>{staffLabel(ws.profiles, l.user_id)}</Cell>
                          <Cell className="tabular-nums">{formatKsh(Number(l.reporting_attributed_revenue_kes))}</Cell>
                          <Cell className="tabular-nums">{formatKsh(Number(l.commission_base_kes ?? l.reporting_attributed_revenue_kes))}</Cell>
                          <Cell muted>{labelize(l.commission_basis ?? "attributed_collected_revenue")}</Cell>
                          <Cell>{formatPct(Number(l.commission_rate))}</Cell>
                          <Cell className="tabular-nums">{formatKsh(Number(l.reporting_commission_amount_kes))}</Cell>
                          <Cell muted>{l.agreement_version}</Cell>
                          <Cell><StatusBadge tone={statusTone(l.status)}>{labelize(l.status)}</StatusBadge></Cell>
                        </Row>
                      ))}
                    </DataTable>
                  )}
                </div>
              ) : null}

              {detailTab === "documents" ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">Document paths recorded on deal invoices and payment proofs. Use MURIVEST_MASTER / Company Files for document storage.</p>
                  {openInvoices.filter((i) => i.document_path).length === 0 && openCollections.filter((c) => c.proof_path).length === 0 ? (
                    <EmptyState message="No documents recorded for this deal yet." />
                  ) : (
                    <DataTable columns={["Document", "Type", "Reference", "Path"]}>
                      {openInvoices.filter((i) => i.document_path).map((i) => (
                        <Row key={i.id}><Cell>{i.invoice_number} invoice</Cell><Cell muted>Invoice</Cell><Cell muted>{i.invoice_number}</Cell><Cell muted>{i.document_path}</Cell></Row>
                      ))}
                      {openCollections.filter((c) => c.proof_path).map((c) => (
                        <Row key={c.id}><Cell>{c.payment_reference || "Payment proof"}</Cell><Cell muted>Proof of payment</Cell><Cell muted>{c.payment_reference}</Cell><Cell muted>{c.proof_path}</Cell></Row>
                      ))}
                    </DataTable>
                  )}
                </div>
              ) : null}

              {detailTab === "activity" ? (
                <div className="space-y-3">
                  {openAudits.length === 0 ? <EmptyState message="No audit entries for this deal yet." /> : (
                    <DataTable columns={["Timestamp", "Entity", "Action", "Reason", "Performed by"]}>
                      {openAudits.map((a) => (
                        <Row key={a.id}>
                          <Cell muted>{formatDateTime(a.created_at)}</Cell>
                          <Cell muted>{labelize(a.entity_type)}</Cell>
                          <Cell><StatusBadge tone={statusTone(a.action)}>{labelize(a.action)}</StatusBadge></Cell>
                          <Cell muted>{text(a.reason)}</Cell>
                          <Cell muted>{staffLabel(ws.profiles, a.performed_by)}</Cell>
                        </Row>
                      ))}
                    </DataTable>
                  )}
                </div>
              ) : null}

              <DialogFooter>
                <Button variant="outline" onClick={() => setOpenDealId(null)}>Close</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Amend attribution */}
      <Dialog open={!!amending} onOpenChange={(o) => !o && setAmending(null)}>
        <DialogContent className="sm:max-w-lg">
          {amending ? (
            <>
              <DialogHeader>
                <DialogTitle>Controlled attribution amendment</DialogTitle>
                <DialogDescription>
                  Previous: {staffLabel(ws.profiles, amending.row.user_id)} · {dealRoleLabel(amending.row.role)} · {formatPct(Number(amending.row.share))}. This action is logged with previous/new values and reason.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Employee">
                  <select className={SELECT} value={amending.newUserId} onChange={(e) => setAmending({ ...amending, newUserId: e.target.value })}>
                    {ws.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                  </select>
                </Field>
                <Field label="Role">
                  <select className={SELECT} value={amending.newRole} onChange={(e) => setAmending({ ...amending, newRole: e.target.value })}>
                    {DEAL_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                  </select>
                </Field>
                <Field label="New share (%)">
                  <Input type="number" step="0.01" min="0" max="100" value={amending.newSharePercent} onChange={(e) => setAmending({ ...amending, newSharePercent: e.target.value })} />
                </Field>
                <Field label="Reason *" className="sm:col-span-2">
                  <Textarea rows={3} value={amending.reason} onChange={(e) => setAmending({ ...amending, reason: e.target.value })} placeholder="Management-approved reason for the amendment" />
                </Field>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setAmending(null)}>Cancel</Button>
                <Button onClick={() => amendAttribution.mutate()} disabled={amendAttribution.isPending}>Apply amendment</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
