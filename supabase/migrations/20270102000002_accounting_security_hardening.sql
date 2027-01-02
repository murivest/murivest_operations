-- ============================================================================
-- MURIVEST - ACCOUNTING SECURITY HARDENING
-- File: supabase/migrations/20270102000002_accounting_security_hardening.sql
-- - Blocks direct posting/approval tampering through the data API
-- - Preserves posted journal immutability even when moving lines between journals
-- - Makes accounting_registers external upserts work with PostgREST ON CONFLICT
-- ============================================================================
BEGIN;

-- SECURITY INVOKER is deliberate: current_user must reflect the caller so direct
-- data-API writes (authenticated) can be distinguished from workflow RPCs (postgres).
CREATE OR REPLACE FUNCTION public.accounting_guard_journal_workflow()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_privileged boolean := current_user IN ('postgres', 'supabase_admin', 'service_role');
BEGIN
  IF v_privileged THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'New journals must be created as drafts.';
    END IF;
    NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.posted_by := NULL;
    NEW.posted_at := NULL;
    NEW.reversed_by := NULL;
    NEW.reversed_at := NULL;
    NEW.reversal_of := NULL;
    RETURN NEW;
  END IF;

  IF NEW.status IN ('posted', 'reversed') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Journals may only be posted or reversed through the accounting workflow.';
  END IF;
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
     OR NEW.posted_at IS DISTINCT FROM OLD.posted_at
     OR NEW.reversed_by IS DISTINCT FROM OLD.reversed_by
     OR NEW.reversed_at IS DISTINCT FROM OLD.reversed_at THEN
    RAISE EXCEPTION 'Journal approval, posting and reversal fields are system-controlled.';
  END IF;
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Journal preparer cannot be changed.';
  END IF;
  IF NEW.reversal_of IS DISTINCT FROM OLD.reversal_of
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.jv_no IS DISTINCT FROM OLD.jv_no THEN
    RAISE EXCEPTION 'Journal system keys cannot be changed directly.';
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_accounting_guard_journal_workflow ON public.accounting_journals;
CREATE TRIGGER trg_accounting_guard_journal_workflow
  BEFORE INSERT OR UPDATE ON public.accounting_journals
  FOR EACH ROW EXECUTE FUNCTION public.accounting_guard_journal_workflow();

CREATE OR REPLACE FUNCTION public.accounting_guard_posted_line()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO v_status FROM public.accounting_journals WHERE id = OLD.journal_id;
    IF v_status IN ('posted', 'reversed') THEN
      RAISE EXCEPTION 'Journal lines of posted journals are immutable.';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT status INTO v_status FROM public.accounting_journals WHERE id = NEW.journal_id;
    IF v_status IN ('posted', 'reversed') THEN
      RAISE EXCEPTION 'Journal lines of posted journals are immutable.';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END; $$;

DROP TRIGGER IF EXISTS trg_accounting_guard_posted_line ON public.accounting_journal_lines;
CREATE TRIGGER trg_accounting_guard_posted_line
  BEFORE UPDATE OR DELETE ON public.accounting_journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.accounting_guard_posted_line();

-- Registers: replace the partial index with a full unique constraint so
-- PostgREST upsert(onConflict: 'register_type,external_id') works.
DROP INDEX IF EXISTS public.uq_accounting_registers_external;
ALTER TABLE public.accounting_registers
  DROP CONSTRAINT IF EXISTS accounting_registers_register_type_external_id_key;
ALTER TABLE public.accounting_registers
  ADD CONSTRAINT accounting_registers_register_type_external_id_key UNIQUE (register_type, external_id);

COMMIT;
