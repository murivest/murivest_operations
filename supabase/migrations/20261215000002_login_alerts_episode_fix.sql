-- ============================================================================
-- MURIVEST — STAFF LOGIN ALERTS: EPISODE-SCOPED DEDUPE FIX
-- File: supabase/migrations/20261215000002_login_alerts_episode_fix.sql
-- Applies after 20261215000001_interview_submissions.sql.
--
-- Why: 20261212000006 keyed staff_login_alerts by (user_id, stage) forever.
-- Once a stage had fired for a user it could never fire again — even after
-- the user logged back in and went inactive a second time — so login
-- reminders silently stopped. This revision keys each alert by the
-- inactivity EPISODE (the user's last_seen date), so stages re-arm on every
-- new period of inactivity while still sending exactly once per stage per
-- episode. It also:
--   * clears stale unsent login-reminder emails queued before SMTP delivery
--     was configured (fresh episode alerts re-queue for currently inactive
--     staff on the next run),
--   * revokes PUBLIC/anon EXECUTE on run_staff_login_checks() (it was
--     callable by anyone with the anon key),
--   * (re)schedules the daily pg_cron job. Independently, the operations
--     app triggers the notification-cron edge function on app open
--     (throttled), which runs these checks + drains the email/push queues.
-- ============================================================================

-- ── Re-backfill last_login_at for anyone still missing it ───────────────────
UPDATE public.profiles p
   SET last_login_at = u.last_sign_in_at
  FROM auth.users u
 WHERE u.id = p.id AND p.last_login_at IS NULL AND u.last_sign_in_at IS NOT NULL;

-- ── Drop stale unsent login-reminder emails (pre-SMTP backlog) ──────────────
DELETE FROM public.email_queue
 WHERE sent_at IS NULL AND type LIKE '%login%';

-- ── Episode-scoped login checks ─────────────────────────────────────────────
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
           COALESCE(p.last_login_at, p.created_at) AS last_seen,
           (SELECT ur.role::text FROM public.user_roles ur
             WHERE ur.user_id = p.id ORDER BY ur.created_at DESC LIMIT 1) AS role
      FROM public.profiles p
     WHERE p.active = true
       AND COALESCE(p.last_login_at, p.created_at) < now() - interval '3 days'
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
    VALUES (r.id, 'inactive_3d:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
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
    VALUES (r.id, 'inactive_7d:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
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
    VALUES (r.id, 'inactive_14d:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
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
    VALUES (r.id, 'hr_warning_21d:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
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
      VALUES (r.id, 'inactive_' || v_weeks || 'w:' || v_episode, v_days) ON CONFLICT (user_id, alert_key) DO NOTHING;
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

-- ── Only service_role (notification-cron) and the function owner may run it ─
REVOKE ALL ON FUNCTION public.run_staff_login_checks() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_staff_login_checks() FROM anon;
GRANT EXECUTE ON FUNCTION public.run_staff_login_checks() TO service_role;

-- ── Daily pg_cron schedule (08:15 EAT = 05:15 UTC is server-time dependent;
--    08:15 kept from 20261212000006). Failures are non-fatal: the app also
--    triggers the checks opportunistically via notification-cron. ──────────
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

SELECT 'login alerts episode fix applied' AS note;
