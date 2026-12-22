-- ============================================================================
-- MURIVEST — REMOVE COMPANY EMAIL REQUESTS MODULE
-- Retired at management request. Secondary-email login/notifications remain.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS public.email_requests CASCADE;

DELETE FROM public.role_permissions
WHERE permission LIKE 'email_requests.%';

COMMIT;
