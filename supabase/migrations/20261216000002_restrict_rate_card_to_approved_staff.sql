-- ============================================================================
-- MURIVEST — RESTRICT RATE CARD / WORK LOG / WALLET TO APPROVED STAFF
-- Adds per-user approval flag and updates RLS policies.
-- Preserves all existing work_log_entries, wallet_payments, rate_card data.
-- ============================================================================

-- 1. Add approval flag to profiles (default false, no data loss)
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS rate_card_approved boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.rate_card_approved IS
'When true, this staff member may use the rate card, log work entries, and accrue wallet earnings.';

-- 2. Helper function to check rate card access (used in RLS policies)
CREATE OR REPLACE FUNCTION public.can_use_rate_card(check_user uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(rate_card_approved, false)
  FROM public.profiles
  WHERE id = check_user;
$$;

GRANT EXECUTE ON FUNCTION public.can_use_rate_card(uuid) TO authenticated, service_role;

-- 3. Update RLS policies on rate_card
-- Read access: approved staff OR existing ratecard.view permission (for admins)
DROP POLICY IF EXISTS "rate_card read" ON public.rate_card;
CREATE POLICY "rate_card read" ON public.rate_card
FOR SELECT TO authenticated
USING (
  public.can('ratecard.view')
  OR public.can_use_rate_card()
);

-- Manage access unchanged (only ratecard.manage)
-- DROP POLICY IF EXISTS "rate_card manage" ON public.rate_card; -- keep existing

-- 4. Update RLS policies on work_log_entries
-- Create: approved staff with worklog.create, OR existing worklog.view_all (admins)
DROP POLICY IF EXISTS "work_log create" ON public.work_log_entries;
CREATE POLICY "work_log create" ON public.work_log_entries
FOR INSERT TO authenticated
WITH CHECK (
  (public.can_use_rate_card() AND public.can('worklog.create') AND staff_id = auth.uid())
  OR (public.can('worklog.view_all') AND public.can('worklog.create'))
);

-- Read: own entries if approved, OR worklog.view_all, OR worklog.view (for viewing own)
DROP POLICY IF EXISTS "work_log read" ON public.work_log_entries;
CREATE POLICY "work_log read" ON public.work_log_entries
FOR SELECT TO authenticated
USING (
  (public.can_use_rate_card() AND public.can('worklog.view') AND staff_id = auth.uid())
  OR (public.can('worklog.view_all'))
  OR (public.can('worklog.view') AND staff_id = auth.uid())
);

-- Update own: approved staff while pending/rejected
DROP POLICY IF EXISTS "work_log update own" ON public.work_log_entries;
CREATE POLICY "work_log update own" ON public.work_log_entries
FOR UPDATE TO authenticated
USING (
  (public.can_use_rate_card() AND public.can('worklog.edit') AND staff_id = auth.uid() AND status IN ('submitted', 'rejected'))
  OR (public.can('worklog.view_all') AND public.can('worklog.edit'))
)
WITH CHECK (
  (public.can_use_rate_card() AND public.can('worklog.edit') AND staff_id = auth.uid() AND status IN ('submitted', 'rejected'))
  OR (public.can('worklog.view_all') AND public.can('worklog.edit'))
);

-- Approve: unchanged (worklog.approve permission)

-- 5. Update RLS policies on wallet_payments
-- Read own payments: approved staff OR wallet.view_all
DROP POLICY IF EXISTS "wallet_payments read own" ON public.wallet_payments;
CREATE POLICY "wallet_payments read own" ON public.wallet_payments
FOR SELECT TO authenticated
USING (
  (public.can_use_rate_card() AND staff_id = auth.uid())
  OR public.can('wallet.view_all')
);

-- Create payments: wallet.pay permission (admin/MD only, unchanged)
-- DROP POLICY IF EXISTS "wallet_payments create" ON public.wallet_payments; -- keep

-- Update payments: wallet.pay permission (unchanged)

-- 6. Recreate staff_wallet_summary view with security_invoker (inherits RLS from work_log_entries)
-- The view already uses security_invoker = true, so it will respect the updated RLS.
-- No change needed to the view definition, but we'll refresh it to be safe.
DROP VIEW IF EXISTS public.staff_wallet_summary;

CREATE VIEW public.staff_wallet_summary
WITH (security_invoker = true) AS
SELECT
  p.id                                       AS staff_id,
  p.full_name,
  p.email,
  p.job_title,
  COALESCE(w.entry_count, 0)::bigint         AS entry_count,
  COALESCE(w.unit_count, 0)::bigint          AS unit_count,
  COALESCE(w.earned_kes, 0)::numeric         AS earned_kes,
  COALESCE(w.pending_kes, 0)::numeric        AS pending_kes,
  COALESCE(w.approved_kes, 0)::numeric       AS approved_kes,
  COALESCE(w.rejected_kes, 0)::numeric       AS rejected_kes,
  COALESCE(pay.paid_kes, 0)::numeric         AS paid_kes,
  (COALESCE(w.approved_kes, 0) - COALESCE(pay.paid_kes, 0))::numeric AS balance_kes,
  w.last_entry_date
FROM public.profiles p
LEFT JOIN (
  SELECT
    staff_id,
    count(*)                                                                     AS entry_count,
    sum(quantity)                                                                AS unit_count,
    sum(amount_kes) FILTER (WHERE status <> 'rejected')                          AS earned_kes,
    sum(amount_kes) FILTER (WHERE status IN ('submitted', 'verified'))            AS pending_kes,
    sum(amount_kes) FILTER (WHERE status IN ('approved', 'paid'))                 AS approved_kes,
    sum(amount_kes) FILTER (WHERE status = 'rejected')                            AS rejected_kes,
    max(entry_date)                                                              AS last_entry_date
  FROM public.work_log_entries
  WHERE deleted_at IS NULL
  GROUP BY staff_id
) w ON w.staff_id = p.id
LEFT JOIN (
  SELECT staff_id, sum(amount_kes) AS paid_kes
  FROM public.wallet_payments
  GROUP BY staff_id
) pay ON pay.staff_id = p.id;

GRANT SELECT ON public.staff_wallet_summary TO authenticated;

-- 7. Optional: backfill approval for any existing users who have work log entries
-- Run this manually after migration if needed:
-- UPDATE public.profiles SET rate_card_approved = true
-- WHERE id IN (SELECT DISTINCT staff_id FROM public.work_log_entries WHERE deleted_at IS NULL);
