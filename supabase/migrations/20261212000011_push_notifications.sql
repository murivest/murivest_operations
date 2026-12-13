-- ============================================================================
-- MURIVEST — DEVICE PUSH NOTIFICATIONS (PWA) + OUTCOME NOTIFICATIONS
--
-- Staff install Murivest Operations as an app (PWA) on phones/computers.
-- This migration adds the server side of device push:
--   * push_subscriptions — one row per installed device/browser (Web Push).
--   * push_queue — every in-app notification also queues a device push;
--     the send-push edge function (called by notification-cron, like email)
--     delivers it to the OS notification bar/shade via VAPID Web Push, even
--     while the app is closed.
--   * outcome briefs finally notify too (in-app + email + push): assigned,
--     progress submitted for review, decisions, and progress updates.
-- Apply AFTER 20261212000010_course_module_quizzes.sql.
-- Required Supabase secrets for send-push: VAPID_PUBLIC_KEY,
-- VAPID_PRIVATE_KEY, VAPID_SUBJECT (see supabase/functions/send-push).
-- Requires `notifications` + `queue_email_notification` (20260916000001).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
  ON public.push_subscriptions (user_id);

CREATE TABLE IF NOT EXISTS public.push_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_id uuid,
  title text NOT NULL,
  body text,
  url text NOT NULL DEFAULT '/app/notifications',
  tag text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS push_queue_pending_idx
  ON public.push_queue (created_at) WHERE sent_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;
GRANT SELECT ON public.push_queue TO authenticated;
GRANT ALL ON public.push_queue TO service_role;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push subscriptions own rows" ON public.push_subscriptions;
CREATE POLICY "push subscriptions own rows" ON public.push_subscriptions FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "push queue read own" ON public.push_queue;
CREATE POLICY "push queue read own" ON public.push_queue FOR SELECT TO authenticated
  USING (recipient_id = auth.uid());

-- ── Every notification also queues a device push ───────────────────────────
CREATE OR REPLACE FUNCTION public.queue_push_for_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url text;
BEGIN
  v_url := CASE NEW.module
    WHEN 'tasks' THEN CASE WHEN NEW.record_id IS NOT NULL THEN '/app/tasks/' || NEW.record_id ELSE '/app/tasks' END
    WHEN 'inquiries' THEN CASE WHEN NEW.record_id IS NOT NULL THEN '/app/inquiries/' || NEW.record_id ELSE '/app/inquiries' END
    WHEN 'appointments' THEN CASE WHEN NEW.record_id IS NOT NULL THEN '/app/appointments/' || NEW.record_id ELSE '/app/appointments' END
    WHEN 'properties' THEN CASE WHEN NEW.record_id IS NOT NULL THEN '/app/properties/' || NEW.record_id ELSE '/app/properties' END
    WHEN 'outcomes' THEN '/app/outcomes'
    WHEN 'followups' THEN '/app/followups'
    WHEN 'escalations' THEN '/app/escalations'
    WHEN 'training' THEN '/app/training'
    WHEN 'onboarding' THEN '/app/onboarding'
    ELSE '/app/notifications'
  END;

  INSERT INTO public.push_queue (recipient_id, notification_id, title, body, url, tag)
  VALUES (NEW.recipient_id, NEW.id, NEW.title, NEW.body, v_url, NEW.id::text);

  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_notifications_push_queue ON public.notifications;
CREATE TRIGGER trg_notifications_push_queue
  AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.queue_push_for_notification();

-- ── Outcome briefs: notify assignee/issuer (in-app + email, push follows) ──
CREATE OR REPLACE FUNCTION public.notify_outcome_user(
  _recipient uuid, _type text, _title text, _body text, _record_id text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _recipient IS NULL THEN RETURN; END IF;

  INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
  VALUES (_recipient, _type, _title, _body, 'outcomes', _record_id);

  -- Email follows the same queue as every other notification (send-email
  -- drains email_queue; per-type preferences apply server-side there).
  BEGIN
    PERFORM public.queue_email_notification(_recipient, _type, _title, _body, 'outcomes', _record_id);
  EXCEPTION WHEN OTHERS THEN
    -- Email queue is best-effort; in-app + push still deliver.
    NULL;
  END;
END; $$;

CREATE OR REPLACE FUNCTION public.notify_outcome_brief_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.assignee_id <> NEW.assigned_by THEN
    PERFORM public.notify_outcome_user(
      NEW.assignee_id,
      'outcome_assigned',
      'New outcome brief assigned to you',
      '“' || NEW.title || '” — ' || NEW.expected_outcome,
      NEW.id::text
    );
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_outcome_briefs_notify_insert ON public.outcome_briefs;
CREATE TRIGGER trg_outcome_briefs_notify_insert
  AFTER INSERT ON public.outcome_briefs
  FOR EACH ROW EXECUTE FUNCTION public.notify_outcome_brief_insert();

CREATE OR REPLACE FUNCTION public.notify_outcome_brief_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'under_review' AND NEW.assigned_by <> NEW.assignee_id THEN
      PERFORM public.notify_outcome_user(
        NEW.assigned_by,
        'outcome_submitted',
        'Outcome progress submitted for verification',
        '“' || NEW.title || '” is ready for your review.',
        NEW.id::text
      );
    ELSIF NEW.status IN ('achieved', 'not_achieved', 'cancelled') AND NEW.assignee_id <> NEW.assigned_by THEN
      PERFORM public.notify_outcome_user(
        NEW.assignee_id,
        'outcome_decided',
        'Outcome brief ' || NEW.status,
        '“' || NEW.title || '” was marked ' || NEW.status || '.',
        NEW.id::text
      );
    END IF;
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_outcome_briefs_notify_update ON public.outcome_briefs;
CREATE TRIGGER trg_outcome_briefs_notify_update
  AFTER UPDATE OF status ON public.outcome_briefs
  FOR EACH ROW EXECUTE FUNCTION public.notify_outcome_brief_update();

CREATE OR REPLACE FUNCTION public.notify_outcome_update_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_brief record;
BEGIN
  SELECT assigned_by, assignee_id, title INTO v_brief
    FROM public.outcome_briefs WHERE id = NEW.brief_id;
  IF v_brief IS NOT NULL AND NEW.user_id <> v_brief.assigned_by THEN
    PERFORM public.notify_outcome_user(
      v_brief.assigned_by,
      'outcome_update',
      'Progress update on “' || v_brief.title || '”',
      NEW.note,
      NEW.brief_id::text
    );
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_outcome_updates_notify ON public.outcome_updates;
CREATE TRIGGER trg_outcome_updates_notify
  AFTER INSERT ON public.outcome_updates
  FOR EACH ROW EXECUTE FUNCTION public.notify_outcome_update_insert();
