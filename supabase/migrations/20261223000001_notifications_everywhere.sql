-- ============================================================================
-- MURIVEST — UNIVERSAL NOTIFICATIONS (EMAIL + IN-APP + DEVICE PUSH)
--
-- 1. Every row inserted into public.notifications now automatically queues
--    email to BOTH staff addresses (primary + secondary alias) and queues a
--    device push (existing notifications -> push_queue trigger).
-- 2. Email delivery is unconditional for staff accounts: the send-email
--    worker no longer skips staff emails when profiles.email_notifications is
--    false. In the UI the email opt-out is removed; no statement is shown.
-- 3. Adds staff/admin notifications for payments, payment claims, revenue
--    collections, commission approvals/reversals, deals, invoices, revenue
--    sources, compensation agreements/records, targets, performance reviews,
--    career progression, approval requests, staff profile changes and role
--    changes.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Central notification helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.push_notification(
  _recipient uuid,
  _type text,
  _title text,
  _body text,
  _module text,
  _record_id text DEFAULT NULL,
  _skip_actor boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _recipient IS NULL THEN
    RETURN;
  END IF;
  IF _skip_actor AND auth.uid() IS NOT NULL AND _recipient = auth.uid() THEN
    RETURN;
  END IF;
  INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
  VALUES (_recipient, _type, _title, NULLIF(_body, ''), _module, _record_id);
END;
$$;

REVOKE ALL ON FUNCTION public.push_notification(uuid, text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_roles(
  _roles text[],
  _type text,
  _title text,
  _body text,
  _module text,
  _record_id text DEFAULT NULL,
  _skip_actor boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _recipient uuid;
BEGIN
  FOR _recipient IN
    SELECT DISTINCT ur.user_id
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.role::text = ANY(_roles)
      AND p.active = true
  LOOP
    PERFORM public.push_notification(_recipient, _type, _title, _body, _module, _record_id, _skip_actor);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_roles(text[], text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_permissions(
  _permissions text[],
  _type text,
  _title text,
  _body text,
  _module text,
  _record_id text DEFAULT NULL,
  _skip_actor boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _recipient uuid;
BEGIN
  FOR _recipient IN
    SELECT DISTINCT ur.user_id
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role = ur.role
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE rp.permission = ANY(_permissions)
      AND p.active = true
  LOOP
    PERFORM public.push_notification(_recipient, _type, _title, _body, _module, _record_id, _skip_actor);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_permissions(text[], text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Every notification queues email (deduped against existing explicit calls)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.queue_email_to_staff_both(
  _staff_id uuid,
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
DECLARE
  _profile record;
  _recipients text[];
  _email text;
BEGIN
  -- Deduplicate within the same transaction: the notifications trigger queues
  -- the email first, so explicit queue_email_notification() calls from older
  -- trigger functions become no-ops instead of sending a second copy.
  IF EXISTS (
    SELECT 1 FROM public.email_queue eq
    WHERE eq.recipient_id = _staff_id
      AND eq.type = _type
      AND eq.title = _title
      AND COALESCE(eq.module, '') = COALESCE(_module, '')
      AND COALESCE(eq.record_id, '') = COALESCE(_record_id, '')
      AND eq.created_at = now()
  ) THEN
    RETURN;
  END IF;

  SELECT p.id, p.email, p.secondary_email, p.full_name
  INTO _profile
  FROM public.profiles p
  WHERE p.id = _staff_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT lower(btrim(address))
    FROM (
      SELECT NULLIF(btrim(_profile.email), '') AS address
      UNION ALL
      SELECT a.alias_email FROM public.staff_login_aliases a WHERE a.user_id = _staff_id
      UNION ALL
      SELECT NULLIF(btrim(_profile.secondary_email), '') AS address
    ) addresses
    WHERE address IS NOT NULL
  ) INTO _recipients;

  FOREACH _email IN ARRAY _recipients LOOP
    INSERT INTO public.email_queue (
      recipient_id, recipient_email, recipient_name, recipient_kind,
      type, title, body, module, record_id
    ) VALUES (
      _staff_id, _email, _profile.full_name, 'staff_account',
      _type, _title, _body, _module, _record_id
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.queue_email_for_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.recipient_id IS NOT NULL THEN
    PERFORM public.queue_email_to_staff_both(
      NEW.recipient_id,
      NEW.type,
      NEW.title,
      COALESCE(NEW.body, ''),
      COALESCE(NEW.module, 'notifications'),
      NEW.record_id
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.queue_email_for_notification() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notifications_email_queue ON public.notifications;
CREATE TRIGGER trg_notifications_email_queue
  AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.queue_email_for_notification();

-- Push deep links for the new modules
CREATE OR REPLACE FUNCTION public.queue_push_for_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    WHEN 'commission' THEN '/app/my-performance/commission'
    WHEN 'collections' THEN '/app/admin/revenue-collections'
    WHEN 'revenue' THEN '/app/admin/performance'
    WHEN 'attribution' THEN '/app/admin/revenue-attribution'
    WHEN 'deals' THEN '/app/admin/deals'
    WHEN 'compensation' THEN '/app/my-performance/statements'
    WHEN 'payroll' THEN '/app/my-performance/statements'
    WHEN 'targets' THEN '/app/my-performance/targets'
    WHEN 'performance' THEN '/app/my-performance'
    WHEN 'career' THEN '/app/my-performance/career'
    WHEN 'wallet' THEN '/app/wallet'
    WHEN 'work_log' THEN '/app/work-log'
    WHEN 'users' THEN '/app/users'
    WHEN 'approvals' THEN '/app/admin/revenue-audit'
    WHEN 'audit' THEN '/app/audit-log'
    WHEN 'settings' THEN '/app/settings'
    WHEN 'revenue_settings' THEN '/app/admin/revenue-settings'
    ELSE '/app/notifications'
  END;

  INSERT INTO public.push_queue (recipient_id, notification_id, title, body, url, tag)
  VALUES (NEW.recipient_id, NEW.id, NEW.title, NEW.body, v_url, NEW.id::text);
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Payments, payment claims, commissions, revenue collections
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_commission_payment_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deal_ref text;
  v_staff text;
  v_amount text;
  v_body text;
BEGIN
  SELECT d.deal_ref INTO v_deal_ref
  FROM public.commission_ledger l
  LEFT JOIN public.deals d ON d.id = l.deal_id
  WHERE l.id = NEW.commission_ledger_id;
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = NEW.user_id;
  v_amount := 'KES ' || to_char(NEW.amount, 'FM999,999,990.00');

  IF TG_OP = 'INSERT' THEN
    v_body := 'Commission payment of ' || v_amount || ' via ' || replace(NEW.payment_method, '_', ' ')
      || COALESCE(' · Reference: ' || NEW.payment_reference, '')
      || COALESCE(' · Deal: ' || v_deal_ref, '') || ' has been recorded.';
    PERFORM public.push_notification(NEW.user_id, 'commission_payment_recorded', 'Commission payment recorded', v_body, 'commission', NEW.id::text, false);
    PERFORM public.notify_roles(ARRAY['managing_director','operations_administrator'], 'commission_payment_recorded',
      'Commission payment recorded', v_staff || ' — ' || v_body, 'commission', NEW.id::text, true);
  ELSIF NEW.status = 'reversed' AND OLD.status IS DISTINCT FROM 'reversed' THEN
    v_body := 'Commission payment of ' || v_amount || ' was reversed'
      || COALESCE(' · Deal: ' || v_deal_ref, '') || COALESCE(' · ' || NEW.notes, '') || '.';
    PERFORM public.push_notification(NEW.user_id, 'commission_payment_reversed', 'Commission payment reversed', v_body, 'commission', NEW.id::text, false);
    PERFORM public.notify_roles(ARRAY['managing_director','operations_administrator'], 'commission_payment_reversed',
      'Commission payment reversed', v_staff || ' — ' || v_body, 'commission', NEW.id::text, true);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_commission_payment ON public.commission_payments;
CREATE TRIGGER trg_notify_commission_payment
  AFTER INSERT OR UPDATE OF status ON public.commission_payments
  FOR EACH ROW EXECUTE FUNCTION public.notify_commission_payment_change();

CREATE OR REPLACE FUNCTION public.notify_work_log_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff text;
  v_amount text;
  v_body text;
BEGIN
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = NEW.staff_id;
  v_amount := 'KES ' || to_char(NEW.amount_kes, 'FM999,999,990.00');
  v_body := v_staff || ' submitted a work-log payment claim of ' || v_amount
    || COALESCE(' for ' || NEW.property_type, '') || ' on ' || NEW.entry_date || '.';
  PERFORM public.push_notification(NEW.staff_id, 'work_log_claim_submitted', 'Work-log payment claim submitted', v_body, 'wallet', NEW.id::text, false);
  PERFORM public.notify_roles(ARRAY['managing_director','operations_administrator'], 'work_log_claim_submitted',
    'Work-log payment claim submitted', v_body, 'wallet', NEW.id::text, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_work_log_claim ON public.work_log_entries;
CREATE TRIGGER trg_notify_work_log_claim
  AFTER INSERT ON public.work_log_entries
  FOR EACH ROW EXECUTE FUNCTION public.notify_work_log_claim();

CREATE OR REPLACE FUNCTION public.notify_commission_ledger_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deal_ref text;
  v_deal_title text;
  v_staff text;
  v_amount text;
  v_body text;
  v_title text;
BEGIN
  SELECT d.deal_ref, d.title INTO v_deal_ref, v_deal_title
  FROM public.deals d WHERE d.id = NEW.deal_id;
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = NEW.user_id;
  v_amount := 'KES ' || to_char(abs(NEW.reporting_commission_amount_kes), 'FM999,999,990.00');

  IF TG_OP = 'INSERT' THEN
    IF NEW.reporting_commission_amount_kes < 0 THEN
      v_body := 'A reversal/adjustment of ' || v_amount || ' was recorded for ' || v_staff
        || ' on deal ' || COALESCE(v_deal_ref, '') || ' (' || COALESCE(v_deal_title, '') || ').';
      PERFORM public.push_notification(NEW.user_id, 'commission_reversal_recorded', 'Commission reversal recorded', v_body, 'commission', NEW.id::text, false);
      PERFORM public.notify_permissions(ARRAY['commission.approve','commission.manage'], 'commission_reversal_recorded',
        'Commission reversal recorded', v_body, 'commission', NEW.id::text, true);
    ELSE
      v_body := 'Commission of ' || v_amount || ' at ' || to_char(NEW.commission_rate * 100, 'FM990.00') || '% on attributed revenue of KES '
        || to_char(NEW.reporting_attributed_revenue_kes, 'FM999,999,990.00') || ' from deal ' || COALESCE(v_deal_ref, '')
        || ' is eligible and awaiting approval (agreement ' || NEW.agreement_version || ').';
      PERFORM public.push_notification(NEW.user_id, 'commission_eligible', 'Commission calculated and pending approval', v_body, 'commission', NEW.id::text, false);
      PERFORM public.notify_permissions(ARRAY['commission.approve','commission.review','commission.manage'], 'commission_approval_required',
        'Commission awaiting approval', v_staff || ' — ' || v_body, 'commission', NEW.id::text, true);
    END IF;
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('approved', 'rejected', 'reversed', 'disputed') THEN
      v_title := CASE NEW.status
        WHEN 'approved' THEN 'Commission approved'
        WHEN 'rejected' THEN 'Commission rejected'
        WHEN 'reversed' THEN 'Commission reversed'
        ELSE 'Commission disputed'
      END;
      v_body := 'Commission entry of ' || v_amount || ' on deal ' || COALESCE(v_deal_ref, '')
        || ' is now ' || replace(NEW.status, '_', ' ') || ' (agreement ' || NEW.agreement_version || ').';
      PERFORM public.push_notification(NEW.user_id, 'commission_' || NEW.status, v_title, v_body, 'commission', NEW.id::text, false);
      PERFORM public.notify_permissions(ARRAY['commission.approve','commission.review','commission.manage'], 'commission_' || NEW.status,
        v_title, v_staff || ' — ' || v_body, 'commission', NEW.id::text, true);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_commission_ledger ON public.commission_ledger;
CREATE TRIGGER trg_notify_commission_ledger
  AFTER INSERT OR UPDATE OF status ON public.commission_ledger
  FOR EACH ROW EXECUTE FUNCTION public.notify_commission_ledger_change();

CREATE OR REPLACE FUNCTION public.notify_revenue_collection_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deal record;
  v_creator text;
  v_amount text;
  v_body text;
  v_recipient uuid;
  v_status_title text;
BEGIN
  SELECT id, deal_ref, title, originator_id, deal_lead, deal_owner INTO v_deal FROM public.deals WHERE id = NEW.deal_id;
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_creator FROM public.profiles WHERE id = NEW.created_by;
  v_amount := NEW.currency || ' ' || to_char(NEW.amount, 'FM999,999,990.00') || ' (' || NEW.entry_type || ')';

  IF TG_OP = 'INSERT' THEN
    v_body := 'Payment of ' || v_amount || ' via ' || replace(NEW.payment_method, '_', ' ')
      || COALESCE(' · Reference: ' || NEW.payment_reference, '')
      || ' for deal ' || COALESCE(v_deal.deal_ref, '') || ' (' || COALESCE(v_deal.title, '') || ') was recorded by '
      || COALESCE(v_creator, 'staff') || ' and is awaiting verification.';
    PERFORM public.notify_permissions(ARRAY['revenue.verify','revenue.manage'], 'revenue_collection_claimed',
      'Payment recorded — awaiting verification', v_body, 'collections', NEW.id::text, false);
    IF NEW.created_by IS NOT NULL AND NEW.created_by <> ALL(ARRAY(SELECT ur.user_id FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role = ur.role WHERE rp.permission IN ('revenue.verify','revenue.manage'))) THEN
      PERFORM public.push_notification(NEW.created_by, 'revenue_collection_submitted', 'Payment record submitted', v_body, 'collections', NEW.id::text, false);
    END IF;
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('verified', 'disputed', 'reversed') THEN
      v_status_title := CASE NEW.status WHEN 'verified' THEN 'Payment verified' WHEN 'disputed' THEN 'Payment disputed' ELSE 'Payment reversed' END;
      v_body := 'Payment of ' || v_amount || ' for deal ' || COALESCE(v_deal.deal_ref, '') || ' is now ' || replace(NEW.status, '_', ' ') || '.';
      FOR v_recipient IN
        SELECT DISTINCT uid FROM (
          SELECT NEW.created_by AS uid
          UNION ALL SELECT v_deal.originator_id
          UNION ALL SELECT v_deal.deal_lead
          UNION ALL SELECT v_deal.deal_owner
          UNION ALL SELECT da.user_id FROM public.deal_attributions da WHERE da.deal_id = NEW.deal_id
        ) recipients WHERE uid IS NOT NULL
      LOOP
        PERFORM public.push_notification(v_recipient, 'revenue_collection_' || NEW.status, v_status_title, v_body, 'collections', NEW.id::text, false);
      END LOOP;
      PERFORM public.notify_permissions(ARRAY['revenue.verify','revenue.manage'], 'revenue_collection_' || NEW.status,
        v_status_title, v_body, 'collections', NEW.id::text, true);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_revenue_collection ON public.revenue_collections;
CREATE TRIGGER trg_notify_revenue_collection
  AFTER INSERT OR UPDATE OF status ON public.revenue_collections
  FOR EACH ROW EXECUTE FUNCTION public.notify_revenue_collection_change();

-- ---------------------------------------------------------------------------
-- 4. Compensation, agreements, targets, performance & career
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_compensation_record_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff text;
  v_amount text;
  v_body text;
  v_title text;
  v_type text;
BEGIN
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = NEW.user_id;
  v_amount := NEW.currency || ' ' || to_char(NEW.amount, 'FM999,999,990.00');

  IF TG_OP = 'INSERT' THEN
    v_body := v_staff || ' — ' || replace(NEW.category, '_', ' ') || ': ' || NEW.title || ' (' || v_amount
      || ') for ' || COALESCE(NEW.period_start::text, 'the period') || COALESCE(' to ' || NEW.period_end::text, '') || '.';
    PERFORM public.push_notification(NEW.user_id, 'compensation_record_added', 'Compensation record added', v_body, 'compensation', NEW.id::text, false);
    PERFORM public.notify_permissions(ARRAY['compensation.manage'], 'compensation_record_added', 'Compensation record added', v_body, 'compensation', NEW.id::text, true);
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    v_type := CASE NEW.status WHEN 'paid' THEN 'compensation_payment_recorded' WHEN 'approved' THEN 'compensation_record_approved' WHEN 'rejected' THEN 'compensation_record_rejected' ELSE 'compensation_record_updated' END;
    v_title := CASE NEW.status WHEN 'paid' THEN 'Compensation payment recorded' WHEN 'approved' THEN 'Compensation record approved' WHEN 'rejected' THEN 'Compensation record rejected' ELSE 'Compensation record updated' END;
    v_body := v_staff || ' — ' || NEW.title || ' (' || v_amount || ') is now ' || NEW.status
      || COALESCE(' · Reference: ' || NEW.payment_reference, '') || '.';
    PERFORM public.push_notification(NEW.user_id, v_type, v_title, v_body, 'compensation', NEW.id::text, false);
    PERFORM public.notify_permissions(ARRAY['compensation.manage'], v_type, v_title, v_body, 'compensation', NEW.id::text, true);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_compensation_record ON public.compensation_records;
CREATE TRIGGER trg_notify_compensation_record
  AFTER INSERT OR UPDATE OF status ON public.compensation_records
  FOR EACH ROW EXECUTE FUNCTION public.notify_compensation_record_change();

CREATE OR REPLACE FUNCTION public.notify_employee_compensation_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff text;
  v_level text;
  v_fixed text;
  v_body text;
  v_type text;
  v_title text;
BEGIN
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = NEW.user_id;
  SELECT name INTO v_level FROM public.career_levels WHERE id = NEW.career_level_id;
  v_fixed := CASE WHEN NEW.fixed_salary IS NULL THEN 'no fixed salary'
    ELSE 'fixed salary KES ' || to_char(NEW.fixed_salary, 'FM999,999,990.00') END;

  IF TG_OP = 'INSERT' THEN
    v_body := 'Compensation agreement ' || NEW.agreement_version || ' for ' || v_staff || ' (' || COALESCE(v_level, 'grade not set')
      || ', ' || replace(NEW.employment_classification, '_', ' ') || ', ' || v_fixed || ', commission '
      || to_char(NEW.commission_rate * 100, 'FM990.00') || '%) was created with status ' || replace(NEW.approval_status, '_', ' ') || '.';
    PERFORM public.push_notification(NEW.user_id, 'compensation_agreement_submitted', 'Compensation agreement version created', v_body, 'compensation', NEW.id::text, false);
    PERFORM public.notify_permissions(ARRAY['compensation.manage'], 'compensation_agreement_submitted', 'Compensation agreement awaiting approval', v_body, 'compensation', NEW.id::text, false);
  ELSIF TG_OP = 'UPDATE' AND NEW.approval_status IS DISTINCT FROM OLD.approval_status THEN
    v_type := CASE NEW.approval_status WHEN 'approved' THEN 'compensation_agreement_approved' WHEN 'rejected' THEN 'compensation_agreement_rejected' ELSE 'compensation_agreement_updated' END;
    v_title := CASE NEW.approval_status WHEN 'approved' THEN 'Compensation agreement approved' WHEN 'rejected' THEN 'Compensation agreement rejected' ELSE 'Compensation agreement updated' END;
    v_body := 'Agreement ' || NEW.agreement_version || ' for ' || v_staff || ' is now ' || replace(NEW.approval_status, '_', ' ')
      || ' — ' || COALESCE(v_level, 'grade not set') || ', ' || v_fixed || ', commission '
      || to_char(NEW.commission_rate * 100, 'FM990.00') || '%, effective ' || NEW.effective_from::text || '.';
    PERFORM public.push_notification(NEW.user_id, v_type, v_title, v_body, 'compensation', NEW.id::text, false);
    PERFORM public.notify_permissions(ARRAY['compensation.manage'], v_type, v_title, v_body, 'compensation', NEW.id::text, true);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_employee_compensation ON public.employee_compensation;
CREATE TRIGGER trg_notify_employee_compensation
  AFTER INSERT OR UPDATE OF approval_status ON public.employee_compensation
  FOR EACH ROW EXECUTE FUNCTION public.notify_employee_compensation_change();

CREATE OR REPLACE FUNCTION public.notify_employee_target_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient uuid;
  v_body text;
  v_title text;
  v_type text;
BEGIN
  IF TG_OP = 'UPDATE' AND
     NEW.title IS NOT DISTINCT FROM OLD.title AND
     NEW.target_amount IS NOT DISTINCT FROM OLD.target_amount AND
     NEW.period_start IS NOT DISTINCT FROM OLD.period_start AND
     NEW.period_end IS NOT DISTINCT FROM OLD.period_end AND
     NEW.status IS NOT DISTINCT FROM OLD.status AND
     NEW.target_type IS NOT DISTINCT FROM OLD.target_type THEN
    RETURN NEW;
  END IF;

  v_title := CASE WHEN TG_OP = 'INSERT' THEN 'Target assigned' ELSE 'Target updated' END;
  v_type := CASE WHEN TG_OP = 'INSERT' THEN 'target_assigned' ELSE 'target_updated' END;
  v_body := NEW.title || ' — ' || replace(NEW.target_type, '_', ' ') || ' target '
    || CASE WHEN NEW.target_type = 'revenue' THEN 'KES ' || to_char(NEW.target_amount, 'FM999,999,990.00')
            ELSE NEW.target_amount::text || ' ' || NEW.unit END
    || ' for ' || NEW.period_start::text || ' to ' || NEW.period_end::text || ' (' || replace(NEW.period_type, '_', ' ') || ').';

  IF NEW.target_scope = 'employee' AND NEW.user_id IS NOT NULL THEN
    PERFORM public.push_notification(NEW.user_id, v_type, v_title, v_body, 'targets', NEW.id::text, false);
  ELSIF NEW.target_scope = 'department' AND NEW.department IS NOT NULL THEN
    FOR v_recipient IN SELECT p.id FROM public.profiles p WHERE p.active = true AND p.department = NEW.department LOOP
      PERFORM public.push_notification(v_recipient, v_type, v_title, v_body, 'targets', NEW.id::text, false);
    END LOOP;
  ELSIF NEW.target_scope = 'group' THEN
    FOR v_recipient IN SELECT p.id FROM public.profiles p WHERE p.active = true LOOP
      PERFORM public.push_notification(v_recipient, v_type, 'Group target ' || CASE WHEN TG_OP = 'INSERT' THEN 'set' ELSE 'updated' END, v_body, 'targets', NEW.id::text, false);
    END LOOP;
  END IF;

  PERFORM public.notify_permissions(ARRAY['targets.manage'], v_type, v_title, v_body, 'targets', NEW.id::text, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_employee_target ON public.employee_targets;
CREATE TRIGGER trg_notify_employee_target
  AFTER INSERT OR UPDATE ON public.employee_targets
  FOR EACH ROW EXECUTE FUNCTION public.notify_employee_target_change();

CREATE OR REPLACE FUNCTION public.notify_performance_review_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff text;
  v_body text;
  v_type text;
  v_title text;
BEGIN
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = NEW.user_id;
  v_body := 'Performance review ' || COALESCE(NEW.review_period, '') || ' for ' || v_staff || ': total score '
    || to_char(NEW.total_score, 'FM990.00') || '% (' || replace(NEW.status, '_', ' ') || ').';
  IF TG_OP = 'INSERT' THEN
    v_type := 'performance_review_recorded';
    v_title := 'Performance review recorded';
  ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.total_score IS DISTINCT FROM OLD.total_score THEN
    v_type := 'performance_review_' || NEW.status;
    v_title := CASE WHEN NEW.status = 'completed' THEN 'Performance review completed' ELSE 'Performance review updated' END;
  ELSE
    RETURN NEW;
  END IF;
  PERFORM public.push_notification(NEW.user_id, v_type, v_title, v_body, 'performance', NEW.id::text, false);
  PERFORM public.notify_permissions(ARRAY['performance.review','performance.view_all'], v_type, v_title, v_body, 'performance', NEW.id::text, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_performance_review ON public.performance_reviews;
CREATE TRIGGER trg_notify_performance_review
  AFTER INSERT OR UPDATE ON public.performance_reviews
  FOR EACH ROW EXECUTE FUNCTION public.notify_performance_review_change();

CREATE OR REPLACE FUNCTION public.notify_career_progression_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff text;
  v_current text;
  v_next text;
  v_body text;
  v_type text;
  v_title text;
BEGIN
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = NEW.user_id;
  SELECT name INTO v_current FROM public.career_levels WHERE id = NEW.current_career_level_id;
  SELECT name INTO v_next FROM public.career_levels WHERE id = NEW.recommended_career_level_id;

  IF TG_OP = 'INSERT' THEN
    v_body := 'Promotion review for ' || v_staff || ' — ' || COALESCE(v_current, 'current grade') || ' to ' || COALESCE(v_next, 'recommended grade')
      || COALESCE(' · review period ' || NEW.review_period, '') || ' · effective ' || COALESCE(NEW.effective_date::text, 'pending') || '.';
    PERFORM public.push_notification(NEW.user_id, 'career_review_submitted', 'Career progression review recorded', v_body, 'career', NEW.id::text, false);
    PERFORM public.notify_permissions(ARRAY['career.manage','compensation.manage'], 'promotion_review_submitted',
      'Promotion review submitted', v_body, 'career', NEW.id::text, true);
  ELSIF TG_OP = 'UPDATE' AND (NEW.md_approval_status IS DISTINCT FROM OLD.md_approval_status OR NEW.status IS DISTINCT FROM OLD.status) THEN
    v_type := CASE WHEN NEW.md_approval_status = 'approved' THEN 'promotion_approved' WHEN NEW.md_approval_status = 'rejected' THEN 'promotion_rejected' ELSE 'career_review_updated' END;
    v_title := CASE WHEN NEW.md_approval_status = 'approved' THEN 'Promotion approved' WHEN NEW.md_approval_status = 'rejected' THEN 'Promotion not approved' ELSE 'Career review updated' END;
    v_body := 'Promotion review for ' || v_staff || ' (' || COALESCE(v_current, 'current grade') || ' to ' || COALESCE(v_next, 'recommended grade')
      || ') is now ' || replace(NEW.md_approval_status, '_', ' ') || COALESCE(' · effective ' || NEW.effective_date::text, '') || '.';
    PERFORM public.push_notification(NEW.user_id, v_type, v_title, v_body, 'career', NEW.id::text, false);
    PERFORM public.notify_permissions(ARRAY['career.manage','compensation.manage'], v_type, v_title, v_body, 'career', NEW.id::text, true);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_career_progression ON public.career_progressions;
CREATE TRIGGER trg_notify_career_progression
  AFTER INSERT OR UPDATE ON public.career_progressions
  FOR EACH ROW EXECUTE FUNCTION public.notify_career_progression_change();

-- ---------------------------------------------------------------------------
-- 5. Deals, invoices, revenue settings, approvals
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_deal_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient uuid;
  v_body text;
  v_title text;
  v_type text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_body := 'Deal ' || NEW.deal_ref || ' — ' || NEW.title || ' (' || replace(NEW.revenue_source, '_', ' ')
      || ', agreed fee KES ' || to_char(NEW.agreed_company_fee, 'FM999,999,990.00') || ') was created by '
      || COALESCE((SELECT COALESCE(full_name, email, 'staff') FROM public.profiles WHERE id = NEW.created_by), 'staff') || '.';
    PERFORM public.notify_roles(ARRAY['managing_director','operations_administrator'], 'deal_created',
      'New deal created', v_body, 'deals', NEW.id::text, true);
    FOR v_recipient IN
      SELECT DISTINCT uid FROM (SELECT NEW.originator_id AS uid UNION ALL SELECT NEW.deal_lead UNION ALL SELECT NEW.deal_owner) x WHERE uid IS NOT NULL
    LOOP
      PERFORM public.push_notification(v_recipient, 'deal_created', 'Deal created', v_body, 'deals', NEW.id::text, false);
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.attribution_status IS DISTINCT FROM OLD.attribution_status THEN
    IF NEW.attribution_status = 'submitted' THEN
      v_body := 'Attribution schedule for deal ' || NEW.deal_ref || ' — ' || NEW.title || ' was submitted for approval by '
        || COALESCE((SELECT COALESCE(full_name, email, 'staff') FROM public.profiles WHERE id = auth.uid()), 'staff') || '.';
      PERFORM public.notify_permissions(ARRAY['attribution.approve','attribution.manage'], 'attribution_submitted',
        'Attribution schedule submitted', v_body, 'attribution', NEW.id::text, false);
    ELSIF NEW.attribution_status IN ('approved','rejected') THEN
      v_type := CASE WHEN NEW.attribution_status = 'approved' THEN 'attribution_approved' ELSE 'attribution_rejected' END;
      v_title := CASE WHEN NEW.attribution_status = 'approved' THEN 'Attribution approved' ELSE 'Attribution returned for amendment' END;
      v_body := 'Attribution for deal ' || NEW.deal_ref || ' — ' || NEW.title || ' is now ' || replace(NEW.attribution_status, '_', ' ') || '.';
      FOR v_recipient IN
        SELECT DISTINCT uid FROM (
          SELECT NEW.originator_id AS uid UNION ALL SELECT NEW.deal_lead UNION ALL SELECT NEW.deal_owner
          UNION ALL SELECT da.user_id FROM public.deal_attributions da WHERE da.deal_id = NEW.id
        ) x WHERE uid IS NOT NULL
      LOOP
        PERFORM public.push_notification(v_recipient, v_type, v_title, v_body, 'attribution', NEW.id::text, false);
      END LOOP;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.stage IS DISTINCT FROM OLD.stage THEN
    v_body := 'Deal ' || NEW.deal_ref || ' — ' || NEW.title || ' moved from ' || replace(OLD.stage, '_', ' ')
      || ' to ' || replace(NEW.stage, '_', ' ') || '.';
    FOR v_recipient IN
      SELECT DISTINCT uid FROM (
        SELECT NEW.originator_id AS uid UNION ALL SELECT NEW.deal_lead UNION ALL SELECT NEW.deal_owner
        UNION ALL SELECT da.user_id FROM public.deal_attributions da WHERE da.deal_id = NEW.id
      ) x WHERE uid IS NOT NULL
    LOOP
      PERFORM public.push_notification(v_recipient, 'deal_stage_changed', 'Deal status updated: ' || replace(NEW.stage, '_', ' '), v_body, 'deals', NEW.id::text, false);
    END LOOP;
    PERFORM public.notify_roles(ARRAY['managing_director','operations_administrator'], 'deal_stage_changed',
      'Deal status updated', v_body, 'deals', NEW.id::text, true);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_deal_change ON public.deals;
CREATE TRIGGER trg_notify_deal_change
  AFTER INSERT OR UPDATE OF attribution_status, stage ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.notify_deal_change();

CREATE OR REPLACE FUNCTION public.notify_revenue_invoice_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deal record;
  v_recipient uuid;
  v_body text;
BEGIN
  SELECT deal_ref, title, originator_id, deal_lead, deal_owner INTO v_deal FROM public.deals WHERE id = NEW.deal_id;
  v_body := 'Invoice ' || NEW.invoice_number || ' for deal ' || COALESCE(v_deal.deal_ref, '') || ' (' || COALESCE(v_deal.title, '')
    || ') issued: ' || NEW.currency || ' ' || to_char(NEW.amount, 'FM999,999,990.00')
    || ' (reporting KES ' || to_char(NEW.reporting_amount_kes, 'FM999,999,990.00') || '), due '
    || COALESCE(NEW.due_date::text, 'on receipt') || '.';
  FOR v_recipient IN
    SELECT DISTINCT uid FROM (
      SELECT v_deal.originator_id AS uid UNION ALL SELECT v_deal.deal_lead UNION ALL SELECT v_deal.deal_owner
      UNION ALL SELECT da.user_id FROM public.deal_attributions da WHERE da.deal_id = NEW.deal_id
    ) x WHERE uid IS NOT NULL
  LOOP
    PERFORM public.push_notification(v_recipient, 'invoice_issued', 'Invoice issued', v_body, 'revenue', NEW.id::text, false);
  END LOOP;
  PERFORM public.notify_permissions(ARRAY['revenue.manage','revenue.verify'], 'invoice_issued', 'Invoice issued', v_body, 'revenue', NEW.id::text, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_revenue_invoice_insert ON public.revenue_invoices;
CREATE TRIGGER trg_notify_revenue_invoice_insert
  AFTER INSERT ON public.revenue_invoices
  FOR EACH ROW EXECUTE FUNCTION public.notify_revenue_invoice_insert();

CREATE OR REPLACE FUNCTION public.notify_revenue_source_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_body text;
BEGIN
  v_body := 'Revenue source "' || NEW.name || '" (' || NEW.code || ') is now ' || CASE WHEN NEW.active THEN 'active' ELSE 'inactive' END
    || ' — method ' || replace(NEW.fee_calculation_method, '_', ' ') || ', default rate ' || to_char(NEW.default_rate * 100, 'FM990.00')
    || '%, default fixed fee KES ' || to_char(NEW.default_fixed_fee, 'FM999,999,990.00')
    || ', commission eligible ' || CASE WHEN NEW.commission_eligible THEN 'yes' ELSE 'no' END || '.';
  PERFORM public.notify_permissions(ARRAY['revenue.manage','commission.manage'], 'revenue_source_updated',
    'Revenue source updated', v_body, 'revenue_settings', NEW.id::text, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_revenue_source_change ON public.revenue_sources;
CREATE TRIGGER trg_notify_revenue_source_change
  AFTER INSERT OR UPDATE ON public.revenue_sources
  FOR EACH ROW EXECUTE FUNCTION public.notify_revenue_source_change();

CREATE OR REPLACE FUNCTION public.notify_approval_request_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_permissions text[];
  v_body text;
  v_requester text;
BEGIN
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_requester FROM public.profiles WHERE id = NEW.requested_by;
  IF TG_OP = 'INSERT' THEN
    v_permissions := CASE
      WHEN NEW.request_type LIKE 'attribution%' THEN ARRAY['attribution.approve','attribution.manage']
      WHEN NEW.request_type LIKE 'commission%' THEN ARRAY['commission.approve','commission.review','commission.manage']
      WHEN NEW.request_type = 'compensation_change' THEN ARRAY['compensation.manage']
      WHEN NEW.request_type = 'target_change' THEN ARRAY['targets.manage']
      WHEN NEW.request_type = 'promotion' THEN ARRAY['career.manage','compensation.manage']
      WHEN NEW.request_type IN ('revenue_verification','refund','reversal') THEN ARRAY['revenue.verify','revenue.manage']
      ELSE ARRAY['revenue.manage','revenue.audit']
    END;
    v_body := COALESCE(v_requester, 'A staff member') || ' submitted a ' || replace(NEW.request_type, '_', ' ') || ' request: ' || NEW.title || '.';
    PERFORM public.notify_permissions(v_permissions, 'approval_requested', 'Approval requested', v_body, 'approvals', NEW.id::text, false);
    PERFORM public.push_notification(NEW.requested_by, 'approval_request_submitted', 'Approval request submitted', v_body, 'approvals', NEW.id::text, false);
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    v_body := 'Your request "' || NEW.title || '" is now ' || replace(NEW.status, '_', ' ')
      || COALESCE(' · Note: ' || NEW.decision_note, '') || '.';
    PERFORM public.push_notification(NEW.requested_by, 'approval_request_' || NEW.status, 'Approval request ' || replace(NEW.status, '_', ' '), v_body, 'approvals', NEW.id::text, false);
    PERFORM public.notify_permissions(ARRAY['revenue.audit','attribution.approve','commission.approve','compensation.manage'], 'approval_request_' || NEW.status,
      'Approval request ' || replace(NEW.status, '_', ' '), v_body, 'approvals', NEW.id::text, true);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_approval_request ON public.approval_requests;
CREATE TRIGGER trg_notify_approval_request
  AFTER INSERT OR UPDATE OF status ON public.approval_requests
  FOR EACH ROW EXECUTE FUNCTION public.notify_approval_request_change();

-- ---------------------------------------------------------------------------
-- 6. Staff accounts / profiles / roles
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_changes text[] := ARRAY[]::text[];
  v_body text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_body := 'New staff account created: ' || COALESCE(NEW.full_name, NEW.email, 'Unnamed') || ' (' || COALESCE(NEW.email, '') || ').';
    PERFORM public.push_notification(NEW.id, 'staff_account_created', 'Welcome to Murivest Operations', 'Your staff account has been created. Complete your onboarding and training to unlock access.', 'users', NEW.id::text, false);
    PERFORM public.notify_roles(ARRAY['managing_director','operations_administrator'], 'staff_account_created', 'New staff account created', v_body, 'users', NEW.id::text, true);
    RETURN NEW;
  END IF;

  IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN v_changes := array_append(v_changes, 'full name'); END IF;
  IF NEW.email IS DISTINCT FROM OLD.email THEN v_changes := array_append(v_changes, 'email'); END IF;
  IF NEW.secondary_email IS DISTINCT FROM OLD.secondary_email THEN v_changes := array_append(v_changes, 'secondary email'); END IF;
  IF NEW.job_title IS DISTINCT FROM OLD.job_title THEN v_changes := array_append(v_changes, 'job title'); END IF;
  IF NEW.phone IS DISTINCT FROM OLD.phone THEN v_changes := array_append(v_changes, 'phone'); END IF;
  IF NEW.department IS DISTINCT FROM OLD.department THEN v_changes := array_append(v_changes, 'department'); END IF;
  IF NEW.employee_number IS DISTINCT FROM OLD.employee_number THEN v_changes := array_append(v_changes, 'employee number'); END IF;
  IF NEW.employment_start_date IS DISTINCT FROM OLD.employment_start_date THEN v_changes := array_append(v_changes, 'employment start date'); END IF;
  IF NEW.active IS DISTINCT FROM OLD.active THEN v_changes := array_append(v_changes, 'active status'); END IF;
  IF NEW.rate_card_approved IS DISTINCT FROM OLD.rate_card_approved THEN v_changes := array_append(v_changes, 'rate-card approval'); END IF;

  IF array_length(v_changes, 1) IS NULL THEN
    RETURN NEW;
  END IF;

  v_body := 'Staff profile for ' || COALESCE(NEW.full_name, NEW.email, 'staff member') || ' updated: ' || array_to_string(v_changes, ', ') || '.';
  PERFORM public.push_notification(NEW.id, 'staff_profile_updated', 'Staff profile updated', v_body, 'users', NEW.id::text, false);
  PERFORM public.notify_roles(ARRAY['managing_director','operations_administrator'], 'staff_profile_updated', 'Staff profile updated', v_body, 'users', NEW.id::text, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_profile_change ON public.profiles;
CREATE TRIGGER trg_notify_profile_change
  AFTER INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.notify_profile_change();

CREATE OR REPLACE FUNCTION public.notify_user_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
  v_old_role text;
  v_new_role text;
  v_staff text;
  v_body text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_user := NEW.user_id; v_new_role := NEW.role::text;
  ELSIF TG_OP = 'DELETE' THEN
    v_user := OLD.user_id; v_old_role := OLD.role::text;
  ELSE
    v_user := NEW.user_id; v_old_role := OLD.role::text; v_new_role := NEW.role::text;
  END IF;
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = v_user;
  v_body := COALESCE(v_staff, 'Staff member') || ' role changed' || COALESCE(' from ' || replace(v_old_role, '_', ' '), '') || COALESCE(' to ' || replace(v_new_role, '_', ' '), '') || '.';
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user) THEN
    PERFORM public.push_notification(v_user, 'staff_role_changed', 'Staff role updated', v_body, 'users', v_user::text, false);
  END IF;
  PERFORM public.notify_roles(ARRAY['managing_director','operations_administrator'], 'staff_role_changed', 'Staff role updated', v_body, 'users', v_user::text, true);
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_user_role_change ON public.user_roles;
CREATE TRIGGER trg_notify_user_role_change
  AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.notify_user_role_change();

-- Legacy commission_records kept compatible
CREATE OR REPLACE FUNCTION public.notify_legacy_commission_record()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff text;
  v_body text;
BEGIN
  SELECT COALESCE(full_name, email, 'Staff member') INTO v_staff FROM public.profiles WHERE id = NEW.user_id;
  v_body := 'Commission record ' || NEW.transaction_reference || ' for ' || v_staff || ' — '
    || COALESCE(NEW.calculated_amount::text, 'pending review') || ' ' || NEW.currency || ' · status ' || replace(NEW.status, '_', ' ') || '.';
  PERFORM public.push_notification(NEW.user_id, 'legacy_commission_' || NEW.status, 'Commission record updated', v_body, 'commission', NEW.id::text, false);
  PERFORM public.notify_permissions(ARRAY['commission.review','commission.manage'], 'legacy_commission_' || NEW.status,
    'Commission record updated', v_body, 'commission', NEW.id::text, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_legacy_commission ON public.commission_records;
CREATE TRIGGER trg_notify_legacy_commission
  AFTER INSERT OR UPDATE OF status ON public.commission_records
  FOR EACH ROW EXECUTE FUNCTION public.notify_legacy_commission_record();

-- Ensure email notifications are always on at source (UI also removed the opt-out)
UPDATE public.profiles SET email_notifications = true WHERE email_notifications IS DISTINCT FROM true;

COMMIT;
