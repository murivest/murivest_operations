-- ============================================================================
-- MURIVEST GROUP LTD — INTERVIEW ACCELERATOR SUBMISSIONS
-- File: supabase/migrations/20261215000001_interview_submissions.sql
-- Applies after 20261214000001_social_posting.sql.
--
-- Public page /interview-accelerator (no login) checks one-attempt identity
-- via the interview-access edge function and submits via submit-interview
-- (service role; no anon INSERT grant — see RLS note below). Both gate on
-- email / normalised phone / device fingerprint / network IP so the same
-- candidate cannot retake the assessment from another browser or network.
-- On insert, a trigger emails + notifies every onboarding
-- administrator with the candidate's result. Admins review in Operations
-- (/app/interview-submissions): reject sends the candidate a rejection
-- email; accept creates the staff account and emails the candidate to set
-- their password and continue to training/onboarding.
-- ============================================================================

-- ── Onboarding-admin guard (used by RLS + the operations admin page) ────────
-- CREATE OR REPLACE so this is safe whether or not the function already
-- exists remotely. Mirrors the onboarding.manage permission.

CREATE OR REPLACE FUNCTION public.murivest_is_onboarding_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can('onboarding.manage');
$$;

-- ── Table ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.interview_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text UNIQUE,                        -- e.g. "MIA-XXXXXXX" shown to the candidate
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  has_laptop boolean NOT NULL DEFAULT true,     -- hard gate; always true on accepted rows

  -- Auto-scored result (90 MCQs; Section 1 lives in `answers` for human review)
  score integer NOT NULL DEFAULT 0,
  total_possible integer NOT NULL DEFAULT 90,
  percentage numeric NOT NULL DEFAULT 0,
  band text,                                    -- Outstanding / Strong pass / Borderline / Below the bar
  section_scores jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Full record for screening
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,   -- every question id → answer (incl. Q1-10 profile)
  duration_seconds integer,
  user_agent text,
  violations jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{type, at}] strict-exam rule violations
  ip_address text,                              -- public network IP, recorded server-side at submit
  device_fingerprint text,                      -- client device fingerprint hash
  phone_normalized text,                        -- digits-only phone for duplicate checks

  -- Recruiter workflow
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewed', 'shortlisted', 'interview', 'accepted', 'rejected')),
  recruiter_notes text,
  account_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision_email_sent_at timestamptz,

  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.interview_submissions IS
  'Murivest Interview Accelerator — candidate screening submissions (anon-insert, admin-review).';

-- Idempotent column adds (in case an earlier version of this migration was
-- already applied via the SQL Editor, when CREATE TABLE above is a no-op).
ALTER TABLE public.interview_submissions ADD COLUMN IF NOT EXISTS violations jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.interview_submissions ADD COLUMN IF NOT EXISTS ip_address text;
ALTER TABLE public.interview_submissions ADD COLUMN IF NOT EXISTS device_fingerprint text;
ALTER TABLE public.interview_submissions ADD COLUMN IF NOT EXISTS phone_normalized text;

CREATE INDEX IF NOT EXISTS idx_interview_submissions_created
  ON public.interview_submissions (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_interview_submissions_percentage
  ON public.interview_submissions (percentage DESC);
CREATE INDEX IF NOT EXISTS idx_interview_submissions_status
  ON public.interview_submissions (status, created_at DESC);
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS uq_interview_submissions_email
    ON public.interview_submissions (lower(email));
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'uq_interview_submissions_email skipped (duplicate emails exist): %', SQLERRM;
END $$;
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS uq_interview_submissions_phone
    ON public.interview_submissions (phone_normalized)
    WHERE phone_normalized IS NOT NULL AND phone_normalized <> '';
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'uq_interview_submissions_phone skipped (duplicate phones exist): %', SQLERRM;
END $$;
CREATE INDEX IF NOT EXISTS idx_interview_submissions_ip
  ON public.interview_submissions (ip_address) WHERE ip_address IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_interview_submissions_fingerprint
  ON public.interview_submissions (device_fingerprint) WHERE device_fingerprint IS NOT NULL;

-- ── RLS: anon inserts; onboarding admins review ──────────────────────────────

ALTER TABLE public.interview_submissions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.interview_submissions FROM anon;
GRANT SELECT, UPDATE, DELETE ON public.interview_submissions TO authenticated;
-- The interview-access / submit-interview edge functions use the service
-- role; without this grant every submission fails with permission denied.
GRANT ALL ON public.interview_submissions TO service_role;

-- No anon access: submissions are created only by the submit-interview edge
-- function (service role) after the one-attempt duplicate check, so the
-- assessment cannot be retaken by posting directly to the REST API.
DROP POLICY IF EXISTS "interview_submissions_anon_insert" ON public.interview_submissions;

DROP POLICY IF EXISTS "interview_submissions_admin_select" ON public.interview_submissions;
CREATE POLICY "interview_submissions_admin_select"
  ON public.interview_submissions FOR SELECT TO authenticated
  USING (public.murivest_is_onboarding_admin());

DROP POLICY IF EXISTS "interview_submissions_admin_update" ON public.interview_submissions;
CREATE POLICY "interview_submissions_admin_update"
  ON public.interview_submissions FOR UPDATE TO authenticated
  USING (public.murivest_is_onboarding_admin())
  WITH CHECK (public.murivest_is_onboarding_admin());

DROP POLICY IF EXISTS "interview_submissions_admin_delete" ON public.interview_submissions;
CREATE POLICY "interview_submissions_admin_delete"
  ON public.interview_submissions FOR DELETE TO authenticated
  USING (public.murivest_is_onboarding_admin());

-- ── External (candidate) emails via email_queue ──────────────────────────────
-- email_queue.recipient_id is a NOT NULL FK to auth.users; candidate emails
-- have no account yet, so allow a direct recipient_email instead. send-email
-- prefers recipient_email when present.

ALTER TABLE public.email_queue ADD COLUMN IF NOT EXISTS recipient_email text;
ALTER TABLE public.email_queue ADD COLUMN IF NOT EXISTS recipient_name text;
ALTER TABLE public.email_queue ALTER COLUMN recipient_id DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.queue_external_email(
  _recipient_email text,
  _recipient_name text,
  _type text,
  _title text,
  _body text,
  _module text,
  _record_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.email_queue (recipient_id, recipient_email, recipient_name, type, title, body, module, record_id)
  VALUES (NULL, _recipient_email, _recipient_name, _type, _title, _body, _module, _record_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.queue_external_email(text, text, text, text, text, text, text) TO authenticated;

-- ── Notify admins on every new submission (in-app + push + email) ───────────

CREATE OR REPLACE FUNCTION public.notify_interview_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  adm record;
  sec record;
  v_sections text := '';
  v_body text := 'Candidate ' || COALESCE(NULLIF(NEW.full_name, ''), '—') || ' (' || NEW.email || ') scored '
    || COALESCE(NEW.score, 0) || '/' || COALESCE(NEW.total_possible, 90)
    || ' (' || COALESCE(NEW.percentage::text, '0') || '%) — ' || COALESCE(NEW.band, 'unbanded')
    || '. Reference ' || COALESCE(NEW.reference, '—') || '. Review in Operations → Interview submissions.';
BEGIN
  -- Candidate email: application received + their results + HR follow-up in 24–48h.
  FOR sec IN
    SELECT value FROM jsonb_array_elements(COALESCE(NEW.section_scores, '[]'::jsonb))
  LOOP
    v_sections := v_sections || chr(10) || '• ' || COALESCE(sec.value ->> 'title', 'Section')
      || ': ' || COALESCE(sec.value ->> 'correct', '0') || '/' || COALESCE(sec.value ->> 'total', '0');
  END LOOP;

  BEGIN
    PERFORM public.queue_external_email(
      NEW.email,
      NULLIF(NEW.full_name, ''),
      'interview_received',
      'Murivest application received — your assessment result',
      'Dear ' || COALESCE(NULLIF(NEW.full_name, ''), 'Candidate') || ',' || chr(10) || chr(10)
        || 'Thank you for completing the Murivest Interview Accelerator assessment. Your application has been received and is being reviewed by our HR team.'
        || chr(10) || chr(10)
        || 'Your reference: ' || COALESCE(NEW.reference, '—') || chr(10)
        || 'Your assessment result: ' || COALESCE(NEW.score, 0) || '/' || COALESCE(NEW.total_possible, 90)
        || ' (' || COALESCE(NEW.percentage::text, '0') || '%) — ' || COALESCE(NEW.band, 'unbanded')
        || chr(10) || 'Section breakdown:' || v_sections || chr(10) || chr(10)
        || 'Please keep this email — it contains your results. Our HR team will email you again within 24–48 hours with the outcome of your application and the next steps. Please await our response; no further action is needed from you at this stage.'
        || chr(10) || chr(10) || 'Murivest Group Ltd — Hiring Team',
      'interview_submissions',
      NEW.id::text
    );
  EXCEPTION WHEN OTHERS THEN
    NULL; -- candidate email is best-effort; the submission row is already saved
  END;

  FOR adm IN
    SELECT DISTINCT p.id, p.email_notifications
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    JOIN public.role_permissions rp ON rp.role = ur.role AND rp.permission = 'onboarding.manage'
  LOOP
    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    VALUES (adm.id, 'interview_submission', 'New Interview Accelerator result', v_body, 'interview_submissions', NEW.id::text);

    IF adm.email_notifications THEN
      BEGIN
        PERFORM public.queue_email_notification(
          adm.id, 'interview_submission', 'New Interview Accelerator result', v_body,
          'interview_submissions', NEW.id::text
        );
      EXCEPTION WHEN OTHERS THEN
        NULL; -- email is best-effort; in-app + push already queued
      END;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_interview_submission_notify ON public.interview_submissions;
CREATE TRIGGER trg_interview_submission_notify
  AFTER INSERT ON public.interview_submissions
  FOR EACH ROW EXECUTE FUNCTION public.notify_interview_submission();

SELECT 'interview submissions migration applied' AS note;
