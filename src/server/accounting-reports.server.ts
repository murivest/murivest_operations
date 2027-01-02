import type { SupabaseClient } from "@supabase/supabase-js";
import type { CompanyLetterhead, ReportDocument, ReportSection } from "./accounting-pdf.server";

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

export type AccountingReportKey =
  | "cfo_dashboard" | "income_statement" | "balance_sheet" | "cash_flow"
  | "monthly_income_statement" | "trial_balance" | "prior_year_trial_balance"
  | "forecast_trial_balance" | "general_ledger" | "journal_listing"
  | "budget_vs_actual" | "cost_breakdown" | "commission_statement"
  | "payroll_summary" | "tax_report" | "invoice_ar_aging" | "ar_ap_aging" | "bank_reconciliation"
  | "trust_reconciliation" | "fixed_assets" | "investor_distributions"
  | "profitability" | "closing_checklist" | "checks_report"
  | "revenue_analysis" | "commission_analysis" | "expense_analysis"
  | "cash_trust_analysis" | "aging_analysis" | "reconciliation_health";

export const ACCOUNTING_REPORTS: {
  key: AccountingReportKey;
  label: string;
  folder: (typeof ACCOUNTING_REPORT_FOLDERS)[keyof typeof ACCOUNTING_REPORT_FOLDERS];
  description: string;
}[] = [
  { key: "cfo_dashboard", label: "CFO Dashboard", folder: ACCOUNTING_REPORT_FOLDERS.models, description: "KPIs, revenue by division/country, cash, trust and checks." },
  { key: "income_statement", label: "Income Statement / P&L", folder: ACCOUNTING_REPORT_FOLDERS.pnl, description: "Professional fees, direct costs, operating expenses and profit." },
  { key: "monthly_income_statement", label: "Monthly Income Statement", folder: ACCOUNTING_REPORT_FOLDERS.pnl, description: "Month-by-month revenue, costs, expenses and profit." },
  { key: "balance_sheet", label: "Balance Sheet / Statement of Financial Position", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Assets, liabilities, equity, trust funds and retained earnings." },
  { key: "cash_flow", label: "Cash Flow Statement (Indirect)", folder: ACCOUNTING_REPORT_FOLDERS.cashflow, description: "Operating, investing and financing cash movements." },
  { key: "trial_balance", label: "Trial Balance", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Posted debit, credit and balance by account for the period." },
  { key: "prior_year_trial_balance", label: "Prior-Year Trial Balance", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Prior-year snapshot / prior-year posted balances." },
  { key: "forecast_trial_balance", label: "Forecast Trial Balance", folder: ACCOUNTING_REPORT_FOLDERS.models, description: "Forecast trial balance snapshots." },
  { key: "general_ledger", label: "General Ledger", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Transaction listing by account." },
  { key: "journal_listing", label: "Journal Listing / Audit Trail", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "All journals with balance checks and status." },
  { key: "budget_vs_actual", label: "Budget vs Actual", folder: ACCOUNTING_REPORT_FOLDERS.budgets, description: "Budget compared with posted actuals." },
  { key: "cost_breakdown", label: "Cost Breakdown", folder: ACCOUNTING_REPORT_FOLDERS.costs, description: "Expenses by analysis group and reporting class." },
  { key: "commission_statement", label: "Commission Statement", folder: ACCOUNTING_REPORT_FOLDERS.commissions, description: "Commission ledger with basis, amount, status and employee." },
  { key: "invoice_ar_aging", label: "AR / Invoice Aging", folder: ACCOUNTING_REPORT_FOLDERS.invoices, description: "Receivables and invoice aging." },
  { key: "ar_ap_aging", label: "AR / AP Aging", folder: ACCOUNTING_REPORT_FOLDERS.invoices, description: "Receivables, payables and aging buckets." },
  { key: "payroll_summary", label: "Payroll Summary", folder: ACCOUNTING_REPORT_FOLDERS.payroll, description: "Salary, bonus and compensation records." },
  { key: "tax_report", label: "Tax Report (VAT, PAYE, NSSF, SHIF, Levy, WHT, Corporate)", folder: ACCOUNTING_REPORT_FOLDERS.tax, description: "Tax control account movements by month." },
  { key: "bank_reconciliation", label: "Bank Reconciliation", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Bank and mobile-money GL balances." },
  { key: "trust_reconciliation", label: "Trust Account Reconciliation", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Trust bank balances against client/landlord liabilities." },
  { key: "fixed_assets", label: "Fixed Asset Register & Depreciation", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Asset cost, accumulated depreciation and net book value." },
  { key: "investor_distributions", label: "Investor Distributions", folder: ACCOUNTING_REPORT_FOLDERS.distributions, description: "Dividend and distribution entries." },
  { key: "profitability", label: "Profitability by Division, Country & Service", folder: ACCOUNTING_REPORT_FOLDERS.costs, description: "Revenue, expenses and margin by dimension." },
  { key: "closing_checklist", label: "Monthly Closing Checklist", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Period close status and checks." },
  { key: "checks_report", label: "Validation Checks (E1-E5 & controls)", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "E1-E5, unbalanced, missing FX, unposted and trust checks." },
  { key: "revenue_analysis", label: "Revenue Analysis (division, country, service line)", folder: ACCOUNTING_REPORT_FOLDERS.pnl, description: "Revenue donut datasets by division, country and service line." },
  { key: "commission_analysis", label: "Commission Analysis (gross, deduction, net)", folder: ACCOUNTING_REPORT_FOLDERS.commissions, description: "Commission breakdown: gross commission, 30% letting deduction and net Murivest revenue." },
  { key: "expense_analysis", label: "Expense Analysis (composition and monthly heatmap)", folder: ACCOUNTING_REPORT_FOLDERS.costs, description: "Expense composition by category/account and monthly account variances." },
  { key: "cash_trust_analysis", label: "Cash & Trust Ring Analysis", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Own bank, trust bank, M-Pesa balances and trust coverage." },
  { key: "aging_analysis", label: "Aging Analysis (AR, AP, rent, commission)", folder: ACCOUNTING_REPORT_FOLDERS.invoices, description: "Aging ring and bar datasets and open item listings." },
  { key: "reconciliation_health", label: "Reconciliation, Close & Control Health", folder: ACCOUNTING_REPORT_FOLDERS.financial_statements, description: "Reconciliation gauge, journal balance health, close checklist, budget and tax status." },
] as const;

export type AccountingReportResult = ReportDocument & {
  reportKey: string;
  reportLabel: string;
  folder: string;
};

type Line = {
  journal_id: string; jv_no: string; journal_date: string; period_month: string;
  journal_description: string; status: string; journal_division: string | null; journal_country: string | null;
  reference: string | null; document: string | null; source_type: string | null; source_id: string | null;
  line_id: string; line_no: number; line_description: string; account_code: string;
  account_description: string; reporting_class: string; reporting_class_description: string;
  reporting_category: string; analysis_group: string | null; account_type: string;
  division: string | null; country: string | null; property_id: string | null; client_id: string | null;
  employee_id: string | null; supplier_id: string | null; currency: string; fx_rate: number;
  debit_txn: number; credit_txn: number; debit_kes: number; credit_kes: number;
};

async function fetchAll(admin: SupabaseClient, table: string, select = "*"): Promise<any[]> {
  const rows: any[] = [];
  const page = 1000;
  for (let from = 0; from < 50000; from += page) {
    const { data, error } = await admin.from(table).select(select).range(from, from + page - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return rows;
}

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function inRange(date: string | null | undefined, from: string, to: string): boolean {
  if (!date) return false;
  const day = date.slice(0, 10);
  return (!from || day >= from) && (!to || day <= to);
}

function classBalance(line: Line): number {
  if (line.reporting_category === "income") return num(line.credit_kes) - num(line.debit_kes);
  if (line.reporting_category === "asset" || line.reporting_category === "expense" || line.reporting_category === "distribution") {
    return num(line.debit_kes) - num(line.credit_kes);
  }
  // liability & equity: credit positive
  return num(line.credit_kes) - num(line.debit_kes);
}

function isPnL(line: Line): boolean {
  return ["income", "expense", "distribution"].includes(line.reporting_category);
}

export async function buildAccountingReport(
  admin: SupabaseClient,
  reportKey: string,
  options: { from?: string; to?: string; preparedBy?: string } = {},
): Promise<AccountingReportResult> {
  const report = ACCOUNTING_REPORTS.find((item) => item.key === reportKey);
  if (!report) throw new Error("Unknown accounting report.");
  const [settingsRows, linesAll, journalsRows, accounts, fixedAssets, budgets, registers, checksRows, snapshots, periods] =
    await Promise.all([
      fetchAll(admin, "accounting_settings"),
      fetchAll(admin, "accounting_journal_lines_full"),
      fetchAll(admin, "accounting_journals"),
      fetchAll(admin, "accounting_accounts"),
      fetchAll(admin, "accounting_fixed_assets"),
      fetchAll(admin, "accounting_budgets"),
      fetchAll(admin, "accounting_registers"),
      admin.rpc("accounting_validation_checks").then((r: any) => r.data ?? []),
      fetchAll(admin, "accounting_trial_balance_snapshots"),
      fetchAll(admin, "accounting_period_closes"),
    ]);
  const settings = settingsRows[0] ?? {};
  const year = Number(settings.reporting_year ?? new Date().getFullYear());
  const currentEnd = String(settings.current_period_end ?? new Date().toISOString().slice(0, 10));
  const to = options.to || currentEnd;
  const from = options.from || `${year}-01-01`;
  const posted = (linesAll as Line[]).filter((line) => line.status === "posted");
  const periodLines = posted.filter((line) => inRange(line.journal_date, from, to));
  const postedTo = posted.filter((line) => inRange(line.journal_date, "", to));
  const accountByCode = new Map(accounts.map((a: any) => [a.code, a]));
  const checks = checksRows as { code: string; severity: string; message: string; entity_ref: string }[];
  const label = options.from || options.to ? `${report.label} (${from} to ${to})` : report.label;
  const legalName = String(settings.legal_name || settings.business_name || "Murivest Group Ltd");
  const company: CompanyLetterhead = {
    legalName,
    tradingName: String(settings.trading_name || legalName),
    entityType: String(settings.entity_type || "real_estate_company"),
    kraPin: String(settings.kra_pin || "Registration pending"),
    brsRegistrationNumber: String(settings.brs_registration_number || "Registration pending"),
    vatRegistrationNumber: String(settings.vat_registration_number || "Registration pending"),
    registeredAddress: String(settings.registered_address || "Nairobi, Kenya"),
    physicalAddress: String(settings.physical_address || ""),
    phone: String(settings.phone || ""),
    email: String(settings.email || ""),
    website: String(settings.website || "murivest.com"),
    reportRef: `MV/${report.key.toUpperCase().replace(/_/g, "-")}/${to.replace(/-/g, "")}`,
    preparedBy: options.preparedBy || "Murivest Finance",
    periodLabel: `Period ${from} to ${to}`,
    dataSource: "Murivest_Group_Accounting.xlsx / posted double-entry journals (accounting_journal_lines_full)",
    confidentiality: "Confidential - Internal Management Accounts",
  };
  const complianceNotes =
    String(settings.compliance_notes || "").trim() ||
    "Prepared under the Kenyan Companies Act 2015 (where applicable), IFRS for SMEs / accrual basis, and KRA tax rules (VAT at 16%, PAYE, NSSF, SHIF, Affordable Housing Levy, withholding tax and corporate income tax at 30%). BRS registration, beneficial-ownership and statutory records are maintained. Trust funds held in designated trust bank accounts MV-1002 and MV-1003 are client/landlord monies and are excluded from revenue. Letting service-charge deductions (default 30%) are credited to MV-2006 until beneficiary settlement; auction buyer brokerage defaults to 2%. Amounts are in Kenyan Shillings (KES) unless otherwise stated.";

  const sections: ReportSection[] = [];

  const groupByClass = (lines: Line[]) => {
    const map = new Map<string, { code: string; description: string; category: string; amount: number }>();
    for (const line of lines) {
      const key = line.reporting_class;
      const existing = map.get(key) ?? {
        code: key,
        description: line.reporting_class_description || line.reporting_class,
        category: line.reporting_category,
        amount: 0,
      };
      existing.amount += classBalance(line);
      map.set(key, existing);
    }
    return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
  };

  const sumClass = (lines: Line[], cats: string[]) =>
    lines.filter((l) => cats.includes(l.reporting_category)).reduce((sum, l) => sum + classBalance(l), 0);

  const sumAccounts = (lines: Line[], codes: string[]) =>
    lines.filter((l) => codes.includes(l.account_code)).reduce((sum, l) => sum + num(l.debit_kes) - num(l.credit_kes), 0);

  const dashboard = () => {
    const revenue = sumClass(periodLines, ["income"]);
    const directCosts = periodLines
      .filter((l) => l.reporting_class === "I-02G")
      .reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
    const expenses = periodLines
      .filter((l) => l.reporting_category === "expense" && l.reporting_class !== "I-02G")
      .reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
    const profit = revenue - directCosts - expenses;
    const cash = sumAccounts(postedTo, ["MV-1001", "MV-1002", "MV-1003", "MV-1004", "MV-1005", "MV-1010"]);
    const ownCash = sumAccounts(postedTo, ["MV-1001", "MV-1004", "MV-1005", "MV-1010"]);
    const ar = sumAccounts(postedTo, ["MV-1020", "MV-1021"]);
    const ap = -sumAccounts(postedTo, ["MV-2001", "MV-2004"]);
    const trustBank = sumAccounts(postedTo, ["MV-1002", "MV-1003"]);
    const trustLiab = -sumAccounts(postedTo, ["MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"]);
    sections.push({
      title: "Key performance indicators",
      columns: ["KPI", "Value (KES)"],
      widths: [2, 1],
      rows: [
        ["Revenue (period)", revenue],
        ["Direct transaction costs", directCosts],
        ["Operating expenses", expenses],
        ["Net profit / (loss)", profit],
        ["Cash & bank (including trust)", cash],
        ["Own cash & bank", ownCash],
        ["Trade receivables", ar],
        ["Trade payables", ap],
        ["Trust bank balances", trustBank],
        ["Trust liabilities", trustLiab],
        ["Trust reconciliation gap", trustBank - trustLiab],
        ["Net assets (book)", -sumAccounts(postedTo, accounts.filter((a: any) => a.account_type === "asset").map((a: any) => a.code))],
        ["Net assets (liabilities+equity)", -sumAccounts(postedTo, accounts.filter((a: any) => ["liability", "equity"].includes(a.account_type)).map((a: any) => a.code)) + profit],
      ],
    });
    const byDivision = new Map<string, number>();
    const byCountry = new Map<string, number>();
    for (const l of periodLines.filter((x) => x.reporting_category === "income")) {
      const div = l.division || "Unassigned";
      const ctry = l.country || "Unassigned";
      byDivision.set(div, (byDivision.get(div) ?? 0) + classBalance(l));
      byCountry.set(ctry, (byCountry.get(ctry) ?? 0) + classBalance(l));
    }
    sections.push({
      title: "Revenue by division",
      columns: ["Division", "Revenue (KES)"],
      rows: [...byDivision.entries()].sort((a, b) => b[1] - a[1]),
    });
    sections.push({
      title: "Revenue by country",
      columns: ["Country", "Revenue (KES)"],
      rows: [...byCountry.entries()].sort((a, b) => b[1] - a[1]),
    });
    sections.push({
      title: "Compliance & control checks",
      columns: ["Code", "Severity", "Message"],
      widths: [1, 1, 3],
      rows: checks.map((c) => [c.code, c.severity, c.message]),
    });
  };

  const incomeStatement = (lines: Line[], title = "Income statement") => {
    const classes = groupByClass(lines);
    const income = classes.filter((c) => c.category === "income");
    const direct = classes.filter((c) => c.code === "I-02G" || c.category === "expense" && c.code === "I-02G");
    const operating = classes.filter((c) => c.category === "expense" && c.code !== "I-02G");
    const revenue = income.reduce((s, c) => s + c.amount, 0);
    const directCost = direct.reduce((s, c) => s + c.amount, 0);
    const operatingCost = operating.reduce((s, c) => s + c.amount, 0);
    const gross = revenue - directCost;
    const operatingProfit = gross - operatingCost;
    sections.push({
      title: `${title} - ${from} to ${to}`,
      columns: ["Class", "Description", "Amount (KES)"],
      widths: [1, 3, 1],
      rows: [
        ...income.map((c) => [c.code, c.description, c.amount]),
        ["", "Total revenue", revenue],
        ...direct.map((c) => [c.code, c.description, c.amount]),
        ["", "Gross profit", gross],
        ...operating.map((c) => [c.code, c.description, c.amount]),
        ["", "Total operating expenses", operatingCost],
        ["", "Operating profit / (loss)", operatingProfit],
      ],
    });
  };

  switch (report.key) {
    case "cfo_dashboard":
      dashboard();
      break;
    case "income_statement":
      incomeStatement(periodLines, "Income statement");
      break;
    case "monthly_income_statement": {
      const months = [...new Set(periodLines.map((l) => l.period_month.slice(0, 7)))].sort();
      sections.push({
        title: `Monthly income statement - ${from} to ${to}`,
        columns: ["Month", "Revenue", "Direct costs", "Operating expenses", "Net profit / (loss)"],
        rows: months.map((month) => {
          const lines = posted.filter((l) => l.period_month.slice(0, 7) === month && isPnL(l));
          const revenue = sumClass(lines, ["income"]);
          const direct = lines.filter((l) => l.reporting_class === "I-02G").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
          const expenses = lines.filter((l) => l.reporting_category === "expense" && l.reporting_class !== "I-02G").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
          return [month, revenue, direct, expenses, revenue - direct - expenses];
        }),
      });
      break;
    }
    case "balance_sheet": {
      const classes = groupByClass(postedTo);
      const assets = classes.filter((c) => c.category === "asset");
      const liabilities = classes.filter((c) => c.category === "liability");
      const equity = classes
        .filter((c) => c.category === "equity" || c.category === "distribution")
        .map((c) => (c.category === "distribution" ? { ...c, amount: -c.amount } : c));
      const profit = sumClass(postedTo.filter((l) => isPnL(l) && ["income", "expense"].includes(l.reporting_category)), ["income"]) -
        postedTo.filter((l) => l.reporting_category === "expense").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
      sections.push({
        title: `Balance sheet as at ${to}`,
        columns: ["Class", "Description", "Amount (KES)"],
        widths: [1, 3, 1],
        rows: [
          ["ASSETS", "", ""],
          ...assets.map((c) => [c.code, c.description, c.amount]),
          ["", "Total assets", assets.reduce((s, c) => s + c.amount, 0)],
          ["LIABILITIES", "", ""],
          ...liabilities.map((c) => [c.code, c.description, c.amount]),
          ["", "Total liabilities", liabilities.reduce((s, c) => s + c.amount, 0)],
          ["EQUITY", "", ""],
          ...equity.map((c) => [c.code, c.description, c.amount]),
          ["", "Current period profit / (loss)", profit],
          ["", "Total equity", equity.reduce((s, c) => s + c.amount, 0) + profit],
          ["", "Total liabilities & equity", liabilities.reduce((s, c) => s + c.amount, 0) + equity.reduce((s, c) => s + c.amount, 0) + profit],
        ],
      });
      break;
    }
    case "cash_flow": {
      const revenue = sumClass(periodLines, ["income"]);
      const costs = periodLines.filter((l) => l.reporting_category === "expense").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
      const profit = revenue - costs;
      const dep = periodLines.filter((l) => ["MV-6801", "MV-6802", "MV-6803", "MV-6804"].includes(l.account_code)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
      const receivablesMovement = sumAccounts(periodLines, ["MV-1020", "MV-1021"]);
      const payablesMovement = sumAccounts(periodLines, ["MV-2001", "MV-2004"]);
      const trustMovement = sumAccounts(periodLines, ["MV-1002", "MV-1003"]);
      const trustLiabMovement = sumAccounts(periodLines, ["MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"]);
      const investing = periodLines.filter((l) => ["MV-1030", "MV-1031", "MV-1032", "MV-1033"].includes(l.account_code)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
      const financing = sumAccounts(periodLines, ["MV-2019", "MV-2020", "MV-2021", "MV-3001", "MV-3002", "MV-6910"]);
      const netCash = sumAccounts(periodLines, ["MV-1001", "MV-1002", "MV-1003", "MV-1004", "MV-1005", "MV-1010"]);
      sections.push({
        title: `Cash flow statement (indirect) - ${from} to ${to}`,
        columns: ["Cash flow line", "Amount (KES)"],
        widths: [3, 1],
        rows: [
          ["Operating activities", ""],
          ["Profit / (loss) for the period", profit],
          ["Depreciation & amortisation (non-cash)", dep],
          ["Change in receivables", -receivablesMovement],
          ["Change in payables", -payablesMovement],
          ["Movement in trust funds (net)", trustMovement + trustLiabMovement],
          ["Net cash from operating activities", profit + dep - receivablesMovement - payablesMovement],
          ["Investing activities", ""],
          ["Purchase of fixed assets", -investing],
          ["Net cash used in investing activities", -investing],
          ["Financing activities", ""],
          ["Loans, capital & financing movements", -financing],
          ["Net cash from financing activities", -financing],
          ["Net movement in cash & cash equivalents", netCash],
        ],
      });
      break;
    }
    case "trial_balance": {
      const groups = new Map<string, { account: string; desc: string; cls: string; debit: number; credit: number; balance: number }>();
      for (const l of periodLines) {
        const g = groups.get(l.account_code) ?? { account: l.account_code, desc: l.account_description, cls: l.reporting_class, debit: 0, credit: 0, balance: 0 };
        g.debit += num(l.debit_kes); g.credit += num(l.credit_kes); g.balance += num(l.debit_kes) - num(l.credit_kes);
        groups.set(l.account_code, g);
      }
      const rows = [...groups.values()].sort((a, b) => a.account.localeCompare(b.account));
      const debit = rows.reduce((s, r) => s + r.debit, 0);
      const credit = rows.reduce((s, r) => s + r.credit, 0);
      sections.push({
        title: `Trial balance - ${from} to ${to}`,
        columns: ["Account", "Description", "Class", "Debit (KES)", "Credit (KES)", "Balance (KES)"],
        widths: [1, 3, 1, 1, 1, 1],
        rows: [...rows.map((r) => [r.account, r.desc, r.cls, r.debit, r.credit, r.balance]), ["", "TOTAL", "", debit, credit, debit - credit]],
      });
      break;
    }
    case "prior_year_trial_balance":
    case "forecast_trial_balance": {
      const type = report.key === "prior_year_trial_balance" ? "prior_year" : "forecast";
      const rows = (snapshots as any[]).filter((s) => s.tb_type === type && inRange(s.period_month, "", to));
      sections.push({
        title: `${label} as at ${to}`,
        columns: ["Account", "Description", "Month", "Amount (KES)"],
        rows: rows.map((s) => [s.account_code, accountByCode.get(s.account_code)?.description ?? "", String(s.period_month).slice(0, 7), num(s.amount_kes)]),
      });
      break;
    }
    case "general_ledger": {
      sections.push({
        title: `General ledger - ${from} to ${to}`,
        columns: ["Date", "JV No", "Account", "Description", "Division", "Country", "Debit (KES)", "Credit (KES)"],
        widths: [0.9, 0.9, 0.9, 3, 1, 1, 1, 1],
        rows: periodLines
          .slice()
          .sort((a, b) => a.account_code.localeCompare(b.account_code) || a.journal_date.localeCompare(b.journal_date) || a.jv_no.localeCompare(b.jv_no))
          .map((l) => [l.journal_date, l.jv_no, l.account_code, l.line_description || l.journal_description, l.division || "", l.country || "", num(l.debit_kes), num(l.credit_kes)]),
      });
      break;
    }
    case "journal_listing": {
      const list = (journalsRows as any[])
        .filter((j) => inRange(j.journal_date, from, to))
        .sort((a, b) => String(b.journal_date).localeCompare(String(a.journal_date)));
      sections.push({
        title: `Journal listing - ${from} to ${to}`,
        columns: ["JV No", "Date", "Status", "Description", "Division", "Country", "Debit (KES)", "Credit (KES)", "Check"],
        widths: [0.8, 0.9, 1, 3, 1, 1, 1, 1, 0.8],
        rows: list.map((j) => {
          const jl = (linesAll as Line[]).filter((l) => l.journal_id === j.id && l.status === "posted");
          const debit = jl.reduce((s, l) => s + num(l.debit_kes), 0);
          const credit = jl.reduce((s, l) => s + num(l.credit_kes), 0);
          return [j.jv_no, j.journal_date, j.status, j.description, j.division || "", j.country || "", debit, credit, j.status === "posted" ? (Math.abs(debit - credit) < 0.01 ? "OK" : "UNBALANCED") : j.status];
        }),
      });
      break;
    }
    case "budget_vs_actual": {
      const actualMap = new Map<string, number>();
      for (const l of periodLines.filter((x) => isPnL(x))) {
        actualMap.set(l.account_code, (actualMap.get(l.account_code) ?? 0) + num(l.debit_kes) - num(l.credit_kes));
      }
      const rows = (budgets as any[])
        .filter((b) => inRange(b.period_month, from, to))
        .map((b) => {
          const actual = Math.abs(actualMap.get(b.account_code) ?? 0);
          const budget = num(b.budget_amount_kes);
          return [String(b.period_month).slice(0, 7), b.account_code, accountByCode.get(b.account_code)?.description ?? "", budget, actual, actual - budget, budget ? `${Math.round((actual / budget) * 100)}%` : ""];
        });
      sections.push({ title: `Budget vs actual - ${from} to ${to}`, columns: ["Month", "Account", "Description", "Budget (KES)", "Actual (KES)", "Variance", "Utilisation"], rows });
      break;
    }
    case "cost_breakdown": {
      const map = new Map<string, { group: string; cls: string; amount: number }>();
      for (const l of periodLines.filter((x) => x.reporting_category === "expense")) {
        const key = `${l.analysis_group ?? "Unassigned"}|${l.reporting_class}`;
        const row = map.get(key) ?? { group: l.analysis_group ?? "Unassigned", cls: l.reporting_class_description, amount: 0 };
        row.amount += num(l.debit_kes) - num(l.credit_kes);
        map.set(key, row);
      }
      sections.push({
        title: `Cost breakdown - ${from} to ${to}`,
        columns: ["Analysis group", "Reporting class", "Amount (KES)"],
        rows: [...map.values()].sort((a, b) => b.amount - a.amount).map((r) => [r.group, r.cls, r.amount]),
      });
      break;
    }
    case "commission_statement": {
      const [ledger, profiles, deals] = await Promise.all([
        fetchAll(admin, "commission_ledger"),
        fetchAll(admin, "profiles", "id, full_name, email"),
        fetchAll(admin, "deals", "id, deal_ref, title"),
      ]);
      const profileMap = new Map(profiles.map((p: any) => [p.id, p.full_name || p.email]));
      const dealMap = new Map(deals.map((d: any) => [d.id, d]));
      sections.push({
        title: `Commission statement - ${from} to ${to}`,
        columns: ["Employee", "Deal", "Attributed revenue (KES)", "Basis", "Commission base (KES)", "Rate", "Commission (KES)", "Status", "Agreement"],
        widths: [1.4, 1.2, 1, 1.2, 1, 0.6, 1, 1, 1],
        rows: (ledger as any[])
          .filter((l) => inRange(l.created_at, from, to))
          .map((l) => [profileMap.get(l.user_id) ?? l.user_id, dealMap.get(l.deal_id)?.deal_ref ?? l.deal_id, num(l.reporting_attributed_revenue_kes), l.commission_basis, num(l.commission_base_kes), `${(num(l.commission_rate) * 100).toFixed(2)}%`, num(l.reporting_commission_amount_kes), l.status, l.agreement_version]),
      });
      break;
    }
    case "invoice_ar_aging":
    case "ar_ap_aging": {
      const arLines = postedTo.filter((l) => ["MV-1020", "MV-1021"].includes(l.account_code));
      const apLines = postedTo.filter((l) => ["MV-2001", "MV-2004"].includes(l.account_code));
      const today = new Date(to);
      const ageBucket = (date: string) => {
        const days = Math.max(0, Math.floor((today.getTime() - new Date(date).getTime()) / 86400000));
        return days <= 30 ? "0-30 days" : days <= 60 ? "31-60 days" : days <= 90 ? "61-90 days" : "90+ days";
      };
      const rows = [
        ...arLines.map((l) => [l.journal_date, l.jv_no, l.account_code, l.line_description || l.journal_description, l.reference || "", num(l.debit_kes) - num(l.credit_kes), ageBucket(l.journal_date)]),
        ...apLines.map((l) => [l.journal_date, l.jv_no, l.account_code, l.line_description || l.journal_description, l.reference || "", num(l.debit_kes) - num(l.credit_kes), ageBucket(l.journal_date)]),
      ];
      sections.push({
        title: `${report.label} as at ${to}`,
        columns: ["Date", "JV No", "Account", "Description", "Reference", "Balance (KES)", "Aging bucket"],
        widths: [1, 1, 1, 3, 1.3, 1, 1],
        rows,
      });
      break;
    }
    case "payroll_summary": {
      const [records, profiles] = await Promise.all([
        fetchAll(admin, "compensation_records"),
        fetchAll(admin, "profiles", "id, full_name, email"),
      ]);
      const profileMap = new Map(profiles.map((p: any) => [p.id, p.full_name || p.email]));
      sections.push({
        title: `Payroll & compensation summary - ${from} to ${to}`,
        columns: ["Employee", "Category", "Title", "Period", "Amount", "Currency", "Status", "Payment ref"],
        rows: (records as any[])
          .filter((r) => inRange(r.period_start || r.created_at, from, to))
          .map((r) => [profileMap.get(r.user_id) ?? r.user_id, r.category, r.title, r.period_start ? `${r.period_start} to ${r.period_end ?? ""}` : "", num(r.amount), r.currency, r.status, r.payment_reference ?? ""]),
      });
      break;
    }
    case "tax_report": {
      const taxAccounts = ["MV-2011", "MV-2012", "MV-2013", "MV-2014", "MV-2015", "MV-2016", "MV-2017", "MV-1025"];
      const months = [...new Set(periodLines.map((l) => l.period_month.slice(0, 7)))].sort();
      sections.push({
        title: `Tax control accounts - ${from} to ${to}`,
        columns: ["Month", ...taxAccounts.map((c) => `${c} ${accountByCode.get(c)?.description?.slice(0, 18) ?? ""}`)],
        rows: months.map((month) => [
          month,
          ...taxAccounts.map((code) => {
            const lines = posted.filter((l) => l.period_month.slice(0, 7) === month && l.account_code === code);
            return lines.reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
          }),
        ]),
      });
      break;
    }
    case "bank_reconciliation": {
      const bankCodes = ["MV-1001", "MV-1002", "MV-1003", "MV-1004", "MV-1005", "MV-1010"];
      sections.push({
        title: `Bank & mobile-money reconciliation as at ${to}`,
        columns: ["Account", "Description", "Type", "Book balance (KES)", "Last movement"],
        rows: bankCodes.map((code) => {
          const lines = postedTo.filter((l) => l.account_code === code);
          const last = lines.map((l) => l.journal_date).sort().at(-1) ?? "";
          const a = accountByCode.get(code) as any;
          return [code, a?.description ?? "", code === "MV-1002" || code === "MV-1003" ? "Trust" : "Own", sumAccounts(lines, [code]), last];
        }),
      });
      break;
    }
    case "trust_reconciliation": {
      const trustBank = sumAccounts(postedTo, ["MV-1002", "MV-1003"]);
      const trustLiabilities = sumAccounts(postedTo, ["MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"]);
      const rows = [
        ["MV-1002", "Client funds bank account (trust)", sumAccounts(postedTo, ["MV-1002"])],
        ["MV-1003", "Landlord funds bank account (trust)", sumAccounts(postedTo, ["MV-1003"])],
        ["", "Total trust bank balances", trustBank],
        ["MV-2006", "Service charge payable (lettings 30% deduction)", sumAccounts(postedTo, ["MV-2006"])],
        ["MV-2007", "Landlord rental funds payable", sumAccounts(postedTo, ["MV-2007"])],
        ["MV-2008", "Client funds payable", sumAccounts(postedTo, ["MV-2008"])],
        ["MV-2009", "Tenant deposits held", sumAccounts(postedTo, ["MV-2009"])],
        ["MV-2010", "Refundable deposits received", sumAccounts(postedTo, ["MV-2010"])],
        ["", "Total trust liabilities", trustLiabilities],
        ["", "Trust reconciliation gap", trustBank + trustLiabilities],
      ];
      sections.push({ title: `Trust account reconciliation as at ${to}`, columns: ["Account", "Description", "Balance (KES)"], rows });
      break;
    }
    case "fixed_assets": {
      sections.push({
        title: `Fixed asset register & depreciation as at ${to}`,
        columns: ["Asset", "Description", "Acquisition date", "Cost (KES)", "Useful life (yrs)", "Accumulated depreciation", "Net book value", "Status"],
        widths: [0.8, 2.5, 1, 1, 0.7, 1.2, 1.2, 0.8],
        rows: (fixedAssets as any[]).map((a) => {
          const cost = num(a.cost_kes);
          const accum = num(a.accumulated_depreciation_kes);
          return [a.asset_code, a.description, a.acquisition_date, cost, a.useful_life_years, accum, cost - accum, a.status];
        }),
      });
      break;
    }
    case "investor_distributions": {
      const lines = postedTo.filter((l) => l.account_code === "MV-6910");
      sections.push({
        title: `Investor distributions - ${from} to ${to}`,
        columns: ["Date", "JV No", "Description", "Reference", "Amount (KES)"],
        rows: lines.map((l) => [l.journal_date, l.jv_no, l.line_description || l.journal_description, l.reference || "", num(l.debit_kes) - num(l.credit_kes)]),
      });
      break;
    }
    case "profitability": {
      const dims = [
        { key: "division" as const, label: "Division" },
        { key: "country" as const, label: "Country" },
        { key: "analysis_group" as const, label: "Service line / analysis group" },
        { key: "property_id" as const, label: "Property" },
        { key: "client_id" as const, label: "Client" },
      ];
      for (const dim of dims) {
        const map = new Map<string, { name: string; revenue: number; cost: number }>();
        for (const l of periodLines.filter((x) => isPnL(x))) {
          const name = (l[dim.key] as string | null) || "Unassigned";
          const row = map.get(name) ?? { name, revenue: 0, cost: 0 };
          if (l.reporting_category === "income") row.revenue += num(l.credit_kes) - num(l.debit_kes);
          else row.cost += num(l.debit_kes) - num(l.credit_kes);
          map.set(name, row);
        }
        sections.push({
          title: `Profitability by ${dim.label}`,
          columns: [dim.label, "Revenue (KES)", "Costs (KES)", "Margin (KES)"],
          rows: [...map.values()].sort((a, b) => b.revenue - a.revenue).map((r) => [r.name, r.revenue, r.cost, r.revenue - r.cost]),
        });
      }
      break;
    }
    case "closing_checklist": {
      sections.push({
        title: `Monthly closing checklist - ${to.slice(0, 7)}`,
        columns: ["Period", "Status", "Closed at", "Items"],
        rows: (periods as any[]).map((p) => [String(p.period_month).slice(0, 7), p.status, p.closed_at ?? "", JSON.stringify(p.checklist ?? {})]),
      });
      sections.push({
        title: "Outstanding control checks",
        columns: ["Code", "Severity", "Message"],
        rows: checks.map((c) => [c.code, c.severity, c.message]),
      });
      break;
    }
    case "checks_report": {
      sections.push({
        title: `Validation checks as at ${new Date().toISOString().slice(0, 10)}`,
        columns: ["Code", "Severity", "Message", "Entity"],
        widths: [1, 0.8, 4, 1.5],
        rows: checks.map((c) => [c.code, c.severity, c.message, c.entity_ref]),
      });
      sections.push({
        title: "Error code reference",
        columns: ["Code", "Meaning"],
        rows: [
          ["E1", "Trial balance does not balance"],
          ["E2", "Missing reporting key / analysis group"],
          ["E3", "Account not in chart"],
          ["E4", "Blank reporting class"],
          ["E5", "Duplicate reporting class / key"],
        ],
      });
      break;
    }
    case "revenue_analysis": {
      const revenueLines = periodLines.filter((l) => l.reporting_category === "income");
      const totalRevenue = revenueLines.reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
      const divisionBucket = (value: string | null) => {
        const v = (value || "").toLowerCase();
        if (v.includes("research")) return "Research";
        if (v.includes("invest")) return "Investor Suite";
        if (v.includes("property") || v.includes("lett") || v.includes("rent") || v.includes("management")) return "Property Management";
        if (v.includes("advis") || v.includes("consult") || v.includes("valuation")) return "Advisory";
        if (v.includes("broker") || v.includes("auction") || v.includes("sale") || v.includes("transaction") || v.includes("commission")) return "Brokerage";
        return value || "Other";
      };
      const countryBucket = (value: string | null) => {
        const v = (value || "").toLowerCase();
        if (v.includes("kenya") || v.includes("nairobi")) return "Kenya";
        if (v.includes("united kingdom") || v === "uk" || v.includes("london") || v.includes("britain")) return "United Kingdom";
        if (v.includes("uae") || v.includes("emirat") || v.includes("dubai") || v.includes("abu dhabi")) return "UAE";
        return "Other";
      };
      const aggregate = (keyFn: (l: Line) => string) => {
        const map = new Map<string, number>();
        for (const l of revenueLines) {
          const key = keyFn(l);
          map.set(key, (map.get(key) ?? 0) + num(l.credit_kes) - num(l.debit_kes));
        }
        return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([name, amount]) => [name, amount, totalRevenue ? `${((amount / totalRevenue) * 100).toFixed(1)}%` : "0%"]);
      };
      sections.push({
        title: `Revenue analysis - ${from} to ${to}`,
        columns: ["Metric", "Value (KES)"],
        rows: [["Total revenue", totalRevenue], ["Posted revenue lines", revenueLines.length]],
      });
      sections.push({ title: "Revenue by division", columns: ["Division", "Revenue (KES)", "Share"], rows: aggregate((l) => divisionBucket(l.division)) });
      sections.push({ title: "Revenue by country", columns: ["Country", "Revenue (KES)", "Share"], rows: aggregate((l) => countryBucket(l.country)) });
      sections.push({ title: "Revenue by service line / analysis group", columns: ["Service line", "Revenue (KES)", "Share"], rows: aggregate((l) => l.analysis_group || "Other") });
      const monthly = new Map<string, number>();
      for (const l of revenueLines) {
        const m = l.period_month.slice(0, 7);
        monthly.set(m, (monthly.get(m) ?? 0) + num(l.credit_kes) - num(l.debit_kes));
      }
      sections.push({ title: "Monthly revenue", columns: ["Month", "Revenue (KES)"], rows: [...monthly.entries()].sort() });
      break;
    }
    case "commission_analysis": {
      const commissionLines = periodLines.filter((l) => l.reporting_class === "I-01G");
      const netCommission = commissionLines.reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
      const deductionCredits = periodLines
        .filter((l) => l.account_code === "MV-2006")
        .reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
      const lettingCommission = commissionLines
        .filter((l) => ["MV-4003", "MV-4006"].includes(l.account_code))
        .reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
      const auctionCommission = commissionLines
        .filter((l) => l.account_code === "MV-4005")
        .reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
      const otherCommission = netCommission - lettingCommission - auctionCommission;
      const commissionPayable = postedTo
        .filter((l) => l.account_code === "MV-2003")
        .reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
      const gross = netCommission + Math.max(0, deductionCredits);
      sections.push({
        title: `Commission split - ${from} to ${to}`,
        columns: ["Component", "Amount (KES)"],
        rows: [
          ["Gross commission (net revenue + service-charge deduction)", gross],
          ["Service-charge deduction credited to MV-2006 (default 30%)", Math.max(0, deductionCredits)],
          ["Net Murivest commission revenue", netCommission],
          ["Letting / tenant placement commission", lettingCommission],
          ["Auction buyer brokerage", auctionCommission],
          ["Other brokerage / advisory commission", otherCommission],
          ["Accrued commission payable (MV-2003 balance)", commissionPayable],
        ],
      });
      const byProperty = new Map<string, number>();
      for (const l of commissionLines.filter((x) => ["MV-4003", "MV-4006"].includes(x.account_code))) {
        const key = l.property_id || "Unassigned";
        byProperty.set(key, (byProperty.get(key) ?? 0) + num(l.credit_kes) - num(l.debit_kes));
      }
      sections.push({
        title: "Letting commission split by property",
        columns: ["Property / reference", "Net letting commission (KES)"],
        rows: [...byProperty.entries()].sort((a, b) => b[1] - a[1]),
      });
      const [ledger, payments] = await Promise.all([fetchAll(admin, "commission_ledger"), fetchAll(admin, "commission_payments")]);
      const paidByLedger = new Map<string, number>();
      for (const p of payments.filter((x: any) => x.status === "recorded")) {
        paidByLedger.set(p.commission_ledger_id, (paidByLedger.get(p.commission_ledger_id) ?? 0) + num(p.amount));
      }
      const outstanding = ledger
        .filter((l: any) => ["approved", "partially_paid", "eligible"].includes(l.status))
        .reduce((s: number, l: any) => s + Math.max(0, num(l.reporting_commission_amount_kes) - (paidByLedger.get(l.id) ?? 0)), 0);
      sections.push({
        title: "Commission ledger & payable",
        columns: ["Metric", "Value (KES)"],
        rows: [
          ["Commission ledger entries", ledger.length],
          ["Outstanding commission payable (approved/partially paid/eligible)", outstanding],
        ],
      });
      break;
    }
    case "expense_analysis": {
      const expenseLines = periodLines.filter((l) => l.reporting_category === "expense");
      const expenseBucket = (l: Line) => {
        const group = (l.analysis_group || "").toLowerCase();
        const desc = (l.account_description || "").toLowerCase();
        if (l.reporting_class === "I-02G") return "Direct transaction costs";
        if (group.includes("payroll") || group.includes("human") || desc.includes("salar") || desc.includes("wage") || desc.includes("commission")) return "Payroll";
        if (group.includes("technology") || desc.includes("software") || desc.includes("hosting") || desc.includes("website")) return "Technology";
        if (group.includes("marketing") || desc.includes("marketing") || desc.includes("advertis")) return "Marketing";
        if (group.includes("professional") || group.includes("compliance") || desc.includes("audit") || desc.includes("legal") || desc.includes("insurance")) return "Professional & compliance";
        if (group.includes("office") || group.includes("admin") || group.includes("rent") || group.includes("utilit") || group.includes("bank")) return "Office & administration";
        return "Other operating expenses";
      };
      const composition = new Map<string, number>();
      for (const l of expenseLines) {
        const key = expenseBucket(l);
        composition.set(key, (composition.get(key) ?? 0) + num(l.debit_kes) - num(l.credit_kes));
      }
      const totalExpense = [...composition.values()].reduce((s, v) => s + v, 0);
      sections.push({
        title: `Expense composition - ${from} to ${to}`,
        columns: ["Category", "Amount (KES)", "Share"],
        rows: [...composition.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v, totalExpense ? `${((v / totalExpense) * 100).toFixed(1)}%` : "0%"]),
      });
      const accountMap = new Map<string, { desc: string; amount: number }>();
      for (const l of expenseLines) {
        const row = accountMap.get(l.account_code) ?? { desc: l.account_description, amount: 0 };
        row.amount += num(l.debit_kes) - num(l.credit_kes);
        accountMap.set(l.account_code, row);
      }
      sections.push({
        title: "Expenses by account",
        columns: ["Account", "Description", "Amount (KES)"],
        widths: [1, 3, 1],
        rows: [...accountMap.entries()].sort((a, b) => b[1].amount - a[1].amount).map(([code, v]) => [code, v.desc, v.amount]),
      });
      const topAccounts = [...accountMap.entries()].sort((a, b) => b[1].amount - a[1].amount).slice(0, 12).map(([code]) => code);
      const months = [...new Set(periodLines.map((l) => l.period_month.slice(0, 7)))].sort();
      sections.push({
        title: "Monthly expense heatmap (account x month, KES)",
        columns: ["Account", "Description", ...months],
        rows: topAccounts.map((code) => [
          code,
          accountMap.get(code)?.desc ?? "",
          ...months.map((m) => expenseLines.filter((l) => l.account_code === code && l.period_month.slice(0, 7) === m).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0)),
        ]),
      });
      break;
    }
    case "cash_trust_analysis": {
      const balances = (codes: string[]) =>
        postedTo.filter((l) => codes.includes(l.account_code)).reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
      const ownBank = balances(["MV-1001", "MV-1004", "MV-1010"]);
      const mpesa = balances(["MV-1005"]);
      const trustBank = balances(["MV-1002", "MV-1003"]);
      const trustLiabilities = -balances(["MV-2006", "MV-2007", "MV-2008", "MV-2009", "MV-2010"]);
      sections.push({
        title: `Cash & trust rings as at ${to}`,
        columns: ["Metric", "Amount (KES)"],
        rows: [
          ["Own bank accounts (MV-1001/MV-1004/MV-1010)", ownBank],
          ["Mobile money / M-Pesa wallet (MV-1005)", mpesa],
          ["Trust bank accounts (MV-1002/MV-1003)", trustBank],
          ["Trust liabilities - client/landlord funds (MV-2006 to MV-2010)", trustLiabilities],
          ["Trust coverage gap (trust bank - trust liabilities)", trustBank - trustLiabilities],
          ["Trust coverage ratio", trustLiabilities ? trustBank / trustLiabilities : 0],
        ],
      });
      const codes = ["MV-1001","MV-1002","MV-1003","MV-1004","MV-1005","MV-1010","MV-2006","MV-2007","MV-2008","MV-2009","MV-2010"];
      sections.push({
        title: "Cash and trust accounts detail",
        columns: ["Account", "Description", "Type", "Balance (KES)"],
        widths: [1, 3, 1, 1],
        rows: codes.map((code) => {
          const a = accountByCode.get(code) as any;
          return [code, a?.description ?? code, a?.is_trust ? "Trust" : code.startsWith("MV-2") ? "Trust liability" : "Own cash", balances([code])];
        }),
      });
      break;
    }
    case "aging_analysis": {
      const asOf = new Date(to);
      const bucketOf = (date: string) => {
        const days = Math.max(0, Math.floor((asOf.getTime() - new Date(date).getTime()) / 86400000));
        return days <= 30 ? "Current (0-30)" : days <= 60 ? "31-60 days" : days <= 90 ? "61-90 days" : "90+ days";
      };
      const ageBalances = (codes: string[]) => {
        const map = new Map<string, number>();
        for (const l of postedTo.filter((x) => codes.includes(x.account_code))) {
          const b = num(l.debit_kes) - num(l.credit_kes);
          if (Math.abs(b) < 0.01) continue;
          const bucket = bucketOf(l.journal_date);
          map.set(bucket, (map.get(bucket) ?? 0) + b);
        }
        return map;
      };
      const ar = ageBalances(["MV-1020", "MV-1021"]);
      const ap = ageBalances(["MV-2001", "MV-2004"]);
      const buckets = ["Current (0-30)", "31-60 days", "61-90 days", "90+ days"];
      sections.push({
        title: `AR / AP aging as at ${to}`,
        columns: ["Aging bucket", "AR balance (KES)", "AP balance (KES)"],
        rows: buckets.map((b) => [b, ar.get(b) ?? 0, -(ap.get(b) ?? 0)]),
      });
      const itemRows = (codes: string[], label2: string) => postedTo
        .filter((l) => codes.includes(l.account_code) && Math.abs(num(l.debit_kes) - num(l.credit_kes)) > 0.01)
        .map((l) => [label2, l.journal_date, l.jv_no, l.account_code, l.line_description || l.journal_description, num(l.debit_kes) - num(l.credit_kes), bucketOf(l.journal_date)]);
      sections.push({
        title: "AR open items",
        columns: ["Type", "Date", "JV No", "Account", "Description", "Balance (KES)", "Bucket"],
        rows: itemRows(["MV-1020", "MV-1021"], "AR"),
      });
      sections.push({
        title: "AP open items",
        columns: ["Type", "Date", "JV No", "Account", "Description", "Balance (KES)", "Bucket"],
        rows: itemRows(["MV-2001", "MV-2004"], "AP"),
      });
      const rentRegister = registers.filter((r: any) => r.register_type === "rent_collection" && r.status === "active");
      sections.push({
        title: "Rent collection register aging",
        columns: ["Date", "Reference", "Description", "Amount (KES)", "Bucket"],
        rows: rentRegister.map((r: any) => [r.entry_date, r.reference || "", r.description, num(r.amount_kes), bucketOf(String(r.entry_date))]),
      });
      const [ledger, payments] = await Promise.all([fetchAll(admin, "commission_ledger"), fetchAll(admin, "commission_payments")]);
      const paid = new Map<string, number>();
      for (const p of payments.filter((x: any) => x.status === "recorded")) paid.set(p.commission_ledger_id, (paid.get(p.commission_ledger_id) ?? 0) + num(p.amount));
      sections.push({
        title: "Commission payable aging",
        columns: ["Created", "Ledger entry", "Status", "Outstanding (KES)", "Bucket"],
        rows: ledger
          .filter((l: any) => ["approved", "partially_paid", "eligible"].includes(l.status))
          .map((l: any) => [String(l.created_at).slice(0, 10), l.id, l.status, Math.max(0, num(l.reporting_commission_amount_kes) - (paid.get(l.id) ?? 0)), bucketOf(String(l.created_at).slice(0, 10))]),
      });
      break;
    }
    case "reconciliation_health": {
      const [bankTxns, comps] = await Promise.all([
        fetchAll(admin, "accounting_bank_transactions"),
        fetchAll(admin, "compensation_records"),
      ]);
      const errorChecks = checks.filter((c) => c.severity === "error");
      const warningChecks = checks.filter((c) => c.severity === "warning");
      const healthScore = Math.max(0, 100 - errorChecks.length * 25 - warningChecks.length * 5);
      const journalCounts = new Map<string, number>();
      for (const j of journalsRows as any[]) journalCounts.set(j.status, (journalCounts.get(j.status) ?? 0) + 1);
      const unbalanced = (journalsRows as any[]).filter((j) => {
        if (!["draft", "pending_approval", "rejected"].includes(j.status)) return false;
        const jl = posted.filter((l) => l.journal_id === j.id);
        return 0; // posted list excludes drafts; computed below from all lines
      });
      const allLines = linesAll as Line[];
      const unbalancedDrafts = (journalsRows as any[]).filter((j) => {
        if (!["draft", "pending_approval", "rejected"].includes(j.status)) return false;
        const jl = allLines.filter((l) => l.journal_id === j.id);
        const d = jl.reduce((s, l) => s + num(l.debit_kes), 0);
        const c = jl.reduce((s, l) => s + num(l.credit_kes), 0);
        return Math.abs(d - c) > 0.01;
      }).length;
      void unbalanced;
      const monthCloses = (periods as any[]).filter((p) => String(p.period_month).slice(0, 7) === to.slice(0, 7));
      const closeStatus = monthCloses[0]?.status ?? "open";
      const budgetTotal = (budgets as any[]).filter((b) => inRange(b.period_month, from, to)).reduce((s, b) => s + num(b.budget_amount_kes), 0);
      const actualExpense = periodLines.filter((l) => l.reporting_category === "expense").reduce((s, l) => s + num(l.debit_kes) - num(l.credit_kes), 0);
      const taxBalances = ["MV-2011","MV-2012","MV-2013","MV-2014","MV-2015","MV-2016","MV-2017"].map((code) => {
        const bal = postedTo.filter((l) => l.account_code === code).reduce((s, l) => s + num(l.credit_kes) - num(l.debit_kes), 0);
        return [code, accountByCode.get(code)?.description ?? code, bal];
      });
      sections.push({
        title: `Reconciliation & control health as at ${to}`,
        columns: ["Control", "Status / Value"],
        rows: [
          ["Reconciliation health score (0-100)", healthScore],
          ["Critical validation errors", errorChecks.length],
          ["Warnings", warningChecks.length],
          ["Journal balance health - unbalanced drafts", unbalancedDrafts],
          ["Journals posted", journalCounts.get("posted") ?? 0],
          ["Journals draft", journalCounts.get("draft") ?? 0],
          ["Journals pending approval", journalCounts.get("pending_approval") ?? 0],
          ["Journals rejected", journalCounts.get("rejected") ?? 0],
          ["Journals reversed", journalCounts.get("reversed") ?? 0],
          ["Month-end close status", closeStatus],
          ["Bank/M-Pesa transactions imported", bankTxns.length],
          ["Bank/M-Pesa unmatched", bankTxns.filter((t: any) => t.match_status === "unmatched").length],
          ["Bank/M-Pesa matched", bankTxns.filter((t: any) => t.match_status === "matched").length],
          ["Budget (period)", budgetTotal],
          ["Actual expenses (period)", actualExpense],
          ["Budget utilisation", budgetTotal ? actualExpense / budgetTotal : 0],
          ["Payroll records approved", comps.filter((c: any) => c.status === "approved").length],
          ["Payroll records paid", comps.filter((c: any) => c.status === "paid").length],
        ],
      });
      sections.push({
        title: "Tax control account balances",
        columns: ["Account", "Description", "Payable balance (KES)"],
        rows: taxBalances,
      });
      sections.push({
        title: "Open control checks",
        columns: ["Code", "Severity", "Message", "Entity"],
        rows: checks.map((c) => [c.code, c.severity, c.message, c.entity_ref]),
      });
      break;
    }
    default:
      throw new Error("Unknown accounting report.");
  }

  return {
    title: `${legalName} - ${label}`,
    subtitle: `Reporting period ${from} to ${to} - amounts in Kenyan Shillings (KES) unless stated`,
    generatedAt: new Date().toISOString(),
    company,
    complianceNotes,
    sections,
    reportKey: report.key,
    reportLabel: report.label,
    folder: report.folder,
  };
}
