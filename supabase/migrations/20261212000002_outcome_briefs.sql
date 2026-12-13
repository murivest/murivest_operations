-- ============================================================================
-- MURIVEST — OUTCOME BRIEFS
--
-- Instead of handing out micro-tasks, a manager hands out an OUTCOME: the
-- result expected from a staff member, either achievable by a specific date
-- ('by_date') or expected to be achieved frequently ('recurring', with a
-- daily / weekly / monthly / quarterly rhythm). Progress is reported against
-- the brief (notes, progress %, measured metric, evidence), the staff member
-- submits it for verification, and the issuing manager verifies the outcome
-- as achieved or returns it for revision.
--
-- Permissions (seeded below):
--   outcomes.view    — every staff role (briefs are visible to the assignee,
--                      the issuer, and outcomes.manage holders via RLS)
--   outcomes.create  — Managing Director, Operations Administrator,
--                      Country Office Manager (supervisors issue briefs)
--   outcomes.manage  — same roles; see and review every brief
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.outcome_briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  expected_outcome text NOT NULL,
  assignee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assigned_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,
  outcome_type text NOT NULL DEFAULT 'by_date'
    CHECK (outcome_type IN ('by_date', 'recurring')),
  due_date date,
  frequency text CHECK (frequency IN ('daily', 'weekly', 'monthly', 'quarterly')),
  target_value numeric,
  target_unit text,
  baseline_value numeric,
  current_value numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'in_progress', 'under_review', 'achieved', 'not_achieved', 'cancelled')),
  admin_notes text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  achieved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outcome_briefs_assignee_idx ON public.outcome_briefs (assignee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS outcome_briefs_assigned_by_idx ON public.outcome_briefs (assigned_by, created_at DESC);

CREATE TABLE IF NOT EXISTS public.outcome_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id uuid NOT NULL REFERENCES public.outcome_briefs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  note text NOT NULL,
  progress_percent integer CHECK (progress_percent IS NULL OR (progress_percent >= 0 AND progress_percent <= 100)),
  metric_value numeric,
  evidence_link text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outcome_updates_brief_idx ON public.outcome_updates (brief_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.outcome_briefs TO authenticated;
GRANT ALL ON public.outcome_briefs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.outcome_updates TO authenticated;
GRANT ALL ON public.outcome_updates TO service_role;
ALTER TABLE public.outcome_briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outcome_updates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "outcome briefs read parties and managers" ON public.outcome_briefs;
CREATE POLICY "outcome briefs read parties and managers" ON public.outcome_briefs FOR SELECT TO authenticated
  USING (assignee_id = auth.uid() OR assigned_by = auth.uid() OR public.can('outcomes.manage'));

DROP POLICY IF EXISTS "outcome briefs create for issuers" ON public.outcome_briefs;
CREATE POLICY "outcome briefs create for issuers" ON public.outcome_briefs FOR INSERT TO authenticated
  WITH CHECK (assigned_by = auth.uid() AND public.can('outcomes.create'));

DROP POLICY IF EXISTS "outcome briefs update parties and managers" ON public.outcome_briefs;
CREATE POLICY "outcome briefs update parties and managers" ON public.outcome_briefs FOR UPDATE TO authenticated
  USING (assignee_id = auth.uid() OR assigned_by = auth.uid() OR public.can('outcomes.manage'))
  WITH CHECK (assignee_id = auth.uid() OR assigned_by = auth.uid() OR public.can('outcomes.manage'));

DROP POLICY IF EXISTS "outcome briefs delete managers" ON public.outcome_briefs;
CREATE POLICY "outcome briefs delete managers" ON public.outcome_briefs FOR DELETE TO authenticated
  USING (assigned_by = auth.uid() OR public.can('outcomes.manage'));

-- Column-level guard: the assignee reports progress (current_value, and moving
-- assigned -> in_progress -> under_review), but only the issuer / an
-- outcomes.manage holder may change the brief itself or decide the outcome
-- (achieved / not_achieved, review stamps, admin notes).
CREATE OR REPLACE FUNCTION public.guard_outcome_brief_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_manager boolean := public.can('outcomes.manage') OR OLD.assigned_by = auth.uid();
BEGIN
  NEW.updated_at := now();

  IF NOT v_manager THEN
    IF NEW.title IS DISTINCT FROM OLD.title
       OR NEW.expected_outcome IS DISTINCT FROM OLD.expected_outcome
       OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
       OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by
       OR NEW.country_id IS DISTINCT FROM OLD.country_id
       OR NEW.outcome_type IS DISTINCT FROM OLD.outcome_type
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.frequency IS DISTINCT FROM OLD.frequency
       OR NEW.target_value IS DISTINCT FROM OLD.target_value
       OR NEW.target_unit IS DISTINCT FROM OLD.target_unit
       OR NEW.baseline_value IS DISTINCT FROM OLD.baseline_value
       OR NEW.admin_notes IS DISTINCT FROM OLD.admin_notes
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
       OR NEW.achieved_at IS DISTINCT FROM OLD.achieved_at THEN
      RAISE EXCEPTION 'Only the issuing manager can change the brief or its review decision';
    END IF;
    IF NEW.status <> OLD.status AND NEW.status NOT IN ('in_progress', 'under_review') THEN
      RAISE EXCEPTION 'Only the issuing manager can mark an outcome achieved, not achieved or cancelled';
    END IF;
    IF OLD.status IN ('achieved', 'not_achieved', 'cancelled') AND NEW.status <> OLD.status THEN
      RAISE EXCEPTION 'A decided outcome brief cannot be reopened by the assignee';
    END IF;
  END IF;

  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_outcome_briefs_guard ON public.outcome_briefs;
CREATE TRIGGER trg_outcome_briefs_guard
  BEFORE UPDATE ON public.outcome_briefs
  FOR EACH ROW EXECUTE FUNCTION public.guard_outcome_brief_update();

DROP POLICY IF EXISTS "outcome updates read parties and managers" ON public.outcome_updates;
CREATE POLICY "outcome updates read parties and managers" ON public.outcome_updates FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.outcome_briefs b
       WHERE b.id = outcome_updates.brief_id
         AND (b.assignee_id = auth.uid() OR b.assigned_by = auth.uid() OR public.can('outcomes.manage'))
    )
  );

DROP POLICY IF EXISTS "outcome updates create parties" ON public.outcome_updates;
CREATE POLICY "outcome updates create parties" ON public.outcome_updates FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.outcome_briefs b
       WHERE b.id = outcome_updates.brief_id
         AND (b.assignee_id = auth.uid() OR b.assigned_by = auth.uid() OR public.can('outcomes.manage'))
    )
  );

DROP POLICY IF EXISTS "outcome updates delete own" ON public.outcome_updates;
CREATE POLICY "outcome updates delete own" ON public.outcome_updates FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Permissions: everyone can receive briefs; issuing/managing is for the
-- Managing Director, Operations Administrator and Country Office Managers.
-- ---------------------------------------------------------------------------
INSERT INTO public.role_permissions (role, permission) VALUES
  ('applicant', 'outcomes.view'),
  ('junior_capital_advisor', 'outcomes.view'),
  ('capital_advisor', 'outcomes.view'),
  ('senior_advisor', 'outcomes.view'),
  ('country_office_manager', 'outcomes.view'),
  ('operations_administrator', 'outcomes.view'),
  ('secretariat', 'outcomes.view'),
  ('managing_director', 'outcomes.view'),
  ('managing_director', 'outcomes.create'),
  ('managing_director', 'outcomes.manage'),
  ('operations_administrator', 'outcomes.create'),
  ('operations_administrator', 'outcomes.manage'),
  ('country_office_manager', 'outcomes.create'),
  ('country_office_manager', 'outcomes.manage')
ON CONFLICT DO NOTHING;

SELECT 'outcome briefs migration applied' AS note;
