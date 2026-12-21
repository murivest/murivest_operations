-- ============================================================================
-- MURIVEST — SECURE EMAIL ALIASES, MICROSOFT STORAGE & SANITY PORTFOLIO
-- Run after 20261221000001_dual_email_institutional_features.sql.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. EMAIL ALIASES — profiles.email remains the Supabase Auth identity.
--    staff_login_aliases is maintained by one protected profile sync function.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_login_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alias_email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_login_aliases_email_format CHECK (
    alias_email = lower(btrim(alias_email))
    AND position('@' IN alias_email) > 1
  ),
  CONSTRAINT staff_login_aliases_user_unique UNIQUE (user_id),
  CONSTRAINT staff_login_aliases_email_unique UNIQUE (alias_email)
);

REVOKE ALL ON public.staff_login_aliases FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_login_aliases TO service_role;
ALTER TABLE public.staff_login_aliases ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_secondary_email_lower
  ON public.profiles (lower(btrim(secondary_email)))
  WHERE NULLIF(btrim(secondary_email), '') IS NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_profile_email_alias()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _alias text := NULLIF(lower(btrim(NEW.secondary_email)), '');
  _primary text := NULLIF(lower(btrim(NEW.email)), '');
BEGIN
  NEW.secondary_email := _alias;

  IF _alias IS NOT NULL THEN
    IF _primary IS NULL OR _alias = _primary THEN
      RAISE EXCEPTION 'The secondary email must be different from the primary work email.';
    END IF;
    IF position('@' IN _alias) <= 1 THEN
      RAISE EXCEPTION 'Enter a valid secondary email address.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id <> NEW.id AND lower(btrim(p.email)) = _alias
    ) THEN
      RAISE EXCEPTION 'This email is already assigned as another staff member''s primary email.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.staff_login_aliases a
      WHERE a.user_id <> NEW.id AND a.alias_email = _alias
    ) THEN
      RAISE EXCEPTION 'This email is already assigned to another staff member.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS t_profiles_validate_email_alias ON public.profiles;
CREATE TRIGGER t_profiles_validate_email_alias
  BEFORE INSERT OR UPDATE OF email, secondary_email ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.validate_profile_email_alias();

CREATE OR REPLACE FUNCTION public.sync_profile_email_alias()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _alias text := NULLIF(lower(btrim(NEW.secondary_email)), '');
BEGIN
  IF _alias IS NULL THEN
    DELETE FROM public.staff_login_aliases WHERE user_id = NEW.id;
  ELSE
    INSERT INTO public.staff_login_aliases (user_id, alias_email)
    VALUES (NEW.id, _alias)
    ON CONFLICT (user_id) DO UPDATE
      SET alias_email = EXCLUDED.alias_email, updated_at = now();
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS t_profiles_sync_email_alias ON public.profiles;
CREATE TRIGGER t_profiles_sync_email_alias
  AFTER INSERT OR UPDATE OF secondary_email ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_email_alias();

INSERT INTO public.staff_login_aliases (user_id, alias_email)
SELECT p.id, lower(btrim(p.secondary_email))
FROM public.profiles p
WHERE NULLIF(btrim(p.secondary_email), '') IS NOT NULL
ON CONFLICT (user_id) DO UPDATE
  SET alias_email = EXCLUDED.alias_email, updated_at = now();

ALTER TABLE public.email_queue ADD COLUMN IF NOT EXISTS recipient_kind text;
UPDATE public.email_queue
SET recipient_kind = CASE WHEN recipient_id IS NULL THEN 'external' ELSE 'staff_account' END
WHERE recipient_kind IS NULL;
ALTER TABLE public.email_queue ALTER COLUMN recipient_kind SET DEFAULT 'external';
ALTER TABLE public.email_queue ALTER COLUMN recipient_kind SET NOT NULL;
ALTER TABLE public.email_queue DROP CONSTRAINT IF EXISTS email_queue_recipient_kind_check;
ALTER TABLE public.email_queue ADD CONSTRAINT email_queue_recipient_kind_check
  CHECK (recipient_kind IN ('external', 'staff_account'));

-- This function intentionally queues both addresses. General and per-type
-- preferences are enforced by the send-email worker, not lost by treating the
-- secondary address as an external recipient.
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
      SELECT NULLIF(btrim(_profile.secondary_email), '')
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

CREATE OR REPLACE FUNCTION public.queue_email_notification(
  _recipient_id uuid,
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
BEGIN
  PERFORM public.queue_email_to_staff_both(_recipient_id, _type, _title, _body, _module, _record_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.queue_email_to_staff_both(uuid, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.queue_email_to_staff_both(uuid, text, text, text, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. MICROSOFT OAUTH TRANSACTIONS AND ONEDRIVE STORAGE
--    Tokens and OAuth verifiers are encrypted by the application server.
--    Credentials and OAuth transactions have no authenticated-role grants.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.microsoft_oauth_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempt_secret_hash text NOT NULL,
  state_hash text NOT NULL UNIQUE,
  code_verifier_encrypted text NOT NULL,
  return_to text NOT NULL DEFAULT '/app/company-files',
  expires_at timestamptz NOT NULL,
  started_at timestamptz,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.microsoft_oauth_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.microsoft_oauth_attempts TO service_role;
ALTER TABLE public.microsoft_oauth_attempts ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_microsoft_oauth_attempts_expiry
  ON public.microsoft_oauth_attempts(expires_at) WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.storage_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'microsoft' CHECK (provider = 'microsoft'),
  connected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  microsoft_account_id text NOT NULL,
  microsoft_tenant_id text,
  account_email text,
  account_display_name text,
  drive_id text,
  drive_name text,
  root_item_id text,
  root_path text,
  scopes text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'degraded', 'disconnected')),
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, microsoft_account_id)
);
GRANT SELECT ON public.storage_connections TO authenticated;
GRANT ALL ON public.storage_connections TO service_role;
ALTER TABLE public.storage_connections ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS t_storage_connections_updated ON public.storage_connections;
CREATE TRIGGER t_storage_connections_updated BEFORE UPDATE ON public.storage_connections
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.storage_connection_credentials (
  connection_id uuid PRIMARY KEY REFERENCES public.storage_connections(id) ON DELETE CASCADE,
  access_token_encrypted text NOT NULL,
  refresh_token_encrypted text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.storage_connection_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.storage_connection_credentials TO service_role;
ALTER TABLE public.storage_connection_credentials ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS t_storage_connection_credentials_updated ON public.storage_connection_credentials;
CREATE TRIGGER t_storage_connection_credentials_updated BEFORE UPDATE ON public.storage_connection_credentials
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.storage_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.storage_connections(id) ON DELETE CASCADE,
  drive_item_id text NOT NULL,
  parent_file_id uuid REFERENCES public.storage_files(id) ON DELETE SET NULL,
  parent_drive_item_id text,
  name text NOT NULL,
  item_kind text NOT NULL CHECK (item_kind IN ('file', 'folder')),
  extension text,
  path text,
  mime_type text,
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  web_url text,
  etag text,
  created_by_name text,
  created_by_email text,
  last_modified_by_name text,
  last_modified_by_email text,
  remote_created_at timestamptz,
  remote_modified_at timestamptz,
  synced_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, drive_item_id)
);
GRANT SELECT ON public.storage_files TO authenticated;
GRANT ALL ON public.storage_files TO service_role;
ALTER TABLE public.storage_files ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS t_storage_files_updated ON public.storage_files;
CREATE TRIGGER t_storage_files_updated BEFORE UPDATE ON public.storage_files
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE INDEX IF NOT EXISTS idx_storage_files_parent ON public.storage_files(parent_file_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_storage_files_connection_parent ON public.storage_files(connection_id, parent_drive_item_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_storage_files_name ON public.storage_files(lower(name));

CREATE TABLE IF NOT EXISTS public.storage_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  file_id uuid REFERENCES public.storage_files(id) ON DELETE CASCADE,
  folder_id uuid REFERENCES public.storage_files(id) ON DELETE CASCADE,
  can_view boolean NOT NULL DEFAULT true,
  can_upload boolean NOT NULL DEFAULT false,
  can_edit boolean NOT NULL DEFAULT false,
  can_delete boolean NOT NULL DEFAULT false,
  can_download boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT storage_permissions_exactly_one_item CHECK (num_nonnulls(file_id, folder_id) = 1),
  CONSTRAINT storage_permissions_folder_is_folder CHECK (folder_id IS NULL OR file_id IS NULL)
);
GRANT SELECT ON public.storage_permissions TO authenticated;
GRANT ALL ON public.storage_permissions TO service_role;
ALTER TABLE public.storage_permissions ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS t_storage_permissions_updated ON public.storage_permissions;
CREATE TRIGGER t_storage_permissions_updated BEFORE UPDATE ON public.storage_permissions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE UNIQUE INDEX IF NOT EXISTS uq_storage_permissions_file
  ON public.storage_permissions(user_id, file_id) WHERE file_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_storage_permissions_folder
  ON public.storage_permissions(user_id, folder_id) WHERE folder_id IS NOT NULL;

-- The closest user permission overrides the default role permission and
-- inherited folder permissions. This same function is used by RLS and APIs.
CREATE OR REPLACE FUNCTION public.storage_user_can(
  _user_id uuid,
  _file_id uuid,
  _action text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _base_permission text;
  _file record;
  _permission record;
  _allowed boolean;
BEGIN
  IF _user_id IS NULL OR _file_id IS NULL THEN RETURN false; END IF;
  IF _action NOT IN ('view', 'download', 'upload', 'edit', 'delete') THEN RETURN false; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = _user_id AND p.active = true
  ) THEN RETURN false; END IF;

  IF public.has_permission(_user_id, 'files.manage') THEN RETURN true; END IF;

  _base_permission := CASE WHEN _action IN ('view', 'download') THEN 'files.view' ELSE 'files.contribute' END;
  _allowed := public.has_permission(_user_id, _base_permission);

  SELECT * INTO _file FROM public.storage_files f
  WHERE f.id = _file_id AND f.deleted_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;

  WITH RECURSIVE ancestry AS (
    SELECT f.id, f.parent_file_id, 0 AS depth
    FROM public.storage_files f WHERE f.id = _file.id
    UNION ALL
    SELECT parent.id, parent.parent_file_id, ancestry.depth + 1
    FROM public.storage_files parent
    JOIN ancestry ON parent.id = ancestry.parent_file_id
    WHERE ancestry.depth < 32
  )
  SELECT p.* INTO _permission
  FROM ancestry a
  JOIN public.storage_permissions p
    ON p.user_id = _user_id AND (p.file_id = a.id OR p.folder_id = a.id)
  ORDER BY a.depth ASC, p.updated_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN CASE _action
      WHEN 'view' THEN _permission.can_view
      WHEN 'download' THEN _permission.can_view AND _permission.can_download
      WHEN 'upload' THEN _permission.can_view AND _permission.can_upload
      WHEN 'edit' THEN _permission.can_view AND _permission.can_edit
      WHEN 'delete' THEN _permission.can_view AND _permission.can_delete
      ELSE false
    END;
  END IF;

  RETURN _allowed;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.storage_user_can(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_user_can(uuid, uuid, text) TO authenticated, service_role;

DROP POLICY IF EXISTS "storage_connections read" ON public.storage_connections;
CREATE POLICY "storage_connections read" ON public.storage_connections
  FOR SELECT TO authenticated
  USING (status <> 'disconnected' AND public.has_permission(auth.uid(), 'files.view'));

DROP POLICY IF EXISTS "storage_files read" ON public.storage_files;
CREATE POLICY "storage_files read" ON public.storage_files
  FOR SELECT TO authenticated
  USING (public.storage_user_can(auth.uid(), id, 'view'));

DROP POLICY IF EXISTS "storage_permissions read" ON public.storage_permissions;
CREATE POLICY "storage_permissions read" ON public.storage_permissions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('files.permissions'));

CREATE TABLE IF NOT EXISTS public.storage_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid REFERENCES public.storage_connections(id) ON DELETE SET NULL,
  file_id uuid REFERENCES public.storage_files(id) ON DELETE SET NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  item_name text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.storage_audit_logs TO authenticated;
GRANT ALL ON public.storage_audit_logs TO service_role;
ALTER TABLE public.storage_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "storage_audit_logs read" ON public.storage_audit_logs;
CREATE POLICY "storage_audit_logs read" ON public.storage_audit_logs
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('files.audit'));
CREATE INDEX IF NOT EXISTS idx_storage_audit_file ON public.storage_audit_logs(file_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_storage_audit_connection ON public.storage_audit_logs(connection_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.storage_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.storage_connections(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  job_type text NOT NULL DEFAULT 'folder_listing',
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  drive_item_id text,
  item_count integer NOT NULL DEFAULT 0,
  error_message text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
GRANT SELECT ON public.storage_sync_jobs TO authenticated;
GRANT ALL ON public.storage_sync_jobs TO service_role;
ALTER TABLE public.storage_sync_jobs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "storage_sync_jobs read" ON public.storage_sync_jobs;
CREATE POLICY "storage_sync_jobs read" ON public.storage_sync_jobs
  FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.can('files.manage'));

-- ---------------------------------------------------------------------------
-- 3. READ-ONLY IMPORTED SANITY PROPERTY PORTFOLIO
--    Separate from public.properties; no imported editor can alter local data.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.sanity_property_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key text NOT NULL UNIQUE,
  display_name text NOT NULL,
  project_id text NOT NULL,
  dataset text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  last_sync_started_at timestamptz,
  last_sync_completed_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.sanity_property_sources TO authenticated;
GRANT ALL ON public.sanity_property_sources TO service_role;
ALTER TABLE public.sanity_property_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sanity_property_sources read" ON public.sanity_property_sources;
CREATE POLICY "sanity_property_sources read" ON public.sanity_property_sources
  FOR SELECT TO authenticated USING (public.can('properties.view'));
DROP TRIGGER IF EXISTS t_sanity_property_sources_updated ON public.sanity_property_sources;
CREATE TRIGGER t_sanity_property_sources_updated BEFORE UPDATE ON public.sanity_property_sources
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.imported_properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES public.sanity_property_sources(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  dataset text NOT NULL,
  document_id text NOT NULL,
  document_type text NOT NULL CHECK (document_type IN ('opportunity', 'auctionProperty', 'property', 'ukProperty', 'uaeProperty', 'sgProperty', 'usProperty')),
  slug text,
  title text NOT NULL,
  status text,
  listing_type text,
  access_tier text,
  country text,
  region text,
  city text,
  district text,
  location text,
  asset_class text,
  deal_structure text,
  summary text,
  description jsonb,
  investment_rationale jsonb,
  key_risks jsonb,
  key_highlights jsonb,
  price_amount numeric,
  price_currency text,
  price_basis text,
  guide_price text,
  reserve_price text,
  investment_size_min numeric,
  investment_size_max numeric,
  financials jsonb NOT NULL DEFAULT '{}'::jsonb,
  lease_profile jsonb NOT NULL DEFAULT '[]'::jsonb,
  facts jsonb NOT NULL DEFAULT '{}'::jsonb,
  conditions_of_sale jsonb NOT NULL DEFAULT '{}'::jsonb,
  coordinates jsonb,
  images jsonb NOT NULL DEFAULT '[]'::jsonb,
  attribution jsonb NOT NULL DEFAULT '{}'::jsonb,
  public_detail_url text,
  auction_url text,
  auction_date timestamptz,
  reference_code text,
  tenure text,
  size_text text,
  published boolean,
  featured boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  remote_created_at timestamptz,
  remote_updated_at timestamptz,
  synced_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, dataset, document_type, document_id)
);
GRANT SELECT ON public.imported_properties TO authenticated;
GRANT ALL ON public.imported_properties TO service_role;
ALTER TABLE public.imported_properties ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "imported_properties read" ON public.imported_properties;
CREATE POLICY "imported_properties read" ON public.imported_properties
  FOR SELECT TO authenticated
  USING (is_active = true AND public.can('properties.view'));
DROP TRIGGER IF EXISTS t_imported_properties_updated ON public.imported_properties;
CREATE TRIGGER t_imported_properties_updated BEFORE UPDATE ON public.imported_properties
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE INDEX IF NOT EXISTS idx_imported_properties_source ON public.imported_properties(source_id, is_active);
CREATE INDEX IF NOT EXISTS idx_imported_properties_country ON public.imported_properties(country);
CREATE INDEX IF NOT EXISTS idx_imported_properties_price ON public.imported_properties(price_currency, price_amount);
CREATE INDEX IF NOT EXISTS idx_imported_properties_status ON public.imported_properties(status);

CREATE TABLE IF NOT EXISTS public.property_import_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid REFERENCES public.sanity_property_sources(id) ON DELETE SET NULL,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'completed_with_errors', 'failed')),
  fetched_count integer NOT NULL DEFAULT 0,
  upserted_count integer NOT NULL DEFAULT 0,
  deactivated_count integer NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
GRANT SELECT ON public.property_import_runs TO authenticated;
GRANT ALL ON public.property_import_runs TO service_role;
ALTER TABLE public.property_import_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "property_import_runs read" ON public.property_import_runs;
CREATE POLICY "property_import_runs read" ON public.property_import_runs
  FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.can('properties.import'));

-- ---------------------------------------------------------------------------
-- 4. PERMISSIONS FOR NAVIGATION AND SERVER-SIDE ACCESS CHECKS
-- ---------------------------------------------------------------------------

INSERT INTO public.role_permissions (role, permission) VALUES
  ('managing_director','files.view'),
  ('managing_director','files.contribute'),
  ('managing_director','files.manage'),
  ('managing_director','files.permissions'),
  ('managing_director','files.audit'),
  ('managing_director','properties.import'),
  ('managing_director','properties.view'),
  ('secretariat','files.view'),
  ('secretariat','files.contribute'),
  ('secretariat','properties.view'),
  ('capital_advisor','files.view'),
  ('capital_advisor','properties.view'),
  ('junior_capital_advisor','files.view'),
  ('senior_advisor','files.view'),
  ('country_office_manager','files.view'),
  ('country_office_manager','files.contribute'),
  ('operations_administrator','files.view'),
  ('operations_administrator','files.contribute'),
  ('operations_administrator','files.manage'),
  ('operations_administrator','files.permissions'),
  ('operations_administrator','files.audit'),
  ('operations_administrator','properties.import'),
  ('managing_director','targets.manage'),
  ('operations_administrator','targets.manage'),
  ('operations_administrator','targets.view'),
  ('operations_administrator','documents.manage'),
  ('operations_administrator','contracts.manage'),
  ('operations_administrator','vendors.manage'),
  ('operations_administrator','procurement.manage'),
  ('operations_administrator','projects.manage'),
  ('operations_administrator','compliance.manage'),
  ('operations_administrator','helpdesk.manage'),
  ('operations_administrator','expenses.manage'),
  ('operations_administrator','time.manage')
ON CONFLICT (role, permission) DO NOTHING;

-- Staff target records belong to their role; progress is visible to its owner
-- and target managers, while only managers may edit it.
DROP POLICY IF EXISTS "staff_target_progress read" ON public.staff_target_progress;
CREATE POLICY "staff_target_progress read" ON public.staff_target_progress
  FOR SELECT TO authenticated
  USING (staff_id = auth.uid() OR public.can('targets.manage'));

DROP POLICY IF EXISTS "staff_target_progress manage" ON public.staff_target_progress;
CREATE POLICY "staff_target_progress manage" ON public.staff_target_progress
  FOR ALL TO authenticated
  USING (public.can('targets.manage'))
  WITH CHECK (public.can('targets.manage'));

ALTER TABLE public.staff_targets DROP CONSTRAINT IF EXISTS staff_targets_period_check;
ALTER TABLE public.staff_targets ADD CONSTRAINT staff_targets_period_check
  CHECK (period_end >= period_start AND target_value >= 0);
ALTER TABLE public.staff_target_progress DROP CONSTRAINT IF EXISTS staff_target_progress_period_check;
ALTER TABLE public.staff_target_progress ADD CONSTRAINT staff_target_progress_period_check
  CHECK (period_end >= period_start AND actual_value >= 0);

-- Keep staff-owned records private to the owner unless the viewer manages that
-- function. This fixes the overly broad initial institutional read policies.
DROP POLICY IF EXISTS "help_desk_tickets read" ON public.help_desk_tickets;
CREATE POLICY "help_desk_tickets read" ON public.help_desk_tickets
  FOR SELECT TO authenticated
  USING (requester_id = auth.uid() OR assignee_id = auth.uid() OR public.can('helpdesk.manage'));
DROP POLICY IF EXISTS "help_desk_tickets create" ON public.help_desk_tickets;
CREATE POLICY "help_desk_tickets create" ON public.help_desk_tickets
  FOR INSERT TO authenticated
  WITH CHECK (requester_id = auth.uid());
DROP POLICY IF EXISTS "help_desk_tickets update own" ON public.help_desk_tickets;

DROP POLICY IF EXISTS "expense_claims read" ON public.expense_claims;
CREATE POLICY "expense_claims read" ON public.expense_claims
  FOR SELECT TO authenticated
  USING (staff_id = auth.uid() OR public.can('expenses.manage'));
DROP POLICY IF EXISTS "expense_claims create" ON public.expense_claims;
CREATE POLICY "expense_claims create" ON public.expense_claims
  FOR INSERT TO authenticated
  WITH CHECK (staff_id = auth.uid());
DROP POLICY IF EXISTS "expense_claims update own" ON public.expense_claims;
CREATE POLICY "expense_claims update own" ON public.expense_claims
  FOR UPDATE TO authenticated
  USING ((staff_id = auth.uid() AND status = 'submitted') OR public.can('expenses.manage'))
  WITH CHECK ((staff_id = auth.uid() AND status = 'submitted') OR public.can('expenses.manage'));

DROP POLICY IF EXISTS "time_entries read" ON public.time_entries;
CREATE POLICY "time_entries read" ON public.time_entries
  FOR SELECT TO authenticated
  USING (staff_id = auth.uid() OR public.can('time.manage'));
DROP POLICY IF EXISTS "time_entries create" ON public.time_entries;
CREATE POLICY "time_entries create" ON public.time_entries
  FOR INSERT TO authenticated
  WITH CHECK (staff_id = auth.uid());
DROP POLICY IF EXISTS "time_entries update own" ON public.time_entries;
CREATE POLICY "time_entries update own" ON public.time_entries
  FOR UPDATE TO authenticated
  USING ((staff_id = auth.uid() AND status IN ('draft', 'rejected')) OR public.can('time.manage'))
  WITH CHECK ((staff_id = auth.uid() AND status IN ('draft', 'submitted', 'rejected')) OR public.can('time.manage'));

DROP POLICY IF EXISTS "company_documents read" ON public.company_documents;
CREATE POLICY "company_documents read" ON public.company_documents
  FOR SELECT TO authenticated
  USING (
    is_active = true AND deleted_at IS NULL AND (
      (access_level = 'all_staff' AND public.is_staff())
      OR (access_level = 'md_only' AND public.has_role(auth.uid(), 'managing_director'))
      OR public.can('documents.manage')
    )
  );

DROP POLICY IF EXISTS "board_meetings read" ON public.board_meetings;
CREATE POLICY "board_meetings read" ON public.board_meetings
  FOR SELECT TO authenticated
  USING (public.can('board.view') AND deleted_at IS NULL);

COMMENT ON TABLE public.staff_login_aliases IS 'Private alternate staff sign-in addresses; the primary Supabase Auth password is reused.';
COMMENT ON TABLE public.storage_connection_credentials IS 'Server-only AES-GCM encrypted Microsoft access and refresh tokens.';
COMMENT ON TABLE public.storage_files IS 'Synchronised live OneDrive item metadata; remote content remains in Microsoft OneDrive.';
COMMENT ON TABLE public.imported_properties IS 'Read-only, provenance-preserving property records imported from configured Sanity projects.';
