-- ============================================================================
-- MURIVEST — ON-CREATE NOTIFICATIONS FOR EVERY WORK MODULE
--
-- Rule: every create (and key update) in a work module raises an in-app
-- notification (which also queues a device push via the 0011 trigger).
-- Work-critical/admin events ALSO queue an email. Coverage after this:
--   outcome briefs   — 20261212000006 (assigned/started/submitted/decided/
--                      progress + email). The 0011 duplicates are dropped
--                      below when the 0006 triggers are present.
--   tasks            — existing (assignee + MD, in-app + email).
--   inquiries        — existing (MD + assignee, in-app + email).
--   website inquiries received — NEW: website_notifications insert (the
--                      receive-website-events bridge) notifies MD /
--                      secretariat / operations / country managers
--                      in-app + email. Direct public-site submissions are
--                      covered in-app by the WebsiteActivityListener.
--   contacts         — NEW: create notifies MD / secretariat / operations
--                      (+ the assignee when set) in-app + push (no email —
--                      routine record creation).
--   investors        — no live table yet (portal placeholder pages); events
--                      are covered by WebsiteActivityListener when the
--                      portal table exists on the public-site database.
--   subscriptions    — public-site database table; covered by
--                      WebsiteActivityListener (created/updated), which
--                      raises in-app + push (+ email) for admin viewers.
-- Apply AFTER 20261212000012_course_cover_images.sql.
-- ============================================================================

-- ── 1. Drop the duplicate outcome triggers added in 0011 (keep 0006's) ─────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 't_outcome_brief_notify' AND NOT tgisinternal) THEN
    DROP TRIGGER IF EXISTS trg_outcome_briefs_notify_insert ON public.outcome_briefs;
    DROP TRIGGER IF EXISTS trg_outcome_briefs_notify_update ON public.outcome_briefs;
    DROP TRIGGER IF EXISTS trg_outcome_updates_notify ON public.outcome_updates;
    DROP FUNCTION IF EXISTS public.notify_outcome_brief_insert();
    DROP FUNCTION IF EXISTS public.notify_outcome_brief_update();
    DROP FUNCTION IF EXISTS public.notify_outcome_update_insert();
    DROP FUNCTION IF EXISTS public.notify_outcome_user(uuid, text, text, text, text);
  END IF;
END $$;

-- ── 2. Push deep-links for the new modules ──────────────────────────────────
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
    WHEN 'website_inquiries' THEN '/app/website-inquiries'
    WHEN 'contacts' THEN '/app/contacts'
    WHEN 'investors' THEN '/app/admin/investors'
    WHEN 'subscriptions' THEN '/app/website/subscriptions'
    ELSE '/app/notifications'
  END;

  INSERT INTO public.push_queue (recipient_id, notification_id, title, body, url, tag)
  VALUES (NEW.recipient_id, NEW.id, NEW.title, NEW.body, v_url, NEW.id::text);

  RETURN NEW;
END; $$;

-- ── 3. Website inquiry received (receive-website-events bridge rows) ───────
CREATE OR REPLACE FUNCTION public.notify_website_notification_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_title text := COALESCE(NULLIF(NEW.title, ''), 'New website inquiry received');
  v_body text := COALESCE(NEW.body, '');
  v_record text := CASE WHEN NEW.inquiry_id IS NOT NULL THEN NEW.inquiry_id::text ELSE NEW.id::text END;
BEGIN
  INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
  SELECT ur.user_id, 'website_inquiry', v_title, v_body, 'website_inquiries', v_record
    FROM public.user_roles ur
   WHERE ur.role IN ('managing_director', 'secretariat', 'operations_administrator', 'country_office_manager');

  PERFORM public.queue_email_notification(ur.user_id, 'website_inquiry', v_title, v_body, 'website_inquiries', v_record)
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
   WHERE ur.role IN ('managing_director', 'secretariat', 'operations_administrator', 'country_office_manager')
     AND p.email_notifications = true
     AND p.notify_inquiry = true;

  RETURN NEW;
END; $$;

DO $$
BEGIN
  IF to_regclass('public.website_notifications') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_website_notifications_notify ON public.website_notifications';
    EXECUTE 'CREATE TRIGGER trg_website_notifications_notify AFTER INSERT ON public.website_notifications
             FOR EACH ROW EXECUTE FUNCTION public.notify_website_notification_insert()';
  END IF;
END $$;

-- ── 4. Contact created → admin watchers (+ assignee when set), in-app/push ──
CREATE OR REPLACE FUNCTION public.notify_contact_created()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_body text := NEW.name || CASE WHEN NEW.organization IS NOT NULL THEN ' (' || NEW.organization || ')' ELSE '' END;
BEGIN
  INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
  SELECT ur.user_id, 'contact_created', 'New contact created', v_body, 'contacts', NEW.id::text
    FROM public.user_roles ur
   WHERE ur.role IN ('managing_director', 'secretariat', 'operations_administrator')
     AND ur.user_id <> COALESCE(NEW.created_by, v_actor);

  IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to <> COALESCE(NEW.created_by, v_actor) THEN
    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    VALUES (NEW.assigned_to, 'contact_assigned', 'Contact assigned to you', v_body, 'contacts', NEW.id::text);
  END IF;

  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_contacts_notify_insert ON public.contacts;
CREATE TRIGGER trg_contacts_notify_insert
  AFTER INSERT ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.notify_contact_created();
