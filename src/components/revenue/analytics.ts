import type {
  AttributionRow,
  CollectionRow,
  CompensationRow,
  DealRevenueRow,
  DealRow,
  InvoiceRow,
  LedgerRow,
  PaymentRow,
  TargetRow,
} from "./hooks";
import { calculateCollectedRevenue, calculateInvoicedRevenue } from "@/lib/commission";

export type Workspace = {
  profiles: { id: string; full_name: string; email: string; department: string | null }[];
  compensation: CompensationRow[];
  deals: DealRow[];
  attributions: AttributionRow[];
  dealRevenue: DealRevenueRow[];
  invoices: InvoiceRow[];
  collections: CollectionRow[];
  ledger: LedgerRow[];
  payments: PaymentRow[];
  targets: TargetRow[];
};

export type FinanceFilters = {
  from?: string | null | undefined;
  to?: string | null | undefined;
  department?: string | undefined;
  employeeId?: string | undefined;
  source?: string | undefined;
  currency?: string | undefined;
};

function within(value: string | null | undefined, from?: string | null, to?: string | null) {
  if (!from && !to) return true;
  if (!value) return false;
  const day = value.slice(0, 10);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

export function employeeDepartment(ws: Workspace, userId: string | null | undefined): string {
  if (!userId) return "Unassigned";
  const comp = ws.compensation.find((c) => c.user_id === userId && c.effective_to === null)
    ?? ws.compensation.find((c) => c.user_id === userId);
  const profile = ws.profiles.find((p) => p.id === userId);
  return comp?.department || profile?.department || "Unassigned";
}

export function dealDepartment(ws: Workspace, deal: DealRow): string {
  if (deal.department) return deal.department;
  const keyPerson = deal.deal_owner ?? deal.deal_lead ?? deal.originator_id ?? deal.created_by;
  const dept = employeeDepartment(ws, keyPerson);
  return dept === "Unassigned" ? "Unassigned" : dept;
}

export function dealParticipantIds(ws: Workspace, deal: DealRow): Set<string> {
  const ids = new Set<string>();
  for (const x of [deal.deal_lead, deal.originator_id, deal.deal_owner, deal.created_by]) {
    if (x) ids.add(x);
  }
  for (const a of ws.attributions) if (a.deal_id === deal.id) ids.add(a.user_id);
  return ids;
}

export function filterDeals(ws: Workspace, filters: FinanceFilters): DealRow[] {
  return ws.deals.filter((deal) => {
    if (filters.department && dealDepartment(ws, deal) !== filters.department) return false;
    if (filters.employeeId && !dealParticipantIds(ws, deal).has(filters.employeeId)) return false;
    if (filters.source && deal.revenue_source !== filters.source) return false;
    if (filters.currency && deal.currency !== filters.currency) return false;
    return true;
  });
}

export function buildFinanceAnalytics(ws: Workspace, filters: FinanceFilters = {}) {
  const deals = filterDeals(ws, filters);
  const dealIds = new Set(deals.map((d) => d.id));
  const employeeLedgerOnly = !!filters.employeeId;

  const invoices = ws.invoices.filter(
    (inv) =>
      dealIds.has(inv.deal_id)
      && (!filters.currency || inv.currency === filters.currency)
      && within(inv.issued_date, filters.from, filters.to),
  );
  const collections = ws.collections.filter(
    (c) =>
      dealIds.has(c.deal_id)
      && (!filters.currency || c.currency === filters.currency)
      && within(c.received_date, filters.from, filters.to),
  );
  const ledger = ws.ledger.filter((l) => {
    if (!dealIds.has(l.deal_id)) return false;
    if (employeeLedgerOnly && l.user_id !== filters.employeeId) return false;
    if (filters.currency && l.currency !== filters.currency) return false;
    return within(l.created_at, filters.from, filters.to);
  });
  const ledgerIds = new Set(ws.ledger.filter((l) => dealIds.has(l.deal_id)).map((l) => l.id));
  const payments = ws.payments.filter((p) => {
    if (!ledgerIds.has(p.commission_ledger_id)) return false;
    if (employeeLedgerOnly) {
      const entry = ws.ledger.find((l) => l.id === p.commission_ledger_id);
      if (entry?.user_id !== filters.employeeId) return false;
    }
    if (filters.currency && p.currency !== filters.currency) return false;
    return within(p.paid_at, filters.from, filters.to);
  });

  const invoiced = calculateInvoicedRevenue(invoices);
  const collected = calculateCollectedRevenue(collections);
  const outstandingFromInvoices = Math.max(0, invoiced - collected);

  const dealRevenueRows = ws.dealRevenue.filter((r) => dealIds.has(r.deal_id));
  const allOutstanding = dealRevenueRows.reduce((sum, r) => sum + Number(r.outstanding_kes ?? 0), 0);
  const outstanding = filters.from || filters.to ? outstandingFromInvoices : Math.max(outstandingFromInvoices, allOutstanding);

  const activeLedger = ledger.filter((l) => l.status !== "rejected");
  const positiveCommissionEntries = activeLedger.filter((l) => l.entry_type === "commission");
  const attributedRevenue = activeLedger.reduce(
    (sum, l) => sum + Number(l.reporting_attributed_revenue_kes ?? 0),
    0,
  );
  const commissionEarned = activeLedger.reduce(
    (sum, l) => sum + Number(l.reporting_commission_amount_kes ?? 0),
    0,
  );
  const commissionApproved = ledger
    .filter((l) => ["approved", "partially_paid", "paid"].includes(l.status) && Number(l.reporting_commission_amount_kes) > 0)
    .reduce((sum, l) => sum + Number(l.reporting_commission_amount_kes ?? 0), 0);
  const commissionPaid = payments
    .filter((p) => p.status !== "reversed")
    .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
  const unpaidLiability = Math.max(0, commissionApproved - commissionPaid);
  const retained = collected - commissionEarned;

  const completedDeals = deals.filter((d) => d.stage === "completed" && !d.cancelled_at);
  const activeDeals = deals.filter(
    (d) => !d.cancelled_at && !["completed", "lost", "withdrawn", "cancelled"].includes(d.stage),
  );
  const transactingDeals = deals.filter((d) =>
    collections.some((c) => c.deal_id === d.id && c.status === "verified")
    || dealRevenueRows.some((r) => r.deal_id === d.id && Number(r.collected_kes) > 0),
  );
  const avgRevenuePerTransaction = transactingDeals.length > 0 ? collected / transactingDeals.length : 0;

  const activeTargets = ws.targets.filter((t) => t.status === "active");
  const targetTotal = activeTargets
    .filter((t) => t.target_type === "revenue")
    .reduce((sum, t) => sum + Number(t.target_amount ?? 0), 0);
  const pipelineExpected = deals
    .filter((d) => !["completed", "lost", "withdrawn", "cancelled"].includes(d.stage) && !d.cancelled_at)
    .reduce((sum, d) => sum + Number(d.expected_company_fee ?? 0) * Number(d.exchange_rate ?? 1), 0);

  const byDepartmentMap = new Map<string, { collected: number; attributed: number; commission: number; deals: number; outstanding: number }>();
  for (const d of deals) {
    const dept = dealDepartment(ws, d);
    const current = byDepartmentMap.get(dept) ?? { collected: 0, attributed: 0, commission: 0, deals: 0, outstanding: 0 };
    if (d.stage === "completed") current.deals += 1;
    current.outstanding += Number(ws.dealRevenue.find((r) => r.deal_id === d.id)?.outstanding_kes ?? 0);
    byDepartmentMap.set(dept, current);
  }
  for (const c of collections) {
    if (c.status !== "verified") continue;
    const deal = ws.deals.find((d) => d.id === c.deal_id);
    if (!deal) continue;
    const current = byDepartmentMap.get(dealDepartment(ws, deal)) ?? { collected: 0, attributed: 0, commission: 0, deals: 0, outstanding: 0 };
    const amount = Number(c.reporting_amount_kes ?? c.amount ?? 0) * (["refund", "reversal"].includes(c.entry_type) ? -1 : 1);
    current.collected += amount;
    byDepartmentMap.set(dealDepartment(ws, deal), current);
  }
  for (const l of activeLedger) {
    const deal = ws.deals.find((d) => d.id === l.deal_id);
    if (!deal) continue;
    const dept = dealDepartment(ws, deal);
    const current = byDepartmentMap.get(dept) ?? { collected: 0, attributed: 0, commission: 0, deals: 0, outstanding: 0 };
    current.attributed += Number(l.reporting_attributed_revenue_kes ?? 0);
    current.commission += Number(l.reporting_commission_amount_kes ?? 0);
    byDepartmentMap.set(dept, current);
  }

  const byEmployeeMap = new Map<string, { collected: number; attributed: number; commission: number; deals: Set<string> }>();
  for (const l of activeLedger) {
    const current = byEmployeeMap.get(l.user_id) ?? { collected: 0, attributed: 0, commission: 0, deals: new Set<string>() };
    current.attributed += Number(l.reporting_attributed_revenue_kes ?? 0);
    current.commission += Number(l.reporting_commission_amount_kes ?? 0);
    current.deals.add(l.deal_id);
    byEmployeeMap.set(l.user_id, current);
  }
  for (const a of ws.attributions) {
    if (!dealIds.has(a.deal_id)) continue;
    const current = byEmployeeMap.get(a.user_id) ?? { collected: 0, attributed: 0, commission: 0, deals: new Set<string>() };
    current.deals.add(a.deal_id);
    const deal = ws.deals.find((d) => d.id === a.deal_id);
    if (deal) {
      const rev = ws.dealRevenue.find((r) => r.deal_id === a.deal_id);
      if (rev && ["verified", "approved"].includes(a.status)) {
        current.collected += Number(rev.collected_kes ?? 0) * Number(a.share ?? 0);
      }
    }
    byEmployeeMap.set(a.user_id, current);
  }

  const byClientMap = new Map<string, { collected: number; deals: number }>();
  for (const c of collections) {
    if (c.status !== "verified") continue;
    const deal = ws.deals.find((d) => d.id === c.deal_id);
    if (!deal) continue;
    const client = deal.client_name || "Unnamed client";
    const current = byClientMap.get(client) ?? { collected: 0, deals: 0 };
    current.collected += Number(c.reporting_amount_kes ?? c.amount ?? 0) * (["refund", "reversal"].includes(c.entry_type) ? -1 : 1);
    byClientMap.set(client, current);
  }
  for (const d of deals) {
    const client = d.client_name || "Unnamed client";
    const current = byClientMap.get(client) ?? { collected: 0, deals: 0 };
    current.deals += 1;
    byClientMap.set(client, current);
  }

  const byMonth = new Map<string, number>();
  for (const c of collections) {
    if (c.status !== "verified") continue;
    const month = (c.received_date || "").slice(0, 7) || "Unknown";
    const amount = Number(c.reporting_amount_kes ?? c.amount ?? 0) * (["refund", "reversal"].includes(c.entry_type) ? -1 : 1);
    byMonth.set(month, (byMonth.get(month) ?? 0) + amount);
  }

  return {
    deals,
    invoices,
    collections,
    ledger,
    payments,
    invoiced,
    collected,
    outstanding,
    attributedRevenue,
    commissionEarned,
    commissionApproved,
    commissionPaid,
    unpaidLiability,
    retained,
    completedDeals,
    activeDeals,
    avgRevenuePerTransaction,
    pipelineExpected,
    targetTotal,
    activeTargets,
    byDepartment: Array.from(byDepartmentMap.entries()).map(([department, values]) => ({ department, ...values })),
    byEmployee: Array.from(byEmployeeMap.entries()).map(([user_id, values]) => ({
      user_id,
      collected: values.collected,
      attributed: values.attributed,
      commission: values.commission,
      deals: values.deals.size,
    })),
    byClient: Array.from(byClientMap.entries()).map(([client, values]) => ({ client, ...values })),
    byMonth: Array.from(byMonth.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, collected]) => ({ month, collected })),
    positiveCommissionEntries,
  };
}

export function uniqueDepartments(ws: Workspace & { targets?: TargetRow[] }) {
  const set = new Set<string>();
  for (const p of ws.profiles) if (p.department) set.add(p.department);
  for (const c of ws.compensation) if (c.department) set.add(c.department);
  for (const d of ws.deals) if (d.department) set.add(d.department);
  for (const t of ws.targets ?? []) if (t.department) set.add(t.department);
  return Array.from(set).sort();
}
