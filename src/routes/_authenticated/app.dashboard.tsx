import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { ROLE_LABEL, INQUIRY_STATUS, INQUIRY_SOURCE, PROPERTY_STATUS, TASK_STATUS, PRIORITY, type TaskStatus, type AppRole } from "@/lib/constants";
import {
  endOfTodayISO,
  formatDate,
  formatDateTime,
  formatTime,
  startOfTodayISO,
  todayISO,
} from "@/lib/format";
import { listTrainingProgress, newTables } from "@/lib/queries";
import { LEADERBOARD_CONFIG, MODULES, resolveRank } from "@/lib/trainingAcademy";
import { CRE_POINTS_PER_LESSON, CRE_TERMS } from "@/lib/creTerms";
import { formatKsh } from "@/lib/commission";
import { propertySearch } from "@/lib/property-search";
import {
  EmptyState,
  LoadingState,
  Panel,
  PageHeader,
  StatCard,
  StatusBadge,
  statusTone,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export const Route = createFileRoute("/_authenticated/app/dashboard")({
  component: DashboardPage,
});

async function count(
  table: "inquiries" | "calls" | "appointments" | "followups" | "properties" | "tasks",
  build: (q: any) => any,
) {
  const query = build(supabase.from(table).select("id", { count: "exact", head: true }));
  const { count: n, error } = await query;
  if (error) throw error;
  return n ?? 0;
}

function useDashboardData(isManagingDirector: boolean) {
  return useQuery({
    queryKey: ["dashboard", isManagingDirector],
    queryFn: async () => {
      const today = todayISO();
      const start = startOfTodayISO();
      const end = endOfTodayISO();
      const user = (await supabase.auth.getUser()).data.user;

      const [
        activeInquiries,
        callsToday,
        missedCallsToday,
        appointmentsToday,
        upcomingAppointments,
        followupsDue,
        followupsOverdue,
        propertiesPublished,
        propertiesReview,
        propertiesNeedsCorrection,
        propertiesAwaitingInfo,
        propertiesVerified,
        myTasksTotal,
        myTasksOverdue,
        teamTasksOverdue,
      ] = await Promise.all([
        count("inquiries", (q) => q.not("status", "in", "(converted,closed)").is("deleted_at", null)),
        count("calls", (q) => q.gte("occurred_at", start).lte("occurred_at", end)),
        count("calls", (q) =>
          q.eq("status", "missed").gte("occurred_at", start).lte("occurred_at", end),
        ),
        count("appointments", (q) =>
          q.gte("scheduled_at", start).lte("scheduled_at", end).is("deleted_at", null),
        ),
        count("appointments", (q) =>
          q.gt("scheduled_at", end).is("deleted_at", null).neq("status", "cancelled"),
        ),
        count("followups", (q) => q.eq("status", "pending").eq("due_date", today)),
        count("followups", (q) => q.eq("status", "pending").lt("due_date", today)),
        count("properties", (q) => q.eq("status", "published")),
        count("properties", (q) => q.eq("status", "internal_review")),
        count("properties", (q) => q.eq("review_status", "needs_correction")),
        count("properties", (q) => q.eq("review_status", "awaiting_information")),
        count("properties", (q) => q.eq("review_status", "verified")),
        // My tasks counts
        user
          ? count("tasks", (q) =>
              q.eq("assigned_to", user.id).is("deleted_at", null).neq("status", "completed").neq("status", "cancelled")
            )
          : Promise.resolve(0),
        user
          ? count("tasks", (q) =>
              q
                .eq("assigned_to", user.id)
                .is("deleted_at", null)
                .neq("status", "completed")
                .neq("status", "cancelled")
                .lt("due_date", today)
            )
          : Promise.resolve(0),
        isManagingDirector
          ? count("tasks", (q) =>
              q
                .is("deleted_at", null)
                .neq("status", "completed")
                .neq("status", "cancelled")
                .lt("due_date", today)
            )
          : Promise.resolve(0),
      ]);

      const [recentInquiries, todaysAppointments, overdue, activity, reviewQueue, myTasks] =
        await Promise.all([
          supabase
            .from("inquiries")
            .select("id, prospect_name, source, status, priority, received_at")
            .is("deleted_at", null)
            .order("received_at", { ascending: false })
            .limit(6),
          supabase
            .from("appointments")
            .select("id, client_name, purpose, scheduled_at, status, format")
            .gte("scheduled_at", start)
            .lte("scheduled_at", end)
            .is("deleted_at", null)
            .order("scheduled_at"),
          supabase
            .from("followups")
            .select("id, client_name, pending_action, due_date, priority")
            .eq("status", "pending")
            .lte("due_date", today)
            .order("due_date")
            .limit(6),
          supabase
            .from("audit_logs")
            .select("id, action, module, record_label, created_at")
            .order("created_at", { ascending: false })
            .limit(8),
          supabase
            .from("properties")
            .select("id, name, status, review_status, location")
            .in("status", ["internal_review", "needs_update", "draft"])
            .is("deleted_at", null)
            .order("updated_at", { ascending: false })
            .limit(6),
          user
            ? supabase
                .from("tasks")
                .select("id, title, status, priority, due_date, related_client")
                .eq("assigned_to", user.id)
                .is("deleted_at", null)
                .neq("status", "completed")
                .neq("status", "cancelled")
                .order("due_date", { ascending: true })
                .limit(6)
            : Promise.resolve({ data: [] }),
        ]);

      return {
        counts: {
          activeInquiries,
          callsToday,
          missedCallsToday,
          appointmentsToday,
          upcomingAppointments,
          followupsDue,
          followupsOverdue,
          propertiesPublished,
          propertiesReview,
          propertiesNeedsCorrection,
          propertiesAwaitingInfo,
          propertiesVerified,
          myTasksTotal,
          myTasksOverdue,
          teamTasksOverdue,
        },
        recentInquiries: recentInquiries.data ?? [],
        todaysAppointments: todaysAppointments.data ?? [],
        overdue: overdue.data ?? [],
        activity: activity.data ?? [],
        reviewQueue: reviewQueue.data ?? [],
        myTasks: myTasks.data ?? [],
      };
    },
  });
}

function useStaffTargets(role: AppRole | null, userId: string | null) {
  return useQuery({
    queryKey: ["staff-targets", role, userId],
    enabled: !!userId && !!role,
    queryFn: async () => {
      const today = todayISO();
      // Active targets for this role that cover today
      const [targetsResult, progressResult] = await Promise.all([
        newTables
          .from("staff_targets")
          .select("*")
          .eq("role", role)
          .eq("is_active", true)
          .lte("period_start", today)
          .gte("period_end", today)
          .order("kpi_category"),
        newTables
          .from("staff_target_progress")
          .select("*")
          .eq("staff_id", userId)
          .gte("period_end", today)
          .order("period_start", { ascending: false }),
      ]);
      if (targetsResult.error) throw targetsResult.error;
      if (progressResult.error) throw progressResult.error;
      return { targets: targetsResult.data ?? [], progress: progressResult.data ?? [] };
    },
  });
}

type StaffTargetRow = {
  id: string;
  kpi_category: string;
  kpi_label: string;
  target_value: number;
  unit: string;
  period_type: string;
  period_start: string;
  period_end: string;
};
type StaffTargetProgressRow = {
  target_id: string;
  actual_value: number;
  met: boolean;
  period_start: string;
  period_end: string;
};

function StaffTargetsSection() {
  const { role, profile, can } = useAuth();
  const userId = profile?.id ?? null;
  const { data, isLoading, isError, error } = useStaffTargets(role, userId);

  if (isLoading) return <LoadingState label="Loading targets…" />;
  if (isError) {
    return <EmptyState message="Could not load your performance targets." hint={error instanceof Error ? error.message : "Try refreshing the dashboard."} />;
  }
  if (!data) return null;

  // Match progress to targets by period overlap (same period_start)
  const progressByPeriod = new Map<string, StaffTargetProgressRow[]>();
  for (const p of data.progress) {
    const existing = progressByPeriod.get(p.period_start) ?? [];
    existing.push(p);
    progressByPeriod.set(p.period_start, existing);
  }

  const rows: {
    label: string;
    category: string;
    target: number;
    actual: number;
    unit: string;
    met: boolean;
    progress: number;
    period_type: string;
  }[] = [];

  for (const t of data.targets) {
    const periodProg = progressByPeriod.get(t.period_start) ?? [];
    const prog = periodProg.find((p) => p.target_id === t.id) ?? null;
    const actual = prog?.actual_value ?? 0;
    const met = prog?.met ?? actual >= t.target_value;
    const progress = Math.min(1, t.target_value > 0 ? actual / t.target_value : 0);
    rows.push({
      label: t.kpi_label,
      category: t.kpi_category,
      target: t.target_value,
      actual,
      unit: t.unit,
      met,
      progress,
      period_type: t.period_type,
    });
  }

  const managementAction = can("targets.manage") ? (
    <Button asChild size="sm" variant="outline"><Link to="/app/admin/targets">Manage targets</Link></Button>
  ) : undefined;

  if (rows.length === 0) {
    return (
      <Panel
        title="Your performance targets"
        description="No active KPI target covers today for your role. Management can add one in Staff performance targets."
        actions={managementAction}
      >
        {null}
      </Panel>
    );
  }

  return (
    <Panel
      title="Your performance targets"
      description="Current-period KPIs assigned to your role. Actuals are recorded and verified by management."
      actions={managementAction}
    >
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div
            key={i}
            className="flex items-start justify-between gap-3 p-3 rounded border border-border/60 bg-muted/40"
          >
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground">{r.label}</p>
              <p className="text-xs text-muted-foreground">
                {r.category.replace(/_/g, " ")} · {r.period_type}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold text-foreground">
                {r.unit === "kes"
                  ? `${formatKsh(r.actual)} / ${formatKsh(r.target)}`
                  : `${r.actual} / ${r.target} ${r.unit}`}
              </p>
              <Progress
                value={Math.round(r.progress * 100)}
                className="h-2 w-full mt-1"
              />
            </div>
            <StatusBadge
              tone={r.met ? "success" : r.progress >= 0.8 ? "warning" : "danger"}
              className="text-[10px]"
            >
              {r.met ? "Met" : `${Math.round(r.progress * 100)}% recorded`}
            </StatusBadge>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function QuickActions() {
  const { can } = useAuth();
  const actions = [
    { to: "/app/inquiries", label: "New Inquiry", permission: "inquiries.create" },
    { to: "/app/calls", label: "Log Call", permission: "calls.create" },
    { to: "/app/appointments", label: "Book Appointment", permission: "appointments.create" },
    { to: "/app/followups", label: "Add Follow-up", permission: "followups.create" },
    { to: "/app/contacts", label: "Add Contact", permission: "contacts.create" },
  ].filter((a) => can(a.permission));
  if (actions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((a) => (
        <Button key={a.to} asChild variant="outline" size="sm">
          <Link to={a.to}>+ {a.label}</Link>
        </Button>
      ))}
    </div>
  );
}

function EmployeeProgressSection() {
  const { profile, role, can } = useAuth();
  const trainingAvailable = can("training.view") || can("training.manage");
  const progressQuery = useQuery({
    queryKey: ["dashboard-training-progress", profile?.id],
    enabled: !!profile?.id && trainingAvailable,
    queryFn: () => {
      if (!profile) throw new Error("Your employee profile is unavailable.");
      return listTrainingProgress(profile.id);
    },
  });

  if (!trainingAvailable || !profile) return null;

  const totalModules = MODULES.filter((module) => module.mandatory).length;
  const progress = progressQuery.data ?? [];
  const moduleProgress = MODULES.filter((module) => module.mandatory).map((module) => ({
    module,
    progress: progress.find((row) => row.training_modules?.module_number === module.moduleNumber),
  }));
  const completedModules = moduleProgress.filter((row) => row.progress?.status === "completed");
  const completed = completedModules.length;
  const inProgress = moduleProgress.filter((row) => row.progress?.status === "in_progress").length;
  const trainingPoints = completedModules.reduce((total, row) => {
    const assessment = row.progress!;
    return (
      total +
      row.module.pointsBase +
      (assessment.attempts === 1 ? row.module.pointsFirstAttemptBonus : 0) +
      ((assessment.score ?? 0) >= 95 ? row.module.pointsPerfectBonus : 0)
    );
  }, 0);
  const completedWithScores = completedModules.filter((row) => row.progress?.score != null);
  const completionPercent = totalModules
    ? Math.round((Math.min(completed, totalModules) / totalModules) * 100)
    : 0;
  const averageScore = completedWithScores.length
    ? Math.round(
        completedWithScores.reduce((total, row) => total + (row.progress?.score ?? 0), 0) /
          completedWithScores.length,
      )
    : null;

  return (
    <Panel
      title="My development progress"
      description="Career designation, training points and academy completion"
      actions={
        <Button asChild size="sm" variant="outline">
          <Link to="/app/training">Open Training Academy</Link>
        </Button>
      }
    >
      {progressQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading your training progress…</p>
      ) : progressQuery.isError ? (
        <p className="text-sm text-destructive">Unable to load your training progress.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              label="Current designation"
              value={role ? ROLE_LABEL[role] : "—"}
              tone="info"
            />
            <StatCard label="Training points" value={trainingPoints.toLocaleString()} tone="info" />
            <StatCard
              label="Modules completed"
              value={`${completed} / ${totalModules}`}
              tone={completed >= totalModules ? "success" : "info"}
            />
            <StatCard
              label="Average assessment"
              value={averageScore === null ? "—" : `${averageScore}%`}
              tone={averageScore !== null && averageScore >= 80 ? "success" : "default"}
            />
            <StatCard label="In progress" value={inProgress} tone="warning" />
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Academy completion</span>
              <span>{completionPercent}%</span>
            </div>
            <Progress value={completionPercent} aria-label="Academy completion" />
          </div>
          <p className="text-xs text-muted-foreground">
            Progress supports development and review; completing modules does not automatically
            change your designation.
          </p>
        </div>
      )}
    </Panel>
  );
}

/**
 * Per-user promotion targets: what it takes to reach the next career rank
 * (points + verified revenue thresholds from resolveRank, the 24-month
 * minimum in rank, mandatory training completion, and an approved engagement
 * form) and how far this user currently is toward each one. Numbers come from
 * the training_leaderboard view (the same source as the academy leaderboard).
 */
function NextRankTargetsSection() {
  const { profile, role, can } = useAuth();
  const trainingAvailable = can("training.view") || can("training.manage");

  const targetsQuery = useQuery({
    queryKey: ["dashboard-next-rank-targets", profile?.id],
    enabled: !!profile?.id && trainingAvailable,
    queryFn: async () => {
      if (!profile) throw new Error("Your employee profile is unavailable.");
      const [
        leaderboardRes,
        onboardingRes,
        formRes,
        modulesRes,
        lessonProgressRes,
        coursesRes,
        courseModulesRes,
        courseLessonsRes,
      ] = await Promise.all([
        newTables
          .from("training_leaderboard")
          .select(
            "user_id, total_points, revenue_generated, deals_closed, modules_complete, perfect_scores, leaderboard_score",
          )
          .eq("user_id", profile.id)
          .maybeSingle(),
        newTables
          .from("onboarding_status")
          .select("operational_access_granted_at, approved_at, created_at, suspended_at")
          .eq("user_id", profile.id)
          .maybeSingle(),
        newTables.from("engagement_forms").select("status").eq("user_id", profile.id).maybeSingle(),
        newTables
          .from("training_modules")
          .select("id", { count: "exact", head: true })
          .eq("is_mandatory", true)
          .eq("is_active", true),
        newTables
          .from("training_course_lesson_progress")
          .select("course_slug, lesson_key")
          .eq("user_id", profile.id),
        newTables.from("training_courses").select("id, slug, title, points_per_lesson"),
        newTables.from("training_course_modules").select("id, course_id"),
        newTables.from("training_course_lessons").select("module_id"),
      ]);
      if (leaderboardRes.error) throw leaderboardRes.error;
      const allCourses = (coursesRes.error ? [] : (coursesRes.data ?? [])) as {
        id: string;
        slug: string;
        points_per_lesson?: number | null;
      }[];
      const pointsBySlug = new Map(allCourses.map((c) => [c.slug, c.points_per_lesson ?? 10]));
      const progressRows = (lessonProgressRes.error ? [] : (lessonProgressRes.data ?? [])) as {
        course_slug: string;
      }[];
      const coursePointsEarned = progressRows.reduce(
        (sum, r) =>
          sum +
          (r.course_slug === "commercial-real-estate-terms"
            ? CRE_POINTS_PER_LESSON
            : (pointsBySlug.get(r.course_slug) ?? 10)),
        0,
      );
      const moduleToCourse = new Map(
        ((courseModulesRes.error ? [] : (courseModulesRes.data ?? [])) as { id: string; course_id: string }[]).map(
          (m) => [m.id, m.course_id],
        ),
      );
      const lessonsPerCourse = new Map<string, number>();
      for (const l of (courseLessonsRes.error ? [] : (courseLessonsRes.data ?? [])) as { module_id: string }[]) {
        const cid = moduleToCourse.get(l.module_id);
        if (cid) lessonsPerCourse.set(cid, (lessonsPerCourse.get(cid) ?? 0) + 1);
      }
      const coursePointsAvailable =
        CRE_TERMS.length * CRE_POINTS_PER_LESSON +
        allCourses.reduce(
          (sum, c) => sum + (lessonsPerCourse.get(c.id) ?? 0) * (c.points_per_lesson ?? 10),
          0,
        );
      return {
        leaderboard: (leaderboardRes.data ?? null) as {
          total_points: number;
          revenue_generated: number;
          deals_closed: number;
          modules_complete: number;
          perfect_scores: number;
          leaderboard_score: number;
        } | null,
        onboarding: (onboardingRes.data ?? null) as {
          operational_access_granted_at: string | null;
          approved_at: string | null;
          created_at: string | null;
          suspended_at: string | null;
        } | null,
        formStatus: ((formRes.data as { status: string } | null)?.status ?? null) as string | null,
        mandatoryModules:
          modulesRes.error || !modulesRes.count
            ? MODULES.filter((module) => module.mandatory).length
            : modulesRes.count,
        coursePointsEarned,
        coursePointsAvailable,
      };
    },
  });

  if (!trainingAvailable || !profile) return null;

  const data = targetsQuery.data;
  const points = data?.leaderboard?.total_points ?? 0;
  const revenue = Number(data?.leaderboard?.revenue_generated ?? 0);
  const dealsClosed = data?.leaderboard?.deals_closed ?? 0;
  const modulesComplete = data?.leaderboard?.modules_complete ?? 0;
  const mandatoryModules = data?.mandatoryModules ?? 0;
  const isManagingDirector = role === "managing_director";
  const rankProgress = resolveRank(points, revenue, role ?? undefined);
  const currentRank = rankProgress.rank;
  const nextRank = rankProgress.next;

  const tenureStart =
    data?.onboarding?.operational_access_granted_at ??
    data?.onboarding?.approved_at ??
    data?.onboarding?.created_at ??
    null;
  const monthsInRank = tenureStart
    ? Math.max(0, (Date.now() - new Date(tenureStart).getTime()) / (1000 * 60 * 60 * 24 * 30.44))
    : 0;
  const formVerified = data?.formStatus === "verified";
  const trainingProgress = mandatoryModules > 0 ? modulesComplete / mandatoryModules : 0;

  const tenureTarget = {
    label: "Minimum time in current rank",
    detail: tenureStart
      ? `${monthsInRank.toFixed(1)} of 24 months since access was granted`
      : "Starts once your operational access is granted",
    progress: Math.min(1, monthsInRank / 24),
    met: monthsInRank >= 24,
  };
  const trainingTarget = {
    label: "Complete all mandatory training modules",
    detail: `${modulesComplete} of ${mandatoryModules} modules completed (80%+ pass mark)`,
    progress: Math.min(1, trainingProgress),
    met: mandatoryModules > 0 && modulesComplete >= mandatoryModules,
  };
  const coursePointsEarned = data?.coursePointsEarned ?? 0;
  const coursePointsAvailable = data?.coursePointsAvailable ?? 0;
  const coursePointsDetail =
    coursePointsAvailable > 0
      ? ` — includes ${coursePointsEarned.toLocaleString()} pts from other Academy courses (${coursePointsAvailable.toLocaleString()} still available)`
      : "";
  const formTarget = {
    label: "Engagement form approved by management",
    detail: formVerified
      ? "Verified (Part K complete)"
      : data?.formStatus === "submitted"
        ? "Submitted — awaiting management verification; complete any missing details to speed approval"
        : "Submit your complete engagement & acceptance form",
    progress: formVerified ? 1 : data?.formStatus === "submitted" ? 0.5 : 0,
    met: formVerified,
  };

  const principal = LEADERBOARD_CONFIG.principalEligibility;
  const targets = isManagingDirector
    ? [trainingTarget, formTarget]
    : nextRank
    ? [
        {
          label: `Earn ${nextRank.pointsMin.toLocaleString()} training points`,
          detail: `${points.toLocaleString()} points earned${coursePointsDetail}`,
          progress: rankProgress.pointsProgress,
          met: points >= nextRank.pointsMin,
        },
        {
          label: `Generate ${formatKsh(nextRank.revenueMin)} verified revenue`,
          detail: `${formatKsh(revenue)} generated${
            rankProgress.revenueBlocked
              ? " — points target met, revenue is the blocker"
              : ""
          }`,
          progress: rankProgress.revenueProgress,
          met: revenue >= nextRank.revenueMin,
        },
        tenureTarget,
        trainingTarget,
        formTarget,
      ]
    : [
        {
          label: `Reach Principal eligibility — ${principal.points.toLocaleString()} points`,
          detail: `${points.toLocaleString()} points earned (Principal is an executive appointment)${coursePointsDetail}`,
          progress: Math.min(1, points / principal.points),
          met: points >= principal.points,
        },
        {
          label: `Reach Principal eligibility — ${formatKsh(principal.revenue)} verified revenue`,
          detail: `${formatKsh(revenue)} generated`,
          progress: Math.min(1, revenue / Math.max(1, principal.revenue)),
          met: revenue >= principal.revenue,
        },
        tenureTarget,
        trainingTarget,
        formTarget,
      ];

  const metCount = targets.filter((t) => t.met).length;

  return (
    <div data-tour="rank-targets">
    <Panel
      title={isManagingDirector ? "Your rank & training targets" : "Your targets to the next rank"}
      description={
        isManagingDirector
          ? `${currentRank.icon} ${currentRank.title} · Highest rank (Managing Director)`
          : nextRank
          ? `${currentRank.icon} ${currentRank.title} → ${nextRank.title}`
          : `${currentRank.icon} ${currentRank.title} → Principal, Capital & Investments (executive appointment)`
      }
      actions={
        <Button asChild size="sm" variant="outline">
          <Link to="/app/training">Open Training Academy</Link>
        </Button>
      }
    >
      {targetsQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading your rank targets…</p>
      ) : targetsQuery.isError ? (
        <p className="text-sm text-muted-foreground">
          Your rank targets are unavailable until leaderboard data is configured.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={isManagingDirector ? "Current career rank" : "Current rank"}
              value={
                isManagingDirector
                  ? `${currentRank.icon} ${currentRank.title}`
                  : `${currentRank.icon} Rank ${currentRank.rank}`
              }
              tone="info"
            />
            <StatCard label="Training points" value={points.toLocaleString()} tone="info" />
            <StatCard label="Verified revenue" value={formatKsh(revenue)} tone="success" />
            <StatCard label="Deals closed" value={dealsClosed} />
          </div>

          {data?.onboarding?.suspended_at ? (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-foreground">
              Your onboarding is currently suspended, so promotion progression is paused. Contact
              the Managing Director if you believe this is a mistake.
            </p>
          ) : null}

          <ul className="space-y-4">
            {targets.map((target) => (
              <li key={target.label} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">{target.label}</p>
                  <StatusBadge tone={target.met ? "success" : "neutral"}>
                    {target.met ? "Met" : "In progress"}
                  </StatusBadge>
                </div>
                <p className="text-xs text-muted-foreground">{target.detail}</p>
                <Progress value={Math.round(target.progress * 100)} aria-label={target.label} />
              </li>
            ))}
          </ul>

          <p className="text-xs text-muted-foreground">
            {metCount} of {targets.length} promotion requirements met. Per the Career &amp;
            Compensation Framework, promotion also requires a clean compliance record and
            management approval — points and revenue establish eligibility and never promote
            automatically.
            {rankProgress.revenueBlocked
              ? " Your points target is met; verified revenue is currently blocking the next rank."
              : ""}
          </p>
        </div>
      )}
    </Panel>
    </div>
  );
}

function ExecutiveOverview({
  activeInquiries,
  teamTasksOverdue,
}: {
  activeInquiries: number;
  teamTasksOverdue: number;
}) {
  const overviewQuery = useQuery({
    queryKey: ["dashboard-executive-overview"],
    queryFn: async () => {
      const [employees, deals, approvals] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("active", true),
        newTables
          .from("deals")
          .select("stage, company_revenue")
          .order("created_at", { ascending: false }),
        newTables
          .from("deal_attributions")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
      ]);

      const stageCounts = (deals.data ?? []).reduce(
        (stages: Record<string, number>, deal: { stage: string }) => {
          stages[deal.stage] = (stages[deal.stage] ?? 0) + 1;
          return stages;
        },
        {},
      );
      const feeTotals = (deals.data ?? []).reduce(
        (totals: Record<string, number>, deal: { stage: string; company_revenue: number }) => {
          totals[deal.stage] = (totals[deal.stage] ?? 0) + Number(deal.company_revenue);
          return totals;
        },
        {},
      );
      const pipeline = deals.error
        ? null
        : Object.keys(stageCounts).map((stage) => ({ stage, count: stageCounts[stage] ?? 0 }));
      const feeByStage = deals.error
        ? null
        : Object.keys(feeTotals).map((stage) => ({ stage, amount: feeTotals[stage] ?? 0 }));

      return {
        activeEmployees: employees.error ? null : employees.count ?? 0,
        pipeline,
        feeByStage,
        pendingAttributions: approvals.error ? null : approvals.count ?? 0,
      };
    },
  });
  const overview = overviewQuery.data;
  const activeDeals = overview?.pipeline
    ?.filter((row) => row.stage !== "completed")
    .reduce((total, row) => total + row.count, 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <StatCard label="Active inquiries" value={activeInquiries} tone="gold" />
        <StatCard
          label="Active deals"
          value={overviewQuery.isLoading ? "—" : activeDeals ?? "Unavailable"}
          hint={overview?.pipeline === null ? "Deal pipeline data is unavailable." : "Submitted, not yet completed"}
          tone={activeDeals ? "info" : "default"}
        />
        <StatCard
          label="Active employees"
          value={overviewQuery.isLoading ? "—" : overview?.activeEmployees ?? "Unavailable"}
          tone="info"
        />
        <StatCard
          label="Pending deal approvals"
          value={overviewQuery.isLoading ? "—" : overview?.pendingAttributions ?? "Unavailable"}
          hint="Deal attributions awaiting review"
          tone={overview?.pendingAttributions ? "warning" : "default"}
        />
        <StatCard
          label="Revenue collected"
          value="Not tracked"
          hint="No company collection ledger exists"
        />
        <StatCard
          label="Overdue tasks"
          value={teamTasksOverdue}
          hint="Open tasks past their due date"
          tone={teamTasksOverdue > 0 ? "destructive" : "success"}
        />
      </div>

      {overview?.pipeline ? (
        <Panel title="Deal pipeline" description="Submitted deal count by current stage">
          {overview.pipeline.length === 0 ? (
            <EmptyState message="No deals have been submitted." />
          ) : (
            <ul className="flex flex-wrap gap-2">
              {overview.pipeline.map(({ stage, count }) => (
                <li
                  key={stage}
                  className="flex min-w-32 items-center justify-between gap-4 border-l-2 border-primary/40 bg-muted/40 px-3 py-2"
                >
                  <span className="text-xs capitalize text-muted-foreground">{stage.replace(/_/g, " ")}</span>
                  <span className="font-mono text-sm font-semibold">{count}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : overviewQuery.isError || overview ? (
        <Panel title="Deal pipeline">
          <p className="text-sm text-muted-foreground">
            Pipeline data is unavailable. The deal data source may not be configured.
          </p>
        </Panel>
      ) : null}
      <Panel
        title="Recorded Murivest fees by deal stage"
        description="Agreed company fees from submitted deals; these are not confirmed collections."
      >
        {overview?.feeByStage?.length ? (
          <div
            className="h-64 w-full"
            role="img"
            aria-label="Recorded Murivest company fees grouped by deal stage"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview.feeByStage} margin={{ top: 8, right: 12, bottom: 4, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="stage" tickFormatter={(stage: string) => stage.replace(/_/g, " ")} />
                <YAxis
                  tickFormatter={(amount: number) =>
                    `KSh ${new Intl.NumberFormat("en", {
                      notation: "compact",
                      maximumFractionDigits: 1,
                    }).format(amount)}`
                  }
                  width={72}
                />
                <Tooltip formatter={(amount) => [formatKsh(Number(amount)), "Recorded fee"]} />
                <Bar dataKey="amount" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : overview?.feeByStage ? (
          <EmptyState message="No deal fees have been recorded." />
        ) : (
          <EmptyState
            message="Recorded deal fees are unavailable."
            hint="The deal data source may not be configured."
          />
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Cash collections are not tracked in the current data model; deal fees and employee payouts
          are not presented as collected company revenue.
        </p>
      </Panel>
    </div>
  );
}

function TeamPerformanceSection({ canOpenAcademy }: { canOpenAcademy: boolean }) {
  const performanceQuery = useQuery({
    queryKey: ["dashboard-team-performance"],
    queryFn: async () => {
    const { data, error } = await newTables
        .from("training_leaderboard")
      .select("user_id, role, full_name, total_points, modules_complete")
      .order("full_name", { ascending: true });
      if (error) throw error;
      return data as Array<{
        user_id: string;
      role: string;
        full_name: string;
        total_points: number;
        modules_complete: number;
      }>;
    },
  });
  const performance = (performanceQuery.data ?? [])
    .filter(
    (employee) =>
      !["", "managing_director", "secretariat", "operations_administrator", "applicant"].includes(
        employee.role,
      ),
    )
    .slice(0, 5);

  return (
    <Panel
    title="Employee performance overview"
    description="Analyst training progress; executive appointments are reported separately."
      actions={canOpenAcademy ? (
        <Button asChild size="sm" variant="ghost">
          <Link to="/app/training">Open academy</Link>
        </Button>
      ) : undefined}
    >
      {performanceQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading team performance…</p>
      ) : performanceQuery.isError ? (
        <p className="text-sm text-muted-foreground">
          Team performance is unavailable until leaderboard data is configured.
        </p>
      ) : performance.length === 0 ? (
        <EmptyState message="No training performance has been recorded yet." />
      ) : (
        <ul className="divide-y divide-border">
          {performance.map((employee, index) => (
            <li key={employee.user_id} className="flex items-center justify-between gap-3 py-2">
              <span className="w-5 shrink-0 text-center font-mono text-xs text-muted-foreground">
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{employee.full_name || "Employee"}</p>
                <p className="text-xs text-muted-foreground">
                  {employee.modules_complete} modules completed
                </p>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {employee.total_points.toLocaleString()} training points
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function DashboardPage() {
  const { role, profile, can } = useAuth();
  const isMD = role === "managing_director";
  const { data, isLoading, error } = useDashboardData(isMD);

  if (isLoading) return <LoadingState label="Loading dashboard…" />;
  if (error || !data)
    return <EmptyState message="Unable to load the dashboard." hint="Please refresh the page." />;

  const c = data.counts;
  const isadvisor = role === "capital_advisor";

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Good day, ${profile?.full_name?.split(" ")[0] || "colleague"}`}
        description={`${role ? ROLE_LABEL[role] : ""} — ${
          isMD
            ? "Executive overview of active operations and team progress."
            : isadvisor
              ? "Property quality control and capital advisory workload."
              : "Your current workload and priorities."
        }`}
        actions={<QuickActions />}
      />

      {isMD ? (
        <>
          <ExecutiveOverview
            activeInquiries={c.activeInquiries}
            teamTasksOverdue={c.teamTasksOverdue}
          />
          {(can("training.view") || can("training.manage")) ? (
            <TeamPerformanceSection canOpenAcademy={can("training.view")} />
          ) : null}
        </>
      ) : isadvisor ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Requiring review" value={c.propertiesReview} tone="gold" />
          <StatCard label="Needs correction" value={c.propertiesNeedsCorrection} tone="warning" />
          <StatCard label="Awaiting information" value={c.propertiesAwaitingInfo} />
          <StatCard label="Verified" value={c.propertiesVerified} tone="success" />
          <StatCard label="Published" value={c.propertiesPublished} tone="success" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="My open tasks" value={c.myTasksTotal} tone="info" />
          <StatCard
            label="Overdue tasks"
            value={c.myTasksOverdue}
            tone={c.myTasksOverdue > 0 ? "destructive" : "success"}
          />
          <StatCard label="Calls today" value={c.callsToday} hint={`${c.missedCallsToday} missed`} />
          <StatCard label="Appointments today" value={c.appointmentsToday} hint={`${c.upcomingAppointments} upcoming`} />
          <StatCard
            label="Overdue follow-ups"
            value={c.followupsOverdue}
            tone={c.followupsOverdue > 0 ? "destructive" : "success"}
            hint={`${c.followupsDue} due today`}
          />
        </div>
      )}

      <EmployeeProgressSection />

      <NextRankTargetsSection />

      <StaffTargetsSection />

      <div className="grid gap-4 xl:grid-cols-2">
        {can("appointments.view") ? <Panel title="Today's appointments" description="Scheduled for today">
          {data.todaysAppointments.length === 0 ? (
            <EmptyState message="No appointments scheduled for today." />
          ) : (
            <ul className="divide-y divide-border">
              {data.todaysAppointments.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div>
                    <p className="text-sm font-medium">{a.client_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatTime(a.scheduled_at)} · {a.purpose || "Purpose not recorded"}
                    </p>
                  </div>
                  <StatusBadge tone={statusTone(a.status)}>
                    {a.status.replace(/_/g, " ")}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </Panel> : null}

        {can("followups.view") ? <Panel title="Follow-ups requiring attention" description="Due today or overdue">
          {data.overdue.length === 0 ? (
            <EmptyState message="No overdue follow-ups." />
          ) : (
            <ul className="divide-y divide-border">
              {data.overdue.map((f) => (
                <li key={f.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div>
                    <p className="text-sm font-medium">{f.client_name}</p>
                    <p className="text-xs text-muted-foreground">{f.pending_action}</p>
                  </div>
                  <StatusBadge tone={f.due_date < todayISO() ? "danger" : "warning"}>
                    {f.due_date}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </Panel> : null}

        {can("tasks.view") ? <Panel
          title="My Tasks"
          description="Tasks assigned to you"
          actions={
            <Button asChild size="sm" variant="ghost">
              <Link to="/app/tasks">Open tasks</Link>
            </Button>
          }
        >
          {data.myTasks.length === 0 ? (
            <EmptyState message="No tasks assigned to you." />
          ) : (
            <ul className="divide-y divide-border">
              {data.myTasks.map((t) => {
                const isOverdue = t.due_date && t.due_date < todayISO();
                const isDueToday = t.due_date === todayISO();
                return (
                  <li key={t.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div>
                      <Link
                        to="/app/tasks/$taskId"
                        params={{ taskId: t.id }}
                        className="text-sm font-medium underline-offset-4 hover:underline"
                      >
                        {t.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {t.related_client ? `${t.related_client} · ` : ""}
                        {TASK_STATUS[t.status as TaskStatus]}
                        {t.priority !== "normal" && ` · ${PRIORITY[t.priority]}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {t.due_date && (
                        <StatusBadge tone={isOverdue ? "danger" : isDueToday ? "warning" : "neutral"} className="text-[10px]">
                          {formatDate(t.due_date)}
                        </StatusBadge>
                      )}
                      <StatusBadge tone={statusTone(t.status)} className="text-[10px]">
                        {TASK_STATUS[t.status as TaskStatus]}
                      </StatusBadge>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel> : null}

        {can("properties.review") || isMD ? (
          <Panel
            title="Property review queue"
            description="Drafts and properties awaiting verification"
            actions={
              <Button asChild size="sm" variant="ghost">
                <Link to="/app/properties" search={propertySearch("internal")}>Open properties</Link>
              </Button>
            }
          >
            {data.reviewQueue.length === 0 ? (
              <EmptyState message="No properties require review." />
            ) : (
              <ul className="divide-y divide-border">
                {data.reviewQueue.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div>
                      <Link
                        to="/app/properties/$propertyId"
                        params={{ propertyId: p.id }}
                        className="text-sm font-medium underline-offset-4 hover:underline"
                      >
                        {p.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">{p.location || "—"}</p>
                    </div>
                    <StatusBadge tone={statusTone(p.status)}>
                      {PROPERTY_STATUS[p.status]}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}

        {can("inquiries.view") ? <Panel title="Recent inquiries">
          {data.recentInquiries.length === 0 ? (
            <EmptyState message="No new inquiries." />
          ) : (
            <ul className="divide-y divide-border">
              {data.recentInquiries.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <Link
                      to="/app/inquiries/$inquiryId"
                      params={{ inquiryId: i.id }}
                      className="text-sm font-medium underline-offset-4 hover:underline"
                    >
                      {i.prospect_name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {INQUIRY_SOURCE[i.source]} · {formatDateTime(i.received_at)}
                    </p>
                  </div>
                  <StatusBadge tone={statusTone(i.status)}>
                    {INQUIRY_STATUS[i.status]}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </Panel> : null}

        {can("audit.view") ? (
          <Panel title="Recent activity" className="lg:col-span-2">
            {data.activity.length === 0 ? (
              <EmptyState message="No recorded activity yet." />
            ) : (
              <ol className="relative space-y-3 border-l border-border pl-4">
                {data.activity.map((a) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-gold" />
                    <p className="text-sm text-foreground">
                      {a.action}
                      {a.record_label ? ` — ${a.record_label}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {a.module} · {formatDateTime(a.created_at)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
