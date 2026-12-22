-- ============================================================================
-- MURIVEST — REMOVE INSTITUTIONAL MODULES + MIGRATION FIXES
-- Run after 20261221000002_secure_aliases_storage_property_portfolio.sql.
--
-- 1. Drop the newly added Institutional Operations tables and their
--    policies, triggers, indexes and comments (removed from the product).
-- 2. Remove the institutional permission keys from role_permissions while
--    keeping staff performance target permissions.
-- 3. Complete retained objects:
--    - staff_target_progress.updated_at is required by its existing
--      touch_updated_at trigger.
--    - storage_permissions upserts target (user_id, file_id) and
--      (user_id, folder_id); non-partial unique indexes are required for
--      PostgreSQL ON CONFLICT inference.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. REMOVE INSTITUTIONAL MODULES
-- ---------------------------------------------------------------------------

DROP TABLE IF EXISTS public.board_meeting_actions CASCADE;
DROP TABLE IF EXISTS public.board_meetings CASCADE;
DROP TABLE IF EXISTS public.time_entries CASCADE;
DROP TABLE IF EXISTS public.expense_claims CASCADE;
DROP TABLE IF EXISTS public.help_desk_tickets CASCADE;
DROP TABLE IF EXISTS public.compliance_items CASCADE;
DROP TABLE IF EXISTS public.project_members CASCADE;
DROP TABLE IF EXISTS public.projects CASCADE;
DROP TABLE IF EXISTS public.purchase_orders CASCADE;
DROP TABLE IF EXISTS public.vendors CASCADE;
DROP TABLE IF EXISTS public.contracts CASCADE;
DROP TABLE IF EXISTS public.company_document_versions CASCADE;
DROP TABLE IF EXISTS public.company_documents CASCADE;

DELETE FROM public.role_permissions
WHERE permission IN (
  'documents.manage', 'documents.view',
  'contracts.manage', 'contracts.view',
  'vendors.manage', 'vendors.view',
  'procurement.manage', 'procurement.view',
  'projects.manage', 'projects.view',
  'compliance.manage', 'compliance.view',
  'helpdesk.manage', 'helpdesk.view',
  'expenses.manage', 'expenses.view',
  'time.manage', 'time.view',
  'board.manage', 'board.view'
);

-- ---------------------------------------------------------------------------
-- 2. RETAINED STAFF PERFORMANCE TARGETS
-- ---------------------------------------------------------------------------

ALTER TABLE public.staff_target_progress
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- ---------------------------------------------------------------------------
-- 3. RETAINED MICROSOFT STORAGE PERMISSIONS
-- ---------------------------------------------------------------------------

DROP INDEX IF EXISTS public.uq_storage_permissions_file;
CREATE UNIQUE INDEX uq_storage_permissions_file
  ON public.storage_permissions (user_id, file_id);

DROP INDEX IF EXISTS public.uq_storage_permissions_folder;
CREATE UNIQUE INDEX uq_storage_permissions_folder
  ON public.storage_permissions (user_id, folder_id);
