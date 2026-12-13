-- ============================================================================
-- MURIVEST — ENGAGEMENT FORM ACCESS FOR ALL STAFF
--
-- Every staff member must submit the Candidate Engagement & Acceptance Form
-- from their own onboarding page (/app/onboarding), not only applicants and
-- Junior Capital advisors. The sidebar entry was gated on
-- 'onboarding.view.own', which was only seeded for those two roles, so all
-- other staff (Managing Director, Secretariat, Capital Analysts, Senior
-- Capital Analyst, Capital Manager, Operations Administrator) could not see
-- where to submit their engagement form.
--
-- This migration grants 'onboarding.view.own' to every remaining staff role.
-- It is additive and idempotent.
-- ============================================================================

INSERT INTO public.role_permissions (role, permission) VALUES
  ('managing_director', 'onboarding.view.own'),
  ('secretariat', 'onboarding.view.own'),
  ('capital_advisor', 'onboarding.view.own'),
  ('senior_advisor', 'onboarding.view.own'),
  ('country_office_manager', 'onboarding.view.own'),
  ('operations_administrator', 'onboarding.view.own')
ON CONFLICT DO NOTHING;

SELECT 'engagement form access for all staff migration applied' AS note;
