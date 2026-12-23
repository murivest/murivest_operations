import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { flushEmailQueue } from "@/lib/email-dispatch";
import { formatDate, formatDateTime, friendlyError, todayISO } from "@/lib/format";
import { listCountries, listStaff, newTables } from "@/lib/queries";
import { calendarUrlForOutcome, downloadCalendarEvent } from "@/lib/calendar";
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
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/app/outcomes")({
  component: OutcomeBriefsPage,
});

type Brief = {
  id: string;
  title: string;
  expected_outcome: string;
  assignee_id: string;
  assigned_by: string;
  country_id: string | null;
  outcome_type: "by_date" | "recurring";
  due_date: string | null;
  frequency: "daily" | "weekly" | "monthly" | "quarterly" | null;
  target_value: number | null;
  target_unit: string | null;
  baseline_value: number | null;
  current_value: number;
  status: "assigned" | "in_progress" | "under_review" | "achieved" | "not_achieved" | "cancelled";
  admin_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  achieved_at: string | null;
  created_at: string;
  updated_at: string;
};

type BriefUpdate = {
  id: string;
  brief_id: string;
  user_id: string;
  note: string;
  progress_percent: number | null;
  metric_value: number | null;
  evidence_link: string | null;
  created_at: string;
};

const STATUS_META: Record<Brief["status"], { label: string; tone: "success" | "danger" | "warning" | "neutral" | "info" }> = {
  assigned: { label: "Assigned", tone: "info" },
  in_progress: { label: "In progress", tone: "warning" },
  under_review: { label: "Awaiting verification", tone: "warning" },
  achieved: { label: "Achieved", tone: "success" },
  not_achieved: { label: "Not achieved", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const OPEN_STATUSES: Brief["status"][] = ["assigned", "in_progress", "under_review"];

function isOverdue(brief: Brief): boolean {
  return (
    OPEN_STATUSES.includes(brief.status) &&
    brief.due_date != null &&
    brief.due_date < todayISO()
  );
}

function timelineLabel(brief: Brief): string {
  if (brief.outcome_type === "recurring") {
    const freq = brief.frequency ? brief.frequency.charAt(0).toUpperCase() + brief.frequency.slice(1) : "Recurring";
    return brief.due_date ? `${freq} · next due ${formatDate(brief.due_date)}` : `${freq} outcome`;
  }
  return brief.due_date ? `Achieve by ${formatDate(brief.due_date)}` : "No date set";
}

function progressOf(brief: Brief, updates: BriefUpdate[]): number {
  if (brief.target_value != null && Number(brief.target_value) > 0) {
    const baseline = Number(brief.baseline_value ?? 0);
    const span = Number(brief.target_value) - baseline;
    if (span > 0) {
      return Math.min(100, Math.max(0, ((Number(brief.current_value) - baseline) / span) * 100));
    }
    return Math.min(100, (Number(brief.current_value) / Number(brief.target_value)) * 100);
  }
  const own = updates.filter((u) => u.brief_id === brief.id && u.progress_percent != null);
  const latest = own[0];
  return latest?.progress_percent != null ? Number(latest.progress_percent) : 0;
}

function nextCycleDate(brief: Brief): string {
  const base = brief.due_date ? new Date(`${brief.due_date}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return todayISO();
  switch (brief.frequency) {
    case "daily":
      base.setDate(base.getDate() + 1);
      break;
    case "weekly":
      base.setDate(base.getDate() + 7);
      break;
    case "monthly":
      base.setMonth(base.getMonth() + 1);
      break;
    case "quarterly":
      base.setMonth(base.getMonth() + 3);
      break;
    default:
      break;
  }
  return base.toISOString().slice(0, 10);
}

const emptyForm = {
  title: "",
  expectedOutcome: "",
  assigneeId: "",
  countryId: "",
  outcomeType: "by_date" as "by_date" | "recurring",
  dueDate: "",
  frequency: "weekly" as NonNullable<Brief["frequency"]>,
  targetValue: "",
  targetUnit: "",
  baselineValue: "",
};

function OutcomeBriefsPage() {
  const { profile, can } = useAuth();
  const queryClient = useQueryClient();
  const canCreate = can("outcomes.create");
  const canManage = can("outcomes.manage");
  const myId = profile?.id ?? "";

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editingBrief, setEditingBrief] = useState<Brief | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [progressForm, setProgressForm] = useState({ note: "", percent: "", metric: "", evidence: "" });
  const [reviewNotes, setReviewNotes] = useState("");
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const briefsQuery = useQuery({
    queryKey: ["outcome-briefs"],
    enabled: !!myId,
    queryFn: async () => {
      const [briefsRes, updatesRes] = await Promise.all([
        newTables.from("outcome_briefs").select("*").order("created_at", { ascending: false }),
        newTables.from("outcome_updates").select("*").order("created_at", { ascending: false }),
      ]);
      if (briefsRes.error) throw briefsRes.error;
      if (updatesRes.error) throw updatesRes.error;
      return {
        briefs: (briefsRes.data ?? []) as Brief[],
        updates: (updatesRes.data ?? []) as BriefUpdate[],
      };
    },
  });
  const staffQuery = useQuery({ queryKey: ["outcome-staff"], queryFn: listStaff });
  const countriesQuery = useQuery({ queryKey: ["countries"], queryFn: listCountries });

  const briefs = useMemo(() => briefsQuery.data?.briefs ?? [], [briefsQuery.data]);
  const updates = useMemo(() => briefsQuery.data?.updates ?? [], [briefsQuery.data]);
  const staffById = useMemo(
    () => new Map((staffQuery.data ?? []).map((s) => [s.id, s])),
    [staffQuery.data],
  );
  const countryById = useMemo(
    () => new Map((countriesQuery.data ?? []).map((c) => [c.id, c.display_name])),
    [countriesQuery.data],
  );
  const staffName = (userId: string) =>
    staffById.get(userId)?.full_name || staffById.get(userId)?.email || "Staff member";
  const updatesFor = (briefId: string) => updates.filter((u) => u.brief_id === briefId);
  const selectedBrief = briefs.find((b) => b.id === selectedId) ?? null;

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["outcome-briefs"] });

  const updateBrief = useMutation({
    mutationFn: async ({
      id,
      patch,
    }: {
      id: string;
      patch: Record<string, unknown>;
    }) => {
      const { _toast, ...dbPatch } = patch;
      const { data, error } = await newTables
        .from("outcome_briefs")
        .update({ ...dbPatch, updated_at: new Date().toISOString() })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error("No outcome brief was updated — you may not have permission to do that.");
      }
    },
    onSuccess: (_data, variables) => {
      const message = (variables.patch as { _toast?: string })._toast;
      if (typeof message === "string") toast.success(message);
      invalidate();
      void flushEmailQueue();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to update the outcome brief.")),
  });

  const saveBrief = useMutation({
    mutationFn: async () => {
      if (!profile) throw new Error("Not signed in.");
      if (!form.title.trim()) throw new Error("Enter a title for the outcome.");
      if (!form.expectedOutcome.trim()) throw new Error("Describe the expected outcome.");
      if (!editingBrief && !form.assigneeId) throw new Error("Select the staff member this outcome is assigned to.");
      if (form.outcomeType === "by_date" && !form.dueDate) {
        throw new Error("Set the date this outcome must be achieved by.");
      }
      if (form.outcomeType === "recurring" && !form.dueDate) {
        throw new Error("Set the next due date for this recurring outcome.");
      }
      const targetValue = form.targetValue.trim() === "" ? null : Number(form.targetValue);
      const baselineValue = form.baselineValue.trim() === "" ? null : Number(form.baselineValue);
      if (targetValue != null && (!Number.isFinite(targetValue) || targetValue <= 0)) {
        throw new Error("Target value must be a number greater than zero.");
      }
      if (baselineValue != null && !Number.isFinite(baselineValue)) {
        throw new Error("Baseline value must be a number.");
      }
      const payload: Record<string, unknown> = {
        title: form.title.trim(),
        expected_outcome: form.expectedOutcome.trim(),
        country_id: form.countryId || null,
        outcome_type: form.outcomeType,
        due_date: form.dueDate || null,
        frequency: form.outcomeType === "recurring" ? form.frequency : null,
        target_value: targetValue,
        target_unit: form.targetUnit.trim() || null,
        baseline_value: baselineValue,
        updated_at: new Date().toISOString(),
      };
      if (editingBrief) {
        const { data, error } = await newTables
          .from("outcome_briefs")
          .update(payload)
          .eq("id", editingBrief.id)
          .select("id");
        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("No outcome brief was updated — you may not have permission to edit it.");
        }
      } else {
        const { error } = await newTables.from("outcome_briefs").insert({
          ...payload,
          assignee_id: form.assigneeId,
          assigned_by: profile.id,
          current_value: baselineValue ?? 0,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(editingBrief ? "Outcome brief updated." : "Outcome brief issued.");
      setFormOpen(false);
      setEditingBrief(null);
      setForm(emptyForm);
      invalidate();
      void flushEmailQueue();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save the outcome brief.")),
  });

  const addProgress = useMutation({
    mutationFn: async (brief: Brief) => {
      if (!profile) throw new Error("Not signed in.");
      if (!progressForm.note.trim()) throw new Error("Write a short progress note.");
      const percent =
        progressForm.percent.trim() === "" ? null : Math.min(100, Math.max(0, Number(progressForm.percent)));
      const metric = progressForm.metric.trim() === "" ? null : Number(progressForm.metric);
      if (percent != null && !Number.isFinite(percent)) throw new Error("Progress % must be a number 0–100.");
      if (metric != null && !Number.isFinite(metric)) throw new Error("Measured result must be a number.");

      const { error } = await newTables.from("outcome_updates").insert({
        brief_id: brief.id,
        user_id: profile.id,
        note: progressForm.note.trim(),
        progress_percent: percent,
        metric_value: metric,
        evidence_link: progressForm.evidence.trim() || null,
      });
      if (error) throw error;

      const patch: { current_value?: number; status?: string } = {};
      if (metric != null) patch.current_value = metric;
      if (brief.status === "assigned") patch.status = "in_progress";
      if (Object.keys(patch).length > 0) {
        const { error: updateError } = await newTables
          .from("outcome_briefs")
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq("id", brief.id);
        if (updateError) throw updateError;
      }
    },
    onSuccess: () => {
      toast.success("Progress recorded.");
      setProgressForm({ note: "", percent: "", metric: "", evidence: "" });
      invalidate();
      void flushEmailQueue();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to record progress.")),
  });

  function canReview(brief: Brief): boolean {
    return canManage || brief.assigned_by === myId;
  }

  function openCreate() {
    setEditingBrief(null);
    setForm(emptyForm);
    setFormOpen(true);
  }

  function openEdit(brief: Brief) {
    setEditingBrief(brief);
    setForm({
      title: brief.title,
      expectedOutcome: brief.expected_outcome,
      assigneeId: brief.assignee_id,
      countryId: brief.country_id ?? "",
      outcomeType: brief.outcome_type,
      dueDate: brief.due_date ?? "",
      frequency: brief.frequency ?? "weekly",
      targetValue: brief.target_value != null ? String(brief.target_value) : "",
      targetUnit: brief.target_unit ?? "",
      baselineValue: brief.baseline_value != null ? String(brief.baseline_value) : "",
    });
    setSelectedId(null);
    setFormOpen(true);
  }

  function matchesFilters(brief: Brief): boolean {
    const haystack = `${brief.title} ${brief.expected_outcome} ${staffName(brief.assignee_id)}`.toLowerCase();
    if (search.trim() && !haystack.includes(search.trim().toLowerCase())) return false;
    if (statusFilter === "open") return OPEN_STATUSES.includes(brief.status) && !isOverdue(brief);
    if (statusFilter === "overdue") return isOverdue(brief);
    if (statusFilter !== "all") return brief.status === statusFilter;
    return true;
  }

  const mine = briefs.filter((b) => b.assignee_id === myId && matchesFilters(b));
  const issued = briefs.filter((b) => b.assigned_by === myId && b.assignee_id !== myId && matchesFilters(b));
  const managed = briefs.filter(
    (b) => canManage && b.assignee_id !== myId && b.assigned_by !== myId && matchesFilters(b),
  );
  const myAll = briefs.filter((b) => b.assignee_id === myId);
  const reviewQueue = briefs.filter(
    (b) => b.status === "under_review" && (b.assigned_by === myId || canManage),
  );

  function addBriefToCalendar(brief: Brief): boolean {
    return downloadCalendarEvent({
      uid: `outcome-${brief.id}`,
      title: `Outcome: ${brief.title}`,
      description: `${brief.expected_outcome}\nAssigned to ${staffName(brief.assignee_id)}`,
      date: brief.due_date,
      recurrence: brief.outcome_type === "recurring" ? brief.frequency : "none",
      recurrenceInterval: 1,
      url: calendarUrlForOutcome(),
    });
  }

  function renderBrief(brief: Brief) {
    const meta = STATUS_META[brief.status];
    const progress = Math.round(progressOf(brief, updates));
    const overdue = isOverdue(brief);
    return (
      <li key={brief.id} className="rounded-md border border-border p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-medium text-foreground">{brief.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{brief.expected_outcome}</p>
          </div>
          <div className="flex flex-wrap gap-1">
            <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
            {overdue ? <StatusBadge tone="danger">Overdue</StatusBadge> : null}
            {brief.outcome_type === "recurring" ? <StatusBadge tone="info">Recurring</StatusBadge> : null}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {staffName(brief.assignee_id)} · issued by {staffName(brief.assigned_by)} ·{" "}
          {timelineLabel(brief)}
          {brief.country_id ? ` · ${countryById.get(brief.country_id) ?? ""}` : ""}
          {brief.target_value != null
            ? ` · Target ${brief.target_value.toLocaleString()} ${brief.target_unit ?? ""} (now ${Number(brief.current_value).toLocaleString()})`
            : ""}
        </p>
        <div className="mt-3 flex items-center gap-3">
          <Progress value={progress} aria-label={`Progress on ${brief.title}`} className="flex-1" />
          <span className="text-xs text-muted-foreground">{progress}%</span>
        </div>
        {brief.admin_notes && brief.status !== "achieved" && brief.status !== "cancelled" ? (
          <p className="mt-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-foreground">
            Manager note: {brief.admin_notes}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => { setReviewNotes(""); setConfirmCancelId(null); setSelectedId(brief.id); }}>
            {brief.assignee_id === myId ? "Report progress / details" : "View brief"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!brief.due_date}
            title={brief.due_date ? "Download calendar file (.ics)" : "Set a due date to add to calendar"}
            onClick={() => {
              if (addBriefToCalendar(brief)) toast.success("Calendar file downloaded.");
              else toast.error("Set a due date before adding to calendar.");
            }}
          >
            Add to calendar
          </Button>
        </div>
      </li>
    );
  }

  const selectedUpdates = selectedBrief ? updatesFor(selectedBrief.id) : [];
  const selectedIsAssignee = selectedBrief?.assignee_id === myId;
  const selectedCanReview = selectedBrief ? canReview(selectedBrief) : false;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Outcome briefs"
        description="Outcomes handed out by management — the result expected, the date or rhythm it must be achieved by, and the progress reported against it. Briefs are about outcomes, not task lists."
        actions={
          canCreate ? (
            <Button size="sm" onClick={openCreate}>
              + Issue outcome brief
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Outcomes assigned to me" value={myAll.filter((b) => OPEN_STATUSES.includes(b.status)).length} tone="info" />
        <StatCard label="Overdue" value={myAll.filter(isOverdue).length} tone={myAll.some(isOverdue) ? "destructive" : "success"} />
        <StatCard label="Awaiting verification" value={reviewQueue.length} tone={reviewQueue.length ? "warning" : "default"} />
        <StatCard label="Achieved (mine)" value={myAll.filter((b) => b.status === "achieved").length} tone="success" />
      </div>

      <Panel>
        <div className="flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search outcomes or staff…"
            className="max-w-xs"
          />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="open">Open</SelectItem>
              <SelectItem value="overdue">Overdue</SelectItem>
              <SelectItem value="under_review">Awaiting verification</SelectItem>
              <SelectItem value="achieved">Achieved</SelectItem>
              <SelectItem value="not_achieved">Not achieved</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Panel>

      {briefsQuery.isLoading ? (
        <LoadingState label="Loading outcome briefs…" />
      ) : briefsQuery.isError ? (
        <EmptyState
          message="Outcome briefs are unavailable."
          hint="If this is the first time opening this page, apply the outcome briefs migration (20261212000002) in Supabase."
        />
      ) : (
        <>
          <Panel title="Assigned to me" description="Outcomes you must achieve — report your progress and submit for verification.">
            {mine.length === 0 ? (
              <p className="text-sm text-muted-foreground">No outcome briefs assigned to you match the filters.</p>
            ) : (
              <ul className="space-y-3">{mine.map(renderBrief)}</ul>
            )}
          </Panel>

          {canCreate || issued.length > 0 ? (
            <Panel title="Issued by me" description="Outcomes you handed out — verify submissions or return them for revision.">
              {issued.length === 0 ? (
                <p className="text-sm text-muted-foreground">You have not issued any outcome briefs yet.</p>
              ) : (
                <ul className="space-y-3">{issued.map(renderBrief)}</ul>
              )}
            </Panel>
          ) : null}

          {canManage && managed.length > 0 ? (
            <Panel title="All briefs (management view)">
              <ul className="space-y-3">{managed.map(renderBrief)}</ul>
            </Panel>
          ) : null}
        </>
      )}

      {/* Issue / edit brief */}
      <Dialog open={formOpen} onOpenChange={(o) => { setFormOpen(o); if (!o) setEditingBrief(null); }}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingBrief ? "Edit outcome brief" : "Issue outcome brief"}</DialogTitle>
            <DialogDescription>
              Hand out the outcome expected — not the steps. Set either the date it must be achieved
              by, or how frequently it must be achieved.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 p-1">
            <Field label="Outcome title *">
              <Input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. 10 qualified buyer viewings booked"
              />
            </Field>
            <Field label="Expected outcome *">
              <textarea
                value={form.expectedOutcome}
                onChange={(e) => setForm((f) => ({ ...f, expectedOutcome: e.target.value }))}
                rows={3}
                placeholder="The result that must be achieved, and what good looks like…"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </Field>
            {!editingBrief ? (
              <Field label="Assigned to *">
                <Select value={form.assigneeId} onValueChange={(v) => setForm((f) => ({ ...f, assigneeId: v }))}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select staff member" /></SelectTrigger>
                  <SelectContent>
                    {(staffQuery.data ?? []).filter((s) => s.active).map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.full_name || s.email} ({s.email})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <Field label="Country (optional)">
              <Select value={form.countryId || "none"} onValueChange={(v) => setForm((f) => ({ ...f, countryId: v === "none" ? "" : v }))}>
                <SelectTrigger className="w-full"><SelectValue placeholder="No country" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No country</SelectItem>
                  {(countriesQuery.data ?? []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.display_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Timeline *">
              <div className="grid gap-2">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="radio"
                    checked={form.outcomeType === "by_date"}
                    onChange={() => setForm((f) => ({ ...f, outcomeType: "by_date" }))}
                  />
                  Achieve by a specific date
                </label>
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="radio"
                    checked={form.outcomeType === "recurring"}
                    onChange={() => setForm((f) => ({ ...f, outcomeType: "recurring" }))}
                  />
                  Achieve frequently (recurring rhythm)
                </label>
              </div>
            </Field>
            {form.outcomeType === "by_date" ? (
              <Field label="Achieve by *">
                <Input type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
              </Field>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Frequency *">
                  <Select value={form.frequency} onValueChange={(v) => setForm((f) => ({ ...f, frequency: v as typeof f.frequency }))}>
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="daily">Daily</SelectItem>
                      <SelectItem value="weekly">Weekly</SelectItem>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="quarterly">Quarterly</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Next due date *">
                  <Input type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
                </Field>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Target (optional)" hint="Measured value to reach">
                <Input type="number" value={form.targetValue} onChange={(e) => setForm((f) => ({ ...f, targetValue: e.target.value }))} placeholder="e.g. 10" />
              </Field>
              <Field label="Unit (optional)">
                <Input value={form.targetUnit} onChange={(e) => setForm((f) => ({ ...f, targetUnit: e.target.value }))} placeholder="e.g. viewings booked" />
              </Field>
              <Field label="Baseline (optional)">
                <Input type="number" value={form.baselineValue} onChange={(e) => setForm((f) => ({ ...f, baselineValue: e.target.value }))} placeholder="Starting value" />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button onClick={() => saveBrief.mutate()} disabled={saveBrief.isPending}>
              {saveBrief.isPending ? "Saving…" : editingBrief ? "Save changes" : "Issue outcome brief"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Brief detail */}
      <Dialog open={!!selectedBrief} onOpenChange={(o) => !o && setSelectedId(null)}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          {selectedBrief ? (
            <>
              <DialogHeader>
                <DialogTitle>{selectedBrief.title}</DialogTitle>
                <DialogDescription>
                  {staffName(selectedBrief.assignee_id)} · issued by {staffName(selectedBrief.assigned_by)} ·{" "}
                  {timelineLabel(selectedBrief)}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 p-1 text-sm">
                <div className="flex flex-wrap gap-1">
                  <StatusBadge tone={STATUS_META[selectedBrief.status].tone}>
                    {STATUS_META[selectedBrief.status].label}
                  </StatusBadge>
                  {isOverdue(selectedBrief) ? <StatusBadge tone="danger">Overdue</StatusBadge> : null}
                  {selectedBrief.outcome_type === "recurring" ? <StatusBadge tone="info">Recurring</StatusBadge> : null}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!selectedBrief.due_date}
                    onClick={() => {
                      if (addBriefToCalendar(selectedBrief)) toast.success("Calendar file downloaded.");
                      else toast.error("Set a due date before adding to calendar.");
                    }}
                  >
                    Add to calendar
                  </Button>
                </div>
                <p className="text-muted-foreground">{selectedBrief.expected_outcome}</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <p><span className="text-muted-foreground">Timeline:</span> {timelineLabel(selectedBrief)}</p>
                  <p>
                    <span className="text-muted-foreground">Target:</span>{" "}
                    {selectedBrief.target_value != null
                      ? `${selectedBrief.target_value.toLocaleString()} ${selectedBrief.target_unit ?? ""}`
                      : "—"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Current:</span>{" "}
                    {selectedBrief.target_value != null
                      ? `${Number(selectedBrief.current_value).toLocaleString()} ${selectedBrief.target_unit ?? ""}`
                      : `${Math.round(progressOf(selectedBrief, updates))}%`}
                  </p>
                </div>
                <Progress value={Math.round(progressOf(selectedBrief, updates))} aria-label="Brief progress" />
                {selectedBrief.admin_notes ? (
                  <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs">
                    Manager note: {selectedBrief.admin_notes}
                  </p>
                ) : null}
                {selectedBrief.country_id ? (
                  <p className="text-xs text-muted-foreground">Country: {countryById.get(selectedBrief.country_id) ?? "—"}</p>
                ) : null}

                <div>
                  <p className="mb-2 font-medium text-foreground">Progress reports</p>
                  {selectedUpdates.length === 0 ? (
                    <p className="text-muted-foreground">No progress reported yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {selectedUpdates.map((u) => (
                        <li key={u.id} className="rounded-md border border-border p-3">
                          <p>{u.note}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {staffName(u.user_id)} · {formatDateTime(u.created_at)}
                            {u.progress_percent != null ? ` · ${u.progress_percent}%` : ""}
                            {u.metric_value != null
                              ? ` · ${Number(u.metric_value).toLocaleString()} ${selectedBrief.target_unit ?? ""}`
                              : ""}
                          </p>
                          {u.evidence_link ? (
                            <a
                              href={u.evidence_link}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-1 block text-xs text-primary underline underline-offset-4"
                            >
                              View evidence
                            </a>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {selectedIsAssignee && OPEN_STATUSES.includes(selectedBrief.status) && selectedBrief.status !== "under_review" ? (
                  <div className="space-y-3 rounded-md border border-border p-3">
                    <p className="font-medium text-foreground">Report your progress</p>
                    <Field label="Progress note *">
                      <textarea
                        value={progressForm.note}
                        onChange={(e) => setProgressForm((f) => ({ ...f, note: e.target.value }))}
                        rows={2}
                        placeholder="What have you achieved so far against this outcome?"
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="Progress % (0–100)">
                        <Input type="number" min={0} max={100} value={progressForm.percent} onChange={(e) => setProgressForm((f) => ({ ...f, percent: e.target.value }))} />
                      </Field>
                      <Field label={selectedBrief.target_value != null ? `Result achieved (${selectedBrief.target_unit ?? "value"})` : "Measured result"}>
                        <Input type="number" value={progressForm.metric} onChange={(e) => setProgressForm((f) => ({ ...f, metric: e.target.value }))} />
                      </Field>
                      <Field label="Evidence link (optional)">
                        <Input value={progressForm.evidence} onChange={(e) => setProgressForm((f) => ({ ...f, evidence: e.target.value }))} placeholder="https://…" />
                      </Field>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" disabled={addProgress.isPending} onClick={() => addProgress.mutate(selectedBrief)}>
                        {addProgress.isPending ? "Saving…" : "Save progress"}
                      </Button>
                      <Button
                        size="sm"
                        disabled={updateBrief.isPending}
                        onClick={() =>
                          updateBrief.mutate({
                            id: selectedBrief.id,
                            patch: { status: "under_review", _toast: "Submitted for verification by your manager." },
                          })
                        }
                      >
                        Submit for verification
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Record your progress as you go, then submit for verification when the outcome is achieved.
                    </p>
                  </div>
                ) : null}

                {selectedCanReview && selectedBrief.status === "under_review" ? (
                  <div className="space-y-3 rounded-md border border-border p-3">
                    <p className="font-medium text-foreground">Verify this outcome</p>
                    <Field label="Review note (required when returning for revision)">
                      <textarea
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        rows={2}
                        placeholder="What is still needed, or confirm the outcome achieved…"
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={updateBrief.isPending}
                        onClick={() =>
                          updateBrief.mutate({
                            id: selectedBrief.id,
                            patch: {
                              status: "achieved",
                              admin_notes: reviewNotes.trim() || null,
                              reviewed_by: myId,
                              reviewed_at: new Date().toISOString(),
                              achieved_at: new Date().toISOString(),
                              _toast: "Outcome verified as achieved.",
                            },
                          })
                        }
                      >
                        Verify achieved
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={updateBrief.isPending}
                        onClick={() => {
                          if (!reviewNotes.trim()) {
                            toast.error("Add a review note explaining what is still needed.");
                            return;
                          }
                          updateBrief.mutate({
                            id: selectedBrief.id,
                            patch: {
                              status: "in_progress",
                              admin_notes: reviewNotes.trim(),
                              reviewed_by: myId,
                              reviewed_at: new Date().toISOString(),
                              _toast: "Returned to the staff member for revision.",
                            },
                          });
                        }}
                      >
                        Return for revision
                      </Button>
                    </div>
                  </div>
                ) : null}

                {selectedBrief.status === "achieved" && selectedBrief.outcome_type === "recurring" ? (
                  <p className="rounded-md border border-info/30 bg-info/10 p-2 text-xs">
                    The next {selectedBrief.frequency ?? "recurring"} cycle was created automatically with the next due date, recurring reminders, device alerts and calendar entry.
                  </p>
                ) : null}

                {selectedCanReview && OPEN_STATUSES.includes(selectedBrief.status) ? (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => openEdit(selectedBrief)}>
                      Edit brief
                    </Button>
                    {confirmCancelId === selectedBrief.id ? (
                      <>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={updateBrief.isPending}
                          onClick={() =>
                            updateBrief.mutate({
                              id: selectedBrief.id,
                              patch: { status: "cancelled", reviewed_by: myId, reviewed_at: new Date().toISOString(), _toast: "Outcome brief cancelled." },
                            })
                          }
                        >
                          Confirm cancel
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmCancelId(null)}>
                          Keep brief
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="destructive" onClick={() => setConfirmCancelId(selectedBrief.id)}>
                        Cancel brief
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedId(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
