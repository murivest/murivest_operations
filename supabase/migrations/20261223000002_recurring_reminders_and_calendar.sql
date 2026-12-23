-- ============================================================================
-- MURIVEST — RECURRING TASKS, OUTCOMES & TARGET REMINDERS + AUTO NEXT CYCLES
--
-- 1. Adds recurrence fields to tasks:
--      recurrence_frequency: none | daily | weekly | monthly | quarterly | annual
--      recurrence_interval, recurrence_end_date, recurrence_parent_id
-- 2. On completing a recurring task, automatically creates the next occurrence
--    with the next due date (until recurrence_end_date).
-- 3. On verifying a recurring outcome as achieved, automatically creates the
--    next cycle outcome brief with the next due date.
-- 4. Adds run_recurring_reminders(): due-tomorrow, due-today and overdue alerts
--    for tasks and outcomes, plus period-start / 3-days-to-end / end-of-period
--    reminders for active employee targets. Inserts notifications, which
--    automatically queue email (both staff addresses) and device push.
-- 5. Dedupes reminders per source/kind/date in recurring_reminder_log.
-- 6. Schedules pg_cron every 15 minutes when pg_cron is available; the
--    notification-cron edge function also calls run_recurring_reminders().
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. TASK RECURRENCE
-- ---------------------------------------------------------------------------
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS recurrence_frequency text NOT NULL DEFAULT 'none';
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS recurrence_interval integer NOT NULL DEFAULT 1;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS recurrence_end_date date;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS recurrence_parent_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tasks'::regclass AND conname = 'tasks_recurrence_frequency_check'
  ) THEN
    ALTER TABLE public.tasks ADD CONSTRAINT tasks_recurrence_frequency_check
      CHECK (recurrence_frequency IN ('none', 'daily', 'weekly', 'monthly', 'quarterly', 'annual'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tasks'::regclass AND conname = 'tasks_recurrence_interval_check'
  ) THEN
    ALTER TABLE public.tasks ADD CONSTRAINT tasks_recurrence_interval_check CHECK (recurrence_interval >= 1);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tasks_recurrence_due
  ON public.tasks (recurrence_frequency, due_date)
  WHERE deleted_at IS NULL AND recurrence_frequency <> 'none';

-- ---------------------------------------------------------------------------
-- 2. REMINDER DEDUPLICATION LOG
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recurring_reminder_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('task', 'outcome', 'target')),
  source_id uuid NOT NULL,
  reminder_kind text NOT NULL,
  reminder_date date NOT NULL DEFAULT CURRENT_DATE,
  recipient_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_type, source_id, reminder_kind, reminder_date)
);

GRANT ALL ON public.recurring_reminder_log TO service_role;
REVOKE ALL ON public.recurring_reminder_log FROM PUBLIC, anon, authenticated;
ALTER TABLE public.recurring_reminder_log ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. NEXT RECURRENCE DATE HELPER
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.next_recurrence_date(
  _base date,
  _frequency text,
  _interval integer DEFAULT 1
)
RETURNS date
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE lower(COALESCE(_frequency, 'none'))
    WHEN 'daily' THEN _base + GREATEST(COALESCE(_interval, 1), 1)
    WHEN 'weekly' THEN _base + (7 * GREATEST(COALESCE(_interval, 1), 1))
    WHEN 'monthly' THEN (_base + make_interval(months => GREATEST(COALESCE(_interval, 1), 1)))::date
    WHEN 'quarterly' THEN (_base + make_interval(months => 3 * GREATEST(COALESCE(_interval, 1), 1)))::date
    WHEN 'annual' THEN (_base + make_interval(years => GREATEST(COALESCE(_interval, 1), 1)))::date
    ELSE NULL
  END;
$$;

-- ---------------------------------------------------------------------------
-- 4. AUTOMATIC NEXT TASK OCCURRENCE ON COMPLETION / REVIEW
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.advance_recurring_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _next date;
  _new_id uuid;
BEGIN
  IF NEW.status IN ('completed', 'reviewed')
     AND OLD.status IS DISTINCT FROM NEW.status
     AND COALESCE(NEW.recurrence_frequency, 'none') <> 'none' THEN
    _next := public.next_recurrence_date(
      GREATEST(COALESCE(NEW.due_date, CURRENT_DATE), CURRENT_DATE),
      NEW.recurrence_frequency,
      COALESCE(NEW.recurrence_interval, 1)
    );
    IF _next IS NOT NULL AND (NEW.recurrence_end_date IS NULL OR _next <= NEW.recurrence_end_date) THEN
      INSERT INTO public.tasks (
        title, description, assigned_to, created_by, priority, status, related_client,
        related_property_id, related_inquiry_id, related_appointment_id, related_deal_id,
        due_date, recurrence_frequency, recurrence_interval, recurrence_end_date, recurrence_parent_id
      ) VALUES (
        NEW.title, NEW.description, NEW.assigned_to, COALESCE(NEW.created_by, auth.uid()), NEW.priority,
        'not_started', NEW.related_client, NEW.related_property_id, NEW.related_inquiry_id,
        NEW.related_appointment_id, NEW.related_deal_id,
        _next, NEW.recurrence_frequency, GREATEST(COALESCE(NEW.recurrence_interval, 1), 1),
        NEW.recurrence_end_date, NEW.id
      ) RETURNING id INTO _new_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_advance_recurring_task ON public.tasks;
CREATE TRIGGER trg_advance_recurring_task
  AFTER UPDATE OF status ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.advance_recurring_task();

-- ---------------------------------------------------------------------------
-- 5. AUTOMATIC NEXT OUTCOME CYCLE ON VERIFIED ACHIEVEMENT
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.advance_recurring_outcome()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _next date;
  _new_id uuid;
BEGIN
  IF NEW.status = 'achieved'
     AND OLD.status IS DISTINCT FROM 'achieved'
     AND NEW.outcome_type = 'recurring'
     AND NEW.frequency IN ('daily', 'weekly', 'monthly', 'quarterly') THEN
    _next := public.next_recurrence_date(
      GREATEST(COALESCE(NEW.due_date, CURRENT_DATE), CURRENT_DATE),
      NEW.frequency,
      1
    );
    IF _next IS NOT NULL THEN
      INSERT INTO public.outcome_briefs (
        title, expected_outcome, assignee_id, assigned_by, country_id, outcome_type,
        due_date, frequency, target_value, target_unit, baseline_value, current_value, status
      ) VALUES (
        NEW.title, NEW.expected_outcome, NEW.assignee_id, NEW.assigned_by, NEW.country_id,
        'recurring', _next, NEW.frequency, NEW.target_value, NEW.target_unit,
        NEW.baseline_value, COALESCE(NEW.baseline_value, 0), 'assigned'
      ) RETURNING id INTO _new_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_advance_recurring_outcome ON public.outcome_briefs;
CREATE TRIGGER trg_advance_recurring_outcome
  AFTER UPDATE OF status ON public.outcome_briefs
  FOR EACH ROW EXECUTE FUNCTION public.advance_recurring_outcome();

-- ---------------------------------------------------------------------------
-- 6. AUTOMATED REMINDER ENGINE
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_recurring_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  _today date := CURRENT_DATE;
  _kind text;
  _log_date date;
  _log_id uuid;
  _title text;
  _body text;
  _recipient uuid;
  _recipients uuid[];
  _count integer := 0;
  _amount text;
  _scope_label text;
BEGIN
  -- Tasks: due tomorrow, due today, overdue (open tasks; recurring cycles
  -- appear as fresh task rows automatically when the prior cycle completes).
  FOR r IN
    SELECT t.*, p.full_name AS assignee_name
    FROM public.tasks t
    LEFT JOIN public.profiles p ON p.id = t.assigned_to
    WHERE t.deleted_at IS NULL
      AND t.due_date IS NOT NULL
      AND t.status NOT IN ('completed', 'reviewed', 'cancelled')
      AND (t.due_date = _today + 1 OR t.due_date <= _today)
  LOOP
    _kind := CASE WHEN r.due_date = _today + 1 THEN 'due_tomorrow'
                  WHEN r.due_date = _today THEN 'due_today'
                  ELSE 'overdue' END;
    SELECT array_agg(DISTINCT uid) INTO _recipients
    FROM (SELECT r.assigned_to AS uid UNION ALL SELECT r.created_by) x
    WHERE uid IS NOT NULL;

    INSERT INTO public.recurring_reminder_log (source_type, source_id, reminder_kind, reminder_date, recipient_ids)
    VALUES ('task', r.id, _kind, _today, COALESCE(_recipients, '{}'::uuid[]))
    ON CONFLICT (source_type, source_id, reminder_kind, reminder_date) DO NOTHING
    RETURNING id INTO _log_id;
    IF _log_id IS NULL THEN CONTINUE; END IF;

    _title := CASE _kind WHEN 'due_tomorrow' THEN 'Task due tomorrow: '
                         WHEN 'due_today' THEN 'Task due today: '
                         ELSE 'Task overdue: ' END || r.title;
    _body := 'Assigned to ' || COALESCE(r.assignee_name, 'staff member') || ' · due ' || r.due_date::text
      || CASE WHEN COALESCE(r.recurrence_frequency, 'none') <> 'none'
              THEN ' · recurring ' || r.recurrence_frequency || ' task' ELSE '' END
      || '. Open Tasks to complete or update it.';

    FOREACH _recipient IN ARRAY COALESCE(_recipients, '{}'::uuid[]) LOOP
      PERFORM public.push_notification(_recipient, 'task_' || _kind, _title, _body, 'tasks', r.id::text, false);
    END LOOP;
    _count := _count + 1;
  END LOOP;

  -- Outcomes: due tomorrow, due today, overdue (open outcome briefs, including
  -- recurring outcomes waiting for their next cycle).
  FOR r IN
    SELECT o.*, p.full_name AS assignee_name
    FROM public.outcome_briefs o
    LEFT JOIN public.profiles p ON p.id = o.assignee_id
    WHERE o.due_date IS NOT NULL
      AND o.status NOT IN ('achieved', 'not_achieved', 'cancelled')
      AND (o.due_date = _today + 1 OR o.due_date <= _today)
  LOOP
    _kind := CASE WHEN r.due_date = _today + 1 THEN 'due_tomorrow'
                  WHEN r.due_date = _today THEN 'due_today'
                  ELSE 'overdue' END;
    SELECT array_agg(DISTINCT uid) INTO _recipients
    FROM (SELECT r.assignee_id AS uid UNION ALL SELECT r.assigned_by) x
    WHERE uid IS NOT NULL;

    INSERT INTO public.recurring_reminder_log (source_type, source_id, reminder_kind, reminder_date, recipient_ids)
    VALUES ('outcome', r.id, _kind, _today, COALESCE(_recipients, '{}'::uuid[]))
    ON CONFLICT (source_type, source_id, reminder_kind, reminder_date) DO NOTHING
    RETURNING id INTO _log_id;
    IF _log_id IS NULL THEN CONTINUE; END IF;

    _title := CASE _kind WHEN 'due_tomorrow' THEN 'Outcome due tomorrow: '
                         WHEN 'due_today' THEN 'Outcome due today: '
                         ELSE 'Outcome overdue: ' END || r.title;
    _body := 'Assigned to ' || COALESCE(r.assignee_name, 'staff member') || ' · due ' || r.due_date::text
      || CASE WHEN r.outcome_type = 'recurring'
              THEN ' · recurring ' || COALESCE(r.frequency, 'rhythm') || ' outcome' ELSE '' END
      || '. Report progress or submit for verification in Outcome briefs.';

    FOREACH _recipient IN ARRAY COALESCE(_recipients, '{}'::uuid[]) LOOP
      PERFORM public.push_notification(_recipient, 'outcome_' || _kind, _title, _body, 'outcomes', r.id::text, false);
    END LOOP;
    _count := _count + 1;
  END LOOP;

  -- Targets: active employee/department/group targets (recurring period rhythm).
  FOR r IN
    SELECT t.*
    FROM public.employee_targets t
    WHERE t.status = 'active'
      AND (
        (t.period_start = _today AND t.period_end <> _today)
        OR t.period_end = _today + 3
        OR t.period_end <= _today
      )
  LOOP
    IF r.period_start = _today AND r.period_end <> _today THEN
      _kind := 'period_started';
      _log_date := _today;
    ELSIF r.period_end = _today + 3 THEN
      _kind := 'due_soon';
      _log_date := _today;
    ELSIF r.period_end = _today THEN
      _kind := 'due_today';
      _log_date := _today;
    ELSE
      _kind := 'period_overdue';
      _log_date := r.period_end;
    END IF;

    SELECT array_agg(DISTINCT uid) INTO _recipients
    FROM (
      SELECT CASE WHEN r.target_scope = 'employee' THEN r.user_id ELSE NULL END AS uid
      UNION ALL
      SELECT p.id FROM public.profiles p
       WHERE p.active = true
         AND ((r.target_scope = 'department' AND p.department = r.department)
              OR r.target_scope = 'group')
      UNION ALL
      SELECT r.created_by AS uid
    ) x
    WHERE uid IS NOT NULL;

    INSERT INTO public.recurring_reminder_log (source_type, source_id, reminder_kind, reminder_date, recipient_ids)
    VALUES ('target', r.id, _kind, _log_date, COALESCE(_recipients, '{}'::uuid[]))
    ON CONFLICT (source_type, source_id, reminder_kind, reminder_date) DO NOTHING
    RETURNING id INTO _log_id;
    IF _log_id IS NULL THEN CONTINUE; END IF;

    _scope_label := CASE r.target_scope
      WHEN 'employee' THEN 'individual'
      WHEN 'department' THEN COALESCE(r.department, 'department')
      ELSE 'group' END;
    _amount := CASE WHEN r.target_type = 'revenue'
      THEN 'KES ' || to_char(r.target_amount, 'FM999,999,990.00')
      ELSE r.target_amount::text || ' ' || COALESCE(r.unit, '') END;
    _title := CASE _kind
      WHEN 'period_started' THEN 'Target period started: '
      WHEN 'due_soon' THEN 'Target due in 3 days: '
      WHEN 'due_today' THEN 'Target due today: '
      ELSE 'Target period ended: ' END || r.title;
    _body := _scope_label || ' · ' || replace(r.target_type, '_', ' ') || ' target ' || _amount
      || ' · period ' || r.period_start::text || ' to ' || r.period_end::text
      || ' (' || r.period_type || ').';

    FOREACH _recipient IN ARRAY COALESCE(_recipients, '{}'::uuid[]) LOOP
      PERFORM public.push_notification(_recipient, 'target_reminder_' || _kind, _title, _body, 'targets', r.id::text, false);
    END LOOP;
    _count := _count + 1;
  END LOOP;

  RETURN _count;
END;
$$;

REVOKE ALL ON FUNCTION public.run_recurring_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_recurring_reminders() TO service_role;

-- Schedule every 15 minutes when pg_cron is available.
DO $$
BEGIN
  PERFORM cron.unschedule('murivest-recurring-reminders');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  PERFORM cron.schedule(
    'murivest-recurring-reminders',
    '*/15 * * * *',
    'SELECT public.run_recurring_reminders();'
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped (%). The notification-cron edge function runs run_recurring_reminders() on app open.', sqlerrm;
END $$;

COMMIT;
