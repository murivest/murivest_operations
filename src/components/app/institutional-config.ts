export type InstitutionalField = {
  key: string;
  label: string;
  type?: "text" | "textarea" | "number" | "date" | "datetime-local" | "url" | "email" | "select";
  required?: boolean;
  options?: string[];
  defaultValue?: string | number;
};

export type InstitutionalConfig = {
  table: string;
  title: string;
  description: string;
  noun: string;
  permission: string;
  canSelfCreate?: boolean;
  fields: InstitutionalField[];
  columns: { key: string; label: string; muted?: boolean }[];
  statusField?: string;
  statusOptions?: string[];
  defaults?: Record<string, unknown>;
  numberField?: (record: Record<string, unknown>, userId: string) => unknown;
};

export const INSTITUTIONAL_CONFIGS: Record<string, InstitutionalConfig> = {
  documents: {
    table: "company_documents", title: "Company documents", noun: "document", permission: "documents.manage",
    description: "Controlled policies, SOPs, forms and guides with owners, versions and review dates.",
    fields: [
      { key: "title", label: "Title", required: true },
      { key: "category", label: "Category", type: "select", options: ["policy", "sop", "contract", "template", "form", "guide"], defaultValue: "policy" },
      { key: "version", label: "Version", defaultValue: "1.0" },
      { key: "status", label: "Status", type: "select", options: ["draft", "review", "approved", "published", "archived"], defaultValue: "draft" },
      { key: "access_level", label: "Access", type: "select", options: ["all_staff", "role_based", "md_only"], defaultValue: "all_staff" },
      { key: "effective_from", label: "Effective from", type: "date" },
      { key: "review_due", label: "Review due", type: "date" },
      { key: "file_url", label: "Controlled file URL", type: "url" },
      { key: "description", label: "Description", type: "textarea" },
    ],
    columns: [{ key: "title", label: "Document" }, { key: "category", label: "Category", muted: true }, { key: "version", label: "Version", muted: true }, { key: "review_due", label: "Review due", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["draft", "review", "approved", "published", "archived"],
  },
  contracts: {
    table: "contracts", title: "Contracts", noun: "contract", permission: "contracts.manage",
    description: "Contract register for obligations, renewal notice windows, values and expiry tracking.",
    fields: [
      { key: "title", label: "Title", required: true }, { key: "counter_party", label: "Counterparty", required: true },
      { key: "contract_type", label: "Type", type: "select", options: ["vendor", "client", "employment", "lease", "service"], defaultValue: "vendor" },
      { key: "status", label: "Status", type: "select", options: ["draft", "active", "renewal_pending", "expired", "terminated"], defaultValue: "draft" },
      { key: "value", label: "Value", type: "number" }, { key: "currency", label: "Currency", defaultValue: "KES" },
      { key: "start_date", label: "Start date", type: "date" }, { key: "end_date", label: "End date", type: "date" },
      { key: "renewal_notice_days", label: "Renewal notice (days)", type: "number", defaultValue: 30 },
      { key: "file_url", label: "Contract file URL", type: "url" }, { key: "description", label: "Description", type: "textarea" },
    ],
    columns: [{ key: "title", label: "Contract" }, { key: "counter_party", label: "Counterparty", muted: true }, { key: "value", label: "Value", muted: true }, { key: "end_date", label: "End date", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["draft", "active", "renewal_pending", "expired", "terminated"],
  },
  vendors: {
    table: "vendors", title: "Vendors", noun: "vendor", permission: "vendors.manage",
    description: "Approved supplier register, contacts, categories and performance ratings.",
    fields: [
      { key: "company_name", label: "Company name", required: true }, { key: "contact_name", label: "Contact name" },
      { key: "contact_email", label: "Contact email", type: "email" }, { key: "contact_phone", label: "Contact phone" },
      { key: "category", label: "Category" }, { key: "status", label: "Status", type: "select", options: ["active", "inactive", "blacklisted"], defaultValue: "active" },
      { key: "rating", label: "Rating (1–5)", type: "number" }, { key: "notes", label: "Notes", type: "textarea" },
    ],
    columns: [{ key: "company_name", label: "Vendor" }, { key: "category", label: "Category", muted: true }, { key: "contact_name", label: "Contact", muted: true }, { key: "rating", label: "Rating", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["active", "inactive", "blacklisted"],
  },
  "purchase-orders": {
    table: "purchase_orders", title: "Purchase orders", noun: "purchase order", permission: "procurement.manage",
    description: "Procurement commitments, approval status, value, expected delivery and receipt.",
    fields: [
      { key: "po_number", label: "PO number", required: true, defaultValue: "PO-" }, { key: "status", label: "Status", type: "select", options: ["draft", "sent", "approved", "received", "cancelled"], defaultValue: "draft" },
      { key: "total_amount", label: "Total amount", type: "number" }, { key: "currency", label: "Currency", defaultValue: "KES" },
      { key: "expected_delivery", label: "Expected delivery", type: "date" }, { key: "received_date", label: "Received date", type: "date" },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
    columns: [{ key: "po_number", label: "PO number" }, { key: "total_amount", label: "Amount", muted: true }, { key: "expected_delivery", label: "Expected delivery", muted: true }, { key: "received_date", label: "Received", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["draft", "sent", "approved", "received", "cancelled"],
    defaults: { po_number: "" }, numberField: (_record, _userId) => `PO-${Date.now().toString().slice(-9)}`,
  },
  projects: {
    table: "projects", title: "Projects", noun: "project", permission: "projects.manage",
    description: "Internal initiatives with ownership, milestones, execution progress and budget control.",
    fields: [
      { key: "title", label: "Title", required: true }, { key: "status", label: "Status", type: "select", options: ["planning", "active", "on_hold", "completed", "cancelled"], defaultValue: "planning" },
      { key: "priority", label: "Priority", type: "select", options: ["low", "normal", "high", "urgent"], defaultValue: "normal" },
      { key: "start_date", label: "Start date", type: "date" }, { key: "target_end_date", label: "Target end", type: "date" },
      { key: "budget", label: "Budget", type: "number" }, { key: "spent", label: "Spent", type: "number", defaultValue: 0 },
      { key: "currency", label: "Currency", defaultValue: "KES" }, { key: "progress_percent", label: "Progress (%)", type: "number", defaultValue: 0 },
      { key: "description", label: "Description", type: "textarea" },
    ],
    columns: [{ key: "title", label: "Project" }, { key: "priority", label: "Priority", muted: true }, { key: "target_end_date", label: "Target end", muted: true }, { key: "progress_percent", label: "Progress (%)", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["planning", "active", "on_hold", "completed", "cancelled"],
  },
  compliance: {
    table: "compliance_items", title: "Compliance", noun: "obligation", permission: "compliance.manage",
    description: "Regulatory obligations, filings, licences, evidence and accountable owners.",
    fields: [
      { key: "title", label: "Obligation", required: true }, { key: "regulation", label: "Regulation / authority", required: true },
      { key: "category", label: "Category", type: "select", options: ["filing", "audit", "license", "reporting", "training"], defaultValue: "filing" },
      { key: "frequency", label: "Frequency", type: "select", options: ["monthly", "quarterly", "annually", "one_off", "event_driven"], defaultValue: "annually" },
      { key: "due_date", label: "Current due date", type: "date" }, { key: "next_due_date", label: "Next due date", type: "date" },
      { key: "status", label: "Status", type: "select", options: ["pending", "in_progress", "completed", "overdue", "not_applicable"], defaultValue: "pending" },
      { key: "evidence_url", label: "Evidence URL", type: "url" }, { key: "notes", label: "Notes", type: "textarea" },
    ],
    columns: [{ key: "title", label: "Obligation" }, { key: "regulation", label: "Regulation", muted: true }, { key: "frequency", label: "Frequency", muted: true }, { key: "next_due_date", label: "Next due", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["pending", "in_progress", "completed", "overdue", "not_applicable"],
  },
  "help-desk": {
    table: "help_desk_tickets", title: "Help desk", noun: "ticket", permission: "helpdesk.manage", canSelfCreate: true,
    description: "Internal IT, facilities, HR, finance and software support with assignment and resolution tracking.",
    fields: [
      { key: "title", label: "Issue", required: true }, { key: "category", label: "Category", type: "select", options: ["it", "hr", "facilities", "finance", "software"], defaultValue: "it" },
      { key: "priority", label: "Priority", type: "select", options: ["low", "normal", "high", "urgent"], defaultValue: "normal" },
      { key: "description", label: "What do you need help with?", type: "textarea", required: true },
    ],
    columns: [{ key: "ticket_number", label: "Ticket" }, { key: "title", label: "Issue" }, { key: "category", label: "Category", muted: true }, { key: "priority", label: "Priority", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["open", "in_progress", "waiting", "resolved", "closed"],
    defaults: { status: "open" }, numberField: () => `HD-${Date.now().toString().slice(-9)}`,
  },
  expenses: {
    table: "expense_claims", title: "Expense claims", noun: "claim", permission: "expenses.manage", canSelfCreate: true,
    description: "Staff expense submission with receipts, finance review, approval and payment status.",
    fields: [
      { key: "category", label: "Category", type: "select", options: ["travel", "accommodation", "meals", "supplies", "other"], defaultValue: "travel" },
      { key: "amount", label: "Amount", type: "number", required: true }, { key: "currency", label: "Currency", defaultValue: "KES" },
      { key: "claim_date", label: "Expense date", type: "date", required: true }, { key: "receipt_url", label: "Receipt URL", type: "url" },
      { key: "description", label: "Business purpose", type: "textarea" },
    ],
    columns: [{ key: "claim_number", label: "Claim" }, { key: "category", label: "Category", muted: true }, { key: "amount", label: "Amount", muted: true }, { key: "claim_date", label: "Expense date", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["submitted", "approved", "rejected", "paid"], defaults: { status: "submitted" }, numberField: () => `EXP-${Date.now().toString().slice(-9)}`,
  },
  "time-entries": {
    table: "time_entries", title: "Time & attendance", noun: "time entry", permission: "time.manage", canSelfCreate: true,
    description: "Daily work attendance, breaks, timesheet submission and management approval.",
    fields: [
      { key: "entry_date", label: "Work date", type: "date", required: true }, { key: "clock_in", label: "Clock in", type: "datetime-local" },
      { key: "clock_out", label: "Clock out", type: "datetime-local" }, { key: "break_minutes", label: "Break minutes", type: "number", defaultValue: 0 },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
    columns: [{ key: "entry_date", label: "Date" }, { key: "clock_in", label: "Clock in", muted: true }, { key: "clock_out", label: "Clock out", muted: true }, { key: "break_minutes", label: "Break (min)", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["draft", "submitted", "approved", "rejected"], defaults: { status: "draft" },
  },
  "board-meetings": {
    table: "board_meetings", title: "Board & committee meetings", noun: "meeting", permission: "board.manage",
    description: "Meeting schedules, agendas, packs, minutes and organisational accountability.",
    fields: [
      { key: "title", label: "Meeting title", required: true }, { key: "meeting_type", label: "Type", type: "select", options: ["board", "committee", "exco", "staff"], defaultValue: "board" },
      { key: "scheduled_at", label: "Scheduled at", type: "datetime-local", required: true }, { key: "location", label: "Location / meeting link" },
      { key: "status", label: "Status", type: "select", options: ["scheduled", "in_progress", "completed", "cancelled"], defaultValue: "scheduled" },
      { key: "agenda", label: "Agenda", type: "textarea" }, { key: "pack_url", label: "Board pack URL", type: "url" }, { key: "minutes_url", label: "Minutes URL", type: "url" },
    ],
    columns: [{ key: "title", label: "Meeting" }, { key: "meeting_type", label: "Type", muted: true }, { key: "scheduled_at", label: "Scheduled", muted: true }, { key: "location", label: "Location", muted: true }, { key: "status", label: "Status" }],
    statusField: "status", statusOptions: ["scheduled", "in_progress", "completed", "cancelled"],
  },
};
