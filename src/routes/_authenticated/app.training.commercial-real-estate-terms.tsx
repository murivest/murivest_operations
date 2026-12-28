// src/routes/_authenticated/app.training.commercial-real-estate-terms.tsx
// Commercial Real Estate Terms course (/app/training/commercial-real-estate-terms)
// Revised course experience:
//   • Branded hero with course stats, full-exam CTA and mastery tracking
//   • Module panels — presentation banner + term cards with inline HTML
//     showcases, formula pills and Murivest worked examples
//   • Search across terms, definitions and examples
//   • Module quizzes (5 questions each) and a 20-question full exam,
//     with per-question explanations and best scores in localStorage
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  RotateCcw,
  Search,
  Trophy,
  XCircle,
} from "lucide-react";

import {
  CRE_MODULE_INTROS,
  CRE_POINTS_PER_LESSON,
  CRE_QUIZZES,
  CRE_TERMS,
  MODULE_ORDER,
  type CreQuizQuestion,
  type CreTerm,
} from "@/lib/creTerms";
import { useAuth } from "@/lib/auth";
import { newTables } from "@/lib/queries";
import { friendlyError } from "@/lib/format";
import { toast } from "sonner";
import { PageHeader, Panel, StatusBadge } from "@/components/app/ui-kit";
import { CourseThumbnail } from "@/components/app/CourseThumbnail";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/app/training/commercial-real-estate-terms")({
  component: CommercialRealEstateTermsPage,
});

// ── Brand tokens (match the Murivest design system) ──────────────
const BRAND = {
  deep: "#1C2B1E",
  green: "#17251D",
  cream: "#F5F2ED",
  paper: "#FAF8F3",
  gold: "#8B6C2A",
  goldL: "#C9A87C",
  sand: "#C4B49A",
  line: "#DDD6C8",
  dim: "#2E4033",
} as const;

const storageKey = (userId: string | null | undefined) =>
  `mv-cre-terms-quiz-results-v1:${userId ?? "anonymous"}`;
type QuizResults = Record<string, { best: number; total: number }>;

function loadResults(userId: string | null | undefined): QuizResults {
  if (!userId) return {};
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    return raw ? (JSON.parse(raw) as QuizResults) : {};
  } catch {
    return {};
  }
}

function saveBest(
  userId: string | null | undefined,
  key: string,
  score: number,
  total: number,
): void {
  if (!userId) return;
  try {
    const results = loadResults(userId);
    const prev = results[key];
    if (!prev || score > prev.best) results[key] = { best: score, total };
    window.localStorage.setItem(storageKey(userId), JSON.stringify(results));
  } catch {
    // storage unavailable — scores stay session-only
  }
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = copy[i];
    const swap = copy[j];
    if (current !== undefined && swap !== undefined) {
      copy[i] = swap;
      copy[j] = current;
    }
  }
  return copy;
}

/** Build a shuffled quiz pool: one module's questions, or the full exam across all modules. */
function buildQuiz(category: string | null): CreQuizQuestion[] {
  const pool = category
    ? CRE_QUIZZES[category] ?? []
    : MODULE_ORDER.flatMap((c) => CRE_QUIZZES[c] ?? []);
  return shuffle(pool).map((q) => {
    const paired = q.options.map((text, i) => ({ text, correct: i === q.correctIndex }));
    const mixed = shuffle(paired);
    return {
      ...q,
      options: mixed.map((o) => o.text),
      correctIndex: mixed.findIndex((o) => o.correct),
    };
  });
}

function resultTier(scorePct: number): { title: string; note: string } {
  if (scorePct >= 100) {
    return { title: "Flawless.", note: "You know these terms cold — keep them warm with a re-run before client work." };
  }
  if (scorePct >= 80) return { title: "Strong.", note: "Review the misses below and you are exam-ready." };
  if (scorePct >= 60) return { title: "Solid start.", note: "Re-run the modules where you dropped points, then retake." };
  return { title: "Time for another pass.", note: "Walk the term cards again — the showcases carry the answers — then retry." };
}

/** Renders a self-contained branded HTML showcase (from creTerms.ts) without touching React state. */
function HtmlShowcase({ html, className }: { html: string; className?: string }) {
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

// ── Term card ─────────────────────────────────────────────────────
function TermCard({
  term,
  completed,
  onToggle,
  toggling,
}: {
  term: CreTerm;
  completed: boolean;
  onToggle: (term: CreTerm) => void;
  toggling: boolean;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-background">
      <div className="flex-1 p-4">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold leading-snug">{term.term}</h3>
          <StatusBadge tone="neutral">{term.category}</StatusBadge>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{term.definition}</p>
        {term.formula && (
          <p className="mt-2 rounded-md bg-muted px-2 py-1.5 font-mono text-[11px] text-foreground/80">
            {term.formula}
          </p>
        )}
        {term.example && (
          <p
            className="mt-2 border-l-2 pl-2 text-[11px] italic leading-relaxed text-muted-foreground"
            style={{ borderColor: BRAND.goldL }}
          >
            {term.example}
          </p>
        )}
      </div>
      <HtmlShowcase html={term.illustration} className="px-3 pb-3" />
      <div className="border-t border-border px-3 py-2">
        <Button
          size="sm"
          variant={completed ? "default" : "outline"}
          className="w-full"
          disabled={toggling}
          onClick={() => onToggle(term)}
          style={completed ? { background: BRAND.gold } : undefined}
        >
          <CheckCircle2 className="mr-1 h-4 w-4" />
          {completed
            ? `Learned · +${CRE_POINTS_PER_LESSON} pts (tap to undo)`
            : `Mark as learned · +${CRE_POINTS_PER_LESSON} pts`}
        </Button>
      </div>
    </div>
  );
}

// ── Quiz runner (module quiz or full exam) ────────────────────────
function QuizRunner({
  category,
  userId,
  onExit,
}: {
  category: string | null;
  userId: string | null;
  onExit: () => void;
}) {
  const [questions, setQuestions] = useState<CreQuizQuestion[]>(() => buildQuiz(category));
  const [idx, setIdx] = useState(0);
  const [picks, setPicks] = useState<Record<number, number>>({});
  const [stage, setStage] = useState<"active" | "done">("active");
  const [outcome, setOutcome] = useState<{ prevBest: number | null; newBest: boolean; score: number } | null>(null);

  const total = questions.length;
  const question = questions[Math.min(idx, Math.max(total - 1, 0))];
  const picked = picks[idx];
  const answered = picked !== undefined;
  const correctCount = questions.reduce((sum, q, i) => sum + (picks[i] === q.correctIndex ? 1 : 0), 0);

  function pick(optionIndex: number) {
    if (!answered) setPicks((prev) => ({ ...prev, [idx]: optionIndex }));
  }

  function next() {
    if (idx + 1 < total) {
      setIdx(idx + 1);
      return;
    }
    const key = category ?? "full";
    const prev = loadResults(userId)[key];
    const isNewBest = !prev || correctCount > prev.best;
    saveBest(userId, key, correctCount, total);
    setOutcome({ prevBest: prev ? prev.best : null, newBest: isNewBest, score: correctCount });
    setStage("done");
  }

  function retake() {
    setQuestions(buildQuiz(category));
    setIdx(0);
    setPicks({});
    setOutcome(null);
    setStage("active");
  }

  if (total === 0 || !question) {
    return (
      <div className="mx-auto max-w-xl space-y-3 rounded-xl border border-border bg-background p-6 text-center">
        <p className="text-sm text-muted-foreground">No quiz questions are available yet.</p>
        <Button size="sm" variant="outline" onClick={onExit}>
          <ArrowLeft className="mr-1 h-4 w-4" /> Back to the course
        </Button>
      </div>
    );
  }

  if (stage === "done" && outcome) {
    const scorePct = Math.round((outcome.score / total) * 100);
    const tier = resultTier(scorePct);
    const breakdown = MODULE_ORDER.map((c) => {
      const indexed = questions.map((q, i) => ({ q, i })).filter((x) => x.q.category === c);
      const got = indexed.filter((x) => picks[x.i] === x.q.correctIndex).length;
      return { category: c, got, total: indexed.length };
    }).filter((b) => b.total > 0);

    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="rounded-2xl p-6 text-center" style={{ background: BRAND.green, border: `1px solid ${BRAND.line}` }}>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: BRAND.goldL }}>
            {category ? `${category} quiz` : "Full course exam"} · result
          </p>
          <p className="mt-2 text-5xl font-bold" style={{ color: BRAND.goldL }}>
            {outcome.score}/{total}
          </p>
          <p className="mt-1 text-sm font-semibold" style={{ color: BRAND.cream }}>
            {scorePct}% · {tier.title}
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed" style={{ color: BRAND.sand }}>
            {tier.note}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {outcome.newBest ? (
              <span className="rounded-full px-3 py-1 text-[11px] font-bold" style={{ background: BRAND.goldL, color: BRAND.deep }}>
                <Trophy className="mr-1 inline h-3.5 w-3.5" /> New personal best
              </span>
            ) : outcome.prevBest !== null ? (
              <span className="rounded-full px-3 py-1 text-[11px] font-semibold" style={{ background: BRAND.dim, color: BRAND.cream }}>
                Best so far {outcome.prevBest}/{total}
              </span>
            ) : null}
          </div>
        </div>

        {breakdown.length > 1 && (
          <div className="rounded-xl border border-border bg-background p-4">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">By module</p>
            <div className="space-y-2">
              {breakdown.map((b) => (
                <div key={b.category} className="flex items-center gap-3">
                  <span className="w-36 shrink-0 text-xs font-medium">{b.category}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ background: "#EAE4D6" }}>
                    <div
                      className="h-2 rounded-full"
                      style={{ width: `${(b.got / b.total) * 100}%`, background: BRAND.gold }}
                    />
                  </div>
                  <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">
                    {b.got}/{b.total}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" onClick={retake} style={{ background: BRAND.gold }}>
            <RotateCcw className="mr-1 h-4 w-4" /> Retake
          </Button>
          <Button size="sm" variant="outline" onClick={onExit}>
            <ArrowLeft className="mr-1 h-4 w-4" /> Back to the course
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={onExit}>
          <ArrowLeft className="mr-1 h-4 w-4" /> Exit quiz
        </Button>
        <span className="text-xs font-semibold" style={{ color: BRAND.gold }}>
          {category ? `${category} · module quiz` : "Full course exam · all modules"}
        </span>
      </div>

      <div className="h-2 overflow-hidden rounded-full" style={{ background: "#EAE4D6" }}>
        <div
          className="h-2 rounded-full transition-all"
          style={{ width: `${((idx + (answered ? 1 : 0)) / total) * 100}%`, background: BRAND.gold }}
        />
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Question {idx + 1} of {total}
        </span>
        <span>Score {correctCount}</span>
      </div>

      <div className="rounded-xl border border-border bg-background p-5">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <StatusBadge tone="neutral">{question.category}</StatusBadge>
          <StatusBadge tone="neutral">Revise: {question.relatedTerm}</StatusBadge>
        </div>
        <h3 className="text-base font-semibold leading-snug">{question.prompt}</h3>

        <div className="mt-4 space-y-2">
          {question.options.map((option, oi) => {
            const isCorrect = oi === question.correctIndex;
            const isPicked = oi === picked;
            let cls = "border-border bg-background hover:border-[#C9A87C] hover:bg-[#FAF8F3]";
            if (answered) {
              if (isCorrect) cls = "border-emerald-600 bg-emerald-50 text-emerald-950";
              else if (isPicked) cls = "border-red-500 bg-red-50 text-red-950";
              else cls = "border-border bg-background text-muted-foreground";
            }
            return (
              <button
                key={option}
                type="button"
                onClick={() => pick(oi)}
                disabled={answered}
                className={`flex w-full items-start gap-2 rounded-lg border px-3 py-2.5 text-left text-sm transition ${cls}`}
              >
                <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full border text-[10px] font-bold">
                  {"ABCD"[oi]}
                </span>
                <span className="flex-1 leading-snug">{option}</span>
                {answered && isCorrect && <CheckCircle2 className="h-4 w-4 flex-none" />}
                {answered && isPicked && !isCorrect && <XCircle className="h-4 w-4 flex-none" />}
              </button>
            );
          })}
        </div>

        {answered && (
          <div className="mt-4 rounded-lg p-3" style={{ background: BRAND.paper, border: `1px solid ${BRAND.line}` }}>
            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: BRAND.gold }}>
              {picked === question.correctIndex ? "Correct" : "Not quite"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-foreground/80">{question.explanation}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Revise the card: {question.relatedTerm}</p>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          {answered && (
            <Button size="sm" onClick={next} style={{ background: BRAND.gold }}>
              {idx + 1 < total ? "Next question" : "See results"}
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────
function CommercialRealEstateTermsPage() {
  const [query, setQuery] = useState("");
  const [quiz, setQuiz] = useState<{ category: string | null; attempt: number } | null>(null);
  const { profile, session } = useAuth();
  const queryClient = useQueryClient();
  const userId = session?.user.id ?? profile?.id ?? null;

  // Remove the legacy unscoped quiz-results key so older shared-browser data
  // cannot linger; per-user records live under keyed storage.
  useEffect(() => {
    try {
      window.localStorage.removeItem("mv-cre-terms-quiz-results-v1");
    } catch {
      // storage unavailable
    }
  }, []);

  const progressQ = useQuery({
    queryKey: ["course-lesson-progress", "commercial-real-estate-terms", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_lesson_progress")
        .select("lesson_key")
        .eq("user_id", userId!)
        .eq("course_slug", "commercial-real-estate-terms");
      if (error) throw error;
      return (data ?? []).map((r: { lesson_key: string }) => r.lesson_key);
    },
  });
  const completedTerms = useMemo(() => new Set(progressQ.data ?? []), [progressQ.data]);

  const toggleM = useMutation({
    mutationFn: async (term: CreTerm) => {
      if (!userId) throw new Error("You are not signed in.");
      if (completedTerms.has(term.term)) {
        const { error } = await newTables
          .from("training_course_lesson_progress")
          .delete()
          .eq("user_id", userId)
          .eq("course_slug", "commercial-real-estate-terms")
          .eq("lesson_key", term.term);
        if (error) throw error;
      } else {
        const { error } = await newTables.from("training_course_lesson_progress").insert({
          user_id: userId,
          course_slug: "commercial-real-estate-terms",
          lesson_key: term.term,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["course-lesson-progress"] });
      void queryClient.invalidateQueries({ queryKey: ["training-leaderboard"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard-next-rank-targets"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to update your progress.")),
  });

  const needle = query.trim().toLowerCase();

  const modules = useMemo(
    () =>
      MODULE_ORDER.map((category, i) => ({
        category,
        number: i + 1,
        terms: CRE_TERMS.filter(
          (t) =>
            t.category === category &&
            (!needle || `${t.term} ${t.definition} ${t.example ?? ""}`.toLowerCase().includes(needle)),
        ),
        quiz: CRE_QUIZZES[category] ?? [],
      })).filter((m) => m.terms.length > 0),
    [needle],
  );

  const results = loadResults(userId);
  const quizTotal = MODULE_ORDER.reduce((sum, c) => sum + (CRE_QUIZZES[c]?.length ?? 0), 0);

  const mastery = (() => {
    let got = 0;
    let tot = 0;
    let any = false;
    for (const c of MODULE_ORDER) {
      const len = CRE_QUIZZES[c]?.length ?? 0;
      const r = results[c];
      if (len > 0 && r) {
        any = true;
        got += Math.min(r.best, len);
        tot += len;
      }
    }
    return any && tot > 0 ? Math.round((got / tot) * 100) : null;
  })();

  function openQuiz(category: string | null) {
    setQuiz((q) => ({ category, attempt: (q?.attempt ?? 0) + 1 }));
  }

  if (quiz) {
    return (
      <div className="space-y-6">
        <QuizRunner key={quiz.attempt} category={quiz.category} userId={userId} onExit={() => setQuiz(null)} />
      </div>
    );
  }

  const visibleCount = modules.reduce((sum, m) => sum + m.terms.length, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commercial Real Estate Terms"
        description="A Murivest course in four modules — the commercial-property vocabulary every analyst should know cold, from investment maths and lease structures to market measures and Kenyan tenure. Study the showcase cards, then test yourself."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link to="/app/training">
                <ArrowLeft className="mr-1 h-4 w-4" /> Training dashboard
              </Link>
            </Button>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search terms…"
                className="w-56 pl-8"
              />
            </div>
          </div>
        }
      />

      {/* Hero showcase */}
      <section
        className="overflow-hidden rounded-xl border"
        style={{
          borderColor: BRAND.line,
          background: `linear-gradient(135deg, ${BRAND.green} 0%, ${BRAND.deep} 60%, #24361F 100%)`,
        }}
      >
        <div className="flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: BRAND.goldL }}>
            Murivest Training Academy · Course
          </p>
          <h2 className="mt-1 text-2xl font-bold sm:text-3xl" style={{ color: BRAND.cream }}>
            Commercial Real Estate Terms
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed" style={{ color: BRAND.sand }}>
            The commercial-property vocabulary every Murivest analyst should know cold — investment maths, lease
            structures, market measures and Kenyan tenure, with worked examples and visual showcases on every card.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {[
              `${CRE_TERMS.length} terms`,
              `${MODULE_ORDER.length} modules`,
              `${quizTotal} quiz questions`,
              "Kenyan practice throughout",
            ].map((chip) => (
              <span
                key={chip}
                className="rounded-full px-3 py-1 text-[11px] font-semibold"
                style={{ background: BRAND.dim, color: BRAND.cream }}
              >
                {chip}
              </span>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <Button size="sm" onClick={() => openQuiz(null)} style={{ background: BRAND.gold }}>
              <ClipboardCheck className="mr-1 h-4 w-4" /> Take the full exam
            </Button>
            {mastery !== null && (
              <div className="flex items-center gap-2">
                <div className="h-2 w-28 overflow-hidden rounded-full" style={{ background: BRAND.dim }}>
                  <div className="h-2 rounded-full" style={{ width: `${mastery}%`, background: BRAND.goldL }} />
                </div>
                <span className="flex items-center text-xs font-semibold" style={{ color: BRAND.goldL }}>
                  <Trophy className="mr-1 h-3.5 w-3.5" /> Course mastery {mastery}%
                </span>
              </div>
            )}
            {completedTerms.size > 0 && (
              <span className="flex items-center text-xs font-semibold" style={{ color: BRAND.goldL }}>
                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                {completedTerms.size} of {CRE_TERMS.length} terms learned · +
                {completedTerms.size * CRE_POINTS_PER_LESSON} leaderboard points
              </span>
            )}
          </div>
          </div>
          <CourseThumbnail
            imageUrl="/training/M1/1.png"
            title="Commercial Real Estate Terms"
            category="Property vocabulary"
            className="h-44 w-full shrink-0 rounded-lg border border-white/10 lg:w-80"
          />
        </div>
      </section>

      <p className="text-xs text-muted-foreground">
        Showing {visibleCount} of {CRE_TERMS.length} terms across {MODULE_ORDER.length} modules
        {needle ? ` matching “${query.trim()}”` : ""}
      </p>

      {modules.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No terms match your search.</p>
      ) : (
        modules.map((mod) => {
          const best = results[mod.category];
          const learnedInModule = CRE_TERMS.filter(
            (t) => t.category === mod.category && completedTerms.has(t.term),
          ).length;
          const totalInModule = CRE_TERMS.filter((t) => t.category === mod.category).length;
          return (
            <Panel
              key={mod.category}
              title={`Module ${mod.number} — ${mod.category}`}
              description={`${mod.terms.length} term${mod.terms.length === 1 ? "" : "s"} · ${learnedInModule}/${totalInModule} learned · ${mod.quiz.length} quiz question${mod.quiz.length === 1 ? "" : "s"}`}
            >
              <HtmlShowcase html={CRE_MODULE_INTROS[mod.category]?.illustration ?? ""} className="mb-3" />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {mod.terms.map((t) => (
                  <TermCard
                    key={t.term}
                    term={t}
                    completed={completedTerms.has(t.term)}
                    toggling={toggleM.isPending}
                    onToggle={(term) => toggleM.mutate(term)}
                  />
                ))}
              </div>

              {/* Mandatory module quiz — always below the module content */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <div>
                  <p className="text-sm font-semibold">Module quiz — mandatory</p>
                  <p className="text-xs text-muted-foreground">
                    Pass mark 60% ({Math.ceil(mod.quiz.length * 0.6)} of {mod.quiz.length}). Complete this quiz after
                    working through the module above.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {best && (
                    <StatusBadge tone={best.best >= Math.ceil(mod.quiz.length * 0.6) ? "success" : "warning"}>
                      {best.best >= Math.ceil(mod.quiz.length * 0.6) ? "Passed" : "Not passed yet"} · Best{" "}
                      {Math.min(best.best, mod.quiz.length)}/{mod.quiz.length}
                    </StatusBadge>
                  )}
                  {!best && <StatusBadge tone="warning">Not taken yet</StatusBadge>}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openQuiz(mod.category)}
                    disabled={mod.quiz.length === 0}
                  >
                    <ClipboardCheck className="mr-1 h-4 w-4" />
                    {best ? "Retake module quiz" : "Take module quiz"}
                  </Button>
                </div>
              </div>
            </Panel>
          );
        })
      )}
    </div>
  );
}