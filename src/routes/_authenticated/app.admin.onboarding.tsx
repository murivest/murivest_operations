import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { callRpc, listCountries, listStaff, newTables, staffName } from "@/lib/queries";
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

// Career ladder & remuneration reference — Murivest recruitment bulletin,
// "Compensation & Career Progression". Selecting an approved role in the
// verification dialog autofills the remuneration band and commission.
const CAREER_LADDER = [
  {
    role: "Associate Capital Analyst",
    salary: "2,000 (independent retainer/engagement)",
    commission: "1%",
    focus: "Generate quality leads and close deals",
  },
  {
    role: "Capital Analyst",
    salary: "55,000 – 70,000",
    commission: "3%",
    focus: "Grow client relationships and transactions",
  },
  {
    role: "Senior Capital Analyst",
    salary: "75,000 – 100,000",
    commission: "5%",
    focus: "Lead larger deals and deepen market presence",
  },
  {
    role: "Capital Manager",
    salary: "100,000 – 130,000",
    commission: "8%",
    focus: "Drive significant revenue and mentor junior staff",
  },
  {
    role: "Senior Capital Manager",
    salary: "130,000 – 180,000",
    commission: "10%",
    focus: "Manage a portfolio and build strategic client relationships",
  },
  {
    role: "Principal, Capital & Investments",
    salary: "180,000+ (negotiable)",
    commission: "15%",
    focus: "Lead the business and shape our investment strategy",
  },
];

const INPUT_CLS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

type DocUrls = { passport?: string; front?: string; back?: string };

function AdminOnboardingPage() {
  const { can, profile } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [countryId, setCountryId] = useState<string>("");
  const [supervisorId, setSupervisorId] = useState<string>("");

  // Engagement form review state
  const [viewUserId, setViewUserId] = useState<string | null>(null);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docUrls, setDocUrls] = useState<DocUrls>({});
  const [docError, setDocError] = useState<string | null>(null);
  const [verify, setVerify] = useState({
    classification: "",
    approvedRole: "",
    remuneration: "",
    commission: "",
    effectiveDate: "",
    managerName: "",
    notes: "",
  });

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
      queryClient.invalidateQueries({ queryKey: ["admin-onboarding"] });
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
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await newTables
        .from("engagement_forms")
        .update({
          status: "verified",
          classification_confirmed: verify.classification || viewedForm.engagement_option,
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
        .eq("id", viewedForm.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Engagement form verified and classification confirmed.");
      queryClient.invalidateQueries({ queryKey: ["admin-engagement-forms"] });
      setViewUserId(null);
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to verify the engagement form.")),
  });

  const rejectForm = useMutation({
    mutationFn: async () => {
      if (!viewedForm) throw new Error("No engagement form selected.");
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await newTables
        .from("engagement_forms")
        .update({
          status: "rejected",
          review_notes: verify.notes || "Details or documents require revision.",
          reviewed_by: auth.user?.id ?? null,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", viewedForm.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Form rejected — the staff member can revise and resubmit.");
      queryClient.invalidateQueries({ queryKey: ["admin-engagement-forms"] });
      setViewUserId(null);
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to reject the engagement form.")),
  });

  // Open 1-hour signed URLs for the three staff documents of the form
  // currently under review. (Hook must run before any early return.)
  useEffect(() => {
    const row = viewUserId ? (forms ?? []).find((f) => f.user_id === viewUserId) : null;
    if (!row) {
      setDocUrls({});
      setDocError(null);
      return;
    }
    let cancelled = false;
    setDocsLoading(true);
    (async () => {
      const pairs: [string, string][] = [
        ["passport", row.passport_photo_path],
        ["front", row.id_front_path],
        ["back", row.id_back_path],
      ];
      const results = await Promise.all(
        pairs.map(async ([key, path]) => {
          const { data: urlData, error } = await supabase.storage
            .from("staff-documents")
            .createSignedUrl(path, 60 * 60);
          return [key, error || !urlData?.signedUrl ? "" : urlData.signedUrl] as const;
        }),
      );
      if (cancelled) return;
      const map: DocUrls = {};
      let missing = false;
      for (const [key, url] of results) {
        map[key as keyof DocUrls] = url;
        if (!url) missing = true;
      }
      setDocUrls(map);
      setDocError(
        missing
          ? "One or more documents could not be opened. Check the staff-documents storage policies."
          : null,
      );
      setDocsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [viewUserId, forms]);

  if (isLoading) return <LoadingState label="Loading onboarding records…" />;

  const rows = data ?? [];
  const pending = rows.filter(
    (r) => r.status === "terms_accepted" || r.status === "approved" || r.status === "applicant",
  );

  const formByUser = new Map<string, EngagementForm>((forms ?? []).map((f) => [f.user_id, f]));
  const viewedForm = viewUserId ? formByUser.get(viewUserId) ?? null : null;
  const viewedStaff = viewedForm ? staff?.find((s) => s.id === viewedForm.user_id) : undefined;
  const selectedForm = selectedUserId ? formByUser.get(selectedUserId) : undefined;

  // Prefill the approving manager's name from the signed-in profile.
  const adminName =
    ((profile as unknown as { full_name?: string } | null)?.full_name ?? "").trim();

  const submittedCount = (forms ?? []).filter((f) => f.status === "submitted").length;
  const verifiedCount = (forms ?? []).filter((f) => f.status === "verified").length;

  /** Opens the review dialog and hydrates the Part K fields. */
  function openView(formRow: EngagementForm) {
    setViewUserId(formRow.user_id);
    setVerify({
      classification: formRow.classification_confirmed ?? formRow.engagement_option,
      approvedRole: formRow.approved_role ?? "",
      remuneration: formRow.approved_remuneration ?? "",
      commission: formRow.approved_commission_schedule ?? "",
      effectiveDate: formRow.effective_date ?? "",
      managerName: formRow.manager_name ?? adminName,
      notes: formRow.review_notes ?? "",
    });
  }

  /** Autofills the bulletin's remuneration band and commission for a role. */
  function onApprovedRoleChange(roleName: string) {
    const entry = CAREER_LADDER.find((l) => l.role === roleName);
    setVerify((v) => ({
      ...v,
      approvedRole: roleName,
      remuneration: entry ? `KES ${entry.salary} per month` : v.remuneration,
      commission: entry ? `${entry.commission} of eligible Murivest fee revenue` : v.commission,
    }));
  }

  /** Autofills the Option 1 retainer defaults for an independent referral. */
  function onClassificationChange(value: string) {
    setVerify((v) => ({
      ...v,
      classification: value,
      remuneration:
        v.remuneration ||
        (value === "independent_referral"
          ? "KES 2,000 monthly retainer, payable on the 27th day of each month"
          : ""),
      commission:
        v.commission ||
        (value === "independent_referral" ? "1% of eligible Murivest fee revenue" : ""),
    }));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Onboarding management"
        description="Review engagement forms and staff documents, verify classifications, approve engagements, and assign countries and supervisors."
        actions={
          can("onboarding.manage") ? (
            <Button onClick={() => setOpen(true)}>+ Approve application</Button>
          ) : null
        }
      />

      <Panel title="How it works">
        <p className="text-sm text-muted-foreground">
          Applications move through: applicant → engagement form &amp; documents submitted →
          terms_accepted → approved → active. Every newly registered staff member completes the
          Candidate Engagement &amp; Acceptance Form (Parts A–K) with a passport photo and ID
          front/back uploads as the first step after a role is assigned. Verify the form and
          documents here before approving; operational access is only granted after a country and
          supervisor are assigned. Training completion is tracked separately in Training
          management.
        </p>
      </Panel>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Applications" value={String(rows.length)} tone="default" />
        <StatCard label="Forms awaiting verification" value={String(submittedCount)} tone="warning" />
        <StatCard label="Forms verified" value={String(verifiedCount)} tone="success" />
      </div>

      <Panel title="Career ladder & remuneration reference">
        <p className="mb-3 text-sm text-muted-foreground">
          Autofill source for Part K approvals — Murivest recruitment bulletin, "Compensation &amp;
          Career Progression" (monthly salary in KES; commission as % of Murivest revenue).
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

      {rows.length === 0 ? (
        <EmptyState message="No onboarding records." hint="New applications will appear here." />
      ) : (
        <DataTable
          columns={["Name", "Email", "Status", "Engagement form", "Country", "Terms accepted", "Approved", "Operational"]}
          empty={false}
        >
          {rows.map((r) => {
            const formRow = formByUser.get(r.user_id);
            return (
              <Row key={r.id}>
                <Cell>
                  <p className="font-medium">{staffName(staff, r.user_id)}</p>
                  <p className="text-xs text-muted-foreground">
                    {text(staff?.find((s) => s.id === r.user_id)?.email)}
                  </p>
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
                  {formRow ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge
                        tone={
                          formRow.status === "verified"
                            ? "success"
                            : formRow.status === "rejected"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {formRow.status === "verified"
                          ? "Verified"
                          : formRow.status === "rejected"
                            ? "Rejected"
                            : "Submitted"}
                      </StatusBadge>
                      {can("onboarding.manage") && (
                        <Button size="sm" variant="outline" onClick={() => openView(formRow)}>
                          Review
                        </Button>
                      )}
                    </div>
                  ) : (
                    "—"
                  )}
                </Cell>
                <Cell muted>{text(r.country_id ? "Assigned" : "—")}</Cell>
                <Cell muted>
                  {r.terms_accepted_at ? formatDateTime(r.terms_accepted_at) : "—"}
                </Cell>
                <Cell muted>{r.approved_at ? formatDateTime(r.approved_at) : "—"}</Cell>
                <Cell muted>
                  {r.operational_access_granted_at
                    ? formatDateTime(r.operational_access_granted_at)
                    : "—"}
                </Cell>
                {can("onboarding.manage") && (
                  <Cell>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedUserId(r.user_id);
                        setOpen(true);
                      }}
                    >
                      Assign
                    </Button>
                  </Cell>
                )}
              </Row>
            );
          })}
        </DataTable>
      )}

      {can("onboarding.manage") && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Approve onboarding</DialogTitle>
              <DialogDescription>
                Select the applicant, then assign a country and supervisor to activate
                operational access.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 p-4">
              {selectedUserId && (
                <div className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                  {selectedForm ? (
                    <>
                      <p>
                        <span className="font-medium text-foreground">Engagement form:</span>{" "}
                        {selectedForm.status === "verified"
                          ? "Verified"
                          : selectedForm.status === "rejected"
                            ? "Rejected"
                            : "Submitted"}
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
                          This form has not been verified yet. Review it before activating access.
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
                        {staffName(staff, r.user_id)} — {text(staff?.find((s) => s.id === r.user_id)?.email)}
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

      {can("onboarding.manage") && (
        <Dialog open={!!viewedForm} onOpenChange={(o) => !o && setViewUserId(null)}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Engagement form review</DialogTitle>
              <DialogDescription>
                Parts A–J as submitted by {viewedStaff?.full_name ?? "the staff member"}. Verify
                the profile and documents, confirm the engagement classification and complete
                Part K.
              </DialogDescription>
            </DialogHeader>

            {viewedForm && (
              <div className="space-y-5 p-1">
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
                  {docsLoading ? (
                    <p className="mt-2 text-sm text-muted-foreground">Opening documents…</p>
                  ) : (
                    <>
                      {docError && <p className="mt-2 text-sm text-destructive">{docError}</p>}
                      <div className="mt-3 grid gap-4 sm:grid-cols-3">
                        {(
                          [
                            ["Passport photo", docUrls.passport],
                            ["ID — front", docUrls.front],
                            ["ID — back", docUrls.back],
                          ] as const
                        ).map(([label, url]) => (
                          <div key={label} className="space-y-2">
                            <p className="text-xs font-medium text-muted-foreground">{label}</p>
                            {url ? (
                              <img
                                src={url}
                                alt={label}
                                className="max-h-44 w-full rounded-md border border-border object-contain"
                              />
                            ) : (
                              <div className="flex h-44 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
                                Not available
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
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
                        Approved remuneration / retainer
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
                        Review notes (required when rejecting)
                      </label>
                      <textarea
                        className={`${INPUT_CLS} min-h-20`}
                        value={verify.notes}
                        onChange={(e) => setVerify((v) => ({ ...v, notes: e.target.value }))}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Selecting a role autofills the bulletin's salary band and commission; adjust
                    the figures before confirming.
                  </p>
                </div>
              </div>
            )}

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setViewUserId(null)}
                disabled={verifyForm.isPending || rejectForm.isPending}
              >
                Close
              </Button>
              <Button
                variant="destructive"
                onClick={() => rejectForm.mutate()}
                disabled={verifyForm.isPending || rejectForm.isPending}
              >
                {rejectForm.isPending ? "Rejecting…" : "Reject form"}
              </Button>
              <Button
                onClick={() => verifyForm.mutate()}
                disabled={verifyForm.isPending || rejectForm.isPending}
              >
                {verifyForm.isPending ? "Saving…" : "Verify & confirm classification"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}