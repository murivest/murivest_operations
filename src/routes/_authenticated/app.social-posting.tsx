import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Newspaper,
  Pencil,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, friendlyError } from "@/lib/format";
import { listStaff, newTables } from "@/lib/queries";
import {
  NEWS_SOURCES,
  POSTING_STEPS,
  SOCIAL_ACCOUNT_EMAIL,
  SOCIAL_PLATFORMS,
  addDaysISO,
  isValidPostUrl,
  mondayOf,
} from "@/lib/socialPosting";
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
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/app/social-posting")({
  component: SocialPostingPage,
});

type Assignment = {
  id: string;
  assignee_id: string;
  frequency: string;
  active: boolean;
  created_at: string;
};

type PostLog = {
  id: string;
  assignment_id: string | null;
  user_id: string;
  week_start: string;
  platform: string;
  status: "pending" | "posted";
  post_url: string | null;
  posted_at: string | null;
  created_at: string;
};

type ContentTopic = {
  id: string;
  title: string;
  category: string;
  content_prompt: string;
  image_prompt: string;
  reference_notes: string;
  active: boolean;
  created_at: string;
};

type StaffRow = { id: string; full_name: string | null; email: string | null };

const EMPTY_TOPIC = {
  title: "",
  category: "general",
  contentPrompt: "",
  imagePrompt: "",
  referenceNotes: "",
};

function SocialPostingPage() {
  const { profile, can } = useAuth();
  const queryClient = useQueryClient();
  const canManage = can("social_posting.manage");

  const [weekOffset, setWeekOffset] = useState(0);
  const [viewUserId, setViewUserId] = useState<string | null>(null);
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const [assignUserId, setAssignUserId] = useState("");
  const [assignFrequency, setAssignFrequency] = useState("weekly");
  const [topicDraft, setTopicDraft] = useState(EMPTY_TOPIC);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [deletingTopic, setDeletingTopic] = useState<ContentTopic | null>(null);

  const weekStart = useMemo(
    () => addDaysISO(mondayOf(new Date()), weekOffset * 7),
    [weekOffset],
  );
  const effectiveUserId = viewUserId ?? profile?.id ?? null;

  const staffQ = useQuery({
    queryKey: ["social-staff"],
    queryFn: async () => (await listStaff()) as StaffRow[],
  });
  const staffById = useMemo(() => {
    const map = new Map<string, StaffRow>();
    for (const person of staffQ.data ?? []) map.set(person.id, person);
    return map;
  }, [staffQ.data]);

  const assignmentsQ = useQuery({
    queryKey: ["social-posting-assignments"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("social_posting_assignments")
        .select("id, assignee_id, frequency, active, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Assignment[];
    },
  });
  const assignments = assignmentsQ.data ?? [];
  const activeAssignments = assignments.filter((a) => a.active);

  // Default the checklist view: managers land on the first active assignee,
  // everyone else on their own checklist.
  useEffect(() => {
    if (!canManage || viewUserId || !profile?.id) return;
    const first = activeAssignments.find((a) => a.assignee_id === profile.id) ??
      activeAssignments[0];
    if (first) setViewUserId(first.assignee_id);
  }, [activeAssignments, canManage, profile?.id, viewUserId]);

  const logsQ = useQuery({
    queryKey: ["social-post-logs", effectiveUserId, weekStart],
    enabled: !!effectiveUserId,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("social_post_logs")
        .select("*")
        .eq("user_id", effectiveUserId)
        .eq("week_start", weekStart);
      if (error) throw error;
      return (data ?? []) as PostLog[];
    },
  });
  const logs = logsQ.data ?? [];
  const postedCount = logs.filter((l) => l.status === "posted").length;
  const myAssignmentId = effectiveUserId
    ? (activeAssignments.find((a) => a.assignee_id === effectiveUserId)?.id ?? null)
    : null;

  // Generate any missing platform rows for this week (once per user/week).
  const generatedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!effectiveUserId || logsQ.isLoading || logsQ.isError) return;
    const canGenerate = effectiveUserId === profile?.id || canManage;
    if (!canGenerate) return;
    const key = `${effectiveUserId}:${weekStart}`;
    if (generatedForRef.current === key) return;
    const existing = new Set(logs.map((l) => l.platform));
    const missing = SOCIAL_PLATFORMS.filter((p) => !existing.has(p));
    if (missing.length === 0) return;
    generatedForRef.current = key;
    void newTables
      .from("social_post_logs")
      .insert(
        missing.map((platform) => ({
          assignment_id: myAssignmentId,
          user_id: effectiveUserId,
          week_start: weekStart,
          platform,
        })),
      )
      .then(({ error }: { error: { message: string } | null }) => {
        if (error) {
          generatedForRef.current = null;
          return;
        }
        void queryClient.invalidateQueries({
          queryKey: ["social-post-logs", effectiveUserId, weekStart],
        });
      });
  }, [
    canManage,
    effectiveUserId,
    logs,
    logsQ.isError,
    logsQ.isLoading,
    myAssignmentId,
    profile?.id,
    queryClient,
    weekStart,
  ]);

  const invalidateLogs = () =>
    queryClient.invalidateQueries({
      queryKey: ["social-post-logs", effectiveUserId, weekStart],
    });

  const markPosted = useMutation({
    mutationFn: async (log: PostLog) => {
      const url = (urlDrafts[log.id] ?? "").trim();
      if (!isValidPostUrl(url)) {
        throw new Error("Paste the live post link (starting with https://) first.");
      }
      const { data, error } = await newTables
        .from("social_post_logs")
        .update({
          status: "posted",
          post_url: url,
          posted_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", log.id)
        .select("id");
      if (error) throw error;
      if (!data?.length) {
        throw new Error("You do not have permission to update this checklist row.");
      }
    },
    onSuccess: () => {
      toast.success("Platform ticked with post link.");
      void invalidateLogs();
    },
    onError: (e) => toast.error(friendlyError(e, "Could not mark posted.")),
  });

  const undoPosted = useMutation({
    mutationFn: async (log: PostLog) => {
      const { data, error } = await newTables
        .from("social_post_logs")
        .update({
          status: "pending",
          post_url: null,
          posted_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", log.id)
        .select("id");
      if (error) throw error;
      if (!data?.length) {
        throw new Error("You do not have permission to update this checklist row.");
      }
    },
    onSuccess: () => {
      toast.success("Post unticked.");
      void invalidateLogs();
    },
    onError: (e) => toast.error(friendlyError(e, "Could not undo.")),
  });

  const assignMutation = useMutation({
    mutationFn: async () => {
      if (!assignUserId) throw new Error("Choose an associate first.");
      const { error } = await newTables.from("social_posting_assignments").insert({
        assignee_id: assignUserId,
        frequency: assignFrequency,
        assigned_by: profile?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Associate assigned to social posting.");
      setAssignUserId("");
      void queryClient.invalidateQueries({ queryKey: ["social-posting-assignments"] });
    },
    onError: (e) =>
      toast.error(
        friendlyError(e, "Assignment failed (the associate may already have an active assignment)."),
      ),
  });

  const endAssignmentMutation = useMutation({
    mutationFn: async (assignment: Assignment) => {
      const { error } = await newTables
        .from("social_posting_assignments")
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq("id", assignment.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Assignment ended.");
      void queryClient.invalidateQueries({ queryKey: ["social-posting-assignments"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Could not end assignment.")),
  });

  const topicsQ = useQuery({
    queryKey: ["social-content-topics"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("social_content_topics")
        .select("*")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ContentTopic[];
    },
  });
  const visibleTopics = (topicsQ.data ?? []).filter((t) => canManage || t.active);

  const saveTopic = useMutation({
    mutationFn: async () => {
      if (!topicDraft.title.trim()) throw new Error("Give the topic a title.");
      const payload = {
        title: topicDraft.title.trim(),
        category: topicDraft.category.trim() || "general",
        content_prompt: topicDraft.contentPrompt,
        image_prompt: topicDraft.imagePrompt,
        reference_notes: topicDraft.referenceNotes,
        active: true,
        updated_at: new Date().toISOString(),
      };
      if (editingTopicId) {
        const { error } = await newTables
          .from("social_content_topics")
          .update(payload)
          .eq("id", editingTopicId);
        if (error) throw error;
      } else {
        const { error } = await newTables.from("social_content_topics").insert({
          ...payload,
          created_by: profile?.id ?? null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(editingTopicId ? "Topic updated." : "Topic added.");
      setEditingTopicId(null);
      setTopicDraft(EMPTY_TOPIC);
      void queryClient.invalidateQueries({ queryKey: ["social-content-topics"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Could not save topic.")),
  });

  const deleteTopic = useMutation({
    mutationFn: async (topic: ContentTopic) => {
      const { error } = await newTables
        .from("social_content_topics")
        .delete()
        .eq("id", topic.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Topic deleted.");
      setDeletingTopic(null);
      void queryClient.invalidateQueries({ queryKey: ["social-content-topics"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Could not delete topic.")),
  });

  async function copyText(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied — paste it into your AI tool.`);
    } catch {
      toast.error("Copy failed — select the text and copy manually.");
    }
  }

  function startEditTopic(topic: ContentTopic) {
    setEditingTopicId(topic.id);
    setTopicDraft({
      title: topic.title,
      category: topic.category,
      contentPrompt: topic.content_prompt,
      imagePrompt: topic.image_prompt,
      referenceNotes: topic.reference_notes,
    });
  }

  const viewUserName = effectiveUserId
    ? (staffById.get(effectiveUserId)?.full_name ?? "Associate")
    : "Associate";
  const orderedLogs = SOCIAL_PLATFORMS.map(
    (platform) => logs.find((l) => l.platform === platform) ?? null,
  );
  const isMyChecklist = effectiveUserId === profile?.id;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Social posting"
        description="Post on all Murivest online platforms in the first hour of the day, then tick each platform and paste the live post link. Missing platforms are flagged here and in your morning reminder."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Posted this week"
          value={`${postedCount} / ${SOCIAL_PLATFORMS.length}`}
          hint={viewUserName}
        />
        <StatCard
          label="Still missing"
          value={SOCIAL_PLATFORMS.length - postedCount}
          tone={postedCount === SOCIAL_PLATFORMS.length && logs.length > 0 ? "success" : "warning"}
        />
        <StatCard label="Week of (Monday)" value={formatDate(weekStart)} hint="Checklist week" />
        <StatCard
          label="Posting window"
          value="06:00–07:00"
          hint="First hour of the day (EAT)"
          tone="gold"
        />
      </div>

      <Panel title="This week's platform checklist" description="Tick each platform after posting and paste the live post link.">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setWeekOffset((w) => w - 1)}>
            <ChevronLeft className="size-4" /> Prev week
          </Button>
          <Button variant="outline" size="sm" onClick={() => setWeekOffset(0)}>
            This week
          </Button>
          <Button variant="outline" size="sm" onClick={() => setWeekOffset((w) => w + 1)}>
            Next week <ChevronRight className="size-4" />
          </Button>
          <span className="text-sm font-medium text-foreground">
            Week of {formatDate(weekStart)}
          </span>
          {canManage ? (
            <div className="ml-auto w-64">
              <Select
                value={effectiveUserId ?? ""}
                onValueChange={(value) => setViewUserId(value)}
              >
                <SelectTrigger aria-label="Associate checklist">
                  <SelectValue placeholder="Choose associate" />
                </SelectTrigger>
                <SelectContent>
                  {activeAssignments.map((a) => (
                    <SelectItem key={a.id} value={a.assignee_id}>
                      {staffById.get(a.assignee_id)?.full_name ??
                        staffById.get(a.assignee_id)?.email ??
                        "Associate"}
                    </SelectItem>
                  ))}
                  {profile?.id ? (
                    <SelectItem value={profile.id}>
                      {profile.full_name ?? profile.email} (me)
                    </SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>

        <Progress value={(postedCount / SOCIAL_PLATFORMS.length) * 100} className="mb-4" />

        {logsQ.isLoading ? (
          <LoadingState label="Loading checklist…" />
        ) : logsQ.isError ? (
          <EmptyState
            message="Could not load the checklist."
            hint="Use the refresh button on this card to try again."
          />
        ) : !isMyChecklist && !canManage ? (
          <EmptyState message="No posting checklist is assigned to you yet." hint="Ask the Managing Director to assign you." />
        ) : (
          <ul className="divide-y divide-border">
            {orderedLogs.map((log, index) => {
              const platform = SOCIAL_PLATFORMS[index] ?? "";
              const posted = log?.status === "posted";
              return (
                <li key={platform} className="flex flex-wrap items-center gap-3 py-3">
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                      posted
                        ? "border-success bg-success text-success-foreground"
                        : "border-border bg-muted text-muted-foreground",
                    )}
                    aria-label={posted ? "Posted" : "Not posted yet"}
                  >
                    {posted ? <Check className="size-4" /> : index + 1}
                  </span>
                  <div className="min-w-44 flex-1">
                    <p className="text-sm font-medium text-foreground">{platform}</p>
                    {posted && log?.posted_at ? (
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="size-3" /> {formatDateTime(log.posted_at)}
                      </p>
                    ) : (
                      <StatusBadge tone="warning">Missing</StatusBadge>
                    )}
                  </div>
                  {posted && log ? (
                    <>
                      <a
                        href={log.post_url ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex max-w-72 items-center gap-1 truncate text-sm text-primary underline-offset-4 hover:underline"
                        title={log.post_url ?? undefined}
                      >
                        <Link2 className="size-3.5 shrink-0" />
                        <span className="truncate">{log.post_url}</span>
                        <ExternalLink className="size-3.5 shrink-0" />
                      </a>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => undoPosted.mutate(log)}
                        disabled={undoPosted.isPending}
                      >
                        <Undo2 className="size-3.5" /> Undo
                      </Button>
                    </>
                  ) : log ? (
                    <>
                      <Input
                        value={urlDrafts[log.id] ?? ""}
                        onChange={(e) =>
                          setUrlDrafts((prev) => ({ ...prev, [log.id]: e.target.value }))
                        }
                        placeholder="Paste live post link (https://…)"
                        className="w-72"
                        aria-label={`Post link for ${platform}`}
                      />
                      <Button
                        size="sm"
                        onClick={() => markPosted.mutate(log)}
                        disabled={markPosted.isPending || !isValidPostUrl(urlDrafts[log.id] ?? "")}
                      >
                        <Check className="size-3.5" /> Mark posted
                      </Button>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">Preparing row…</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {canManage ? (
        <Panel title="Assign an associate" description="Admins assign who posts each week. The associate gets a morning reminder listing any missing platforms.">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Associate">
              <Select value={assignUserId} onValueChange={setAssignUserId}>
                <SelectTrigger className="w-72">
                  <SelectValue placeholder="Choose staff member" />
                </SelectTrigger>
                <SelectContent>
                  {(staffQ.data ?? []).map((person) => (
                    <SelectItem key={person.id} value={person.id}>
                      {person.full_name ?? person.email ?? person.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Frequency">
              <Select value={assignFrequency} onValueChange={setAssignFrequency}>
                <SelectTrigger className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="daily">Daily</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Button onClick={() => assignMutation.mutate()} disabled={assignMutation.isPending || !assignUserId}>
              Assign associate
            </Button>
          </div>

          <div className="mt-4 space-y-2">
            {activeAssignments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No active social posting assignments.</p>
            ) : (
              activeAssignments.map((assignment) => (
                <div
                  key={assignment.id}
                  className="flex flex-wrap items-center gap-3 rounded-sm border border-border px-3 py-2"
                >
                  <span className="text-sm font-medium text-foreground">
                    {staffById.get(assignment.assignee_id)?.full_name ??
                      staffById.get(assignment.assignee_id)?.email ??
                      assignment.assignee_id}
                  </span>
                  <StatusBadge tone="info">{assignment.frequency}</StatusBadge>
                  <span className="text-xs text-muted-foreground">
                    Assigned {formatDate(assignment.created_at)}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="ml-auto"
                    onClick={() => endAssignmentMutation.mutate(assignment)}
                    disabled={endAssignmentMutation.isPending}
                  >
                    End assignment
                  </Button>
                </div>
              ))
            )}
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="How to post — step by step" description="Follow these steps every morning in the first hour.">
          <ol className="list-decimal space-y-2.5 pl-5 text-sm text-foreground">
            {POSTING_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Panel>

        <Panel title="Check latest articles" description="Start from today's commercial real estate news, then create the post.">
          <div className="space-y-3">
            {NEWS_SOURCES.map((source) => (
              <a
                key={source.name}
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-start gap-3 rounded-sm border border-border p-3 transition-colors hover:bg-accent/60"
              >
                <Newspaper className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <span>
                  <span className="flex items-center gap-1 text-sm font-medium text-foreground">
                    {source.name} <ExternalLink className="size-3.5 text-muted-foreground" />
                  </span>
                  <span className="block text-xs text-muted-foreground">{source.description}</span>
                </span>
              </a>
            ))}
            <p className="text-xs text-muted-foreground">
              Pick one fresh story or price/market angle, then use the matching topic prompt below.
            </p>
          </div>
        </Panel>
      </div>

      <Panel title="Content topics & AI prompts" description="Default prompt template per topic — copy it into your AI tool with the reference files listed.">
        {topicsQ.isLoading ? (
          <LoadingState label="Loading topics…" />
        ) : visibleTopics.length === 0 ? (
          <EmptyState message="No content topics yet." hint={canManage ? "Add the first topic below." : ""} />
        ) : (
          <div className="space-y-4">
            {visibleTopics.map((topic) => (
              <article key={topic.id} className="rounded-sm border border-border p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">{topic.title}</h3>
                  <StatusBadge tone="navy">{topic.category}</StatusBadge>
                  {!topic.active ? <StatusBadge tone="warning">Inactive</StatusBadge> : null}
                  {canManage ? (
                    <span className="ml-auto flex gap-1">
                      <Button variant="outline" size="sm" onClick={() => startEditTopic(topic)}>
                        <Pencil className="size-3.5" /> Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setDeletingTopic(topic)}
                      >
                        <Trash2 className="size-3.5" /> Delete
                      </Button>
                    </span>
                  ) : null}
                </div>
                {topic.reference_notes ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Upload as reference:</span>{" "}
                    {topic.reference_notes}
                  </p>
                ) : null}
                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="label-caps">Content prompt</span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void copyText("Content prompt", topic.content_prompt)}
                      >
                        <Copy className="size-3.5" /> Copy prompt
                      </Button>
                    </div>
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-sm bg-muted/60 p-3 text-xs text-foreground">
                      {topic.content_prompt}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="label-caps">Image prompt</span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void copyText("Image prompt", topic.image_prompt)}
                      >
                        <Copy className="size-3.5" /> Copy prompt
                      </Button>
                    </div>
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-sm bg-muted/60 p-3 text-xs text-foreground">
                      {topic.image_prompt}
                    </pre>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {canManage ? (
          <form
            className="mt-5 space-y-3 rounded-sm border border-dashed border-border p-4"
            onSubmit={(e) => {
              e.preventDefault();
              saveTopic.mutate();
            }}
          >
            <p className="text-sm font-semibold text-foreground">
              {editingTopicId ? "Edit topic" : "Add a content topic"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title *">
                <Input
                  value={topicDraft.title}
                  onChange={(e) => setTopicDraft((d) => ({ ...d, title: e.target.value }))}
                  placeholder="e.g. Property listing post"
                />
              </Field>
              <Field label="Category">
                <Input
                  value={topicDraft.category}
                  onChange={(e) => setTopicDraft((d) => ({ ...d, category: e.target.value }))}
                  placeholder="property / article / education / news / brand"
                />
              </Field>
            </div>
            <Field label="Content AI prompt template" hint="The default prompt the associate copies into the AI tool. Use [BRACKETS] for parts to replace.">
              <Textarea
                rows={5}
                value={topicDraft.contentPrompt}
                onChange={(e) => setTopicDraft((d) => ({ ...d, contentPrompt: e.target.value }))}
              />
            </Field>
            <Field label="Image generation prompt template">
              <Textarea
                rows={3}
                value={topicDraft.imagePrompt}
                onChange={(e) => setTopicDraft((d) => ({ ...d, imagePrompt: e.target.value }))}
              />
            </Field>
            <Field label="Reference files to upload" hint="e.g. Property image + SEO manual for content + Ogilvy copywriting strategies for captions/articles.">
              <Textarea
                rows={2}
                value={topicDraft.referenceNotes}
                onChange={(e) => setTopicDraft((d) => ({ ...d, referenceNotes: e.target.value }))}
              />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={saveTopic.isPending}>
                {editingTopicId ? "Save changes" : "Add topic"}
              </Button>
              {editingTopicId ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingTopicId(null);
                    setTopicDraft(EMPTY_TOPIC);
                  }}
                >
                  Cancel edit
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </Panel>

      <Panel title="Platform accounts" description="One Murivest Google account signs in to all platforms.">
        <div className="flex flex-wrap items-start gap-3">
          <KeyRound className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm text-foreground">
              Sign in with Google: <span className="font-medium">{SOCIAL_ACCOUNT_EMAIL}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              The password is stored securely in the Company Accounts vault — never in code,
              chats or documents. Open Company Accounts, find the Murivest Google account and
              reveal the password there, then sign in and complete any verification prompt.
            </p>
            <Button asChild variant="outline" size="sm">
              <a href="/app/company-accounts">Open Company Accounts vault</a>
            </Button>
            <p className="text-xs text-muted-foreground">
              Post within the first hour of the day (06:00–07:00 EAT), then tick each platform
              above and paste its live link.
            </p>
          </div>
        </div>
      </Panel>

      <Dialog open={!!deletingTopic} onOpenChange={(open) => !open && setDeletingTopic(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this topic?</DialogTitle>
            <DialogDescription>
              “{deletingTopic?.title}” and its prompt templates will be removed for everyone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingTopic(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deletingTopic && deleteTopic.mutate(deletingTopic)}
              disabled={deleteTopic.isPending}
            >
              Delete topic
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
