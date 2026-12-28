-- ============================================================================
-- MURIVEST - ACTIVITY-BASED INACTIVITY REMINDERS
-- File: supabase/migrations/20261228000001_activity_based_inactivity_reminders.sql
--
-- Sessions now persist ("stay logged in"), so auth login time no longer
-- represents whether a staff member is using the app. Inactivity checks now
-- use profiles.last_active_at, updated by the operations client whenever the
-- signed-in user interacts with the app (and when the app is opened).
-- ============================================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_active_at timestamptz;

-- Preserve the existing last-known activity as the starting baseline.
UPDATE public.profiles p
   SET last_active_at = COALESCE(p.last_login_at, p.created_at)
 WHERE p.last_active_at IS NULL;

ALTER TABLE public.profiles ALTER COLUMN last_active_at SET DEFAULT now();

COMMENT ON COLUMN public.profiles.last_active_at IS
  'Last time the staff member interacted with the operations app (updated by the client activity tracker); drives inactivity reminders.';

CREATE INDEX IF NOT EXISTS profiles_last_active_idx
  ON public.profiles (last_active_at) WHERE active = true;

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
  v_episode text;
BEGIN
  FOR r IN
    SELECT p.id, p.full_name, p.email, p.email_notifications, p.notify_login_reminders,
           COALESCE(p.last_active_at, p.created_at) AS last_seen,
           (SELECT ur.role::text FROM public.user_roles ur
             WHERE ur.user_id = p.id ORDER BY ur.created_at DESC LIMIT 1) AS role
      FROM public.profiles p
     WHERE p.active = true
       AND COALESCE(p.last_active_at, p.created_at) < now() - interval '3 days'
  LOOP
    v_days := floor(extract(epoch FROM (now() - r.last_seen)) / 86400)::integer;
    v_weeks := greatest(1, floor(v_days / 7.0)::integer);
    v_episode := to_char(r.last_seen, 'YYYY-MM-DD');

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
        THEN 'As Secretariat, check communications, outcome briefs awaiting verification and staff activity alerts.'
      WHEN r.role = 'operations_administrator'
        THEN 'As Operations Administrator, check the operations queues, outcome briefs, appointments and inquiries.'
      WHEN r.role = 'country_office_manager'
        THEN 'As Country Office Manager, check your country team''s tasks, outcome briefs and pending approvals.'
      WHEN r.role = 'applicant'
        THEN 'Check your onboarding stage, engagement form status and any assigned training.'
      ELSE 'Check your dashboard for tasks, outcome briefs, training and appointments.'
    END;

    -- Stage: 3 days with no app activity -> reminder
    INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
    VALUES (r.id, 'inactive_3d:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
    IF FOUND AND v_days >= 3 THEN
      v_body := 'There has been no activity from you on Murivest Internal Operations for ' || v_days
             || ' day(s). All staff are required to use the app regularly and stay updated. '
             || v_role_line || ' Waiting for you: ' || v_pending || ' Please open the app today.';
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (r.id, 'login_reminder', 'Please open Murivest Operations', v_body, 'notifications', r.id::text);
      IF r.email_notifications AND r.notify_login_reminders THEN
        PERFORM public.queue_email_notification(r.id, 'login_reminder', 'Please open Murivest Operations', v_body, 'notifications', r.id::text);
      END IF;
      v_sent := v_sent + 1;
    END IF;

    -- Stage: 7 days with no app activity -> weekly reminder #1
    IF v_days >= 7 THEN
    INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
    VALUES (r.id, 'inactive_7d:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
    IF FOUND THEN
      v_body := 'It has been over a week (' || v_days || ' day(s)) since you last used Murivest Internal Operations. '
             || v_role_line || ' Waiting for you: ' || v_pending
             || ' Open the app now to see the latest company updates.';
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (r.id, 'login_reminder_weekly', 'Reminder: open Murivest Operations for your latest updates', v_body, 'notifications', r.id::text);
      IF r.email_notifications AND r.notify_login_reminders THEN
        PERFORM public.queue_email_notification(r.id, 'login_reminder_weekly', 'Reminder: open Murivest Operations for your latest updates', v_body, 'notifications', r.id::text);
      END IF;
      v_sent := v_sent + 1;
    END IF;
    END IF;

    -- Stage: 14 days with no app activity -> weekly reminder #2
    IF v_days >= 14 THEN
    INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
    VALUES (r.id, 'inactive_14d:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
    IF FOUND THEN
      v_body := 'You have not used Murivest Internal Operations for ' || v_days
             || ' day(s). This is the second weekly reminder: please open the app today. '
             || v_role_line || ' Waiting for you: ' || v_pending;
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (r.id, 'login_reminder_weekly_2', 'Second reminder: open Murivest Operations today', v_body, 'notifications', r.id::text);
      IF r.email_notifications AND r.notify_login_reminders THEN
        PERFORM public.queue_email_notification(r.id, 'login_reminder_weekly_2', 'Second reminder: open Murivest Operations today', v_body, 'notifications', r.id::text);
      END IF;
      v_sent := v_sent + 1;
    END IF;
    END IF;

    -- Stage: 21 days with no app activity -> formal HR warning (+ MD/Secretariat copies)
    IF v_days >= 21 THEN
    INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
    VALUES (r.id, 'hr_warning_21d:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
    IF FOUND THEN
      v_body := 'HR DEPARTMENT - FORMAL WARNING: There has been no activity from you on Murivest Internal Operations for '
             || v_days || ' day(s) (over 3 weeks). All staff are required to use the app regularly to stay updated on tasks, outcomes and operations. '
             || 'Please open the app immediately and remain active. Continued absence may lead to disciplinary action under company policy.';
      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      VALUES (r.id, 'hr_login_warning', 'HR warning: open Murivest Operations immediately', v_body, 'notifications', r.id::text);
      -- Formal HR warning is always emailed, regardless of reminder prefs.
      PERFORM public.queue_email_notification(r.id, 'hr_login_warning', 'HR warning: open Murivest Operations immediately', v_body, 'notifications', r.id::text);

      INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
      SELECT ur.user_id, 'hr_login_warning_staff', 'HR warning issued: ' || COALESCE(r.full_name, r.email),
             COALESCE(r.full_name, r.email) || ' has had no app activity for ' || v_days || ' day(s). A formal HR warning has been issued.',
             'notifications', r.id::text
        FROM public.user_roles ur
       WHERE ur.role IN ('managing_director', 'secretariat') AND ur.user_id <> r.id;
      PERFORM public.queue_email_notification(ur.user_id, 'hr_login_warning_staff',
             'HR warning issued: ' || COALESCE(r.full_name, r.email),
             COALESCE(r.full_name, r.email) || ' has had no app activity for ' || v_days || ' day(s). A formal HR warning has been issued.',
             'notifications', r.id::text)
        FROM public.user_roles ur
        JOIN public.profiles p ON p.id = ur.user_id
       WHERE ur.role IN ('managing_director', 'secretariat') AND ur.user_id <> r.id
         AND p.email_notifications = true;

      INSERT INTO public.audit_logs (user_id, action, module, record_id, record_label, new_value)
      VALUES (r.id, 'HR inactivity warning issued', 'hr', r.id::text, COALESCE(r.full_name, r.email), v_days || ' days inactive');
      v_sent := v_sent + 1;
    END IF;
    END IF;

    -- Stages: weekly thereafter (>= 28 days)
    IF v_days >= 28 THEN
      INSERT INTO public.staff_login_alerts (user_id, alert_key, days_inactive)
      VALUES (r.id, 'inactive_' || v_weeks || 'w:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
      IF FOUND THEN
        v_body := 'There has been no activity from you on Murivest Internal Operations for ' || v_days
               || ' day(s). This follows the HR warning issued at 3 weeks. Please open the app immediately. '
               || v_role_line || ' Waiting for you: ' || v_pending;
        INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
        VALUES (r.id, 'login_reminder_weekly', 'Please open Murivest Operations', v_body, 'notifications', r.id::text);
        PERFORM public.queue_email_notification(r.id, 'login_reminder_weekly', 'Please open Murivest Operations', v_body, 'notifications', r.id::text);
        v_sent := v_sent + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN v_sent;
END; $$;

REVOKE ALL ON FUNCTION public.run_staff_login_checks() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_staff_login_checks() FROM anon;
GRANT EXECUTE ON FUNCTION public.run_staff_login_checks() TO service_role;

-- Keep the existing daily schedule; re-affirm it if pg_cron is available.
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron extension unavailable: %', SQLERRM;
  END;
  BEGIN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'murivest-login-checks';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  BEGIN
    PERFORM cron.schedule('murivest-login-checks', '15 8 * * *', 'SELECT public.run_staff_login_checks();');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Could not schedule murivest-login-checks: %', SQLERRM;
  END;
END $$;

SELECT 'activity-based inactivity reminders applied' AS note;
