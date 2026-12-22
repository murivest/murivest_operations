-- ============================================================================
-- MURIVEST — SEED REVENUE & PERFORMANCE TRAINING MODULE (M13)
-- ============================================================================

BEGIN;

INSERT INTO public.training_modules (
  module_number, title, description, pass_mark, max_attempts, is_mandatory, is_active
)
VALUES (
  13,
  'Revenue attribution, commission, compensation & career management',
  'Collected company revenue, employee attribution, contribution roles, commission ledger snapshots, approvals, payments, compensation agreements, targets, scorecards, career progression and the private employee performance portal.',
  80,
  3,
  true,
  true
)
ON CONFLICT (module_number) DO UPDATE SET
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  pass_mark = EXCLUDED.pass_mark,
  max_attempts = EXCLUDED.max_attempts,
  is_mandatory = EXCLUDED.is_mandatory,
  is_active = EXCLUDED.is_active,
  updated_at = now();

COMMIT;
