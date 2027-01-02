export const ACCOUNTING_REPORT_FOLDERS = {
  financial_statements: "01_Company_Financials",
  pnl: "02_PnL_Statements",
  cashflow: "03_Cashflow",
  budgets: "04_Budgets",
  costs: "05_Cost_Breakdowns",
  commissions: "06_Commissions",
  invoices: "07_Invoices",
  tax: "08_Tax",
  payroll: "09_Payroll",
  distributions: "10_Investor_Distributions",
  models: "11_Financial_Models",
} as const;

export const ACCOUNTING_REPORT_OPTIONS = [
  { key: "cfo_dashboard", label: "CFO Dashboard", folder: ACCOUNTING_REPORT_FOLDERS.models },
  { key: "income_statement", label: "Income Statement / P&L", folder: ACCOUNTING_REPORT_FOLDERS.pnl },
  { key: "monthly_income_statement", label: "Monthly Income Statement", folder: ACCOUNTING_REPORT_FOLDERS.pnl },
  { key: "balance_sheet", label: "Balance Sheet / Statement of Financial Position", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "cash_flow", label: "Cash Flow Statement (Indirect)", folder: ACCOUNTING_REPORT_FOLDERS.cashflow },
  { key: "trial_balance", label: "Trial Balance", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "prior_year_trial_balance", label: "Prior-Year Trial Balance", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "forecast_trial_balance", label: "Forecast Trial Balance", folder: ACCOUNTING_REPORT_FOLDERS.models },
  { key: "general_ledger", label: "General Ledger", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "journal_listing", label: "Journal Listing / Audit Trail", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "budget_vs_actual", label: "Budget vs Actual", folder: ACCOUNTING_REPORT_FOLDERS.budgets },
  { key: "cost_breakdown", label: "Cost Breakdown", folder: ACCOUNTING_REPORT_FOLDERS.costs },
  { key: "commission_statement", label: "Commission Statement", folder: ACCOUNTING_REPORT_FOLDERS.commissions },
  { key: "invoice_ar_aging", label: "AR / Invoice Aging", folder: ACCOUNTING_REPORT_FOLDERS.invoices },
  { key: "ar_ap_aging", label: "AR / AP Aging", folder: ACCOUNTING_REPORT_FOLDERS.invoices },
  { key: "payroll_summary", label: "Payroll Summary", folder: ACCOUNTING_REPORT_FOLDERS.payroll },
  { key: "tax_report", label: "Tax Report (VAT, PAYE, NSSF, SHIF, Levy, WHT)", folder: ACCOUNTING_REPORT_FOLDERS.tax },
  { key: "bank_reconciliation", label: "Bank Reconciliation", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "trust_reconciliation", label: "Trust Account Reconciliation", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "fixed_assets", label: "Fixed Asset Register & Depreciation", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "investor_distributions", label: "Investor Distributions", folder: ACCOUNTING_REPORT_FOLDERS.distributions },
  { key: "profitability", label: "Profitability by Division, Country & Service", folder: ACCOUNTING_REPORT_FOLDERS.costs },
  { key: "closing_checklist", label: "Monthly Closing Checklist", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "checks_report", label: "Validation Checks (E1-E5 & controls)", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "revenue_analysis", label: "Revenue Analysis (division, country, service line)", folder: ACCOUNTING_REPORT_FOLDERS.pnl },
  { key: "commission_analysis", label: "Commission Analysis (gross, deduction, net)", folder: ACCOUNTING_REPORT_FOLDERS.commissions },
  { key: "expense_analysis", label: "Expense Analysis (composition & heatmap)", folder: ACCOUNTING_REPORT_FOLDERS.costs },
  { key: "cash_trust_analysis", label: "Cash & Trust Ring Analysis", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
  { key: "aging_analysis", label: "Aging Analysis (AR, AP, rent, commission)", folder: ACCOUNTING_REPORT_FOLDERS.invoices },
  { key: "reconciliation_health", label: "Reconciliation, Close & Control Health", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements },
] as const;

export const ACCOUNTING_REGISTER_TYPES = [
  "properties", "lettings", "rent_collection", "auctions", "expenses", "employees",
  "payroll", "suppliers", "clients", "countries", "banks", "tax", "reconciliation",
  "profitability", "commission", "revenue", "investor_distribution", "other",
] as const;

export const ACCOUNTING_STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  pending_approval: "Pending Approval",
  rejected: "Rejected",
  posted: "Posted",
  reversed: "Reversed",
};

export const BANK_ACCOUNT_OPTIONS = [
  { code: "MV-1001", label: "MV-1001 Bank - own operations (KES)" },
  { code: "MV-1002", label: "MV-1002 Bank - client funds account (trust)" },
  { code: "MV-1003", label: "MV-1003 Bank - landlord funds account (trust)" },
  { code: "MV-1004", label: "MV-1004 Bank - deposit / savings account" },
  { code: "MV-1005", label: "MV-1005 Mobile money (M-Pesa) wallet" },
  { code: "MV-1010", label: "MV-1010 Cash on hand" },
] as const;

export function formatAccountingMoney(value: unknown, currency = "KES"): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return `${currency} 0`;
  return `${currency} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}
