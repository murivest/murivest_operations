-- ============================================================================
-- MURIVEST - ASSOCIATE CAPITAL ANALYST COMMISSION ON COLLECTED MURIVEST FEE
-- File: supabase/migrations/20261229000001_associate_commission_on_murivest_fee.sql
--
-- Associate Capital Analyst commission is 3% of the eligible collected
-- Murivest fee (verified collected company revenue), NOT 3% of their
-- attributed revenue. Their attributed revenue remains recorded and feeds
-- revenue-target tracking / performance, but is not the commission base.
-- Other grades keep the commission basis recorded in their approved
-- compensation agreement (attributed collected revenue by default).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. LEDGER SNAPSHOT COLUMNS
-- ---------------------------------------------------------------------------
ALTER TABLE public.commission_ledger
  ADD COLUMN IF NOT EXISTS commission_basis text NOT NULL DEFAULT 'attributed_collected_revenue';
ALTER TABLE public.commission_ledger
  ADD COLUMN IF NOT EXISTS commission_base_kes numeric(14, 2) NOT NULL DEFAULT 0;

-- Backfill existing snapshots from the compensation agreement and collection.
UPDATE public.commission_ledger l
   SET commission_basis = COALESCE(ec.commission_basis, 'attributed_collected_revenue')
  FROM public.employee_compensation ec
 WHERE ec.id = l.compensation_id;

UPDATE public.commission_ledger l
   SET commission_base_kes = CASE
         WHEN l.commission_basis = 'collected_murivest_fee' THEN
           CASE WHEN c.entry_type IN ('refund', 'reversal') THEN -c.reporting_amount_kes ELSE c.reporting_amount_kes END
         ELSE l.reporting_attributed_revenue_kes
       END
  FROM public.revenue_collections c
 WHERE c.id = l.revenue_collection_id
   AND l.commission_base_kes = 0;

-- ---------------------------------------------------------------------------
-- 2. ASSOCIATE COMPENSATION BASIS
-- ---------------------------------------------------------------------------
UPDATE public.employee_compensation ec
   SET commission_basis = 'collected_murivest_fee'
  FROM public.career_levels cl
 WHERE ec.career_level_id = cl.id
   AND cl.name = 'Associate Capital Analyst'
   AND ec.commission_basis IS DISTINCT FROM 'collected_murivest_fee';

-- Enforce the rule for future Associate Capital Analyst agreements.
CREATE OR REPLACE FUNCTION public.set_associate_commission_basis()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.career_level_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.career_levels cl
    WHERE cl.id = NEW.career_level_id AND cl.name = 'Associate Capital Analyst'
  ) THEN
    NEW.commission_basis := 'collected_murivest_fee';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_associate_commission_basis ON public.employee_compensation;
CREATE TRIGGER trg_set_associate_commission_basis
  BEFORE INSERT OR UPDATE OF career_level_id, commission_basis ON public.employee_compensation
  FOR EACH ROW EXECUTE FUNCTION public.set_associate_commission_basis();

-- ---------------------------------------------------------------------------
-- 3. COMMISSION GENERATION
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_collection_commission(_collection_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
  d record;
  a record;
  comp record;
  _source_eligible boolean := true;
  _signed_kes numeric(14,2);
  _attributed numeric(14,4);
  _basis text;
  _commission_base numeric(14,2);
  _commission numeric(14,2);
  _inserted integer := 0;
  _row_count integer := 0;
BEGIN
  SELECT * INTO c FROM public.revenue_collections WHERE id = _collection_id;
  IF NOT FOUND THEN RETURN 0; END IF;
  SELECT * INTO d FROM public.deals WHERE id = c.deal_id;
  IF NOT FOUND THEN RETURN 0; END IF;

  SELECT COALESCE(rs.commission_eligible, true) INTO _source_eligible
  FROM public.revenue_sources rs WHERE rs.code = d.revenue_source;
  IF _source_eligible IS NOT TRUE THEN RETURN 0; END IF;

  _signed_kes := CASE WHEN c.entry_type IN ('refund', 'reversal') THEN -c.reporting_amount_kes ELSE c.reporting_amount_kes END;
  IF c.entry_type = 'adjustment' THEN
    _signed_kes := c.reporting_amount_kes;
  END IF;

  FOR a IN
    SELECT * FROM public.deal_attributions
    WHERE deal_id = c.deal_id AND status IN ('verified', 'approved') AND share > 0
  LOOP
    SELECT * INTO comp
    FROM public.employee_compensation ec
    WHERE ec.user_id = a.user_id
      AND ec.approval_status = 'approved'
      AND ec.effective_from <= c.received_date
      AND (ec.effective_to IS NULL OR ec.effective_to >= c.received_date)
    ORDER BY ec.effective_from DESC, ec.created_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
      SELECT * INTO comp
      FROM public.employee_compensation ec
      WHERE ec.user_id = a.user_id
        AND ec.approval_status = 'approved'
        AND ec.effective_from <= CURRENT_DATE
      ORDER BY ec.effective_from DESC, ec.created_at DESC
      LIMIT 1;
    END IF;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No approved compensation profile exists for employee %', a.user_id;
    END IF;

    _basis := COALESCE(NULLIF(comp.commission_basis, ''), 'attributed_collected_revenue');
    -- Attributed revenue is always snapshotted for revenue-target tracking.
    _attributed := round(_signed_kes * a.share, 4);
    -- Commission base: Associate Capital Analyst = collected Murivest fee;
    -- other grades = attributed collected revenue per their agreement.
    _commission_base := CASE
      WHEN _basis = 'collected_murivest_fee' THEN round(_signed_kes, 2)
      ELSE round(_attributed, 2)
    END;
    _commission := round(_commission_base * comp.commission_rate, 2);
    _row_count := _row_count + 1;

    INSERT INTO public.commission_ledger (
      user_id, deal_id, attribution_id, revenue_collection_id, compensation_id,
      entry_type, attributed_revenue, commission_rate, commission_amount, currency,
      exchange_rate, reporting_attributed_revenue_kes, reporting_commission_amount_kes,
      commission_basis, commission_base_kes,
      agreement_version, status
    ) VALUES (
      a.user_id, c.deal_id, a.id, c.id, comp.id,
      CASE WHEN c.entry_type = 'collection' THEN 'commission' ELSE 'reversal' END,
      _attributed, comp.commission_rate, _commission, 'KES',
      1, round(_attributed, 2), _commission,
      _basis, _commission_base,
      comp.agreement_version, 'eligible'
    )
    ON CONFLICT (attribution_id, revenue_collection_id, entry_type) DO NOTHING;
    GET DIAGNOSTICS _inserted = ROW_COUNT;
    IF _inserted > 0 THEN
      PERFORM public.log_revenue_audit(
        'commission_ledger', NULL, 'generated',
        NULL,
        jsonb_build_object(
          'user_id', a.user_id, 'deal_id', c.deal_id, 'collection_id', c.id,
          'attributed_revenue', _attributed, 'commission_basis', _basis,
          'commission_base_kes', _commission_base, 'commission_rate', comp.commission_rate,
          'commission_amount', _commission, 'agreement_version', comp.agreement_version
        ),
        'Generated from verified collection'
      );
    END IF;
  END LOOP;

  RETURN _row_count;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_collection_commission(uuid) FROM PUBLIC, authenticated;

-- ---------------------------------------------------------------------------
-- 4. COMMISSION NOTIFICATION WORDING (BASIS-AWARE)
-- ---------------------------------------------------------------------------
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
  v_basis text;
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
      v_basis := CASE WHEN NEW.commission_basis = 'collected_murivest_fee'
        THEN 'collected Murivest fee of KES ' || to_char(NEW.commission_base_kes, 'FM999,999,990.00')
        ELSE 'attributed revenue of KES ' || to_char(NEW.reporting_attributed_revenue_kes, 'FM999,999,990.00')
      END;
      v_body := 'Commission of ' || v_amount || ' at ' || to_char(NEW.commission_rate * 100, 'FM990.00') || '% on '
        || v_basis || ' from deal ' || COALESCE(v_deal_ref, '')
        || ' is eligible and awaiting approval (agreement ' || NEW.agreement_version || ').';
      PERFORM public.push_notification(NEW.user_id, 'commission_eligible', 'Commission calculated and pending approval', v_body, 'commission', NEW.id::text, false);
      PERFORM public.notify_permissions(ARRAY['commission.approve','commission.review','commission.manage'], 'commission_approval_required',
        'Commission awaiting approval', v_staff || ' - ' || v_body, 'commission', NEW.id::text, true);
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
        v_title, v_staff || ' - ' || v_body, 'commission', NEW.id::text, true);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_commission_ledger ON public.commission_ledger;
CREATE TRIGGER trg_notify_commission_ledger
  AFTER INSERT OR UPDATE OF status ON public.commission_ledger
  FOR EACH ROW EXECUTE FUNCTION public.notify_commission_ledger_change();

COMMIT;

SELECT 'Associate commission on collected Murivest fee applied' AS note;
