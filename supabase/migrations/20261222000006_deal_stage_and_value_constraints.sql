-- ============================================================================
-- MURIVEST — DEAL STAGE & VALUE CONSTRAINT UPDATE FOR NEW PIPELINE
-- Run after 20261222000005_revenue_policy_and_deal_audit.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.deals'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%stage%' OR pg_get_constraintdef(oid) ILIKE '%transaction_value%')
  LOOP
    EXECUTE format('ALTER TABLE public.deals DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.deals
  ADD CONSTRAINT deals_stage_check CHECK (stage IN (
    'lead', 'qualified', 'client_converted', 'mandate_secured', 'negotiation',
    'due_diligence', 'closing', 'completed', 'lost', 'withdrawn', 'on_hold', 'cancelled',
    'origination', 'conversion'
  ));

ALTER TABLE public.deals
  ADD CONSTRAINT deals_transaction_value_check CHECK (transaction_value >= 0);

COMMIT;
