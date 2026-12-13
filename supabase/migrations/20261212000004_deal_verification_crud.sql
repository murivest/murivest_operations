-- ============================================================================
-- MURIVEST — DEAL VERIFICATION: DELETE GRANTS + UPDATED_AT TRACKING
--
-- The Deal Verification page must let administrators (training.manage)
-- update, edit and delete deals and their attributions, verify/approve
-- attributions, and approve deals (stage -> completed).
--
-- The original migration (20261204000001) granted only SELECT, INSERT and
-- UPDATE on public.deals / public.deal_attributions to authenticated, even
-- though the RLS policies are FOR ALL — so every DELETE failed with a
-- permission-denied error at the grant level. This migration adds the DELETE
-- grants, re-asserts the manager-only FOR ALL policies idempotently, and
-- adds updated_at columns so edits are traceable.
-- ============================================================================

GRANT DELETE ON public.deals TO authenticated;
GRANT DELETE ON public.deal_attributions TO authenticated;

ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.deal_attributions
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP POLICY IF EXISTS "deals training managers" ON public.deals;
CREATE POLICY "deals training managers" ON public.deals
  FOR ALL TO authenticated
  USING (public.can('training.manage'))
  WITH CHECK (public.can('training.manage'));

DROP POLICY IF EXISTS "deal attributions training managers" ON public.deal_attributions;
CREATE POLICY "deal attributions training managers" ON public.deal_attributions
  FOR ALL TO authenticated
  USING (public.can('training.manage'))
  WITH CHECK (public.can('training.manage'));

SELECT 'deal verification delete grants + updated_at migration applied' AS note;
