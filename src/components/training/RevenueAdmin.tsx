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
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { listStaff, newTables } from "@/lib/queries";
import { friendlyError } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import {
  calculateDealRevenue,
  DEAL_ROLES,
  formatKsh,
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
