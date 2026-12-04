DO $$
DECLARE
  cap_trigger record;
BEGIN
  FOR cap_trigger IN
    SELECT
      table_namespace.nspname AS schema_name,
      deal_table.relname AS table_name,
      deal_trigger.tgname AS trigger_name
    FROM pg_trigger AS deal_trigger
    JOIN pg_class AS deal_table ON deal_table.oid = deal_trigger.tgrelid
    JOIN pg_namespace AS table_namespace ON table_namespace.oid = deal_table.relnamespace
    WHERE table_namespace.nspname = 'public'
      AND deal_table.relname = 'deals'
      AND NOT deal_trigger.tgisinternal
      AND (
        pg_get_functiondef(deal_trigger.tgfoid)
          ILIKE '%cap allowed for a deal led by rank%'
        OR (
          pg_get_functiondef(deal_trigger.tgfoid) ILIKE '%commission_rate%'
          AND pg_get_functiondef(deal_trigger.tgfoid) ILIKE '%rank%'
          AND pg_get_functiondef(deal_trigger.tgfoid) ILIKE '%cap%'
        )
      )
  LOOP
    EXECUTE format(
      'DROP TRIGGER %I ON %I.%I',
      cap_trigger.trigger_name,
      cap_trigger.schema_name,
      cap_trigger.table_name
    );
  END LOOP;
END;
$$;

DO $$
DECLARE
  cap_constraint record;
BEGIN
  FOR cap_constraint IN
    SELECT constraint_row.conname AS constraint_name
    FROM pg_constraint AS constraint_row
    WHERE constraint_row.conrelid = 'public.deals'::regclass
      AND constraint_row.contype = 'c'
      AND pg_get_constraintdef(constraint_row.oid) ILIKE '%commission_rate%'
      AND pg_get_constraintdef(constraint_row.oid) LIKE '%<%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.deals DROP CONSTRAINT %I',
      cap_constraint.constraint_name
    );
  END LOOP;
END;
$$;
