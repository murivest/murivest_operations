-- ============================================================================
-- MURIVEST - BANK AUTO-MATCH REFINEMENT
-- File: supabase/migrations/20270104000002_bank_automatch_reference_optional.sql
-- Reference matching ranks candidate matches but does not block amount/account/date matches.
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.accounting_auto_match_bank_transactions()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t record; l record; v_count integer := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public.can('accounting.create') OR public.can('accounting.manage')) THEN
    RAISE EXCEPTION 'Not authorised';
  END IF;
  FOR t IN
    SELECT * FROM public.accounting_bank_transactions
    WHERE match_status = 'unmatched'
    ORDER BY transaction_date, created_at
  LOOP
    SELECT l2.id, l2.journal_id INTO l
    FROM public.accounting_journal_lines l2
    JOIN public.accounting_journals j ON j.id = l2.journal_id AND j.status = 'posted'
    WHERE l2.account_code = t.account_code
      AND l2.debit_kes - l2.credit_kes = t.amount
      AND ABS(j.journal_date - t.transaction_date) <= 45
      AND NOT EXISTS (SELECT 1 FROM public.accounting_bank_transactions bt WHERE bt.matched_line_id = l2.id AND bt.id <> t.id)
    ORDER BY
      (CASE WHEN t.reference IS NOT NULL AND btrim(t.reference) <> '' AND (
          COALESCE(l2.reference, '') ILIKE '%' || btrim(t.reference) || '%' OR
          COALESCE(j.reference, '') ILIKE '%' || btrim(t.reference) || '%' OR
          COALESCE(j.description, '') ILIKE '%' || btrim(t.reference) || '%'
        ) THEN 0 ELSE 1 END),
      ABS(j.journal_date - t.transaction_date)
    LIMIT 1;
    IF FOUND THEN
      UPDATE public.accounting_bank_transactions
      SET matched_journal_id = l.journal_id, matched_line_id = l.id, match_status = 'matched',
          match_rule = 'amount_account_date_ranked_reference', updated_at = now()
      WHERE id = t.id;
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END; $$;
GRANT EXECUTE ON FUNCTION public.accounting_auto_match_bank_transactions() TO authenticated, service_role;

COMMIT;
