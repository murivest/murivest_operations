-- ============================================================================
-- MURIVEST — DEAL VERIFICATION & TRAINING MANAGEMENT: ADMIN ONLY
--
-- A dedicated `training.admin` permission, granted ONLY to the Managing
-- Director ("the admin"), now governs the Deal verification & training
-- management section (/app/admin/training):
--   * training content management (modules, lessons, assessments,
--     progress reassign/reset) requires training.admin;
--   * deals: logging (INSERT) and reading stay with training.manage, but
--     editing, approving and deleting deals require training.admin;
--   * deal attributions: submitting (INSERT, always as pending) stays with
--     training.manage; verifying/reversing an attribution (moving it to
--     verified/reversed) and deleting attributions require training.admin.
-- `training.manage` itself is unchanged for the Revenue & attribution
-- logging page and other operational uses.
-- ============================================================================

INSERT INTO public.role_permissions (role, permission)
VALUES ('managing_director', 'training.admin')
ON CONFLICT (role, permission) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Training management tables -> admin only (staff read/own policies remain)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "training_modules manage" ON public.training_modules;
CREATE POLICY "training_modules manage" ON public.training_modules FOR ALL TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));

DROP POLICY IF EXISTS "training_lessons manage" ON public.training_lessons;
CREATE POLICY "training_lessons manage" ON public.training_lessons FOR ALL TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));

DROP POLICY IF EXISTS "training_assessments manage" ON public.training_assessments;
CREATE POLICY "training_assessments manage" ON public.training_assessments FOR ALL TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));

DROP POLICY IF EXISTS "training_progress manage" ON public.training_progress;
CREATE POLICY "training_progress manage" ON public.training_progress FOR ALL TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));

-- ---------------------------------------------------------------------------
-- Deals: log + read stay training.manage; edit/approve/delete admin only
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "deals training managers" ON public.deals;
CREATE POLICY "deals training managers read" ON public.deals FOR SELECT TO authenticated
  USING (public.can('training.manage'));
CREATE POLICY "deals training managers insert" ON public.deals FOR INSERT TO authenticated
  WITH CHECK (public.can('training.manage'));
CREATE POLICY "deals admin update" ON public.deals FOR UPDATE TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));
CREATE POLICY "deals admin delete" ON public.deals FOR DELETE TO authenticated
  USING (public.can('training.admin'));

-- ---------------------------------------------------------------------------
-- Deal attributions: submit as pending stays training.manage; verifying /
-- reversing (status -> verified/reversed) and deleting are admin only
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "deal attributions training managers" ON public.deal_attributions;
CREATE POLICY "deal attributions training managers read" ON public.deal_attributions FOR SELECT TO authenticated
  USING (public.can('training.manage'));
CREATE POLICY "deal attributions training managers insert" ON public.deal_attributions FOR INSERT TO authenticated
  WITH CHECK (
    (public.can('training.manage') AND status NOT IN ('verified', 'reversed'))
    OR public.can('training.admin')
  );
CREATE POLICY "deal attributions update" ON public.deal_attributions FOR UPDATE TO authenticated
  USING (public.can('training.manage'))
  WITH CHECK (
    (public.can('training.manage') AND status NOT IN ('verified', 'reversed'))
    OR public.can('training.admin')
  );
CREATE POLICY "deal attributions admin delete" ON public.deal_attributions FOR DELETE TO authenticated
  USING (public.can('training.admin'));
