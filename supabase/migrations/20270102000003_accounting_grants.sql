-- ============================================================================
-- MURIVEST - ACCOUNTING TABLE & SEQUENCE GRANTS
-- File: supabase/migrations/20270102000003_accounting_grants.sql
-- RLS policies are only effective when the authenticated role also holds table
-- privileges. Journal workflow mutations remain protected by triggers.
-- ============================================================================
BEGIN;

GRANT SELECT ON
  public.accounting_reporting_classes,
  public.accounting_analysis_groups,
  public.accounting_accounts,
  public.accounting_settings,
  public.accounting_fx_rates,
  public.accounting_journals,
  public.accounting_journal_lines,
  public.accounting_trial_balance_snapshots,
  public.accounting_registers,
  public.accounting_fixed_assets,
  public.accounting_budgets,
  public.accounting_external_links,
  public.accounting_sync_logs,
  public.accounting_period_closes,
  public.accounting_audit_logs
TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.accounting_journals,
  public.accounting_journal_lines,
  public.accounting_registers,
  public.accounting_fixed_assets,
  public.accounting_budgets,
  public.accounting_external_links,
  public.accounting_sync_logs,
  public.accounting_period_closes,
  public.accounting_reporting_classes,
  public.accounting_analysis_groups,
  public.accounting_accounts,
  public.accounting_settings,
  public.accounting_fx_rates
TO authenticated;

GRANT USAGE, SELECT ON SEQUENCE public.accounting_jv_seq TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.accounting_journals,
  public.accounting_journal_lines,
  public.accounting_trial_balance_snapshots,
  public.accounting_registers,
  public.accounting_fixed_assets,
  public.accounting_budgets,
  public.accounting_external_links,
  public.accounting_sync_logs,
  public.accounting_period_closes,
  public.accounting_reporting_classes,
  public.accounting_analysis_groups,
  public.accounting_accounts,
  public.accounting_settings,
  public.accounting_fx_rates,
  public.accounting_audit_logs
TO service_role;

GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.accounting_jv_seq TO service_role;

-- Server-side accounting reports and automation read deals with the service role.
GRANT SELECT ON public.deals TO service_role;

-- Allow finance managers to add prior-year/forecast TB snapshots too.
DROP POLICY IF EXISTS "accounting_trial_balance_snapshots write" ON public.accounting_trial_balance_snapshots;
CREATE POLICY "accounting_trial_balance_snapshots write" ON public.accounting_trial_balance_snapshots
  FOR ALL TO authenticated
  USING (public.can('accounting.manage') OR public.can('accounting.create'))
  WITH CHECK (public.can('accounting.manage') OR public.can('accounting.create'));

COMMIT;
