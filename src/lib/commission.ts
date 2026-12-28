// src/lib/commission.ts
// Murivest Group Ltd — Revenue attribution, commission and compensation engine
//
// Financial separation (never use one figure as another):
//   1. Company revenue       = Murivest's eligible fee actually collected (not transaction value)
//   2. Employee attributed   = collected eligible company revenue × approved attribution share
//                              (used for revenue-target tracking and contribution performance)
//   3. Employee commission   = approved agreement basis × commission rate
//                              Associate Capital Analyst: 3% of collected Murivest fee (not attributed revenue)
//                              Other grades: attributed collected revenue unless their agreement says otherwise
//
// All monetary operations are rounded in integer minor currency units (cents) to avoid
// floating-point drift. Database RPCs store immutable calculation snapshots per collection.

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
  /** Starting allocation guidance for management proposals; not an automatic earned rate. */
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

export const DEAL_STAGES = [
  "lead",
  "qualified",
  "client_converted",
  "mandate_secured",
  "negotiation",
  "due_diligence",
  "closing",
  "completed",
  "lost",
  "withdrawn",
  "on_hold",
  "cancelled",
] as const;

export const LEGACY_DEAL_STAGES = ["origination", "conversion", "negotiation", "closing", "completed"] as const;

export const CAREER_LEVEL_DEFAULTS = [
  { name: "Associate Capital Analyst", salaryMin: null, salaryMax: null, commissionRate: 0.03, order: 1 },
  { name: "Capital Analyst", salaryMin: 55000, salaryMax: 70000, commissionRate: 0.03, order: 2 },
  { name: "Senior Capital Analyst", salaryMin: 75000, salaryMax: 100000, commissionRate: 0.05, order: 3 },
  { name: "Capital Manager", salaryMin: 100000, salaryMax: 130000, commissionRate: 0.08, order: 4 },
  { name: "Senior Capital Manager", salaryMin: 130000, salaryMax: 180000, commissionRate: 0.1, order: 5 },
  { name: "Principal, Capital & Investments", salaryMin: 180000, salaryMax: null, commissionRate: 0.15, order: 6 },
] as const;

export const DEFAULT_SCORECARD_WEIGHTS = {
  revenue_weight: 40,
  new_business_weight: 20,
  conversion_weight: 15,
  client_service_weight: 15,
  operational_weight: 10,
} as const;

/* ------------------------------------------------------------------ */
/* Minor-unit decimal-safe money helpers                               */
/* ------------------------------------------------------------------ */

export const toMinor = (value: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

export const fromMinor = (minor: number): number => minor / 100;

export const roundMoney = (value: number): number => fromMinor(toMinor(value));

export const sumMoney = (values: number[]): number =>
  fromMinor(values.reduce((total, value) => total + toMinor(value), 0));

export interface DealRevenueInput {
  source: RevenueSource;
  transactionValue: number;
  saleRate: number;
  leasePayer: "owner" | "tenant";
  serviceCharge: number;
  manualFee: number;
  viewingFees?: { tenant?: number; buyer?: number };
  auctionRate?: number;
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
      feeBasis = Math.max(0, input.viewingFees?.tenant ?? VIEWING_FEES.tenant);
      break;
    case "buyer_viewing":
      feeBasis = Math.max(0, input.viewingFees?.buyer ?? VIEWING_FEES.buyer);
      break;
    case "auction_buyer_representation":
      feeBasis = Math.max(0, input.transactionValue);
      rate = Math.max(0, input.auctionRate ?? 0.02);
      break;
    case "other_buyer_service":
      feeBasis = Math.max(0, input.manualFee);
      break;
  }

  return { feeBasis: roundMoney(feeBasis), rate, amount: companyRevenue(feeBasis, rate) };
}

export const expectedDealRevenue = calculateDealRevenue;

export const dealRoleLabel = (key: string): string =>
  DEAL_ROLES.find((r) => r.key === key)?.label ?? key;

/* ------------------------------------------------------------------ */
/* Core company / employee calculations                                */
/* ------------------------------------------------------------------ */

/** Murivest's gross fee: fee basis × agreed rate, rounded to minor units. */
export const companyRevenue = (feeBasis: number, rate: number): number =>
  fromMinor(Math.round(toMinor(Math.max(0, feeBasis)) * Math.max(0, rate)));

export interface CommissionAllocation {
  userId: string;
  role: DealRoleKey;
  share: number;
  amount: number;
}

export interface AttributionDraft {
  userId: string;
  role: DealRoleKey;
  share?: number;
}

export interface AttributionScheduleValidation {
  valid: boolean;
  totalShare: number;
  unallocatedShare: number;
  errors: string[];
}

/**
 * Validate the full proposed allocation schedule. There is no silent clamping:
 * allocations must total exactly 100%, unless management explicitly records a
 * firm-retained unallocated share.
 */
export function validateAttributionSchedule(
  drafts: AttributionDraft[],
  options: { allowUnallocated?: boolean; unallocatedShare?: number } = {},
): AttributionScheduleValidation {
  const errors: string[] = [];
  let totalShare = 0;

  if (drafts.length === 0) errors.push("Add at least one contributor.");

  for (const draft of drafts) {
    const share = draft.share ?? DEAL_ROLES.find((r) => r.key === draft.role)?.defaultShare ?? 0;
    if (!draft.userId) errors.push("Every contribution row must identify an employee.");
    if (!Number.isFinite(share) || share <= 0 || share > 1) {
      errors.push("Every share must be greater than 0% and no more than 100%.");
    }
    totalShare += Number.isFinite(share) ? share : 0;
  }

  const unallocated = Math.max(0, Number(options.unallocatedShare) || 0);
  if (unallocated > 0 && !options.allowUnallocated) {
    errors.push("An unallocated firm-retained share is not authorised for this approval.");
  }
  if (unallocated > 1) errors.push("Unallocated share cannot exceed 100%.");

  const expected = 1 - unallocated;
  if (Math.abs(totalShare - expected) > 0.0001) {
    errors.push(
      `Attribution shares total ${formatPct(totalShare)} but must equal ${formatPct(expected)}.`,
    );
  }

  return {
    valid: errors.length === 0,
    totalShare,
    unallocatedShare: unallocated,
    errors,
  };
}

/** Allocate collected revenue only after a valid schedule is approved. */
export function allocateCompanyRevenue(
  eligibleCollectedRevenue: number,
  drafts: AttributionDraft[],
  options: { allowUnallocated?: boolean; unallocatedShare?: number } = {},
): CommissionAllocation[] {
  const validation = validateAttributionSchedule(drafts, options);
  if (!validation.valid) {
    throw new Error(validation.errors.join(" "));
  }
  return drafts.map((d) => {
    const share = d.share ?? DEAL_ROLES.find((r) => r.key === d.role)?.defaultShare ?? 0;
    return {
      userId: d.userId,
      role: d.role,
      share,
      amount: calculateEmployeeAttribution(eligibleCollectedRevenue, share),
    };
  });
}

export interface RevenueAmountRow {
  amount: number;
  reporting_amount_kes?: number | null;
  status?: string | null;
  entry_type?: string | null;
}

/** Invoiced revenue: issued invoices excluding void invoices. */
export function calculateInvoicedRevenue(invoices: RevenueAmountRow[]): number {
  return sumMoney(
    invoices
      .filter((row) => row.status !== "void")
      .map((row) => Number(row.reporting_amount_kes ?? row.amount ?? 0)),
  );
}

/** Collected eligible company revenue: verified receipts less verified refunds/reversals. */
export function calculateCollectedRevenue(collections: RevenueAmountRow[]): number {
  const verified = collections.filter((row) => row.status === "verified");
  const signed = verified.map((row) => {
    const amount = Number(row.reporting_amount_kes ?? row.amount ?? 0);
    return row.entry_type === "refund" || row.entry_type === "reversal" ? -amount : amount;
  });
  return sumMoney(signed);
}

export function calculateEmployeeAttribution(
  eligibleCollectedRevenue: number,
  attributionShare: number,
): number {
  const share = Math.min(1, Math.max(0, Number(attributionShare) || 0));
  return fromMinor(Math.round(toMinor(Math.max(0, eligibleCollectedRevenue)) * share));
}

export type CommissionBasis =
  | "attributed_collected_revenue"
  | "collected_murivest_fee";

export const COMMISSION_BASIS_LABELS: Record<string, string> = {
  attributed_collected_revenue: "Attributed collected revenue",
  collected_murivest_fee: "Collected Murivest fee",
};

/** Associate Capital Analyst commission is 3% of the collected Murivest fee. */
export function commissionBasisForCareerLevel(careerLevelName?: string | null): CommissionBasis {
  return careerLevelName === "Associate Capital Analyst"
    ? "collected_murivest_fee"
    : "attributed_collected_revenue";
}

export function calculateCommissionBase(
  employeeAttributedRevenue: number,
  eligibleCollectedCompanyRevenue: number,
  commissionBasis?: string | null,
): number {
  return commissionBasis === "collected_murivest_fee"
    ? fromMinor(toMinor(Math.max(0, Number(eligibleCollectedCompanyRevenue) || 0)))
    : fromMinor(toMinor(Math.max(0, Number(employeeAttributedRevenue) || 0)));
}

/**
 * Commission = rate x the basis in the approved compensation agreement.
 * Associate Capital Analyst: basis is the collected Murivest fee (company
 * revenue). Other grades: basis is attributed collected revenue unless their
 * agreement says otherwise. Attributed revenue is still recorded separately
 * for revenue-target tracking.
 */
export function calculateEmployeeCommission(
  employeeAttributedRevenue: number,
  commissionRate: number,
  options: {
    commissionBasis?: string | null | undefined;
    eligibleCollectedCompanyRevenue?: number | undefined;
  } = {},
): number {
  const rate = Math.min(1, Math.max(0, Number(commissionRate) || 0));
  const base = calculateCommissionBase(
    employeeAttributedRevenue,
    options.eligibleCollectedCompanyRevenue ?? 0,
    options.commissionBasis,
  );
  return fromMinor(Math.round(toMinor(base) * rate));
}

export function calculateCompanyRetainedRevenue(
  collectedEligibleRevenue: number,
  totalEmployeeCommission: number,
): number {
  return fromMinor(toMinor(collectedEligibleRevenue) - toMinor(totalEmployeeCommission));
}

export function calculateOutstandingCommission(
  commissionAmount: number,
  payments: { amount: number; status?: string | null }[],
): number {
  const paid = sumMoney(
    payments.filter((p) => p.status !== "reversed").map((p) => Number(p.amount) || 0),
  );
  return fromMinor(Math.max(0, toMinor(commissionAmount) - toMinor(paid)));
}

export function calculateReversalAdjustment(originalCommission: number, reversalAmount: number): number {
  return fromMinor(-Math.min(toMinor(Math.max(0, originalCommission)), toMinor(Math.max(0, reversalAmount))));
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
