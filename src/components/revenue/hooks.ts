import { useQuery } from "@tanstack/react-query";

import { newTables } from "@/lib/queries";

export type StaffProfile = {
  id: string;
  full_name: string;
  email: string;
  job_title: string;
  department: string | null;
  employee_number: string | null;
  employment_start_date: string | null;
  active: boolean;
};

export type CareerLevelRow = {
  id: string;
  name: string;
  salary_min: number | null;
  salary_max: number | null;
  commission_rate: number;
  career_order: number;
  requirements: string | null;
  active: boolean;
};

export type CompensationRow = {
  id: string;
  user_id: string;
  career_level_id: string | null;
  department: string | null;
  employment_classification: string;
  engagement_type: string | null;
  fixed_salary: number | null;
  commission_rate: number;
  commission_basis: string;
  agreement_version: string;
  effective_from: string;
  effective_to: string | null;
  agreement_document_path: string | null;
  approval_status: string;
  approved_by: string | null;
  approved_at: string | null;
  last_review_date: string | null;
  created_at: string;
  career_levels?: CareerLevelRow | null;
};

export type RevenueSourceRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  fee_calculation_method: string;
  default_rate: number;
  default_fixed_fee: number;
  currency: string;
  tax_treatment: string | null;
  commission_eligible: boolean;
  approval_required: boolean;
  effective_from: string;
  active: boolean;
};

export type DealRow = {
  id: string;
  deal_ref: string;
  title: string;
  client_name: string | null;
  property_id: string | null;
  revenue_source: string;
  transaction_value: number;
  fee_basis: number;
  commission_rate: number;
  company_revenue: number;
  expected_company_fee: number;
  agreed_company_fee: number;
  currency: string;
  exchange_rate: number;
  deal_lead: string | null;
  originator_id: string | null;
  deal_owner: string | null;
  department: string | null;
  deal_lead_rank: number;
  stage: string;
  unallocated_share: number;
  attribution_status: string;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type AttributionRow = {
  id: string;
  deal_id: string;
  user_id: string;
  role: string;
  share: number;
  attributed_revenue: number;
  status: string;
  approved_by: string | null;
  approved_at: string | null;
  effective_from: string | null;
  amendment_reason: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
};

export type DealRevenueRow = {
  id: string;
  deal_id: string;
  revenue_source_code: string | null;
  currency: string;
  transaction_value: number;
  agreed_company_fee: number;
  invoiced_amount: number;
  invoiced_kes: number;
  collected_amount: number;
  collected_kes: number;
  outstanding_amount: number;
  outstanding_kes: number;
  payment_reference: string | null;
  collection_date: string | null;
  verification_status: string;
  verified_by: string | null;
  verified_at: string | null;
};

export type InvoiceRow = {
  id: string;
  deal_id: string;
  invoice_number: string;
  currency: string;
  exchange_rate: number;
  amount: number;
  reporting_amount_kes: number;
  issued_date: string;
  due_date: string | null;
  tax_treatment: string | null;
  status: string;
  document_path: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type CollectionRow = {
  id: string;
  deal_id: string;
  invoice_id: string | null;
  amount: number;
  currency: string;
  exchange_rate: number;
  reporting_amount_kes: number;
  entry_type: string;
  payment_method: string;
  payment_reference: string | null;
  received_date: string;
  proof_path: string | null;
  status: string;
  verified_by: string | null;
  verified_at: string | null;
  reversal_of: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type LedgerRow = {
  id: string;
  user_id: string;
  deal_id: string;
  attribution_id: string;
  revenue_collection_id: string;
  compensation_id: string | null;
  entry_type: string;
  attributed_revenue: number;
  commission_rate: number;
  commission_amount: number;
  commission_basis: string | null;
  commission_base_kes: number | null;
  currency: string;
  exchange_rate: number;
  reporting_attributed_revenue_kes: number;
  reporting_commission_amount_kes: number;
  agreement_version: string;
  status: string;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentRow = {
  id: string;
  user_id: string;
  commission_ledger_id: string;
  amount: number;
  currency: string;
  payment_method: string;
  payment_reference: string | null;
  paid_at: string;
  paid_by: string | null;
  status: string;
  notes: string | null;
  created_at: string;
};

export type TargetRow = {
  id: string;
  user_id: string | null;
  department: string | null;
  target_scope: "group" | "department" | "employee";
  target_type: string;
  title: string;
  description: string | null;
  target_amount: number;
  unit: string;
  period_type: string;
  period_start: string;
  period_end: string;
  created_by: string | null;
  status: string;
  notes: string | null;
  created_at: string;
};

export type ReviewRow = {
  id: string;
  user_id: string;
  review_period: string;
  period_start: string | null;
  period_end: string | null;
  revenue_score: number;
  conversion_score: number;
  client_service_score: number;
  operational_score: number;
  total_score: number;
  manager_comments: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  status: string;
  created_at: string;
};

export type ProgressionRow = {
  id: string;
  user_id: string;
  current_career_level_id: string | null;
  recommended_career_level_id: string | null;
  date_appointed_current_grade: string | null;
  review_period: string | null;
  revenue_contribution_history: string | null;
  target_achievement: number | null;
  training_completion: number | null;
  performance_summary: string | null;
  manager_recommendation: string | null;
  recommended_by: string | null;
  md_approval_status: string;
  md_approved_by: string | null;
  md_approved_at: string | null;
  new_compensation_terms: string | null;
  effective_date: string | null;
  status: string;
  created_at: string;
};

export type CompRecordRow = {
  id: string;
  user_id: string;
  category: string;
  title: string;
  amount: number;
  currency: string;
  period_start: string | null;
  period_end: string | null;
  status: string;
  approved_by: string | null;
  approved_at: string | null;
  paid_at: string | null;
  paid_by: string | null;
  payment_reference: string | null;
  notes: string | null;
  created_at: string;
};

export type AuditRow = {
  id: string;
  entity_type: string;
  entity_id: string | null;
  action: string;
  previous_values: unknown;
  new_values: unknown;
  reason: string | null;
  performed_by: string | null;
  created_at: string;
};

export type ApprovalRequestRow = {
  id: string;
  request_type: string;
  entity_type: string;
  entity_id: string | null;
  title: string;
  details: unknown;
  requested_by: string | null;
  requested_at: string;
  status: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  related_deal_id: string | null;
};

export type ScorecardRow = {
  id: string;
  position_name: string;
  revenue_weight: number;
  new_business_weight: number;
  conversion_weight: number;
  client_service_weight: number;
  operational_weight: number;
  active: boolean;
};

async function must<T>(promise: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchAdminWorkspace() {
  const [
    profiles,
    careerLevels,
    compensation,
    revenueSources,
    deals,
    attributions,
    dealRevenue,
    invoices,
    collections,
    ledger,
    payments,
    targets,
    reviews,
    progressions,
    compRecords,
    audits,
    approvals,
    scorecards,
    properties,
  ] = await Promise.all([
    must<StaffProfile[]>(newTables.from("profiles")
      .select("id, full_name, email, job_title, department, employee_number, employment_start_date, active")
      .order("full_name")),
    must<CareerLevelRow[]>(newTables.from("career_levels").select("*").order("career_order")),
    must<CompensationRow[]>(newTables.from("employee_compensation")
      .select("*, career_levels(*)")
      .order("effective_from", { ascending: false })),
    must<RevenueSourceRow[]>(newTables.from("revenue_sources").select("*").order("name")),
    must<DealRow[]>(newTables.from("deals").select("*").order("created_at", { ascending: false }).limit(1000)),
    must<AttributionRow[]>(newTables.from("deal_attributions").select("*").order("created_at", { ascending: false }).limit(2000)),
    must<DealRevenueRow[]>(newTables.from("deal_revenue").select("*").limit(1000)),
    must<InvoiceRow[]>(newTables.from("revenue_invoices").select("*").order("issued_date", { ascending: false }).limit(1000)),
    must<CollectionRow[]>(newTables.from("revenue_collections").select("*").order("received_date", { ascending: false }).limit(1000)),
    must<LedgerRow[]>(newTables.from("commission_ledger").select("*").order("created_at", { ascending: false }).limit(2000)),
    must<PaymentRow[]>(newTables.from("commission_payments").select("*").order("paid_at", { ascending: false }).limit(2000)),
    must<TargetRow[]>(newTables.from("employee_targets").select("*").order("period_start", { ascending: false }).limit(1000)),
    must<ReviewRow[]>(newTables.from("performance_reviews").select("*").order("created_at", { ascending: false }).limit(1000)),
    must<ProgressionRow[]>(newTables.from("career_progressions").select("*").order("created_at", { ascending: false }).limit(1000)),
    must<CompRecordRow[]>(newTables.from("compensation_records").select("*").order("created_at", { ascending: false }).limit(1000)),
    must<AuditRow[]>(newTables.from("revenue_audit_logs").select("*").order("created_at", { ascending: false }).limit(500)),
    must<ApprovalRequestRow[]>(newTables.from("approval_requests").select("*").order("requested_at", { ascending: false }).limit(500)),
    must<ScorecardRow[]>(newTables.from("performance_scorecards").select("*").order("position_name")),
    must<{ id: string; name: string }[]>(newTables.from("properties").select("id, name").order("name").limit(500)),
  ]);

  return {
    profiles: profiles ?? [],
    careerLevels: careerLevels ?? [],
    compensation: compensation ?? [],
    revenueSources: revenueSources ?? [],
    deals: deals ?? [],
    attributions: attributions ?? [],
    dealRevenue: dealRevenue ?? [],
    invoices: invoices ?? [],
    collections: collections ?? [],
    ledger: ledger ?? [],
    payments: payments ?? [],
    targets: targets ?? [],
    reviews: reviews ?? [],
    progressions: progressions ?? [],
    compRecords: compRecords ?? [],
    audits: audits ?? [],
    approvals: approvals ?? [],
    scorecards: scorecards ?? [],
    properties: properties ?? [],
  };
}

export function useAdminWorkspace() {
  return useQuery({
    queryKey: ["revenue-admin-workspace"],
    queryFn: fetchAdminWorkspace,
  });
}

export type AdminWorkspace = Awaited<ReturnType<typeof fetchAdminWorkspace>>;

export async function fetchOwnWorkspace(userId: string) {
  const [profile, attributions, ownedDeals, ledger, payments, compensation, compRecords, targets, reviews, progressions, revenueSources, careerLevels] =
    await Promise.all([
      must<StaffProfile | null>(newTables.from("profiles")
        .select("id, full_name, email, job_title, department, employee_number, employment_start_date, active")
        .eq("id", userId).maybeSingle()),
      must<AttributionRow[]>(newTables.from("deal_attributions").select("*").eq("user_id", userId).order("created_at", { ascending: false })),
      must<DealRow[]>(newTables.from("deals").select("*")
        .or(`deal_lead.eq.${userId},originator_id.eq.${userId},deal_owner.eq.${userId},created_by.eq.${userId}`)
        .order("created_at", { ascending: false })),
      must<LedgerRow[]>(newTables.from("commission_ledger").select("*").eq("user_id", userId).order("created_at", { ascending: false })),
      must<PaymentRow[]>(newTables.from("commission_payments").select("*").eq("user_id", userId).order("paid_at", { ascending: false })),
      must<CompensationRow[]>(newTables.from("employee_compensation").select("*, career_levels(*)").eq("user_id", userId).order("effective_from", { ascending: false })),
      must<CompRecordRow[]>(newTables.from("compensation_records").select("*").eq("user_id", userId).order("created_at", { ascending: false })),
      must<TargetRow[]>(newTables.from("employee_targets").select("*").order("period_start", { ascending: false })),
      must<ReviewRow[]>(newTables.from("performance_reviews").select("*").eq("user_id", userId).order("created_at", { ascending: false })),
      must<ProgressionRow[]>(newTables.from("career_progressions").select("*").eq("user_id", userId).order("created_at", { ascending: false })),
      must<RevenueSourceRow[]>(newTables.from("revenue_sources").select("*").order("name")),
      must<CareerLevelRow[]>(newTables.from("career_levels").select("*").order("career_order")),
    ]);

  const attributedDealIds = Array.from(new Set((attributions ?? []).map((a) => a.deal_id)));
  const extraDeals = attributedDealIds.length
    ? await must<DealRow[]>(newTables.from("deals").select("*").in("id", attributedDealIds))
    : [];
  const dealMap = new Map<string, DealRow>();
  for (const d of [...(ownedDeals ?? []), ...(extraDeals ?? [])]) dealMap.set(d.id, d);
  const deals = Array.from(dealMap.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const dealIds = deals.map((d) => d.id);

  const [dealRevenue, invoices, collections] = await Promise.all([
    dealIds.length
      ? must<DealRevenueRow[]>(newTables.from("deal_revenue").select("*").in("deal_id", dealIds))
      : Promise.resolve([]),
    dealIds.length
      ? must<InvoiceRow[]>(newTables.from("revenue_invoices").select("*").in("deal_id", dealIds).order("issued_date", { ascending: false }))
      : Promise.resolve([]),
    dealIds.length
      ? must<CollectionRow[]>(newTables.from("revenue_collections").select("*").in("deal_id", dealIds).order("received_date", { ascending: false }))
      : Promise.resolve([]),
  ]);

  return {
    profile: profile ?? null,
    attributions: attributions ?? [],
    deals,
    dealRevenue: dealRevenue ?? [],
    invoices: invoices ?? [],
    collections: collections ?? [],
    ledger: ledger ?? [],
    payments: payments ?? [],
    compensation: compensation ?? [],
    compRecords: compRecords ?? [],
    targets: targets ?? [],
    reviews: reviews ?? [],
    progressions: progressions ?? [],
    revenueSources: revenueSources ?? [],
    careerLevels: careerLevels ?? [],
  };
}

export function useOwnWorkspace(userId: string | null | undefined) {
  return useQuery({
    queryKey: ["revenue-own-workspace", userId],
    enabled: !!userId,
    queryFn: () => fetchOwnWorkspace(userId!),
  });
}

export function staffLabel(
  staff: { id: string; full_name?: string | null; email?: string | null }[] | undefined,
  id: string | null | undefined,
) {
  if (!id) return "Unassigned";
  const p = staff?.find((s) => s.id === id);
  return p ? p.full_name || p.email || "Unnamed staff" : id.slice(0, 8);
}
