-- ============================================================================
-- MURIVEST — DUAL EMAIL ACCOUNTS + INSTITUTIONAL INTERNAL SITE FEATURES
--
-- 1. Dual email accounts:
--    - profiles.secondary_email: optional second email (e.g. Gmail) that can
--      also be used to sign in with the same password.
--    - Login: user enters either primary or secondary email + password.
--      If the entered email matches a secondary_email, the system resolves to
--      the primary email and signs in with that.
--    - Notifications/alerts are queued for BOTH the primary and secondary
--      email addresses of the staff member.
--
-- 2. Institutional internal site sections (new tabs/modules):
--    - Document Management (company_documents): policies, SOPs, contracts,
--      templates with versioning and access control.
--    - Contract Management (contracts): vendor/client contracts, expiry
--      tracking, renewal reminders.
--    - Vendor / Procurement (vendors): supplier register, PO tracking,
--      performance ratings.
--    - Project Management (projects): internal initiatives, milestones,
--      staff assignments, budget tracking.
--    - Compliance & Regulatory (compliance_items): regulatory obligations,
--      filing deadlines, audit evidence.
--    - Help Desk / IT Support (help_desk_tickets): internal support tickets.
--    - Expense Claims (expense_claims): staff expense submission & approval.
--    - Time & Attendance (time_entries): clock-in/out, timesheet approval.
--    - Board & Committee (board_meetings): meeting packs, minutes, actions.
--    - Staff Directory (staff_directory): enhanced org chart & contact info.
--
-- 3. Staff performance targets (dashboard):
--    - staff_targets: per-role, per-period KPI targets (inquiries, calls,
--      appointments, properties reviewed, tasks completed on time, training
--      completion, revenue, follow-up response time).
--    - staff_target_progress: actuals recorded against targets.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. DUAL EMAIL: secondary email on profiles
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS secondary_email text;

-- Index so login-by-secondary-email lookups are fast
CREATE INDEX IF NOT EXISTS idx_profiles_secondary_email
  ON public.profiles (secondary_email) WHERE secondary_email IS NOT NULL;

-- Self-update policy already covers secondary_email (id = auth.uid()).
-- Managers can also update via existing 'users.manage' policy.

-- ---------------------------------------------------------------------------
-- 2. INSTITUTIONAL INTERNAL SITE TABLES
-- ---------------------------------------------------------------------------

-- Document management (policies, SOPs, contracts, templates)
CREATE TABLE IF NOT EXISTS public.company_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL, -- 'policy','sop','contract','template','form','guide'
  version text NOT NULL DEFAULT '1.0',
  status text NOT NULL DEFAULT 'draft', -- 'draft','review','approved','published','archived'
  file_url text,
  file_name text,
  file_size integer,
  mime_type text,
  description text,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  effective_from date,
  review_due date,
  access_level text NOT NULL DEFAULT 'all_staff', -- 'all_staff','md_only','role_based'
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.company_documents TO authenticated;
GRANT ALL ON public.company_documents TO service_role;
ALTER TABLE public.company_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company_documents read" ON public.company_documents FOR SELECT TO authenticated
  USING (is_active = true AND public.is_staff());
CREATE POLICY "company_documents manage" ON public.company_documents FOR ALL TO authenticated
  USING (public.can('documents.manage')) WITH CHECK (public.can('documents.manage'));
CREATE TRIGGER t_company_documents_updated BEFORE UPDATE ON public.company_documents
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Document version history
CREATE TABLE IF NOT EXISTS public.company_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.company_documents(id) ON DELETE CASCADE,
  version text NOT NULL,
  file_url text,
  change_note text,
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.company_document_versions TO authenticated;
GRANT ALL ON public.company_document_versions TO service_role;
ALTER TABLE public.company_document_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company_document_versions read" ON public.company_document_versions FOR SELECT TO authenticated
  USING (public.is_staff());

-- Contracts (vendor/client contracts, expiry tracking)
CREATE TABLE IF NOT EXISTS public.contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  counter_party text NOT NULL,
  contract_type text NOT NULL, -- 'vendor','client','employment','lease','service'
  status text NOT NULL DEFAULT 'active', -- 'draft','active','expired','terminated','renewal_pending'
  value numeric,
  currency text DEFAULT 'KES',
  start_date date,
  end_date date,
  renewal_notice_days integer DEFAULT 30,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  file_url text,
  description text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.contracts TO authenticated;
GRANT ALL ON public.contracts TO service_role;
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "contracts read" ON public.contracts FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "contracts manage" ON public.contracts FOR ALL TO authenticated
  USING (public.can('contracts.manage')) WITH CHECK (public.can('contracts.manage'));
CREATE TRIGGER t_contracts_updated BEFORE UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Vendors / Procurement
CREATE TABLE IF NOT EXISTS public.vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  contact_name text,
  contact_email text,
  contact_phone text,
  category text, -- 'IT','property','legal','marketing','office_supplies'
  status text NOT NULL DEFAULT 'active', -- 'active','inactive','blacklisted'
  rating integer CHECK (rating >= 1 AND rating <= 5),
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.vendors TO authenticated;
GRANT ALL ON public.vendors TO service_role;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
CREATE POLICY "vendors read" ON public.vendors FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "vendors manage" ON public.vendors FOR ALL TO authenticated
  USING (public.can('vendors.manage')) WITH CHECK (public.can('vendors.manage'));
CREATE TRIGGER t_vendors_updated BEFORE UPDATE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Purchase orders
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number text NOT NULL UNIQUE,
  vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft', -- 'draft','sent','approved','received','cancelled'
  total_amount numeric,
  currency text DEFAULT 'KES',
  ordered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  expected_delivery date,
  received_date date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.purchase_orders TO authenticated;
GRANT ALL ON public.purchase_orders TO service_role;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "purchase_orders read" ON public.purchase_orders FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "purchase_orders manage" ON public.purchase_orders FOR ALL TO authenticated
  USING (public.can('procurement.manage')) WITH CHECK (public.can('procurement.manage'));
CREATE TRIGGER t_purchase_orders_updated BEFORE UPDATE ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Projects / Internal initiatives
CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'planning', -- 'planning','active','on_hold','completed','cancelled'
  priority public.priority_level NOT NULL DEFAULT 'normal',
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  start_date date,
  target_end_date date,
  actual_end_date date,
  budget numeric,
  currency text DEFAULT 'KES',
  spent numeric DEFAULT 0,
  progress_percent integer DEFAULT 0 CHECK (progress_percent >= 0 AND progress_percent <= 100),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.projects TO authenticated;
GRANT ALL ON public.projects TO service_role;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "projects read" ON public.projects FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "projects manage" ON public.projects FOR ALL TO authenticated
  USING (public.can('projects.manage')) WITH CHECK (public.can('projects.manage'));
CREATE TRIGGER t_projects_updated BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Project team assignments
CREATE TABLE IF NOT EXISTS public.project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member', -- 'lead','member','reviewer'
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id)
);
GRANT SELECT, INSERT, DELETE ON public.project_members TO authenticated;
GRANT ALL ON public.project_members TO service_role;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "project_members read" ON public.project_members FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "project_members manage" ON public.project_members FOR ALL TO authenticated
  USING (public.can('projects.manage')) WITH CHECK (public.can('projects.manage'));

-- Compliance & regulatory items
CREATE TABLE IF NOT EXISTS public.compliance_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  regulation text NOT NULL, -- e.g. 'Data Protection Act', 'Tax compliance', 'Company Act'
  category text NOT NULL, -- 'filing','audit','license','reporting','training'
  frequency text NOT NULL, -- 'monthly','quarterly','annually','one_off','event_driven'
  due_date date,
  next_due_date date,
  status text NOT NULL DEFAULT 'pending', -- 'pending','in_progress','completed','overdue','not_applicable'
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  evidence_url text,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.compliance_items TO authenticated;
GRANT ALL ON public.compliance_items TO service_role;
ALTER TABLE public.compliance_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "compliance_items read" ON public.compliance_items FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "compliance_items manage" ON public.compliance_items FOR ALL TO authenticated
  USING (public.can('compliance.manage')) WITH CHECK (public.can('compliance.manage'));
CREATE TRIGGER t_compliance_items_updated BEFORE UPDATE ON public.compliance_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Help desk / IT support tickets
CREATE TABLE IF NOT EXISTS public.help_desk_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL,
  category text NOT NULL, -- 'it','hr','facilities','finance','software'
  priority public.priority_level NOT NULL DEFAULT 'normal',
  status text NOT NULL DEFAULT 'open', -- 'open','in_progress','waiting','resolved','closed'
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  assignee_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  resolution_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.help_desk_tickets TO authenticated;
GRANT ALL ON public.help_desk_tickets TO service_role;
ALTER TABLE public.help_desk_tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "help_desk_tickets read" ON public.help_desk_tickets FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "help_desk_tickets manage" ON public.help_desk_tickets FOR ALL TO authenticated
  USING (public.can('helpdesk.manage')) WITH CHECK (public.can('helpdesk.manage'));
CREATE TRIGGER t_help_desk_tickets_updated BEFORE UPDATE ON public.help_desk_tickets
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Expense claims
CREATE TABLE IF NOT EXISTS public.expense_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_number text NOT NULL UNIQUE,
  staff_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  category text NOT NULL, -- 'travel','accommodation','meals','supplies','other'
  amount numeric NOT NULL,
  currency text DEFAULT 'KES',
  claim_date date NOT NULL,
  status text NOT NULL DEFAULT 'submitted', -- 'submitted','approved','rejected','paid'
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  paid_at timestamptz,
  receipt_url text,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.expense_claims TO authenticated;
GRANT ALL ON public.expense_claims TO service_role;
ALTER TABLE public.expense_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "expense_claims read" ON public.expense_claims FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "expense_claims manage" ON public.expense_claims FOR ALL TO authenticated
  USING (public.can('expenses.manage')) WITH CHECK (public.can('expenses.manage'));
CREATE TRIGGER t_expense_claims_updated BEFORE UPDATE ON public.expense_claims
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Time & attendance entries
CREATE TABLE IF NOT EXISTS public.time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  entry_date date NOT NULL,
  clock_in timestamptz,
  clock_out timestamptz,
  break_minutes integer DEFAULT 0,
  status text NOT NULL DEFAULT 'draft', -- 'draft','submitted','approved','rejected'
  notes text,
  submitted_at timestamptz,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.time_entries TO authenticated;
GRANT ALL ON public.time_entries TO service_role;
ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "time_entries read" ON public.time_entries FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "time_entries manage" ON public.time_entries FOR ALL TO authenticated
  USING (public.can('time.manage')) WITH CHECK (public.can('time.manage'));
CREATE TRIGGER t_time_entries_updated BEFORE UPDATE ON public.time_entries
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Board & committee meetings
CREATE TABLE IF NOT EXISTS public.board_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  meeting_type text NOT NULL DEFAULT 'board', -- 'board','committee','exco','staff'
  scheduled_at timestamptz NOT NULL,
  location text,
  agenda text,
  minutes_url text,
  pack_url text,
  status text NOT NULL DEFAULT 'scheduled', -- 'scheduled','in_progress','completed','cancelled'
  organiser_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.board_meetings TO authenticated;
GRANT ALL ON public.board_meetings TO service_role;
ALTER TABLE public.board_meetings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "board_meetings read" ON public.board_meetings FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "board_meetings manage" ON public.board_meetings FOR ALL TO authenticated
  USING (public.can('board.manage')) WITH CHECK (public.can('board.manage'));
CREATE TRIGGER t_board_meetings_updated BEFORE UPDATE ON public.board_meetings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Board meeting actions
CREATE TABLE IF NOT EXISTS public.board_meeting_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.board_meetings(id) ON DELETE CASCADE,
  action_text text NOT NULL,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  due_date date,
  status text NOT NULL DEFAULT 'open', -- 'open','in_progress','completed','overdue'
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.board_meeting_actions TO authenticated;
GRANT ALL ON public.board_meeting_actions TO service_role;
ALTER TABLE public.board_meeting_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "board_meeting_actions read" ON public.board_meeting_actions FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "board_meeting_actions manage" ON public.board_meeting_actions FOR ALL TO authenticated
  USING (public.can('board.manage')) WITH CHECK (public.can('board.manage'));
CREATE TRIGGER t_board_meeting_actions_updated BEFORE UPDATE ON public.board_meeting_actions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. STAFF PERFORMANCE TARGETS (dashboard KPIs)
-- ---------------------------------------------------------------------------

-- Target definitions per role / period
CREATE TABLE IF NOT EXISTS public.staff_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role public.app_role NOT NULL,
  period_type text NOT NULL, -- 'daily','weekly','monthly','quarterly','annually'
  period_start date NOT NULL,
  period_end date NOT NULL,
  kpi_category text NOT NULL, -- 'inquiries','calls','appointments','properties','tasks','followups','training','revenue','followup_response'
  kpi_label text NOT NULL,
  target_value numeric NOT NULL,
  unit text NOT NULL DEFAULT 'count', -- 'count','hours','percent','kes','days'
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.staff_targets TO authenticated;
GRANT ALL ON public.staff_targets TO service_role;
ALTER TABLE public.staff_targets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff_targets read" ON public.staff_targets FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "staff_targets manage" ON public.staff_targets FOR ALL TO authenticated
  USING (public.can('targets.manage')) WITH CHECK (public.can('targets.manage'));
CREATE TRIGGER t_staff_targets_updated BEFORE UPDATE ON public.staff_targets
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Actuals recorded against targets (per staff member)
CREATE TABLE IF NOT EXISTS public.staff_target_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_id uuid NOT NULL REFERENCES public.staff_targets(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  actual_value numeric NOT NULL DEFAULT 0,
  met boolean NOT NULL DEFAULT false,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text,
  UNIQUE (target_id, staff_id, period_start)
);
GRANT SELECT, INSERT, UPDATE ON public.staff_target_progress TO authenticated;
GRANT ALL ON public.staff_target_progress TO service_role;
ALTER TABLE public.staff_target_progress ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff_target_progress read" ON public.staff_target_progress FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY "staff_target_progress manage" ON public.staff_target_progress FOR ALL TO authenticated
  USING (public.can('targets.manage')) WITH CHECK (public.can('targets.manage'));
CREATE TRIGGER t_staff_target_progress_updated BEFORE UPDATE ON public.staff_target_progress
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 4. EMAIL QUEUE: send to both primary + secondary email
-- ---------------------------------------------------------------------------

-- Ensure email_queue can hold a secondary recipient email
ALTER TABLE public.email_queue ADD COLUMN IF NOT EXISTS recipient_email text;
ALTER TABLE public.email_queue ADD COLUMN IF NOT EXISTS recipient_name text;
ALTER TABLE public.email_queue ALTER COLUMN recipient_id DROP NOT NULL;

-- Helper: queue an email to BOTH emails of a profile (primary + secondary)
CREATE OR REPLACE FUNCTION public.queue_email_to_staff_both(
  _staff_id uuid,
  _type text,
  _title text,
  _body text,
  _module text,
  _record_id text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p record;
BEGIN
  SELECT id, email, secondary_email, full_name, email_notifications
  INTO p
  FROM public.profiles
  WHERE id = _staff_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Only queue if email notifications are enabled (unless overridden by caller logic)
  IF p.email_notifications IS NOT TRUE THEN
    RETURN;
  END IF;

  -- Primary email
  IF p.email IS NOT NULL AND p.email <> '' THEN
    INSERT INTO public.email_queue (recipient_id, recipient_email, recipient_name, type, title, body, module, record_id)
    VALUES (_staff_id, p.email, p.full_name, _type, _title, _body, _module, _record_id);
  END IF;

  -- Secondary email (the second account, e.g. Gmail)
  IF p.secondary_email IS NOT NULL AND p.secondary_email <> '' AND p.secondary_email <> p.email THEN
    INSERT INTO public.email_queue (recipient_id, recipient_email, recipient_name, type, title, body, module, record_id)
    VALUES (_staff_id, p.secondary_email, p.full_name, _type, _title, _body, _module, _record_id);
  END IF;
END;
$$;

-- Update existing queue_email_notification to also cover secondary email
CREATE OR REPLACE FUNCTION public.queue_email_notification(
  _recipient_id uuid,
  _type text,
  _title text,
  _body text,
  _module text,
  _record_id text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.queue_email_to_staff_both(_recipient_id, _type, _title, _body, _module, _record_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. ROLE PERMISSIONS for new institutional modules
-- ---------------------------------------------------------------------------
INSERT INTO public.role_permissions (role, permission) VALUES
-- Documents
('managing_director','documents.manage'),('managing_director','documents.view'),
('secretariat','documents.manage'),('secretariat','documents.view'),
('capital_advisor','documents.view'),
-- Contracts
('managing_director','contracts.manage'),('managing_director','contracts.view'),
('secretariat','contracts.manage'),('secretariat','contracts.view'),
('capital_advisor','contracts.view'),
-- Vendors / Procurement
('managing_director','vendors.manage'),('managing_director','vendors.view'),
('managing_director','procurement.manage'),('managing_director','procurement.view'),
('secretariat','vendors.manage'),('secretariat','vendors.view'),
('secretariat','procurement.manage'),('secretariat','procurement.view'),
-- Projects
('managing_director','projects.manage'),('managing_director','projects.view'),
('secretariat','projects.manage'),('secretariat','projects.view'),
('capital_advisor','projects.view'),
-- Compliance
('managing_director','compliance.manage'),('managing_director','compliance.view'),
('secretariat','compliance.manage'),('secretariat','compliance.view'),
-- Help desk
('managing_director','helpdesk.manage'),('managing_director','helpdesk.view'),
('secretariat','helpdesk.manage'),('secretariat','helpdesk.view'),
('capital_advisor','helpdesk.view'),
-- Expenses
('managing_director','expenses.manage'),('managing_director','expenses.view'),
('secretariat','expenses.manage'),('secretariat','expenses.view'),
('capital_advisor','expenses.view'),
-- Time
('managing_director','time.manage'),('managing_director','time.view'),
('secretariat','time.manage'),('secretariat','time.view'),
('capital_advisor','time.view'),
-- Board
('managing_director','board.manage'),('managing_director','board.view'),
('secretariat','board.manage'),('secretariat','board.view'),
-- Targets
('managing_director','targets.manage'),('managing_director','targets.view'),
('secretariat','targets.view'),
('capital_advisor','targets.view')
ON CONFLICT (role, permission) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 6. INDEXES
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_company_documents_category ON public.company_documents(category);
CREATE INDEX IF NOT EXISTS idx_company_documents_status ON public.company_documents(status);
CREATE INDEX IF NOT EXISTS idx_contracts_end_date ON public.contracts(end_date);
CREATE INDEX IF NOT EXISTS idx_contracts_status ON public.contracts(status);
CREATE INDEX IF NOT EXISTS idx_vendors_category ON public.vendors(category);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON public.purchase_orders(status);
CREATE INDEX IF NOT EXISTS idx_projects_status ON public.projects(status);
CREATE INDEX IF NOT EXISTS idx_project_members_project ON public.project_members(project_id);
CREATE INDEX IF NOT EXISTS idx_compliance_due ON public.compliance_items(next_due_date);
CREATE INDEX IF NOT EXISTS idx_compliance_status ON public.compliance_items(status);
CREATE INDEX IF NOT EXISTS idx_help_desk_status ON public.help_desk_tickets(status);
CREATE INDEX IF NOT EXISTS idx_help_desk_requester ON public.help_desk_tickets(requester_id);
CREATE INDEX IF NOT EXISTS idx_expense_claims_staff ON public.expense_claims(staff_id);
CREATE INDEX IF NOT EXISTS idx_expense_claims_status ON public.expense_claims(status);
CREATE INDEX IF NOT EXISTS idx_time_entries_staff ON public.time_entries(staff_id);
CREATE INDEX IF NOT EXISTS idx_time_entries_date ON public.time_entries(entry_date);
CREATE INDEX IF NOT EXISTS idx_board_meetings_scheduled ON public.board_meetings(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_staff_targets_role_period ON public.staff_targets(role, period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_staff_target_progress_staff ON public.staff_target_progress(staff_id);

COMMENT ON TABLE public.company_documents IS 'Institutional document management: policies, SOPs, contracts, templates.';
COMMENT ON TABLE public.contracts IS 'Contract register with expiry and renewal tracking.';
COMMENT ON TABLE public.vendors IS 'Vendor / supplier register.';
COMMENT ON TABLE public.purchase_orders IS 'Purchase order tracking.';
COMMENT ON TABLE public.projects IS 'Internal project and initiative management.';
COMMENT ON TABLE public.compliance_items IS 'Compliance and regulatory obligation tracking.';
COMMENT ON TABLE public.help_desk_tickets IS 'Internal IT / facilities help desk tickets.';
COMMENT ON TABLE public.expense_claims IS 'Staff expense claim submission and approval.';
COMMENT ON TABLE public.time_entries IS 'Time and attendance tracking.';
COMMENT ON TABLE public.board_meetings IS 'Board and committee meeting management.';
COMMENT ON TABLE public.staff_targets IS 'KPI target definitions per role and period.';
COMMENT ON TABLE public.staff_target_progress IS 'Actual performance recorded against staff targets.';
COMMENT ON COLUMN public.profiles.secondary_email IS 'Second email address (e.g. Gmail) usable for login and notification copies.';
