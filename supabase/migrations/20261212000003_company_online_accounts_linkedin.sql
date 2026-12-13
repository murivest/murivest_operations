-- ============================================================================
-- MURIVEST — COMPANY ONLINE ACCOUNTS VAULT + LINKEDIN / SOCIAL ATTESTATION
--
-- 1. Company online presence directory (public.company_online_accounts):
--    every Murivest social media account, website, platform and online
--    account in one place. All staff with company_accounts.view can see the
--    links and usernames. PASSWORDS ARE NOT STORED HERE — they live in the
--    separate public.company_account_passwords table whose RLS policy only
--    allows them to be read by users with password access, so a password can
--    never leak through the accounts list/API. Password access is granted
--    per role (company_accounts.view_passwords: Managing Director and
--    Secretariat, who run content/communications) and per individual content
--    worker via public.company_password_grants, managed by admins.
--
-- 2. Mandatory LinkedIn + social-following attestation for onboarding:
--    every staff member must add their Murivest position on LinkedIn under
--    the company page and follow Murivest on all platforms. Recorded on
--    public.onboarding_status.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.company_online_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT 'other'
    CHECK (category IN ('social_media', 'website', 'email_platform', 'advertising', 'finance_tools', 'other')),
  name text NOT NULL,
  url text,
  username text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS company_online_accounts_category_idx
  ON public.company_online_accounts (category, name);

CREATE TABLE IF NOT EXISTS public.company_account_passwords (
  account_id uuid PRIMARY KEY REFERENCES public.company_online_accounts(id) ON DELETE CASCADE,
  password text NOT NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.company_password_grants (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_online_accounts TO authenticated;
GRANT ALL ON public.company_online_accounts TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_account_passwords TO authenticated;
GRANT ALL ON public.company_account_passwords TO service_role;
GRANT SELECT, INSERT, DELETE ON public.company_password_grants TO authenticated;
GRANT ALL ON public.company_password_grants TO service_role;
ALTER TABLE public.company_online_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_account_passwords ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_password_grants ENABLE ROW LEVEL SECURITY;

-- Granted content workers (role permission) and individually granted users.
CREATE OR REPLACE FUNCTION public.has_company_password_access()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_permission(auth.uid(), 'company_accounts.view_passwords')
      OR EXISTS (SELECT 1 FROM public.company_password_grants g WHERE g.user_id = auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.has_company_password_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_company_password_access() TO authenticated;

DROP POLICY IF EXISTS "company accounts read staff" ON public.company_online_accounts;
CREATE POLICY "company accounts read staff" ON public.company_online_accounts FOR SELECT TO authenticated
  USING (public.can('company_accounts.view') OR public.can('company_accounts.manage'));

DROP POLICY IF EXISTS "company accounts manage managers" ON public.company_online_accounts;
CREATE POLICY "company accounts manage managers" ON public.company_online_accounts FOR INSERT TO authenticated
  WITH CHECK (public.can('company_accounts.manage'));
CREATE POLICY "company accounts update managers" ON public.company_online_accounts FOR UPDATE TO authenticated
  USING (public.can('company_accounts.manage')) WITH CHECK (public.can('company_accounts.manage'));
CREATE POLICY "company accounts delete managers" ON public.company_online_accounts FOR DELETE TO authenticated
  USING (public.can('company_accounts.manage'));

DROP POLICY IF EXISTS "company passwords read granted only" ON public.company_account_passwords;
CREATE POLICY "company passwords read granted only" ON public.company_account_passwords FOR SELECT TO authenticated
  USING (public.has_company_password_access());

DROP POLICY IF EXISTS "company passwords manage managers" ON public.company_account_passwords;
CREATE POLICY "company passwords manage managers" ON public.company_account_passwords FOR INSERT TO authenticated
  WITH CHECK (public.can('company_accounts.manage'));
CREATE POLICY "company passwords update managers" ON public.company_account_passwords FOR UPDATE TO authenticated
  USING (public.can('company_accounts.manage')) WITH CHECK (public.can('company_accounts.manage'));
CREATE POLICY "company passwords delete managers" ON public.company_account_passwords FOR DELETE TO authenticated
  USING (public.can('company_accounts.manage'));

DROP POLICY IF EXISTS "company password grants read own and managers" ON public.company_password_grants;
CREATE POLICY "company password grants read own and managers" ON public.company_password_grants FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('company_accounts.manage'));

DROP POLICY IF EXISTS "company password grants manage managers" ON public.company_password_grants;
CREATE POLICY "company password grants manage managers" ON public.company_password_grants FOR INSERT TO authenticated
  WITH CHECK (public.can('company_accounts.manage'));
CREATE POLICY "company password grants revoke managers" ON public.company_password_grants FOR DELETE TO authenticated
  USING (public.can('company_accounts.manage'));

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
INSERT INTO public.role_permissions (role, permission) VALUES
  ('applicant', 'company_accounts.view'),
  ('junior_capital_advisor', 'company_accounts.view'),
  ('capital_advisor', 'company_accounts.view'),
  ('senior_advisor', 'company_accounts.view'),
  ('country_office_manager', 'company_accounts.view'),
  ('operations_administrator', 'company_accounts.view'),
  ('secretariat', 'company_accounts.view'),
  ('managing_director', 'company_accounts.view'),
  ('managing_director', 'company_accounts.manage'),
  ('operations_administrator', 'company_accounts.manage'),
  ('secretariat', 'company_accounts.view_passwords'),
  ('managing_director', 'company_accounts.view_passwords')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Seed: Murivest websites/platforms (verified from the codebase). Social
-- profiles are seeded without URLs — an administrator adds the official
-- handle/URL and credentials in the Company accounts section.
-- ---------------------------------------------------------------------------
INSERT INTO public.company_online_accounts (category, name, url, notes)
SELECT * FROM (VALUES
  ('website', 'Murivest main website', 'https://murivest.com', 'Public website'),
  ('website', 'Property Studio', 'https://murivest.com/studio', 'Property publishing studio'),
  ('website', 'Operations system (internal)', 'https://operations.murivest.com', 'This internal operations platform'),
  ('website', 'Investors portal', 'https://investors.murivest.com', 'Investor-facing portal'),
  ('website', 'Auctions site', 'https://auctions.murivest.com', 'Public auction catalogue'),
  ('website', 'Lettings site', 'https://lettings.murivest.com', 'Lettings portal'),
  ('website', 'App (accounts / email links)', 'https://app.murivest.com', 'Account and email link host'),
  ('social_media', 'LinkedIn — Murivest company page', NULL, 'Add the official company page URL'),
  ('social_media', 'Instagram — Murivest', NULL, 'Add the official handle/URL'),
  ('social_media', 'Facebook — Murivest', NULL, 'Add the official page URL'),
  ('social_media', 'X (Twitter) — Murivest', NULL, 'Add the official handle/URL'),
  ('social_media', 'YouTube — Murivest', NULL, 'Add the official channel URL'),
  ('social_media', 'TikTok — Murivest', NULL, 'Add the official handle/URL')
) AS seed(category, name, url, notes)
WHERE NOT EXISTS (
  SELECT 1 FROM public.company_online_accounts a WHERE a.name = seed.name
);

-- ---------------------------------------------------------------------------
-- 2. LinkedIn position + social following attestation (onboarding)
-- ---------------------------------------------------------------------------
ALTER TABLE public.onboarding_status
  ADD COLUMN IF NOT EXISTS linkedin_profile_url text,
  ADD COLUMN IF NOT EXISTS linkedin_position_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS social_follow_confirmed_at timestamptz;

SELECT 'company online accounts + linkedin attestation migration applied' AS note;
