-- ============================================================================
-- MURIVEST - INTERNAL ACCOUNTING SYSTEM (digitised Murivest_Group_Accounting)
-- File: supabase/migrations/20270102000001_accounting_system.sql
-- ============================================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.accounting_reporting_classes (
  code text PRIMARY KEY,
  description text NOT NULL,
  statement text NOT NULL CHECK (statement IN ('income_statement','balance_sheet')),
  category text NOT NULL CHECK (category IN ('income','expense','distribution','asset','liability','equity')),
  parent_code text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.accounting_analysis_groups (
  name text PRIMARY KEY, sort_order integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS public.accounting_accounts (
  code text PRIMARY KEY,
  description text NOT NULL,
  reporting_class text NOT NULL REFERENCES public.accounting_reporting_classes(code),
  analysis_group text REFERENCES public.accounting_analysis_groups(name),
  account_type text NOT NULL CHECK (account_type IN ('asset','liability','equity','income','expense')),
  is_trust boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_accounting_accounts_class ON public.accounting_accounts(reporting_class);
CREATE INDEX IF NOT EXISTS idx_accounting_accounts_type ON public.accounting_accounts(account_type);

CREATE TABLE IF NOT EXISTS public.accounting_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name text NOT NULL DEFAULT 'Murivest Group Ltd',
  base_currency text NOT NULL DEFAULT 'KES',
  financial_year_end_month integer NOT NULL DEFAULT 12 CHECK (financial_year_end_month BETWEEN 1 AND 12),
  reporting_year integer NOT NULL DEFAULT 2027,
  current_period_end date NOT NULL DEFAULT '2027-01-31',
  prior_period_end date NOT NULL DEFAULT '2026-01-31',
  vat_rate numeric(6,4) NOT NULL DEFAULT 0.16,
  letting_service_charge_rate numeric(6,4) NOT NULL DEFAULT 0.30,
  auction_buyer_brokerage_rate numeric(6,4) NOT NULL DEFAULT 0.02,
  month_locked_through date,
  year_locked boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.accounting_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.accounting_fx_rates (
  currency text NOT NULL,
  period_month date NOT NULL,
  rate_to_kes numeric(14,6) NOT NULL CHECK (rate_to_kes > 0),
  source text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (currency, period_month)
);
CREATE TABLE IF NOT EXISTS public.accounting_trial_balance_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tb_type text NOT NULL CHECK (tb_type IN ('prior_year','forecast')),
  period_month date NOT NULL,
  account_code text NOT NULL REFERENCES public.accounting_accounts(code),
  amount_kes numeric(14,2) NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tb_type, period_month, account_code)
);

CREATE SEQUENCE IF NOT EXISTS public.accounting_jv_seq START 1;
CREATE TABLE IF NOT EXISTS public.accounting_journals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jv_no text NOT NULL UNIQUE,
  journal_date date NOT NULL,
  period_month date NOT NULL,
  description text NOT NULL DEFAULT '',
  division text, country text, property_ref text, client_ref text, employee_ref text,
  reference text, document text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','posted','reversed')),
  source_type text, source_id text, idempotency_key text UNIQUE, run_number integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  posted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at timestamptz,
  reversed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversal_of uuid REFERENCES public.accounting_journals(id) ON DELETE SET NULL,
  reversal_reason text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_accounting_journals_date ON public.accounting_journals(journal_date, status);
CREATE INDEX IF NOT EXISTS idx_accounting_journals_period ON public.accounting_journals(period_month, status);
CREATE INDEX IF NOT EXISTS idx_accounting_journals_source ON public.accounting_journals(source_type, source_id);

CREATE TABLE IF NOT EXISTS public.accounting_journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id uuid NOT NULL REFERENCES public.accounting_journals(id) ON DELETE CASCADE,
  line_no integer NOT NULL DEFAULT 1,
  description text NOT NULL DEFAULT '',
  account_code text NOT NULL REFERENCES public.accounting_accounts(code),
  analysis_group text REFERENCES public.accounting_analysis_groups(name),
  division text, country text, property_id text, client_id text, employee_id text, supplier_id text,
  currency text NOT NULL DEFAULT 'KES',
  fx_rate numeric(14,6) NOT NULL DEFAULT 1 CHECK (fx_rate > 0),
  debit_txn numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit_txn >= 0),
  credit_txn numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit_txn >= 0),
  debit_kes numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit_kes >= 0),
  credit_kes numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit_kes >= 0),
  reference text, document text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (journal_id, line_no),
  CONSTRAINT accounting_line_one_side CHECK ((debit_txn > 0 AND credit_txn = 0) OR (credit_txn > 0 AND debit_txn = 0))
);
CREATE INDEX IF NOT EXISTS idx_accounting_lines_journal ON public.accounting_journal_lines(journal_id);
CREATE INDEX IF NOT EXISTS idx_accounting_lines_account ON public.accounting_journal_lines(account_code);

CREATE TABLE IF NOT EXISTS public.accounting_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL, entity_id text, action text NOT NULL,
  previous_values jsonb, new_values jsonb, reason text,
  performed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_accounting_audit_entity ON public.accounting_audit_logs(entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.accounting_registers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  register_type text NOT NULL,
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  reference text,
  description text NOT NULL DEFAULT '',
  account_code text REFERENCES public.accounting_accounts(code),
  amount_kes numeric(14,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'KES',
  status text NOT NULL DEFAULT 'active',
  external_id text, sanity_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_accounting_registers_type ON public.accounting_registers(register_type, entry_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_accounting_registers_external ON public.accounting_registers(register_type, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.accounting_fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_code text NOT NULL UNIQUE, description text NOT NULL, category text,
  acquisition_date date NOT NULL,
  cost numeric(14,2) NOT NULL DEFAULT 0, currency text NOT NULL DEFAULT 'KES', fx_rate numeric(14,6) NOT NULL DEFAULT 1,
  cost_kes numeric(14,2) NOT NULL DEFAULT 0,
  useful_life_years integer NOT NULL DEFAULT 5,
  residual_value_kes numeric(14,2) NOT NULL DEFAULT 0,
  accumulated_depreciation_kes numeric(14,2) NOT NULL DEFAULT 0,
  asset_account_code text REFERENCES public.accounting_accounts(code) DEFAULT 'MV-1030',
  accum_account_code text REFERENCES public.accounting_accounts(code) DEFAULT 'MV-1040',
  depreciation_account_code text REFERENCES public.accounting_accounts(code) DEFAULT 'MV-6801',
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.accounting_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month date NOT NULL,
  account_code text NOT NULL REFERENCES public.accounting_accounts(code),
  budget_amount_kes numeric(14,2) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period_month, account_code)
);
CREATE TABLE IF NOT EXISTS public.accounting_external_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('property','client','employee','supplier','contact','document')),
  external_id text NOT NULL,
  local_code text, display_name text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, external_id)
);
CREATE TABLE IF NOT EXISTS public.accounting_sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_system text NOT NULL, entity_type text, action text NOT NULL,
  status text NOT NULL CHECK (status IN ('success','warning','failed')),
  message text, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.accounting_period_closes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month date NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','ready','closed')),
  checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  closed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.role_permissions (role, permission)
SELECT r.role::public.app_role, p.permission
FROM (VALUES ('managing_director'),('operations_administrator'),('secretariat'),('country_office_manager'),('senior_advisor')) AS r(role)
CROSS JOIN (VALUES
  ('accounting.view'),('accounting.create'),('accounting.approve'),('accounting.post'),('accounting.reverse'),
  ('accounting.manage'),('accounting.reports'),('accounting.payroll'),('accounting.commission'),
  ('accounting.audit'),('accounting.import'),('accounting.export')
) AS p(permission)
WHERE
  r.role = 'managing_director'
  OR (r.role = 'operations_administrator' AND p.permission IN (
    'accounting.view','accounting.create','accounting.approve','accounting.post','accounting.manage',
    'accounting.reports','accounting.payroll','accounting.commission','accounting.audit','accounting.import','accounting.export'))
  OR (r.role = 'secretariat' AND p.permission IN ('accounting.view','accounting.reports','accounting.export'))
  OR (r.role IN ('country_office_manager','senior_advisor') AND p.permission IN ('accounting.view','accounting.reports','accounting.export'))
ON CONFLICT (role, permission) DO NOTHING;
INSERT INTO public.accounting_analysis_groups (name, sort_order) VALUES
  ('Advisory & consulting', 1),
  ('Brokerage commissions', 2),
  ('Depreciation & amortisation', 3),
  ('Direct transaction costs', 4),
  ('Dividends', 5),
  ('Finance & banking', 6),
  ('Income tax', 7),
  ('International operations', 8),
  ('Investor Suite', 9),
  ('Marketing & business development', 10),
  ('Non-P&L (balance sheet)', 11),
  ('Office & administration', 12),
  ('Other operating expenses', 13),
  ('Other operating income', 14),
  ('Payroll & human resources', 15),
  ('Professional & compliance', 16),
  ('Property & asset management', 17),
  ('Research & intelligence', 18),
  ('Technology & digital', 19)
ON CONFLICT (name) DO NOTHING;
INSERT INTO public.accounting_reporting_classes (code, description, statement, category, sort_order) VALUES
  ('B-00G', 'Fixed assets - cost', 'balance_sheet', 'asset', 1),
  ('B-01G', 'Accumulated depreciation - fixed assets', 'balance_sheet', 'asset', 2),
  ('B-02G', 'Capitalised website & software development - cost', 'balance_sheet', 'asset', 3),
  ('B-03G', 'Accumulated amortisation - capitalised development', 'balance_sheet', 'asset', 4),
  ('B-04G', 'Deposits paid & other non-current assets', 'balance_sheet', 'asset', 5),
  ('B-05G', 'Employee advances & loans', 'balance_sheet', 'asset', 6),
  ('B-06G', 'Bank accounts - own operations', 'balance_sheet', 'asset', 7),
  ('B-07G', 'Cash on hand & mobile money', 'balance_sheet', 'asset', 8),
  ('B-08G', 'Trade receivables (fees & commissions)', 'balance_sheet', 'asset', 9),
  ('B-09G', 'Prepayments, accrued income & other receivables', 'balance_sheet', 'asset', 10),
  ('B-10G', 'Client & landlord funds held in trust (bank)', 'balance_sheet', 'asset', 11),
  ('B-11G', 'Bank overdraft & short-term loans', 'balance_sheet', 'liability', 12),
  ('B-12G', 'Trade & other payables', 'balance_sheet', 'liability', 13),
  ('B-13G', 'Accrued staff costs, commissions & expenses', 'balance_sheet', 'liability', 14),
  ('B-14G', 'Landlord & client funds payable', 'balance_sheet', 'liability', 15),
  ('B-15G', 'Taxation & statutory liabilities', 'balance_sheet', 'liability', 16),
  ('B-16G', 'Service charge payable (lettings)', 'balance_sheet', 'liability', 17),
  ('B-17G', 'Tenant & refundable deposits held', 'balance_sheet', 'liability', 18),
  ('B-18G', 'Long-term loans', 'balance_sheet', 'liability', 19),
  ('B-19G', 'Reserves & other equity', 'balance_sheet', 'equity', 20),
  ('B-20G', 'Share capital & shareholders'' contributions', 'balance_sheet', 'equity', 21),
  ('B-21G', 'Retained earnings', 'balance_sheet', 'equity', 22),
  ('I-01G', 'Revenue - professional fees & commissions', 'income_statement', 'income', 23),
  ('I-02G', 'Direct transaction costs', 'income_statement', 'expense', 24),
  ('I-0301G', 'Payroll - salaries & director remuneration', 'income_statement', 'expense', 25),
  ('I-0302G', 'Payroll - employee transaction commissions & bonuses', 'income_statement', 'expense', 26),
  ('I-0303G', 'Payroll - employer statutory costs', 'income_statement', 'expense', 27),
  ('I-0304G', 'Payroll - recruitment, training & staff welfare', 'income_statement', 'expense', 28),
  ('I-0305G', 'Office rent & service charge', 'income_statement', 'expense', 29),
  ('I-0306G', 'Office utilities, communications & supplies', 'income_statement', 'expense', 30),
  ('I-0307G', 'Technology - websites, hosting & platforms', 'income_statement', 'expense', 31),
  ('I-0308G', 'Technology - software, subscriptions & IT services', 'income_statement', 'expense', 32),
  ('I-0309G', 'Marketing & advertising', 'income_statement', 'expense', 33),
  ('I-0310G', 'Business development & client entertainment', 'income_statement', 'expense', 34),
  ('I-0311G', 'Property photography & content production', 'income_statement', 'expense', 35),
  ('I-0312G', 'International operations & travel', 'income_statement', 'expense', 36),
  ('I-0313G', 'Insurance', 'income_statement', 'expense', 37),
  ('I-0314G', 'Bank charges & payment processing', 'income_statement', 'expense', 38),
  ('I-0315G', 'Foreign exchange losses', 'income_statement', 'expense', 39),
  ('I-0316G', 'Subscriptions & memberships', 'income_statement', 'expense', 40),
  ('I-0317G', 'Other operating expenses', 'income_statement', 'expense', 41),
  ('I-0318G', 'Stationery, printing & postage', 'income_statement', 'expense', 42),
  ('I-03G', 'Operating expense groups', 'income_statement', 'expense', 43),
  ('I-0401G', 'Travel & accommodation - local', 'income_statement', 'expense', 44),
  ('I-0402G', 'Professional fees & compliance', 'income_statement', 'expense', 45),
  ('I-04G', 'Payroll & office cost groups', 'income_statement', 'expense', 46),
  ('I-0501G', 'Depreciation & amortisation', 'income_statement', 'expense', 47),
  ('I-0502G', 'Payroll - contractor & associate fees', 'income_statement', 'expense', 48),
  ('I-05G', 'Depreciation, finance & general groups', 'income_statement', 'expense', 49),
  ('I-06G', 'Interest expense', 'income_statement', 'expense', 50),
  ('I-07G', 'Income tax expense', 'income_statement', 'expense', 51),
  ('I-08G', 'Sundry & unallocated costs', 'income_statement', 'expense', 52),
  ('I-09G', 'Other operating income', 'income_statement', 'income', 53),
  ('I-10G', 'Dividends & distributions', 'income_statement', 'distribution', 54)
ON CONFLICT (code) DO NOTHING;
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0301G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0302G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0303G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0304G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0305G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0306G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0307G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0308G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0309G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0310G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0311G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0312G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0313G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0314G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0315G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0316G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0317G';
UPDATE public.accounting_reporting_classes SET parent_code='I-03G' WHERE code='I-0318G';
UPDATE public.accounting_reporting_classes SET parent_code='I-04G' WHERE code='I-0401G';
UPDATE public.accounting_reporting_classes SET parent_code='I-04G' WHERE code='I-0402G';
UPDATE public.accounting_reporting_classes SET parent_code='I-05G' WHERE code='I-0501G';
UPDATE public.accounting_reporting_classes SET parent_code='I-05G' WHERE code='I-0502G';
INSERT INTO public.accounting_accounts (code, description, reporting_class, analysis_group, account_type, is_trust) VALUES
  ('MV-1001', 'Bank - own operations (KES)', 'B-06G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1002', 'Bank - client funds account (trust)', 'B-10G', 'Non-P&L (balance sheet)', 'asset', true),
  ('MV-1003', 'Bank - landlord funds account (trust)', 'B-10G', 'Non-P&L (balance sheet)', 'asset', true),
  ('MV-1004', 'Bank - deposit / savings account', 'B-06G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1005', 'Mobile money (M-Pesa) wallet', 'B-07G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1010', 'Cash on hand', 'B-07G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1020', 'Trade receivables - fees & commissions', 'B-08G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1021', 'Other receivables', 'B-09G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1022', 'Employee advances & loans', 'B-05G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1023', 'Prepayments', 'B-09G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1024', 'Accrued income', 'B-09G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1025', 'VAT receivable (input VAT)', 'B-09G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1026', 'Refundable deposits paid (rentals, utilities)', 'B-04G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1030', 'Office equipment - cost', 'B-00G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1031', 'Computers & IT equipment - cost', 'B-00G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1032', 'Furniture & fittings - cost', 'B-00G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1033', 'Capitalised website & software development - cost', 'B-02G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1040', 'Accumulated depreciation - office equipment', 'B-01G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1041', 'Accumulated depreciation - computers & IT', 'B-01G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1042', 'Accumulated depreciation - furniture & fittings', 'B-01G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1043', 'Accumulated amortisation - capitalised development', 'B-03G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-1090', 'Suspense / unallocated control', 'B-09G', 'Non-P&L (balance sheet)', 'asset', false),
  ('MV-2001', 'Trade payables - suppliers', 'B-12G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2002', 'Accrued salaries & wages', 'B-13G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2003', 'Accrued employee commissions', 'B-13G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2004', 'Accrued expenses & other payables', 'B-13G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2005', 'Deferred revenue (fees received in advance)', 'B-13G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2006', 'Service charge payable (lettings 30% deduction)', 'B-16G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2007', 'Landlord rental funds payable', 'B-14G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2008', 'Client funds payable', 'B-14G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2009', 'Tenant deposits held', 'B-17G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2010', 'Refundable deposits received', 'B-17G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2011', 'VAT control (output less input)', 'B-15G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2012', 'Withholding tax payable', 'B-15G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2013', 'PAYE payable', 'B-15G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2014', 'NSSF payable', 'B-15G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2015', 'SHIF payable', 'B-15G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2016', 'Affordable housing levy payable', 'B-15G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2017', 'Corporate income tax payable', 'B-15G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2018', 'Accrued interest payable', 'B-13G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2019', 'Bank loan - current portion', 'B-11G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2020', 'Bank overdraft', 'B-11G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2021', 'Bank loan - long term', 'B-18G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-2022', 'Other liabilities', 'B-12G', 'Non-P&L (balance sheet)', 'liability', false),
  ('MV-3001', 'Share capital', 'B-20G', 'Non-P&L (balance sheet)', 'equity', false),
  ('MV-3002', 'Shareholders'' contributions', 'B-20G', 'Non-P&L (balance sheet)', 'equity', false),
  ('MV-3003', 'Retained earnings', 'B-21G', 'Non-P&L (balance sheet)', 'equity', false),
  ('MV-3004', 'Other reserves', 'B-19G', 'Non-P&L (balance sheet)', 'equity', false),
  ('MV-4001', 'Brokerage - commercial acquisition commissions', 'I-01G', 'Brokerage commissions', 'income', false),
  ('MV-4002', 'Brokerage - commercial disposition commissions', 'I-01G', 'Brokerage commissions', 'income', false),
  ('MV-4003', 'Brokerage - commercial letting commissions', 'I-01G', 'Brokerage commissions', 'income', false),
  ('MV-4004', 'Brokerage - residential letting commissions', 'I-01G', 'Brokerage commissions', 'income', false),
  ('MV-4005', 'Brokerage - auction buyer brokerage commissions', 'I-01G', 'Brokerage commissions', 'income', false),
  ('MV-4006', 'Brokerage - tenant placement commissions', 'I-01G', 'Brokerage commissions', 'income', false),
  ('MV-4007', 'Brokerage - lease transaction & renewal commissions', 'I-01G', 'Brokerage commissions', 'income', false),
  ('MV-4008', 'Brokerage - other brokerage income', 'I-01G', 'Brokerage commissions', 'income', false),
  ('MV-4011', 'Advisory - acquisition advisory fees', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4012', 'Advisory - disposition advisory fees', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4013', 'Advisory - investment advisory fees', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4014', 'Advisory - capital introduction fees', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4015', 'Advisory - mandate retainers', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4016', 'Advisory - transaction success fees', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4017', 'Advisory - portfolio advisory retainers', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4018', 'Advisory - property sourcing fees', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4019', 'Advisory - consultancy & professional service fees', 'I-01G', 'Advisory & consulting', 'income', false),
  ('MV-4021', 'Property mgmt - residential management fees', 'I-01G', 'Property & asset management', 'income', false),
  ('MV-4022', 'Property mgmt - commercial management fees', 'I-01G', 'Property & asset management', 'income', false),
  ('MV-4023', 'Property mgmt - asset management fees', 'I-01G', 'Property & asset management', 'income', false),
  ('MV-4024', 'Property mgmt - facilities coordination fees', 'I-01G', 'Property & asset management', 'income', false),
  ('MV-4025', 'Property mgmt - lease administration fees', 'I-01G', 'Property & asset management', 'income', false),
  ('MV-4026', 'Property mgmt - tenant administration fees', 'I-01G', 'Property & asset management', 'income', false),
  ('MV-4027', 'Property mgmt - inspections & portfolio oversight fees', 'I-01G', 'Property & asset management', 'income', false),
  ('MV-4031', 'Investor Suite - institutional research reports', 'I-01G', 'Investor Suite', 'income', false),
  ('MV-4032', 'Investor Suite - paid investment briefs', 'I-01G', 'Investor Suite', 'income', false),
  ('MV-4033', 'Investor Suite - underwriting assignments', 'I-01G', 'Investor Suite', 'income', false),
  ('MV-4034', 'Investor Suite - market intelligence subscriptions', 'I-01G', 'Investor Suite', 'income', false),
  ('MV-4035', 'Investor Suite - financial modelling assignments', 'I-01G', 'Investor Suite', 'income', false),
  ('MV-4036', 'Investor Suite - investor consulting & portfolio analysis', 'I-01G', 'Investor Suite', 'income', false),
  ('MV-4041', 'Research - commercial property research', 'I-01G', 'Research & intelligence', 'income', false),
  ('MV-4042', 'Research - market reports', 'I-01G', 'Research & intelligence', 'income', false),
  ('MV-4043', 'Research - bespoke research', 'I-01G', 'Research & intelligence', 'income', false),
  ('MV-4044', 'Research - data & analytical services', 'I-01G', 'Research & intelligence', 'income', false),
  ('MV-4090', 'Other operating income (approved professional income)', 'I-09G', 'Other operating income', 'income', false),
  ('MV-4091', 'Foreign exchange gains', 'I-09G', 'Other operating income', 'income', false),
  ('MV-5001', 'External agent & referral commissions', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5002', 'Auctioneer external charges', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5003', 'Transaction legal coordination', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5004', 'Valuation costs', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5005', 'External surveyors', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5006', 'Title search costs', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5007', 'Due diligence coordination', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5008', 'Transaction documentation', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5009', 'Transaction property photography', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5010', 'Auction research costs', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5011', 'Site visits & travel to properties', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5012', 'Third-party consultants (direct mandate costs)', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5013', 'Transaction-specific marketing', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-5014', 'Other direct transaction costs', 'I-02G', 'Direct transaction costs', 'expense', false),
  ('MV-6001', 'Salaries - management & director', 'I-0301G', 'Payroll & human resources', 'expense', false),
  ('MV-6002', 'Salaries - staff & associate advisors', 'I-0301G', 'Payroll & human resources', 'expense', false),
  ('MV-6003', 'Employee transaction commissions', 'I-0302G', 'Payroll & human resources', 'expense', false),
  ('MV-6004', 'Referral commissions - internal', 'I-0302G', 'Payroll & human resources', 'expense', false),
  ('MV-6005', 'Performance bonuses', 'I-0302G', 'Payroll & human resources', 'expense', false),
  ('MV-6006', 'Contractor & associate fees', 'I-0303G', 'Payroll & human resources', 'expense', false),
  ('MV-6007', 'Employer NSSF & pension contributions', 'I-0304G', 'Payroll & human resources', 'expense', false),
  ('MV-6008', 'Employer SHIF & housing levy', 'I-0304G', 'Payroll & human resources', 'expense', false),
  ('MV-6009', 'Other employer statutory costs', 'I-0304G', 'Payroll & human resources', 'expense', false),
  ('MV-6010', 'Recruitment costs', 'I-0401G', 'Payroll & human resources', 'expense', false),
  ('MV-6011', 'Training & professional development', 'I-0401G', 'Payroll & human resources', 'expense', false),
  ('MV-6012', 'Employee welfare & medical', 'I-0401G', 'Payroll & human resources', 'expense', false),
  ('MV-6013', 'Employee travel reimbursements', 'I-0312G', 'Payroll & human resources', 'expense', false),
  ('MV-6101', 'Office rent', 'I-0402G', 'Office & administration', 'expense', false),
  ('MV-6102', 'Service charge - office premises', 'I-0402G', 'Office & administration', 'expense', false),
  ('MV-6103', 'Electricity & water', 'I-0305G', 'Office & administration', 'expense', false),
  ('MV-6104', 'Internet', 'I-0305G', 'Office & administration', 'expense', false),
  ('MV-6105', 'Telephone', 'I-0305G', 'Office & administration', 'expense', false),
  ('MV-6106', 'Office supplies & consumables', 'I-0305G', 'Office & administration', 'expense', false),
  ('MV-6107', 'Cleaning & security', 'I-0305G', 'Office & administration', 'expense', false),
  ('MV-6201', 'murivest.com - hosting & development', 'I-0306G', 'Technology & digital', 'expense', false),
  ('MV-6202', 'investors.murivest.com - hosting & development', 'I-0306G', 'Technology & digital', 'expense', false),
  ('MV-6203', 'auctions.murivest.com - hosting & development', 'I-0306G', 'Technology & digital', 'expense', false),
  ('MV-6204', 'lettings.murivest.com - hosting & development', 'I-0306G', 'Technology & digital', 'expense', false),
  ('MV-6205', 'Operations platform subscriptions (Supabase, Vercel, Sanity)', 'I-0307G', 'Technology & digital', 'expense', false),
  ('MV-6206', 'Domain registrations, SSL & security', 'I-0307G', 'Technology & digital', 'expense', false),
  ('MV-6207', 'Email hosting (Zoho Mail, SMTP)', 'I-0307G', 'Technology & digital', 'expense', false),
  ('MV-6208', 'Payment gateway & API services', 'I-0307G', 'Technology & digital', 'expense', false),
  ('MV-6209', 'AI subscriptions & services', 'I-0307G', 'Technology & digital', 'expense', false),
  ('MV-6210', 'Software licences', 'I-0307G', 'Technology & digital', 'expense', false),
  ('MV-6211', 'IT equipment & accessories (expense)', 'I-0307G', 'Technology & digital', 'expense', false),
  ('MV-6212', 'Cybersecurity services', 'I-0307G', 'Technology & digital', 'expense', false),
  ('MV-6213', 'Website maintenance & technical contractors', 'I-0306G', 'Technology & digital', 'expense', false),
  ('MV-6301', 'Digital advertising', 'I-0308G', 'Marketing & business development', 'expense', false),
  ('MV-6302', 'SEO & search optimisation', 'I-0308G', 'Marketing & business development', 'expense', false),
  ('MV-6303', 'Social media marketing', 'I-0308G', 'Marketing & business development', 'expense', false),
  ('MV-6304', 'Content production & branding', 'I-0308G', 'Marketing & business development', 'expense', false),
  ('MV-6305', 'Property photography', 'I-0310G', 'Marketing & business development', 'expense', false),
  ('MV-6306', 'Videography', 'I-0310G', 'Marketing & business development', 'expense', false),
  ('MV-6307', 'Auction marketing', 'I-0308G', 'Marketing & business development', 'expense', false),
  ('MV-6308', 'Lettings & property portal advertising', 'I-0308G', 'Marketing & business development', 'expense', false),
  ('MV-6309', 'Investor acquisition marketing', 'I-0308G', 'Marketing & business development', 'expense', false),
  ('MV-6310', 'Client entertainment & networking', 'I-0309G', 'Marketing & business development', 'expense', false),
  ('MV-6311', 'Business development travel', 'I-0309G', 'Marketing & business development', 'expense', false),
  ('MV-6401', 'International travel - Kenya', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6402', 'International travel - United Kingdom', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6403', 'International travel - UAE', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6404', 'International travel - other markets', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6405', 'Accommodation - international', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6406', 'Visas & immigration', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6407', 'International communications', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6408', 'International business development', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6409', 'Foreign professional services', 'I-0311G', 'International operations', 'expense', false),
  ('MV-6410', 'Currency conversion charges', 'I-0315G', 'Finance & banking', 'expense', false),
  ('MV-6411', 'International banking fees', 'I-0315G', 'Finance & banking', 'expense', false),
  ('MV-6501', 'Local travel & transport', 'I-0312G', 'Office & administration', 'expense', false),
  ('MV-6502', 'Accommodation - local', 'I-0312G', 'Office & administration', 'expense', false),
  ('MV-6503', 'Site visit costs (non-transaction)', 'I-0312G', 'Office & administration', 'expense', false),
  ('MV-6601', 'Legal fees', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6602', 'Accounting fees', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6603', 'Audit fees', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6604', 'Tax consultancy', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6605', 'Company secretarial services', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6606', 'Corporate insurance', 'I-0314G', 'Professional & compliance', 'expense', false),
  ('MV-6607', 'Professional indemnity insurance', 'I-0314G', 'Professional & compliance', 'expense', false),
  ('MV-6608', 'Compliance, KYC & AML verification', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6609', 'Regulatory registrations & licences', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6610', 'Business permits', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6611', 'Contract review costs', 'I-0313G', 'Professional & compliance', 'expense', false),
  ('MV-6701', 'Bank charges', 'I-0315G', 'Finance & banking', 'expense', false),
  ('MV-6702', 'M-Pesa charges', 'I-0315G', 'Finance & banking', 'expense', false),
  ('MV-6703', 'Card processing fees', 'I-0315G', 'Finance & banking', 'expense', false),
  ('MV-6704', 'Payment gateway transaction fees', 'I-0315G', 'Finance & banking', 'expense', false),
  ('MV-6705', 'Foreign exchange losses - realised', 'I-0316G', 'Finance & banking', 'expense', false),
  ('MV-6706', 'Foreign exchange losses - unrealised', 'I-0316G', 'Finance & banking', 'expense', false),
  ('MV-6707', 'Interest expense', 'I-06G', 'Finance & banking', 'expense', false),
  ('MV-6708', 'Loan processing charges', 'I-0315G', 'Finance & banking', 'expense', false),
  ('MV-6709', 'Other financing costs', 'I-0315G', 'Finance & banking', 'expense', false),
  ('MV-6801', 'Depreciation - office equipment', 'I-0501G', 'Depreciation & amortisation', 'expense', false),
  ('MV-6802', 'Depreciation - computers & IT', 'I-0501G', 'Depreciation & amortisation', 'expense', false),
  ('MV-6803', 'Depreciation - furniture & fittings', 'I-0501G', 'Depreciation & amortisation', 'expense', false),
  ('MV-6804', 'Amortisation - capitalised development', 'I-0501G', 'Depreciation & amortisation', 'expense', false),
  ('MV-6805', 'Subscriptions & memberships', 'I-0317G', 'Other operating expenses', 'expense', false),
  ('MV-6806', 'Stationery & printing', 'I-0502G', 'Office & administration', 'expense', false),
  ('MV-6807', 'Postage & courier', 'I-0502G', 'Office & administration', 'expense', false),
  ('MV-6808', 'General operating costs', 'I-0318G', 'Other operating expenses', 'expense', false),
  ('MV-6809', 'Sundry & unallocated costs', 'I-08G', 'Other operating expenses', 'expense', false),
  ('MV-6810', 'Loss on disposal of assets', 'I-08G', 'Other operating expenses', 'expense', false),
  ('MV-6901', 'Income tax expense', 'I-07G', 'Income tax', 'expense', false),
  ('MV-6910', 'Dividends & distributions', 'I-10G', 'Dividends', 'equity', false)
ON CONFLICT (code) DO UPDATE SET description=EXCLUDED.description, reporting_class=EXCLUDED.reporting_class, analysis_group=EXCLUDED.analysis_group, account_type=EXCLUDED.account_type, is_trust=EXCLUDED.is_trust;
INSERT INTO public.accounting_fx_rates (currency, period_month, rate_to_kes, source) VALUES
  ('KES', '2027-01-31'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-02-28'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-03-31'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-04-30'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-05-31'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-06-30'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-07-31'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-08-31'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-09-30'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-10-31'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-11-30'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('KES', '2027-12-31'::date, 1.0, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-01-31'::date, 129.02, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-02-28'::date, 129.02, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-03-31'::date, 129.43, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-04-30'::date, 129.39, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-05-31'::date, 129.4, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-06-30'::date, 129.48, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-07-31'::date, 129.35, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-08-31'::date, 129.42, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-09-30'::date, 129.54, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-10-31'::date, 129.86, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-11-30'::date, 129.86, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('USD', '2027-12-31'::date, 129.86, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-01-31'::date, 174.32, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-02-28'::date, 175.26, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-03-31'::date, 172.87, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-04-30'::date, 174.05, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-05-31'::date, 174.73, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-06-30'::date, 172.72, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-07-31'::date, 172.97, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-08-31'::date, 175.26, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-09-30'::date, 173.89, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-10-31'::date, 172.5, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-11-30'::date, 172.5, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('GBP', '2027-12-31'::date, 172.5, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-01-31'::date, 151.37, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-02-28'::date, 152.54, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-03-31'::date, 149.85, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-04-30'::date, 151.38, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-05-31'::date, 151.2, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-06-30'::date, 149.22, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-07-31'::date, 147.71, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-08-31'::date, 150.03, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-09-30'::date, 149.25, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('EUR', '2027-10-31'::date, 145.52, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-01-31'::date, 0.0513, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-02-28'::date, 0.05, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-03-31'::date, 0.0501, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-04-30'::date, 0.0498, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-05-31'::date, 0.0497, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-06-30'::date, 0.0494, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-07-31'::date, 0.0491, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-08-31'::date, 0.0489, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-09-30'::date, 0.049, 'Murivest_Group_Accounting.xlsx FX sheet'),
  ('TZS', '2027-10-31'::date, 0.0492, 'Murivest_Group_Accounting.xlsx FX sheet')
ON CONFLICT (currency, period_month) DO UPDATE SET rate_to_kes=EXCLUDED.rate_to_kes;

CREATE OR REPLACE FUNCTION public.accounting_set_journal_defaults()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.journal_date IS NULL THEN NEW.journal_date := CURRENT_DATE; END IF;
  NEW.period_month := date_trunc('month', NEW.journal_date)::date;
  IF NEW.jv_no IS NULL OR btrim(NEW.jv_no) = '' THEN
    NEW.jv_no := 'JV-' || to_char(NEW.journal_date, 'YYYY') || '-' || lpad(nextval('public.accounting_jv_seq')::text, 5, '0');
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_accounting_journal_defaults ON public.accounting_journals;
CREATE TRIGGER trg_accounting_journal_defaults BEFORE INSERT OR UPDATE ON public.accounting_journals
  FOR EACH ROW EXECUTE FUNCTION public.accounting_set_journal_defaults();

CREATE OR REPLACE FUNCTION public.accounting_prepare_line()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record; a record; v_rate numeric(14,6); v_month date;
BEGIN
  SELECT * INTO j FROM public.accounting_journals WHERE id = NEW.journal_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal not found'; END IF;
  IF j.status IN ('posted','reversed') THEN RAISE EXCEPTION 'Posted journals are immutable; use reversal + repost.'; END IF;
  SELECT * INTO a FROM public.accounting_accounts WHERE code = NEW.account_code;
  IF NOT FOUND THEN RAISE EXCEPTION 'E3: Account % is not in the chart of accounts', NEW.account_code; END IF;
  IF NOT a.active THEN RAISE EXCEPTION 'Account % is inactive', NEW.account_code; END IF;
  IF a.reporting_class IS NULL OR btrim(a.reporting_class) = '' THEN RAISE EXCEPTION 'E4: Account % has a blank reporting class', NEW.account_code; END IF;
  NEW.analysis_group := COALESCE(NULLIF(btrim(NEW.analysis_group), ''), a.analysis_group);
  NEW.division := COALESCE(NULLIF(btrim(NEW.division), ''), j.division);
  NEW.country := COALESCE(NULLIF(btrim(NEW.country), ''), j.country);
  NEW.property_id := COALESCE(NEW.property_id, j.property_ref);
  NEW.client_id := COALESCE(NEW.client_id, j.client_ref);
  NEW.employee_id := COALESCE(NEW.employee_id, j.employee_ref);
  NEW.reference := COALESCE(NEW.reference, j.reference);
  NEW.document := COALESCE(NEW.document, j.document);
  NEW.currency := COALESCE(NULLIF(btrim(NEW.currency), ''), 'KES');
  v_month := date_trunc('month', j.journal_date)::date;
  IF NEW.currency = 'KES' THEN NEW.fx_rate := 1;
  ELSE
    IF NEW.fx_rate IS NULL OR NEW.fx_rate <= 0 THEN
      SELECT rate_to_kes INTO v_rate FROM public.accounting_fx_rates WHERE currency = NEW.currency AND period_month = v_month;
      IF NOT FOUND THEN
        SELECT rate_to_kes INTO v_rate FROM public.accounting_fx_rates WHERE currency = NEW.currency AND period_month = (date_trunc('month', j.journal_date) + interval '1 month - 1 day')::date;
      END IF;
      IF v_rate IS NULL THEN RAISE EXCEPTION 'Missing FX rate for % in %', NEW.currency, to_char(j.journal_date, 'YYYY-MM'); END IF;
      NEW.fx_rate := v_rate;
    END IF;
  END IF;
  IF NEW.debit_txn > 0 AND NEW.credit_txn > 0 THEN RAISE EXCEPTION 'A line cannot have both debit and credit'; END IF;
  IF NEW.debit_txn = 0 AND NEW.credit_txn = 0 THEN
    IF NEW.debit_kes > 0 AND NEW.credit_kes = 0 THEN NEW.debit_txn := round(NEW.debit_kes / NEW.fx_rate, 2);
    ELSIF NEW.credit_kes > 0 AND NEW.debit_kes = 0 THEN NEW.credit_txn := round(NEW.credit_kes / NEW.fx_rate, 2);
    ELSE RAISE EXCEPTION 'A journal line must have a debit or credit amount'; END IF;
  END IF;
  NEW.debit_kes := round(NEW.debit_txn * NEW.fx_rate, 2);
  NEW.credit_kes := round(NEW.credit_txn * NEW.fx_rate, 2);
  NEW.updated_at := now();
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_accounting_prepare_line ON public.accounting_journal_lines;
CREATE TRIGGER trg_accounting_prepare_line BEFORE INSERT OR UPDATE ON public.accounting_journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.accounting_prepare_line();

CREATE OR REPLACE FUNCTION public.accounting_audit_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.accounting_audit_logs (entity_type, entity_id, action, previous_values, new_values, performed_by)
  VALUES (TG_TABLE_NAME, COALESCE(to_jsonb(NEW)->>'id', to_jsonb(OLD)->>'id'), TG_OP,
    CASE WHEN TG_OP IN ('UPDATE','DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT','UPDATE') THEN to_jsonb(NEW) ELSE NULL END, auth.uid());
  RETURN COALESCE(NEW, OLD);
END; $$;
DROP TRIGGER IF EXISTS trg_accounting_audit_journals ON public.accounting_journals;
CREATE TRIGGER trg_accounting_audit_journals AFTER INSERT OR UPDATE OR DELETE ON public.accounting_journals
  FOR EACH ROW EXECUTE FUNCTION public.accounting_audit_trigger();
DROP TRIGGER IF EXISTS trg_accounting_audit_lines ON public.accounting_journal_lines;
CREATE TRIGGER trg_accounting_audit_lines AFTER INSERT OR UPDATE OR DELETE ON public.accounting_journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.accounting_audit_trigger();

CREATE OR REPLACE FUNCTION public.accounting_guard_posted_journal()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('posted','reversed') THEN RAISE EXCEPTION 'Posted journals cannot be deleted; use reversal + repost.'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('posted','reversed') AND COALESCE(current_setting('app.accounting_reversal', true), '') <> 'on' THEN
    IF NEW.status IS DISTINCT FROM OLD.status OR NEW.journal_date IS DISTINCT FROM OLD.journal_date OR NEW.description IS DISTINCT FROM OLD.description OR NEW.reference IS DISTINCT FROM OLD.reference OR NEW.reversal_of IS DISTINCT FROM OLD.reversal_of THEN
      RAISE EXCEPTION 'Posted journals are immutable; corrections require reversal + repost.';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_accounting_guard_posted_journal ON public.accounting_journals;
CREATE TRIGGER trg_accounting_guard_posted_journal BEFORE UPDATE OR DELETE ON public.accounting_journals
  FOR EACH ROW EXECUTE FUNCTION public.accounting_guard_posted_journal();

CREATE OR REPLACE FUNCTION public.accounting_guard_posted_line()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE j record;
BEGIN
  SELECT * INTO j FROM public.accounting_journals WHERE id = COALESCE(NEW.journal_id, OLD.journal_id);
  IF j.status IN ('posted','reversed') THEN RAISE EXCEPTION 'Journal lines of posted journals are immutable.'; END IF;
  RETURN COALESCE(NEW, OLD);
END; $$;
DROP TRIGGER IF EXISTS trg_accounting_guard_posted_line ON public.accounting_journal_lines;
CREATE TRIGGER trg_accounting_guard_posted_line BEFORE UPDATE OR DELETE ON public.accounting_journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.accounting_guard_posted_line();

CREATE OR REPLACE FUNCTION public.accounting_prevent_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Accounting audit logs are append-only.'; END; $$;
DROP TRIGGER IF EXISTS trg_accounting_audit_immutable ON public.accounting_audit_logs;
CREATE TRIGGER trg_accounting_audit_immutable BEFORE UPDATE OR DELETE ON public.accounting_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.accounting_prevent_audit_mutation();

CREATE OR REPLACE FUNCTION public.accounting_submit_journal(_journal_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.can('accounting.create') OR public.can('accounting.post')) THEN RAISE EXCEPTION 'Not authorised'; END IF;
  UPDATE public.accounting_journals SET status='pending_approval', updated_at=now() WHERE id=_journal_id AND status='draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal is not a draft'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.accounting_approve_journal(_journal_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record;
BEGIN
  IF NOT public.can('accounting.approve') THEN RAISE EXCEPTION 'Not authorised to approve journals'; END IF;
  SELECT * INTO j FROM public.accounting_journals WHERE id=_journal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal not found'; END IF;
  IF j.status <> 'pending_approval' THEN RAISE EXCEPTION 'Journal must be pending approval'; END IF;
  IF j.created_by = auth.uid() THEN RAISE EXCEPTION 'Segregation of duties: preparer cannot approve their own journal'; END IF;
  UPDATE public.accounting_journals SET approved_by=auth.uid(), approved_at=now(), updated_at=now() WHERE id=_journal_id;
END; $$;

CREATE OR REPLACE FUNCTION public.accounting_post_journal(_journal_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record; s record; v_debit numeric(14,2); v_credit numeric(14,2); v_count integer;
BEGIN
  IF NOT public.can('accounting.post') THEN RAISE EXCEPTION 'Not authorised to post journals'; END IF;
  SELECT * INTO j FROM public.accounting_journals WHERE id=_journal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal not found'; END IF;
  IF j.status NOT IN ('draft','pending_approval') THEN RAISE EXCEPTION 'Journal cannot be posted from status %', j.status; END IF;
  IF j.status = 'draft' THEN RAISE EXCEPTION 'Submit the journal for approval before posting'; END IF;
  IF j.approved_by IS NULL THEN RAISE EXCEPTION 'Journal requires approval before posting'; END IF;
  IF j.approved_by = j.created_by THEN RAISE EXCEPTION 'Segregation of duties: preparer cannot post an unapproved journal'; END IF;
  SELECT * INTO s FROM public.accounting_settings WHERE id=1;
  IF s.year_locked AND EXTRACT(YEAR FROM j.journal_date)::int <= s.reporting_year THEN RAISE EXCEPTION 'Year lock is enabled for %', s.reporting_year; END IF;
  IF s.month_locked_through IS NOT NULL AND j.period_month <= s.month_locked_through THEN RAISE EXCEPTION 'Period % is locked through %', to_char(j.period_month,'YYYY-MM'), to_char(s.month_locked_through,'YYYY-MM'); END IF;
  SELECT COUNT(*), COALESCE(SUM(debit_kes),0), COALESCE(SUM(credit_kes),0) INTO v_count, v_debit, v_credit FROM public.accounting_journal_lines WHERE journal_id=_journal_id;
  IF v_count = 0 THEN RAISE EXCEPTION 'Journal has no lines'; END IF;
  IF abs(v_debit - v_credit) > 0.01 THEN RAISE EXCEPTION 'E1: Trial balance does not balance for journal % (debit %, credit %)', j.jv_no, v_debit, v_credit; END IF;
  UPDATE public.accounting_journals SET status='posted', posted_by=auth.uid(), posted_at=now(), updated_at=now() WHERE id=_journal_id;
END; $$;

CREATE OR REPLACE FUNCTION public.accounting_reverse_journal(_journal_id uuid, _reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record; v_new_id uuid; v_new_jv text; l record; v_line integer := 0; v_seq integer := 1;
BEGIN
  IF NOT public.can('accounting.reverse') THEN RAISE EXCEPTION 'Not authorised to reverse journals'; END IF;
  SELECT * INTO j FROM public.accounting_journals WHERE id=_journal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal not found'; END IF;
  IF j.status <> 'posted' THEN RAISE EXCEPTION 'Only posted journals can be reversed'; END IF;
  IF _reason IS NULL OR btrim(_reason) = '' THEN RAISE EXCEPTION 'A reversal reason is required'; END IF;
  v_new_jv := j.jv_no || '-REV';
  IF EXISTS (SELECT 1 FROM public.accounting_journals WHERE jv_no = v_new_jv) THEN
    v_seq := 2;
    WHILE EXISTS (SELECT 1 FROM public.accounting_journals WHERE jv_no = j.jv_no || '-REV' || v_seq) LOOP v_seq := v_seq + 1; END LOOP;
    v_new_jv := j.jv_no || '-REV' || v_seq;
  END IF;
  INSERT INTO public.accounting_journals (jv_no, journal_date, description, division, country, property_ref, client_ref, employee_ref, reference, document, status, source_type, source_id, idempotency_key, created_by, approved_by, approved_at, reversal_of, reversal_reason)
  VALUES (v_new_jv, CURRENT_DATE, 'Reversal of ' || j.jv_no || ': ' || _reason, j.division, j.country, j.property_ref, j.client_ref, j.employee_ref, j.reference, j.document, 'draft', 'reversal', j.id::text, 'reversal:' || j.id::text, auth.uid(), auth.uid(), now(), j.id, _reason)
  RETURNING id INTO v_new_id;
  FOR l IN SELECT * FROM public.accounting_journal_lines WHERE journal_id=_journal_id ORDER BY line_no LOOP
    v_line := v_line + 1;
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, analysis_group, division, country, property_id, client_id, employee_id, supplier_id, currency, fx_rate, debit_txn, credit_txn, reference, document)
    VALUES (v_new_id, v_line, 'Reversal: ' || l.description, l.account_code, l.analysis_group, l.division, l.country, l.property_id, l.client_id, l.employee_id, l.supplier_id, l.currency, l.fx_rate, l.credit_txn, l.debit_txn, l.reference, l.document);
  END LOOP;
  UPDATE public.accounting_journals SET status='posted', posted_by=auth.uid(), posted_at=now(), updated_at=now() WHERE id=v_new_id;
  PERFORM set_config('app.accounting_reversal', 'on', true);
  UPDATE public.accounting_journals SET status='reversed', reversed_by=auth.uid(), reversed_at=now(), updated_at=now() WHERE id=_journal_id;
  PERFORM set_config('app.accounting_reversal', 'off', true);
  RETURN v_new_id;
END; $$;

CREATE OR REPLACE FUNCTION public.accounting_validation_checks()
RETURNS TABLE(code text, severity text, message text, entity_ref text)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH posted AS (
    SELECT COALESCE(SUM(l.debit_kes),0) - COALESCE(SUM(l.credit_kes),0) AS diff
    FROM public.accounting_journals j JOIN public.accounting_journal_lines l ON l.journal_id=j.id WHERE j.status='posted'
  )
  SELECT 'E1','error','Trial balance does not balance (debit - credit = '||to_char(diff,'FM999,999,990.00')||')','posted' FROM posted WHERE abs(diff) > 0.01
  UNION ALL
  SELECT 'E2','error','Journal line '||l.id||' is missing an account/reporting key','line:'||l.id::text
  FROM public.accounting_journal_lines l LEFT JOIN public.accounting_accounts a ON a.code=l.account_code
  WHERE a.code IS NULL OR a.reporting_class IS NULL OR btrim(a.reporting_class)='' OR l.analysis_group IS NULL OR btrim(l.analysis_group)=''
  UNION ALL
  SELECT 'E3','error','Account '||l.account_code||' is not in the chart of accounts','line:'||l.id::text
  FROM public.accounting_journal_lines l LEFT JOIN public.accounting_accounts a ON a.code=l.account_code WHERE a.code IS NULL
  UNION ALL
  SELECT 'E4','error','Account '||a.code||' has a blank reporting class','account:'||a.code
  FROM public.accounting_accounts a WHERE a.reporting_class IS NULL OR btrim(a.reporting_class)=''
  UNION ALL
  SELECT 'E5','error','Duplicate account code '||code,'account:'||code FROM (SELECT code FROM public.accounting_accounts GROUP BY code HAVING COUNT(*)>1) d
  UNION ALL
  SELECT 'UNBALANCED','warning','Journal '||j.jv_no||' is unbalanced','journal:'||j.jv_no
  FROM public.accounting_journals j LEFT JOIN public.accounting_journal_lines l ON l.journal_id=j.id
  WHERE j.status IN ('draft','pending_approval') GROUP BY j.id,j.jv_no
  HAVING abs(COALESCE(SUM(l.debit_kes),0)-COALESCE(SUM(l.credit_kes),0))>0.01
  UNION ALL
  SELECT 'MISSING_FX','warning','Foreign currency line uses missing/zero FX rate','line:'||l.id::text
  FROM public.accounting_journal_lines l WHERE l.currency <> 'KES' AND (l.fx_rate IS NULL OR l.fx_rate <= 0)
  UNION ALL
  SELECT 'UNPOSTED','warning','Unposted journal '||j.jv_no,'journal:'||j.jv_no
  FROM public.accounting_journals j WHERE j.status IN ('draft','pending_approval')
  UNION ALL
  SELECT 'TRUST_NEGATIVE','warning','Trust bank account '||a.code||' has a negative posted balance','account:'||a.code
  FROM public.accounting_accounts a
  LEFT JOIN public.accounting_journal_lines l ON l.account_code=a.code
  LEFT JOIN public.accounting_journals j ON j.id=l.journal_id AND j.status='posted'
  WHERE a.is_trust AND a.code IN ('MV-1002','MV-1003')
  GROUP BY a.code
  HAVING COALESCE(SUM(CASE WHEN j.id IS NOT NULL THEN l.debit_kes-l.credit_kes ELSE 0 END),0) < -0.01;
$$;

CREATE OR REPLACE FUNCTION public.accounting_depreciation_journal(_asset_id uuid, _period_month date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a record; v_month date := COALESCE(date_trunc('month', _period_month)::date, date_trunc('month', CURRENT_DATE)::date); v_amount numeric(14,2); v_id uuid; v_key text;
BEGIN
  IF NOT public.can('accounting.create') THEN RAISE EXCEPTION 'Not authorised'; END IF;
  SELECT * INTO a FROM public.accounting_fixed_assets WHERE id=_asset_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Asset not found'; END IF;
  v_amount := round(GREATEST(0, (a.cost_kes - a.residual_value_kes)) / GREATEST(a.useful_life_years * 12, 1), 2);
  v_key := 'depreciation:' || a.id::text || ':' || to_char(v_month, 'YYYY-MM');
  SELECT id INTO v_id FROM public.accounting_journals WHERE idempotency_key=v_key;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO public.accounting_journals (jv_no, journal_date, description, status, source_type, source_id, idempotency_key, created_by, approved_by, approved_at)
  VALUES ('', (v_month + interval '1 month - 1 day')::date, 'Depreciation ' || a.asset_code || ' ' || to_char(v_month,'YYYY-MM'), 'draft', 'depreciation', a.id::text, v_key, auth.uid(), auth.uid(), now())
  RETURNING id INTO v_id;
  INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, debit_txn, credit_txn, currency) VALUES
    (v_id, 1, 'Depreciation expense ' || a.asset_code, COALESCE(a.depreciation_account_code,'MV-6801'), v_amount, 0, 'KES'),
    (v_id, 2, 'Accumulated depreciation ' || a.asset_code, COALESCE(a.accum_account_code,'MV-1040'), 0, v_amount, 'KES');
  UPDATE public.accounting_journals SET status='posted', posted_by=auth.uid(), posted_at=now() WHERE id=v_id;
  UPDATE public.accounting_fixed_assets SET accumulated_depreciation_kes = accumulated_depreciation_kes + v_amount, updated_at=now() WHERE id=_asset_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE VIEW public.accounting_journal_lines_full AS
SELECT j.id AS journal_id, j.jv_no, j.journal_date, j.period_month, j.description AS journal_description,
  j.status, j.division AS journal_division, j.country AS journal_country, j.reference AS journal_reference,
  j.document AS journal_document, j.run_number, j.source_type, j.source_id, j.idempotency_key,
  l.id AS line_id, l.line_no, l.description AS line_description, l.account_code, a.description AS account_description,
  a.reporting_class, rc.description AS reporting_class_description, rc.category AS reporting_category,
  COALESCE(l.analysis_group, a.analysis_group) AS analysis_group, a.account_type,
  COALESCE(l.division, j.division) AS division, COALESCE(l.country, j.country) AS country,
  l.property_id, l.client_id, l.employee_id, l.supplier_id, l.currency, l.fx_rate,
  l.debit_txn, l.credit_txn, l.debit_kes, l.credit_kes, COALESCE(l.reference, j.reference) AS reference, COALESCE(l.document, j.document) AS document
FROM public.accounting_journals j
JOIN public.accounting_journal_lines l ON l.journal_id = j.id
JOIN public.accounting_accounts a ON a.code = l.account_code
LEFT JOIN public.accounting_reporting_classes rc ON rc.code = a.reporting_class;

CREATE OR REPLACE VIEW public.accounting_trial_balance_current AS
SELECT account_code, account_description, reporting_class, reporting_class_description, reporting_category, analysis_group,
  SUM(debit_kes) AS debit_kes, SUM(credit_kes) AS credit_kes, SUM(debit_kes - credit_kes) AS balance_kes
FROM public.accounting_journal_lines_full WHERE status = 'posted'
GROUP BY account_code, account_description, reporting_class, reporting_class_description, reporting_category, analysis_group;
GRANT SELECT ON public.accounting_reporting_classes TO authenticated;
GRANT ALL ON public.accounting_reporting_classes TO service_role;
ALTER TABLE public.accounting_reporting_classes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_reporting_classes read" ON public.accounting_reporting_classes;
CREATE POLICY "accounting_reporting_classes read" ON public.accounting_reporting_classes FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_analysis_groups TO authenticated;
GRANT ALL ON public.accounting_analysis_groups TO service_role;
ALTER TABLE public.accounting_analysis_groups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_analysis_groups read" ON public.accounting_analysis_groups;
CREATE POLICY "accounting_analysis_groups read" ON public.accounting_analysis_groups FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_accounts TO authenticated;
GRANT ALL ON public.accounting_accounts TO service_role;
ALTER TABLE public.accounting_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_accounts read" ON public.accounting_accounts;
CREATE POLICY "accounting_accounts read" ON public.accounting_accounts FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_settings TO authenticated;
GRANT ALL ON public.accounting_settings TO service_role;
ALTER TABLE public.accounting_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_settings read" ON public.accounting_settings;
CREATE POLICY "accounting_settings read" ON public.accounting_settings FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_fx_rates TO authenticated;
GRANT ALL ON public.accounting_fx_rates TO service_role;
ALTER TABLE public.accounting_fx_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_fx_rates read" ON public.accounting_fx_rates;
CREATE POLICY "accounting_fx_rates read" ON public.accounting_fx_rates FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_journals TO authenticated;
GRANT ALL ON public.accounting_journals TO service_role;
ALTER TABLE public.accounting_journals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_journals read" ON public.accounting_journals;
CREATE POLICY "accounting_journals read" ON public.accounting_journals FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_journal_lines TO authenticated;
GRANT ALL ON public.accounting_journal_lines TO service_role;
ALTER TABLE public.accounting_journal_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_journal_lines read" ON public.accounting_journal_lines;
CREATE POLICY "accounting_journal_lines read" ON public.accounting_journal_lines FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_trial_balance_snapshots TO authenticated;
GRANT ALL ON public.accounting_trial_balance_snapshots TO service_role;
ALTER TABLE public.accounting_trial_balance_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_trial_balance_snapshots read" ON public.accounting_trial_balance_snapshots;
CREATE POLICY "accounting_trial_balance_snapshots read" ON public.accounting_trial_balance_snapshots FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_registers TO authenticated;
GRANT ALL ON public.accounting_registers TO service_role;
ALTER TABLE public.accounting_registers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_registers read" ON public.accounting_registers;
CREATE POLICY "accounting_registers read" ON public.accounting_registers FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_fixed_assets TO authenticated;
GRANT ALL ON public.accounting_fixed_assets TO service_role;
ALTER TABLE public.accounting_fixed_assets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_fixed_assets read" ON public.accounting_fixed_assets;
CREATE POLICY "accounting_fixed_assets read" ON public.accounting_fixed_assets FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_budgets TO authenticated;
GRANT ALL ON public.accounting_budgets TO service_role;
ALTER TABLE public.accounting_budgets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_budgets read" ON public.accounting_budgets;
CREATE POLICY "accounting_budgets read" ON public.accounting_budgets FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_external_links TO authenticated;
GRANT ALL ON public.accounting_external_links TO service_role;
ALTER TABLE public.accounting_external_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_external_links read" ON public.accounting_external_links;
CREATE POLICY "accounting_external_links read" ON public.accounting_external_links FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_sync_logs TO authenticated;
GRANT ALL ON public.accounting_sync_logs TO service_role;
ALTER TABLE public.accounting_sync_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_sync_logs read" ON public.accounting_sync_logs;
CREATE POLICY "accounting_sync_logs read" ON public.accounting_sync_logs FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_period_closes TO authenticated;
GRANT ALL ON public.accounting_period_closes TO service_role;
ALTER TABLE public.accounting_period_closes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_period_closes read" ON public.accounting_period_closes;
CREATE POLICY "accounting_period_closes read" ON public.accounting_period_closes FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
GRANT SELECT ON public.accounting_audit_logs TO authenticated;
GRANT ALL ON public.accounting_audit_logs TO service_role;
ALTER TABLE public.accounting_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_audit_logs read" ON public.accounting_audit_logs;
CREATE POLICY "accounting_audit_logs read" ON public.accounting_audit_logs FOR SELECT TO authenticated USING (public.can('accounting.view') OR public.can('accounting.reports') OR public.can('accounting.audit'));
DROP POLICY IF EXISTS "accounting_journals write" ON public.accounting_journals;
CREATE POLICY "accounting_journals write" ON public.accounting_journals FOR ALL TO authenticated USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_journal_lines write" ON public.accounting_journal_lines;
CREATE POLICY "accounting_journal_lines write" ON public.accounting_journal_lines FOR ALL TO authenticated USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_registers write" ON public.accounting_registers;
CREATE POLICY "accounting_registers write" ON public.accounting_registers FOR ALL TO authenticated USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_fixed_assets write" ON public.accounting_fixed_assets;
CREATE POLICY "accounting_fixed_assets write" ON public.accounting_fixed_assets FOR ALL TO authenticated USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_budgets write" ON public.accounting_budgets;
CREATE POLICY "accounting_budgets write" ON public.accounting_budgets FOR ALL TO authenticated USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_external_links write" ON public.accounting_external_links;
CREATE POLICY "accounting_external_links write" ON public.accounting_external_links FOR ALL TO authenticated USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_sync_logs write" ON public.accounting_sync_logs;
CREATE POLICY "accounting_sync_logs write" ON public.accounting_sync_logs FOR ALL TO authenticated USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_period_closes write" ON public.accounting_period_closes;
CREATE POLICY "accounting_period_closes write" ON public.accounting_period_closes FOR ALL TO authenticated USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_reporting_classes manage" ON public.accounting_reporting_classes;
CREATE POLICY "accounting_reporting_classes manage" ON public.accounting_reporting_classes FOR ALL TO authenticated USING (public.can('accounting.manage')) WITH CHECK (public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_accounts manage" ON public.accounting_accounts;
CREATE POLICY "accounting_accounts manage" ON public.accounting_accounts FOR ALL TO authenticated USING (public.can('accounting.manage')) WITH CHECK (public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_settings manage" ON public.accounting_settings;
CREATE POLICY "accounting_settings manage" ON public.accounting_settings FOR ALL TO authenticated USING (public.can('accounting.manage')) WITH CHECK (public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_fx_rates manage" ON public.accounting_fx_rates;
CREATE POLICY "accounting_fx_rates manage" ON public.accounting_fx_rates FOR ALL TO authenticated USING (public.can('accounting.manage')) WITH CHECK (public.can('accounting.manage'));
DROP POLICY IF EXISTS "accounting_analysis_groups manage" ON public.accounting_analysis_groups;
CREATE POLICY "accounting_analysis_groups manage" ON public.accounting_analysis_groups FOR ALL TO authenticated USING (public.can('accounting.manage')) WITH CHECK (public.can('accounting.manage'));
GRANT SELECT ON public.accounting_journal_lines_full TO authenticated, service_role;
GRANT SELECT ON public.accounting_trial_balance_current TO authenticated, service_role;
DO $$
DECLARE v_j uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.accounting_journals WHERE jv_no='JV-001') THEN
    INSERT INTO public.accounting_journals (jv_no, journal_date, description, division, country, status, source_type, source_id, reference, idempotency_key) VALUES ('JV-001', '2026-12-07'::date, 'Imported workbook journal JV-001', 'Murivest Group - Corporate HQ', 'Kenya', 'draft', 'workbook', 'JV-001', 'Murivest_Group_Accounting.xlsx', 'workbook:JV-001') RETURNING id INTO v_j;
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 1, '=IF($E8="","",IFERROR(VLOOKUP($E8,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-6002', 'KES', 1, 500.0, 0.0, 'Murivest_Group_Accounting.xlsx', NULL);
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 2, '=IF($E9="","",IFERROR(VLOOKUP($E9,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-1001', 'KES', 1, 0.0, 500.0, 'Murivest_Group_Accounting.xlsx', NULL);
    UPDATE public.accounting_journals SET status='posted', approved_by=created_by, approved_at=now(), posted_by=created_by, posted_at=now() WHERE id=v_j;
  END IF;
END $$;
DO $$
DECLARE v_j uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.accounting_journals WHERE jv_no='JV-002') THEN
    INSERT INTO public.accounting_journals (jv_no, journal_date, description, division, country, status, source_type, source_id, reference, idempotency_key) VALUES ('JV-002', '2026-12-13'::date, 'Imported workbook journal JV-002', 'Murivest Group - Corporate HQ', 'Kenya', 'draft', 'workbook', 'JV-002', 'Murivest_Group_Accounting.xlsx', 'workbook:JV-002') RETURNING id INTO v_j;
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 1, '=IF($E10="","",IFERROR(VLOOKUP($E10,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-6002', 'KES', 1, 500.0, 0.0, 'Murivest_Group_Accounting.xlsx', NULL);
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 2, '=IF($E11="","",IFERROR(VLOOKUP($E11,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-1001', 'KES', 1, 0.0, 500.0, 'Murivest_Group_Accounting.xlsx', NULL);
    UPDATE public.accounting_journals SET status='posted', approved_by=created_by, approved_at=now(), posted_by=created_by, posted_at=now() WHERE id=v_j;
  END IF;
END $$;
DO $$
DECLARE v_j uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.accounting_journals WHERE jv_no='JV-003') THEN
    INSERT INTO public.accounting_journals (jv_no, journal_date, description, division, country, status, source_type, source_id, reference, idempotency_key) VALUES ('JV-003', '2026-12-18'::date, 'Imported workbook journal JV-003', 'Murivest Group - Corporate HQ', 'Kenya', 'draft', 'workbook', 'JV-003', 'Murivest_Group_Accounting.xlsx', 'workbook:JV-003') RETURNING id INTO v_j;
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 1, '=IF($E12="","",IFERROR(VLOOKUP($E12,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-6002', 'KES', 1, 1000.0, 0.0, 'Murivest_Group_Accounting.xlsx', NULL);
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 2, '=IF($E13="","",IFERROR(VLOOKUP($E13,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-1001', 'KES', 1, 0.0, 1000.0, 'Murivest_Group_Accounting.xlsx', NULL);
    UPDATE public.accounting_journals SET status='posted', approved_by=created_by, approved_at=now(), posted_by=created_by, posted_at=now() WHERE id=v_j;
  END IF;
END $$;
DO $$
DECLARE v_j uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.accounting_journals WHERE jv_no='JV-004') THEN
    INSERT INTO public.accounting_journals (jv_no, journal_date, description, division, country, status, source_type, source_id, reference, idempotency_key) VALUES ('JV-004', '2026-10-02'::date, 'Imported workbook journal JV-004', 'Murivest Group - Corporate HQ', 'Kenya', 'draft', 'workbook', 'JV-004', 'Murivest_Group_Accounting.xlsx', 'workbook:JV-004') RETURNING id INTO v_j;
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 1, '=IF($E14="","",IFERROR(VLOOKUP($E14,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-1001', 'KES', 1, 37100.0, 0.0, 'Murivest_Group_Accounting.xlsx', NULL);
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 2, '=IF($E15="","",IFERROR(VLOOKUP($E15,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-4006', 'KES', 1, 0.0, 37100.0, 'Murivest_Group_Accounting.xlsx', NULL);
    UPDATE public.accounting_journals SET status='posted', approved_by=created_by, approved_at=now(), posted_by=created_by, posted_at=now() WHERE id=v_j;
  END IF;
END $$;
DO $$
DECLARE v_j uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.accounting_journals WHERE jv_no='JV-005') THEN
    INSERT INTO public.accounting_journals (jv_no, journal_date, description, division, country, status, source_type, source_id, reference, idempotency_key) VALUES ('JV-005', '2026-12-19'::date, 'Imported workbook journal JV-005', 'Murivest Group - Corporate HQ', 'Kenya', 'draft', 'workbook', 'JV-005', 'Murivest_Group_Accounting.xlsx', 'workbook:JV-005') RETURNING id INTO v_j;
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 1, '=IF($E16="","",IFERROR(VLOOKUP($E16,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-6205', 'KES', 1, 1376.78, 0.0, 'Murivest_Group_Accounting.xlsx', NULL);
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn, reference, document) VALUES (v_j, 2, '=IF($E17="","",IFERROR(VLOOKUP($E17,KeyAll,2,FALSE),"Not in CoA!"))', 'MV-1001', 'KES', 1, 0.0, 1376.78, 'Murivest_Group_Accounting.xlsx', NULL);
    UPDATE public.accounting_journals SET status='posted', approved_by=created_by, approved_at=now(), posted_by=created_by, posted_at=now() WHERE id=v_j;
  END IF;
END $$;

COMMIT;
SELECT 'accounting system applied' AS note;
