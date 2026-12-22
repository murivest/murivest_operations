-- ============================================================================
-- MURIVEST — EMPLOYEE REVENUE ATTRIBUTION, COMMISSION, COMPENSATION,
-- PERFORMANCE AND CAREER MANAGEMENT SYSTEM
--
-- Extends the existing deals / deal_attributions / wallet / targets modules.
-- All financial mutations are protected by RLS plus security-definer RPCs.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. PROFILE EXTENSIONS (staff register fields)
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS employee_number text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS employment_start_date date;

CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_employee_number
  ON public.profiles (employee_number)
  WHERE employee_number IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. CAREER LEVELS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.career_levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  salary_min numeric(14, 2) CHECK (salary_min IS NULL OR salary_min >= 0),
  salary_max numeric(14, 2) CHECK (salary_max IS NULL OR salary_max >= 0),
  commission_rate numeric(8, 6) NOT NULL CHECK (commission_rate >= 0 AND commission_rate <= 1),
  career_order integer NOT NULL UNIQUE,
  requirements text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT career_levels_salary_range CHECK (
    salary_min IS NULL OR salary_max IS NULL OR salary_max >= salary_min
  )
);

INSERT INTO public.career_levels (name, salary_min, salary_max, commission_rate, career_order, requirements)
VALUES
  ('Associate Capital Analyst', NULL, NULL, 0.030000, 1,
   'Commission-based engagement. No fixed monthly salary. Origination credit retained on escalation.'),
  ('Capital Analyst', 55000, 70000, 0.030000, 2,
   'Salaried analyst level. Actual salary per individual employment agreement.'),
  ('Senior Capital Analyst', 75000, 100000, 0.050000, 3,
   'Senior handling and conversion of escalated transactions.'),
  ('Capital Manager', 100000, 130000, 0.080000, 4,
   'Manages pipeline, team performance and client relationships.'),
  ('Senior Capital Manager', 130000, 180000, 0.100000, 5,
   'Senior management of complex transactions and departments.'),
  ('Principal, Capital & Investments', 180000, NULL, 0.150000, 6,
   'Principal-level origination, capital and strategic investment leadership. Salary negotiable.')
ON CONFLICT (name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. EMPLOYEE COMPENSATION (versioned agreements)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_compensation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  career_level_id uuid REFERENCES public.career_levels(id) ON DELETE SET NULL,
  department text,
  employment_classification text NOT NULL DEFAULT 'commission_only'
    CHECK (employment_classification IN ('commission_only', 'salaried', 'other')),
  engagement_type text,
  fixed_salary numeric(14, 2) CHECK (fixed_salary IS NULL OR fixed_salary >= 0),
  commission_rate numeric(8, 6) NOT NULL CHECK (commission_rate >= 0 AND commission_rate <= 1),
  commission_basis text NOT NULL DEFAULT 'attributed_collected_revenue',
  agreement_version text NOT NULL,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  agreement_document_path text,
  approval_status text NOT NULL DEFAULT 'draft'
    CHECK (approval_status IN ('draft', 'pending_approval', 'approved', 'rejected', 'superseded')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  last_review_date date,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_compensation_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_compensation_current
  ON public.employee_compensation (user_id)
  WHERE effective_to IS NULL;
CREATE INDEX IF NOT EXISTS idx_employee_compensation_user
  ON public.employee_compensation (user_id, effective_from DESC);

-- Create initial approved compensation profiles from existing roles.
WITH latest_role AS (
  SELECT DISTINCT ON (ur.user_id) ur.user_id, ur.role::text AS role
  FROM public.user_roles ur
  ORDER BY ur.user_id, ur.created_at DESC
),
mapped AS (
  SELECT
    p.id AS user_id,
    p.department,
    lr.role,
    CASE lr.role
      WHEN 'capital_advisor' THEN 'Associate Capital Analyst'
      WHEN 'junior_capital_advisor' THEN 'Capital Analyst'
      WHEN 'senior_advisor' THEN 'Senior Capital Analyst'
      WHEN 'country_office_manager' THEN 'Capital Manager'
      WHEN 'managing_director' THEN 'Principal, Capital & Investments'
    END AS career_level_name,
    CASE WHEN lr.role = 'capital_advisor' THEN 'commission_only' ELSE 'salaried' END AS classification
  FROM public.profiles p
  LEFT JOIN latest_role lr ON lr.user_id = p.id
)
INSERT INTO public.employee_compensation (
  user_id, career_level_id, department, employment_classification, engagement_type,
  fixed_salary, commission_rate, commission_basis, agreement_version,
  effective_from, approval_status, approved_at
)
SELECT
  m.user_id,
  cl.id,
  m.department,
  m.classification,
  'standard_employment',
  NULL,
  cl.commission_rate,
  'attributed_collected_revenue',
  'initial-role-default-v1',
  CURRENT_DATE,
  'approved',
  now()
FROM mapped m
JOIN public.career_levels cl ON cl.name = m.career_level_name
WHERE NOT EXISTS (
  SELECT 1 FROM public.employee_compensation ec
  WHERE ec.user_id = m.user_id AND ec.effective_to IS NULL
);

-- ---------------------------------------------------------------------------
-- 4. REVENUE SOURCE CONFIGURATION
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.revenue_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  fee_calculation_method text NOT NULL DEFAULT 'manual'
    CHECK (fee_calculation_method IN ('percentage', 'fixed', 'lease_owner_net', 'manual')),
  default_rate numeric(8, 6) NOT NULL DEFAULT 0 CHECK (default_rate >= 0),
  default_fixed_fee numeric(14, 2) NOT NULL DEFAULT 0 CHECK (default_fixed_fee >= 0),
  currency text NOT NULL DEFAULT 'KES',
  tax_treatment text,
  commission_eligible boolean NOT NULL DEFAULT true,
  approval_required boolean NOT NULL DEFAULT true,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.revenue_sources (
  code, name, description, fee_calculation_method, default_rate, default_fixed_fee,
  currency, tax_treatment, commission_eligible, approval_required
)
VALUES
  ('property_sale', 'Property sale commission', 'Commission on a completed property sale per approved owner mandate.',
   'percentage', 0, 0, 'KES', 'VAT as applicable', true, true),
  ('lease', 'Lease commission / representation fee', 'Lease fee calculated from the agreed contract and payer arrangement.',
   'lease_owner_net', 0, 0, 'KES', 'VAT as applicable', true, true),
  ('tenant_viewing', 'Tenant viewing fee', 'Default tenant viewing fee — configurable.',
   'fixed', 0, 500, 'KES', 'VAT as applicable', true, false),
  ('buyer_viewing', 'Buyer viewing fee', 'Default buyer viewing fee — configurable.',
   'fixed', 0, 10000, 'KES', 'VAT as applicable', true, false),
  ('auction_buyer_representation', 'Auction buyer representation', 'Default 2% auction buyer representation fee subject to engagement terms.',
   'percentage', 0.020000, 0, 'KES', 'VAT as applicable', true, true),
  ('other_buyer_service', 'Other buyer representation service', 'Other agreed buyer representation service fee.',
   'manual', 0, 0, 'KES', 'VAT as applicable', true, true)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 5. EXTEND DEALS
-- ---------------------------------------------------------------------------
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS property_id uuid REFERENCES public.properties(id) ON DELETE SET NULL;
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS originator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS deal_owner uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid();
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'KES';
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS exchange_rate numeric(14, 6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0);
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS expected_company_fee numeric(14, 2) NOT NULL DEFAULT 0 CHECK (expected_company_fee >= 0);
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS agreed_company_fee numeric(14, 2) NOT NULL DEFAULT 0 CHECK (agreed_company_fee >= 0);
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS unallocated_share numeric(5, 4) NOT NULL DEFAULT 0
  CHECK (unallocated_share >= 0 AND unallocated_share <= 1);
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS attribution_status text NOT NULL DEFAULT 'draft'
  CHECK (attribution_status IN ('draft', 'submitted', 'approved', 'rejected'));
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS cancellation_reason text;

-- Replace fixed revenue_source CHECK with FK to configurable sources.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.deals'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%revenue_source%'
  LOOP
    EXECUTE format('ALTER TABLE public.deals DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.deals'::regclass AND conname = 'deals_revenue_source_fk'
  ) THEN
    ALTER TABLE public.deals
      ADD CONSTRAINT deals_revenue_source_fk
      FOREIGN KEY (revenue_source) REFERENCES public.revenue_sources(code) ON UPDATE CASCADE;
  END IF;
END $$;

UPDATE public.deals
SET expected_company_fee = COALESCE(company_revenue, fee_basis * commission_rate)
WHERE expected_company_fee = 0 AND COALESCE(company_revenue, 0) > 0;

UPDATE public.deals
SET agreed_company_fee = expected_company_fee
WHERE agreed_company_fee = 0 AND expected_company_fee > 0;

UPDATE public.deals
SET originator_id = deal_lead
WHERE originator_id IS NULL AND deal_lead IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. EXTEND DEAL ATTRIBUTIONS
-- ---------------------------------------------------------------------------
ALTER TABLE public.deal_attributions ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.deal_attributions ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.deal_attributions ADD COLUMN IF NOT EXISTS effective_from date;
ALTER TABLE public.deal_attributions ADD COLUMN IF NOT EXISTS amendment_reason text;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.deal_attributions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.deal_attributions DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.deal_attributions
  ADD CONSTRAINT deal_attributions_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'verified', 'reversed', 'void'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_deal_attribution_user_role
  ON public.deal_attributions (deal_id, user_id, role)
  WHERE status <> 'void';

-- ---------------------------------------------------------------------------
-- 7. INVOICES, COLLECTIONS, DEAL REVENUE
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.revenue_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  invoice_number text NOT NULL UNIQUE,
  currency text NOT NULL DEFAULT 'KES',
  exchange_rate numeric(14, 6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  reporting_amount_kes numeric(14, 2) GENERATED ALWAYS AS (round(amount * exchange_rate, 2)) STORED,
  issued_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  tax_treatment text,
  status text NOT NULL DEFAULT 'issued'
    CHECK (status IN ('draft', 'issued', 'partially_collected', 'paid', 'void', 'disputed')),
  document_path text,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.revenue_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES public.revenue_invoices(id) ON DELETE SET NULL,
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'KES',
  exchange_rate numeric(14, 6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  reporting_amount_kes numeric(14, 2) GENERATED ALWAYS AS (round(amount * exchange_rate, 2)) STORED,
  entry_type text NOT NULL DEFAULT 'collection'
    CHECK (entry_type IN ('collection', 'refund', 'reversal', 'adjustment')),
  payment_method text NOT NULL DEFAULT 'bank_transfer'
    CHECK (payment_method IN ('mpesa', 'bank_transfer', 'cash', 'cheque', 'other')),
  payment_reference text,
  received_date date NOT NULL DEFAULT CURRENT_DATE,
  proof_path text,
  status text NOT NULL DEFAULT 'pending_verification'
    CHECK (status IN ('pending_verification', 'verified', 'disputed', 'refunded', 'reversed')),
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  reversal_of uuid REFERENCES public.revenue_collections(id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_revenue_collections_idempotency
  ON public.revenue_collections (invoice_id, payment_reference, entry_type)
  WHERE payment_reference IS NOT NULL AND entry_type = 'collection';
CREATE INDEX IF NOT EXISTS idx_revenue_invoices_deal ON public.revenue_invoices (deal_id);
CREATE INDEX IF NOT EXISTS idx_revenue_collections_deal ON public.revenue_collections (deal_id, status);
CREATE INDEX IF NOT EXISTS idx_revenue_collections_invoice ON public.revenue_collections (invoice_id);

CREATE TABLE IF NOT EXISTS public.deal_revenue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL UNIQUE REFERENCES public.deals(id) ON DELETE CASCADE,
  revenue_source_code text REFERENCES public.revenue_sources(code),
  currency text NOT NULL DEFAULT 'KES',
  transaction_value numeric(14, 2) NOT NULL DEFAULT 0,
  agreed_company_fee numeric(14, 2) NOT NULL DEFAULT 0,
  invoiced_amount numeric(14, 2) NOT NULL DEFAULT 0,
  invoiced_kes numeric(14, 2) NOT NULL DEFAULT 0,
  collected_amount numeric(14, 2) NOT NULL DEFAULT 0,
  collected_kes numeric(14, 2) NOT NULL DEFAULT 0,
  outstanding_amount numeric(14, 2) NOT NULL DEFAULT 0,
  outstanding_kes numeric(14, 2) NOT NULL DEFAULT 0,
  payment_reference text,
  collection_date date,
  verification_status text NOT NULL DEFAULT 'expected'
    CHECK (verification_status IN ('expected', 'invoiced', 'partially_collected', 'fully_collected',
      'verified', 'disputed', 'refunded', 'reversed', 'non_commissionable')),
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 8. COMMISSION LEDGER & PAYMENTS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  attribution_id uuid NOT NULL REFERENCES public.deal_attributions(id) ON DELETE CASCADE,
  revenue_collection_id uuid NOT NULL REFERENCES public.revenue_collections(id) ON DELETE CASCADE,
  compensation_id uuid REFERENCES public.employee_compensation(id) ON DELETE SET NULL,
  entry_type text NOT NULL DEFAULT 'commission' CHECK (entry_type IN ('commission', 'reversal', 'adjustment')),
  attributed_revenue numeric(14, 4) NOT NULL DEFAULT 0,
  commission_rate numeric(8, 6) NOT NULL CHECK (commission_rate >= 0 AND commission_rate <= 1),
  commission_amount numeric(14, 2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'KES',
  exchange_rate numeric(14, 6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  reporting_attributed_revenue_kes numeric(14, 2) NOT NULL DEFAULT 0,
  reporting_commission_amount_kes numeric(14, 2) NOT NULL DEFAULT 0,
  agreement_version text NOT NULL,
  status text NOT NULL DEFAULT 'eligible'
    CHECK (status IN ('draft', 'pending_attribution_approval', 'pending_collection', 'eligible',
      'pending_commission_approval', 'approved', 'partially_paid', 'paid', 'rejected', 'reversed', 'disputed')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commission_ledger_unique_snapshot UNIQUE (attribution_id, revenue_collection_id, entry_type)
);

CREATE INDEX IF NOT EXISTS idx_commission_ledger_user ON public.commission_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_commission_ledger_deal ON public.commission_ledger (deal_id);
CREATE INDEX IF NOT EXISTS idx_commission_ledger_status ON public.commission_ledger (status);

CREATE TABLE IF NOT EXISTS public.commission_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  commission_ledger_id uuid NOT NULL REFERENCES public.commission_ledger(id) ON DELETE CASCADE,
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'KES',
  payment_method text NOT NULL DEFAULT 'mpesa'
    CHECK (payment_method IN ('mpesa', 'bank_transfer', 'cash', 'cheque', 'other')),
  payment_reference text,
  paid_at timestamptz NOT NULL DEFAULT now(),
  paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'reversed')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_payment_reference
  ON public.commission_payments (commission_ledger_id, payment_reference)
  WHERE payment_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_commission_payments_ledger ON public.commission_payments (commission_ledger_id);

-- ---------------------------------------------------------------------------
-- 9. TARGETS, SCORECARDS, REVIEWS, CAREER, COMPENSATION RECORDS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  department text,
  target_scope text NOT NULL DEFAULT 'employee' CHECK (target_scope IN ('group', 'department', 'employee')),
  target_type text NOT NULL DEFAULT 'revenue'
    CHECK (target_type IN ('revenue', 'leads', 'conversion', 'transaction_completion',
      'property_management_service', 'other')),
  title text NOT NULL,
  description text,
  target_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
  unit text NOT NULL DEFAULT 'KES',
  period_type text NOT NULL DEFAULT 'monthly'
    CHECK (period_type IN ('daily', 'weekly', 'monthly', 'quarterly', 'annual')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'suspended', 'archived')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_targets_period CHECK (period_end >= period_start),
  CONSTRAINT employee_targets_scope_user CHECK (
    (target_scope = 'employee' AND user_id IS NOT NULL)
    OR (target_scope <> 'employee' AND user_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.performance_scorecards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  position_name text NOT NULL DEFAULT 'default' UNIQUE,
  revenue_weight integer NOT NULL DEFAULT 40 CHECK (revenue_weight >= 0),
  new_business_weight integer NOT NULL DEFAULT 20 CHECK (new_business_weight >= 0),
  conversion_weight integer NOT NULL DEFAULT 15 CHECK (conversion_weight >= 0),
  client_service_weight integer NOT NULL DEFAULT 15 CHECK (client_service_weight >= 0),
  operational_weight integer NOT NULL DEFAULT 10 CHECK (operational_weight >= 0),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT performance_scorecards_total_check CHECK (
    revenue_weight + new_business_weight + conversion_weight + client_service_weight + operational_weight = 100
  )
);

INSERT INTO public.performance_scorecards (position_name) VALUES ('default')
ON CONFLICT (position_name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.performance_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  review_period text NOT NULL,
  period_start date,
  period_end date,
  revenue_score numeric(6, 2) NOT NULL DEFAULT 0 CHECK (revenue_score >= 0 AND revenue_score <= 100),
  conversion_score numeric(6, 2) NOT NULL DEFAULT 0 CHECK (conversion_score >= 0 AND conversion_score <= 100),
  client_service_score numeric(6, 2) NOT NULL DEFAULT 0 CHECK (client_service_score >= 0 AND client_service_score <= 100),
  operational_score numeric(6, 2) NOT NULL DEFAULT 0 CHECK (operational_score >= 0 AND operational_score <= 100),
  total_score numeric(6, 2) NOT NULL DEFAULT 0 CHECK (total_score >= 0 AND total_score <= 100),
  manager_comments text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.career_progressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  current_career_level_id uuid REFERENCES public.career_levels(id) ON DELETE SET NULL,
  recommended_career_level_id uuid REFERENCES public.career_levels(id) ON DELETE SET NULL,
  date_appointed_current_grade date,
  review_period text,
  revenue_contribution_history text,
  target_achievement numeric(6, 2) DEFAULT 0,
  training_completion numeric(6, 2) DEFAULT 0,
  performance_summary text,
  manager_recommendation text,
  recommended_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  md_approval_status text NOT NULL DEFAULT 'pending'
    CHECK (md_approval_status IN ('pending', 'approved', 'rejected')),
  md_approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  md_approved_at timestamptz,
  new_compensation_terms text,
  effective_date date,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'completed', 'cancelled')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.compensation_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('fixed_salary', 'bonus', 'other_compensation', 'salary_deduction')),
  title text NOT NULL,
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'KES',
  period_start date,
  period_end date,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  paid_at timestamptz,
  paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  payment_reference text,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 10. AUDIT & APPROVALS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.revenue_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL,
  entity_id text,
  action text NOT NULL,
  previous_values jsonb,
  new_values jsonb,
  reason text,
  performed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_revenue_audit_logs_entity
  ON public.revenue_audit_logs (entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  title text NOT NULL,
  details jsonb,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text,
  related_deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL
);

-- Append-only audit log guard.
CREATE OR REPLACE FUNCTION public.prevent_revenue_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Revenue audit logs are append-only.';
END;
$$;

DROP TRIGGER IF EXISTS trg_revenue_audit_no_update ON public.revenue_audit_logs;
CREATE TRIGGER trg_revenue_audit_no_update
  BEFORE UPDATE OR DELETE ON public.revenue_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_revenue_audit_mutation();

CREATE OR REPLACE FUNCTION public.log_revenue_audit(
  _entity_type text, _entity_id text, _action text,
  _previous jsonb DEFAULT NULL, _new jsonb DEFAULT NULL, _reason text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.revenue_audit_logs (
    entity_type, entity_id, action, previous_values, new_values, reason, performed_by
  ) VALUES (
    _entity_type, _entity_id, _action, _previous, _new, _reason, auth.uid()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.log_revenue_audit(text, text, text, jsonb, jsonb, text) FROM PUBLIC, authenticated;

-- Generic audit trigger for direct admin CRUD tables.
CREATE OR REPLACE FUNCTION public.audit_revenue_table_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END;
  _new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END;
  _id text := COALESCE((_new ->> 'id'), (_old ->> 'id'));
BEGIN
  INSERT INTO public.revenue_audit_logs (
    entity_type, entity_id, action, previous_values, new_values, performed_by
  ) VALUES (TG_TABLE_NAME, _id, lower(TG_OP), _old, _new, auth.uid());
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- ---------------------------------------------------------------------------
-- 11. CALCULATION / WORKFLOW FUNCTIONS
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_deal_revenue(_deal_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d record;
  v_invoiced numeric(14,2) := 0;
  v_invoiced_kes numeric(14,2) := 0;
  v_collected_kes numeric(14,2) := 0;
  v_outstanding_kes numeric(14,2) := 0;
  v_status text := 'expected';
  v_ref text;
  v_date date;
  v_verified_by uuid;
  v_verified_at timestamptz;
  v_eligible boolean := true;
  v_has_disputed boolean := false;
  v_has_refund boolean := false;
BEGIN
  IF COALESCE(current_setting('app.refreshing_deal_revenue', true), '') = 'on' THEN
    RETURN;
  END IF;
  PERFORM set_config('app.refreshing_deal_revenue', 'on', true);

  SELECT * INTO d FROM public.deals WHERE id = _deal_id;
  IF NOT FOUND THEN
    PERFORM set_config('app.refreshing_deal_revenue', 'off', true);
    RETURN;
  END IF;

  SELECT COALESCE(rs.commission_eligible, true) INTO v_eligible
  FROM public.revenue_sources rs WHERE rs.code = d.revenue_source;
  IF v_eligible IS NULL THEN v_eligible := true; END IF;

  SELECT COALESCE(SUM(amount),0), COALESCE(SUM(reporting_amount_kes),0)
  INTO v_invoiced, v_invoiced_kes
  FROM public.revenue_invoices
  WHERE deal_id = _deal_id AND status <> 'void';

  SELECT COALESCE(SUM(CASE WHEN entry_type IN ('refund','reversal') THEN -reporting_amount_kes ELSE reporting_amount_kes END),0)
  INTO v_collected_kes
  FROM public.revenue_collections
  WHERE deal_id = _deal_id AND status = 'verified';

  SELECT EXISTS (
    SELECT 1 FROM public.revenue_collections WHERE deal_id = _deal_id AND status = 'disputed'
  ), EXISTS (
    SELECT 1 FROM public.revenue_collections WHERE deal_id = _deal_id AND entry_type IN ('refund','reversal') AND status = 'verified'
  ) INTO v_has_disputed, v_has_refund;

  SELECT payment_reference, received_date, verified_by, verified_at
  INTO v_ref, v_date, v_verified_by, v_verified_at
  FROM public.revenue_collections
  WHERE deal_id = _deal_id AND status = 'verified' AND entry_type = 'collection'
  ORDER BY verified_at DESC NULLS LAST, created_at DESC
  LIMIT 1;

  v_outstanding_kes := GREATEST(v_invoiced_kes - v_collected_kes, 0);

  IF NOT v_eligible THEN
    v_status := 'non_commissionable';
  ELSIF v_has_disputed THEN
    v_status := 'disputed';
  ELSIF v_has_refund AND v_collected_kes <= 0 THEN
    v_status := 'reversed';
  ELSIF v_invoiced_kes > 0 AND v_collected_kes >= v_invoiced_kes THEN
    v_status := 'fully_collected';
  ELSIF v_collected_kes > 0 THEN
    v_status := 'partially_collected';
  ELSIF v_invoiced_kes > 0 THEN
    v_status := 'invoiced';
  ELSE
    v_status := 'expected';
  END IF;

  INSERT INTO public.deal_revenue (
    deal_id, revenue_source_code, currency, transaction_value, agreed_company_fee,
    invoiced_amount, invoiced_kes, collected_amount, collected_kes, outstanding_amount,
    outstanding_kes, payment_reference, collection_date, verification_status,
    verified_by, verified_at, updated_at
  ) VALUES (
    d.id, d.revenue_source, d.currency, d.transaction_value, d.agreed_company_fee,
    v_invoiced, v_invoiced_kes, v_collected_kes, v_collected_kes, v_outstanding_kes,
    v_outstanding_kes, v_ref, v_date, v_status, v_verified_by, v_verified_at, now()
  )
  ON CONFLICT (deal_id) DO UPDATE SET
    revenue_source_code = EXCLUDED.revenue_source_code,
    currency = EXCLUDED.currency,
    transaction_value = EXCLUDED.transaction_value,
    agreed_company_fee = EXCLUDED.agreed_company_fee,
    invoiced_amount = EXCLUDED.invoiced_amount,
    invoiced_kes = EXCLUDED.invoiced_kes,
    collected_amount = EXCLUDED.collected_amount,
    collected_kes = EXCLUDED.collected_kes,
    outstanding_amount = EXCLUDED.outstanding_amount,
    outstanding_kes = EXCLUDED.outstanding_kes,
    payment_reference = EXCLUDED.payment_reference,
    collection_date = EXCLUDED.collection_date,
    verification_status = EXCLUDED.verification_status,
    verified_by = EXCLUDED.verified_by,
    verified_at = EXCLUDED.verified_at,
    updated_at = now();

  UPDATE public.revenue_invoices inv
  SET status = CASE
    WHEN inv.status IN ('void','disputed') THEN inv.status
    WHEN COALESCE(c.net, 0) >= inv.reporting_amount_kes THEN 'paid'
    WHEN COALESCE(c.net, 0) > 0 THEN 'partially_collected'
    ELSE 'issued'
  END,
  updated_at = now()
  FROM (
    SELECT invoice_id,
      COALESCE(SUM(CASE WHEN entry_type IN ('refund','reversal') THEN -reporting_amount_kes ELSE reporting_amount_kes END),0) AS net
    FROM public.revenue_collections
    WHERE deal_id = _deal_id AND status = 'verified' AND invoice_id IS NOT NULL
    GROUP BY invoice_id
  ) c
  WHERE inv.id = c.invoice_id;

  UPDATE public.deal_attributions
  SET attributed_revenue = round(v_collected_kes * share, 2)
  WHERE deal_id = _deal_id AND status IN ('verified', 'approved');

  PERFORM set_config('app.refreshing_deal_revenue', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_deal_revenue(uuid) FROM PUBLIC, authenticated;

-- Keep deal_revenue fresh.
CREATE OR REPLACE FUNCTION public.trg_refresh_deal_revenue_from_child()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.refresh_deal_revenue(OLD.deal_id);
    RETURN OLD;
  END IF;
  PERFORM public.refresh_deal_revenue(NEW.deal_id);
  IF TG_OP = 'UPDATE' AND NEW.deal_id IS DISTINCT FROM OLD.deal_id THEN
    PERFORM public.refresh_deal_revenue(OLD.deal_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_refresh_revenue ON public.revenue_invoices;
CREATE TRIGGER trg_invoices_refresh_revenue
  AFTER INSERT OR UPDATE OR DELETE ON public.revenue_invoices
  FOR EACH ROW EXECUTE FUNCTION public.trg_refresh_deal_revenue_from_child();

DROP TRIGGER IF EXISTS trg_collections_refresh_revenue ON public.revenue_collections;
CREATE TRIGGER trg_collections_refresh_revenue
  AFTER INSERT OR UPDATE OR DELETE ON public.revenue_collections
  FOR EACH ROW EXECUTE FUNCTION public.trg_refresh_deal_revenue_from_child();

CREATE OR REPLACE FUNCTION public.trg_deal_refresh_revenue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.refresh_deal_revenue(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_deals_refresh_revenue ON public.deals;
CREATE TRIGGER trg_deals_refresh_revenue
  AFTER INSERT OR UPDATE OF revenue_source, agreed_company_fee, transaction_value, currency ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.trg_deal_refresh_revenue();

-- Guard approved attribution schedules; system recomputation of amount is allowed.
CREATE OR REPLACE FUNCTION public.guard_attribution_immutability()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('verified', 'approved', 'reversed', 'void')
       AND COALESCE(current_setting('app.attribution_amendment', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Approved attribution allocations are immutable. Use the controlled amendment process.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IN ('verified', 'approved', 'reversed', 'void')
     AND COALESCE(current_setting('app.attribution_amendment', true), '') <> 'on' THEN
    IF NEW.share IS DISTINCT FROM OLD.share
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.role IS DISTINCT FROM OLD.role
       OR NEW.deal_id IS DISTINCT FROM OLD.deal_id
       OR NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Approved attribution allocations are immutable. Use the controlled amendment process.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_attribution_immutability ON public.deal_attributions;
CREATE TRIGGER trg_guard_attribution_immutability
  BEFORE UPDATE OR DELETE ON public.deal_attributions
  FOR EACH ROW EXECUTE FUNCTION public.guard_attribution_immutability();

-- Attributed revenue always reflects verified collected revenue, never billed expected fee.
CREATE OR REPLACE FUNCTION public.set_attribution_collected_value()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _net numeric(14,2) := 0;
BEGIN
  IF NEW.status IN ('verified', 'approved') THEN
    SELECT COALESCE(SUM(CASE WHEN entry_type IN ('refund','reversal') THEN -reporting_amount_kes ELSE reporting_amount_kes END), 0)
    INTO _net
    FROM public.revenue_collections
    WHERE deal_id = NEW.deal_id AND status = 'verified';
    NEW.attributed_revenue := round(_net * NEW.share, 2);
  ELSIF NEW.status IN ('reversed','void') THEN
    NEW.attributed_revenue := 0;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_attribution_collected_value ON public.deal_attributions;
CREATE TRIGGER trg_set_attribution_collected_value
  BEFORE INSERT OR UPDATE ON public.deal_attributions
  FOR EACH ROW EXECUTE FUNCTION public.set_attribution_collected_value();

-- Guard verified collections against silent overwrite.
CREATE OR REPLACE FUNCTION public.guard_verified_collection()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF COALESCE(current_setting('app.financial_adjustment', true), '') = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' AND OLD.status = 'verified' THEN
    RAISE EXCEPTION 'Verified collections cannot be deleted; record a reversal instead.';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'verified' AND (
    NEW.amount IS DISTINCT FROM OLD.amount
    OR NEW.currency IS DISTINCT FROM OLD.currency
    OR NEW.exchange_rate IS DISTINCT FROM OLD.exchange_rate
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.entry_type IS DISTINCT FROM OLD.entry_type
    OR NEW.deal_id IS DISTINCT FROM OLD.deal_id
  ) THEN
    RAISE EXCEPTION 'Verified collections cannot be edited; record a reversal/adjustment instead.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_verified_collection ON public.revenue_collections;
CREATE TRIGGER trg_guard_verified_collection
  BEFORE UPDATE OR DELETE ON public.revenue_collections
  FOR EACH ROW EXECUTE FUNCTION public.guard_verified_collection();

-- Guard approved compensation agreement terms.
CREATE OR REPLACE FUNCTION public.guard_approved_compensation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.approval_status = 'approved'
     AND COALESCE(current_setting('app.compensation_approval', true), '') <> 'on' THEN
    IF NEW.commission_rate IS DISTINCT FROM OLD.commission_rate
       OR NEW.fixed_salary IS DISTINCT FROM OLD.fixed_salary
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.career_level_id IS DISTINCT FROM OLD.career_level_id
       OR NEW.employment_classification IS DISTINCT FROM OLD.employment_classification
       OR NEW.agreement_version IS DISTINCT FROM OLD.agreement_version
       OR NEW.approval_status IS DISTINCT FROM OLD.approval_status THEN
      RAISE EXCEPTION 'Approved compensation terms are versioned and immutable. Create a new agreement version.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_approved_compensation ON public.employee_compensation;
CREATE TRIGGER trg_guard_approved_compensation
  BEFORE UPDATE ON public.employee_compensation
  FOR EACH ROW EXECUTE FUNCTION public.guard_approved_compensation();

-- Preserve original originator when first origination contributor is recorded.
CREATE OR REPLACE FUNCTION public.set_deal_originator_from_attribution()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.role = 'origination' THEN
    UPDATE public.deals
    SET originator_id = COALESCE(originator_id, NEW.user_id)
    WHERE id = NEW.deal_id AND originator_id IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_deal_originator ON public.deal_attributions;
CREATE TRIGGER trg_set_deal_originator
  AFTER INSERT ON public.deal_attributions
  FOR EACH ROW EXECUTE FUNCTION public.set_deal_originator_from_attribution();

-- Generate commission ledger snapshots for a verified collection.
CREATE OR REPLACE FUNCTION public.generate_collection_commission(_collection_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
  d record;
  a record;
  comp record;
  _source_eligible boolean := true;
  _signed_kes numeric(14,2);
  _attributed numeric(14,4);
  _commission numeric(14,2);
  _inserted integer := 0;
  _row_count integer := 0;
BEGIN
  SELECT * INTO c FROM public.revenue_collections WHERE id = _collection_id;
  IF NOT FOUND THEN RETURN 0; END IF;
  SELECT * INTO d FROM public.deals WHERE id = c.deal_id;
  IF NOT FOUND THEN RETURN 0; END IF;

  SELECT COALESCE(rs.commission_eligible, true) INTO _source_eligible
  FROM public.revenue_sources rs WHERE rs.code = d.revenue_source;
  IF _source_eligible IS NOT TRUE THEN RETURN 0; END IF;

  _signed_kes := CASE WHEN c.entry_type IN ('refund', 'reversal') THEN -c.reporting_amount_kes ELSE c.reporting_amount_kes END;
  IF c.entry_type = 'adjustment' THEN
    -- Adjustments are treated as signed reversals only when negative adjustments are passed as reversal rows.
    _signed_kes := c.reporting_amount_kes;
  END IF;

  FOR a IN
    SELECT * FROM public.deal_attributions
    WHERE deal_id = c.deal_id AND status IN ('verified', 'approved') AND share > 0
  LOOP
    SELECT * INTO comp
    FROM public.employee_compensation ec
    WHERE ec.user_id = a.user_id
      AND ec.approval_status = 'approved'
      AND ec.effective_from <= c.received_date
      AND (ec.effective_to IS NULL OR ec.effective_to >= c.received_date)
    ORDER BY ec.effective_from DESC, ec.created_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
      SELECT * INTO comp
      FROM public.employee_compensation ec
      WHERE ec.user_id = a.user_id
        AND ec.approval_status = 'approved'
        AND ec.effective_from <= CURRENT_DATE
      ORDER BY ec.effective_from DESC, ec.created_at DESC
      LIMIT 1;
    END IF;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No approved compensation profile exists for employee %', a.user_id;
    END IF;

    _attributed := round(_signed_kes * a.share, 4);
    _commission := round(_attributed * comp.commission_rate, 2);
    _row_count := _row_count + 1;

    INSERT INTO public.commission_ledger (
      user_id, deal_id, attribution_id, revenue_collection_id, compensation_id,
      entry_type, attributed_revenue, commission_rate, commission_amount, currency,
      exchange_rate, reporting_attributed_revenue_kes, reporting_commission_amount_kes,
      agreement_version, status
    ) VALUES (
      a.user_id, c.deal_id, a.id, c.id, comp.id,
      CASE WHEN c.entry_type = 'collection' THEN 'commission' ELSE 'reversal' END,
      _attributed, comp.commission_rate, _commission, 'KES',
      1, round(_attributed, 2), _commission,
      comp.agreement_version, CASE WHEN _commission < 0 THEN 'eligible' ELSE 'eligible' END
    )
    ON CONFLICT (attribution_id, revenue_collection_id, entry_type) DO NOTHING;
    GET DIAGNOSTICS _inserted = ROW_COUNT;
    IF _inserted > 0 THEN
      PERFORM public.log_revenue_audit(
        'commission_ledger', NULL, 'generated',
        NULL,
        jsonb_build_object(
          'user_id', a.user_id, 'deal_id', c.deal_id, 'collection_id', c.id,
          'attributed_revenue', _attributed, 'commission_rate', comp.commission_rate,
          'commission_amount', _commission, 'agreement_version', comp.agreement_version
        ),
        'Generated from verified collection'
      );
    END IF;
  END LOOP;

  RETURN _row_count;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_collection_commission(uuid) FROM PUBLIC, authenticated;

-- Finance verifies or disputes a collection and generates snapshots.
CREATE OR REPLACE FUNCTION public.verify_revenue_collection(
  _collection_id uuid, _decision text, _note text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  c record;
  _new_status text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.can('revenue.verify') THEN
    RAISE EXCEPTION 'Your role does not permit revenue verification';
  END IF;
  IF _decision NOT IN ('verify', 'dispute') THEN
    RAISE EXCEPTION 'Decision must be verify or dispute';
  END IF;

  SELECT * INTO c FROM public.revenue_collections WHERE id = _collection_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Collection not found'; END IF;
  IF c.status <> 'pending_verification' THEN
    RAISE EXCEPTION 'Only pending collections can be verified or disputed';
  END IF;

  _new_status := CASE WHEN _decision = 'verify' THEN 'verified' ELSE 'disputed' END;
  UPDATE public.revenue_collections
  SET status = _new_status, verified_by = _uid, verified_at = now(), notes = COALESCE(_note, notes), updated_at = now()
  WHERE id = c.id;

  PERFORM public.refresh_deal_revenue(c.deal_id);
  IF _new_status = 'verified' THEN
    PERFORM public.generate_collection_commission(c.id);
  END IF;

  PERFORM public.log_revenue_audit(
    'revenue_collections', c.id::text, _new_status,
    jsonb_build_object('status', c.status),
    jsonb_build_object('status', _new_status),
    _note
  );
END;
$$;

-- Reverse a verified collection by creating a new negative ledger entry via reversal row.
CREATE OR REPLACE FUNCTION public.reverse_revenue_collection(_collection_id uuid, _reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  c record;
  _new_id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.can('revenue.verify') AND NOT public.can('revenue.manage') THEN
    RAISE EXCEPTION 'Your role does not permit revenue reversal';
  END IF;
  IF _reason IS NULL OR btrim(_reason) = '' THEN
    RAISE EXCEPTION 'A reversal reason is required';
  END IF;

  SELECT * INTO c FROM public.revenue_collections WHERE id = _collection_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Collection not found'; END IF;
  IF c.status <> 'verified' OR c.entry_type <> 'collection' THEN
    RAISE EXCEPTION 'Only verified collections can be reversed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.revenue_collections WHERE reversal_of = c.id) THEN
    RAISE EXCEPTION 'This collection has already been reversed';
  END IF;

  PERFORM set_config('app.financial_adjustment', 'on', true);
  UPDATE public.revenue_collections SET status = 'reversed', updated_at = now() WHERE id = c.id;

  INSERT INTO public.revenue_collections (
    deal_id, invoice_id, amount, currency, exchange_rate, entry_type, payment_method,
    payment_reference, received_date, status, verified_by, verified_at, reversal_of, notes, created_by
  ) VALUES (
    c.deal_id, c.invoice_id, c.amount, c.currency, c.exchange_rate, 'reversal', c.payment_method,
    'REV-' || left(c.id::text, 8), CURRENT_DATE, 'verified', _uid, now(), c.id, _reason, _uid
  ) RETURNING id INTO _new_id;

  PERFORM public.refresh_deal_revenue(c.deal_id);
  PERFORM public.generate_collection_commission(_new_id);

  PERFORM public.log_revenue_audit(
    'revenue_collections', c.id::text, 'reversed',
    jsonb_build_object('status', c.status), jsonb_build_object('status', 'reversed', 'reversal_id', _new_id),
    _reason
  );
  RETURN _new_id;
END;
$$;

-- Approve a complete allocation schedule (totals 100% unless explicit firm-retained share).
CREATE OR REPLACE FUNCTION public.approve_attribution_schedule(_deal_id uuid, _note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  d record;
  _sum numeric(8,4) := 0;
  _count integer := 0;
  a record;
  c record;
  _old jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (public.can('attribution.approve') OR public.can('training.admin')) THEN
    RAISE EXCEPTION 'Your role does not permit attribution approval';
  END IF;

  SELECT * INTO d FROM public.deals WHERE id = _deal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Deal not found'; END IF;
  IF d.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Cancelled deals cannot be approved'; END IF;

  SELECT COALESCE(SUM(share),0), COUNT(*)
  INTO _sum, _count
  FROM public.deal_attributions
  WHERE deal_id = _deal_id AND status NOT IN ('rejected','void');

  IF _count = 0 THEN RAISE EXCEPTION 'Add at least one attribution before approval'; END IF;
  IF ABS(_sum - (1 - COALESCE(d.unallocated_share, 0))) > 0.0001 THEN
    RAISE EXCEPTION 'Attribution shares total % but must equal % (including recorded unallocated share)',
      round(_sum * 100, 2), round((1 - COALESCE(d.unallocated_share, 0)) * 100, 2);
  END IF;
  IF COALESCE(d.originator_id, d.deal_lead) IS NULL THEN
    RAISE EXCEPTION 'The deal must record an originator before attribution approval';
  END IF;

  SELECT jsonb_agg(to_jsonb(x)) INTO _old
  FROM public.deal_attributions x WHERE x.deal_id = _deal_id;

  PERFORM set_config('app.attribution_amendment', 'on', true);
  UPDATE public.deal_attributions
  SET status = 'verified', approved_by = _uid, approved_at = now(),
      effective_from = COALESCE(effective_from, CURRENT_DATE), updated_at = now()
  WHERE deal_id = _deal_id AND status NOT IN ('rejected','void');

  UPDATE public.deals
  SET attribution_status = 'approved', updated_at = now()
  WHERE id = _deal_id;

  PERFORM set_config('app.attribution_amendment', 'off', true);
  PERFORM public.refresh_deal_revenue(_deal_id);

  -- Generate commission snapshots for any collections verified before attribution approval.
  FOR c IN SELECT * FROM public.revenue_collections WHERE deal_id = _deal_id AND status = 'verified' LOOP
    PERFORM public.generate_collection_commission(c.id);
  END LOOP;

  PERFORM public.log_revenue_audit(
    'deal_attributions', _deal_id::text, 'approved', _old,
    (SELECT jsonb_agg(to_jsonb(x)) FROM public.deal_attributions x WHERE x.deal_id = _deal_id),
    _note
  );

  UPDATE public.approval_requests
  SET status = 'approved', decided_by = _uid, decided_at = now(), decision_note = _note
  WHERE entity_type = 'deal_attributions' AND entity_id = _deal_id::text AND status = 'pending';
END;
$$;

CREATE OR REPLACE FUNCTION public.amend_deal_attribution(
  _attribution_id uuid, _new_share numeric, _new_user_id uuid, _new_role text, _reason text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  old_row record;
  d record;
  _old jsonb;
  _new jsonb;
  _sum numeric(8,4);
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (public.can('attribution.manage') OR public.can('attribution.approve')) THEN
    RAISE EXCEPTION 'Your role does not permit attribution amendments';
  END IF;
  IF _reason IS NULL OR btrim(_reason) = '' THEN RAISE EXCEPTION 'An amendment reason is required'; END IF;

  SELECT * INTO old_row FROM public.deal_attributions WHERE id = _attribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Attribution not found'; END IF;
  SELECT * INTO d FROM public.deals WHERE id = old_row.deal_id FOR UPDATE;
  IF _new_share <= 0 OR _new_share > 1 THEN RAISE EXCEPTION 'Share must be between 0 and 1'; END IF;
  IF _new_role NOT IN ('origination','investor_acquisition','client_conversion','deal_execution','negotiation','closing') THEN
    RAISE EXCEPTION 'Invalid contribution role';
  END IF;

  _old := to_jsonb(old_row);
  PERFORM set_config('app.attribution_amendment', 'on', true);
  UPDATE public.deal_attributions
  SET share = _new_share, user_id = _new_user_id, role = _new_role,
      status = 'verified', approved_by = _uid, approved_at = now(),
      amendment_reason = _reason, updated_at = now()
  WHERE id = _attribution_id;

  SELECT COALESCE(SUM(share),0) INTO _sum
  FROM public.deal_attributions WHERE deal_id = d.id AND status NOT IN ('rejected','void');
  IF ABS(_sum - (1 - COALESCE(d.unallocated_share, 0))) > 0.0001 THEN
    RAISE EXCEPTION 'Amended shares total % but must equal %',
      round(_sum * 100, 2), round((1 - COALESCE(d.unallocated_share, 0)) * 100, 2);
  END IF;

  SELECT to_jsonb(x) INTO _new FROM public.deal_attributions x WHERE x.id = _attribution_id;
  PERFORM set_config('app.attribution_amendment', 'off', true);
  PERFORM public.refresh_deal_revenue(d.id);

  -- Regenerate snapshots for existing verified collections using new schedule.
  DELETE FROM public.commission_ledger WHERE attribution_id = _attribution_id AND status IN ('eligible','pending_commission_approval');
  PERFORM public.generate_collection_commission(rc.id)
  FROM public.revenue_collections rc WHERE rc.deal_id = d.id AND rc.status = 'verified';

  PERFORM public.log_revenue_audit('deal_attributions', _attribution_id::text, 'amended', _old, _new, _reason);
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_commission_entry(
  _ledger_id uuid, _decision text, _note text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  row_l record;
  _status text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.can('commission.approve') THEN
    RAISE EXCEPTION 'Your role does not permit commission approval';
  END IF;
  IF _decision NOT IN ('approve', 'reject') THEN RAISE EXCEPTION 'Invalid decision'; END IF;

  SELECT * INTO row_l FROM public.commission_ledger WHERE id = _ledger_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Commission entry not found'; END IF;
  IF row_l.user_id = _uid THEN RAISE EXCEPTION 'You cannot approve your own commission entry'; END IF;
  IF row_l.status NOT IN ('eligible', 'pending_commission_approval') THEN
    RAISE EXCEPTION 'Commission entry is not awaiting approval';
  END IF;
  IF row_l.commission_amount < 0 THEN
    RAISE EXCEPTION 'Reversal/adjustment entries are processed automatically and cannot be paid';
  END IF;

  _status := CASE WHEN _decision = 'approve' THEN 'approved' ELSE 'rejected' END;
  UPDATE public.commission_ledger
  SET status = _status, approved_by = _uid, approved_at = now(), updated_at = now()
  WHERE id = _ledger_id;

  PERFORM public.log_revenue_audit(
    'commission_ledger', _ledger_id::text, _status,
    jsonb_build_object('status', row_l.status), jsonb_build_object('status', _status), _note
  );

  UPDATE public.approval_requests
  SET status = CASE WHEN _decision = 'approve' THEN 'approved' ELSE 'rejected' END,
      decided_by = _uid, decided_at = now(), decision_note = _note
  WHERE entity_type = 'commission_ledger' AND entity_id = _ledger_id::text AND status = 'pending';
END;
$$;

CREATE OR REPLACE FUNCTION public.record_commission_payment(
  _ledger_id uuid, _amount numeric, _method text, _reference text,
  _paid_at timestamptz DEFAULT now(), _notes text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  l record;
  _paid numeric(14,2) := 0;
  _payment_id uuid;
  _remaining numeric(14,2);
  _new_status text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.can('commission.pay') THEN
    RAISE EXCEPTION 'Your role does not permit commission payments';
  END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'Payment amount must be positive'; END IF;
  IF _method NOT IN ('mpesa','bank_transfer','cash','cheque','other') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  SELECT * INTO l FROM public.commission_ledger WHERE id = _ledger_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Commission entry not found'; END IF;
  IF l.status NOT IN ('approved', 'partially_paid') THEN
    RAISE EXCEPTION 'Only approved commission entries can be paid';
  END IF;
  IF l.reporting_commission_amount_kes <= 0 THEN
    RAISE EXCEPTION 'This entry has no payable commission';
  END IF;

  SELECT COALESCE(SUM(amount),0) INTO _paid
  FROM public.commission_payments
  WHERE commission_ledger_id = _ledger_id AND status = 'recorded';

  _remaining := l.reporting_commission_amount_kes - _paid;
  IF _amount > _remaining + 0.005 THEN
    RAISE EXCEPTION 'Payment exceeds outstanding commission (%)', round(_remaining, 2);
  END IF;

  INSERT INTO public.commission_payments (
    user_id, commission_ledger_id, amount, currency, payment_method,
    payment_reference, paid_at, paid_by, notes
  ) VALUES (
    l.user_id, l.id, round(_amount, 2), 'KES', _method,
    NULLIF(btrim(COALESCE(_reference, '')), ''), COALESCE(_paid_at, now()), _uid, _notes
  ) RETURNING id INTO _payment_id;

  _new_status := CASE WHEN _paid + _amount >= l.reporting_commission_amount_kes - 0.005 THEN 'paid' ELSE 'partially_paid' END;
  UPDATE public.commission_ledger
  SET status = _new_status, updated_at = now()
  WHERE id = _ledger_id;

  PERFORM public.log_revenue_audit(
    'commission_payments', _payment_id::text, 'recorded',
    NULL,
    jsonb_build_object('ledger_id', _ledger_id, 'amount', _amount, 'method', _method, 'reference', _reference),
    _notes
  );
  RETURN _payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reverse_commission_payment(_payment_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  p record;
  _paid numeric(14,2) := 0;
  _amount numeric(14,2) := 0;
  _new_status text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.can('commission.pay') AND NOT public.can('commission.manage') THEN
    RAISE EXCEPTION 'Your role does not permit payment reversal';
  END IF;
  IF _reason IS NULL OR btrim(_reason) = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;

  SELECT * INTO p FROM public.commission_payments WHERE id = _payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF p.status = 'reversed' THEN RAISE EXCEPTION 'Payment is already reversed'; END IF;

  UPDATE public.commission_payments
  SET status = 'reversed', notes = COALESCE(notes || E'\n', '') || 'Reversal: ' || _reason, updated_at = now()
  WHERE id = _payment_id;

  SELECT * INTO p FROM public.commission_payments WHERE id = _payment_id;
  SELECT COALESCE(SUM(amount),0) INTO _paid
  FROM public.commission_payments
  WHERE commission_ledger_id = p.commission_ledger_id AND status = 'recorded';
  SELECT reporting_commission_amount_kes INTO _amount
  FROM public.commission_ledger WHERE id = p.commission_ledger_id;

  _new_status := CASE
    WHEN _paid >= _amount - 0.005 THEN 'paid'
    WHEN _paid > 0 THEN 'partially_paid'
    ELSE 'approved'
  END;
  UPDATE public.commission_ledger
  SET status = _new_status, updated_at = now()
  WHERE id = p.commission_ledger_id;

  PERFORM public.log_revenue_audit(
    'commission_payments', _payment_id::text, 'reversed',
    jsonb_build_object('status', 'recorded'), jsonb_build_object('status', 'reversed'), _reason
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_employee_compensation(
  _compensation_id uuid, _decision text, _note text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  c record;
  _current_effective date;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.can('compensation.manage') THEN
    RAISE EXCEPTION 'Your role does not permit compensation approvals';
  END IF;
  IF _decision NOT IN ('approve', 'reject') THEN RAISE EXCEPTION 'Invalid decision'; END IF;

  SELECT * INTO c FROM public.employee_compensation WHERE id = _compensation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Compensation agreement not found'; END IF;
  IF c.approval_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'Only draft or pending compensation agreements can be approved';
  END IF;

  IF _decision = 'reject' THEN
    UPDATE public.employee_compensation
    SET approval_status = 'rejected', approved_by = _uid, approved_at = now(), updated_at = now()
    WHERE id = _compensation_id;
  ELSE
    SELECT MAX(effective_from) INTO _current_effective
    FROM public.employee_compensation
    WHERE user_id = c.user_id AND id <> c.id AND approval_status = 'approved';
    IF _current_effective IS NOT NULL AND c.effective_from <= _current_effective THEN
      RAISE EXCEPTION 'New compensation effective date must be after the current approved agreement (%)', _current_effective;
    END IF;

    PERFORM set_config('app.compensation_approval', 'on', true);
    UPDATE public.employee_compensation
    SET approval_status = 'superseded', effective_to = c.effective_from - 1, updated_at = now()
    WHERE user_id = c.user_id AND id <> c.id AND approval_status = 'approved' AND effective_to IS NULL;

    UPDATE public.employee_compensation
    SET approval_status = 'approved', approved_by = _uid, approved_at = now(), updated_at = now()
    WHERE id = _compensation_id;
  END IF;

  PERFORM public.log_revenue_audit(
    'employee_compensation', _compensation_id::text,
    CASE WHEN _decision = 'approve' THEN 'approved' ELSE 'rejected' END,
    jsonb_build_object('approval_status', c.approval_status),
    jsonb_build_object('decision', _decision),
    _note
  );
END;
$$;

-- User-scoped deal access helper (used by RLS).
CREATE OR REPLACE FUNCTION public.user_has_deal_access(_deal_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    public.can('revenue.view_all') OR public.can('attribution.view_all')
    OR public.can('commission.view_all') OR public.can('performance.view_all')
    OR public.can('training.manage') OR public.can('training.admin')
    OR EXISTS (
      SELECT 1 FROM public.deals d
      WHERE d.id = _deal_id AND (
        d.deal_lead = auth.uid() OR d.originator_id = auth.uid() OR d.deal_owner = auth.uid()
        OR d.created_by = auth.uid()
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.deal_attributions da
      WHERE da.deal_id = _deal_id AND da.user_id = auth.uid()
    );
$$;

-- ---------------------------------------------------------------------------
-- 12. PERMISSIONS
-- ---------------------------------------------------------------------------
INSERT INTO public.role_permissions (role, permission)
SELECT r.role::public.app_role, p.permission
FROM (VALUES
  ('managing_director'),
  ('operations_administrator'),
  ('country_office_manager'),
  ('senior_advisor'),
  ('junior_capital_advisor'),
  ('capital_advisor'),
  ('secretariat'),
  ('applicant')
) AS r(role)
CROSS JOIN (VALUES
  ('revenue.view_all'), ('revenue.view_own'), ('revenue.create'), ('revenue.manage'), ('revenue.verify'),
  ('attribution.view_all'), ('attribution.view_own'), ('attribution.create'), ('attribution.manage'), ('attribution.approve'),
  ('commission.view_all'), ('commission.view_own'), ('commission.review'), ('commission.approve'), ('commission.manage'), ('commission.pay'),
  ('targets.view_all'), ('targets.view_own'), ('targets.manage'),
  ('performance.view_all'), ('performance.view_own'), ('performance.review'),
  ('compensation.view_all'), ('compensation.view_own'), ('compensation.manage'),
  ('career.manage'), ('revenue.audit')
) AS p(permission)
WHERE (
  -- Managing Director: all new permissions
  r.role = 'managing_director'
  -- Operations Administrator: employee, compensation, targets, revenue operations & finance workflows
  OR (r.role = 'operations_administrator' AND p.permission IN (
    'revenue.view_all','revenue.view_own','revenue.create','revenue.manage','revenue.verify',
    'attribution.view_all','attribution.view_own','attribution.create','attribution.manage',
    'commission.view_all','commission.view_own','commission.review','commission.pay','commission.manage',
    'targets.view_all','targets.view_own','targets.manage',
    'performance.view_all','performance.view_own','performance.review',
    'compensation.view_all','compensation.view_own','compensation.manage',
    'career.manage','revenue.audit'
  ))
  -- Department managers / capital managers: department view, review and operational powers
  OR (r.role IN ('country_office_manager','senior_advisor') AND p.permission IN (
    'revenue.view_all','revenue.view_own','revenue.create','attribution.view_all','attribution.view_own',
    'attribution.create','attribution.manage','attribution.approve',
    'commission.view_all','commission.view_own','commission.review',
    'targets.view_all','targets.view_own','targets.manage',
    'performance.view_all','performance.view_own','performance.review'
  ))
  -- All staff get personal portal permissions
  OR (r.role IN ('secretariat','junior_capital_advisor','capital_advisor','applicant') AND p.permission IN (
    'revenue.view_own','attribution.view_own','attribution.create','commission.view_own',
    'targets.view_own','performance.view_own','compensation.view_own'
  ))
  OR (r.role = 'junior_capital_advisor' AND p.permission = 'targets.view_own')
)
ON CONFLICT (role, permission) DO NOTHING;

-- Ensure existing operational roles still hold legacy aliases used by old screens.
INSERT INTO public.role_permissions (role, permission) VALUES
  ('operations_administrator', 'commission.view'),
  ('operations_administrator', 'commission.review'),
  ('operations_administrator', 'commission.manage'),
  ('managing_director', 'commission.view'),
  ('managing_director', 'commission.approve'),
  ('managing_director', 'commission.pay')
ON CONFLICT (role, permission) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 13. RLS + GRANTS FOR NEW / EXTENDED TABLES
-- ---------------------------------------------------------------------------
-- Career levels
GRANT SELECT, INSERT, UPDATE ON public.career_levels TO authenticated;
GRANT ALL ON public.career_levels TO service_role;
ALTER TABLE public.career_levels ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "career_levels read" ON public.career_levels;
CREATE POLICY "career_levels read" ON public.career_levels FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "career_levels manage" ON public.career_levels;
CREATE POLICY "career_levels manage" ON public.career_levels FOR ALL TO authenticated
  USING (public.can('career.manage') OR public.can('compensation.manage'))
  WITH CHECK (public.can('career.manage') OR public.can('compensation.manage'));

-- Employee compensation
GRANT SELECT, INSERT, UPDATE ON public.employee_compensation TO authenticated;
GRANT ALL ON public.employee_compensation TO service_role;
ALTER TABLE public.employee_compensation ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "employee_compensation read" ON public.employee_compensation;
CREATE POLICY "employee_compensation read" ON public.employee_compensation FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('compensation.view_all') OR public.can('compensation.manage'));
DROP POLICY IF EXISTS "employee_compensation insert" ON public.employee_compensation;
CREATE POLICY "employee_compensation insert" ON public.employee_compensation FOR INSERT TO authenticated
  WITH CHECK (public.can('compensation.manage'));
DROP POLICY IF EXISTS "employee_compensation update" ON public.employee_compensation;
CREATE POLICY "employee_compensation update" ON public.employee_compensation FOR UPDATE TO authenticated
  USING (public.can('compensation.manage')) WITH CHECK (public.can('compensation.manage'));

-- Revenue sources
GRANT SELECT, INSERT, UPDATE ON public.revenue_sources TO authenticated;
GRANT ALL ON public.revenue_sources TO service_role;
ALTER TABLE public.revenue_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "revenue_sources read" ON public.revenue_sources;
CREATE POLICY "revenue_sources read" ON public.revenue_sources FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "revenue_sources manage" ON public.revenue_sources;
CREATE POLICY "revenue_sources manage" ON public.revenue_sources FOR ALL TO authenticated
  USING (public.can('revenue.manage')) WITH CHECK (public.can('revenue.manage'));

-- Deals: replace policies with coherent read/write access
DROP POLICY IF EXISTS "deals training managers read" ON public.deals;
DROP POLICY IF EXISTS "deals training managers insert" ON public.deals;
DROP POLICY IF EXISTS "deals admin update" ON public.deals;
DROP POLICY IF EXISTS "deals admin delete" ON public.deals;
DROP POLICY IF EXISTS "deals read" ON public.deals;
DROP POLICY IF EXISTS "deals insert" ON public.deals;
DROP POLICY IF EXISTS "deals update" ON public.deals;
DROP POLICY IF EXISTS "deals delete" ON public.deals;
CREATE POLICY "deals read" ON public.deals FOR SELECT TO authenticated
  USING (public.user_has_deal_access(id));
CREATE POLICY "deals insert" ON public.deals FOR INSERT TO authenticated
  WITH CHECK (
    public.can('training.manage') OR public.can('revenue.create') OR public.can('attribution.create')
  );
CREATE POLICY "deals update" ON public.deals FOR UPDATE TO authenticated
  USING (
    public.can('training.admin') OR public.can('revenue.manage') OR public.can('attribution.manage')
    OR (
      public.can('attribution.create') AND (deal_lead = auth.uid() OR deal_owner = auth.uid() OR created_by = auth.uid())
      AND attribution_status IN ('draft','rejected') AND stage <> 'completed'
    )
  )
  WITH CHECK (
    public.can('training.admin') OR public.can('revenue.manage') OR public.can('attribution.manage')
    OR (
      public.can('attribution.create') AND (deal_lead = auth.uid() OR deal_owner = auth.uid() OR created_by = auth.uid())
      AND attribution_status IN ('draft','rejected') AND stage <> 'completed'
    )
  );
CREATE POLICY "deals delete" ON public.deals FOR DELETE TO authenticated
  USING (public.can('training.admin'));

-- Deal attributions
DROP POLICY IF EXISTS "deal attributions training managers read" ON public.deal_attributions;
DROP POLICY IF EXISTS "deal attributions training managers insert" ON public.deal_attributions;
DROP POLICY IF EXISTS "deal attributions update" ON public.deal_attributions;
DROP POLICY IF EXISTS "deal attributions admin delete" ON public.deal_attributions;
DROP POLICY IF EXISTS "deal_attributions read" ON public.deal_attributions;
DROP POLICY IF EXISTS "deal_attributions insert" ON public.deal_attributions;
DROP POLICY IF EXISTS "deal_attributions update" ON public.deal_attributions;
DROP POLICY IF EXISTS "deal_attributions delete" ON public.deal_attributions;
CREATE POLICY "deal_attributions read" ON public.deal_attributions FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.can('training.manage') OR public.can('training.admin')
    OR public.can('attribution.view_all') OR public.can('attribution.manage') OR public.can('attribution.approve')
    OR public.can('revenue.view_all') OR public.can('commission.view_all')
    OR public.can('performance.view_all') OR public.can('performance.review')
  );
CREATE POLICY "deal_attributions insert" ON public.deal_attributions FOR INSERT TO authenticated
  WITH CHECK (
    (
      (public.can('training.manage') OR public.can('training.admin') OR public.can('attribution.manage'))
      AND (status IN ('pending','approved') OR public.can('training.admin'))
    )
    OR (
      public.can('attribution.create') AND user_id = auth.uid() AND status = 'pending'
      AND public.user_has_deal_access(deal_id)
    )
  );
CREATE POLICY "deal_attributions update" ON public.deal_attributions FOR UPDATE TO authenticated
  USING (
    public.can('training.admin') OR public.can('attribution.manage') OR public.can('attribution.approve')
    OR (
      public.can('attribution.create') AND user_id = auth.uid() AND status = 'pending'
    )
  )
  WITH CHECK (
    public.can('training.admin')
    OR (public.can('attribution.approve') AND status IN ('pending','rejected','void','reversed','verified','approved'))
    OR (public.can('attribution.manage') AND status IN ('pending','rejected','void','reversed'))
    OR (public.can('attribution.create') AND user_id = auth.uid() AND status = 'pending')
  );
CREATE POLICY "deal_attributions delete" ON public.deal_attributions FOR DELETE TO authenticated
  USING (public.can('training.admin') OR public.can('attribution.manage'));

-- Revenue invoices
GRANT SELECT, INSERT, UPDATE ON public.revenue_invoices TO authenticated;
GRANT ALL ON public.revenue_invoices TO service_role;
ALTER TABLE public.revenue_invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "revenue_invoices read" ON public.revenue_invoices;
CREATE POLICY "revenue_invoices read" ON public.revenue_invoices FOR SELECT TO authenticated
  USING (public.user_has_deal_access(deal_id));
DROP POLICY IF EXISTS "revenue_invoices insert" ON public.revenue_invoices;
CREATE POLICY "revenue_invoices insert" ON public.revenue_invoices FOR INSERT TO authenticated
  WITH CHECK (public.can('revenue.manage') OR public.can('revenue.verify') OR public.can('revenue.create'));
DROP POLICY IF EXISTS "revenue_invoices update" ON public.revenue_invoices;
CREATE POLICY "revenue_invoices update" ON public.revenue_invoices FOR UPDATE TO authenticated
  USING (public.can('revenue.manage') OR public.can('revenue.verify'))
  WITH CHECK (public.can('revenue.manage') OR public.can('revenue.verify'));

-- Revenue collections
GRANT SELECT, INSERT, UPDATE ON public.revenue_collections TO authenticated;
GRANT ALL ON public.revenue_collections TO service_role;
ALTER TABLE public.revenue_collections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "revenue_collections read" ON public.revenue_collections;
CREATE POLICY "revenue_collections read" ON public.revenue_collections FOR SELECT TO authenticated
  USING (public.user_has_deal_access(deal_id));
DROP POLICY IF EXISTS "revenue_collections insert" ON public.revenue_collections;
CREATE POLICY "revenue_collections insert" ON public.revenue_collections FOR INSERT TO authenticated
  WITH CHECK (public.can('revenue.manage') OR public.can('revenue.verify'));
DROP POLICY IF EXISTS "revenue_collections update" ON public.revenue_collections;
CREATE POLICY "revenue_collections update" ON public.revenue_collections FOR UPDATE TO authenticated
  USING (public.can('revenue.manage') OR public.can('revenue.verify'))
  WITH CHECK (public.can('revenue.manage') OR public.can('revenue.verify'));

-- Deal revenue summary
GRANT SELECT ON public.deal_revenue TO authenticated;
GRANT ALL ON public.deal_revenue TO service_role;
ALTER TABLE public.deal_revenue ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deal_revenue read" ON public.deal_revenue;
CREATE POLICY "deal_revenue read" ON public.deal_revenue FOR SELECT TO authenticated
  USING (public.user_has_deal_access(deal_id));

-- Commission ledger
GRANT SELECT ON public.commission_ledger TO authenticated;
GRANT ALL ON public.commission_ledger TO service_role;
ALTER TABLE public.commission_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "commission_ledger read" ON public.commission_ledger;
CREATE POLICY "commission_ledger read" ON public.commission_ledger FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.can('commission.view_all') OR public.can('commission.view')
    OR public.can('commission.review') OR public.can('commission.approve')
    OR public.can('commission.manage') OR public.can('commission.pay')
  );

-- Commission payments
GRANT SELECT ON public.commission_payments TO authenticated;
GRANT ALL ON public.commission_payments TO service_role;
ALTER TABLE public.commission_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "commission_payments read" ON public.commission_payments;
CREATE POLICY "commission_payments read" ON public.commission_payments FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.can('commission.view_all') OR public.can('commission.view')
    OR public.can('commission.review') OR public.can('commission.approve')
    OR public.can('commission.manage') OR public.can('commission.pay')
  );

-- Employee targets
GRANT SELECT, INSERT, UPDATE ON public.employee_targets TO authenticated;
GRANT ALL ON public.employee_targets TO service_role;
ALTER TABLE public.employee_targets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "employee_targets read" ON public.employee_targets;
CREATE POLICY "employee_targets read" ON public.employee_targets FOR SELECT TO authenticated
  USING (
    user_id = auth.uid() OR target_scope IN ('group','department')
    OR public.can('targets.view_all') OR public.can('targets.manage') OR public.can('performance.view_all')
  );
DROP POLICY IF EXISTS "employee_targets manage" ON public.employee_targets;
CREATE POLICY "employee_targets manage" ON public.employee_targets FOR ALL TO authenticated
  USING (public.can('targets.manage')) WITH CHECK (public.can('targets.manage'));

-- Performance scorecards & reviews
GRANT SELECT, INSERT, UPDATE ON public.performance_scorecards TO authenticated;
GRANT ALL ON public.performance_scorecards TO service_role;
ALTER TABLE public.performance_scorecards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "performance_scorecards read" ON public.performance_scorecards;
CREATE POLICY "performance_scorecards read" ON public.performance_scorecards FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "performance_scorecards manage" ON public.performance_scorecards;
CREATE POLICY "performance_scorecards manage" ON public.performance_scorecards FOR ALL TO authenticated
  USING (public.can('targets.manage') OR public.can('performance.review'))
  WITH CHECK (public.can('targets.manage') OR public.can('performance.review'));

GRANT SELECT, INSERT, UPDATE ON public.performance_reviews TO authenticated;
GRANT ALL ON public.performance_reviews TO service_role;
ALTER TABLE public.performance_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "performance_reviews read" ON public.performance_reviews;
CREATE POLICY "performance_reviews read" ON public.performance_reviews FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('performance.view_all') OR public.can('performance.review'));
DROP POLICY IF EXISTS "performance_reviews insert" ON public.performance_reviews;
CREATE POLICY "performance_reviews insert" ON public.performance_reviews FOR INSERT TO authenticated
  WITH CHECK (public.can('performance.review') OR public.can('performance.view_all'));
DROP POLICY IF EXISTS "performance_reviews update" ON public.performance_reviews;
CREATE POLICY "performance_reviews update" ON public.performance_reviews FOR UPDATE TO authenticated
  USING (public.can('performance.review') OR public.can('performance.view_all'))
  WITH CHECK (public.can('performance.review') OR public.can('performance.view_all'));

-- Career progressions
GRANT SELECT, INSERT, UPDATE ON public.career_progressions TO authenticated;
GRANT ALL ON public.career_progressions TO service_role;
ALTER TABLE public.career_progressions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "career_progressions read" ON public.career_progressions;
CREATE POLICY "career_progressions read" ON public.career_progressions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('career.manage') OR public.can('compensation.view_all') OR public.can('performance.view_all'));
DROP POLICY IF EXISTS "career_progressions insert" ON public.career_progressions;
CREATE POLICY "career_progressions insert" ON public.career_progressions FOR INSERT TO authenticated
  WITH CHECK (public.can('career.manage') OR public.can('performance.review'));
DROP POLICY IF EXISTS "career_progressions update" ON public.career_progressions;
CREATE POLICY "career_progressions update" ON public.career_progressions FOR UPDATE TO authenticated
  USING (public.can('career.manage') OR public.can('compensation.manage'))
  WITH CHECK (public.can('career.manage') OR public.can('compensation.manage'));

-- Compensation records (salary, bonuses, other comp, deductions)
GRANT SELECT, INSERT, UPDATE ON public.compensation_records TO authenticated;
GRANT ALL ON public.compensation_records TO service_role;
ALTER TABLE public.compensation_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "compensation_records read" ON public.compensation_records;
CREATE POLICY "compensation_records read" ON public.compensation_records FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('compensation.view_all') OR public.can('compensation.manage'));
DROP POLICY IF EXISTS "compensation_records manage" ON public.compensation_records;
CREATE POLICY "compensation_records manage" ON public.compensation_records FOR ALL TO authenticated
  USING (public.can('compensation.manage')) WITH CHECK (public.can('compensation.manage'));

-- Audit & approvals
GRANT SELECT ON public.revenue_audit_logs TO authenticated;
GRANT ALL ON public.revenue_audit_logs TO service_role;
ALTER TABLE public.revenue_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "revenue_audit_logs read" ON public.revenue_audit_logs;
CREATE POLICY "revenue_audit_logs read" ON public.revenue_audit_logs FOR SELECT TO authenticated
  USING (
    public.can('revenue.audit') OR public.can('revenue.view_all') OR public.can('commission.view_all')
    OR public.can('compensation.view_all') OR public.can('commission.manage') OR public.can('commission.review')
  );

GRANT SELECT, INSERT, UPDATE ON public.approval_requests TO authenticated;
GRANT ALL ON public.approval_requests TO service_role;
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "approval_requests read" ON public.approval_requests;
CREATE POLICY "approval_requests read" ON public.approval_requests FOR SELECT TO authenticated
  USING (
    requested_by = auth.uid() OR public.can('revenue.audit') OR public.can('revenue.view_all')
    OR public.can('commission.approve') OR public.can('commission.review') OR public.can('compensation.manage')
  );
DROP POLICY IF EXISTS "approval_requests insert" ON public.approval_requests;
CREATE POLICY "approval_requests insert" ON public.approval_requests FOR INSERT TO authenticated
  WITH CHECK (
    requested_by = auth.uid() AND (
      public.can('revenue.create') OR public.can('attribution.create') OR public.can('revenue.manage')
      OR public.can('attribution.manage') OR public.can('compensation.manage') OR public.can('career.manage')
      OR public.can('targets.manage')
    )
  );
DROP POLICY IF EXISTS "approval_requests update" ON public.approval_requests;
CREATE POLICY "approval_requests update" ON public.approval_requests FOR UPDATE TO authenticated
  USING (
    public.can('commission.approve') OR public.can('attribution.approve')
    OR public.can('compensation.manage') OR public.can('career.manage') OR public.can('revenue.manage')
  )
  WITH CHECK (
    public.can('commission.approve') OR public.can('attribution.approve')
    OR public.can('compensation.manage') OR public.can('career.manage') OR public.can('revenue.manage')
  );

-- Audit triggers for key tables (exclude revenue_audit_logs itself).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'revenue_sources','revenue_invoices','revenue_collections','commission_ledger',
    'commission_payments','employee_compensation','employee_targets','performance_reviews',
    'career_progressions','compensation_records','approval_requests'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_%1$s ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER trg_audit_%1$s AFTER INSERT OR UPDATE OR DELETE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.audit_revenue_table_change()', t);
  END LOOP;
END $$;

-- Rebuild any initial deal_revenue summary rows.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.deals LOOP
    PERFORM public.refresh_deal_revenue(r.id);
  END LOOP;
END $$;

COMMIT;
