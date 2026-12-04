// src/lib/commission.ts
// Murivest Group Ltd · Commission allocation and deal economics
//
// Deal flow (per the firm's operating model):
//   1. An Associate logs a new lead  → that is ORIGINATION, tagged to them permanently.
//   2. On escalation, the junior or senior analyst leading the deal takes up the
//      CONVERSION (prospect becomes an active client), the NEGOTIATION/EXECUTION
//      and the CLOSE.
//   3. Every transaction carries a commission allocation record recognising six
//      contributions; management approves the shares; finance verifies that
//      Murivest received the commissionable revenue before anything is paid.
//
// Client-facing fees depend on the revenue source and approved deal terms.
// Employee shares are allocated from Murivest's collected fee below.

export type DealRoleKey =
  | "origination"
  | "investor_acquisition"
  | "client_conversion"
  | "deal_execution"
  | "negotiation"
  | "closing";

export interface DealRoleDef {
  key: DealRoleKey;
  label: string;
  description: string;
  /** Default recognition share of Murivest's commission when this role is the only one recorded. Shares are approved per deal by management. */
  defaultShare: number;
}

export const DEAL_ROLES: DealRoleDef[] = [
  {
    key: "origination",
    label: "Origination",
    description: "Logged the lead / introduced the property or investment opportunity (e.g. an Associate logs a new lead).",
    defaultShare: 0.25,
  },
  {
    key: "investor_acquisition",
    label: "Investor acquisition",
    description: "Introduced the buyer or capital source.",
    defaultShare: 0.1,
  },
  {
    key: "client_conversion",
    label: "Client conversion",
    description: "Took the deal up on escalation and converted the prospect into an active client.",
    defaultShare: 0.2,
  },
  {
    key: "deal_execution",
    label: "Deal execution",
    description: "Managed transaction progression, coordination and due diligence.",
    defaultShare: 0.2,
  },
  {
    key: "negotiation",
    label: "Negotiation",
    description: "Contributed materially to the commercial negotiations.",
    defaultShare: 0.1,
  },
  {
    key: "closing",
    label: "Closing",
    description: "Coordinated completion and payment.",
    defaultShare: 0.15,
  },
];

export type RevenueSource =
  | "property_sale"
  | "lease"
  | "tenant_viewing"
  | "buyer_viewing"
  | "auction_buyer_representation"
  | "other_buyer_service";

export const REVENUE_SOURCES: { key: RevenueSource; label: string }[] = [
  { key: "property_sale", label: "Property sale commission" },
  { key: "lease", label: "Lease commission / representation fee" },
  { key: "tenant_viewing", label: "Tenant viewing fee" },
  { key: "buyer_viewing", label: "Buyer viewing fee" },
  { key: "auction_buyer_representation", label: "Auction buyer representation" },
  { key: "other_buyer_service", label: "Other buyer representation service" },
];

export const VIEWING_FEES = {
  tenant: 500,
  buyer: 10_000,
} as const;

export interface DealRevenueInput {
  source: RevenueSource;
  transactionValue: number;
  saleRate: number;
  leasePayer: "owner" | "tenant";
  serviceCharge: number;
  manualFee: number;
}

export interface DealRevenue {
  feeBasis: number;
  rate: number;
  amount: number;
}

export function calculateDealRevenue(input: DealRevenueInput): DealRevenue {
  let feeBasis = 0;
  let rate = 1;

  switch (input.source) {
    case "property_sale":
      feeBasis = Math.max(0, input.transactionValue);
      rate = Math.max(0, input.saleRate);
      break;
    case "lease":
      feeBasis =
        input.leasePayer === "owner"
          ? Math.max(0, input.transactionValue - input.serviceCharge)
          : Math.max(0, input.manualFee);
      break;
    case "tenant_viewing":
      feeBasis = VIEWING_FEES.tenant;
      break;
    case "buyer_viewing":
      feeBasis = VIEWING_FEES.buyer;
      break;
    case "auction_buyer_representation":
      feeBasis = Math.max(0, input.transactionValue);
      rate = 0.02;
      break;
    case "other_buyer_service":
      feeBasis = Math.max(0, input.manualFee);
      break;
  }

  return { feeBasis, rate, amount: companyRevenue(feeBasis, rate) };
}

export const dealRoleLabel = (key: string): string =>
  DEAL_ROLES.find((r) => r.key === key)?.label ?? key;

/* ------------------------------------------------------------------ */
/* Deal economics                                                      */
/* ------------------------------------------------------------------ */

/** Murivest's gross fee: the applicable fee basis multiplied by the agreed rate. */
export const companyRevenue = (feeBasis: number, rate: number): number =>
  Math.max(0, feeBasis) * Math.max(0, rate);

export interface CommissionAllocation {
  userId: string;
  role: DealRoleKey;
  share: number;
  amount: number;
}

/**
 * Allocate Murivest's commission (company revenue) across the recorded
 * contributions. Shares are clamped so the total never exceeds 100% — the
 * unallocated remainder is retained by the firm. Actual payment follows the
 * written agreement and management approval.
 */
export function allocateCompanyRevenue(
  gross: number,
  drafts: { userId: string; role: DealRoleKey; share?: number }[],
): CommissionAllocation[] {
  const out: CommissionAllocation[] = [];
  let used = 0;
  for (const d of drafts) {
    const requested = d.share ?? DEAL_ROLES.find((r) => r.key === d.role)?.defaultShare ?? 0;
    const share = Math.min(Math.max(requested, 0), Math.max(0, 1 - used));
    used += share;
    out.push({ userId: d.userId, role: d.role, share, amount: gross * share });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Formatting helpers                                                  */
/* ------------------------------------------------------------------ */

export const formatKsh = (n: number): string =>
  `KSh ${Math.round(n || 0).toLocaleString("en-US")}`;

export const formatPct = (rate: number): string => {
  const pct = (rate || 0) * 100;
  return `${Number.isInteger(pct) ? pct : Number(pct.toFixed(1))}%`;
};
