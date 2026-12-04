// src/components/training/RevenueAdmin.tsx
// Murivest Training Academy · Deal origination, attribution and verification (admin)
//
// This is the bridge between the field and the leaderboard:
//   1. An analyst logs a new lead → ORIGINATION (tagged to them).
//   2. On escalation the junior/senior analyst leading the deal takes up
//      CONVERSION and CLOSING.
//   3. Management records the revenue source and its client-facing fee, then
//      allocates shares of Murivest's revenue to each contributor's role.
//   4. Verification flips attributions to "verified"; only then does revenue
//      count on the leaderboard and toward rank advancement.
//
// Requires the 2026-12-04 migration (deals, deal_attributions, RLS) and a role
// on profiles (admin/manager/principal) to verify attributions.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { listStaff, newTables, staffName } from "@/lib/queries";
import { formatDateTime, friendlyError } from "@/lib/format";
import { useAuth } from "@/lib/auth";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface AttributionDraft {
  userId: string;
  role: string;
  share: number;
}

interface PendingAttributionRow {
  id: string;
  deal_id: string;
  user_id: string;
  role: string;
  share: number;
  status: string;
  deals: { deal_ref: string; title: string; company_revenue: number } | null;
}

interface AdminDealRow {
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
  stage: string;
  created_at: string;
}

function errorMessage(error: unknown): string | undefined {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return undefined;
}

export function RevenueAdmin() {
  const { can } = useAuth();
  const isAdmin = typeof can === "function" ? can("training.manage") : false;
  const queryClient = useQueryClient();

  const staffQuery = useQuery({ queryKey: ["staff"], queryFn: listStaff });
  const people = (staffQuery.data ?? []).filter((person) => person.active);

  // ── Deal form ────────────────────────────────────────────────────
  const [dealRef, setDealRef] = useState("");
  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [transactionValue, setTransactionValue] = useState("");
  const [dealLeadId, setDealLeadId] = useState("");
  const [revenueSource, setRevenueSource] = useState<RevenueSource>("property_sale");
  const [saleRate, setSaleRate] = useState("");
  const [leasePayer, setLeasePayer] = useState<"owner" | "tenant">("owner");
  const [serviceCharge, setServiceCharge] = useState("");
  const [manualFee, setManualFee] = useState("");
  const [stage, setStage] = useState("origination");
  const [attributions, setAttributions] = useState<AttributionDraft[]>([]);

  const lead = people.find((person) => person.id === dealLeadId);
  const leadRank = lead ? rankByTitle(lead.job_title) ?? RANKS[0]! : RANKS[0]!;
  const value = parseFloat(transactionValue) || 0;
  const saleRateNum = (parseFloat(saleRate) || 0) / 100;
  const serviceChargeNum = parseFloat(serviceCharge) || 0;
  const manualFeeNum = parseFloat(manualFee) || 0;
  const revenue = calculateDealRevenue({
    source: revenueSource,
    transactionValue: value,
    saleRate: saleRateNum,
    leasePayer,
    serviceCharge: serviceChargeNum,
    manualFee: manualFeeNum,
  });
  const { feeBasis, rate: rateNum, amount: gross } = revenue;
  const shareSum = attributions.reduce((s, a) => s + (Number(a.share) || 0), 0);
  const valueRequired = revenueSource === "property_sale" || revenueSource === "auction_buyer_representation";
  const manualFeeRequired =
    revenueSource === "other_buyer_service" || (revenueSource === "lease" && leasePayer === "tenant");
  const invalidLeaseServiceCharge =
    revenueSource === "lease" &&
    leasePayer === "owner" &&
    (serviceChargeNum < 0 || serviceChargeNum > value);
  const missingFeeInput =
    (valueRequired && value <= 0) ||
    (revenueSource === "lease" && leasePayer === "owner" && (value <= 0 || invalidLeaseServiceCharge)) ||
    (manualFeeRequired && manualFeeNum <= 0) ||
    (revenueSource === "property_sale" && saleRateNum <= 0);
  const storedTransactionValue =
    revenueSource === "property_sale" ||
    revenueSource === "auction_buyer_representation" ||
    (revenueSource === "lease" && leasePayer === "owner")
      ? value
      : 0;
  const canLogDeal =
    !!dealRef.trim() &&
    !!title.trim() &&
    !!dealLeadId &&
    !missingFeeInput &&
    rateNum > 0 &&
    shareSum <= 1;

  const addAttribution = () => {
    const firstRole = DEAL_ROLES[attributions.length % DEAL_ROLES.length];
    if (!firstRole) {
      toast.error("No attribution roles are configured.");
      return;
    }

    setAttributions((rows) => [
      ...rows,
      { userId: "", role: firstRole.key, share: firstRole.defaultShare },
    ]);
  };

  const createDeal = useMutation({
    mutationFn: async () => {
      const { data: deal, error } = await newTables
        .from("deals")
        .insert({
          deal_ref: dealRef.trim(),
          title: title.trim(),
          client_name: clientName.trim() || null,
          transaction_value: storedTransactionValue,
          revenue_source: revenueSource,
          fee_basis: feeBasis,
          deal_lead: dealLeadId || null,
          deal_lead_rank: leadRank.rank,
          commission_rate: rateNum,
          stage,
        })
        .select("id")
        .single();
      if (error) throw error;
      const rows = attributions.filter((a) => a.userId && a.share > 0);
      if (rows.length) {
        const { error: aErr } = await newTables.from("deal_attributions").insert(
          rows.map((a) => ({
            deal_id: deal.id,
            user_id: a.userId,
            role: a.role,
            share: a.share,
          })),
        );
        if (aErr) throw aErr;
      }
    },
    onSuccess: () => {
      toast.success("Deal logged. Attributions are pending verification.");
      setDealRef("");
      setTitle("");
      setClientName("");
      setTransactionValue("");
      setDealLeadId("");
      setRevenueSource("property_sale");
      setSaleRate("");
      setLeasePayer("owner");
      setServiceCharge("");
      setManualFee("");
      setStage("origination");
      setAttributions([]);
      queryClient.invalidateQueries({ queryKey: ["admin-deals"] });
      queryClient.invalidateQueries({ queryKey: ["deal-attributions", "pending"] });
      queryClient.invalidateQueries({ queryKey: ["training-leaderboard"] });
    },
    onError: (e) => {
      queryClient.invalidateQueries({ queryKey: ["admin-deals"] });
      queryClient.invalidateQueries({ queryKey: ["deal-attributions", "pending"] });
      const detail = errorMessage(e);
      toast.error(
        friendlyError(e, detail ? `Unable to log the deal: ${detail}` : "Unable to log the deal."),
      );
    },
  });

  if (!isAdmin) return null;

  return (
    <div className="space-y-4">
      {/* ── Log a deal ─────────────────────────────────────────── */}
      <div className="rounded-xl border border-border p-4">
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Log a deal and its attribution</h3>
          <span className="text-[11px] text-muted-foreground">Attributions enter the queue as pending</span>
        </div>
        <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
          The analyst who logged the lead holds <strong>origination</strong>. On escalation the
          junior or senior analyst leading the deal takes up conversion and closing. Select the
          revenue source to apply its fee terms; employee shares are allocated from what Murivest earns.
        </p>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Deal reference</span>
            <Input value={dealRef} onChange={(e) => setDealRef(e.target.value)} placeholder="MV-2026-001" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Title</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Uchumi House — CBD disposal" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Client</span>
            <Input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Vendor / buyer name" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Revenue source</span>
            <select
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={revenueSource}
              onChange={(e) => setRevenueSource(e.target.value as RevenueSource)}
            >
              {REVENUE_SOURCES.map((source) => (
                <option key={source.key} value={source.key}>
                  {source.label}
                </option>
              ))}
            </select>
          </label>
          {(valueRequired || (revenueSource === "lease" && leasePayer === "owner")) && (
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">
                {revenueSource === "lease" ? "Monthly rent (KSh)" : "Transaction value (KSh)"}
              </span>
              <Input
                type="number"
                min="0"
                value={transactionValue}
                onChange={(e) => setTransactionValue(e.target.value)}
                placeholder={revenueSource === "lease" ? "250000" : "450000000"}
              />
            </label>
          )}
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Deal lead</span>
            <select
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={dealLeadId}
              disabled={staffQuery.isLoading || people.length === 0}
              onChange={(e) => {
                setDealLeadId(e.target.value);
              }}
            >
              <option value="">
                {staffQuery.isLoading
                  ? "Loading analysts…"
                  : people.length
                    ? "Select analyst…"
                    : "No active staff found"}
              </option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name} — {person.job_title}
                </option>
              ))}
            </select>
            {staffQuery.isError && (
              <p className="text-destructive">
                Unable to load analysts: {errorMessage(staffQuery.error) ?? "Check staff profile access."}
              </p>
            )}
            {!staffQuery.isLoading && !staffQuery.isError && people.length === 0 && (
              <p className="text-muted-foreground">Activate a staff profile before logging a deal.</p>
            )}
          </label>
          {revenueSource === "property_sale" && (
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Property-sale fee agreed for this owner (%)</span>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={saleRate}
                onChange={(e) => setSaleRate(e.target.value)}
                placeholder="Set for this property and owner"
              />
            </label>
          )}
          {revenueSource === "lease" && (
            <>
              <label className="space-y-1 text-xs">
                <span className="text-muted-foreground">Fee paid by</span>
                <select
                  className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
                  value={leasePayer}
                  onChange={(e) => setLeasePayer(e.target.value as "owner" | "tenant")}
                >
                  <option value="owner">Owner — one month&apos;s rent less service charge</option>
                  <option value="tenant">Tenant — agreed representation fee</option>
                </select>
              </label>
              {leasePayer === "owner" ? (
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">Included service charge (KSh)</span>
                  <Input
                    type="number"
                    min="0"
                    value={serviceCharge}
                    onChange={(e) => setServiceCharge(e.target.value)}
                    placeholder="0"
                  />
                </label>
              ) : (
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">Agreed tenant representation fee (KSh)</span>
                  <Input
                    type="number"
                    min="0"
                    value={manualFee}
                    onChange={(e) => setManualFee(e.target.value)}
                    placeholder="Enter agreed fee"
                  />
                </label>
              )}
            </>
          )}
          {revenueSource === "other_buyer_service" && (
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Agreed service fee (KSh)</span>
              <Input
                type="number"
                min="0"
                value={manualFee}
                onChange={(e) => setManualFee(e.target.value)}
                placeholder="Enter agreed fee"
              />
            </label>
          )}
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Stage</span>
            <select
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={stage}
              onChange={(e) => setStage(e.target.value)}
            >
              {["origination", "conversion", "negotiation", "closing", "completed"].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <div className="space-y-1 text-xs sm:col-span-2">
            <span className="text-muted-foreground">Murivest receives</span>
            <p className="font-mono text-sm font-semibold">{formatKsh(gross)}</p>
            {revenueSource === "auction_buyer_representation" && (
              <p className="text-muted-foreground">2% of transaction value</p>
            )}
            {invalidLeaseServiceCharge && (
              <p className="text-destructive">Enter a service charge between zero and the monthly rent.</p>
            )}
          </div>
        </div>

        {/* Attributions */}
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold">Commission allocation record</h4>
            <Button type="button" size="sm" variant="outline" onClick={addAttribution}>
              <Plus className="h-3.5 w-3.5" /> Add contributor
            </Button>
          </div>
          {attributions.map((a, i) => (
            <div key={i} className="grid items-end gap-2 sm:grid-cols-[2fr_2fr_1fr_auto]">
              <select
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
                value={a.userId}
                onChange={(e) =>
                  setAttributions((rows) => rows.map((r, j) => (j === i ? { ...r, userId: e.target.value } : r)))
                }
              >
                <option value="">Select analyst…</option>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.full_name}
                  </option>
                ))}
              </select>
              <select
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
                value={a.role}
                onChange={(e) =>
                  setAttributions((rows) => rows.map((r, j) => (j === i ? { ...r, role: e.target.value } : r)))
                }
              >
                {DEAL_ROLES.map((role) => (
                  <option key={role.key} value={role.key}>
                    {role.label}
                  </option>
                ))}
              </select>
              <Input
                type="number"
                step="0.01"
                min="0"
                max="1"
                value={a.share}
                onChange={(e) =>
                  setAttributions((rows) =>
                    rows.map((r, j) => (j === i ? { ...r, share: parseFloat(e.target.value) || 0 } : r)),
                  )
                }
              />
              <div className="flex items-center gap-2 pb-1">
                <span className="font-mono text-xs text-muted-foreground">{formatKsh(gross * a.share)}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setAttributions((rows) => rows.filter((_, j) => j !== i))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
          {attributions.length > 0 && (
            <p className={`text-xs ${shareSum > 1 ? "font-medium text-destructive" : "text-muted-foreground"}`}>
              Total share: {Math.round(shareSum * 100)}% {shareSum > 1 && "— exceeds 100%, reduce a share."}
            </p>
          )}
        </div>

        <Button
          className="mt-4"
          size="sm"
          disabled={!canLogDeal || createDeal.isPending}
          onClick={() => createDeal.mutate()}
        >
          {createDeal.isPending ? "Logging…" : "Log deal (attributions pending)"}
        </Button>
        {!canLogDeal && (
          <p className="mt-2 text-xs text-muted-foreground">
            Enter a deal reference and title, select an analyst, complete the fee fields, and keep
            attribution shares at or below 100%.
          </p>
        )}
      </div>

    </div>
  );
}

export function DealVerificationQueue() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const canManage = can("training.manage");

  const dealsQ = useQuery({
    queryKey: ["admin-deals"],
    enabled: canManage,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("deals")
        .select(
          "id, deal_ref, title, client_name, revenue_source, transaction_value, fee_basis, commission_rate, company_revenue, deal_lead, stage, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as unknown as AdminDealRow[];
    },
  });
  const pendingQ = useQuery({
    queryKey: ["deal-attributions", "pending"],
    enabled: canManage,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("deal_attributions")
        .select("id, deal_id, user_id, role, share, status, deals(deal_ref, title, company_revenue)")
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as unknown as PendingAttributionRow[];
    },
  });
  const staffQuery = useQuery({ queryKey: ["staff"], queryFn: listStaff, enabled: canManage });

  const decide = useMutation({
    mutationFn: async ({
      row,
      verdict,
    }: {
      row: PendingAttributionRow;
      verdict: "verified" | "reversed";
    }) => {
      const grossRev = Number(row.deals?.company_revenue ?? 0);
      const patch: Record<string, unknown> = { status: verdict };
      if (verdict === "verified") {
        patch["attributed_revenue"] = grossRev * Number(row.share);
        patch["verified_at"] = new Date().toISOString();
      }
      const { error } = await newTables.from("deal_attributions").update(patch).eq("id", row.id);
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      toast.success(
        vars.verdict === "verified"
          ? "Verified — revenue now counts on the leaderboard and toward ranks."
          : "Attribution reversed.",
      );
      queryClient.invalidateQueries({ queryKey: ["deal-attributions", "pending"] });
      queryClient.invalidateQueries({ queryKey: ["training-leaderboard"] });
    },
    onError: (error) =>
      toast.error(friendlyError(error, "Unable to update the attribution.")),
  });

  if (!canManage) return null;

  const pendingRows = pendingQ.data ?? [];
  const deals = dealsQ.data ?? [];

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border p-4">
        <h3 className="text-sm font-semibold">All submitted deals</h3>
        <p className="mb-3 text-xs text-muted-foreground">
          Recent submissions across every revenue source, including deals without an attribution record.
        </p>
        {dealsQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading submitted deals…</p>
        ) : dealsQ.isError ? (
          <p className="text-sm text-destructive">
            Unable to load submitted deals: {friendlyError(dealsQ.error, "Please try again.")}
          </p>
        ) : deals.length === 0 ? (
          <p className="text-sm text-muted-foreground">No deals have been submitted yet.</p>
        ) : (
          <div className="space-y-2">
            {deals.map((deal) => {
              const revenueSource =
                REVENUE_SOURCES.find((source) => source.key === deal.revenue_source)?.label ??
                deal.revenue_source;
              const lead = deal.deal_lead
                ? staffQuery.data?.find((person) => person.id === deal.deal_lead)
                : undefined;
              return (
                <div
                  key={deal.id}
                  className="grid gap-3 rounded-lg border border-border p-3 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)]"
                >
                  <div>
                    <p className="font-medium">{deal.deal_ref} — {deal.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {deal.client_name || "Client not recorded"} · {revenueSource}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Lead: {lead ? staffName(staffQuery.data, lead.id) : deal.deal_lead?.slice(0, 8) ?? "Unassigned"}
                    </p>
                  </div>
                  <div className="text-xs">
                    <p>Murivest revenue: <span className="font-mono font-medium">{formatKsh(Number(deal.company_revenue))}</span></p>
                    <p className="text-muted-foreground">
                      Fee basis: {formatKsh(Number(deal.fee_basis))} · Rate: {formatPct(Number(deal.commission_rate))}
                    </p>
                    {Number(deal.transaction_value) > 0 && (
                      <p className="text-muted-foreground">
                        Transaction value: {formatKsh(Number(deal.transaction_value))}
                      </p>
                    )}
                  </div>
                  <div className="text-xs sm:text-right">
                    <p className="capitalize">{deal.stage.replace(/_/g, " ")}</p>
                    <p className="text-muted-foreground">{formatDateTime(deal.created_at)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border p-4">
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Attributions awaiting verification</h3>
          <span className="text-xs text-muted-foreground">Verification approves employee revenue credit</span>
        </div>
        {pendingQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading pending attributions…</p>
        ) : pendingQ.isError ? (
          <p className="text-sm text-destructive">
            Unable to load pending attributions: {friendlyError(pendingQ.error, "Please try again.")}
          </p>
        ) : pendingRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No attributions are awaiting verification.</p>
        ) : (
          <div className="space-y-3">
            {pendingRows.map((row) => {
              const contributor = staffQuery.data?.find((person) => person.id === row.user_id);
              return (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-3 text-sm"
                >
                  <div className="min-w-52 flex-1">
                    <p className="font-medium">{row.deals?.deal_ref ?? row.deal_id.slice(0, 8)}</p>
                    <p className="text-xs text-muted-foreground">{row.deals?.title ?? "Deal details unavailable"}</p>
                  </div>
                  <div className="text-xs">
                    <p>{contributor ? staffName(staffQuery.data, row.user_id) : row.user_id.slice(0, 8)}</p>
                    <p className="text-muted-foreground">{dealRoleLabel(row.role)}</p>
                  </div>
                  <span className="font-mono text-xs">{Math.round(Number(row.share) * 100)}%</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatKsh(Number(row.deals?.company_revenue ?? 0) * Number(row.share))}
                  </span>
                  <span className="ml-auto flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ row, verdict: "verified" })}
                    >
                      <BadgeCheck className="h-3.5 w-3.5" /> Verify
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ row, verdict: "reversed" })}
                    >
                      Reverse
                    </Button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {staffQuery.isError && (
          <p className="mt-2 text-sm text-destructive">
            Unable to load analyst names: {friendlyError(staffQuery.error, "Please refresh the page.")}
          </p>
        )}
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Verify only after confirming Murivest received the commissionable revenue. Reversed
          attributions no longer count toward the leaderboard.
        </p>
      </div>
    </div>
  );
}