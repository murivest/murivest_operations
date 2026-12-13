-- ============================================================================
-- MURIVEST — ADMIN USER MANAGEMENT + ONBOARDING APPROVAL REPAIR
--
-- Why this migration exists
-- -------------------------
-- 1. public.engagement_forms (Candidate Engagement & Acceptance Form) was
--    created directly in the hosted project and never captured in a
--    migration, so its table definition and row-level policies could not be
--    reviewed or reproduced. It is (re)declared here IF NOT EXISTS with the
--    columns the application uses, plus explicit policies: staff manage their
--    own form, managers with onboarding.manage / onboarding.approve update
--    the Part K review block.
--
-- 2. The admin onboarding page calls public.set_operational_access and
--    public.set_staff_suspension, but neither function was ever defined, so
--    "Grant / Revoke operational access" and "Suspend / Reactivate" always
--    failed. Both are defined here.
--
-- 3. public.approve_onboarding is replaced with a fixed version:
--    - the ON CONFLICT clause referenced public.country_assignments.updated_at,
--      a column that does not exist, which breaks the statement;
--    - the UPDATE branch never set operational_access_granted_at, so approving
--      an existing onboarding record did not actually activate access.
--
-- 4. public.admin_delete_user lets a users.manage administrator delete a
--    staff account server-side (mirrors delete_current_account). It refuses
--    self-deletion and deletion of the last Managing Director, and audits.
--
-- All statements are additive / idempotent and safe to re-run.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. ENGAGEMENT FORMS (declared here; CREATE TABLE is a no-op in prod)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.engagement_forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  full_legal_name text NOT NULL DEFAULT '',
  national_id_passport text NOT NULL DEFAULT '',
  telephone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  residential_address text NOT NULL DEFAULT '',
  emergency_contact text NOT NULL DEFAULT '',
  proposed_commencement_date date,
  reporting_manager text,
  engagement_option text NOT NULL DEFAULT '',
  option2_basic_salary numeric,
  option2_housing text,
  option2_commission_schedule text,
  option2_commencement_date date,
  passport_photo_path text NOT NULL DEFAULT '',
  id_front_path text NOT NULL DEFAULT '',
  id_back_path text NOT NULL DEFAULT '',
  acknowledgement_accepted boolean NOT NULL DEFAULT false,
  signature_name text NOT NULL DEFAULT '',
  signed_at timestamptz,
  status text NOT NULL DEFAULT 'submitted',
  classification_confirmed text,
  approved_role text,
  approved_remuneration text,
  approved_commission_schedule text,
  effective_date date,
  manager_name text,
  review_notes text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.engagement_forms TO authenticated;
GRANT ALL ON public.engagement_forms TO service_role;
ALTER TABLE public.engagement_forms ENABLE ROW LEVEL SECURITY;

-- The onboarding page upserts on user_id, which needs a unique constraint.
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS engagement_forms_user_id_key
    ON public.engagement_forms (user_id);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'engagement_forms unique index not created (duplicate user_id rows need manual cleanup): %', SQLERRM;
END $$;

DROP POLICY IF EXISTS "engagement_forms read own or managers" ON public.engagement_forms;
CREATE POLICY "engagement_forms read own or managers" ON public.engagement_forms FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('onboarding.view') OR public.can('onboarding.manage') OR public.can('users.view'));

DROP POLICY IF EXISTS "engagement_forms insert own" ON public.engagement_forms;
CREATE POLICY "engagement_forms insert own" ON public.engagement_forms FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "engagement_forms update own" ON public.engagement_forms;
CREATE POLICY "engagement_forms update own" ON public.engagement_forms FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "engagement_forms update managers" ON public.engagement_forms;
CREATE POLICY "engagement_forms update managers" ON public.engagement_forms FOR UPDATE TO authenticated
  USING (public.can('onboarding.manage') OR public.can('onboarding.approve'))
  WITH CHECK (public.can('onboarding.manage') OR public.can('onboarding.approve'));

-- ---------------------------------------------------------------------------
-- 2. approve_onboarding — fixed replacement
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_onboarding(_user_id uuid, _country_id uuid, _supervisor_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission(auth.uid(), 'onboarding.approve') THEN
    RAISE EXCEPTION 'Not authorised to approve onboarding';
  END IF;

  IF _country_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.countries WHERE id = _country_id AND active = true
  ) THEN
    RAISE EXCEPTION 'Country not found or inactive: %', _country_id;
  END IF;

  UPDATE public.onboarding_status
     SET status = 'approved',
         country_id = _country_id,
         supervisor_id = _supervisor_id,
         approved_by = auth.uid(),
         approved_at = now(),
         operational_access_granted_at = now(),
         updated_at = now()
   WHERE user_id = _user_id;

  IF NOT FOUND THEN
    INSERT INTO public.onboarding_status (user_id, status, country_id, supervisor_id, approved_by, approved_at, operational_access_granted_at, updated_at)
    VALUES (_user_id, 'approved', _country_id, _supervisor_id, auth.uid(), now(), now(), now());
  END IF;

  IF _country_id IS NOT NULL THEN
    INSERT INTO public.country_assignments (user_id, country_id, supervisor_id, assigned_by, active)
    VALUES (_user_id, _country_id, _supervisor_id, auth.uid(), true)
    ON CONFLICT (user_id, country_id) DO UPDATE
      SET supervisor_id = EXCLUDED.supervisor_id,
          assigned_by = EXCLUDED.assigned_by,
          active = true;
  END IF;

  INSERT INTO public.audit_logs (user_id, action, module, record_id, new_value)
  VALUES (auth.uid(), 'Onboarding approved', 'onboarding', _user_id::text, 'country_assigned');

  INSERT INTO public.training_progress (user_id, module_id, status)
  SELECT _user_id, tm.id, 'not_started'
    FROM public.training_modules tm
   WHERE tm.is_mandatory = true AND tm.is_active = true
  ON CONFLICT (user_id, module_id) DO NOTHING;
END; $$;

-- ---------------------------------------------------------------------------
-- 3. set_operational_access — grant / revoke (called by admin onboarding)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_operational_access(_user_id uuid, _grant boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission(auth.uid(), 'onboarding.manage') THEN
    RAISE EXCEPTION 'Not authorised to manage onboarding access';
  END IF;

  IF _grant THEN
    UPDATE public.onboarding_status
       SET operational_access_granted_at = now(),
           status = CASE WHEN status IN ('suspended', 'active', 'training') THEN status ELSE 'approved' END,
           updated_at = now()
     WHERE user_id = _user_id;
    IF NOT FOUND THEN
      INSERT INTO public.onboarding_status (user_id, status, operational_access_granted_at, updated_at)
      VALUES (_user_id, 'approved', now(), now());
    END IF;
  ELSE
    UPDATE public.onboarding_status
       SET operational_access_granted_at = NULL, updated_at = now()
     WHERE user_id = _user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No onboarding record for this user';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (user_id, action, module, record_id, new_value)
  VALUES (auth.uid(), CASE WHEN _grant THEN 'Operational access granted' ELSE 'Operational access revoked' END,
          'onboarding', _user_id::text, _grant::text);
END; $$;

-- ---------------------------------------------------------------------------
-- 4. set_staff_suspension — suspend / reactivate (called by admin onboarding)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_staff_suspension(_user_id uuid, _suspend boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission(auth.uid(), 'onboarding.manage') THEN
    RAISE EXCEPTION 'Not authorised to manage onboarding access';
  END IF;

  IF _suspend THEN
    UPDATE public.onboarding_status
       SET status = 'suspended', suspended_at = now(), updated_at = now()
     WHERE user_id = _user_id;
  ELSE
    UPDATE public.onboarding_status
       SET suspended_at = NULL,
           status = CASE
             WHEN operational_access_granted_at IS NOT NULL THEN 'approved'
             WHEN terms_accepted_at IS NOT NULL THEN 'terms_accepted'
             ELSE 'applicant'
           END,
           updated_at = now()
     WHERE user_id = _user_id;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No onboarding record for this user';
  END IF;

  INSERT INTO public.audit_logs (user_id, action, module, record_id, new_value)
  VALUES (auth.uid(), CASE WHEN _suspend THEN 'Staff suspended' ELSE 'Staff reactivated' END,
          'onboarding', _user_id::text, _suspend::text);
END; $$;

-- ---------------------------------------------------------------------------
-- 5. admin_delete_user — administrators delete a staff account (server-side)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_delete_user(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email text;
  v_role text;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'users.manage') THEN
    RAISE EXCEPTION 'Not authorised to manage users';
  END IF;

  IF _user_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot delete your own account from the admin user list';
  END IF;

  SELECT email INTO v_email FROM public.profiles WHERE id = _user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  SELECT role INTO v_role FROM public.user_roles WHERE user_id = _user_id;
  IF v_role = 'managing_director'
     AND (SELECT count(*) FROM public.user_roles WHERE role = 'managing_director') <= 1 THEN
    RAISE EXCEPTION 'Cannot delete the last Managing Director';
  END IF;

  DELETE FROM public.engagement_forms WHERE user_id = _user_id;
  DELETE FROM public.training_progress WHERE user_id = _user_id;
  DELETE FROM public.country_assignments WHERE user_id = _user_id;
  DELETE FROM public.onboarding_status WHERE user_id = _user_id;

  INSERT INTO public.audit_logs (user_id, action, module, record_id, previous_value, new_value)
  VALUES (auth.uid(), 'User deleted by admin', 'users', _user_id::text, v_email, v_role);

  -- auth.users cascades to profiles, user_roles and identities/sessions.
  DELETE FROM auth.users WHERE id = _user_id;
END; $$;

-- ---------------------------------------------------------------------------
-- 6. GRANTS
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.approve_onboarding(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_onboarding(uuid, uuid, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.set_operational_access(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_operational_access(uuid, boolean) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.set_staff_suspension(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_staff_suspension(uuid, boolean) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;

SELECT 'admin user management + onboarding approval repair migration applied' AS note;
