import { createClient } from "@supabase/supabase-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { flushEmailQueue } from "@/lib/email-dispatch";
import { formatDateTime, friendlyError } from "@/lib/format";
import { OPTION_LETTERS, PROFILE_QUESTIONS, SECTIONS } from "@/lib/interview/questions";
import { newTables } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import {
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  Panel,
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_authenticated/app/interview-submissions")({
  component: InterviewSubmissionsPage,
});

type Submission = {
  id: string;
  reference: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  score: number;
  total_possible: number;
  percentage: number;
  band: string | null;
  section_scores: { title: string; correct: number; total: number }[];
  answers: Record<string, unknown>;
  duration_seconds: number | null;
  violations: { type: string; at: string }[] | null;
  ip_address: string | null;
  device_fingerprint: string | null;
  status: string;
  recruiter_notes: string | null;
  account_user_id: string | null;
  decision_email_sent_at: string | null;
  created_at: string;
};

const STATUS_OPTIONS = ["new", "reviewed", "shortlisted", "interview", "accepted", "rejected"] as const;

function bandTone(band: string | null): "success" | "info" | "warning" | "destructive" | "neutral" {
  if (band === "Outstanding") return "success";
  if (band === "Strong pass") return "info";
  if (band === "Borderline") return "warning";
  if (band === "Below the bar") return "destructive";
  return "neutral";
}

function statusTone(status: string): "success" | "info" | "warning" | "destructive" | "neutral" {
  if (status === "accepted") return "success";
  if (status === "rejected") return "destructive";
  if (status === "shortlisted" || status === "interview") return "info";
  if (status === "new") return "warning";
  return "neutral";
}

function answerText(value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  return String(value);
}

function InterviewSubmissionsPage() {
  const { profile, can } = useAuth();
  const canViewSubmissions = can("onboarding.manage");
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<Submission | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [accepting, setAccepting] = useState<Submission | null>(null);
  const [deleting, setDeleting] = useState<Submission | null>(null);

  const submissionsQ = useQuery({
    queryKey: ["interview-submissions"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("interview_submissions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Submission[];
    },
  });

  const submissions = submissionsQ.data ?? [];
  const filtered = submissions.filter((s) => {
    if (statusFilter !== "all" && s.status !== statusFilter) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return (
      s.full_name.toLowerCase().includes(needle) ||
      s.email.toLowerCase().includes(needle) ||
      (s.reference ?? "").toLowerCase().includes(needle)
    );
  });
  const stats = useMemo(
    () => ({
      total: submissions.length,
      fresh: submissions.filter((s) => s.status === "new").length,
      shortlisted: submissions.filter((s) => s.status === "shortlisted" || s.status === "interview").length,
      accepted: submissions.filter((s) => s.status === "accepted").length,
    }),
    [submissions],
  );

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["interview-submissions"] });

  const updateSubmission = useMutation({
    mutationFn: async (patch: Partial<Submission> & { id: string }) => {
      const { id, ...fields } = patch;
      const { data, error } = await newTables
        .from("interview_submissions")
        .update(fields)
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Update failed — onboarding-admin permission required.");
    },
    onSuccess: () => {
      toast.success("Saved.");
      void invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Could not save.")),
  });

  const queueEmail = async (sub: Submission, type: string, title: string, body: string) => {
    const { error } = await newTables.rpc("queue_external_email", {
      _recipient_email: sub.email,
      _recipient_name: sub.full_name,
      _type: type,
      _title: title,
      _body: body,
      _module: "interview_submissions",
      _record_id: sub.id,
    });
    if (error) throw error;
  };

  const rejectMutation = useMutation({
    mutationFn: async (sub: Submission) => {
      const note = rejectNote.trim();
      const body = [
        `Dear ${sub.full_name},`,
        "",
        "Thank you for completing the Murivest Interview Accelerator assessment" +
          (sub.reference ? ` (reference ${sub.reference})` : "") +
          ". Our hiring team has reviewed your result.",
        "",
        "On this occasion we will not be progressing your application further. This decision reflects the screening criteria for this particular role and the volume of applications, rather than your potential.",
        ...(note ? ["", "Note from the hiring team:", note] : []),
        "",
        "We wish you every success in your career search and hope you will consider Murivest again in future.",
        "",
        "Murivest Group Ltd — Hiring Team",
      ].join("\n");
      await queueEmail(sub, "interview_rejected", "Your Murivest interview result", body);
      void flushEmailQueue();
      const { data, error } = await newTables
        .from("interview_submissions")
        .update({
          status: "rejected",
          decision_by: profile?.id ?? null,
          decision_email_sent_at: new Date().toISOString(),
        })
        .eq("id", sub.id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Status update failed — onboarding-admin permission required.");
    },
    onSuccess: () => {
      toast.success("Candidate rejected — rejection email sent.");
      setRejecting(null);
      setRejectNote("");
      void invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Rejection failed.")),
  });

  const acceptMutation = useMutation({
    mutationFn: async (sub: Submission) => {
      const origin = window.location.origin;
      let userId = sub.account_user_id;

      if (!userId) {
        const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
        const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
        if (!url || !key) throw new Error("Supabase is not configured, so the account cannot be created here.");

        const temp = createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        const tempPassword = `Mv-${crypto.randomUUID()}-9!`;
        const { data: created, error } = await temp.auth.signUp({
          email: sub.email,
          password: tempPassword,
          options: {
            emailRedirectTo: `${origin}/auth/reset-password`,
            data: { full_name: sub.full_name },
          },
        });
        if (error) throw error;
        userId = created.user?.id ?? null;
        const alreadyRegistered = (created.user?.identities?.length ?? 1) === 0;
        await temp.auth.signOut();
        if (!userId) throw new Error("Account creation failed — no user was returned.");

        if (alreadyRegistered) {
          const { data: existing } = await supabase
            .from("profiles")
            .select("id")
            .eq("email", sub.email)
            .maybeSingle();
          if (!existing?.id) {
            throw new Error(
              "That email is already registered in Auth but has no profile. Create/assign the profile from Staff & roles, then accept again.",
            );
          }
          userId = existing.id;
        } else {
          const { error: roleError } = await supabase.rpc("set_user_role", {
            _user_id: userId,
            _role: "applicant" as never,
          });
          if (roleError) {
            throw new Error(
              `Account created, but the applicant role could not be assigned (${roleError.message}). Assign it from Staff & roles, then accept again.`,
            );
          }
        }
      }

      // Password-setup email (Supabase recovery link → /auth/reset-password).
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(sub.email, {
        redirectTo: `${origin}/auth/reset-password`,
      });
      if (resetError) throw resetError;

      const body = [
        `Dear ${sub.full_name},`,
        "",
        "Congratulations — you passed the Murivest Interview Accelerator" +
          (sub.reference ? ` (reference ${sub.reference}, ${sub.score}/${sub.total_possible} — ${sub.band ?? ""})` : "") +
          ". We would like to offer you a place on the Murivest Junior Capital Advisor programme.",
        "",
        "Your staff account has been created with this email address. Please follow these steps to continue:",
        "",
        `1. Set your password: check your inbox for a separate Murivest email (“Reset your password”) and follow its link — or open ${origin}/auth/reset-password via “Forgot password?” on the sign-in page.`,
        `2. Sign in: ${origin}/auth/login`,
        `3. Complete your engagement & acceptance form and onboarding steps: ${origin}/app/onboarding`,
        `4. Start your mandatory training: ${origin}/app/training`,
        "",
        "Your role starts as Applicant while onboarding and mandatory training are completed; operational access is granted once the programme steps are approved.",
        "",
        "Welcome to Murivest — we look forward to working with you.",
        "",
        "Murivest Group Ltd — Hiring Team",
      ].join("\n");
      await queueEmail(sub, "interview_accepted", "Welcome to Murivest — your staff account is ready", body);
      void flushEmailQueue();

      const { data, error } = await newTables
        .from("interview_submissions")
        .update({
          status: "accepted",
          account_user_id: userId,
          decision_by: profile?.id ?? null,
          decision_email_sent_at: new Date().toISOString(),
        })
        .eq("id", sub.id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Email sent, but the status update failed — check the record before retrying.");
    },
    onSuccess: () => {
      toast.success("Accepted — staff account created and welcome email sent.");
      setAccepting(null);
      void invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Acceptance failed.")),
  });

  const deleteMutation = useMutation({
    mutationFn: async (sub: Submission) => {
      const { error } = await newTables.from("interview_submissions").delete().eq("id", sub.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Submission deleted.");
      setDeleting(null);
      setSelectedId(null);
      void invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Delete failed.")),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Interview submissions"
        description="Candidates complete the public Interview Accelerator without an account. New results are emailed to onboarding administrators automatically. Review each profile and result, then shortlist, reject (by email), or accept — acceptance creates the staff account and emails the candidate to set their password and continue to training."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total submissions" value={stats.total} />
        <StatCard label="New — awaiting review" value={stats.fresh} tone={stats.fresh > 0 ? "warning" : "default"} />
        <StatCard label="Shortlisted / interview" value={stats.shortlisted} tone="info" />
        <StatCard label="Accepted" value={stats.accepted} tone="success" />
      </div>

      <Panel title="All interviewees">
        <div className="mb-4 flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email or reference…"
            className="w-72"
            aria-label="Search submissions"
          />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-44" aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {STATUS_OPTIONS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {!canViewSubmissions ? (
          <EmptyState
            message="You do not have permission to view interview submissions."
            hint="This page requires the onboarding.manage permission (Managing Director / Operations Administrator). Ask an administrator to grant it, then refresh."
          />
        ) : submissionsQ.isLoading ? (
          <LoadingState label="Loading submissions…" />
        ) : submissionsQ.isError ? (
          <EmptyState
            message="Could not load submissions."
            hint={`${friendlyError(submissionsQ.error, "The submissions table could not be read.")} If this persists, check that migration 20261215000001 has been applied in the Supabase SQL Editor, then use the refresh button on this card.`}
          />
        ) : filtered.length === 0 ? (
          submissions.length === 0 ? (
            <EmptyState
              message="No interview submissions yet."
              hint="Candidates submit at /interview-accelerator. New results are also emailed to onboarding administrators and appear as in-app notifications."
            />
          ) : (
            <EmptyState message="No submissions match this filter or search." />
          )
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((sub) => (
              <li key={sub.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(selectedId === sub.id ? null : sub.id)}
                  className="flex w-full flex-wrap items-center gap-3 py-3 text-left"
                >
                  <span className="min-w-48 flex-1">
                    <span className="block text-sm font-medium text-foreground">{sub.full_name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {sub.email}
                      {sub.phone ? ` · ${sub.phone}` : ""}
                      {sub.reference ? ` · ${sub.reference}` : ""}
                    </span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {sub.score}/{sub.total_possible}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      {Number(sub.percentage)}%
                    </span>
                  </span>
                  <StatusBadge tone={bandTone(sub.band)}>{sub.band ?? "Unbanded"}</StatusBadge>
                  <StatusBadge tone={statusTone(sub.status)}>{sub.status}</StatusBadge>
                  <span className="text-xs text-muted-foreground">{formatDateTime(sub.created_at)}</span>
                </button>

                {selectedId === sub.id ? (
                  <div className="space-y-4 pb-4">
                    <div className="grid gap-4 rounded-sm border border-border bg-muted/30 p-4 lg:grid-cols-2">
                      <div>
                        <p className="label-caps mb-2">Candidate profile (Section 1)</p>
                        <dl className="space-y-2 text-sm">
                          {PROFILE_QUESTIONS.map((q) => (
                            <div key={q.id}>
                              <dt className="text-xs text-muted-foreground">
                                Q{q.number} — {q.label}
                              </dt>
                              <dd className="whitespace-pre-wrap text-foreground">
                                {answerText(sub.answers?.[q.id])}
                                {typeof sub.answers?.[`${q.id}_reason`] === "string" &&
                                sub.answers[`${q.id}_reason`]
                                  ? ` — ${String(sub.answers[`${q.id}_reason`])}`
                                  : ""}
                              </dd>
                            </div>
                          ))}
                          <div>
                            <dt className="text-xs text-muted-foreground">Reference / submitted</dt>
                            <dd className="text-foreground">
                              {sub.reference ?? "—"} · {formatDateTime(sub.created_at)}
                              {sub.duration_seconds != null
                                ? ` · time used ${Math.floor(sub.duration_seconds / 60)}m ${sub.duration_seconds % 60}s`
                                : ""}
                            </dd>
                          </div>
                          {sub.violations && sub.violations.length > 0 ? (
                            <div>
                              <dt className="text-xs text-red-600">Exam violations recorded</dt>
                              <dd className="text-red-700">
                                {sub.violations
                                  .map(
                                    (v) =>
                                      `${v.type.replace(/_/g, " ")} (${formatDateTime(v.at)})`,
                                  )
                                  .join(" · ")}
                              </dd>
                            </div>
                          ) : null}
                          {sub.ip_address || sub.device_fingerprint ? (
                            <div>
                              <dt className="text-xs text-muted-foreground">Network (IP) / device</dt>
                              <dd className="text-foreground">
                                {sub.ip_address ?? "—"} · {sub.device_fingerprint ?? "—"}
                              </dd>
                            </div>
                          ) : null}
                          {sub.decision_email_sent_at ? (
                            <div>
                              <dt className="text-xs text-muted-foreground">Decision email sent</dt>
                              <dd className="text-foreground">{formatDateTime(sub.decision_email_sent_at)}</dd>
                            </div>
                          ) : null}
                        </dl>
                      </div>
                      <div>
                        <p className="label-caps mb-2">Result breakdown</p>
                        <div className="space-y-2.5">
                          {(sub.section_scores ?? []).map((s, idx) => {
                            const pct = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
                            return (
                              <div key={`${s.title}-${idx}`}>
                                <div className="flex items-baseline justify-between text-[13px]">
                                  <span className="text-foreground">
                                    <span className="text-muted-foreground">S{idx + 2}</span> · {s.title}
                                  </span>
                                  <span className="tabular-nums text-muted-foreground">
                                    {s.correct}/{s.total}
                                  </span>
                                </div>
                                <div className="mt-1 h-[6px] w-full rounded-full bg-border">
                                  <div
                                    className="h-[6px] rounded-full bg-gold"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <details className="mt-4">
                          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                            Raw answers JSON (all 100 questions)
                          </summary>
                          <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-sm bg-background p-3 text-[11px] text-foreground">
                            {JSON.stringify(sub.answers, null, 2)}
                          </pre>
                        </details>
                      </div>
                    </div>

                    <div className="rounded-sm border border-border bg-muted/30 p-4">
                      <p className="label-caps mb-3">Question-by-question breakdown (Sections 2–7)</p>
                      <div className="space-y-3">
                        {SECTIONS.filter((s) => s.mcqs?.length).map((section) => {
                          const score = (sub.section_scores ?? []).find((x) => x.title === section.title);
                          return (
                            <details
                              key={section.id}
                              className="rounded-sm border border-border bg-background"
                            >
                              <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-foreground">
                                S{section.number} · {section.title}
                                {score ? ` — ${score.correct}/${score.total} correct` : ""}
                              </summary>
                              <ol className="space-y-3 border-t border-border px-3 py-3">
                                {(section.mcqs ?? []).map((q) => {
                                  const sel = sub.answers?.[q.id];
                                  const selIdx = typeof sel === "number" ? sel : null;
                                  const passed = selIdx === q.answerIndex;
                                  const candidateAnswer =
                                    selIdx != null && q.options[selIdx] != null
                                      ? `${OPTION_LETTERS[selIdx]}) ${q.options[selIdx]}`
                                      : "Not answered";
                                  return (
                                    <li key={q.id} className="text-sm">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <StatusBadge tone={passed ? "success" : "destructive"}>
                                          {passed ? "Passed" : "Failed"}
                                        </StatusBadge>
                                        <span className="font-medium text-foreground">
                                          Q{q.number}. {q.prompt}
                                        </span>
                                      </div>
                                      <p className="mt-1 text-foreground/80">
                                        Candidate answer: {candidateAnswer}
                                      </p>
                                      <p className="text-muted-foreground">
                                        Correct answer: {OPTION_LETTERS[q.answerIndex]}){" "}
                                        {q.options[q.answerIndex]}
                                      </p>
                                    </li>
                                  );
                                })}
                              </ol>
                            </details>
                          );
                        })}
                      </div>
                    </div>

                    <Field label="Recruiter notes">
                      <Textarea
                        rows={3}
                        value={notesDraft[sub.id] ?? sub.recruiter_notes ?? ""}
                        onChange={(e) =>
                          setNotesDraft((prev) => ({ ...prev, [sub.id]: e.target.value }))
                        }
                        placeholder="Internal notes — not shared with the candidate."
                      />
                    </Field>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={updateSubmission.isPending}
                        onClick={() =>
                          updateSubmission.mutate({
                            id: sub.id,
                            status: sub.status === "new" ? "reviewed" : sub.status,
                            recruiter_notes: notesDraft[sub.id] ?? sub.recruiter_notes ?? "",
                          })
                        }
                      >
                        Save notes
                      </Button>
                      {sub.status !== "shortlisted" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={updateSubmission.isPending}
                          onClick={() => updateSubmission.mutate({ id: sub.id, status: "shortlisted" })}
                        >
                          Shortlist
                        </Button>
                      ) : null}
                      {sub.status !== "interview" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={updateSubmission.isPending}
                          onClick={() => updateSubmission.mutate({ id: sub.id, status: "interview" })}
                        >
                          Mark interview
                        </Button>
                      ) : null}
                      {sub.status !== "accepted" ? (
                        <Button
                          size="sm"
                          onClick={() => setAccepting(sub)}
                          disabled={acceptMutation.isPending}
                        >
                          Accept &amp; create staff account
                        </Button>
                      ) : (
                        <StatusBadge tone="success">Staff account created</StatusBadge>
                      )}
                      {sub.status !== "rejected" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => {
                            setRejecting(sub);
                            setRejectNote("");
                          }}
                        >
                          Reject (email candidate)
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        size="sm"
                        className="ml-auto text-destructive hover:text-destructive"
                        onClick={() => setDeleting(sub)}
                      >
                        Delete record
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Dialog open={!!rejecting} onOpenChange={(open) => !open && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject this candidate?</DialogTitle>
            <DialogDescription>
              {rejecting?.full_name} ({rejecting?.email}) will be emailed that their application
              is not being progressed. Optionally add a personal note below.
            </DialogDescription>
          </DialogHeader>
          <Field label="Note for the candidate (optional)">
            <Textarea
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="e.g. We were impressed by your score but the role requires…"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRejecting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => rejecting && rejectMutation.mutate(rejecting)}
              disabled={rejectMutation.isPending}
            >
              Reject &amp; send email
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!accepting} onOpenChange={(open) => !open && setAccepting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Accept {accepting?.full_name}?</DialogTitle>
            <DialogDescription>
              This creates a staff account for {accepting?.email} with the Applicant role,
              emails them a password-setup link, and sends a welcome email with the next steps
              (sign in → engagement form/onboarding → mandatory training). If an account already
              exists for this email it will be reused and set to Applicant.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAccepting(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => accepting && acceptMutation.mutate(accepting)}
              disabled={acceptMutation.isPending}
            >
              Accept, create account &amp; email candidate
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this submission?</DialogTitle>
            <DialogDescription>
              The interview record for {deleting?.full_name} will be permanently deleted. This
              does not delete any staff account already created.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleting && deleteMutation.mutate(deleting)}
              disabled={deleteMutation.isPending}
            >
              Delete record
            </Button>
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}
