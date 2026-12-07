// src/app/training.tsx (route: /_authenticated/app/training)
// Murivest Training Academy · index
//
// Sections: progress (points AND verified revenue), rank advancement, firm
// leaderboard, module grid, admin tools (manage training + deal attribution).
//
// Rank model (from the career framework):
//   • Points come from verified work — modules, publishing, sourcing, deals.
//   • Verified revenue generated for Murivest ALSO counts: it adds points to
//     the leaderboard score (KSh 10,000 = 1 point) and is REQUIRED to move up
//     the ranks — a points threshold alone never promotes.
//   • Principal, Capital & Investments is an executive appointment.

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  BookOpenCheck,
  Clock,
  FileDown,
  PlayCircle,
  Trophy,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/constants";
import { listTrainingModules, listTrainingProgress, newTables } from "@/lib/queries";
import { friendlyError } from "@/lib/format";
import {
  CAREER_RANKS,
  LEADERBOARD_CONFIG,
  resolveRank,
  WELCOME_VIDEO,
  type RankProgress,
} from "@/lib/trainingAcademy";
import { formatKsh } from "@/lib/commission";
import { useLeaderboard } from "@/lib/leaderboard";
import {
  EmptyState,
  PageHeader,
  Panel,
  StatCard,
  StatusBadge,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LeaderboardPanel, type LeaderboardRow } from "../../components/training/LeaderBoard";
import { RevenueAdmin } from "../../components/training/RevenueAdmin";
import { MODULES } from "@/lib/trainingAcademy";

export const Route = createFileRoute("/_authenticated/app/training")({
  component: TrainingRoute,
});

const lessonKey = (mod: string, lesson: string) => `mv-lesson-${mod}-${lesson}`;
const NON_ANALYST_ROLES = new Set([
  "",
  "managing_director",
  "secretariat",
  "operations_administrator",
  "applicant",
]);

function lessonsDone(modCode: string, lessonIds: string[]): number {
  if (typeof window === "undefined") return 0;
  return lessonIds.filter((id) => localStorage.getItem(lessonKey(modCode, id)) === "1").length;
}

/** Child routes (/app/training/$moduleId) render through the Outlet. */
function TrainingRoute() {
  const location = useLocation();
  if (location.pathname !== "/app/training") {
    return <Outlet />;
  }
  return <TrainingPage />;
}

// ── RANK ADVANCEMENT PANEL ────────────────────────────────────────
function RankProgressCard({ progress, points, revenue }: { progress: RankProgress; points: number; revenue: number }) {
  const { rank, next } = progress;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 font-medium">
          <span aria-hidden>{rank.icon}</span> {rank.title}
        </span>
        <span className="text-xs text-muted-foreground">
          Employment basis: {rank.employmentBasis}
        </span>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Client-facing fees depend on the revenue source and agreed deal terms, not career rank.
        Employee commission is allocated from the fee Murivest receives based on recorded
        contributions (origination, conversion, closing and other approved roles).
      </p>

      {next ? (
        <div className="space-y-3">
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {progress.pointsToNext.toLocaleString()} points to {next.icon} {next.title}
              </span>
              <span className="font-mono">
                {points.toLocaleString()} / {next.pointsMin.toLocaleString()}
              </span>
            </div>
            <Progress value={Math.round(progress.pointsProgress * 100)} className="h-2" />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {formatKsh(progress.revenueToNext)} verified revenue to {next.icon} {next.title}
              </span>
              <span className="font-mono">
                {formatKsh(revenue)} / {formatKsh(next.revenueMin)}
              </span>
            </div>
            <Progress value={Math.round(progress.revenueProgress * 100)} className="h-2" />
          </div>
          {progress.revenueBlocked && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
              You have met the points threshold for {next.title}, but points alone never promote.
              Generate <strong>{formatKsh(progress.revenueToNext)}</strong> more verified company
              revenue (KSh {LEADERBOARD_CONFIG.revenuePerPoint.toLocaleString()} = 1 leaderboard
              point) to move up.
            </p>
          )}
        </div>
      ) : progress.principalEligible ? (
        <p className="rounded-md border border-yellow-300 bg-yellow-50 px-3 py-2 text-xs text-yellow-900 dark:border-yellow-700/50 dark:bg-yellow-950/30 dark:text-yellow-200">
          You meet the thresholds for Principal, Capital &amp; Investments — an executive
          appointment made by the firm&apos;s authorised leadership, not an automatic promotion.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Senior Capital Manager is the highest rank reached through points and revenue. Principal,
          Capital &amp; Investments is an executive appointment.
        </p>
      )}
    </div>
  );
}

// ── WELCOME VIDEO POPUP ───────────────────────────────────────────
const WELCOME_VIDEO_KEY = "https://youtu.be/ro9mQPewDAM?si=_mBhQj0SHMGqot-c";

/** True for YouTube/Vimeo links that must be shown in an iframe, not a <video>. */
function isEmbedUrl(url: string): boolean {
  return /(?:youtube\.com\/embed\/|youtu\.be\/|vimeo\.com\/)/i.test(url);
}

function WelcomeVideoDialog() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!WELCOME_VIDEO.url) return;
    try {
      if (!localStorage.getItem(WELCOME_VIDEO_KEY)) setOpen(true);
    } catch {
      setOpen(true);
    }
  }, []);

  const close = () => {
    try {
      localStorage.setItem(WELCOME_VIDEO_KEY, "1");
    } catch {
      /* ignore storage errors */
    }
    setOpen(false);
  };

  if (!WELCOME_VIDEO.url) return null;

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{WELCOME_VIDEO.title}</DialogTitle>
          <DialogDescription>{WELCOME_VIDEO.description}</DialogDescription>
        </DialogHeader>
        <div className="overflow-hidden rounded-lg border border-border bg-black">
          {isEmbedUrl(WELCOME_VIDEO.url) ? (
            <iframe
              src={WELCOME_VIDEO.url}
              title={WELCOME_VIDEO.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="aspect-video w-full"
            />
          ) : (
            <video src={WELCOME_VIDEO.url} controls autoPlay className="aspect-video w-full" />
          )}
        </div>
        <DialogFooter>
          <Button onClick={close}>Start learning</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── MAIN COMPONENT ────────────────────────────────────────────────
function TrainingPage() {
  const { role, can } = useAuth();
  const queryClient = useQueryClient();
  const location = useLocation();

  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: async () => (await supabase.auth.getUser()).data.user,
  });
  const currentUserId = meQuery.data?.id;

  const { data: dbModules } = useQuery({
    queryKey: ["training-modules"],
    queryFn: listTrainingModules,
  });

  const { data: dbProgress } = useQuery({
    queryKey: ["training-progress"],
    queryFn: async () => listTrainingProgress(currentUserId!),
    enabled: !!currentUserId,
  });

  const leaderboard = useLeaderboard();

  const retake = useMutation({
    mutationFn: async ({ moduleNumber }: { moduleNumber: number }) => {
      const dbRow = (dbModules ?? []).find((m) => m.module_number === moduleNumber);
      if (dbRow) {
        const { error } = await newTables
          .from("training_progress")
          .update({ status: "not_started", score: null, attempts: 0, completed_at: null })
          .eq("module_id", dbRow.id)
          .eq("user_id", currentUserId!);
        if (error) throw error;
      } else {
        localStorage.removeItem(`mv-assessment-${moduleNumber}`);
      }
    },
    onSuccess: () => {
      toast.success("Module reset. You can retake it.");
      queryClient.invalidateQueries({ queryKey: ["training-progress"] });
      queryClient.invalidateQueries({ queryKey: ["training-leaderboard"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to reset module.")),
  });

  const rows = MODULES.map((mod) => {
    const dbRow = (dbModules ?? []).find((m) => m.module_number === mod.moduleNumber);
    const p = dbRow ? (dbProgress ?? []).find((x) => x.module_id === dbRow.id) : null;
    const lessonIds = mod.lessons.map((l) => l.id);
    const doneCount = lessonsDone(mod.code, lessonIds);
    return {
      mod,
      dbRow,
      status: p?.status ?? "not_started",
      score: p?.score ?? null,
      attempts: p?.attempts ?? 0,
      lessonsDone: doneCount,
      lessonsTotal: lessonIds.length,
    };
  });

  const mandatory = rows.filter((r) => r.mod.mandatory);
  const completed = mandatory.filter((r) => r.status === "completed").length;
  const inProgress = rows.filter((r) => r.status === "in_progress").length;
  const allMandatoryComplete = mandatory.length > 0 && completed === mandatory.length;

  // Derived from the leaderboard view
  const myRow = (leaderboard.data ?? []).find((r: LeaderboardRow) => r.user_id === currentUserId);
  const myPoints = myRow?.total_points ?? 0;
  const myRevenue = myRow?.revenue_generated ?? 0;
  const isExecutive = role === "managing_director";
  const hasCareerRank = !!role && !NON_ANALYST_ROLES.has(role);
  const myRankProgress = hasCareerRank
    ? resolveRank(myPoints, myRevenue, role ?? undefined)
    : null;

  return (
    <div className="space-y-6">
      <WelcomeVideoDialog />
      <PageHeader
        title="Murivest Training Academy"
        description={
          role === "junior_capital_advisor" || role === "applicant"
            ? "Complete all 12 mandatory modules to unlock full operational access. Earn points and verified revenue to progress through the five analyst career ranks."
            : "Monitor analyst progress, completion rates, revenue attribution and career rankings. Executive appointments are separate."
        }
        actions={
          typeof can === "function" && can("training.manage") ? (
            <Button asChild size="sm" variant="outline">
              <Link to="/app/admin/training">Manage training</Link>
            </Button>
          ) : null
        }
      />

      {/* ── PROGRESS ──────────────────────────────────────────── */}
      <Panel title="Your progress">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Modules" value={MODULES.length} />
          <StatCard
            label="Mandatory complete"
            value={`${completed} / ${mandatory.length}`}
            tone={allMandatoryComplete ? "success" : "warning"}
          />
          <StatCard
            label="In progress"
            value={inProgress}
            tone="info"
          />
          <StatCard
            label="Verified revenue"
            value={formatKsh(myRevenue)}
            tone="success"
          />
        </div>
      </Panel>

      {/* ── RANK & LEADERBOARD SCORE ──────────────────────────── */}
      <Panel
        title={isExecutive ? "Executive appointment" : "Rank advancement"}
        description={
          isExecutive
            ? "Executive appointments are separate from analyst career rankings."
            : "Points open the review · verified revenue moves analysts up the career ranks"
        }
      >
        <div className={`mb-4 grid gap-4 ${isExecutive ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
          <StatCard label="Your points" value={myPoints.toLocaleString()} tone="info" />
          {!isExecutive && (
            <StatCard
              label="Leaderboard score"
              value={(myRow?.leaderboard_score ?? myPoints).toLocaleString()}
              tone="info"
            />
          )}
          <StatCard
            label={hasCareerRank ? "Current career rank" : isExecutive ? "Appointment" : "Role"}
            value={
              myRankProgress
                ? `${myRankProgress.rank.icon} ${myRankProgress.rank.title}`
                : role
                  ? ROLE_LABEL[role]
                  : "—"
            }
            tone="success"
          />
        </div>
        {myRankProgress ? (
          <RankProgressCard progress={myRankProgress} points={myPoints} revenue={myRevenue} />
        ) : (
          <p className="text-xs text-muted-foreground">
            Training and verified contributions remain visible for development, but do not determine
            an executive appointment.
          </p>
        )}
      </Panel>

      {/* ── LEADERBOARD ───────────────────────────────────────── */}
      <Panel
        title="Firm leaderboard"
        description={`Analyst career rankings by verified score · Executive appointments shown separately · Refreshes every 60 seconds · ${CAREER_RANKS.length} career ranks`}
      >
        <LeaderboardPanel
          rows={(leaderboard.data ?? []) as LeaderboardRow[]}
          {...(currentUserId !== undefined ? { currentUserId } : {})}
          loading={leaderboard.isLoading}
        />
        {leaderboard.isError && (
          <p className="mt-3 text-xs text-muted-foreground">
            Leaderboard view unavailable — run the training leaderboard migration
            (20261204000003_create_training_leaderboard.sql) to enable it.
          </p>
        )}
      </Panel>

      {/* ── MODULE GRID ───────────────────────────────────────── */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ mod, dbRow, status, score, attempts, lessonsDone: done, lessonsTotal }) => {
          const isDone = status === "completed";
          const inProgressRow = status === "in_progress";
          const lessonPct = lessonsTotal ? Math.round((done / lessonsTotal) * 100) : 0;
          return (
            <Panel key={mod.code} title={`Module ${mod.moduleNumber}`} className="group flex flex-col">
              <div className="mb-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={isDone ? "success" : inProgressRow ? "info" : "neutral"}>
                    {isDone ? "Completed" : inProgressRow ? "In progress" : "Not started"}
                  </StatusBadge>
                  {mod.mandatory && <StatusBadge tone="warning">Mandatory</StatusBadge>}
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {mod.pointsBase} pts
                  </span>
                  {isDone && (
                    <span className="text-[10px] text-muted-foreground" title={mod.completionBadge}>
                      {mod.completionBadge}
                    </span>
                  )}
                </div>
                <h3 className="font-semibold leading-snug">{mod.title}</h3>
                <p className="line-clamp-2 text-xs text-muted-foreground">{mod.subtitle}</p>
              </div>

              <div className="mb-3 space-y-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" /> {mod.duration}
                </div>
                <div className="flex items-center gap-1.5">
                  <BookOpenCheck className="h-3.5 w-3.5" /> {mod.lessons.length} lessons
                  {done > 0 && ` · ${done}/${lessonsTotal} done`}
                </div>
                <div className="flex items-center gap-1.5">
                  <FileDown className="h-3.5 w-3.5" /> {mod.resources.length} documents
                </div>
              </div>

              <div className="mb-3">
                <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
                  <span>Progress</span>
                  <span>{lessonPct}%</span>
                </div>
                <Progress value={lessonPct} className="h-1.5" />
              </div>

              {score != null && (
                <p className="mb-3 font-mono text-xs text-muted-foreground">Score: {score}%</p>
              )}
              {attempts > 0 && !isDone && (
                <p className="mb-3 text-xs text-muted-foreground">
                  Attempts: {attempts} / {mod.maxAttempts}
                </p>
              )}

              <div className="mt-auto flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link
                    to="/app/training/$moduleId"
                    params={{ moduleId: mod.code }}
                    onClick={() => {
                      if (!isDone && !inProgressRow && dbRow && currentUserId) {
                        void newTables
                          .from("training_progress")
                          .upsert(
                            {
                              user_id: currentUserId,
                              module_id: dbRow.id,
                              status: "in_progress",
                            },
                            { onConflict: "user_id, module_id" },
                          )
                          .then(() =>
                            queryClient.invalidateQueries({ queryKey: ["training-progress"] }),
                          );
                      }
                    }}
                  >
                    <PlayCircle className="mr-1 h-4 w-4" />
                    {isDone ? "Review" : "Start module"}
                  </Link>
                </Button>
                {isDone && typeof can === "function" && can("training.manage") && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => retake.mutate({ moduleNumber: mod.moduleNumber })}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </Panel>
          );
        })}
      </div>

      {/* ── ADMIN: REVENUE & ATTRIBUTION ──────────────────────── */}
      {typeof can === "function" && can("training.manage") && (
        <Panel
          title="Revenue & commission attribution"
          description="Log deals and allocate employee shares from Murivest's revenue. Submitted attributions are verified from the Deal verification page."
          actions={
            <Button asChild size="sm" variant="outline">
              <Link to="/app/admin/training">Review submitted deals</Link>
            </Button>
          }
        >
          <RevenueAdmin />
        </Panel>
      )}

      {/* ── COMPLETION ────────────────────────────────────────── */}
      {allMandatoryComplete && role === "junior_capital_advisor" && (
        <Panel title="Training complete" className="border-success">
          <p className="flex items-center gap-2 text-sm text-success">
            <Trophy className="h-4 w-4" />
            All mandatory training modules are complete. Operational access will be activated by an
            administrator.
          </p>
        </Panel>
      )}

      {leaderboard.isError && !leaderboard.data && (
        <EmptyState message="Leaderboard data will appear once the migration has run and the first module or deal is recorded." />
      )}
    </div>
  );
}