-- ============================================================================
-- MURIVEST — REVENUE SYSTEM POLICY TWEAKS & DEAL AUDIT
-- Run after 20261222000004_revenue_performance_system.sql.
-- ============================================================================

BEGIN;

-- Employees with attribution.create may submit their own draft/rejected deal
-- for management review (attribution_status -> submitted) while it is not
-- completed and no approved revenue figures exist.
DROP POLICY IF EXISTS "deals update" ON public.deals;
CREATE POLICY "deals update" ON public.deals FOR UPDATE TO authenticated
  USING (
    public.can('training.admin') OR public.can('revenue.manage') OR public.can('attribution.manage')
    OR (
      public.can('attribution.create')
      AND (deal_lead = auth.uid() OR deal_owner = auth.uid() OR created_by = auth.uid())
      AND attribution_status IN ('draft', 'rejected', 'submitted')
      AND stage <> 'completed'
    )
  )
  WITH CHECK (
    public.can('training.admin') OR public.can('revenue.manage') OR public.can('attribution.manage')
    OR (
      public.can('attribution.create')
      AND (deal_lead = auth.uid() OR deal_owner = auth.uid() OR created_by = auth.uid())
      AND attribution_status IN ('draft', 'rejected', 'submitted')
      AND stage <> 'completed'
    )
  );

-- Audit direct deal changes (creation, stage edits, cancellations, fees).
DROP TRIGGER IF EXISTS trg_audit_deals ON public.deals;
CREATE TRIGGER trg_audit_deals
  AFTER INSERT OR UPDATE OR DELETE ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.audit_revenue_table_change();

COMMIT;
