// src/app/training.$moduleId.tsx (route: /_authenticated/app/training/$moduleId)
// Murivest Training Academy · module detail
//
// Renders the revised module structure: learning objectives, the numbered
// process flow, lessons, key terms, the in-module assessment (auto-scored
// multiple choice), module resources, completion badge and prev/next navigation.
//
// Step media — aligned with the revised trainingAcademy.ts (no AI image prompts):
//   · `illustration` — self-contained inline HTML/CSS diagram, ships with the code
//   · `imageUrl`     — real interface screenshot  (public/training/screens/*.png)
//   · `videoUrl`     — recorded walkthrough       (public/training/videos/*.mp4
//                                                     or a YouTube/Vimeo embed URL)
// Each step plays its best available medium — video → screenshot → illustration —
// so a missing placeholder file never renders as a broken image or video: the
// step falls back down the chain automatically, and until a file is produced a
// branded "media pending" note shows the exact path to fill in.
//
// Persistence: DB rows (training_progress + training_assessments via newTables)
// when the module exists in Supabase; localStorage fallback otherwise, so the
// admin "Manage training" flow keeps working unchanged.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  FileDown,
  FileText,
  Folder,
  Link2,
  ListChecks,
  Sparkles,
  Table2,
  Target,
  Video,
} from "lucide-react";

import { useAuth } from "@/lib/auth";
import { listTrainingModules, listTrainingProgress, newTables } from "@/lib/queries";
import { friendlyError } from "@/lib/format";
import { youtubeEmbedUrl } from "@/lib/video";
import {
  DOCS,
  LEADERBOARD_CONFIG,
  MODULES,
  getModule,
  type AcademyModule,
  type AcademyResource,
  type AssessmentQuestion,
  type ProcessStep,
} from "@/lib/trainingAcademy";
import { LoadingState, PageHeader, Panel } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export const Route = createFileRoute("/_authenticated/app/training/$moduleId")({
  component: ModulePage,
  errorComponent: ModuleError,
});

const lessonKey = (userId: string | null | undefined, mod: string, lesson: string) =>
  `mv-lesson:${userId ?? "anonymous"}:${mod}:${lesson}`;

interface LocalAssessment {
  status: string;
  score: number;
  attempts: number;
}

const localAssessmentKey = (userId: string | null | undefined, moduleNumber: number) =>
  `mv-assessment:${userId ?? "anonymous"}:${moduleNumber}`;

const readLocalAssessment = (
  userId: string | null | undefined,
  moduleNumber: number,
): LocalAssessment | null => {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const raw = localStorage.getItem(localAssessmentKey(userId, moduleNumber));
    return raw ? (JSON.parse(raw) as LocalAssessment) : null;
  } catch {
    return null;
  }
};

const writeLocalAssessment = (
  userId: string | null | undefined,
  moduleNumber: number,
  value: LocalAssessment,
) => {
  if (typeof window === "undefined" || !userId) return;
  localStorage.setItem(localAssessmentKey(userId, moduleNumber), JSON.stringify(value));
};

// ── Error boundary ───────────────────────────────────────────────
function ModuleError() {
  return (
    <div className="space-y-4">
      <PageHeader title="Module unavailable" description="Something went wrong loading this module." />
      <Button asChild size="sm" variant="outline">
        <Link to="/app/training">
          <ArrowLeft className="mr-1 h-4 w-4" /> Back to Training Academy
        </Link>
      </Button>
    </div>
  );
}

// ── Small render helpers ─────────────────────────────────────────
function RichText({ content }: { content: string }) {
  const paragraphs = useMemo(() => content.split(/\n{2,}/).filter((p) => p.trim()), [content]);
  return (
    <div className="space-y-3">
      {paragraphs.map((para, i) => {
        const parts = para.split(/\*\*(.+?)\*\*/g);
        return (
          <p key={i} className="text-sm leading-relaxed text-foreground/90">
            {parts.map((s, j) =>
              j % 2 === 1 ? (
                <strong key={j} className="font-semibold">
                  {s}
                </strong>
              ) : (
                <span key={j}>{s}</span>
              ),
            )}
          </p>
        );
      })}
    </div>
  );
}

const resourceIcon = (type: AcademyResource["type"]) => {
  switch (type) {
    case "pdf":
    case "doc":
      return <FileText className="h-4 w-4" />;
    case "sheet":
      return <Table2 className="h-4 w-4" />;
    case "folder":
      return <Folder className="h-4 w-4" />;
    default:
      return <Link2 className="h-4 w-4" />;
  }
};

function ResourceRow({ resource }: { resource: AcademyResource }) {
  const known = resource.url.startsWith("/training/documents/");
  return (
    <a
      href={resource.url}
      target={known ? undefined : "_blank"}
      rel="noreferrer"
      className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm transition-colors hover:bg-muted/50"
    >
      <span className="text-muted-foreground">{resourceIcon(resource.type)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{resource.title}</span>
        {resource.description && (
          <span className="block truncate text-xs text-muted-foreground">{resource.description}</span>
        )}
      </span>
      <FileDown className="h-4 w-4 text-muted-foreground" />
    </a>
  );
}

// ── Step media ───────────────────────────────────────────────────
// A step's best available medium plays: video → screenshot → illustration.
// Local placeholder files that have not been produced yet fail to load and the
// step silently falls down the chain, so no broken image or video ever renders.

/** Returns a privacy-enhanced embed URL for YouTube/Vimeo links, or null for plain video files. */
const embedSrc = (url: string | undefined): string | null => {
  if (!url) return null;
  const youtube = youtubeEmbedUrl(url);
  if (youtube) return youtube;
  if (/player\.vimeo\.com\/video\//i.test(url)) return url;
  const vimeo = url.match(/vimeo\.com\/(\d+)/i);
  return vimeo ? `https://player.vimeo.com/video/${vimeo[1]}` : null;
};

function StepMedia({ step }: { step: ProcessStep }) {
  const [shotBroken, setShotBroken] = useState(false);
  const [videoBroken, setVideoBroken] = useState(false);

  const videoUrl = step.videoUrl;
  const imageUrl = step.imageUrl;

  // 1. Video walkthrough (file or embed) — the medium that does the teaching.
  if (videoUrl && !videoBroken) {
    const embed = embedSrc(videoUrl);
    return (
      <figure className="mt-3 overflow-hidden rounded-lg border border-border bg-muted/30">
        {embed ? (
          <div className="aspect-video w-full">
            <iframe
              src={embed}
              title={step.videoCaption ?? step.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              className="h-full w-full"
            />
          </div>
        ) : (
          <video
            controls
            preload="metadata"
            src={videoUrl}
            onError={() => setVideoBroken(true)}
            className="aspect-video w-full bg-black/90"
          />
        )}
        {step.videoCaption && (
          <figcaption className="px-3 py-2 text-xs italic text-muted-foreground">
            {step.videoCaption}
          </figcaption>
        )}
      </figure>
    );
  }

  // 2. Real interface screenshot.
  if (imageUrl && !shotBroken) {
    return (
      <figure className="mt-3 overflow-hidden rounded-lg border border-border bg-muted/30">
        <img
          src={imageUrl}
          alt={step.imageAltText ?? step.title}
          loading="lazy"
          onError={() => setShotBroken(true)}
          className="h-auto w-full object-cover"
        />
        {step.imageAltText && (
          <figcaption className="px-3 py-2 text-xs italic text-muted-foreground">
            {step.imageAltText}
          </figcaption>
        )}
      </figure>
    );
  }

  // 3. Inline HTML/CSS illustration — ships with the code, always renders.
  if (step.illustration) {
    return (
      <div
        className="mt-3 overflow-hidden rounded-lg"
        dangerouslySetInnerHTML={{ __html: step.illustration }}
      />
    );
  }

  // 4. Nothing has shipped yet — branded pending note with the path to fill in.
  const pendingPath = videoUrl ?? imageUrl;
  const pendingLabel = videoUrl
    ? "Video walkthrough — recording pending"
    : imageUrl
      ? "Interface screenshot — capture pending"
      : "Media pending";
  const pendingNote = step.videoCaption ?? step.imageAltText ?? undefined;
  return (
    <div className="mt-3 rounded-lg border border-dashed border-border bg-muted/30 p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        <Video className="h-3.5 w-3.5" /> {pendingLabel}
      </p>
      {pendingNote && <p className="mt-1 text-xs italic text-muted-foreground">{pendingNote}</p>}
      {pendingPath && (
        <p className="mt-2 font-mono text-[10px] leading-relaxed text-muted-foreground/80">
          {pendingPath}
        </p>
      )}
    </div>
  );
}

function ProcessStepCard({ step }: { step: ProcessStep }) {
  return (
    <div className="flex gap-4">
      <div className="flex flex-col items-center">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold">
          {step.stepNumber}
        </span>
        <span className="mt-1 w-px flex-1 bg-border" />
      </div>
      <div className="flex-1 pb-6">
        <h4 className="text-sm font-semibold">{step.title}</h4>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.description}</p>
        {/* Keyed by media paths: remounts the renderer when the step's media
            changes, so a "broken placeholder" state never carries over. */}
        <StepMedia
          key={`${step.videoUrl ?? ""}|${step.imageUrl ?? ""}`}
          step={step}
        />
      </div>
    </div>
  );
}

// ── ASSESSMENT ───────────────────────────────────────────────────
interface AssessmentResult {
  score: number;
  passed: boolean;
  attempts: number;
  answers: number[];
}

function Assessment({
  mod,
  userId,
  dbRow,
  progressAttempts,
  initiallyPassed,
  initiallyScore,
  onCompleted,
}: {
  mod: AcademyModule;
  userId: string | undefined;
  dbRow: { id: string; module_number: number } | null;
  progressAttempts: number;
  initiallyPassed: boolean;
  initiallyScore: number | null;
  onCompleted: () => void;
}) {
  const questions = mod.assessmentQuestions;
  const [answers, setAnswers] = useState<(number | null)[]>(() => questions.map(() => null));
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [retaking, setRetaking] = useState(false);

  const prevAttempts = result?.attempts ?? progressAttempts;
  const prevPassed = result?.passed ?? initiallyPassed;
  const exhausted = prevAttempts >= mod.maxAttempts && !retaking && !result;

  const submit = useMutation({
    mutationFn: async (finalAnswers: number[]): Promise<AssessmentResult> => {
      const correct = questions.reduce(
        (n, q, i) => n + (finalAnswers[i] === q.correctIndex ? 1 : 0),
        0,
      );
      const score = Math.round((correct / questions.length) * 100);
      const passed = score >= mod.passMark;
      const attempts = prevAttempts + 1;

      if (dbRow) {
        if (!userId) throw new Error("Sign in again to save your assessment.");
        const { error } = await newTables
          .from("training_progress")
          .upsert(
            {
              user_id: userId,
              module_id: dbRow.id,
              status: passed ? "completed" : "in_progress",
              score,
              attempts,
              completed_at: passed ? new Date().toISOString() : null,
            },
            { onConflict: "user_id,module_id" },
          );
        if (error) throw error;
        const { error: aErr } = await newTables.from("training_assessments").insert({
          user_id: userId,
          module_id: dbRow.id,
          score,
          passed,
          attempt_number: attempts,
        });
        if (aErr) throw aErr;
      } else {
        writeLocalAssessment(userId, mod.moduleNumber, {
          status: passed ? "completed" : "in_progress",
          score,
          attempts,
        });
      }
      return { score, passed, attempts, answers: finalAnswers };
    },
    onSuccess: (r) => {
      setResult(r);
      setRetaking(false);
      toast.success(
        r.passed
          ? `Passed at ${r.score}% — ${mod.completionBadge}`
          : `Scored ${r.score}% — below the ${mod.passMark}% pass mark.`,
      );
      onCompleted();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save the assessment.")),
  });

  if (exhausted) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
        <p className="font-medium">Attempts exhausted</p>
        <p className="mt-1 text-muted-foreground">
          You have used all {mod.maxAttempts} attempts for this module. An administrator can reset
          it for a retake from the Training Academy page.
        </p>
      </div>
    );
  }

  const allAnswered = answers.every((a) => a !== null);
  const showResult = result !== null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Target className="h-3.5 w-3.5" /> Pass mark {mod.passMark}%
        </span>
        <span>
          Attempts: {prevAttempts} / {mod.maxAttempts}
        </span>
        <span>
          {mod.pointsBase} pts · first-attempt pass +{mod.pointsFirstAttemptBonus} · 95%+ +{mod.pointsPerfectBonus}
        </span>
      </div>

      {prevPassed && !showResult && !retaking && !exhausted && (
        <div className="flex items-center justify-between rounded-lg border border-success/40 bg-success/5 px-3 py-2 text-sm">
          <span className="inline-flex items-center gap-2 text-success">
            <CheckCircle2 className="h-4 w-4" /> Previously passed
            {initiallyScore != null && ` at ${initiallyScore}%`}
          </span>
          {prevAttempts < mod.maxAttempts && (
            <Button size="sm" variant="outline" onClick={() => setRetaking(true)}>
              Retake
            </Button>
          )}
        </div>
      )}

      {!showResult || retaking ? (
        <>
          <div className="space-y-4">
            {questions.map((q: AssessmentQuestion, qi) => (
              <div key={q.id} className="rounded-lg border border-border p-3">
                <p className="text-sm font-medium">
                  {qi + 1}. {q.question}
                </p>
                <div className="mt-2 space-y-1.5">
                  {q.options.map((opt, oi) => {
                    const selected = answers[qi] === oi;
                    return (
                      <label
                        key={oi}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors ${
                          selected
                            ? "border-primary bg-primary/5"
                            : "border-border hover:bg-muted/50"
                        }`}
                      >
                        <input
                          type="radio"
                          name={q.id}
                          className="accent-primary"
                          checked={selected}
                          onChange={() =>
                            setAnswers((prev) => prev.map((a, i) => (i === qi ? oi : a)))
                          }
                        />
                        {opt}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <Button
            disabled={!allAnswered || submit.isPending}
            onClick={() => submit.mutate(answers.map((a) => a ?? -1))}
          >
            {submit.isPending ? "Submitting…" : `Submit assessment (${questions.length} questions)`}
          </Button>
          {!allAnswered && (
            <p className="text-xs text-muted-foreground">Answer every question to submit.</p>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${
                result!.passed
                  ? "border border-success/40 bg-success/10 text-success"
                  : "border border-destructive/40 bg-destructive/10 text-destructive"
              }`}
            >
              {result!.passed ? <Award className="h-4 w-4" /> : <ListChecks className="h-4 w-4" />}
              {result!.score}% — {result!.passed ? "Passed" : `Below the ${mod.passMark}% pass mark`}
            </span>
            {result!.passed && (
              <span className="text-sm" title={mod.completionBadge}>
                {mod.completionBadge}
              </span>
            )}
            {result!.attempts < mod.maxAttempts && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setAnswers(questions.map(() => null));
                  setResult(null);
                  setRetaking(true);
                }}
              >
                Retake ({mod.maxAttempts - result!.attempts} left)
              </Button>
            )}
          </div>

          <Progress
            value={result!.score}
            className="h-2"
          />

          <div className="space-y-2">
            {questions.map((q, qi) => {
              const chosen = result!.answers[qi];
              const ok = chosen === q.correctIndex;
              return (
                <div key={q.id} className="rounded-lg border border-border p-3 text-sm">
                  <p className="font-medium">
                    {ok ? (
                      <CheckCircle2 className="mr-1.5 inline h-4 w-4 text-success" />
                    ) : (
                      <Circle className="mr-1.5 inline h-4 w-4 text-destructive" />
                    )}
                    {q.question}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    Your answer:
                    {chosen !== undefined && chosen >= 0 ? q.options[chosen] : "—"}
                    {!ok && ` · Correct: ${q.options[q.correctIndex]}`}
                  </p>
                  <p className="mt-1 text-xs italic text-muted-foreground">{q.explanation}</p>
                </div>
              );
            })}
          </div>

          {result!.passed && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              Points are recorded from the assessment result: {mod.pointsBase} for completion,
              +{mod.pointsFirstAttemptBonus} if this was a first-attempt pass, +{mod.pointsPerfectBonus}{" "}
              at 95%+. Verified revenue you generate adds further leaderboard points (KSh{" "}
              {LEADERBOARD_CONFIG.revenuePerPoint.toLocaleString()} = 1 point) and is required to
              move up the ranks.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ── KEY TERMS ────────────────────────────────────────────────────
function KeyTerms({ terms }: { terms: AcademyModule["keyTerms"] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="divide-y divide-border rounded-lg border border-border">
      {terms.map((t, i) => (
        <div key={t.term}>
          <button
            type="button"
            className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-medium hover:bg-muted/50"
            onClick={() => setOpen((o) => (o === i ? null : i))}
          >
            {t.term}
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open === i ? "rotate-180" : ""}`}
            />
          </button>
          {open === i && (
            <p className="px-3 pb-3 text-sm leading-relaxed text-muted-foreground">{t.definition}</p>
          )}
        </div>
      ))}
    </div>
  );
}

// ── MAIN ─────────────────────────────────────────────────────────
function ModulePage() {
  const params = Route.useParams();
  const mod = getModule(params.moduleId ?? "") ?? MODULES.find((m) => m.moduleNumber === Number(params.moduleId));

  const { session } = useAuth();
  const user = session?.user;
  const userId = user?.id;
  const queryClient = useQueryClient();
  const [, setTick] = useState(0);
  const forceRender = () => setTick((t) => t + 1);

  const dbModulesQuery = useQuery({
    queryKey: ["training-modules"],
    queryFn: listTrainingModules,
  });
  const dbProgressQuery = useQuery({
    queryKey: ["training-progress", userId],
    queryFn: async () => listTrainingProgress(userId),
    enabled: !!userId,
  });
  const dbModules = dbModulesQuery.data;
  const dbProgress = dbProgressQuery.data;
  const personalProgressReady = !!userId && dbModulesQuery.isSuccess && dbProgressQuery.isSuccess;

  const dbRow = useMemo(
    () => (dbModules ?? []).find((m: { module_number: number }) => m.module_number === mod?.moduleNumber) ?? null,
    [dbModules, mod],
  );
  const progress = dbRow ? (dbProgress ?? []).find((x: { module_id: string }) => x.module_id === dbRow.id) : null;
  // Local storage is only a fallback when the module does not exist in DB.
  // Never let a stale local record override a real personal DB record.
  const localAssessment = mod && !dbRow && personalProgressReady ? readLocalAssessment(userId, mod.moduleNumber) : null;

  // Remove legacy shared (unscoped) training keys once this user opens the
  // module, so earlier shared-browser data cannot linger.
  useEffect(() => {
    if (!mod || !userId || typeof window === "undefined") return;
    localStorage.removeItem(`mv-assessment-${mod.moduleNumber}`);
    localStorage.removeItem(`mv-opened-${mod.code}`);
    for (const lesson of mod.lessons) {
      localStorage.removeItem(`mv-lesson-${mod.code}-${lesson.id}`);
    }
  }, [mod?.code, mod?.moduleNumber, userId]);

  // Opening a module the first time marks it in_progress (10 leaderboard points
  // are derived from that status in the training_leaderboard view). The
  // localStorage guard is per user so another account on the same browser does
  // not inherit this user's opened-module state.
  useEffect(() => {
    if (!mod || !dbRow || !userId || progress) return;
    const flag = `mv-opened:${userId}:${mod.code}`;
    if (typeof window !== "undefined" && !localStorage.getItem(flag)) {
      localStorage.setItem(flag, "1");
      void newTables
        .from("training_progress")
        .upsert({ user_id: userId, module_id: dbRow.id, status: "in_progress" }, { onConflict: "user_id, module_id" })
        .then(() => queryClient.invalidateQueries({ queryKey: ["training-progress"] }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mod?.code, dbRow?.id, userId, progress]);

  if (!mod) {
    return (
      <div className="space-y-4">
        <PageHeader title="Module not found" description="That module does not exist in the academy." />
        <Button asChild size="sm" variant="outline">
          <Link to="/app/training">
            <ArrowLeft className="mr-1 h-4 w-4" /> Back to Training Academy
          </Link>
        </Button>
      </div>
    );
  }

  const lessonIds = mod.lessons.map((l) => l.id);
  const lessonsDoneCount = lessonsDone(userId, mod.code, lessonIds);
  const lessonPct = lessonIds.length ? Math.round((lessonsDoneCount / lessonIds.length) * 100) : 0;

  const toggleLesson = (lessonId: string) => {
    const key = lessonKey(userId, mod.code, lessonId);
    if (typeof window === "undefined" || !userId) return;
    if (localStorage.getItem(key) === "1") localStorage.removeItem(key);
    else localStorage.setItem(key, "1");
    forceRender();
  };

  const idx = MODULES.findIndex((m) => m.code === mod.code);
  const prev = idx > 0 ? MODULES[idx - 1] : null;
  const next = idx < MODULES.length - 1 ? MODULES[idx + 1] : null;
  const passed =
    (progress?.status === "completed") ||
    (!dbRow && localAssessment?.status === "completed");

  return (
    <div className="space-y-6">
      <PageHeader
        title={mod.title}
        description={mod.subtitle}
        actions={
          <Button asChild size="sm" variant="outline">
            <Link to="/app/training">
              <ArrowLeft className="mr-1 h-4 w-4" /> Academy
            </Link>
          </Button>
        }
      />

      {/* Meta strip */}
      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <span className="rounded-full bg-muted px-3 py-1 font-medium">Module {mod.moduleNumber}</span>
        {mod.mandatory && <span className="rounded-full bg-muted px-3 py-1">Mandatory</span>}
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-3 py-1">
          <Clock className="h-3.5 w-3.5" /> {mod.duration}
        </span>
        <span className="rounded-full bg-muted px-3 py-1">Pass mark {mod.passMark}%</span>
        <span className="rounded-full bg-muted px-3 py-1">{mod.maxAttempts} attempts max</span>
        {passed && <span className="rounded-full bg-success/10 px-3 py-1 text-success">{mod.completionBadge}</span>}
      </div>

      {/* Objectives */}
      <Panel title="What you will learn">
        <ul className="space-y-2">
          {mod.learningObjectives.map((o, i) => (
            <li key={i} className="flex gap-2 text-sm text-foreground/90">
              <span className="mt-0.5 font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
              {o}
            </li>
          ))}
        </ul>
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
            <span>Lesson progress</span>
            <span>
              {lessonsDoneCount}/{lessonIds.length}
            </span>
          </div>
          <Progress value={lessonPct} className="h-1.5" />
        </div>
      </Panel>

      {/* Process flow */}
      <Panel
        title="Process flow"
        description="The module's core teaching sequence — each step plays a video walkthrough, a real interface screenshot, or a branded inline illustration"
      >
        <div className="space-y-0">
          {mod.processFlow.map((step) => (
            <ProcessStepCard key={step.stepNumber} step={step} />
          ))}
        </div>
      </Panel>

      {/* Lessons */}
      <Panel title="Lessons">
        <div className="space-y-5">
          {mod.lessons.map((lesson) => {
            const done = typeof window !== "undefined" && !!userId && localStorage.getItem(lessonKey(userId, mod.code, lesson.id)) === "1";
            return (
              <div key={lesson.id} className="rounded-lg border border-border p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{lesson.title}</h3>
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" /> {lesson.duration}
                  </span>
                </div>
                <RichText content={lesson.content} />
                {lesson.stepImages && lesson.stepImages.length > 0 && (
                  <div className="mt-4 rounded-lg border border-border bg-muted/20 p-4">
                    <p className="mb-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      In-lesson flow
                    </p>
                    {lesson.stepImages.map((s) => (
                      <ProcessStepCard key={s.stepNumber} step={s} />
                    ))}
                  </div>
                )}
                {lesson.resources && lesson.resources.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {lesson.resources.map((r) => (
                      <span key={r.id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                        <FileText className="h-3 w-3" /> {r.title}
                      </span>
                    ))}
                  </div>
                )}
                <Button
                  size="sm"
                  variant={done ? "outline" : "default"}
                  className="mt-3"
                  onClick={() => toggleLesson(lesson.id)}
                >
                  {done ? (
                    <>
                      <CheckCircle2 className="mr-1 h-4 w-4 text-success" /> Completed — undo
                    </>
                  ) : (
                    <>
                      <Circle className="mr-1 h-4 w-4" /> Mark lesson complete
                    </>
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      </Panel>

      {/* Assessment */}
      <Panel title="Assessment" description={`Auto-scored · pass mark ${mod.passMark}% · ${mod.maxAttempts} attempts`}>
        {!personalProgressReady ? (
          <LoadingState label="Loading your assessment record…" />
        ) : (
          <Assessment
            key={`${userId ?? "anonymous"}:${dbRow?.id ?? `local-${mod.moduleNumber}`}`}
            mod={mod}
            userId={userId}
            dbRow={dbRow ? { id: dbRow.id, module_number: dbRow.module_number } : null}
            progressAttempts={progress?.attempts ?? localAssessment?.attempts ?? 0}
            initiallyPassed={passed}
            initiallyScore={progress?.score ?? localAssessment?.score ?? null}
            onCompleted={() => {
              queryClient.invalidateQueries({ queryKey: ["training-progress"] });
              queryClient.invalidateQueries({ queryKey: ["training-leaderboard"] });
              forceRender();
            }}
          />
        )}
      </Panel>

      {/* Key terms */}
      <Panel title="Key terms">
        <KeyTerms terms={mod.keyTerms} />
      </Panel>

      {/* Resources */}
      <Panel title="Module documents">
        <div className="space-y-2">
          {mod.resources.map((r) => (
            <ResourceRow key={r.id} resource={r} />
          ))}
          {mod.resources.length === 0 && (
            <p className="text-sm text-muted-foreground">No module documents.</p>
          )}
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Documents load from <code className="font-mono">public{DOCS.nda.url}</code>{" "}
          style paths — replace with Drive links where preferred.
        </p>
      </Panel>

      {/* Academy complete (M12) */}
      {mod.moduleNumber === 12 && passed && (
        <Panel title="Academy complete" className="border-success">
          <p className="flex items-center gap-2 text-sm text-success">
            <Sparkles className="h-4 w-4" />
            All mandatory modules are available to you and this one is complete. Operational access is
            activated by an administrator; keep generating verified activity and revenue to advance
            on the leaderboard.
          </p>
        </Panel>
      )}

      {/* Prev / next */}
      <div className="flex items-center justify-between">
        {prev ? (
          <Button asChild size="sm" variant="outline">
            <Link to="/app/training/$moduleId" params={{ moduleId: prev.code }}>
              <ArrowLeft className="mr-1 h-4 w-4" /> {prev.code} · {prev.title}
            </Link>
          </Button>
        ) : (
          <span />
        )}
        {next ? (
          <Button asChild size="sm" variant="outline">
            <Link to="/app/training/$moduleId" params={{ moduleId: next.code }}>
              {next.code} · {next.title} <ArrowRight className="ml-1 h-4 w-4" />
            </Link>
          </Button>
        ) : (
          <span />
        )}
      </div>
    </div>
  );
}

function lessonsDone(
  userId: string | null | undefined,
  modCode: string,
  lessonIds: string[],
): number {
  if (typeof window === "undefined" || !userId) return 0;
  return lessonIds.filter((id) => localStorage.getItem(lessonKey(userId, modCode, id)) === "1")
    .length;
}