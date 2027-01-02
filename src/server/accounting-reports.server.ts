import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReportDocument, ReportSection } from "./accounting-pdf.server";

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
  | "profitability" | "closing_checklist" | "checks_report";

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
  options: { from?: string; to?: string } = {},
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
    default:
      throw new Error("Unknown accounting report.");
  }

  return {
    title: `Murivest Group Ltd - ${label}`,
    subtitle: `Reporting period ${from} to ${to} - amounts in Kenyan Shillings (KES) unless stated`,
    generatedAt: new Date().toISOString(),
    sections,
    reportKey: report.key,
    reportLabel: report.label,
    folder: report.folder,
  };
}
