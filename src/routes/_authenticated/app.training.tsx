// src/app/training.tsx (route: /_authenticated/app/training)
// Murivest Training Academy · index
//
// Sections: progress (points AND verified revenue), rank advancement, firm
// leaderboard, module grid. Deal logging & commission attribution live in
// Finance & Commissions → Revenue & attribution.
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
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Building2,
  Clock,
  FileDown,
  GraduationCap,
  PlayCircle,
  Plus,
  Trophy,
} from "lucide-react";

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
  Field,
  PageHeader,
  Panel,
  StatCard,
  StatusBadge,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { MODULES } from "@/lib/trainingAcademy";
import { CRE_POINTS_PER_LESSON, CRE_TERMS } from "@/lib/creTerms";
import { youtubeEmbedUrl } from "@/lib/video";
import { CourseThumbnail } from "@/components/app/CourseThumbnail";

export const Route = createFileRoute("/_authenticated/app/training")({
  component: TrainingRoute,
});

const lessonKey = (userId: string | null | undefined, mod: string, lesson: string) =>
  `mv-lesson:${userId ?? "anonymous"}:${mod}:${lesson}`;
const NON_ANALYST_ROLES = new Set([
  "",
  "secretariat",
  "operations_administrator",
  "applicant",
]);

function lessonsDone(
  userId: string | null | undefined,
  modCode: string,
  lessonIds: string[],
): number {
  if (typeof window === "undefined" || !userId) return 0;
  return lessonIds.filter((id) => localStorage.getItem(lessonKey(userId, modCode, id)) === "1")
    .length;
}



/** Child routes (/app/training/$moduleId) render through the Outlet. */
function TrainingRoute() {
  const location = useLocation();
  if (location.pathname !== "/app/training") {
    return <Outlet />;
  }
  return <TrainingDashboardPage />;
}

// ── RANK ADVANCEMENT PANEL ────────────────────────────────────────
function RankProgressCard({
  progress,
  points,
  revenue,
  assignedHighestRank = false,
}: {
  progress: RankProgress;
  points: number;
  revenue: number;
  assignedHighestRank?: boolean;
}) {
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
      ) : assignedHighestRank ? (
        <p className="rounded-md border border-success/40 bg-success/5 px-3 py-2 text-xs text-success">
          Managing Director — assigned the highest rank, Principal, Capital &amp; Investments.
        </p>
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
  const welcomeEmbed = youtubeEmbedUrl(WELCOME_VIDEO.url) ?? (isEmbedUrl(WELCOME_VIDEO.url) ? WELCOME_VIDEO.url : null);

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{WELCOME_VIDEO.title}</DialogTitle>
          <DialogDescription>{WELCOME_VIDEO.description}</DialogDescription>
        </DialogHeader>
        <div className="overflow-hidden rounded-lg border border-border bg-black">
          {welcomeEmbed ? (
            <iframe
              src={welcomeEmbed}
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

// ── TRAINING DASHBOARD (index: metrics + course cards) ──────────
// The dashboard keeps the academy metrics (progress, rank advancement,
// leaderboard). The actual course content lives on the course pages:
// modules only appear on /app/training/academy, CRE terms on
// /app/training/commercial-real-estate-terms, and administrator-created
// courses on /app/training/course/$slug.
function TrainingDashboardPage() {
  const { role, profile, can, session } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = can("training.admin");
  const currentUserId = session?.user.id ?? profile?.id;

  const { data: dbModules } = useQuery({
    queryKey: ["training-modules"],
    queryFn: listTrainingModules,
  });

  const { data: dbProgress } = useQuery({
    queryKey: ["training-progress", currentUserId],
    queryFn: async () => listTrainingProgress(currentUserId),
    enabled: !!currentUserId,
  });

  const leaderboard = useLeaderboard();

  const coursesQ = useQuery({
    queryKey: ["training-courses"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_courses")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const courseModulesQ = useQuery({
    queryKey: ["training-course-modules"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_modules")
        .select("course_id");
      if (error) throw error;
      return (data ?? []) as { course_id: string }[];
    },
  });

  const myLessonProgressQ = useQuery({
    queryKey: ["course-lesson-progress", currentUserId],
    enabled: !!currentUserId,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_lesson_progress")
        .select("course_slug, lesson_key")
        .eq("user_id", currentUserId!);
      if (error) throw error;
      return (data ?? []) as { course_slug: string; lesson_key: string }[];
    },
  });

  const allCourseModulesQ = useQuery({
    queryKey: ["training-course-modules-all"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_modules")
        .select("id, course_id");
      if (error) throw error;
      return (data ?? []) as { id: string; course_id: string }[];
    },
  });

  const allCourseLessonsQ = useQuery({
    queryKey: ["training-course-lessons-all"],
    queryFn: async () => {
      const { data, error } = await newTables.from("training_course_lessons").select("module_id");
      if (error) throw error;
      return (data ?? []) as { module_id: string }[];
    },
  });

  const [addOpen, setAddOpen] = useState(false);
  const [courseTitle, setCourseTitle] = useState("");
  const [courseCategory, setCourseCategory] = useState("");
  const [courseDescription, setCourseDescription] = useState("");
  const [coursePoints, setCoursePoints] = useState("10");
  const [courseImageUrl, setCourseImageUrl] = useState("");

  const createCourse = useMutation({
    mutationFn: async () => {
      if (!profile) throw new Error("Not signed in.");
      const title = courseTitle.trim();
      if (!title) throw new Error("Enter a course title.");
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      if (!slug) throw new Error("The course title must contain letters or numbers.");
      const pointsValue = Number(coursePoints);
      const { error } = await newTables.from("training_courses").insert({
        slug,
        title,
        description: courseDescription.trim(),
        category: courseCategory.trim() || "General",
        points_per_lesson:
          Number.isFinite(pointsValue) && pointsValue >= 0 ? Math.round(pointsValue) : 10,
        image_url: courseImageUrl.trim() || null,
        created_by: profile.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Course created — open it to add modules and lessons.");
      setAddOpen(false);
      setCourseTitle("");
      setCourseCategory("");
      setCourseDescription("");
      setCoursePoints("10");
      setCourseImageUrl("");
      queryClient.invalidateQueries({ queryKey: ["training-courses"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to create the course.")),
  });

  const rows = MODULES.map((mod) => {
    const dbRow = (dbModules ?? []).find((m) => m.module_number === mod.moduleNumber);
    const p = dbRow ? (dbProgress ?? []).find((x) => x.module_id === dbRow.id) : null;
    return { mod, status: p?.status ?? "not_started" };
  });
  const mandatory = rows.filter((r) => r.mod.mandatory);
  const completed = mandatory.filter((r) => r.status === "completed").length;
  const inProgress = rows.filter((r) => r.status === "in_progress").length;
  const allMandatoryComplete = mandatory.length > 0 && completed === mandatory.length;
  const totalLessons = MODULES.reduce((sum, m) => sum + m.lessons.length, 0);
  const mandatoryPct = mandatory.length
    ? Math.round((completed / mandatory.length) * 100)
    : 0;

  const myRow = (leaderboard.data ?? []).find((r: LeaderboardRow) => r.user_id === currentUserId);
  const myPoints = myRow?.total_points ?? 0;
  const myRevenue = myRow?.revenue_generated ?? 0;
  const isExecutive = role === "managing_director";
  const hasCareerRank = !!role && (!NON_ANALYST_ROLES.has(role) || isExecutive);
  const myRankProgress = hasCareerRank
    ? resolveRank(myPoints, myRevenue, role ?? undefined)
    : null;

  const creCategories = Array.from(new Set(CRE_TERMS.map((t) => t.category)));
  const moduleCountFor = (courseId: string) =>
    (courseModulesQ.data ?? []).filter((m) => m.course_id === courseId).length;
  const dbCourses = (coursesQ.data ?? []) as {
    id: string;
    slug: string;
    title: string;
    description: string | null;
    category: string | null;
    points_per_lesson?: number;
    image_url?: string | null;
  }[];

  // Advanced-course progress (CRE Terms + administrator-created courses).
  // Completed lessons already feed total_points via the leaderboard view
  // (migration 20261212000009), so these figures mirror the points/rank math.
  const myLessonProgress = myLessonProgressQ.data ?? [];
  const creDone = myLessonProgress.filter((r) => r.course_slug === "commercial-real-estate-terms").length;
  const pointsBySlug = new Map(dbCourses.map((c) => [c.slug, c.points_per_lesson ?? 10]));
  const advancedPoints = myLessonProgress.reduce(
    (sum, r) =>
      sum +
      (r.course_slug === "commercial-real-estate-terms"
        ? CRE_POINTS_PER_LESSON
        : (pointsBySlug.get(r.course_slug) ?? 10)),
    0,
  );
  const advancedTotal = CRE_TERMS.length + (allCourseLessonsQ.data ?? []).length;
  const crePct = CRE_TERMS.length ? Math.round((creDone / CRE_TERMS.length) * 100) : 0;
  const courseProgressFor = (course: { id: string; slug: string }) => {
    const moduleIds = new Set(
      (allCourseModulesQ.data ?? []).filter((m) => m.course_id === course.id).map((m) => m.id),
    );
    const total = (allCourseLessonsQ.data ?? []).filter((l) => moduleIds.has(l.module_id)).length;
    const done = myLessonProgress.filter((r) => r.course_slug === course.slug).length;
    return { done, total, pct: total > 0 ? Math.round((done / total) * 100) : 0 };
  };
  // Points still available from the non-core Academy courses. This pool grows
  // automatically whenever an administrator adds a course (its lessons × its
  // points-per-lesson), so the rank targets below always reflect every course.
  const availableCoursePoints =
    CRE_TERMS.length * CRE_POINTS_PER_LESSON +
    dbCourses.reduce(
      (sum, c) => sum + courseProgressFor(c).total * (c.points_per_lesson ?? 10),
      0,
    );

  return (
    <div className="space-y-6">
      <WelcomeVideoDialog />
      <PageHeader
        title="Murivest Training Academy"
        description={
          role === "junior_capital_advisor" || role === "applicant"
            ? `Complete all ${mandatory.length} mandatory modules to unlock full operational access. Earn points and verified revenue to progress through the five analyst career ranks.`
            : "Monitor analyst progress, completion rates, revenue attribution and career rankings. Executive appointments are separate."
        }
        actions={
          typeof can === "function" && can("training.admin") ? (
            <Button asChild size="sm" variant="outline">
              <Link to="/app/admin/training">Manage training</Link>
            </Button>
          ) : null
        }
      />

      {/* ── Murivest Academy (ONE CARD) ──────────────────────── */}
      <Panel
        title="Murivest Training Academy"
        description="Your Murivest Academy — training progress, career rank advancement and the firm leaderboard. The course modules themselves live on the course page below."
      >
        <div className="space-y-8">
          <section>
            <h3 className="mb-3 text-sm font-semibold">Your progress</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Modules" value={MODULES.length} />
              <StatCard
                label="Mandatory complete"
                value={`${completed} / ${mandatory.length}`}
                tone={allMandatoryComplete ? "success" : "warning"}
              />
              <StatCard label="In progress" value={inProgress} tone="info" />
              <StatCard label="Verified revenue" value={formatKsh(myRevenue)} tone="success" />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Every course in the Academy feeds the same progress: {completed} core module
              {completed === 1 ? "" : "s"} complete plus {myLessonProgress.length} of {advancedTotal} lessons
              completed across the other Academy courses (+{advancedPoints.toLocaleString()} pts) — all of it
              counts toward your points, leaderboard score and rank below.
            </p>
          </section>

          <section>
            <h3 className="mb-1 text-sm font-semibold">
              {isExecutive ? "Highest rank & executive appointment" : "Rank advancement"}
            </h3>
            <p className="mb-3 text-xs text-muted-foreground">
              {isExecutive
                ? "The Managing Director is assigned the highest rank, Principal, Capital & Investments. Executive appointments remain separate from analyst career rankings; training points are still tracked below."
                : "Points open the review · verified revenue moves analysts up the career ranks. Points include every Murivest Academy course you complete — core modules, Commercial Real Estate Terms and administrator-added advanced courses."}
            </p>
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
              <RankProgressCard
                progress={myRankProgress}
                points={myPoints}
                revenue={myRevenue}
                assignedHighestRank={isExecutive}
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                Training and verified contributions remain visible for development, but do not determine
                an executive appointment.
              </p>
            )}
            {!isExecutive && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Points targets by rank
                </p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {CAREER_RANKS.map((r) => (
                    <li key={r.rank} className="flex flex-wrap justify-between gap-2">
                      <span>
                        {r.icon} {r.title}
                      </span>
                      <span>
                        {r.pointsMin.toLocaleString()} pts · {formatKsh(r.revenueMin)} verified revenue
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  {availableCoursePoints.toLocaleString()} course points are available right now across the
                  Academy's other courses (CRE Terms + every administrator-added course) — that pool, and
                  the points you can still earn toward each rank, updates automatically when a new course
                  is added.
                </p>
              </div>
            )}
          </section>

          <section>
            <h3 className="mb-1 text-sm font-semibold">Firm leaderboard</h3>
            <p className="mb-3 text-xs text-muted-foreground">
              {`Analyst career rankings by verified score · Managing Director shown at the highest rank, Principal, Capital & Investments · Refreshes every 60 seconds · ${CAREER_RANKS.length} analyst career ranks`}
            </p>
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
          </section>
        </div>
      </Panel>

      {/* ── COURSES ───────────────────────────────────────────── */}
      <div>
        <h2 className="text-base font-semibold">Courses</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Open a course card to start learning. Administrator-created courses appear here automatically.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          to="/app/training/academy"
          className="group flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-primary/50"
        >
          <CourseThumbnail
            imageUrl="/training/1.png"
            title="Murivest Training Academy"
            category="Core curriculum"
            className="h-32 shrink-0"
          />
          <div className="flex flex-1 flex-col p-5 pt-4">
          <h3 className="font-semibold leading-snug">Murivest Training Academy</h3>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
            The complete analyst curriculum — markets, due diligence, inspections, closings,
            compliance and more. Pass each assessment to earn points and unlock operational access.
          </p>
          <p className="mt-3 text-[11px] text-muted-foreground">
            {MODULES.length} modules · {totalLessons} lessons · {mandatory.length} mandatory
          </p>
          <div className="mb-1 mt-2 flex justify-between text-[11px] text-muted-foreground">
            <span>Mandatory progress</span>
            <span>
              {completed}/{mandatory.length} · {mandatoryPct}%
            </span>
          </div>
          <Progress value={mandatoryPct} className="h-1.5" />
          <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
            Open course <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </span>
          </div>
        </Link>

        <Link
          to="/app/training/commercial-real-estate-terms"
          className="group flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-primary/50"
        >
          <CourseThumbnail
            imageUrl="/training/M1/1.png"
            title="Commercial Real Estate Terms"
            category="Property vocabulary"
            className="h-32 shrink-0"
          />
          <div className="flex flex-1 flex-col p-5 pt-4">
          <h3 className="font-semibold leading-snug">Commercial Real Estate Terms</h3>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
            The commercial-property vocabulary every analyst should know cold — investment maths,
            lease structures, market measures and Kenyan tenure.
          </p>
          <p className="mt-3 text-[11px] text-muted-foreground">
            {creCategories.length} modules · {CRE_TERMS.length} terms
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">{creCategories.join(" · ")}</p>
          <div className="mb-1 mt-2 flex justify-between text-[11px] text-muted-foreground">
            <span>Terms learned</span>
            <span>
              {creDone}/{CRE_TERMS.length} · {crePct}% · +{creDone * CRE_POINTS_PER_LESSON} pts
            </span>
          </div>
          <Progress value={crePct} className="h-1.5" />
          <span className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-medium text-primary">
            Open course <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </span>
          </div>
        </Link>

        {dbCourses.map((course) => {
          const progress = courseProgressFor(course);
          return (
          <Link
            key={course.id}
            to="/app/training/course/$slug"
            params={{ slug: course.slug }}
            className="group flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-primary/50"
          >
            <CourseThumbnail
              imageUrl={course.image_url}
              title={course.title}
              category={course.category}
              className="h-32 shrink-0"
            />
            <div className="flex flex-1 flex-col p-5 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold leading-snug">{course.title}</h3>
              {course.category ? <StatusBadge tone="neutral">{course.category}</StatusBadge> : null}
            </div>
            {course.description ? (
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                {course.description}
              </p>
            ) : null}
            <p className="mt-3 text-[11px] text-muted-foreground">
              {moduleCountFor(course.id)} module(s)
              {progress.total > 0
                ? ` · ${progress.done} of ${progress.total} lessons complete · +${progress.done * (course.points_per_lesson ?? 10)} pts`
                : ""}
            </p>
            {progress.total > 0 && (
              <>
                <div className="mb-1 mt-2 flex justify-between text-[11px] text-muted-foreground">
                  <span>Course progress</span>
                  <span>
                    {progress.done}/{progress.total} · {progress.pct}%
                  </span>
                </div>
                <Progress value={progress.pct} className="h-1.5" />
              </>
            )}
            <span className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-medium text-primary">
              Open course <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </span>
            </div>
          </Link>
          );
        })}

        {isAdmin && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border p-5 text-center transition-colors hover:border-primary/50 hover:bg-accent/40"
          >
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Plus className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold">Add a course</span>
            <span className="max-w-56 text-xs text-muted-foreground">
              Administrators: create a new course card here, then add its modules and lessons on the
              course page. Lessons staff mark complete earn points toward their leaderboard score and
              career rank, just like the core modules.
            </span>
          </button>
        )}
      </div>

      {leaderboard.isError && !leaderboard.data && (
        <EmptyState message="Leaderboard data will appear once the migration has run and the first module or deal is recorded." />
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add a course</DialogTitle>
            <DialogDescription>
              Creates a new course card on this page. You will add its modules and lessons on the
              course page itself.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 p-1">
            <Field label="Course title *">
              <Input
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="e.g. Auctioneering Fundamentals"
              />
            </Field>
            <Field label="Category">
              <Input
                value={courseCategory}
                onChange={(e) => setCourseCategory(e.target.value)}
                placeholder="e.g. Operations"
              />
            </Field>
            <Field label="Description">
              <Textarea
                value={courseDescription}
                onChange={(e) => setCourseDescription(e.target.value)}
                placeholder="What will staff learn in this course?"
                rows={4}
              />
            </Field>
            <Field label="Points per lesson">
              <Input
                type="number"
                min={0}
                value={coursePoints}
                onChange={(e) => setCoursePoints(e.target.value)}
                placeholder="10"
              />
            </Field>
            <Field label="Cover image URL (optional)">
              <Input
                type="url"
                value={courseImageUrl}
                onChange={(e) => setCourseImageUrl(e.target.value)}
                placeholder="https://… (shown as the course card thumbnail and page hero)"
              />
            </Field>
            <p className="-mt-2 text-xs text-muted-foreground">
              Each lesson (and each passed module quiz) staff complete in this course earns these points
              toward their leaderboard score and every rank's points target. You can change this later on
              the course page.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => createCourse.mutate()} disabled={createCourse.isPending}>
              {createCourse.isPending ? "Creating…" : "Create course"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── MAIN COMPONENT ────────────────────────────────────────────────
export function TrainingAcademyCoursePage() {
  const { role, can, session, profile } = useAuth();
  const queryClient = useQueryClient();
  const location = useLocation();
  const currentUserId = session?.user.id ?? profile?.id;

  const { data: dbModules } = useQuery({
    queryKey: ["training-modules"],
    queryFn: listTrainingModules,
  });

  const { data: dbProgress } = useQuery({
    queryKey: ["training-progress", currentUserId],
    queryFn: async () => listTrainingProgress(currentUserId),
    enabled: !!currentUserId,
  });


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
        localStorage.removeItem(`mv-assessment:${currentUserId ?? "anonymous"}:${moduleNumber}`);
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
    const doneCount = lessonsDone(currentUserId, mod.code, lessonIds);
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Murivest Training Academy"
        description="The Murivest Training Academy course — every module, lesson, resource and assessed quiz in one place. Your dashboard (progress, rank advancement and leaderboard) lives on the Training page."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link to="/app/training">
                <ArrowLeft className="mr-1 h-4 w-4" /> Training dashboard
              </Link>
            </Button>
            {typeof can === "function" && can("training.admin") ? (
              <Button asChild size="sm" variant="outline">
                <Link to="/app/admin/training">Manage training</Link>
              </Button>
            ) : null}
          </div>
        }
      />

      <CourseThumbnail
        imageUrl="/training/1.png"
        title="Murivest Training Academy"
        category="Core curriculum"
        className="h-40 w-full rounded-xl border border-border sm:h-48"
      />

      <Panel
        title="Course modules"
        description="Work through each module in order — lessons, resources and the assessed quiz. Completing the mandatory modules unlocks operational access and earns points toward your career rank."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ mod, dbRow, status, score, attempts, lessonsDone: done, lessonsTotal }) => {
          const isDone = status === "completed";
          const inProgressRow = status === "in_progress";
          const lessonPct = lessonsTotal ? Math.round((done / lessonsTotal) * 100) : 0;
          return (
            <div key={mod.code} className="group flex flex-col rounded-lg border border-border bg-background p-4">
              <div className="mb-3 space-y-2">
                <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  Module {mod.moduleNumber}
                </p>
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
                {isDone && typeof can === "function" && can("training.admin") && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => retake.mutate({ moduleNumber: mod.moduleNumber })}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </div>
          );
        })}
            </div>
        {allMandatoryComplete && role === "junior_capital_advisor" && (
          <p className="mt-4 flex items-center gap-2 rounded-lg border border-success/40 bg-success/5 px-4 py-3 text-sm text-success">
            <Trophy className="h-4 w-4 shrink-0" />
            All mandatory training modules are complete. Operational access will be activated by an
            administrator.
          </p>
        )}
      </Panel>

    </div>
  );
}