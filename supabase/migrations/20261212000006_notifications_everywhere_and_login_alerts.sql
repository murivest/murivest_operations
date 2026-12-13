-- ============================================================================
-- MURIVEST — NOTIFICATIONS EVERYWHERE + STAFF LOGIN ALERTS
--
-- App (in-app), web (desktop), and email notifications for everything:
--   * appointments: create (existing) + reschedule / status / attendee change
--   * tasks: comments notify the assignee + creator
--   * outcome briefs: issued, started, submitted, reviewed, cancelled;
--     progress updates notify the issuing manager
--   * training: new module assigned to a staff member's account; completion
--     notifies the Managing Director
--   * engagement forms: verified / returned-for-correction notify the staff
--   * deal attributions: verified / reversed notify the contributor
--   * audit_logs entries for appointments, outcomes, training, HR warnings
--
-- Staff login accountability:
--   * profiles.last_login_at (backfilled from auth.users.last_sign_in_at,
--     then kept current by the client on sign-in / app load)
--   * run_staff_login_checks() (scheduled daily via pg_cron, also callable
--     from the notification-cron edge function):
--       >= 3 days inactive  -> login reminder email + in-app notification
--       >= 7 days inactive  -> weekly reminder #1
--       >= 14 days inactive -> weekly reminder #2
--       >= 21 days inactive -> formal HR WARNING email to the staff member
--                              + copies to the Managing Director & Secretariat
--       >= 28 days, weekly  -> further reminders + HR copies
--     Each stage is recorded once in staff_login_alerts (unique per user +
--     stage), so nobody is spammed twice for the same stage. Reminder
--     content is tailored by role and includes the staff member's pending
--     tasks, outcome briefs and training modules.
--     Reminder emails respect email_notifications + notify_login_reminders;
--     the formal HR warning is always sent (disciplinary notice).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Profiles: last login + new preference toggles
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notify_login_reminders boolean NOT NULL DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notify_training boolean NOT NULL DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notify_outcomes boolean NOT NULL DEFAULT true;

UPDATE public.profiles p
   SET last_login_at = u.last_sign_in_at
  FROM auth.users u
 WHERE u.id = p.id AND p.last_login_at IS NULL AND u.last_sign_in_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS profiles_last_login_idx
  ON public.profiles (last_login_at) WHERE active = true;

-- ---------------------------------------------------------------------------
-- 2. Login alert ledger
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_login_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  alert_key text NOT NULL,
  days_inactive integer NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, alert_key)
);
CREATE INDEX IF NOT EXISTS staff_login_alerts_user_idx
  ON public.staff_login_alerts (user_id, sent_at DESC);
GRANT SELECT ON public.staff_login_alerts TO authenticated;
GRANT ALL ON public.staff_login_alerts TO service_role;
ALTER TABLE public.staff_login_alerts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "login alerts read own and managers" ON public.staff_login_alerts;
CREATE POLICY "login alerts read own and managers" ON public.staff_login_alerts FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('users.view') OR public.can('system.manage'));

-- ---------------------------------------------------------------------------
-- 3. Appointments: create + update (reschedule / status / attendee change)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_appointment_created()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_body text := NEW.client_name || ' — ' || to_char(NEW.scheduled_at, 'YYYY-MM-DD HH24:MI') || ' — ' || COALESCE(NEW.purpose, '');
  v_title text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.attendee_id IS NOT NULL AND NEW.attendee_id <> v_actor THEN
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (NEW.attendee_id, 'appointment_reminder', 'Appointment scheduled', v_body, 'appointments', NEW.id::text);

      IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.attendee_id AND email_notifications = true AND notify_appointment = true) THEN
        PERFORM public.queue_email_notification(NEW.attendee_id, 'appointment_reminder', 'Appointment scheduled', v_body, 'appointments', NEW.id::text);
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: attendee change -> the new attendee is notified as assignee
  IF NEW.attendee_id IS NOT NULL AND NEW.attendee_id IS DISTINCT FROM OLD.attendee_id
     AND NEW.attendee_id <> v_actor THEN
    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    VALUES (NEW.attendee_id, 'appointment_reminder', 'New appointment assigned to you', v_body, 'appointments', NEW.id::text);
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.attendee_id AND email_notifications = true AND notify_appointment = true) THEN
      PERFORM public.queue_email_notification(NEW.attendee_id, 'appointment_reminder', 'New appointment assigned to you', v_body, 'appointments', NEW.id::text);
    END IF;
  END IF;

  -- UPDATE: status or schedule change -> notify the attendee
  IF NEW.attendee_id IS NOT NULL AND NEW.attendee_id <> v_actor
     AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at) THEN
    v_title := CASE
      WHEN NEW.status = 'cancelled' THEN 'Appointment cancelled'
      WHEN NEW.status = 'rescheduled' OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at THEN 'Appointment rescheduled'
      ELSE 'Appointment update: ' || replace(NEW.status::text, '_', ' ')
    END;
    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    VALUES (NEW.attendee_id, 'appointment_updated', v_title, v_body, 'appointments', NEW.id::text);
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.attendee_id AND email_notifications = true AND notify_appointment = true) THEN
      PERFORM public.queue_email_notification(NEW.attendee_id, 'appointment_updated', v_title, v_body, 'appointments', NEW.id::text);
    END IF;
  END IF;

  IF v_actor <> '00000000-0000-0000-0000-000000000000'::uuid THEN
    INSERT INTO public.audit_logs (user_id, action, module, record_id, record_label, previous_value, new_value)
    VALUES (v_actor, 'Appointment updated', 'appointments', NEW.id::text, NEW.client_name,
            OLD.status::text || ' @ ' || to_char(OLD.scheduled_at, 'YYYY-MM-DD HH24:MI'),
            NEW.status::text || ' @ ' || to_char(NEW.scheduled_at, 'YYYY-MM-DD HH24:MI'));
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS t_appointment_notify ON public.appointments;
CREATE TRIGGER t_appointment_notify AFTER INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.notify_appointment_created();

-- ---------------------------------------------------------------------------
-- 4. Outcome briefs: issued / started / submitted / reviewed / cancelled
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_outcome_brief()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_body text := NEW.title || CASE
    WHEN NEW.outcome_type = 'recurring' THEN ' — ' || COALESCE(NEW.frequency, 'recurring') || ' outcome'
    WHEN NEW.due_date IS NOT NULL THEN ' — due ' || NEW.due_date
    ELSE '' END;
  v_title text;
  v_type text;
  v_recipient uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.assignee_id <> v_actor THEN
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (NEW.assignee_id, 'outcome_assigned', 'New outcome brief assigned to you', v_body, 'outcomes', NEW.id::text);
      IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.assignee_id AND email_notifications = true AND notify_outcomes = true) THEN
        PERFORM public.queue_email_notification(NEW.assignee_id, 'outcome_assigned', 'New outcome brief assigned to you', v_body, 'outcomes', NEW.id::text);
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- Assignee changed -> notify the new assignee
  IF NEW.assignee_id IS DISTINCT FROM OLD.assignee_id AND NEW.assignee_id <> v_actor THEN
    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    VALUES (NEW.assignee_id, 'outcome_assigned', 'Outcome brief assigned to you', v_body, 'outcomes', NEW.id::text);
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.assignee_id AND email_notifications = true AND notify_outcomes = true) THEN
      PERFORM public.queue_email_notification(NEW.assignee_id, 'outcome_assigned', 'Outcome brief assigned to you', v_body, 'outcomes', NEW.id::text);
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_title := NULL; v_type := NULL; v_recipient := NULL;
    IF NEW.status = 'under_review' THEN
      v_recipient := NEW.assigned_by; v_type := 'outcome_submitted';
      v_title := 'Outcome brief submitted for verification';
    ELSIF NEW.status = 'achieved' THEN
      v_recipient := NEW.assignee_id; v_type := 'outcome_reviewed';
      v_title := 'Outcome brief achieved: ' || NEW.title;
    ELSIF NEW.status = 'not_achieved' THEN
      v_recipient := NEW.assignee_id; v_type := 'outcome_reviewed';
      v_title := 'Outcome brief not achieved: ' || NEW.title;
    ELSIF NEW.status = 'cancelled' THEN
      v_recipient := NEW.assignee_id; v_type := 'outcome_cancelled';
      v_title := 'Outcome brief cancelled: ' || NEW.title;
    ELSIF NEW.status = 'in_progress' THEN
      v_recipient := NEW.assigned_by; v_type := 'outcome_started';
      v_title := 'Work started on outcome brief';
    END IF;

    IF v_recipient IS NOT NULL AND v_recipient <> v_actor THEN
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (v_recipient, v_type, v_title, v_body, 'outcomes', NEW.id::text);
      IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_recipient AND email_notifications = true AND notify_outcomes = true) THEN
        PERFORM public.queue_email_notification(v_recipient, v_type, v_title, v_body, 'outcomes', NEW.id::text);
      END IF;
    END IF;
  END IF;

  IF v_actor <> '00000000-0000-0000-0000-000000000000'::uuid THEN
    INSERT INTO public.audit_logs (user_id, action, module, record_id, record_label, previous_value, new_value)
    VALUES (v_actor, 'Outcome brief updated', 'outcomes', NEW.id::text, NEW.title, OLD.status, NEW.status);
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS t_outcome_brief_notify ON public.outcome_briefs;
CREATE TRIGGER t_outcome_brief_notify AFTER INSERT OR UPDATE ON public.outcome_briefs
  FOR EACH ROW EXECUTE FUNCTION public.notify_outcome_brief();

-- Outcome progress updates -> issuing manager
CREATE OR REPLACE FUNCTION public.notify_outcome_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_issuer uuid;
  v_title text;
  v_body text;
BEGIN
  SELECT assigned_by, title INTO v_issuer, v_title FROM public.outcome_briefs WHERE id = NEW.brief_id;
  IF v_issuer IS NULL OR v_issuer = v_actor THEN RETURN NEW; END IF;
  v_body := v_title || ': ' || left(NEW.note, 140);
  INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
  VALUES (v_issuer, 'outcome_update', 'Progress update on an outcome brief', v_body, 'outcomes', NEW.brief_id::text);
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_issuer AND email_notifications = true AND notify_outcomes = true) THEN
    PERFORM public.queue_email_notification(v_issuer, 'outcome_update', 'Progress update on an outcome brief', v_body, 'outcomes', NEW.brief_id::text);
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS t_outcome_update_notify ON public.outcome_updates;
CREATE TRIGGER t_outcome_update_notify AFTER INSERT ON public.outcome_updates
  FOR EACH ROW EXECUTE FUNCTION public.notify_outcome_update();

-- ---------------------------------------------------------------------------
-- 5. Training: assigned to the staff member's account; completion -> MD
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_training_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_module text := COALESCE((SELECT title FROM public.training_modules WHERE id = NEW.module_id), 'Training module');
  v_body text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id <> v_actor AND v_actor <> '00000000-0000-0000-0000-000000000000'::uuid THEN
      v_body := 'Module ' || COALESCE((SELECT module_number::text FROM public.training_modules WHERE id = NEW.module_id), '') || ': ' || v_module;
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (NEW.user_id, 'training_assigned', 'New training assigned to your account', v_body, 'training', NEW.id::text);
      IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.user_id AND email_notifications = true AND notify_training = true) THEN
        PERFORM public.queue_email_notification(NEW.user_id, 'training_assigned', 'New training assigned to your account', v_body, 'training', NEW.id::text);
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    v_body := COALESCE((SELECT full_name FROM public.profiles WHERE id = NEW.user_id), 'A staff member')
              || ' completed: ' || v_module;
    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    SELECT ur.user_id, 'training_completed', 'Training module completed', v_body, 'training', NEW.id::text
      FROM public.user_roles ur
     WHERE ur.role = 'managing_director' AND ur.user_id <> v_actor;
    PERFORM public.queue_email_notification(ur.user_id, 'training_completed', 'Training module completed', v_body, 'training', NEW.id::text)
      FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
     WHERE ur.role = 'managing_director' AND ur.user_id <> v_actor
       AND p.email_notifications = true AND p.notify_training = true;
    INSERT INTO public.audit_logs (user_id, action, module, record_id, record_label, new_value)
    VALUES (NEW.user_id, 'Training module completed', 'training', NEW.id::text, v_module, 'completed');
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS t_training_progress_notify ON public.training_progress;
CREATE TRIGGER t_training_progress_notify AFTER INSERT OR UPDATE ON public.training_progress
  FOR EACH ROW EXECUTE FUNCTION public.notify_training_progress();

-- ---------------------------------------------------------------------------
-- 6. Task comments -> assignee + creator
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_task_comment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_task record;
  v_recipient uuid;
  v_body text;
BEGIN
  SELECT title, assigned_to, created_by INTO v_task FROM public.tasks WHERE id = NEW.task_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_body := v_task.title || ': ' || left(NEW.body, 140);
  FOREACH v_recipient IN ARRAY ARRAY[v_task.assigned_to, v_task.created_by] LOOP
    IF v_recipient IS NOT NULL AND v_recipient <> NEW.user_id THEN
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (v_recipient, 'task_comment', 'New comment on a task', v_body, 'tasks', NEW.task_id::text);
      IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_recipient AND email_notifications = true AND notify_task_assigned = true) THEN
        PERFORM public.queue_email_notification(v_recipient, 'task_comment', 'New comment on a task', v_body, 'tasks', NEW.task_id::text);
      END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS t_task_comment_notify ON public.task_comments;
CREATE TRIGGER t_task_comment_notify AFTER INSERT ON public.task_comments
  FOR EACH ROW EXECUTE FUNCTION public.notify_task_comment();

-- ---------------------------------------------------------------------------
-- 7. Engagement form review -> the staff member
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_engagement_form_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_title text;
  v_body text;
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NEW.status = 'verified' THEN
    v_title := 'Engagement form verified';
    v_body := 'Murivest management has verified your engagement form and documents.';
  ELSIF NEW.status = 'rejected' THEN
    v_title := 'Engagement form returned for correction';
    v_body := COALESCE(NEW.review_notes, 'Please complete the missing details and re-submit your engagement form.');
  ELSE
    RETURN NEW;
  END IF;
  IF NEW.user_id <> v_actor THEN
    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    VALUES (NEW.user_id, CASE WHEN NEW.status = 'verified' THEN 'onboarding_verified' ELSE 'onboarding_rejected' END,
            v_title, v_body, 'onboarding', NEW.id::text);
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.user_id AND email_notifications = true) THEN
      PERFORM public.queue_email_notification(NEW.user_id,
        CASE WHEN NEW.status = 'verified' THEN 'onboarding_verified' ELSE 'onboarding_rejected' END,
        v_title, v_body, 'onboarding', NEW.id::text);
    END IF;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS t_engagement_form_notify ON public.engagement_forms;
CREATE TRIGGER t_engagement_form_notify AFTER UPDATE ON public.engagement_forms
  FOR EACH ROW EXECUTE FUNCTION public.notify_engagement_form_review();

-- ---------------------------------------------------------------------------
-- 8. Deal attributions: verified / reversed -> contributor
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_deal_attribution_decision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_ref text;
  v_title text;
  v_body text;
  v_type text;
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NEW.status NOT IN ('verified', 'reversed') THEN RETURN NEW; END IF;
  SELECT deal_ref INTO v_ref FROM public.deals WHERE id = NEW.deal_id;
  IF NEW.status = 'verified' THEN
    v_type := 'deal_revenue_verified';
    v_title := 'Deal revenue verified';
    v_body := 'Deal ' || COALESCE(v_ref, '') || ': KES ' || to_char(NEW.attributed_revenue, 'FM999,999,999.00')
              || ' now counts toward your leaderboard total and career rank.';
  ELSE
    v_type := 'deal_revenue_reversed';
    v_title := 'Deal attribution reversed';
    v_body := 'Deal ' || COALESCE(v_ref, '') || ': this revenue attribution was reversed by management.';
  END IF;
  IF NEW.user_id <> v_actor THEN
    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    VALUES (NEW.user_id, v_type, v_title, v_body, 'training', NEW.id::text);
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.user_id AND email_notifications = true AND notify_training = true) THEN
      PERFORM public.queue_email_notification(NEW.user_id, v_type, v_title, v_body, 'training', NEW.id::text);
    END IF;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS t_deal_attribution_notify ON public.deal_attributions;
CREATE TRIGGER t_deal_attribution_notify AFTER UPDATE ON public.deal_attributions
  FOR EACH ROW EXECUTE FUNCTION public.notify_deal_attribution_decision();

-- ---------------------------------------------------------------------------
-- 9. Staff login checks: 3-day reminder, weekly x2, 3-week HR warning
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_staff_login_checks()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
  v_days integer;
  v_sent integer := 0;
  v_weeks integer;
  v_tasks integer;
  v_outcomes integer;
  v_training integer;
  v_role_line text;
  v_body text;
  v_pending text;
BEGIN
  FOR r IN
    SELECT p.id, p.full_name, p.email, p.email_notifications, p.notify_login_reminders,
           COALESCE(p.last_login_at, p.created_at) AS last_seen,
           (SELECT ur.role::text FROM public.user_roles ur
             WHERE ur.user_id = p.id ORDER BY ur.created_at DESC LIMIT 1) AS role
      FROM public.profiles p
     WHERE p.active = true
       AND COALESCE(p.last_login_at, p.created_at) < now() - interval '3 days'
  LOOP
    v_days := floor(extract(epoch FROM (now() - r.last_seen)) / 86400)::integer;
    v_weeks := greatest(1, floor(v_days / 7.0)::integer);

    SELECT count(*) INTO v_tasks FROM public.tasks t
     WHERE t.assigned_to = r.id AND t.deleted_at IS NULL AND t.status NOT IN ('completed', 'cancelled');
    SELECT count(*) INTO v_outcomes FROM public.outcome_briefs ob
     WHERE ob.assignee_id = r.id AND ob.status IN ('assigned', 'in_progress');
    SELECT count(*) INTO v_training FROM public.training_progress tp
     WHERE tp.user_id = r.id AND tp.status <> 'completed';
    v_pending := v_tasks || ' open task(s), ' || v_outcomes || ' outcome brief(s) and '
              || v_training || ' training module(s) are waiting for you.';

    v_role_line := CASE
      WHEN r.role IN ('junior_capital_advisor', 'capital_advisor', 'senior_advisor')
        THEN 'As an analyst, check your assigned tasks, outcome briefs, training modules and today''s appointments.'
      WHEN r.role = 'managing_director'
        THEN 'As Managing Director, check escalations, outcome briefs awaiting verification, deal verifications and onboarding approvals.'
      WHEN r.role = 'secretariat'
        THEN 'As Secretariat, check communications, outcome briefs awaiting verification and staff login alerts.'
      WHEN r.role = 'operations_administrator'
        THEN 'As Operations Administrator, check the operations queues, outcome briefs, appointments and inquiries.'
      WHEN r.role = 'country_office_manager'
        THEN 'As Country Office Manager, check your country team''s tasks, outcome briefs and pending approvals.'
      WHEN r.role = 'applicant'
        THEN 'Check your onboarding stage, engagement form status and any assigned training.'
      ELSE 'Check your dashboard for tasks, outcome briefs, training and appointments.'
    END;

    -- Stage: 3 days inactive -> reminder
    INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
    VALUES (r.id, 'inactive_3d', v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
    IF FOUND AND v_days >= 3 THEN
      v_body := 'You have not logged in to Murivest Internal Operations for ' || v_days
             || ' day(s). All staff are required to log in regularly and stay updated. '
             || v_role_line || ' Waiting for you: ' || v_pending || ' Please log in today.';
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (r.id, 'login_reminder', 'Please log in to Murivest Operations', v_body, 'notifications', r.id::text);
      IF r.email_notifications AND r.notify_login_reminders THEN
        PERFORM public.queue_email_notification(r.id, 'login_reminder', 'Please log in to Murivest Operations', v_body, 'notifications', r.id::text);
      END IF;
      v_sent := v_sent + 1;
    END IF;

    -- Stage: 7 days inactive -> weekly reminder #1
    IF v_days >= 7 THEN
    INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
    VALUES (r.id, 'inactive_7d', v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
    IF FOUND THEN
      v_body := 'It has been over a week (' || v_days || ' day(s)) since you last logged in to Murivest Internal Operations. '
             || v_role_line || ' Waiting for you: ' || v_pending
             || ' Log in now to see the latest company updates.';
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (r.id, 'login_reminder_weekly', 'Reminder: please log in for your latest updates', v_body, 'notifications', r.id::text);
      IF r.email_notifications AND r.notify_login_reminders THEN
        PERFORM public.queue_email_notification(r.id, 'login_reminder_weekly', 'Reminder: please log in for your latest updates', v_body, 'notifications', r.id::text);
      END IF;
      v_sent := v_sent + 1;
    END IF;
    END IF;

    -- Stage: 14 days inactive -> weekly reminder #2
    IF v_days >= 14 THEN
    INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
    VALUES (r.id, 'inactive_14d', v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
    IF FOUND THEN
      v_body := 'You have now been away from Murivest Internal Operations for ' || v_days
             || ' day(s). This is the second weekly reminder: please log in today. '
             || v_role_line || ' Waiting for you: ' || v_pending;
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (r.id, 'login_reminder_weekly_2', 'Second reminder: please log in today', v_body, 'notifications', r.id::text);
      IF r.email_notifications AND r.notify_login_reminders THEN
        PERFORM public.queue_email_notification(r.id, 'login_reminder_weekly_2', 'Second reminder: please log in today', v_body, 'notifications', r.id::text);
      END IF;
      v_sent := v_sent + 1;
    END IF;
    END IF;

    -- Stage: 21 days inactive -> formal HR warning (+ MD/Secretariat copies)
    IF v_days >= 21 THEN
    INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
    VALUES (r.id, 'hr_warning_21d', v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
    IF FOUND THEN
      v_body := 'HR DEPARTMENT — FORMAL WARNING: You have not logged in to Murivest Internal Operations for '
             || v_days || ' day(s) (over 3 weeks). All staff are required to log in regularly to stay updated on tasks, outcomes and operations. '
             || 'Please log in immediately and remain active. Continued absence may lead to disciplinary action under company policy.';
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (r.id, 'hr_login_warning', 'HR warning: please log in immediately', v_body, 'notifications', r.id::text);
      -- Formal HR warning is always emailed, regardless of reminder prefs.
      PERFORM public.queue_email_notification(r.id, 'hr_login_warning', 'HR warning: please log in immediately', v_body, 'notifications', r.id::text);

      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      SELECT ur.user_id, 'hr_login_warning_staff', 'HR warning issued: ' || COALESCE(r.full_name, r.email),
             COALESCE(r.full_name, r.email) || ' has not logged in for ' || v_days || ' day(s). A formal HR warning has been issued.',
             'notifications', r.id::text
        FROM public.user_roles ur
       WHERE ur.role IN ('managing_director', 'secretariat') AND ur.user_id <> r.id;
      PERFORM public.queue_email_notification(ur.user_id, 'hr_login_warning_staff',
             'HR warning issued: ' || COALESCE(r.full_name, r.email),
             COALESCE(r.full_name, r.email) || ' has not logged in for ' || v_days || ' day(s). A formal HR warning has been issued.',
             'notifications', r.id::text)
        FROM public.user_roles ur
        JOIN public.profiles p ON p.id = ur.user_id
       WHERE ur.role IN ('managing_director', 'secretariat') AND ur.user_id <> r.id
         AND p.email_notifications = true;

      INSERT INTO public.audit_logs (user_id, action, module, record_id, record_label, new_value)
      VALUES (r.id, 'HR login warning issued', 'hr', r.id::text, COALESCE(r.full_name, r.email), v_days || ' days inactive');
      v_sent := v_sent + 1;
    END IF;
    END IF;

    -- Stages: weekly thereafter (>= 28 days)
    IF v_days >= 28 THEN
      INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
      VALUES (r.id, 'inactive_' || v_weeks || 'w', v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
      IF FOUND THEN
        v_body := 'You have not logged in to Murivest Internal Operations for ' || v_days
               || ' day(s). This follows the HR warning issued at 3 weeks. Please log in immediately. '
               || v_role_line || ' Waiting for you: ' || v_pending;
        INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
        VALUES (r.id, 'login_reminder_weekly', 'Please log in to Murivest Operations', v_body, 'notifications', r.id::text);
        PERFORM public.queue_email_notification(r.id, 'login_reminder_weekly', 'Please log in to Murivest Operations', v_body, 'notifications', r.id::text);
        v_sent := v_sent + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN v_sent;
END; $$;

-- Daily schedule (pg_cron). The email queue itself is drained by the
-- existing murivest-email-dispatch cron job and by in-app flushes.
DO $$
BEGIN
  PERFORM cron.schedule('murivest-login-checks', '15 8 * * *', 'SELECT public.run_staff_login_checks();');
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Could not schedule murivest-login-checks (%). Enable pg_cron, or call run_staff_login_checks() from the notification-cron edge function.', SQLERRM;
END $$;
