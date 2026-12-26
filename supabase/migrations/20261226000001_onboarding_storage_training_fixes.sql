-- ============================================================================
-- MURIVEST — ONBOARDING UPLOAD, ASSESSMENT & PASSWORD RESET FIXES
--
-- 1. Staff can upload and read their own engagement-form documents in the
--    private staff-documents bucket. Previously only the Managing Director
--    had storage.objects policies, so staff onboarding submissions failed at
--    passport / ID upload.
-- 2. training_progress was missing an INSERT policy for staff, so the first
--    time a staff member opened or submitted a training assessment the upsert
--    failed with row-level security. Adds insert-own policy.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. STAFF-DOCUMENTS: OWN-FOLDER ACCESS
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "staff_documents_insert_own" ON storage.objects;
CREATE POLICY "staff_documents_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'staff-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "staff_documents_select_own" ON storage.objects;
CREATE POLICY "staff_documents_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'staff-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "staff_documents_update_own" ON storage.objects;
CREATE POLICY "staff_documents_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'staff-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'staff-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "staff_documents_delete_own" ON storage.objects;
CREATE POLICY "staff_documents_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'staff-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- 2. TRAINING PROGRESS: STAFF CAN CREATE THEIR OWN ROW
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "training_progress insert own" ON public.training_progress;
CREATE POLICY "training_progress insert own" ON public.training_progress
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

COMMIT;
