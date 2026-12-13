// src/components/training/DealVerification.tsx
// Murivest · Deal verification (admin)
//
// Full administration of submitted deals and their commission attributions:
//   · edit / update a deal (fee terms are recomputed with the same
//     calculateDealRevenue rules used when the deal was logged, and verified
//     attributions are re-valued against the new company revenue),
//   · approve a deal (stage -> completed),
//   · delete a deal (its attributions cascade away),
//   · add / edit / delete attributions, and verify or reverse them.
// Every write checks that a row was actually affected, so an RLS failure is
// reported instead of silently doing nothing.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { listStaff, newTables, staffName } from "@/lib/queries";
import { formatDateTime, friendlyError } from "@/lib/format";
import {
  calculateDealRevenue,
  DEAL_ROLES,
  dealRoleLabel,
  formatKsh,
  formatPct,
  REVENUE_SOURCES,
  type RevenueSource,
} from "@/lib/commission";
import { RANKS, rankByTitle } from "@/lib/trainingAcademy";
import { Field, Panel, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type DealRow = {
  id: string;
  deal_ref: string;
  title: string;
  client_name: string | null;
  revenue_source: RevenueSource;
  transaction_value: number;
  fee_basis: number;
  commission_rate: number;
  company_revenue: number;
  deal_lead: string | null;
  deal_lead_rank: number;
  stage: string;
  created_at: string;
};

type AttributionRow = {
  id: string;
  deal_id: string;
  user_id: string;
  role: string;
  share: number;
  attributed_revenue: number;
  status: string;
  verified_at: string | null;
  created_at: string;
};

const DEAL_STAGES = ["origination", "conversion", "negotiation", "closing", "completed"];
const SELECT_CLS = "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm";

function attributionStatusBadge(status: string) {
  if (status === "verified") return <StatusBadge tone="success">Verified</StatusBadge>;
  if (status === "reversed") return <StatusBadge tone="danger">Reversed</StatusBadge>;
  return <StatusBadge tone="warning">Pending</StatusBadge>;
}

type DealEditForm = {
  dealRef: string;
  title: string;
  clientName: string;
  revenueSource: RevenueSource;
  transactionValue: string;
  saleRatePercent: string;
  leasePayer: "owner" | "tenant";
  serviceCharge: string;
  manualFee: string;
  stage: string;
  dealLeadId: string;
};

export function DealVerificationQueue() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  // Deal verification is administrator-only (Managing Director); RLS
  // policies enforce the same boundary server-side.
  const canManage = can("training.admin");

  const [search, setSearch] = useState("");
  const [editingDeal, setEditingDeal] = useState<DealRow | null>(null);
  const [dealForm, setDealForm] = useState<DealEditForm | null>(null);
  const [deletingDeal, setDeletingDeal] = useState<DealRow | null>(null);
  const [attributionTarget, setAttributionTarget] = useState<{ deal: DealRow; row: AttributionRow | null } | null>(null);
  const [attributionForm, setAttributionForm] = useState({ userId: "", role: "", share: "" });
  const [deletingAttribution, setDeletingAttribution] = useState<{ deal: DealRow; row: AttributionRow } | null>(null);

  const dealsQ = useQuery({
    queryKey: ["deal-verification-deals"],
    enabled: canManage,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("deals")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as unknown as DealRow[];
    },
  });

  const attributionsQ = useQuery({
    queryKey: ["deal-verification-attributions"],
    enabled: canManage,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("deal_attributions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      return (data ?? []) as unknown as AttributionRow[];
    },
  });

  const staffQuery = useQuery({ queryKey: ["staff"], queryFn: listStaff, enabled: canManage });
  const people = (staffQuery.data ?? []).filter((person) => person.active);

  const deals = dealsQ.data ?? [];
  const attributions = attributionsQ.data ?? [];
  const dealById = new Map(deals.map((d) => [d.id, d]));
  const attributionsFor = (dealId: string) => attributions.filter((a) => a.deal_id === dealId);
  const pending = attributions.filter((a) => a.status === "pending");
  const verifiedRevenue = attributions
    .filter((a) => a.status === "verified")
    .reduce((sum, a) => sum + Number(a.attributed_revenue ?? 0), 0);

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ["deal-verification-deals"] });
    queryClient.invalidateQueries({ queryKey: ["deal-verification-attributions"] });
    queryClient.invalidateQueries({ queryKey: ["admin-deals"] });
    queryClient.invalidateQueries({ queryKey: ["deal-attributions", "pending"] });
    queryClient.invalidateQueries({ queryKey: ["training-leaderboard"] });
  }

  async function updateRow(
    table: "deals" | "deal_attributions",
    id: string,
    patch: Record<string, unknown>,
  ) {
    const { data, error } = await newTables
      .from(table)
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select("id");
    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error("No record was updated — deal verification is restricted to administrators (training.admin).");
    }
  }

  async function deleteRow(table: "deals" | "deal_attributions", id: string) {
    const { data, error } = await newTables.from(table).delete().eq("id", id).select("id");
    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error("No record was deleted — deal verification is restricted to administrators (training.admin).");
    }
  }

  // ── Attribution decisions ──────────────────────────────────────────
  const decideAttribution = useMutation({
    mutationFn: async ({ row, verdict }: { row: AttributionRow; verdict: "verified" | "reversed" }) => {
      const deal = dealById.get(row.deal_id);
      const patch: Record<string, unknown> =
        verdict === "verified"
          ? {
              status: "verified",
              attributed_revenue: Number(deal?.company_revenue ?? 0) * Number(row.share),
              verified_at: new Date().toISOString(),
            }
          : { status: "reversed", attributed_revenue: 0, verified_at: null };
      await updateRow("deal_attributions", row.id, patch);
    },
    onSuccess: (_data, vars) => {
      toast.success(
        vars.verdict === "verified"
          ? "Verified — revenue now counts on the leaderboard and toward ranks."
          : "Attribution reversed.",
      );
      invalidateAll();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to update the attribution.")),
  });

  // ── Deal lifecycle ─────────────────────────────────────────────────
  const approveDeal = useMutation({
    mutationFn: async (deal: DealRow) => {
      await updateRow("deals", deal.id, { stage: "completed" });
    },
    onSuccess: () => {
      toast.success("Deal approved (stage: completed).");
      invalidateAll();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to approve the deal.")),
  });

  const deleteDeal = useMutation({
    mutationFn: async (deal: DealRow) => {
      await deleteRow("deals", deal.id);
    },
    onSuccess: () => {
      toast.success("Deal deleted together with its attributions.");
      setDeletingDeal(null);
      invalidateAll();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to delete the deal.")),
  });

  const deleteAttribution = useMutation({
    mutationFn: async (row: AttributionRow) => {
      await deleteRow("deal_attributions", row.id);
    },
    onSuccess: () => {
      toast.success("Attribution deleted.");
      setDeletingAttribution(null);
      invalidateAll();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to delete the attribution.")),
  });

  // ── Edit deal ──────────────────────────────────────────────────────
  function openEditDeal(deal: DealRow) {
    const tx = Number(deal.transaction_value ?? 0);
    const feeBasis = Number(deal.fee_basis ?? 0);
    const isLease = deal.revenue_source === "lease";
    const leasePayer: "owner" | "tenant" = isLease && tx === 0 && feeBasis > 0 ? "tenant" : "owner";
    setDealForm({
      dealRef: deal.deal_ref,
      title: deal.title,
      clientName: deal.client_name ?? "",
      revenueSource: deal.revenue_source,
      transactionValue: tx > 0 ? String(tx) : "",
      saleRatePercent:
        deal.revenue_source === "property_sale"
          ? String(Math.round(Number(deal.commission_rate) * 10000) / 100)
          : "",
      leasePayer,
      serviceCharge: isLease && leasePayer === "owner" ? String(Math.max(0, tx - feeBasis)) : "",
      manualFee:
        deal.revenue_source === "other_buyer_service" || (isLease && leasePayer === "tenant")
          ? String(feeBasis)
          : "",
      stage: deal.stage,
      dealLeadId: deal.deal_lead ?? "",
    });
    setEditingDeal(deal);
  }

  const saveDealEdit = useMutation({
    mutationFn: async () => {
      if (!editingDeal || !dealForm) throw new Error("No deal selected.");
      if (!dealForm.dealRef.trim() || !dealForm.title.trim()) {
        throw new Error("Deal reference and title are required.");
      }
      if (!dealForm.dealLeadId) throw new Error("Select the deal lead.");
      const value = parseFloat(dealForm.transactionValue) || 0;
      const saleRateNum = (parseFloat(dealForm.saleRatePercent) || 0) / 100;
      const serviceChargeNum = parseFloat(dealForm.serviceCharge) || 0;
      const manualFeeNum = parseFloat(dealForm.manualFee) || 0;
      const revenue = calculateDealRevenue({
        source: dealForm.revenueSource,
        transactionValue: value,
        saleRate: saleRateNum,
        leasePayer: dealForm.leasePayer,
        serviceCharge: serviceChargeNum,
        manualFee: manualFeeNum,
      });
      if (revenue.rate <= 0 || revenue.feeBasis <= 0) {
        throw new Error("Complete the fee fields so Murivest's revenue can be calculated.");
      }
      const storedTransactionValue =
        dealForm.revenueSource === "property_sale" ||
        dealForm.revenueSource === "auction_buyer_representation" ||
        (dealForm.revenueSource === "lease" && dealForm.leasePayer === "owner")
          ? value
          : 0;
      const lead = people.find((p) => p.id === dealForm.dealLeadId);
      const leadRank = lead ? rankByTitle(lead.job_title) ?? RANKS[0]! : RANKS[0]!;

      await updateRow("deals", editingDeal.id, {
        deal_ref: dealForm.dealRef.trim(),
        title: dealForm.title.trim(),
        client_name: dealForm.clientName.trim() || null,
        revenue_source: dealForm.revenueSource,
        transaction_value: storedTransactionValue,
        fee_basis: revenue.feeBasis,
        commission_rate: revenue.rate,
        deal_lead: dealForm.dealLeadId,
        deal_lead_rank: leadRank.rank,
        stage: dealForm.stage,
      });

      // Re-value already-verified attributions against the new revenue.
      const verifiedRows = attributionsFor(editingDeal.id).filter((a) => a.status === "verified");
      for (const row of verifiedRows) {
        await updateRow("deal_attributions", row.id, {
          attributed_revenue: revenue.amount * Number(row.share),
        });
      }
    },
    onSuccess: () => {
      toast.success("Deal updated.");
      setEditingDeal(null);
      setDealForm(null);
      invalidateAll();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to update the deal.")),
  });

  // ── Add / edit attribution ─────────────────────────────────────────
  function openAttributionForm(deal: DealRow, row: AttributionRow | null) {
    setAttributionTarget({ deal, row });
    setAttributionForm(
      row
        ? { userId: row.user_id, role: row.role, share: String(row.share) }
        : { userId: "", role: "origination", share: "" },
    );
  }

  const saveAttribution = useMutation({
    mutationFn: async () => {
      if (!attributionTarget) throw new Error("No deal selected.");
      const { deal, row } = attributionTarget;
      const share = parseFloat(attributionForm.share);
      if (!attributionForm.userId) throw new Error("Select the contributor.");
      if (!attributionForm.role) throw new Error("Select the contribution role.");
      if (!Number.isFinite(share) || share <= 0 || share > 1) {
        throw new Error("Share must be a fraction between 0 and 1 (e.g. 0.25 = 25%).");
      }
      const otherShares = attributionsFor(deal.id)
        .filter((a) => a.id !== row?.id)
        .reduce((sum, a) => sum + Number(a.share), 0);
      if (otherShares + share > 1.0001) {
        throw new Error(
          `Total shares would exceed 100% (currently ${Math.round(otherShares * 100)}% allocated to other contributors).`,
        );
      }
      if (row) {
        const patch: Record<string, unknown> = {
          user_id: attributionForm.userId,
          role: attributionForm.role,
          share,
        };
        if (row.status === "verified") {
          patch["attributed_revenue"] = Number(deal.company_revenue) * share;
        }
        await updateRow("deal_attributions", row.id, patch);
      } else {
        const { error } = await newTables.from("deal_attributions").insert({
          deal_id: deal.id,
          user_id: attributionForm.userId,
          role: attributionForm.role,
          share,
          status: "pending",
          attributed_revenue: 0,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(attributionTarget?.row ? "Attribution updated." : "Attribution added (pending verification).");
      setAttributionTarget(null);
      invalidateAll();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save the attribution.")),
  });

  if (!canManage) return null;

  const searchNeedle = search.trim().toLowerCase();
  const visibleDeals = deals.filter(
    (d) =>
      !searchNeedle ||
      `${d.deal_ref} ${d.title} ${d.client_name ?? ""}`.toLowerCase().includes(searchNeedle),
  );
  const editRevenueHint = (() => {
    if (!dealForm) return null;
    const value = parseFloat(dealForm.transactionValue) || 0;
    const revenue = calculateDealRevenue({
      source: dealForm.revenueSource,
      transactionValue: value,
      saleRate: (parseFloat(dealForm.saleRatePercent) || 0) / 100,
      leasePayer: dealForm.leasePayer,
      serviceCharge: parseFloat(dealForm.serviceCharge) || 0,
      manualFee: parseFloat(dealForm.manualFee) || 0,
    });
    return revenue;
  })();

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Submitted deals" value={deals.length} tone="info" />
        <StatCard label="Attributions pending" value={pending.length} tone={pending.length ? "warning" : "default"} />
        <StatCard label="Attributions verified" value={attributions.filter((a) => a.status === "verified").length} tone="success" />
        <StatCard label="Verified attributed revenue" value={formatKsh(verifiedRevenue)} tone="success" />
      </div>

      {/* ── Pending queue ─────────────────────────────────────── */}
      <Panel
        title="Attributions awaiting verification"
        description="Verify only after confirming Murivest received the commissionable revenue. Verified revenue counts toward the leaderboard and ranks."
      >
        {attributionsQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading pending attributions…</p>
        ) : pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">No attributions are awaiting verification.</p>
        ) : (
          <div className="space-y-2">
            {pending.map((row) => {
              const deal = dealById.get(row.deal_id);
              return (
                <div key={row.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-3 text-sm">
                  <div className="min-w-52 flex-1">
                    <p className="font-medium">{deal?.deal_ref ?? row.deal_id.slice(0, 8)}</p>
                    <p className="text-xs text-muted-foreground">{deal?.title ?? "Deal details unavailable"}</p>
                  </div>
                  <div className="text-xs">
                    <p>{staffName(staffQuery.data, row.user_id)}</p>
                    <p className="text-muted-foreground">{dealRoleLabel(row.role)}</p>
                  </div>
                  <span className="font-mono text-xs">{Math.round(Number(row.share) * 100)}%</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatKsh(Number(deal?.company_revenue ?? 0) * Number(row.share))}
                  </span>
                  <span className="ml-auto flex gap-2">
                    <Button size="sm" variant="outline" disabled={decideAttribution.isPending} onClick={() => decideAttribution.mutate({ row, verdict: "verified" })}>
                      <BadgeCheck className="h-3.5 w-3.5" /> Verify
                    </Button>
                    <Button size="sm" variant="ghost" disabled={decideAttribution.isPending} onClick={() => decideAttribution.mutate({ row, verdict: "reversed" })}>
                      Reverse
                    </Button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* ── All deals ─────────────────────────────────────────── */}
      <Panel
        title="All submitted deals"
        description="Edit a deal's fee terms, approve it, add or correct attributions, or delete it. Deleting a deal also removes its attributions and any verified revenue credit."
        actions={
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ref, title or client…"
            className="w-56"
          />
        }
      >
        {dealsQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading submitted deals…</p>
        ) : dealsQ.isError ? (
          <p className="text-sm text-destructive">
            Unable to load submitted deals: {friendlyError(dealsQ.error, "Please try again.")}
          </p>
        ) : visibleDeals.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {deals.length === 0
              ? "No deals have been submitted yet. Log one from Finance & Commissions → Revenue & attribution."
              : "No deals match your search."}
          </p>
        ) : (
          <div className="space-y-4">
            {visibleDeals.map((deal) => {
              const sourceLabel =
                REVENUE_SOURCES.find((s) => s.key === deal.revenue_source)?.label ?? deal.revenue_source;
              const lead = deal.deal_lead ? staffQuery.data?.find((p) => p.id === deal.deal_lead) : undefined;
              const rows = attributionsFor(deal.id);
              return (
                <div key={deal.id} className="rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {deal.deal_ref} — {deal.title}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {deal.client_name || "Client not recorded"} · {sourceLabel} · Lead:{" "}
                        {lead ? staffName(staffQuery.data, lead.id) : "Unassigned"} · {formatDateTime(deal.created_at)}
                      </p>
                    </div>
                    <StatusBadge tone={deal.stage === "completed" ? "success" : "info"}>
                      {deal.stage === "completed" ? "Approved (completed)" : deal.stage.replace(/_/g, " ")}
                    </StatusBadge>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                    <p>
                      Murivest revenue:{" "}
                      <span className="font-mono font-medium">{formatKsh(Number(deal.company_revenue))}</span>
                    </p>
                    <p className="text-muted-foreground">
                      Fee basis: {formatKsh(Number(deal.fee_basis))} · Rate: {formatPct(Number(deal.commission_rate))}
                    </p>
                    {Number(deal.transaction_value) > 0 ? (
                      <p className="text-muted-foreground">
                        Transaction value: {formatKsh(Number(deal.transaction_value))}
                      </p>
                    ) : null}
                  </div>

                  {/* Attributions */}
                  {rows.length === 0 ? (
                    <p className="mt-3 text-xs text-muted-foreground">No attributions recorded for this deal yet.</p>
                  ) : (
                    <ul className="mt-3 space-y-1.5">
                      {rows.map((row) => (
                        <li
                          key={row.id}
                          className="flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2 text-xs"
                        >
                          <span className="font-medium">{staffName(staffQuery.data, row.user_id)}</span>
                          <span className="text-muted-foreground">{dealRoleLabel(row.role)}</span>
                          <span className="font-mono">{Math.round(Number(row.share) * 100)}%</span>
                          <span className="font-mono text-muted-foreground">
                            {formatKsh(
                              row.status === "verified"
                                ? Number(row.attributed_revenue)
                                : Number(deal.company_revenue) * Number(row.share),
                            )}
                          </span>
                          {attributionStatusBadge(row.status)}
                          <span className="ml-auto flex gap-1">
                            {row.status === "pending" ? (
                              <Button size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={decideAttribution.isPending} onClick={() => decideAttribution.mutate({ row, verdict: "verified" })}>
                                <BadgeCheck className="h-3 w-3" /> Verify
                              </Button>
                            ) : null}
                            {row.status === "verified" ? (
                              <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" disabled={decideAttribution.isPending} onClick={() => decideAttribution.mutate({ row, verdict: "reversed" })}>
                                Reverse
                              </Button>
                            ) : null}
                            <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => openAttributionForm(deal, row)}>
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>
                            <Button size="sm" variant="ghost" className="h-6 px-2 text-xs text-destructive hover:text-destructive" onClick={() => setDeletingAttribution({ deal, row })}>
                              <Trash2 className="h-3 w-3" /> Delete
                            </Button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => openEditDeal(deal)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit deal
                    </Button>
                    {deal.stage !== "completed" ? (
                      <Button size="sm" disabled={approveDeal.isPending} onClick={() => approveDeal.mutate(deal)}>
                        <BadgeCheck className="h-3.5 w-3.5" /> Approve deal
                      </Button>
                    ) : null}
                    <Button size="sm" variant="outline" onClick={() => openAttributionForm(deal, null)}>
                      <Plus className="h-3.5 w-3.5" /> Add attribution
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => setDeletingDeal(deal)}>
                      <Trash2 className="h-3.5 w-3.5" /> Delete deal
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* ── Edit deal dialog ──────────────────────────────────── */}
      <Dialog open={!!editingDeal} onOpenChange={(o) => !o && (setEditingDeal(null), setDealForm(null))}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit deal {editingDeal?.deal_ref}</DialogTitle>
            <DialogDescription>
              Update the deal and its fee terms. Verified attributions are re-valued automatically against the new company revenue.
            </DialogDescription>
          </DialogHeader>
          {dealForm ? (
            <div className="grid gap-4 p-1 sm:grid-cols-2">
              <Field label="Deal reference *">
                <Input value={dealForm.dealRef} onChange={(e) => setDealForm((f) => (f ? { ...f, dealRef: e.target.value } : f))} />
              </Field>
              <Field label="Title *">
                <Input value={dealForm.title} onChange={(e) => setDealForm((f) => (f ? { ...f, title: e.target.value } : f))} />
              </Field>
              <Field label="Client">
                <Input value={dealForm.clientName} onChange={(e) => setDealForm((f) => (f ? { ...f, clientName: e.target.value } : f))} placeholder="Vendor / buyer name" />
              </Field>
              <Field label="Revenue source">
                <select className={SELECT_CLS} value={dealForm.revenueSource} onChange={(e) => setDealForm((f) => (f ? { ...f, revenueSource: e.target.value as RevenueSource } : f))}>
                  {REVENUE_SOURCES.map((s) => (
                    <option key={s.key} value={s.key}>{s.label}</option>
                  ))}
                </select>
              </Field>
              {(dealForm.revenueSource === "property_sale" ||
                dealForm.revenueSource === "auction_buyer_representation" ||
                (dealForm.revenueSource === "lease" && dealForm.leasePayer === "owner")) && (
                <Field label={dealForm.revenueSource === "lease" ? "Monthly rent (KSh)" : "Transaction value (KSh)"}>
                  <Input type="number" min="0" value={dealForm.transactionValue} onChange={(e) => setDealForm((f) => (f ? { ...f, transactionValue: e.target.value } : f))} />
                </Field>
              )}
              {dealForm.revenueSource === "property_sale" ? (
                <Field label="Property-sale fee agreed for this owner (%)">
                  <Input type="number" step="0.01" min="0" value={dealForm.saleRatePercent} onChange={(e) => setDealForm((f) => (f ? { ...f, saleRatePercent: e.target.value } : f))} />
                </Field>
              ) : null}
              {dealForm.revenueSource === "lease" ? (
                <>
                  <Field label="Fee paid by">
                    <select className={SELECT_CLS} value={dealForm.leasePayer} onChange={(e) => setDealForm((f) => (f ? { ...f, leasePayer: e.target.value as "owner" | "tenant" } : f))}>
                      <option value="owner">Owner — one month&apos;s rent less service charge</option>
                      <option value="tenant">Tenant — agreed representation fee</option>
                    </select>
                  </Field>
                  {dealForm.leasePayer === "owner" ? (
                    <Field label="Included service charge (KSh)">
                      <Input type="number" min="0" value={dealForm.serviceCharge} onChange={(e) => setDealForm((f) => (f ? { ...f, serviceCharge: e.target.value } : f))} />
                    </Field>
                  ) : (
                    <Field label="Agreed tenant representation fee (KSh)">
                      <Input type="number" min="0" value={dealForm.manualFee} onChange={(e) => setDealForm((f) => (f ? { ...f, manualFee: e.target.value } : f))} />
                    </Field>
                  )}
                </>
              ) : null}
              {dealForm.revenueSource === "other_buyer_service" ? (
                <Field label="Agreed service fee (KSh)">
                  <Input type="number" min="0" value={dealForm.manualFee} onChange={(e) => setDealForm((f) => (f ? { ...f, manualFee: e.target.value } : f))} />
                </Field>
              ) : null}
              <Field label="Deal lead *">
                <select className={SELECT_CLS} value={dealForm.dealLeadId} onChange={(e) => setDealForm((f) => (f ? { ...f, dealLeadId: e.target.value } : f))}>
                  <option value="">Select analyst…</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>{p.full_name} — {p.job_title}</option>
                  ))}
                </select>
              </Field>
              <Field label="Stage">
                <select className={SELECT_CLS} value={dealForm.stage} onChange={(e) => setDealForm((f) => (f ? { ...f, stage: e.target.value } : f))}>
                  {DEAL_STAGES.map((s) => (
                    <option key={s} value={s}>{s === "completed" ? "completed (approved)" : s}</option>
                  ))}
                </select>
              </Field>
              <p className="text-sm sm:col-span-2">
                <span className="text-muted-foreground">Murivest receives: </span>
                <span className="font-mono font-semibold">{formatKsh(editRevenueHint?.amount ?? 0)}</span>
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setEditingDeal(null); setDealForm(null); }}>Cancel</Button>
            <Button onClick={() => saveDealEdit.mutate()} disabled={saveDealEdit.isPending}>
              {saveDealEdit.isPending ? "Saving…" : "Save deal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Add / edit attribution dialog ─────────────────────── */}
      <Dialog open={!!attributionTarget} onOpenChange={(o) => !o && setAttributionTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {attributionTarget?.row ? "Edit attribution" : "Add attribution"}
              {attributionTarget ? ` — ${attributionTarget.deal.deal_ref}` : ""}
            </DialogTitle>
            <DialogDescription>
              Allocate a share of this deal&apos;s company revenue to a contributor. New attributions start as pending verification.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 p-1">
            <Field label="Contributor *">
              <select className={SELECT_CLS} value={attributionForm.userId} onChange={(e) => setAttributionForm((f) => ({ ...f, userId: e.target.value }))}>
                <option value="">Select analyst…</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>{p.full_name} — {p.job_title}</option>
                ))}
              </select>
            </Field>
            <Field label="Contribution role *">
              <select className={SELECT_CLS} value={attributionForm.role} onChange={(e) => setAttributionForm((f) => ({ ...f, role: e.target.value }))}>
                {DEAL_ROLES.map((r) => (
                  <option key={r.key} value={r.key}>{r.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Share * (fraction, e.g. 0.25 = 25%)">
              <Input type="number" step="0.01" min="0" max="1" value={attributionForm.share} onChange={(e) => setAttributionForm((f) => ({ ...f, share: e.target.value }))} />
            </Field>
            {attributionTarget ? (
              <p className="text-xs text-muted-foreground">
                Currently allocated on this deal:{" "}
                {Math.round(
                  attributionsFor(attributionTarget.deal.id)
                    .filter((a) => a.id !== attributionTarget.row?.id)
                    .reduce((sum, a) => sum + Number(a.share), 0) * 100,
                )}
                % to other contributors.
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAttributionTarget(null)}>Cancel</Button>
            <Button onClick={() => saveAttribution.mutate()} disabled={saveAttribution.isPending}>
              {saveAttribution.isPending ? "Saving…" : attributionTarget?.row ? "Save attribution" : "Add attribution"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Confirm delete deal ───────────────────────────────── */}
      <Dialog open={!!deletingDeal} onOpenChange={(o) => !o && setDeletingDeal(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this deal?</DialogTitle>
            <DialogDescription>
              {deletingDeal ? (
                <>
                  <span className="font-medium text-foreground">
                    {deletingDeal.deal_ref} — {deletingDeal.title}
                  </span>{" "}
                  and all of its attributions will be permanently deleted, including any verified
                  revenue credit on the leaderboard. This cannot be undone.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingDeal(null)}>Cancel</Button>
            <Button variant="destructive" disabled={deleteDeal.isPending} onClick={() => deletingDeal && deleteDeal.mutate(deletingDeal)}>
              {deleteDeal.isPending ? "Deleting…" : "Delete deal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Confirm delete attribution ────────────────────────── */}
      <Dialog open={!!deletingAttribution} onOpenChange={(o) => !o && setDeletingAttribution(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this attribution?</DialogTitle>
            <DialogDescription>
              {deletingAttribution ? (
                <>
                  The <span className="font-medium text-foreground">{dealRoleLabel(deletingAttribution.row.role)}</span>{" "}
                  share ({Math.round(Number(deletingAttribution.row.share) * 100)}%) for{" "}
                  {staffName(staffQuery.data, deletingAttribution.row.user_id)} on{" "}
                  {deletingAttribution.deal.deal_ref} will be permanently removed
                  {deletingAttribution.row.status === "verified" ? ", including its verified revenue credit" : ""}.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingAttribution(null)}>Cancel</Button>
            <Button variant="destructive" disabled={deleteAttribution.isPending} onClick={() => deletingAttribution && deleteAttribution.mutate(deletingAttribution.row)}>
              {deleteAttribution.isPending ? "Deleting…" : "Delete attribution"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
