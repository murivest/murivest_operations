import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { flushEmailQueue } from "@/lib/email-dispatch";
import { callRpc, listCountries, listStaff, newTables, staffName } from "@/lib/queries";
import { missingEngagementFields } from "@/lib/engagementForm";
import { formatDateTime, friendlyError, text } from "@/lib/format";
import {
  DataTable,
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
  Row,
  Cell,
  StatCard,
  StatusBadge,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/app/admin/onboarding")({
  component: AdminOnboardingPage,
});

type OnboardingRow = {
  id: string;
  user_id: string;
  status: string;
  role: string;
  agreement_version: string | null;
  terms_accepted_at: string | null;
  terms_accepted_version: string | null;
  country_id: string | null;
  supervisor_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  operational_access_granted_at: string | null;
  suspended_at: string | null;
  offboarded_at: string | null;
  linkedin_profile_url: string | null;
  linkedin_position_confirmed_at: string | null;
  social_follow_confirmed_at: string | null;
  created_at: string;
  updated_at: string;
};

type EngagementForm = {
  id: string;
  user_id: string;
  full_legal_name: string;
  national_id_passport: string;
  telephone: string;
  email: string;
  residential_address: string;
  emergency_contact: string;
  proposed_commencement_date: string | null;
  reporting_manager: string | null;
  engagement_option: string;
  option2_basic_salary: number | null;
  option2_housing: string | null;
  option2_commission_schedule: string | null;
  option2_commencement_date: string | null;
  passport_photo_path: string;
  id_front_path: string;
  id_back_path: string;
  acknowledgement_accepted: boolean;
  signature_name: string;
  signed_at: string;
  status: string;
  classification_confirmed: string | null;
  approved_role: string | null;
  approved_remuneration: string | null;
  approved_commission_schedule: string | null;
  effective_date: string | null;
  manager_name: string | null;
  review_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type DocUrls = { passport?: string; front?: string; back?: string };

type ConfirmAction = {
  title: string;
  body: string;
  confirmLabel: string;
  destructive?: boolean;
  run: () => void;
};

type AttentionItem = {
  key: string;
  text: string;
  actionLabel?: string;
  run?: () => void;
};

// Career ladder & remuneration reference — Murivest recruitment bulletin,
 // "Compensation & Career Progression". Selecting an approved role in the
 // verification dialog autofills the remuneration band and commission.
 const CAREER_LADDER = [
   {
     role: "Associate Capital Analyst",
     salary: "None — commission-only (1%)",
     commission: "1%",
     focus: "Generate quality leads and close deals — KES 2.5M annual revenue target",
   },
   {
     role: "Capital Analyst",
     salary: "55,000 – 70,000",
     commission: "3%",
     focus: "Grow client relationships and transactions — KES 5M annual revenue target",
   },
   {
     role: "Senior Capital Analyst",
     salary: "100,000 – 120,000",
     commission: "5%",
     focus: "Lead larger deals and deepen market presence — KES 10M annual revenue target",
   },
   {
     role: "Capital Manager",
     salary: "130,000 – 150,000",
     commission: "8%",
     focus: "Drive significant revenue and mentor junior staff — KES 25M annual revenue target",
   },
   {
     role: "Senior Capital Manager",
     salary: "150,000 – 180,000",
     commission: "10%",
     focus: "Manage a portfolio and build strategic client relationships — KES 50M annual revenue target",
   },
   {
     role: "Principal, Capital & Investments",
     salary: "180,000+ (negotiable)",
     commission: "15%",
     focus: "Lead the business and shape our investment strategy — KES 100M+ annual revenue target",
   },
 ];

const ROLE_LABELS: Record<string, string> = {
  applicant: "Applicant — role assignment pending",
  junior_capital_advisor: "Associate Capital Analyst (Junior Capital advisor)",
};

function roleTitle(role: string | null | undefined): string {
  if (!role) return "—";
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
}

const DOC_BUCKET = "staff-documents";
const INPUT_CLS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const PIPELINE_STATUSES = [
  "applicant",
  "terms_accepted",
  "approved",
  "active",
  "training",
  "suspended",
  "offboarded",
];

/** Opens one of the three staff documents as a 1-hour signed URL. */
async function fetchDocTriples(form: EngagementForm): Promise<DocUrls> {
  const pairs: [keyof DocUrls, string][] = [
    ["passport", form.passport_photo_path],
    ["front", form.id_front_path],
    ["back", form.id_back_path],
  ];
  const results = await Promise.all(
    pairs.map(async ([key, path]) => {
      const { data, error } = await supabase.storage
        .from(DOC_BUCKET)
        .createSignedUrl(path, 60 * 60);
      return [key, error || !data?.signedUrl ? "" : data.signedUrl] as const;
    }),
  );
  const out: DocUrls = {};
  let missing = false;
  for (const [key, url] of results) {
    out[key] = url;
    if (!url) missing = true;
  }
  if (missing) {
    throw new Error(
      "One or more documents could not be opened. Check the staff-documents storage policies.",
    );
  }
  return out;
}

function bulletinFor(roleName: string) {
  return CAREER_LADDER.find((l) => l.role === roleName);
}

function bulletinRemuneration(roleName: string): string {
  const entry = bulletinFor(roleName);
  return entry ? `KES ${entry.salary} per month` : "";
}

function bulletinCommission(roleName: string): string {
  const entry = bulletinFor(roleName);
  return entry ? `${entry.commission} of eligible Murivest fee revenue` : "";
}

function daysAgo(iso: string): number {
  const ms = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}

function pluralDays(n: number): string {
  return n === 1 ? "1 day" : `${n} days`;
}

function startOfWeek(d: Date): Date {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
}

function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formStatusMeta(status: string): { label: string; tone: "success" | "danger" | "warning" } {
  if (status === "verified") return { label: "Approved", tone: "success" };
  if (status === "rejected") return { label: "Rejected — revise", tone: "danger" };
  return { label: "Awaiting approval", tone: "warning" };
}

/** Grid of the three uploaded documents; click a document to enlarge it. */
function DocGrid({
  urls,
  loading,
  error,
  onOpen,
}: {
  urls: DocUrls | undefined;
  loading: boolean;
  error?: string | null;
  onOpen: (url: string, label: string) => void;
}) {
  if (loading) {
    return <p className="text-sm text-muted-foreground">Opening documents…</p>;
  }
  const items: [string, string | undefined][] = [
    ["Passport photo", urls?.passport],
    ["ID — front", urls?.front],
    ["ID — back", urls?.back],
  ];
  return (
    <div>
      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        {items.map(([label, url]) => (
          <div key={label} className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            {url ? (
              <button type="button" className="block w-full" onClick={() => onOpen(url, label)}>
                <img
                  src={url}
                  alt={label}
                  className="h-44 w-full rounded-md border border-border object-cover transition hover:opacity-90"
                />
              </button>
            ) : (
              <div className="flex h-44 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
                Not available
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function AdminOnboardingPage() {
  const { can, profile } = useAuth();
  const queryClient = useQueryClient();

  // ---------------------------------------------------------------------------
  // Workspace selection + filters
  // ---------------------------------------------------------------------------
  const [tab, setTab] = useState<"pipeline" | "forms" | "people">("pipeline");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [formStatusFilter, setFormStatusFilter] = useState("all");
  const [optionFilter, setOptionFilter] = useState("all");

  // ---------------------------------------------------------------------------
  // Dialog state
  // ---------------------------------------------------------------------------
  const [open, setOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [countryId, setCountryId] = useState("");
  const [supervisorId, setSupervisorId] = useState("");

  const [viewUserId, setViewUserId] = useState<string | null>(null);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ url: string; label: string } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);

  const [verify, setVerify] = useState({
    classification: "",
    approvedRole: "",
    remuneration: "",
    commission: "",
    effectiveDate: "",
    managerName: "",
    notes: "",
    rateCardAccess: false,
  });

  // ---------------------------------------------------------------------------
  // Data queries
  // ---------------------------------------------------------------------------
  const { data, isLoading } = useQuery({
    queryKey: ["admin-onboarding"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("onboarding_status")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as OnboardingRow[];
    },
  });

  const { data: staff } = useQuery({ queryKey: ["staff"], queryFn: listStaff });
  const { data: countries } = useQuery({ queryKey: ["countries"], queryFn: listCountries });

  const { data: forms } = useQuery({
    queryKey: ["admin-engagement-forms"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("engagement_forms")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as EngagementForm[];
    },
  });

  // ---------------------------------------------------------------------------
  // Derived lookups
  // ---------------------------------------------------------------------------
  const rows = data ?? [];
  const allForms = forms ?? [];

  const staffById = new Map<string, { id: string; full_name?: string; email?: string }>(
    (staff ?? []).map((s) => [s.id as string, s] as const),
  );
  const countryById = new Map<string, { id: string; display_name: string }>(
    (countries ?? []).map((c) => [c.id as string, c] as const),
  );
  const formByUser = new Map<string, EngagementForm>(allForms.map((f) => [f.user_id, f]));

  const displayName = (userId: string, form?: EngagementForm | null): string => {
    const viaStaff = staffName(staff, userId);
    return (viaStaff && String(viaStaff).trim()) || form?.full_legal_name || "Staff member";
  };

  const adminName =
    ((profile as unknown as { full_name?: string } | null)?.full_name ?? "").trim();

  const viewedForm = viewUserId ? formByUser.get(viewUserId) ?? null : null;
  const viewedRow = viewUserId ? rows.find((r) => r.user_id === viewUserId) ?? null : null;
  const viewedStaff = viewUserId ? staffById.get(viewUserId) : undefined;
  const viewedName = viewUserId ? displayName(viewUserId, viewedForm) : "";

  const profileForm = profileUserId ? formByUser.get(profileUserId) ?? null : null;
  const profileRow = profileUserId ? rows.find((r) => r.user_id === profileUserId) ?? null : null;
  const profileStaff = profileUserId ? staffById.get(profileUserId) : undefined;
  const profileName = profileUserId ? displayName(profileUserId, profileForm) : "";

  const selectedForm = selectedUserId ? formByUser.get(selectedUserId) : undefined;

  // Passport-photo signed URLs for the Staff & documents thumbnails.
  const photoPaths = useMemo(
    () => Array.from(new Set(allForms.map((f) => f.passport_photo_path))),
    [allForms],
  );
  const { data: photoUrls } = useQuery({
    queryKey: ["staff-doc-urls", photoPaths],
    enabled: photoPaths.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from(DOC_BUCKET)
        .createSignedUrls(photoPaths, 60 * 60);
      if (error) throw error;
      const map: Record<string, string> = {};
      for (const item of data ?? []) {
        if (item?.path && item.signedUrl) map[item.path] = item.signedUrl;
      }
      return map;
    },
  });

  // Documents for the review dialog and the profile dialog.
  const reviewDocs = useQuery({
    queryKey: ["form-docs", viewedForm?.id ?? null],
    enabled: !!viewedForm,
    queryFn: () => fetchDocTriples(viewedForm as EngagementForm),
  });
  const profileDocs = useQuery({
    queryKey: ["profile-docs", profileForm?.id ?? null],
    enabled: !!profileForm,
    queryFn: () => fetchDocTriples(profileForm as EngagementForm),
  });

  // ---------------------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------------------
  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-onboarding"] });
    queryClient.invalidateQueries({ queryKey: ["admin-engagement-forms"] });
  };

  const approve = useMutation({
    mutationFn: async () => {
      const { error } = await callRpc("approve_onboarding", {
        _user_id: selectedUserId,
        _country_id: countryId,
        _supervisor_id: supervisorId || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Onboarding approved and access activated.");
      invalidateAll();
      setOpen(false);
      setSelectedUserId("");
      setCountryId("");
      setSupervisorId("");
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to approve onboarding.")),
  });

  const verifyForm = useMutation({
    mutationFn: async () => {
      if (!viewedForm) throw new Error("No engagement form selected.");
      if (!verify.classification) {
        throw new Error("Confirm the engagement classification before approving.");
      }
      const missingFields = missingEngagementFields(viewedForm);
      if (missingFields.length > 0) {
        throw new Error(
          `This form is missing required details (${missingFields.join(", ")}). It cannot be approved until the staff member completes them and re-submits the form.`,
        );
      }
      const { data: auth } = await supabase.auth.getUser();
      const { data: updated, error } = await newTables
        .from("engagement_forms")
        .update({
          status: "verified",
          classification_confirmed: verify.classification,
          approved_role: verify.approvedRole || null,
          approved_remuneration: verify.remuneration || null,
          approved_commission_schedule: verify.commission || null,
          effective_date: verify.effectiveDate || null,
          manager_name: verify.managerName || null,
          review_notes: verify.notes || null,
          reviewed_by: auth.user?.id ?? null,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", viewedForm.id)
        .select("id");
      if (error) throw error;
      if (!updated || updated.length === 0) {
        throw new Error(
          "The form was not updated. You may not have permission to approve engagement forms (onboarding.manage / onboarding.approve).",
        );
      }
      // Also update the profile's rate_card_approved flag
      await newTables
        .from("profiles")
        .update({ rate_card_approved: verify.rateCardAccess })
        .eq("id", viewedForm.user_id);
    },
    onSuccess: () => {
      toast.success("Engagement form approved and classification confirmed.");
      invalidateAll();
      void flushEmailQueue();
      setViewUserId(null);
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to approve the engagement form.")),
  });

  const rejectForm = useMutation({
    mutationFn: async () => {
      if (!viewedForm) throw new Error("No engagement form selected.");
      if (!verify.notes.trim()) {
        throw new Error("Add a short note explaining what the staff member must change.");
      }
      const { data: auth } = await supabase.auth.getUser();
      const { data: updated, error } = await newTables
        .from("engagement_forms")
        .update({
          status: "rejected",
          review_notes: verify.notes,
          reviewed_by: auth.user?.id ?? null,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", viewedForm.id)
        .select("id");
      if (error) throw error;
      if (!updated || updated.length === 0) {
        throw new Error(
          "The form was not updated. You may not have permission to review engagement forms (onboarding.manage / onboarding.approve).",
        );
      }
    },
    onSuccess: () => {
      toast.success("Form rejected — the staff member can revise and resubmit.");
      invalidateAll();
      void flushEmailQueue();
      setViewUserId(null);
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to reject the engagement form.")),
  });

  const reopenForm = useMutation({
    mutationFn: async () => {
      if (!viewedForm) throw new Error("No engagement form selected.");
      const { data: updated, error } = await newTables
        .from("engagement_forms")
        .update({
          status: "submitted",
          classification_confirmed: null,
          approved_role: null,
          approved_remuneration: null,
          approved_commission_schedule: null,
          effective_date: null,
          manager_name: null,
          reviewed_by: null,
          reviewed_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", viewedForm.id)
        .select("id");
      if (error) throw error;
      if (!updated || updated.length === 0) {
        throw new Error(
          "The form was not updated. You may not have permission to review engagement forms (onboarding.manage / onboarding.approve).",
        );
      }
    },
    onSuccess: () => {
      toast.success("Review re-opened — the form is back in the awaiting-approval queue.");
      invalidateAll();
      setViewUserId(null);
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to re-open the form.")),
  });

  const accessMutation = useMutation({
    mutationFn: async (p: { userId: string; grant: boolean }) => {
      const { error } = await callRpc("set_operational_access", {
        _user_id: p.userId,
        _grant: p.grant,
      });
      if (error) throw error;
    },
    onSuccess: (_res, p) => {
      toast.success(
        p.grant
          ? "Operational access granted — the staff member can now work in the system."
          : "Operational access revoked.",
      );
      invalidateAll();
    },
    onSettled: () => setConfirm(null),
    onError: (e) => toast.error(friendlyError(e, "Unable to change operational access.")),
  });

  const suspendMutation = useMutation({
    mutationFn: async (p: { userId: string; suspend: boolean }) => {
      const { error } = await callRpc("set_staff_suspension", {
        _user_id: p.userId,
        _suspend: p.suspend,
      });
      if (error) throw error;
    },
    onSuccess: (_res, p) => {
      toast.success(p.suspend ? "Staff member suspended." : "Staff member reactivated.");
      invalidateAll();
    },
    onSettled: () => setConfirm(null),
    onError: (e) => toast.error(friendlyError(e, "Unable to change the suspension.")),
  });

  // ---------------------------------------------------------------------------
  // Illustrations (memoised so the dashboard stays cheap on every render)
  // ---------------------------------------------------------------------------
  const stats = useMemo(() => {
    const submitted = allForms.filter((f) => f.status === "submitted").length;
    const verified = allForms.filter((f) => f.status === "verified").length;
    const rejected = allForms.filter((f) => f.status === "rejected").length;
    const operational = rows.filter(
      (r) => r.operational_access_granted_at && !r.suspended_at,
    ).length;
    return {
      staff: rows.length,
      submitted,
      verified,
      rejected,
      operational,
      documents: allForms.length * 3,
    };
  }, [rows, allForms]);

  const funnel = useMemo(() => {
    const stages = [
      { label: "Registered staff", count: rows.length },
      { label: "Engagement form submitted", count: allForms.length },
      { label: "Terms & conditions accepted", count: rows.filter((r) => r.terms_accepted_at).length },
      { label: "Form approved by management", count: stats.verified },
      { label: "Onboarding approved", count: rows.filter((r) => r.approved_at).length },
      { label: "Operational access active", count: stats.operational },
    ];
    const max = Math.max(...stages.map((s) => s.count), 1);
    return stages.map((s) => ({ ...s, pct: Math.max(6, Math.round((s.count / max) * 100)) }));
  }, [rows, allForms, stats]);

  const optionSplit = useMemo(() => {
    const independent = allForms.filter((f) => f.engagement_option === "independent_referral").length;
    const formal = allForms.filter((f) => f.engagement_option === "formal_employment").length;
    const none = Math.max(0, rows.length - allForms.length);
    const total = Math.max(1, independent + formal + none);
    return { independent, formal, none, total };
  }, [rows, allForms]);

  const weekly = useMemo(() => {
    const thisWeek = startOfWeek(new Date());
    const out: { label: string; count: number }[] = [];
    for (let i = 7; i >= 0; i--) {
      const ws = new Date(thisWeek);
      ws.setDate(ws.getDate() - 7 * i);
      const we = new Date(ws);
      we.setDate(we.getDate() + 7);
      const count = allForms.filter((f) => {
        const t = new Date(f.created_at);
        return t >= ws && t < we;
      }).length;
      out.push({ label: ws.toLocaleDateString("en-GB", { day: "numeric", month: "short" }), count });
    }
    return out;
  }, [allForms]);

  const weeklyMax = Math.max(...weekly.map((w) => w.count), 1);

  const countryBars = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach((r) => {
      if (r.country_id) counts.set(r.country_id, (counts.get(r.country_id) ?? 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([id, n]) => ({ name: countryById.get(id)?.display_name ?? id, count: n }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [rows, countries]);

  const countryMax = Math.max(...countryBars.map((c) => c.count), 1);

  const attention = useMemo(() => {
    const items: AttentionItem[] = [];
    const submitted = allForms
      .filter((f) => f.status === "submitted")
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const f of submitted.slice(0, 3)) {
      const missing = missingEngagementFields(f);
      items.push({
        key: `review-${f.id}`,
        text:
          missing.length > 0
            ? `${displayName(f.user_id, f)} submitted an engagement form ${pluralDays(daysAgo(f.created_at))} ago but it is missing required details (${missing.join(", ")}). The staff member must complete and re-submit it before it can be approved.`
            : `${displayName(f.user_id, f)} submitted an engagement form ${pluralDays(daysAgo(f.created_at))} ago — verify the details and documents, then approve with Part K.`,
        actionLabel: missing.length > 0 ? "Review" : "Review & approve",
        run: () => openView(f),
      });
    }
    for (const f of allForms.filter((f) => f.status === "rejected").slice(0, 2)) {
      items.push({
        key: `rejected-${f.id}`,
        text: `${displayName(f.user_id, f)}'s form was rejected ${pluralDays(daysAgo(f.reviewed_at ?? f.updated_at))} ago — awaiting revision and resubmission.`,
      });
    }
    const verifiedButIdle = rows.filter((r) => {
      const f = formByUser.get(r.user_id);
      return f && f.status === "verified" && !r.operational_access_granted_at;
    });
    for (const r of verifiedButIdle.slice(0, 2)) {
      items.push({
        key: `assign-${r.id}`,
        text: `${displayName(r.user_id, formByUser.get(r.user_id))} has an approved form — assign a country and supervisor to activate operational access.`,
        actionLabel: "Assign",
        run: () => openAssign(r.user_id),
      });
    }
    return items.slice(0, 6);
  }, [rows, allForms]);

  // ---------------------------------------------------------------------------
  // Filtered workspaces
  // ---------------------------------------------------------------------------
  const q = query.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      const f = formByUser.get(r.user_id);
      const name = ((staffById.get(r.user_id)?.full_name as string) || f?.full_legal_name || "").toLowerCase();
      const email = ((staffById.get(r.user_id)?.email as string) || f?.email || "").toLowerCase();
      if (q && !(name.includes(q) || email.includes(q))) return false;
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (optionFilter !== "all" && f?.engagement_option !== optionFilter) return false;
      return true;
    });
  }, [rows, q, statusFilter, optionFilter]);

  const filteredForms = useMemo(() => {
    const list = allForms.filter((f) => {
      const name = ((staffById.get(f.user_id)?.full_name as string) || f.full_legal_name || "").toLowerCase();
      const email = ((staffById.get(f.user_id)?.email as string) || f.email || "").toLowerCase();
      if (q && !(name.includes(q) || email.includes(q))) return false;
      if (formStatusFilter !== "all" && f.status !== formStatusFilter) return false;
      if (optionFilter !== "all" && f.engagement_option !== optionFilter) return false;
      return true;
    });
    const rank = (f: EngagementForm) =>
      f.status === "submitted" ? 0 : f.status === "rejected" ? 1 : 2;
    return list.sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (rank(a) === 0) return a.created_at.localeCompare(b.created_at);
      return b.updated_at.localeCompare(a.updated_at);
    });
  }, [allForms, q, formStatusFilter, optionFilter]);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  /** Opens the review dialog and hydrates the Part K fields with autofills. */
  async function openView(formRow: EngagementForm) {
    setProfileUserId(null);
    setViewUserId(formRow.user_id);
    const defaultRole =
      formRow.approved_role ??
      (formRow.engagement_option === "independent_referral" ? "Associate Capital Analyst" : "");
    // Fetch current rate_card_approved from profile
    const { data: prof } = await newTables
      .from("profiles")
      .select("rate_card_approved")
      .eq("id", formRow.user_id)
      .maybeSingle();
    setVerify({
      classification: formRow.classification_confirmed ?? formRow.engagement_option,
      approvedRole: defaultRole,
      remuneration: formRow.approved_remuneration ?? bulletinRemuneration(defaultRole),
      commission: formRow.approved_commission_schedule ?? bulletinCommission(defaultRole),
      effectiveDate: formRow.effective_date ?? "",
      managerName: formRow.manager_name || adminName,
      notes: formRow.review_notes ?? "",
      rateCardAccess: prof?.rate_card_approved === true,
    });
  }

  /** Autofills the bulletin's remuneration band and commission for a role. */
  function onApprovedRoleChange(roleName: string) {
    setVerify((v) => ({
      ...v,
      approvedRole: roleName,
      remuneration: bulletinRemuneration(roleName) || v.remuneration,
      commission: bulletinCommission(roleName) || v.commission,
    }));
  }

  /** Autofills the Option 1 commission-only defaults for an independent referral. */
  function onClassificationChange(value: string) {
    setVerify((v) => ({
      ...v,
      classification: value,
      remuneration:
        v.remuneration ||
        (value === "independent_referral"
          ? "Commission-only — no retainer or salary payable"
          : ""),
      commission:
        v.commission ||
        (value === "independent_referral" ? "1% of eligible Murivest fee revenue" : ""),
    }));
  }

  function openAssign(userId?: string) {
    setOpen(true);
    setSelectedUserId(userId ?? "");
    setCountryId("");
    setSupervisorId("");
  }

  function exportCsv() {
    const header = [
      "Name", "Email", "Telephone", "National ID / Passport", "Engagement option requested",
      "Form status", "Requested salary (KES)", "Requested housing", "Requested commission schedule",
      "Classification confirmed", "Approved role", "Approved remuneration",
      "Approved commission schedule", "Effective date", "Manager name",
      "Onboarding status", "Country", "Terms accepted at", "Onboarding approved at",
      "Operational access", "Suspended", "Form submitted at", "Reviewed at", "Review notes",
    ];
    const lines: (string | number | null | undefined)[][] = [header];
    for (const r of filteredRows) {
      const f = formByUser.get(r.user_id);
      lines.push([
        displayName(r.user_id, f),
        staffById.get(r.user_id)?.email ?? f?.email ?? "",
        f?.telephone ?? "",
        f?.national_id_passport ?? "",
        f
          ? f.engagement_option === "formal_employment"
            ? "Option 2 — Formal Employment"
            : "Option 1 — Independent Associate Referral"
          : "",
        f?.status ?? "",
        f?.option2_basic_salary ?? "",
        f?.option2_housing ?? "",
        f?.option2_commission_schedule ?? "",
        f?.classification_confirmed ?? "",
        f?.approved_role ?? "",
        f?.approved_remuneration ?? "",
        f?.approved_commission_schedule ?? "",
        f?.effective_date ?? "",
        f?.manager_name ?? "",
        r.status,
        r.country_id ? countryById.get(r.country_id)?.display_name ?? r.country_id : "",
        r.terms_accepted_at ?? "",
        r.approved_at ?? "",
        r.operational_access_granted_at ? "Active" : "Restricted",
        r.suspended_at ?? "",
        f?.created_at ?? "",
        f?.reviewed_at ?? "",
        f?.review_notes ?? "",
      ]);
    }
    downloadCsv(`murivest-onboarding-${new Date().toISOString().slice(0, 10)}.csv`, lines);
    toast.success("Exported the filtered onboarding records to CSV.");
  }

  if (isLoading) return <LoadingState label="Loading onboarding records…" />;

  const pending = rows.filter(
    (r) => r.status === "terms_accepted" || r.status === "approved" || r.status === "applicant",
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Onboarding management"
        description="Illustrated dashboard of every application: approve engagement forms (Part K), inspect staff profiles and documents, assign countries and supervisors, and control access."
        actions={
          can("onboarding.manage") ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => queryClient.invalidateQueries()}>
                Refresh
              </Button>
              <Button variant="outline" onClick={exportCsv}>
                Export CSV
              </Button>
              <Button onClick={() => openAssign()}>+ Approve application</Button>
            </div>
          ) : null
        }
      />

      {/* ----------------------------------------------------------------- */}
      {/* KPI row                                                            */}
      {/* ----------------------------------------------------------------- */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Staff on record" value={String(stats.staff)} tone="default" />
        <StatCard label="Forms awaiting approval" value={String(stats.submitted)} tone="warning" />
        <StatCard label="Forms approved" value={String(stats.verified)} tone="success" />
        <StatCard label="Rejected — revising" value={String(stats.rejected)} tone="destructive" />
        <StatCard label="Operational access active" value={String(stats.operational)} tone="success" />
        <StatCard label="Documents on file" value={String(stats.documents)} tone="default" />
      </div>

      {/* ----------------------------------------------------------------- */}
      {/* Needs attention                                                    */}
      {/* ----------------------------------------------------------------- */}
      <Panel title="Needs your attention">
        {attention.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            All clear — nothing is waiting on management right now.
          </p>
        ) : (
          <ul className="space-y-3">
            {attention.map((item) => (
              <li
                key={item.key}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2"
              >
                <p className="text-sm text-muted-foreground">{item.text}</p>
                {item.actionLabel && item.run && (
                  <Button size="sm" onClick={item.run}>
                    {item.actionLabel}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* ----------------------------------------------------------------- */}
      {/* Illustrated dashboard                                              */}
      {/* ----------------------------------------------------------------- */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Onboarding pipeline">
          <div className="space-y-3">
            {funnel.map((s) => (
              <div key={s.label} className="space-y-1">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-muted-foreground">{s.label}</span>
                  <span className="font-medium text-foreground">{s.count}</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-muted">
                  <div className="h-2.5 rounded-full bg-primary" style={{ width: `${s.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Engagement classification split">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-emerald-500"
              style={{ width: `${(optionSplit.independent / optionSplit.total) * 100}%` }}
            />
            <div
              className="h-full bg-sky-500"
              style={{ width: `${(optionSplit.formal / optionSplit.total) * 100}%` }}
            />
          </div>
          <div className="mt-4 space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-muted-foreground">
                <span className="size-2.5 rounded-full bg-emerald-500" />
                Option 1 — Independent referral
              </span>
              <span className="font-medium text-foreground">
                {optionSplit.independent} (
                {Math.round((optionSplit.independent / optionSplit.total) * 100)}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-muted-foreground">
                <span className="size-2.5 rounded-full bg-sky-500" />
                Option 2 — Formal employment
              </span>
              <span className="font-medium text-foreground">
                {optionSplit.formal} ({Math.round((optionSplit.formal / optionSplit.total) * 100)}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-muted-foreground">
                <span className="size-2.5 rounded-full bg-border" />
                No form yet
              </span>
              <span className="font-medium text-foreground">{optionSplit.none}</span>
            </div>
          </div>
        </Panel>

        <Panel title="Form submissions — last 8 weeks">
          <div className="flex h-32 items-end gap-2">
            {weekly.map((w) => (
              <div key={w.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="text-xs font-medium text-foreground">{w.count}</span>
                <div
                  className="w-full rounded-t bg-primary/70"
                  style={{ height: `${Math.max(4, Math.round((w.count / weeklyMax) * 100))}%` }}
                />
                <span className="text-[10px] text-muted-foreground">{w.label}</span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Staff assigned by country">
          {countryBars.length === 0 ? (
            <p className="text-sm text-muted-foreground">No country assignments yet.</p>
          ) : (
            <div className="space-y-3">
              {countryBars.map((c) => (
                <div key={c.name} className="space-y-1">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-muted-foreground">{c.name}</span>
                    <span className="font-medium text-foreground">{c.count}</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-muted">
                    <div
                      className="h-2.5 rounded-full bg-primary/80"
                      style={{ width: `${Math.max(6, Math.round((c.count / countryMax) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* ----------------------------------------------------------------- */}
      {/* Filters + workspaces                                               */}
      {/* ----------------------------------------------------------------- */}
      <Panel title="Where to act">
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Engagement forms</span> — open{" "}
          <span className="font-medium text-foreground">Review &amp; decide</span> on each submitted
          form: verify Parts A–J and the documents, then{" "}
          <span className="font-medium text-foreground">Approve &amp; accept</span> with Part K or
          request changes. <span className="font-medium text-foreground">Pipeline</span> — assign a
          country and supervisor to activate access.{" "}
          <span className="font-medium text-foreground">Staff &amp; documents</span> — full profiles,
          photo thumbnails and access controls.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            className={INPUT_CLS}
            placeholder="Search name or email…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Onboarding status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All onboarding statuses</SelectItem>
              {PIPELINE_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={formStatusFilter} onValueChange={setFormStatusFilter}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Form status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All form statuses</SelectItem>
              <SelectItem value="submitted">Awaiting approval</SelectItem>
              <SelectItem value="verified">Approved</SelectItem>
              <SelectItem value="rejected">Rejected — revising</SelectItem>
            </SelectContent>
          </Select>
          <Select value={optionFilter} onValueChange={setOptionFilter}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Engagement option" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All engagement options</SelectItem>
              <SelectItem value="independent_referral">Option 1 — Independent referral</SelectItem>
              <SelectItem value="formal_employment">Option 2 — Formal employment</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="mt-4 flex gap-1 rounded-lg border border-border bg-muted/40 p-1">
          {(
            [
              ["pipeline", `Pipeline (${filteredRows.length})`],
              ["forms", `Engagement forms (${filteredForms.length})`],
              ["people", `Staff & documents (${filteredRows.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition ${
                tab === key
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </Panel>

      {/* ----------------------------------------------------------------- */}
      {/* TAB 1 — Pipeline                                                   */}
      {/* ----------------------------------------------------------------- */}
      {tab === "pipeline" &&
        (filteredRows.length === 0 ? (
          <EmptyState
            message="No onboarding records match the filters."
            hint="Adjust the search or filters, or wait for new applications."
          />
        ) : (
          <DataTable
            columns={["Name", "Email", "Status", "Engagement form", "Country", "Terms accepted", "Approved", "Operational", ""]}
            empty={false}
          >
            {filteredRows.map((r) => {
              const formRow = formByUser.get(r.user_id);
              const meta = formRow ? formStatusMeta(formRow.status) : null;
              return (
                <Row key={r.id}>
                  <Cell>
                    <p className="font-medium">{displayName(r.user_id, formRow)}</p>
                    <p className="text-xs text-muted-foreground">{roleTitle(r.role)}</p>
                  </Cell>
                  <Cell muted>
                    {text(staffById.get(r.user_id)?.email ?? formRow?.email)}
                  </Cell>
                  <Cell muted>
                    <StatusBadge
                      tone={
                        r.status === "active" || r.status === "approved"
                          ? "success"
                          : r.status === "terms_accepted"
                            ? "warning"
                            : r.status === "suspended" || r.status === "offboarded"
                              ? "danger"
                              : "neutral"
                      }
                    >
                      {r.status.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                    </StatusBadge>
                  </Cell>
                  <Cell muted>
                    {formRow && meta ? (
                      <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                    ) : (
                      "No form yet"
                    )}
                  </Cell>
                  <Cell muted>
                    {r.country_id ? countryById.get(r.country_id)?.display_name ?? "Assigned" : "—"}
                  </Cell>
                  <Cell muted>
                    {r.terms_accepted_at ? formatDateTime(r.terms_accepted_at) : "—"}
                  </Cell>
                  <Cell muted>{r.approved_at ? formatDateTime(r.approved_at) : "—"}</Cell>
                  <Cell muted>
                    {r.suspended_at
                      ? "Suspended"
                      : r.operational_access_granted_at
                        ? formatDateTime(r.operational_access_granted_at)
                        : "—"}
                  </Cell>
                  {can("onboarding.manage") && (
                    <Cell>
                      <div className="flex flex-wrap gap-2">
                        {formRow && (
                          <Button size="sm" variant="outline" onClick={() => openView(formRow)}>
                            Review
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openAssign(r.user_id)}
                        >
                          Assign
                        </Button>
                      </div>
                    </Cell>
                  )}
                </Row>
              );
            })}
          </DataTable>
        ))}

      {/* ----------------------------------------------------------------- */}
      {/* TAB 2 — Engagement forms                                           */}
      {/* ----------------------------------------------------------------- */}
      {tab === "forms" &&
        (filteredForms.length === 0 ? (
          <EmptyState
            message="No engagement forms match the filters."
            hint="Submitted forms appear here the moment a staff member completes Parts A–J with uploads."
          />
        ) : (
          <DataTable
            columns={["Candidate", "Engagement option", "Form status", "Submitted", "Reviewed", "Documents", ""]}
            empty={false}
          >
            {filteredForms.map((f) => {
              const meta = formStatusMeta(f.status);
              return (
                <Row key={f.id}>
                  <Cell>
                    <p className="font-medium">{displayName(f.user_id, f)}</p>
                    <p className="text-xs text-muted-foreground">{text(f.email)}</p>
                  </Cell>
                  <Cell muted>
                    {f.engagement_option === "formal_employment"
                      ? "Option 2 — Formal employment"
                      : "Option 1 — Independent referral"}
                  </Cell>
                  <Cell muted>
                    <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                    {(() => {
                      const missing = missingEngagementFields(f);
                      return missing.length > 0 && (f.status === "submitted" || f.status === "verified") ? (
                        <p className="mt-1 max-w-56 text-xs font-medium text-amber-600">
                          Incomplete — missing {missing.join(", ")}. Staff member must complete
                          and re-submit before approval.
                        </p>
                      ) : null;
                    })()}
                    {f.review_notes && (
                      <p className="mt-1 max-w-56 truncate text-xs text-muted-foreground">
                        {f.review_notes}
                      </p>
                    )}
                  </Cell>
                  <Cell muted>{formatDateTime(f.created_at)}</Cell>
                  <Cell muted>{f.reviewed_at ? formatDateTime(f.reviewed_at) : "—"}</Cell>
                  <Cell muted>Photo + ID front/back</Cell>
                  {can("onboarding.manage") && (
                    <Cell>
                      <Button size="sm" onClick={() => openView(f)}>
                        Review &amp; decide
                      </Button>
                    </Cell>
                  )}
                </Row>
              );
            })}
          </DataTable>
        ))}

      {/* ----------------------------------------------------------------- */}
      {/* TAB 3 — Staff & documents                                          */}
      {/* ----------------------------------------------------------------- */}
      {tab === "people" &&
        (filteredRows.length === 0 ? (
          <EmptyState
            message="No staff match the filters."
            hint="Every registered staff member appears here with their submitted profile and documents."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredRows.map((r) => {
              const f = formByUser.get(r.user_id);
              const photo = f ? photoUrls?.[f.passport_photo_path] : undefined;
              const name = displayName(r.user_id, f);
              const initials = name
                .split(" ")
                .map((w) => w[0])
                .slice(0, 2)
                .join("")
                .toUpperCase();
              const meta = f ? formStatusMeta(f.status) : null;
              return (
                <div key={r.id} className="space-y-3 rounded-lg border border-border p-4">
                  <div className="flex items-center gap-3">
                    {photo ? (
                      <img
                        src={photo}
                        alt={name}
                        className="size-12 rounded-full border border-border object-cover"
                      />
                    ) : (
                      <div className="flex size-12 items-center justify-center rounded-full border border-border bg-muted text-sm font-semibold text-muted-foreground">
                        {initials || "?"}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {text(staffById.get(r.user_id)?.email ?? f?.email)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <StatusBadge
                      tone={
                        r.status === "active" || r.status === "approved"
                          ? "success"
                          : r.status === "terms_accepted"
                            ? "warning"
                            : r.status === "suspended" || r.status === "offboarded"
                              ? "danger"
                              : "neutral"
                      }
                    >
                      {r.status.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                    </StatusBadge>
                    {meta && <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>}
                    {r.linkedin_position_confirmed_at && r.social_follow_confirmed_at ? (
                      <StatusBadge tone="success">LinkedIn ✓</StatusBadge>
                    ) : (
                      <StatusBadge tone="warning">LinkedIn pending</StatusBadge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    <p>Role: {roleTitle(r.role)}</p>
                    {r.linkedin_profile_url ? (
                      <p className="truncate">
                        LinkedIn:{" "}
                        <a
                          href={r.linkedin_profile_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary underline underline-offset-4"
                        >
                          {r.linkedin_profile_url}
                        </a>
                      </p>
                    ) : null}
                    <p>
                      Access:{" "}
                      {r.suspended_at
                        ? "Suspended"
                        : r.operational_access_granted_at
                          ? `Active since ${formatDateTime(r.operational_access_granted_at)}`
                          : "Restricted"}
                    </p>
                  </div>
                  {can("onboarding.manage") && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setProfileUserId(r.user_id)}
                      >
                        Profile &amp; documents
                      </Button>
                      {f && (
                        <Button size="sm" variant="outline" onClick={() => openView(f)}>
                          Review form
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => openAssign(r.user_id)}>
                        Assign
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}

      {/* ----------------------------------------------------------------- */}
      {/* Career ladder reference                                            */}
      {/* ----------------------------------------------------------------- */}
      <Panel title="Career ladder & remuneration reference">
        <p className="mb-3 text-sm text-muted-foreground">
          Autofill source for Part K approvals — Murivest recruitment bulletin, "Compensation &amp;
          Career Progression" (monthly salary in KES; commission as % of Murivest revenue). Selecting
          a role in the review dialog fills the band automatically; adjust before confirming.
        </p>
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="px-3 py-2 text-left font-medium text-foreground">Career level</th>
                <th className="px-3 py-2 text-left font-medium text-foreground">Monthly salary (KES)</th>
                <th className="px-3 py-2 text-left font-medium text-foreground">Commission</th>
                <th className="px-3 py-2 text-left font-medium text-foreground">Key focus</th>
              </tr>
            </thead>
            <tbody>
              {CAREER_LADDER.map((l) => (
                <tr key={l.role} className="border-t border-border">
                  <td className="px-3 py-2 font-medium text-foreground">{l.role}</td>
                  <td className="px-3 py-2 text-muted-foreground">{l.salary}</td>
                  <td className="px-3 py-2 text-muted-foreground">{l.commission}</td>
                  <td className="px-3 py-2 text-muted-foreground">{l.focus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* ----------------------------------------------------------------- */}
      {/* Dialog — assign country & supervisor (activate)                    */}
      {/* ----------------------------------------------------------------- */}
      {can("onboarding.manage") && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Approve onboarding</DialogTitle>
              <DialogDescription>
                Select the applicant, then assign a country and supervisor to activate operational
                access.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 p-4">
              {selectedUserId && (
                <div className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                  {selectedForm ? (
                    <>
                      <p>
                        <span className="font-medium text-foreground">Engagement form:</span>{" "}
                        {formStatusMeta(selectedForm.status).label}
                      </p>
                      {selectedForm.approved_role && (
                        <p>
                          Approved role: {selectedForm.approved_role}
                          {selectedForm.approved_remuneration
                            ? ` — ${selectedForm.approved_remuneration}`
                            : ""}
                        </p>
                      )}
                      {selectedForm.status !== "verified" && (
                        <p className="text-amber-600">
                          This form has not been approved yet. Use "Review &amp; decide" in the
                          Engagement forms tab first.
                        </p>
                      )}
                    </>
                  ) : (
                    <p>No engagement form on file for this applicant yet.</p>
                  )}
                </div>
              )}
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Applicant</label>
                <Select value={selectedUserId} onValueChange={setSelectedUserId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select applicant" />
                  </SelectTrigger>
                  <SelectContent>
                    {pending.map((r) => (
                      <SelectItem key={r.user_id} value={r.user_id}>
                        {displayName(r.user_id, formByUser.get(r.user_id))} —{" "}
                        {text(staffById.get(r.user_id)?.email)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Country</label>
                <Select value={countryId} onValueChange={setCountryId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select country" />
                  </SelectTrigger>
                  <SelectContent>
                    {(countries ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Supervisor</label>
                <Select value={supervisorId} onValueChange={setSupervisorId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select supervisor" />
                  </SelectTrigger>
                  <SelectContent>
                    {(staff ?? []).map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.full_name || s.email}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => approve.mutate()}
                disabled={approve.isPending || !selectedUserId || !countryId}
              >
                {approve.isPending ? "Approving…" : "Approve & activate access"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ----------------------------------------------------------------- */}
      {/* Dialog — engagement form review & decision (Part K)                */}
      {/* ----------------------------------------------------------------- */}
      {can("onboarding.manage") && (
        <Dialog open={!!viewedForm} onOpenChange={(o) => !o && setViewUserId(null)}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Engagement form review &amp; decision</DialogTitle>
              <DialogDescription>
                Parts A–J as submitted by {viewedName}. Verify the profile and documents, then
                approve and accept with Part K — or request changes.
              </DialogDescription>
            </DialogHeader>

            {viewedForm && (
              <div className="space-y-5 p-1">
                <div className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">{viewedName}</span> —{" "}
                    {text(viewedStaff?.email ?? viewedForm.email)} · role{" "}
                    {roleTitle(viewedRow?.role)} · registered{" "}
                    {formatDateTime(viewedForm.created_at)}
                  </p>
                </div>

                {missingEngagementFields(viewedForm).length > 0 &&
                  (viewedForm.status === "submitted" || viewedForm.status === "verified") && (
                    <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
                      <p className="font-medium">This form is missing required details.</p>
                      <p className="mt-1 text-muted-foreground">
                        Missing: {missingEngagementFields(viewedForm).join(", ")}. Approval is
                        blocked until the staff member completes these details and re-submits the
                        form (the reporting/assigned manager is the only field they may leave
                        out).
                      </p>
                    </div>
                  )}

                <div className="rounded-md border border-border p-4">
                  <p className="text-sm font-semibold text-foreground">
                    Part A — Candidate information
                  </p>
                  <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                    <p>
                      <span className="text-muted-foreground">Full legal name:</span>{" "}
                      {viewedForm.full_legal_name}
                    </p>
                    <p>
                      <span className="text-muted-foreground">National ID / Passport:</span>{" "}
                      {viewedForm.national_id_passport}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Telephone:</span>{" "}
                      {viewedForm.telephone}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Email:</span> {viewedForm.email}
                    </p>
                    <p className="sm:col-span-2">
                      <span className="text-muted-foreground">Residential address:</span>{" "}
                      {viewedForm.residential_address}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Emergency contact:</span>{" "}
                      {viewedForm.emergency_contact}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Proposed commencement:</span>{" "}
                      {viewedForm.proposed_commencement_date ?? "—"}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Reporting manager:</span>{" "}
                      {viewedForm.reporting_manager ?? "—"}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Signed:</span>{" "}
                      {formatDateTime(viewedForm.signed_at)}
                    </p>
                  </div>
                </div>

                <div className="rounded-md border border-border p-4">
                  <p className="text-sm font-semibold text-foreground">
                    Part B — Engagement classification proposed
                  </p>
                  <p className="mt-2 text-sm text-foreground">
                    {viewedForm.engagement_option === "formal_employment"
                      ? "Option 2 — Formal Employment"
                      : "Option 1 — Independent Associate Referral Engagement"}
                  </p>
                  {viewedForm.engagement_option === "formal_employment" && (
                    <div className="mt-2 grid gap-1 text-sm text-muted-foreground">
                      <p>
                        Basic monthly salary:{" "}
                        {viewedForm.option2_basic_salary
                          ? `KES ${viewedForm.option2_basic_salary.toLocaleString()}`
                          : "—"}
                      </p>
                      <p>Housing arrangement: {text(viewedForm.option2_housing)}</p>
                      <p>Commission schedule: {text(viewedForm.option2_commission_schedule)}</p>
                      <p>
                        Employment commencement date: {viewedForm.option2_commencement_date ?? "—"}
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded-md border border-border p-4 text-sm">
                  <p className="font-semibold text-foreground">Part J — Acknowledgement</p>
                  <p className="mt-2 text-muted-foreground">
                    {viewedForm.acknowledgement_accepted ? "Acknowledged" : "Not acknowledged"} —
                    signed by {viewedForm.signature_name} on {formatDateTime(viewedForm.signed_at)}.
                  </p>
                </div>

                <div className="rounded-md border border-border p-4">
                  <p className="text-sm font-semibold text-foreground">Staff profile documents</p>
                  <p className="mb-3 text-xs text-muted-foreground">
                    Click any document to enlarge it. Secure links expire after one hour.
                  </p>
                  <DocGrid
                    urls={reviewDocs.data}
                    loading={reviewDocs.isLoading}
                    error={reviewDocs.isError ? (reviewDocs.error as Error).message : null}
                    onOpen={(url, label) => setViewer({ url, label })}
                  />
                </div>

                <div className="space-y-4 rounded-md border border-border p-4">
                  <p className="text-sm font-semibold text-foreground">
                    Part K — Murivest management approval
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-foreground">
                        Engagement classification confirmed
                      </label>
                      <Select
                        value={verify.classification}
                        onValueChange={onClassificationChange}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Confirm classification" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="independent_referral">
                            Independent referral engagement
                          </SelectItem>
                          <SelectItem value="formal_employment">Formal employment</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-foreground">Approved role</label>
                      <Select value={verify.approvedRole} onValueChange={onApprovedRoleChange}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select role (autofills salary)" />
                        </SelectTrigger>
                        <SelectContent>
                          {CAREER_LADDER.map((l) => (
                            <SelectItem key={l.role} value={l.role}>
                              {l.role}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-foreground">
                        Approved remuneration
                      </label>
                      <input
                        className={INPUT_CLS}
                        value={verify.remuneration}
                        onChange={(e) => setVerify((v) => ({ ...v, remuneration: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-foreground">
                        Approved commission schedule
                      </label>
                      <input
                        className={INPUT_CLS}
                        value={verify.commission}
                        onChange={(e) => setVerify((v) => ({ ...v, commission: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <label className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <input
                          type="checkbox"
                          checked={verify.rateCardAccess}
                          onChange={(e) => setVerify((v) => ({ ...v, rateCardAccess: e.target.checked }))}
                          className="h-4 w-4 rounded border-input"
                        />
                        Grant rate card / pay-per-upload access
                      </label>
                      <p className="text-xs text-muted-foreground ml-6">
                        Enables the staff member to log work entries and earn via the rate card program.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-foreground">Effective date</label>
                      <input
                        type="date"
                        className={INPUT_CLS}
                        value={verify.effectiveDate}
                        onChange={(e) => setVerify((v) => ({ ...v, effectiveDate: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-foreground">Manager name</label>
                      <input
                        className={INPUT_CLS}
                        value={verify.managerName}
                        onChange={(e) => setVerify((v) => ({ ...v, managerName: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <label className="text-sm font-medium text-foreground">
                        Review notes (required when requesting changes)
                      </label>
                      <textarea
                        className={`${INPUT_CLS} min-h-20`}
                        value={verify.notes}
                        onChange={(e) => setVerify((v) => ({ ...v, notes: e.target.value }))}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            <DialogFooter className="flex-wrap gap-2">
              {viewedForm && viewedForm.status !== "submitted" && (
                <Button
                  variant="outline"
                  onClick={() => reopenForm.mutate()}
                  disabled={reopenForm.isPending || verifyForm.isPending || rejectForm.isPending}
                >
                  {reopenForm.isPending ? "Re-opening…" : "Re-open review"}
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => setViewUserId(null)}
                disabled={verifyForm.isPending || rejectForm.isPending || reopenForm.isPending}
              >
                Close
              </Button>
              <Button
                variant="destructive"
                onClick={() => rejectForm.mutate()}
                disabled={verifyForm.isPending || rejectForm.isPending || reopenForm.isPending}
              >
                {rejectForm.isPending ? "Saving…" : "Request changes / reject"}
              </Button>
              <Button
                onClick={() => verifyForm.mutate()}
                disabled={verifyForm.isPending || rejectForm.isPending || reopenForm.isPending}
              >
                {verifyForm.isPending ? "Saving…" : "Approve & accept form"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ----------------------------------------------------------------- */}
      {/* Dialog — staff profile & documents                                 */}
      {/* ----------------------------------------------------------------- */}
      {can("onboarding.manage") && (
        <Dialog open={!!profileUserId} onOpenChange={(o) => !o && setProfileUserId(null)}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Staff profile — {profileName}</DialogTitle>
              <DialogDescription>
                Submitted engagement form data, uploaded documents and the onboarding timeline, with
                management actions.
              </DialogDescription>
            </DialogHeader>

            {profileRow && (
              <div className="space-y-5 p-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    tone={
                      profileRow.status === "active" || profileRow.status === "approved"
                        ? "success"
                        : profileRow.status === "terms_accepted"
                          ? "warning"
                          : profileRow.status === "suspended" || profileRow.status === "offboarded"
                            ? "danger"
                            : "neutral"
                    }
                  >
                    {profileRow.status.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                  </StatusBadge>
                  {profileForm && (
                    <StatusBadge tone={formStatusMeta(profileForm.status).tone}>
                      {formStatusMeta(profileForm.status).label}
                    </StatusBadge>
                  )}
                </div>

                <div className="rounded-md border border-border p-4">
                  <p className="text-sm font-semibold text-foreground">Profile &amp; contact</p>
                  <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                    <p>
                      <span className="text-muted-foreground">Email:</span>{" "}
                      {text(profileStaff?.email ?? profileForm?.email)}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Role:</span>{" "}
                      {roleTitle(profileRow.role)}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Telephone:</span>{" "}
                      {text(profileForm?.telephone)}
                    </p>
                    <p>
                      <span className="text-muted-foreground">National ID / Passport:</span>{" "}
                      {text(profileForm?.national_id_passport)}
                    </p>
                    <p className="sm:col-span-2">
                      <span className="text-muted-foreground">Residential address:</span>{" "}
                      {text(profileForm?.residential_address)}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Emergency contact:</span>{" "}
                      {text(profileForm?.emergency_contact)}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Reporting manager:</span>{" "}
                      {text(profileForm?.reporting_manager)}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Country:</span>{" "}
                      {profileRow.country_id
                        ? countryById.get(profileRow.country_id)?.display_name ?? "Assigned"
                        : "—"}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Supervisor:</span>{" "}
                      {profileRow.supervisor_id
                        ? staffName(staff, profileRow.supervisor_id)
                        : "—"}
                    </p>
                  </div>
                </div>

                {profileForm && (
                  <div className="rounded-md border border-border p-4">
                    <p className="text-sm font-semibold text-foreground">Engagement</p>
                    <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                      <p>
                        <span className="text-muted-foreground">Option requested:</span>{" "}
                        {profileForm.engagement_option === "formal_employment"
                          ? "Option 2 — Formal employment"
                          : "Option 1 — Independent referral"}
                      </p>
                      <p>
                        <span className="text-muted-foreground">Classification confirmed:</span>{" "}
                        {profileForm.classification_confirmed
                          ? profileForm.classification_confirmed === "formal_employment"
                            ? "Formal employment"
                            : "Independent referral"
                          : "—"}
                      </p>
                      <p>
                        <span className="text-muted-foreground">Requested salary:</span>{" "}
                        {profileForm.engagement_option === "formal_employment"
                          ? profileForm.option2_basic_salary
                            ? `KES ${profileForm.option2_basic_salary.toLocaleString()}`
                            : "—"
                          : "Commission-only — no retainer"}
                      </p>
                      <p>
                        <span className="text-muted-foreground">Approved role:</span>{" "}
                        {text(profileForm.approved_role)}
                      </p>
                      <p>
                        <span className="text-muted-foreground">Approved remuneration:</span>{" "}
                        {text(profileForm.approved_remuneration)}
                      </p>
                      <p>
                        <span className="text-muted-foreground">Approved commission:</span>{" "}
                        {text(profileForm.approved_commission_schedule)}
                      </p>
                      <p>
                        <span className="text-muted-foreground">Effective date:</span>{" "}
                        {profileForm.effective_date ?? "—"}
                      </p>
                      <p>
                        <span className="text-muted-foreground">Verified by:</span>{" "}
                        {text(profileForm.manager_name)}
                        {profileForm.reviewed_at
                          ? ` on ${formatDateTime(profileForm.reviewed_at)}`
                          : ""}
                      </p>
                    </div>
                  </div>
                )}

                <div className="rounded-md border border-border p-4">
                  <p className="text-sm font-semibold text-foreground">Onboarding timeline</p>
                  <div className="mt-3 space-y-3">
                    {(
                      [
                        ["Account registered", profileRow.created_at],
                        ["Engagement form submitted", profileForm?.created_at ?? null],
                        ["Terms & conditions accepted", profileRow.terms_accepted_at],
                        [
                          "Form approved by management",
                          profileForm?.status === "verified" ? profileForm.reviewed_at : null,
                        ],
                        ["Onboarding approved", profileRow.approved_at],
                        ["Operational access granted", profileRow.operational_access_granted_at],
                        ["Suspended", profileRow.suspended_at],
                        ["Offboarded", profileRow.offboarded_at],
                      ] as [string, string | null][]
                    )
                      .filter(([, at]) => !!at)
                      .map(([label, at]) => (
                        <div key={label} className="flex items-start gap-3 text-sm">
                          <span className="mt-1.5 size-2 rounded-full bg-primary" />
                          <div>
                            <p className="text-foreground">{label}</p>
                            <p className="text-xs text-muted-foreground">{formatDateTime(at)}</p>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                <div className="rounded-md border border-border p-4">
                  <p className="text-sm font-semibold text-foreground">Uploaded documents</p>
                  <p className="mb-3 text-xs text-muted-foreground">
                    Click any document to enlarge it. Secure links expire after one hour.
                  </p>
                  {profileForm ? (
                    <DocGrid
                      urls={profileDocs.data}
                      loading={profileDocs.isLoading}
                      error={profileDocs.isError ? (profileDocs.error as Error).message : null}
                      onOpen={(url, label) => setViewer({ url, label })}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No engagement form on file yet — documents appear once the staff member
                      submits Parts A–J with uploads.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {profileRow.operational_access_granted_at && !profileRow.suspended_at ? (
                    <Button
                      variant="outline"
                      onClick={() =>
                        setConfirm({
                          title: "Revoke operational access",
                          body: `${profileName} will immediately lose access to operational systems. The onboarding record is kept.`,
                          confirmLabel: "Revoke access",
                          destructive: true,
                          run: () =>
                            accessMutation.mutate({ userId: profileRow.user_id, grant: false }),
                        })
                      }
                    >
                      Revoke operational access
                    </Button>
                  ) : (
                    <Button
                      onClick={() =>
                        setConfirm({
                          title: "Grant operational access",
                          body: `Grant ${profileName} immediate access to operational systems?`,
                          confirmLabel: "Grant access",
                          run: () =>
                            accessMutation.mutate({ userId: profileRow.user_id, grant: true }),
                        })
                      }
                    >
                      Grant operational access
                    </Button>
                  )}
                  {profileRow.suspended_at ? (
                    <Button
                      variant="outline"
                      onClick={() =>
                        setConfirm({
                          title: "Reactivate staff member",
                          body: `Reactivate ${profileName} and clear the suspension?`,
                          confirmLabel: "Reactivate",
                          run: () =>
                            suspendMutation.mutate({ userId: profileRow.user_id, suspend: false }),
                        })
                      }
                    >
                      Reactivate
                    </Button>
                  ) : (
                    <Button
                      variant="destructive"
                      onClick={() =>
                        setConfirm({
                          title: "Suspend staff member",
                          body: `${profileName} will be suspended with immediate effect. The onboarding record and engagement form are kept.`,
                          confirmLabel: "Suspend",
                          destructive: true,
                          run: () =>
                            suspendMutation.mutate({ userId: profileRow.user_id, suspend: true }),
                        })
                      }
                    >
                      Suspend
                    </Button>
                  )}
                  {profileForm && (
                    <Button variant="outline" onClick={() => openView(profileForm)}>
                      Review form
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => openAssign(profileRow.user_id)}>
                    Assign country &amp; supervisor
                  </Button>
                </div>
              </div>
            )}

            <DialogFooter>
              <Button onClick={() => setProfileUserId(null)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ----------------------------------------------------------------- */}
      {/* Dialog — document viewer                                           */}
      {/* ----------------------------------------------------------------- */}
      <Dialog open={!!viewer} onOpenChange={(o) => !o && setViewer(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{viewer?.label ?? "Document"}</DialogTitle>
            <DialogDescription>
              Opened from the private staff-documents bucket. The secure link expires after one
              hour.
            </DialogDescription>
          </DialogHeader>
          {viewer?.url && (
            <img
              src={viewer.url}
              alt={viewer.label}
              className="max-h-[70vh] w-full rounded-md border border-border object-contain"
            />
          )}
          <DialogFooter>
            {viewer?.url && (
              <Button
                variant="outline"
                onClick={() => window.open(viewer.url, "_blank", "noopener,noreferrer")}
              >
                Open in new tab
              </Button>
            )}
            <Button onClick={() => setViewer(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ----------------------------------------------------------------- */}
      {/* Dialog — confirm destructive / access actions                      */}
      {/* ----------------------------------------------------------------- */}
      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{confirm?.title ?? "Confirm"}</DialogTitle>
            <DialogDescription>{confirm?.body ?? ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant={confirm?.destructive ? "destructive" : "default"}
              onClick={() => confirm?.run()}
            >
              {confirm?.confirmLabel ?? "Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}