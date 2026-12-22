-- ============================================================================
-- MURIVEST — RESTORE profiles.notify_inquiry
-- Run after 20261222000001_remove_institutional_modules.sql.
--
-- Some deployed databases were missing profiles.notify_inquiry even though the
-- settings form, notification triggers and 20260921000001 expect it. Because
-- the settings form updates the full profile payload, PostgREST rejected every
-- settings save (including secondary email) with an unknown-column error.
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS notify_inquiry boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.profiles.notify_inquiry
  IS 'Receive in-app/email notifications for new inquiries (subject to email_notifications).';

-- Ask PostgREST to pick up the restored column without waiting for a restart.
NOTIFY pgrst, 'reload schema';
