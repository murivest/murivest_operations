-- ============================================================================
-- MURIVEST - ACCOUNTING ENTERPRISE EXPANSION
-- File: supabase/migrations/20270104000001_accounting_enterprise_expansion.sql
-- Legal/statutory letterhead data, rejection workflow, segregation controls,
-- FX revaluation, trust beneficiary ledger, bank/M-Pesa reconciliation,
-- document vault, report access log, accounting alerts/notifications.
-- ============================================================================
BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Legal / statutory company details for KRA & BRS compliant PDF reports
-- ---------------------------------------------------------------------------
ALTER TABLE public.accounting_settings
  ADD COLUMN IF NOT EXISTS legal_name text NOT NULL DEFAULT 'Murivest Group Ltd',
  ADD COLUMN IF NOT EXISTS trading_name text NOT NULL DEFAULT 'Murivest Group Ltd',
  ADD COLUMN IF NOT EXISTS entity_type text NOT NULL DEFAULT 'real_estate_company',
  ADD COLUMN IF NOT EXISTS kra_pin text NOT NULL DEFAULT 'Registration pending',
  ADD COLUMN IF NOT EXISTS brs_registration_number text NOT NULL DEFAULT 'Registration pending',
  ADD COLUMN IF NOT EXISTS vat_registration_number text NOT NULL DEFAULT 'Registration pending',
  ADD COLUMN IF NOT EXISTS registered_address text NOT NULL DEFAULT 'Nairobi, Kenya',
  ADD COLUMN IF NOT EXISTS physical_address text NOT NULL DEFAULT 'Nairobi, Kenya',
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS website text NOT NULL DEFAULT 'murivest.com',
  ADD COLUMN IF NOT EXISTS logo_url text NOT NULL DEFAULT '/logo.webp',
  ADD COLUMN IF NOT EXISTS corporate_tax_rate numeric(6,4) NOT NULL DEFAULT 0.30,
  ADD COLUMN IF NOT EXISTS compliance_notes text NOT NULL DEFAULT '';

-- ---------------------------------------------------------------------------
-- 2. Journal rejection / resubmission workflow
-- ---------------------------------------------------------------------------
ALTER TABLE public.accounting_journals
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text;

ALTER TABLE public.accounting_journals DROP CONSTRAINT IF EXISTS accounting_journals_status_check;
ALTER TABLE public.accounting_journals
  ADD CONSTRAINT accounting_journals_status_check
  CHECK (status IN ('draft', 'pending_approval', 'rejected', 'posted', 'reversed'));

CREATE OR REPLACE FUNCTION public.accounting_submit_journal(_journal_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.can('accounting.create') OR public.can('accounting.post')) THEN RAISE EXCEPTION 'Not authorised'; END IF;
  UPDATE public.accounting_journals
  SET status = 'pending_approval', updated_at = now()
  WHERE id = _journal_id AND status IN ('draft', 'rejected');
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal is not a draft or rejected journal'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.accounting_reject_journal(_journal_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record;
BEGIN
  IF NOT public.can('accounting.approve') THEN RAISE EXCEPTION 'Not authorised to reject journals'; END IF;
  IF _reason IS NULL OR btrim(_reason) = '' THEN RAISE EXCEPTION 'A rejection reason is required'; END IF;
  SELECT * INTO j FROM public.accounting_journals WHERE id = _journal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal not found'; END IF;
  IF j.status <> 'pending_approval' THEN RAISE EXCEPTION 'Only journals pending approval can be rejected'; END IF;
  UPDATE public.accounting_journals
  SET status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), rejection_reason = btrim(_reason), updated_at = now()
  WHERE id = _journal_id;
END; $$;
GRANT EXECUTE ON FUNCTION public.accounting_reject_journal(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Approval rules matrix (documented and configurable)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_approval_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  min_amount_kes numeric(14,2) NOT NULL DEFAULT 0,
  max_amount_kes numeric(14,2),
  division text,
  reporting_class text,
  required_role text NOT NULL DEFAULT 'managing_director',
  approval_stage integer NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.accounting_approval_rules (name, min_amount_kes, max_amount_kes, required_role, approval_stage)
SELECT * FROM (VALUES
  ('Standard journals up to KES 250,000', 0::numeric, 250000::numeric, 'operations_administrator', 1),
  ('Journals above KES 250,000 to KES 2,000,000', 250000.01::numeric, 2000000::numeric, 'managing_director', 1),
  ('Journals and year-end adjustments above KES 2,000,000', 2000000.01::numeric, NULL::numeric, 'managing_director', 1)
) AS v(name, min_amount_kes, max_amount_kes, required_role, approval_stage)
WHERE NOT EXISTS (SELECT 1 FROM public.accounting_approval_rules);

-- ---------------------------------------------------------------------------
-- 4. Expanded append-only audit log + report access log
-- ---------------------------------------------------------------------------
ALTER TABLE public.accounting_audit_logs
  ADD COLUMN IF NOT EXISTS actor_role text,
  ADD COLUMN IF NOT EXISTS ip_address text,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS correlation_id text,
  ADD COLUMN IF NOT EXISTS attachment_hash text;

CREATE OR REPLACE FUNCTION public.accounting_audit_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role text; v_id text;
BEGIN
  v_id := COALESCE(to_jsonb(NEW)->>'id', to_jsonb(OLD)->>'id',
                   to_jsonb(NEW)->>'code', to_jsonb(OLD)->>'code',
                   to_jsonb(NEW)->>'journal_id', to_jsonb(OLD)->>'journal_id');
  IF auth.uid() IS NOT NULL THEN
    SELECT ur.role::text INTO v_role FROM public.user_roles ur WHERE ur.user_id = auth.uid() LIMIT 1;
  END IF;
  INSERT INTO public.accounting_audit_logs
    (entity_type, entity_id, action, previous_values, new_values, performed_by, actor_role, source, correlation_id)
  VALUES
    (TG_TABLE_NAME, v_id, TG_OP,
     CASE WHEN TG_OP IN ('UPDATE','DELETE') THEN to_jsonb(OLD) ELSE NULL END,
     CASE WHEN TG_OP IN ('INSERT','UPDATE') THEN to_jsonb(NEW) ELSE NULL END,
     auth.uid(), v_role, COALESCE(current_setting('app.accounting_source', true), 'application'),
     COALESCE(to_jsonb(NEW)->>'idempotency_key', to_jsonb(OLD)->>'idempotency_key'));
  RETURN COALESCE(NEW, OLD);
END; $$;

-- Attach audit trail to the remaining accounting input tables where a row id exists.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounting_registers','accounting_fixed_assets','accounting_budgets',
    'accounting_settings','accounting_fx_rates','accounting_period_closes',
    'accounting_external_links','accounting_sync_logs'
  ] LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_accounting_audit_%s ON public.%I', t, t);
      EXECUTE format('CREATE TRIGGER trg_accounting_audit_%s AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.accounting_audit_trigger()', t, t);
    END IF;
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS public.accounting_report_access_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_key text NOT NULL,
  report_label text,
  format text NOT NULL DEFAULT 'preview',
  period_from date,
  period_to date,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  exported boolean NOT NULL DEFAULT false,
  saved_to text,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_accounting_report_access_logs_created ON public.accounting_report_access_logs(created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. Journal posting: segregation (approver != poster) and trust control
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accounting_post_journal(_journal_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record; s record; v_debit numeric(14,2); v_credit numeric(14,2); v_count integer;
        r record; v_bal numeric(14,2);
BEGIN
  IF NOT public.can('accounting.post') THEN RAISE EXCEPTION 'Not authorised to post journals'; END IF;
  SELECT * INTO j FROM public.accounting_journals WHERE id=_journal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal not found'; END IF;
  IF j.status NOT IN ('draft','pending_approval') THEN RAISE EXCEPTION 'Journal cannot be posted from status %', j.status; END IF;
  IF j.status = 'draft' THEN RAISE EXCEPTION 'Submit the journal for approval before posting'; END IF;
  IF j.approved_by IS NULL THEN RAISE EXCEPTION 'Journal requires approval before posting'; END IF;
  IF j.approved_by = j.created_by AND NOT public.has_role(auth.uid(), 'managing_director') THEN
    RAISE EXCEPTION 'Segregation of duties: preparer cannot post an unapproved journal';
  END IF;
  IF j.approved_by = auth.uid() AND NOT public.has_role(auth.uid(), 'managing_director') THEN
    RAISE EXCEPTION 'Segregation of duties: approver cannot also post the same journal';
  END IF;
  SELECT * INTO s FROM public.accounting_settings WHERE id=1;
  IF s.year_locked AND EXTRACT(YEAR FROM j.journal_date)::int <= s.reporting_year THEN RAISE EXCEPTION 'Year lock is enabled for %', s.reporting_year; END IF;
  IF s.month_locked_through IS NOT NULL AND j.period_month <= s.month_locked_through THEN RAISE EXCEPTION 'Period % is locked through %', to_char(j.period_month,'YYYY-MM'), to_char(s.month_locked_through,'YYYY-MM'); END IF;
  SELECT COUNT(*), COALESCE(SUM(debit_kes),0), COALESCE(SUM(credit_kes),0) INTO v_count, v_debit, v_credit FROM public.accounting_journal_lines WHERE journal_id=_journal_id;
  IF v_count = 0 THEN RAISE EXCEPTION 'Journal has no lines'; END IF;
  IF abs(v_debit - v_credit) > 0.01 THEN RAISE EXCEPTION 'E1: Trial balance does not balance for journal % (debit %, credit %)', j.jv_no, v_debit, v_credit; END IF;
  -- Trust bank accounts must never go negative after posting.
  FOR r IN
    SELECT x.account_code, SUM(x.net) AS balance FROM (
      SELECT l.account_code, l.debit_kes - l.credit_kes AS net
      FROM public.accounting_journal_lines l
      JOIN public.accounting_journals jj ON jj.id = l.journal_id
      WHERE jj.status = 'posted' AND l.account_code IN ('MV-1002','MV-1003')
      UNION ALL
      SELECT l.account_code, l.debit_kes - l.credit_kes AS net
      FROM public.accounting_journal_lines l
      WHERE l.journal_id = _journal_id AND l.account_code IN ('MV-1002','MV-1003')
    ) x GROUP BY x.account_code
  LOOP
    v_bal := r.balance;
    IF v_bal < -0.01 THEN
      RAISE EXCEPTION 'Trust control: posting % would make trust bank account % negative (KES %)', j.jv_no, r.account_code, round(v_bal,2);
    END IF;
  END LOOP;
  UPDATE public.accounting_journals SET status='posted', posted_by=auth.uid(), posted_at=now(), updated_at=now() WHERE id=_journal_id;
END; $$;

-- ---------------------------------------------------------------------------
-- 6. FX revaluation journal generator
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accounting_fx_revaluation_journal(_period_month date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_month date := date_trunc('month', _period_month)::date;
  v_end date := (date_trunc('month', _period_month) + interval '1 month - 1 day')::date;
  v_key text := 'fx_reval:' || to_char(date_trunc('month', _period_month), 'YYYY-MM');
  v_existing uuid;
  v_journal uuid;
  r record;
  v_rate numeric(14,6);
  v_reval numeric(14,2);
  v_diff numeric(14,2);
  v_gain numeric(14,2) := 0;
  v_loss numeric(14,2) := 0;
  v_line integer := 0;
BEGIN
  IF NOT public.can('accounting.create') THEN RAISE EXCEPTION 'Not authorised'; END IF;
  SELECT id INTO v_existing FROM public.accounting_journals WHERE idempotency_key = v_key;
  IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;

  INSERT INTO public.accounting_journals (jv_no, journal_date, description, status, source_type, source_id, idempotency_key, created_by)
  VALUES ('', v_end, 'FX revaluation - ' || to_char(v_month, 'YYYY-MM'), 'draft', 'fx_revaluation', to_char(v_month, 'YYYY-MM'), v_key, auth.uid())
  RETURNING id INTO v_journal;

  FOR r IN
    SELECT l.account_code, l.currency,
           SUM(l.debit_txn - l.credit_txn) AS txn_balance,
           SUM(l.debit_kes - l.credit_kes) AS book_kes
    FROM public.accounting_journal_lines l
    JOIN public.accounting_journals j ON j.id = l.journal_id
    WHERE j.status = 'posted' AND l.currency <> 'KES' AND j.journal_date <= v_end
    GROUP BY l.account_code, l.currency
    HAVING ABS(SUM(l.debit_txn - l.credit_txn)) > 0.0001
  LOOP
    SELECT rate_to_kes INTO v_rate FROM public.accounting_fx_rates
    WHERE currency = r.currency AND period_month = v_month;
    IF NOT FOUND THEN
      SELECT rate_to_kes INTO v_rate FROM public.accounting_fx_rates
      WHERE currency = r.currency AND period_month <= v_month
      ORDER BY period_month DESC LIMIT 1;
    END IF;
    IF v_rate IS NULL THEN
      RAISE EXCEPTION 'Missing FX rate for % in %', r.currency, to_char(v_month, 'YYYY-MM');
    END IF;
    v_reval := round(r.txn_balance * v_rate, 2);
    v_diff := round(v_reval - r.book_kes, 2);
    IF ABS(v_diff) < 0.01 THEN CONTINUE; END IF;
    v_line := v_line + 1;
    IF v_diff > 0 THEN
      INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn)
      VALUES (v_journal, v_line, 'FX revaluation ' || r.currency || ' - ' || r.account_code, r.account_code, 'KES', 1, v_diff, 0);
      v_gain := v_gain + v_diff;
    ELSE
      INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn)
      VALUES (v_journal, v_line, 'FX revaluation ' || r.currency || ' - ' || r.account_code, r.account_code, 'KES', 1, 0, ABS(v_diff));
      v_loss := v_loss + ABS(v_diff);
    END IF;
  END LOOP;

  IF v_line = 0 THEN
    DELETE FROM public.accounting_journals WHERE id = v_journal;
    RAISE EXCEPTION 'No foreign currency balances to revalue for %', to_char(v_month, 'YYYY-MM');
  END IF;
  IF v_gain > 0 THEN
    v_line := v_line + 1;
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn)
    VALUES (v_journal, v_line, 'Unrealised FX gain', 'MV-4091', 'KES', 1, 0, v_gain);
  END IF;
  IF v_loss > 0 THEN
    v_line := v_line + 1;
    INSERT INTO public.accounting_journal_lines (journal_id, line_no, description, account_code, currency, fx_rate, debit_txn, credit_txn)
    VALUES (v_journal, v_line, 'Unrealised FX loss', 'MV-6706', 'KES', 1, v_loss, 0);
  END IF;
  RETURN v_journal;
END; $$;
GRANT EXECUTE ON FUNCTION public.accounting_fx_revaluation_journal(date) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Trust beneficiary ledger view
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.accounting_trust_beneficiary_ledger AS
SELECT COALESCE(l.client_id, 'Unassigned') AS beneficiary_ref,
       l.property_id,
       l.account_code,
       a.description AS account_description,
       SUM(l.credit_kes - l.debit_kes) AS balance_kes,
       MIN(j.journal_date) AS first_movement,
       MAX(j.journal_date) AS last_movement
FROM public.accounting_journal_lines l
JOIN public.accounting_journals j ON j.id = l.journal_id AND j.status = 'posted'
JOIN public.accounting_accounts a ON a.code = l.account_code
WHERE l.account_code IN ('MV-2006','MV-2007','MV-2008','MV-2009','MV-2010')
GROUP BY l.client_id, l.property_id, l.account_code, a.description;
GRANT SELECT ON public.accounting_trust_beneficiary_ledger TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Bank / M-Pesa / payment gateway reconciliation
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_bank_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_code text NOT NULL REFERENCES public.accounting_accounts(code),
  transaction_date date NOT NULL,
  reference text,
  description text NOT NULL DEFAULT '',
  amount numeric(14,2) NOT NULL,
  currency text NOT NULL DEFAULT 'KES',
  source text NOT NULL DEFAULT 'bank_csv',
  external_id text,
  matched_journal_id uuid REFERENCES public.accounting_journals(id) ON DELETE SET NULL,
  matched_line_id uuid REFERENCES public.accounting_journal_lines(id) ON DELETE SET NULL,
  match_status text NOT NULL DEFAULT 'unmatched' CHECK (match_status IN ('unmatched','matched','ignored','split')),
  match_rule text,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  imported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_bank_transactions_unique_external UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS idx_accounting_bank_txns_status ON public.accounting_bank_transactions(account_code, match_status, transaction_date DESC);

CREATE OR REPLACE FUNCTION public.accounting_auto_match_bank_transactions()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t record; l record; v_count integer := 0; v_expected numeric(14,2);
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public.can('accounting.create') OR public.can('accounting.manage')) THEN
    RAISE EXCEPTION 'Not authorised';
  END IF;
  FOR t IN
    SELECT * FROM public.accounting_bank_transactions
    WHERE match_status = 'unmatched'
    ORDER BY transaction_date, created_at
  LOOP
    v_expected := CASE WHEN t.amount >= 0 THEN t.amount ELSE t.amount END;
    SELECT l2.id, l2.journal_id INTO l
    FROM public.accounting_journal_lines l2
    JOIN public.accounting_journals j ON j.id = l2.journal_id AND j.status = 'posted'
    WHERE l2.account_code = t.account_code
      AND l2.debit_kes - l2.credit_kes = t.amount
      AND ABS(j.journal_date - t.transaction_date) <= 45
      AND NOT EXISTS (SELECT 1 FROM public.accounting_bank_transactions bt WHERE bt.matched_line_id = l2.id AND bt.id <> t.id)
      AND (
        t.reference IS NULL OR btrim(t.reference) = '' OR
        COALESCE(l2.reference, '') ILIKE '%' || btrim(t.reference) || '%' OR
        COALESCE(j.reference, '') ILIKE '%' || btrim(t.reference) || '%' OR
        COALESCE(j.description, '') ILIKE '%' || btrim(t.reference) || '%' OR
        t.reference = ''
      )
    ORDER BY
      (CASE WHEN COALESCE(l2.reference, '') ILIKE '%' || COALESCE(t.reference, '') || '%' OR COALESCE(j.reference, '') ILIKE '%' || COALESCE(t.reference, '') || '%' THEN 0 ELSE 1 END),
      ABS(j.journal_date - t.transaction_date)
    LIMIT 1;
    IF FOUND THEN
      UPDATE public.accounting_bank_transactions
      SET matched_journal_id = l.journal_id, matched_line_id = l.id, match_status = 'matched',
          match_rule = 'amount_account_date_reference', updated_at = now()
      WHERE id = t.id;
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END; $$;
GRANT EXECUTE ON FUNCTION public.accounting_auto_match_bank_transactions() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. Document vault linked to journals and Sanity records
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('journal','journal_line','invoice','payroll','commission','property','client','supplier','tax','bank','report','other')),
  entity_id text,
  journal_id uuid REFERENCES public.accounting_journals(id) ON DELETE SET NULL,
  line_id uuid REFERENCES public.accounting_journal_lines(id) ON DELETE SET NULL,
  sanity_id text,
  document_type text NOT NULL DEFAULT 'other',
  file_name text NOT NULL,
  mime_type text,
  storage_path text,
  external_url text,
  file_hash text,
  retention_until date,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_accounting_documents_entity ON public.accounting_documents(entity_type, entity_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounting_bank_transactions','accounting_documents'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_accounting_audit_%s ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_accounting_audit_%s AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.accounting_audit_trigger()', t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 10. Accounting notification log + alert emitter
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_notification_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  severity text NOT NULL DEFAULT 'Info' CHECK (severity IN ('Info','Warning','Critical')),
  title text NOT NULL,
  body text,
  entity_ref text,
  channels text[] NOT NULL DEFAULT ARRAY['in_app','email','device_push']::text[],
  acknowledged_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_accounting_notification_logs_created ON public.accounting_notification_logs(created_at DESC);

CREATE OR REPLACE FUNCTION public.accounting_emit_alert(
  _event_type text,
  _title text,
  _body text,
  _entity_ref text DEFAULT NULL,
  _severity text DEFAULT 'Info'
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.accounting_notification_logs (event_type, severity, title, body, entity_ref, channels)
  VALUES (_event_type, _severity, _title, _body, _entity_ref,
          CASE WHEN _severity = 'Critical' THEN ARRAY['in_app','email','device_push','external_on_call']::text[]
               ELSE ARRAY['in_app','email','device_push']::text[] END);
  PERFORM public.notify_permissions(ARRAY['accounting.view'], _event_type, _title, COALESCE(_body,''), 'accounting', _entity_ref, false);
END; $$;
REVOKE ALL ON FUNCTION public.accounting_emit_alert(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_emit_alert(text, text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.accounting_notify_journal_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_amount numeric(14,2);
BEGIN
  SELECT COALESCE(SUM(debit_kes),0) INTO v_amount FROM public.accounting_journal_lines WHERE journal_id = NEW.id;
  IF TG_OP = 'INSERT' THEN
    PERFORM public.accounting_emit_alert('journal_created', 'Journal created: ' || NEW.jv_no,
      'Journal ' || NEW.jv_no || ' (' || NEW.description || ') was created with KES ' || to_char(v_amount, 'FM999,999,990.00') || '.',
      NEW.id::text, 'Info');
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'pending_approval' THEN
      PERFORM public.accounting_emit_alert('journal_submitted', 'Journal awaiting approval: ' || NEW.jv_no,
        NEW.description || ' requires approval.', NEW.id::text, 'Info');
    ELSIF NEW.status = 'rejected' THEN
      PERFORM public.accounting_emit_alert('journal_rejected', 'Journal rejected: ' || NEW.jv_no,
        COALESCE(NEW.rejection_reason, 'Returned for correction.'), NEW.id::text, 'Warning');
    ELSIF NEW.status = 'posted' THEN
      PERFORM public.accounting_emit_alert('journal_posted', 'Journal posted: ' || NEW.jv_no,
        NEW.description || ' posted to the general ledger (KES ' || to_char(v_amount, 'FM999,999,990.00') || ').',
        NEW.id::text, 'Info');
    ELSIF NEW.status = 'reversed' THEN
      PERFORM public.accounting_emit_alert('journal_reversed', 'Journal reversed: ' || NEW.jv_no,
        COALESCE(NEW.reversal_reason, 'Reversed by authorised user.'), NEW.id::text, 'Warning');
    END IF;
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_accounting_notify_journal ON public.accounting_journals;
CREATE TRIGGER trg_accounting_notify_journal
  AFTER INSERT OR UPDATE OF status ON public.accounting_journals
  FOR EACH ROW EXECUTE FUNCTION public.accounting_notify_journal_change();

CREATE OR REPLACE FUNCTION public.accounting_notify_sync_failure()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IN ('failed','warning') THEN
    PERFORM public.accounting_emit_alert('integration_' || NEW.status,
      'Accounting integration ' || NEW.status || ': ' || COALESCE(NEW.source_system,'system'),
      COALESCE(NEW.message, NEW.action), NEW.id::text,
      CASE WHEN NEW.status = 'failed' THEN 'Critical' ELSE 'Warning' END);
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_accounting_notify_sync_failure ON public.accounting_sync_logs;
CREATE TRIGGER trg_accounting_notify_sync_failure
  AFTER INSERT ON public.accounting_sync_logs
  FOR EACH ROW EXECUTE FUNCTION public.accounting_notify_sync_failure();

CREATE OR REPLACE FUNCTION public.accounting_notify_period_close()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'closed' AND COALESCE(OLD.status, '') <> 'closed' THEN
    PERFORM public.accounting_emit_alert('period_closed', 'Period closed: ' || to_char(NEW.period_month,'YYYY-MM'),
      'Month-end close completed and period locked.', NEW.id::text, 'Info');
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_accounting_notify_period_close ON public.accounting_period_closes;
CREATE TRIGGER trg_accounting_notify_period_close
  AFTER INSERT OR UPDATE OF status ON public.accounting_period_closes
  FOR EACH ROW EXECUTE FUNCTION public.accounting_notify_period_close();

-- ---------------------------------------------------------------------------
-- 11. Alert scanner for anomalies, due dates and control gaps
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accounting_run_alert_scan()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer := 0; r record; v_due date;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public.can('accounting.view') OR public.can('accounting.reports')) THEN
    RAISE EXCEPTION 'Not authorised';
  END IF;
  -- Unbalanced / unposted journals
  FOR r IN
    SELECT j.id, j.jv_no, j.description, j.status
    FROM public.accounting_journals j
    LEFT JOIN public.accounting_journal_lines l ON l.journal_id = j.id
    WHERE j.status IN ('draft','pending_approval','rejected')
    GROUP BY j.id
    HAVING ABS(COALESCE(SUM(l.debit_kes),0) - COALESCE(SUM(l.credit_kes),0)) > 0.01
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.accounting_notification_logs n WHERE n.event_type='unbalanced_journal' AND n.entity_ref=r.id::text AND n.created_at > now() - interval '1 day') THEN
      PERFORM public.accounting_emit_alert('unbalanced_journal', 'Unbalanced journal: ' || r.jv_no, r.description, r.id::text, 'Critical');
      v_count := v_count + 1;
    END IF;
  END LOOP;
  -- Validation checks E1/E3/E4 + trust negative + missing FX
  FOR r IN SELECT * FROM public.accounting_validation_checks() WHERE severity='error' LOOP
    IF NOT EXISTS (SELECT 1 FROM public.accounting_notification_logs n WHERE n.event_type='validation_' || r.code AND n.entity_ref=r.entity_ref AND n.created_at > now() - interval '1 day') THEN
      PERFORM public.accounting_emit_alert('validation_' || r.code, 'Accounting control ' || r.code || ' failed', r.message, r.entity_ref, 'Critical');
      v_count := v_count + 1;
    END IF;
  END LOOP;
  -- Overdue invoices
  FOR r IN
    SELECT id, invoice_number, due_date FROM public.revenue_invoices
    WHERE status IN ('issued','partially_collected') AND due_date IS NOT NULL AND due_date < CURRENT_DATE
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.accounting_notification_logs n WHERE n.event_type='invoice_overdue' AND n.entity_ref=r.id::text AND n.created_at > now() - interval '1 day') THEN
      PERFORM public.accounting_emit_alert('invoice_overdue', 'Invoice overdue: ' || r.invoice_number, 'Due date was ' || r.due_date, r.id::text, 'Warning');
      v_count := v_count + 1;
    END IF;
  END LOOP;
  -- Payroll/commission payable overdue heuristics
  FOR r IN
    SELECT id, amount, payment_reference FROM public.compensation_records
    WHERE status = 'approved' AND category = 'fixed_salary' AND created_at < now() - interval '14 days'
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.accounting_notification_logs n WHERE n.event_type='payroll_due' AND n.entity_ref=r.id::text AND n.created_at > now() - interval '1 day') THEN
      PERFORM public.accounting_emit_alert('payroll_due', 'Payroll payment due', 'Approved payroll record of KES ' || to_char(r.amount,'FM999,999,990.00') || ' is unpaid.', r.id::text, 'Warning');
      v_count := v_count + 1;
    END IF;
  END LOOP;
  -- Tax due balances (VAT, PAYE, NSSF, SHIF, housing levy, WHT, CIT)
  FOR r IN
    SELECT a.code, a.description, SUM(l.credit_kes - l.debit_kes) AS balance
    FROM public.accounting_accounts a
    JOIN public.accounting_journal_lines l ON l.account_code = a.code
    JOIN public.accounting_journals j ON j.id = l.journal_id AND j.status = 'posted'
    WHERE a.code IN ('MV-2011','MV-2012','MV-2013','MV-2014','MV-2015','MV-2016','MV-2017')
    GROUP BY a.code, a.description
    HAVING SUM(l.credit_kes - l.debit_kes) > 0.01
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.accounting_notification_logs n WHERE n.event_type='tax_due' AND n.entity_ref=r.code AND n.created_at > now() - interval '1 day') THEN
      PERFORM public.accounting_emit_alert('tax_due', 'Tax payable outstanding: ' || r.description, r.code || ' has an unpaid tax liability balance of KES ' || to_char(r.balance,'FM999,999,990.00') || '.', r.code, 'Warning');
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END; $$;
GRANT EXECUTE ON FUNCTION public.accounting_run_alert_scan() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 12. RLS & grants for new objects
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounting_approval_rules','accounting_report_access_logs','accounting_bank_transactions',
    'accounting_documents','accounting_notification_logs'
  ] LOOP
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "%s read" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "%s read" ON public.%I FOR SELECT TO authenticated USING (public.can(''accounting.view'') OR public.can(''accounting.reports'') OR public.can(''accounting.audit'') OR public.can(''accounting.manage''))', t, t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.accounting_approval_rules,
  public.accounting_report_access_logs,
  public.accounting_bank_transactions,
  public.accounting_documents,
  public.accounting_notification_logs
TO authenticated;

DROP POLICY IF EXISTS "accounting_bank_transactions write" ON public.accounting_bank_transactions;
CREATE POLICY "accounting_bank_transactions write" ON public.accounting_bank_transactions FOR ALL TO authenticated
  USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));

DROP POLICY IF EXISTS "accounting_documents write" ON public.accounting_documents;
CREATE POLICY "accounting_documents write" ON public.accounting_documents FOR ALL TO authenticated
  USING (public.can('accounting.create') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.create') OR public.can('accounting.manage'));

DROP POLICY IF EXISTS "accounting_approval_rules manage" ON public.accounting_approval_rules;
CREATE POLICY "accounting_approval_rules manage" ON public.accounting_approval_rules FOR ALL TO authenticated
  USING (public.can('accounting.manage')) WITH CHECK (public.can('accounting.manage'));

DROP POLICY IF EXISTS "accounting_report_access_logs write" ON public.accounting_report_access_logs;
CREATE POLICY "accounting_report_access_logs write" ON public.accounting_report_access_logs FOR ALL TO authenticated
  USING (public.can('accounting.reports') OR public.can('accounting.audit') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.reports') OR public.can('accounting.audit') OR public.can('accounting.manage'));

DROP POLICY IF EXISTS "accounting_notification_logs write" ON public.accounting_notification_logs;
CREATE POLICY "accounting_notification_logs write" ON public.accounting_notification_logs FOR ALL TO authenticated
  USING (public.can('accounting.view') OR public.can('accounting.manage')) WITH CHECK (public.can('accounting.view') OR public.can('accounting.manage'));

-- Register new accounting notification module deep-link in push queue function for future rows
-- (existing queue_push_for_notification falls back to /app/notifications; explicit case added by replacing function is not required for in-app center.)

COMMIT;
