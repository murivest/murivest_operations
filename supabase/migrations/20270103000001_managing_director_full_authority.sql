-- ============================================================================
-- MURIVEST - MANAGING DIRECTOR FULL AUTHORITY
-- File: supabase/migrations/20270103000001_managing_director_full_authority.sql
-- The Managing Director has full administrative and CRUD authority over
-- accounting journals, master data, registers, reports, settings and all other
-- inputted operational data. MD may approve and post their own journals; posted
-- journals remain immutable and corrections still use reversal + repost.
-- ============================================================================
BEGIN;

-- Give the Managing Director every existing permission row.
INSERT INTO public.role_permissions (role, permission)
SELECT DISTINCT 'managing_director'::public.app_role, permission
FROM public.role_permissions
WHERE role <> 'managing_director'
ON CONFLICT (role, permission) DO NOTHING;

-- The Managing Director bypasses permission checks everywhere (RLS, RPCs, policies).
CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_user_id, 'managing_director'::public.app_role)
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.role = ur.role
      WHERE ur.user_id = _user_id AND rp.permission = _permission
    )
$$;

CREATE OR REPLACE FUNCTION public.accounting_approve_journal(_journal_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record;
BEGIN
  IF NOT public.can('accounting.approve') THEN RAISE EXCEPTION 'Not authorised to approve journals'; END IF;
  SELECT * INTO j FROM public.accounting_journals WHERE id=_journal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal not found'; END IF;
  IF j.status <> 'pending_approval' THEN RAISE EXCEPTION 'Journal must be pending approval'; END IF;
  IF j.created_by = auth.uid() AND NOT public.has_role(auth.uid(), 'managing_director') THEN
    RAISE EXCEPTION 'Segregation of duties: preparer cannot approve their own journal';
  END IF;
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
  IF j.approved_by = j.created_by AND NOT public.has_role(auth.uid(), 'managing_director') THEN
    RAISE EXCEPTION 'Segregation of duties: preparer cannot post an unapproved journal';
  END IF;
  SELECT * INTO s FROM public.accounting_settings WHERE id=1;
  IF s.year_locked AND EXTRACT(YEAR FROM j.journal_date)::int <= s.reporting_year THEN RAISE EXCEPTION 'Year lock is enabled for %', s.reporting_year; END IF;
  IF s.month_locked_through IS NOT NULL AND j.period_month <= s.month_locked_through THEN RAISE EXCEPTION 'Period % is locked through %', to_char(j.period_month,'YYYY-MM'), to_char(s.month_locked_through,'YYYY-MM'); END IF;
  SELECT COUNT(*), COALESCE(SUM(debit_kes),0), COALESCE(SUM(credit_kes),0) INTO v_count, v_debit, v_credit FROM public.accounting_journal_lines WHERE journal_id=_journal_id;
  IF v_count = 0 THEN RAISE EXCEPTION 'Journal has no lines'; END IF;
  IF abs(v_debit - v_credit) > 0.01 THEN RAISE EXCEPTION 'E1: Trial balance does not balance for journal % (debit %, credit %)', j.jv_no, v_debit, v_credit; END IF;
  UPDATE public.accounting_journals SET status='posted', posted_by=auth.uid(), posted_at=now(), updated_at=now() WHERE id=_journal_id;
END; $$;

COMMIT;
