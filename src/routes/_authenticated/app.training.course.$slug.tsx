// src/routes/_authenticated/app.training.course.$slug.tsx
// Administrator-created course page (/app/training/course/$slug).
// Courses are created from the Training dashboard ("Add a course");
// on this page administrators add modules and lessons. Staff read.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, BadgeCheck, CheckCircle2, ChevronRight, ClipboardCheck, Plus, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { newTables } from "@/lib/queries";
import { friendlyError } from "@/lib/format";
import { CourseThumbnail } from "@/components/app/CourseThumbnail";
import { VideoEmbed } from "@/components/training/VideoEmbed";
import { EmptyState, Field, PageHeader, Panel, StatusBadge } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_authenticated/app/training/course/$slug")({
  component: GenericCoursePage,
});

type CourseModule = {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  video_url?: string | null;
  video_caption?: string | null;
};
type CourseLesson = { id: string; module_id: string; title: string; body: string | null };
type QuizQuestion = {
  id: string;
  module_id: string;
  question: string;
  options: string[];
  correct_index: number;
  explanation: string | null;
};
type QuizResultRow = { module_id: string; score: number; total: number; passed: boolean };

const QUIZ_PASS_MARK = 0.6;

function normalizeQuestions(rows: unknown): QuizQuestion[] {
  return (Array.isArray(rows) ? rows : []).map((r) => {
    const row = r as QuizQuestion & { options: unknown };
    const rawOptions = Array.isArray(row.options) ? row.options : [];
    return { ...row, options: rawOptions.map((o) => String(o)) };
  });
}

// ── Mandatory module quiz runner (shown below the module's lessons) ──
function QuizRunner({
  questions,
  onExit,
  onFinish,
}: {
  questions: QuizQuestion[];
  onExit: () => void;
  onFinish: (score: number) => void;
}) {
  const [idx, setIdx] = useState(0);
  const [picks, setPicks] = useState<Record<number, number>>({});
  const [finished, setFinished] = useState(false);
  const total = questions.length;
  const question = questions[Math.min(idx, Math.max(total - 1, 0))];
  const picked = picks[idx];
  const answered = picked !== undefined;
  const score = questions.reduce((sum, q, i) => sum + (picks[i] === q.correct_index ? 1 : 0), 0);
  const passed = total > 0 && score >= Math.ceil(total * QUIZ_PASS_MARK);

  if (total === 0 || !question) {
    return (
      <div className="rounded-lg border border-border bg-background p-4 text-center text-sm text-muted-foreground">
        No quiz questions are available for this module yet.
      </div>
    );
  }

  if (finished) {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-background p-5 text-center">
        <p className="text-3xl font-bold">
          {score}/{total}
        </p>
        <p className="text-sm font-semibold">{passed ? "Passed — module quiz complete." : "Not passed yet — retake the quiz to complete this module."}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setIdx(0);
              setPicks({});
              setFinished(false);
            }}
          >
            Retake
          </Button>
          <Button size="sm" onClick={onExit}>
            Back to module
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-lg border border-border bg-background p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={onExit}>
          <ArrowLeft className="mr-1 h-4 w-4" /> Exit quiz
        </Button>
        <span className="text-xs font-semibold text-muted-foreground">
          Mandatory module quiz · Question {idx + 1} of {total} · Score {score}
        </span>
      </div>
      <h3 className="text-base font-semibold leading-snug">{question.question}</h3>
      <div className="space-y-2">
        {question.options.map((option, oi) => {
          const isCorrect = oi === question.correct_index;
          const isPicked = oi === picked;
          let cls = "border-border hover:border-primary/50";
          if (answered && isCorrect) cls = "border-emerald-600 bg-emerald-50 text-emerald-950";
          else if (answered && isPicked) cls = "border-red-500 bg-red-50 text-red-950";
          else if (answered) cls = "border-border text-muted-foreground";
          return (
            <button
              key={`${oi}-${option}`}
              type="button"
              disabled={answered}
              onClick={() => setPicks((prev) => ({ ...prev, [idx]: oi }))}
              className={`flex w-full items-start gap-2 rounded-lg border px-3 py-2.5 text-left text-sm transition ${cls}`}
            >
              <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full border text-[10px] font-bold">
                {"ABCDE"[oi] ?? oi + 1}
              </span>
              <span className="flex-1 leading-snug">{option}</span>
              {answered && isCorrect && <CheckCircle2 className="h-4 w-4 flex-none" />}
              {answered && isPicked && !isCorrect && <XCircle className="h-4 w-4 flex-none" />}
            </button>
          );
        })}
      </div>
      {answered && question.explanation ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-xs leading-relaxed text-foreground/80">{question.explanation}</p>
      ) : null}
      {answered && (
        <div className="flex justify-end">
          <Button
            size="sm"
            onClick={() => {
              if (idx + 1 < total) {
                setIdx(idx + 1);
              } else {
                onFinish(score);
                setFinished(true);
              }
            }}
          >
            {idx + 1 < total ? "Next question" : "See result"}
            <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

function GenericCoursePage() {
  const { slug } = Route.useParams();
  const { can, profile } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = can("training.admin");
  const userId = profile?.id ?? null;

  const [moduleTitle, setModuleTitle] = useState("");
  const [moduleDescription, setModuleDescription] = useState("");
  const [videoDrafts, setVideoDrafts] = useState<Record<string, string>>({});
  const [lessonDrafts, setLessonDrafts] = useState<Record<string, { title: string; body: string }>>({});
  const [pointsDraft, setPointsDraft] = useState("");
  const [imageDraft, setImageDraft] = useState("");
  const [quizDrafts, setQuizDrafts] = useState<
    Record<string, { question: string; options: string[]; correct: string; explanation: string }>
  >({});
  const [quizModuleId, setQuizModuleId] = useState<string | null>(null);

  const courseQ = useQuery({
    queryKey: ["training-course", slug],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_courses")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      return data as {
        id: string;
        title: string;
        description: string | null;
        category: string | null;
        points_per_lesson?: number;
        image_url?: string | null;
      } | null;
    },
  });

  const courseId = courseQ.data?.id;

  const modulesQ = useQuery({
    queryKey: ["training-course-modules", courseId],
    enabled: !!courseId,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_modules")
        .select("*")
        .eq("course_id", courseId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CourseModule[];
    },
  });

  const moduleIds = (modulesQ.data ?? []).map((m) => m.id);

  const lessonsQ = useQuery({
    queryKey: ["training-course-lessons", courseId],
    enabled: moduleIds.length > 0,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_lessons")
        .select("*")
        .in("module_id", moduleIds)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CourseLesson[];
    },
  });

  const progressQ = useQuery({
    queryKey: ["course-lesson-progress", slug, userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_lesson_progress")
        .select("lesson_key")
        .eq("user_id", userId!)
        .eq("course_slug", slug);
      if (error) throw error;
      return (data ?? []).map((r: { lesson_key: string }) => r.lesson_key);
    },
  });
  const completedLessons = useMemo(() => new Set(progressQ.data ?? []), [progressQ.data]);

  const toggleLesson = useMutation({
    mutationFn: async (lesson: CourseLesson) => {
      if (!userId) throw new Error("You are not signed in.");
      if (completedLessons.has(lesson.id)) {
        const { error } = await newTables
          .from("training_course_lesson_progress")
          .delete()
          .eq("user_id", userId)
          .eq("course_slug", slug)
          .eq("lesson_key", lesson.id);
        if (error) throw error;
      } else {
        const { error } = await newTables.from("training_course_lesson_progress").insert({
          user_id: userId,
          course_slug: slug,
          lesson_key: lesson.id,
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

  const savePoints = useMutation({
    mutationFn: async () => {
      if (!courseId) throw new Error("Course not loaded.");
      const value = Number(pointsDraft);
      if (!Number.isFinite(value) || value < 0) throw new Error("Enter a valid points value (0 or more).");
      const { error } = await newTables
        .from("training_courses")
        .update({ points_per_lesson: Math.round(value) })
        .eq("id", courseId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Points per lesson saved.");
      void queryClient.invalidateQueries({ queryKey: ["training-course", slug] });
      void queryClient.invalidateQueries({ queryKey: ["training-courses"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save points per lesson.")),
  });

  const saveImage = useMutation({
    mutationFn: async () => {
      if (!courseId) throw new Error("Course not loaded.");
      const { error } = await newTables
        .from("training_courses")
        .update({ image_url: imageDraft.trim() || null })
        .eq("id", courseId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Cover image saved.");
      void queryClient.invalidateQueries({ queryKey: ["training-course", slug] });
      void queryClient.invalidateQueries({ queryKey: ["training-courses"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save the cover image.")),
  });

  const addQuestion = useMutation({
    mutationFn: async (moduleId: string) => {
      const draft = quizDraftFor(moduleId);
      const options = draft.options.map((o) => o.trim()).filter(Boolean);
      if (!draft.question.trim()) throw new Error("Enter a quiz question.");
      if (options.length < 2) throw new Error("Enter at least two answer options.");
      const correct = Number(draft.correct) - 1;
      if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) {
        throw new Error("Set the correct answer number between 1 and the number of options.");
      }
      const { error } = await newTables.from("training_course_quiz_questions").insert({
        module_id: moduleId,
        question: draft.question.trim(),
        options,
        correct_index: correct,
        explanation: draft.explanation.trim(),
        sort_order: (quizQuestionsQ.data ?? []).filter((q) => q.module_id === moduleId).length,
        created_by: userId,
      });
      if (error) throw error;
    },
    onSuccess: (_d, moduleId) => {
      toast.success("Quiz question added.");
      setQuizDrafts((prev) => ({
        ...prev,
        [moduleId]: { question: "", options: ["", "", "", ""], correct: "1", explanation: "" },
      }));
      invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to add the quiz question.")),
  });

  const submitQuiz = useMutation({
    mutationFn: async ({ moduleId, score, total }: { moduleId: string; score: number; total: number }) => {
      if (!userId) throw new Error("You are not signed in.");
      const passed = total > 0 && score >= Math.ceil(total * QUIZ_PASS_MARK);
      const { error } = await newTables
        .from("training_course_quiz_results")
        .upsert(
          { user_id: userId, module_id: moduleId, course_slug: slug, score, total, passed },
          { onConflict: "user_id,module_id" },
        );
      if (error) throw error;
      if (passed) {
        // A passed quiz earns the course's points-per-lesson like a completed lesson.
        const { error: pErr } = await newTables
          .from("training_course_lesson_progress")
          .upsert(
            { user_id: userId, course_slug: slug, lesson_key: `quiz:${moduleId}` },
            { onConflict: "user_id,course_slug,lesson_key", ignoreDuplicates: true },
          );
        if (pErr) throw pErr;
      }
      return passed;
    },
    onSuccess: (passed) => {
      toast.success(passed ? "Module quiz passed." : "Quiz result saved — pass mark is 60%.");
      void queryClient.invalidateQueries({ queryKey: ["course-quiz-results"] });
      void queryClient.invalidateQueries({ queryKey: ["course-lesson-progress"] });
      void queryClient.invalidateQueries({ queryKey: ["training-leaderboard"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard-next-rank-targets"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save your quiz result.")),
  });

  const quizQuestionsQ = useQuery({
    queryKey: ["training-course-quiz-questions", courseId],
    enabled: moduleIds.length > 0,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_quiz_questions")
        .select("*")
        .in("module_id", moduleIds)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return normalizeQuestions(data);
    },
  });

  const quizResultsQ = useQuery({
    queryKey: ["course-quiz-results", slug, userId],
    enabled: !!userId && moduleIds.length > 0,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("training_course_quiz_results")
        .select("module_id, score, total, passed")
        .eq("user_id", userId!)
        .in("module_id", moduleIds);
      if (error) throw error;
      return (data ?? []) as QuizResultRow[];
    },
  });

  const quizDraftFor = (moduleId: string) =>
    quizDrafts[moduleId] ?? { question: "", options: ["", "", "", ""], correct: "1", explanation: "" };

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["training-course-modules", courseId] });
    queryClient.invalidateQueries({ queryKey: ["training-course-lessons", courseId] });
    queryClient.invalidateQueries({ queryKey: ["training-course-modules"] });
    queryClient.invalidateQueries({ queryKey: ["training-course-quiz-questions", courseId] });
    queryClient.invalidateQueries({ queryKey: ["course-quiz-results"] });
  }

  const saveModuleVideo = useMutation({
    mutationFn: async ({ moduleId, videoUrl }: { moduleId: string; videoUrl: string }) => {
      const { error } = await newTables
        .from("training_course_modules")
        .update({ video_url: videoUrl.trim() || null, updated_at: new Date().toISOString() })
        .eq("id", moduleId);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      toast.success("Module video link saved.");
      setVideoDrafts((prev) => ({ ...prev, [vars.moduleId]: vars.videoUrl.trim() }));
      invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save the module video link.")),
  });

  const addModule = useMutation({
    mutationFn: async () => {
      if (!courseId) throw new Error("Course not loaded.");
      if (!moduleTitle.trim()) throw new Error("Enter a module title.");
      const { error } = await newTables.from("training_course_modules").insert({
        course_id: courseId,
        title: moduleTitle.trim(),
        description: moduleDescription.trim(),
        sort_order: (modulesQ.data ?? []).length,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Module added.");
      setModuleTitle("");
      setModuleDescription("");
      invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to add the module.")),
  });

  const addLesson = useMutation({
    mutationFn: async (moduleId: string) => {
      const draft = lessonDrafts[moduleId];
      if (!draft?.title.trim()) throw new Error("Enter a lesson title.");
      const { error } = await newTables.from("training_course_lessons").insert({
        module_id: moduleId,
        title: draft.title.trim(),
        body: draft.body.trim(),
        sort_order: (lessonsQ.data ?? []).filter((l) => l.module_id === moduleId).length,
      });
      if (error) throw error;
    },
    onSuccess: (_d, moduleId) => {
      toast.success("Lesson added.");
      setLessonDrafts((prev) => ({ ...prev, [moduleId]: { title: "", body: "" } }));
      invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to add the lesson.")),
  });

  const removeRow = useMutation({
    mutationFn: async ({ table, id }: { table: "training_course_modules" | "training_course_lessons" | "training_course_quiz_questions"; id: string }) => {
      const { data, error } = await newTables.from(table).delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("No record was deleted — administrator access required.");
    },
    onSuccess: () => {
      toast.success("Deleted.");
      invalidate();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to delete.")),
  });

  if (courseQ.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading course…</p>;
  }

  if (courseQ.isError || !courseQ.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Course not found" description="This course may have been removed." />
        <EmptyState
          message="This course does not exist."
          hint="Return to the Training dashboard to browse all courses."
        />
      </div>
    );
  }

  const course = courseQ.data;
  const modules = modulesQ.data ?? [];
  const lessons = lessonsQ.data ?? [];
  const pointsPerLesson = course.points_per_lesson ?? 10;
  const doneCount = lessons.filter((l) => completedLessons.has(l.id)).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={course.title}
        description={course.description || "Course modules and lessons."}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {course.category ? <StatusBadge tone="neutral">{course.category}</StatusBadge> : null}
            <Button asChild size="sm" variant="outline">
              <Link to="/app/training">
                <ArrowLeft className="mr-1 h-4 w-4" /> Training dashboard
              </Link>
            </Button>
          </div>
        }
      />

      <CourseThumbnail
        imageUrl={course.image_url}
        title={course.title}
        category={course.category}
        className="h-44 w-full rounded-xl border border-border sm:h-52"
      />

      {lessons.length > 0 && (
        <p className="text-sm text-muted-foreground">
          You have completed{" "}
          <span className="font-semibold text-foreground">
            {doneCount} of {lessons.length} lessons
          </span>{" "}
          in this course — worth{" "}
          <span className="font-semibold text-foreground">{doneCount * pointsPerLesson} points</span> toward your
          Murivest Academy total, leaderboard score and rank.
        </p>
      )}

      {isAdmin && (
        <Panel
          title="Course points & cover image"
          description="Leaderboard points awarded for each lesson a staff member marks complete in this course, and the cover shown on the course card and page hero."
        >
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Points per lesson">
              <Input
                type="number"
                min={0}
                value={pointsDraft}
                onChange={(e) => setPointsDraft(e.target.value)}
                placeholder={String(pointsPerLesson)}
                className="w-40"
              />
            </Field>
            <Button variant="outline" onClick={() => savePoints.mutate()} disabled={savePoints.isPending}>
              {savePoints.isPending ? "Saving…" : "Save points"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Currently {pointsPerLesson} point{pointsPerLesson === 1 ? "" : "s"} per completed lesson.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-border pt-4">
            <Field label="Cover image URL">
              <Input
                type="url"
                value={imageDraft}
                onChange={(e) => setImageDraft(e.target.value)}
                placeholder={course.image_url ?? "https://… (leave empty for the branded default)"}
                className="w-80 max-w-full"
              />
            </Field>
            <Button variant="outline" onClick={() => saveImage.mutate()} disabled={saveImage.isPending}>
              {saveImage.isPending ? "Saving…" : "Save cover"}
            </Button>
            <p className="text-xs text-muted-foreground">
              {course.image_url ? "A cover image is set." : "Using the branded Murivest cover."}
            </p>
          </div>
        </Panel>
      )}

      {isAdmin && (
        <Panel
          title="Add a module"
          description="Administrators: add a module to this course, then add its lessons inside the module card."
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="Module title *">
              <Input
                value={moduleTitle}
                onChange={(e) => setModuleTitle(e.target.value)}
                placeholder="e.g. Market Fundamentals"
              />
            </Field>
            <Field label="Module description">
              <Input
                value={moduleDescription}
                onChange={(e) => setModuleDescription(e.target.value)}
                placeholder="Short summary of this module"
              />
            </Field>
            <Button onClick={() => addModule.mutate()} disabled={addModule.isPending}>
              <Plus className="mr-1 h-4 w-4" /> {addModule.isPending ? "Adding…" : "Add module"}
            </Button>
          </div>
        </Panel>
      )}

      {modules.length === 0 ? (
        <EmptyState
          message="No modules yet."
          hint={isAdmin ? "Use “Add a module” above to build this course." : "Modules will appear here once added."}
        />
      ) : (
        modules.map((mod, i) => {
          const modLessons = lessons.filter((l) => l.module_id === mod.id);
          const modDone = modLessons.filter((l) => completedLessons.has(l.id)).length;
          const draft = lessonDrafts[mod.id] ?? { title: "", body: "" };
          const modQuestions = (quizQuestionsQ.data ?? []).filter((q) => q.module_id === mod.id);
          const modResult = (quizResultsQ.data ?? []).find((r) => r.module_id === mod.id);
          const qDraft = quizDraftFor(mod.id);
          const quizActive = quizModuleId === mod.id;
          return (
            <Panel
              key={mod.id}
              title={`Module ${i + 1} — ${mod.title}`}
              description={`${mod.description ? `${mod.description} · ` : ""}${modDone}/${modLessons.length} lessons complete`}
              actions={
                isAdmin ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => {
                      if (window.confirm(`Delete module “${mod.title}” and its lessons?`)) {
                        removeRow.mutate({ table: "training_course_modules", id: mod.id });
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete module
                  </Button>
                ) : undefined
              }
            >
              <VideoEmbed
                url={mod.video_url}
                title={`${mod.title} - video illustration`}
                description={mod.video_caption}
                className="mb-4"
              />

              {isAdmin ? (
                <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-muted/30 p-3">
                  <Field
                    label="YouTube unlisted video link"
                    hint="Paste the unlisted YouTube link for this module. The player uses rel=0 and privacy-enhanced youtube-nocookie embedding to reduce suggested-video distractions."
                    className="min-w-[260px] flex-1"
                  >
                    <Input
                      value={videoDrafts[mod.id] ?? mod.video_url ?? ""}
                      onChange={(e) => setVideoDrafts((prev) => ({ ...prev, [mod.id]: e.target.value }))}
                      placeholder="https://youtu.be/xxxxxxxxxxx"
                    />
                  </Field>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saveModuleVideo.isPending}
                    onClick={() =>
                      saveModuleVideo.mutate({
                        moduleId: mod.id,
                        videoUrl: videoDrafts[mod.id] ?? mod.video_url ?? "",
                      })
                    }
                  >
                    {saveModuleVideo.isPending ? "Saving…" : "Save video link"}
                  </Button>
                </div>
              ) : null}

              {modLessons.length === 0 ? (
                <p className="text-sm text-muted-foreground">No lessons in this module yet.</p>
              ) : (
                <div className="space-y-3">
                  {modLessons.map((lesson, li) => (
                    <div key={lesson.id} className="rounded-lg border border-border bg-background p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold">
                          {li + 1}. {lesson.title}
                        </h3>
                        <div className="flex flex-none items-center gap-1">
                          {completedLessons.has(lesson.id) ? (
                            <Button
                              size="sm"
                              variant="default"
                              className="h-7 px-2 text-xs"
                              disabled={toggleLesson.isPending}
                              onClick={() => toggleLesson.mutate(lesson)}
                            >
                              <BadgeCheck className="mr-1 h-3.5 w-3.5" /> Completed · +{pointsPerLesson} pts
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs"
                              disabled={toggleLesson.isPending}
                              onClick={() => toggleLesson.mutate(lesson)}
                            >
                              Mark complete · +{pointsPerLesson} pts
                            </Button>
                          )}
                          {isAdmin && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2 text-xs text-destructive hover:text-destructive"
                              onClick={() => {
                                if (window.confirm(`Delete lesson “${lesson.title}”?`)) {
                                  removeRow.mutate({ table: "training_course_lessons", id: lesson.id });
                                }
                              }}
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </Button>
                          )}
                        </div>
                      </div>
                      {lesson.body ? (
                        <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                          {lesson.body}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {isAdmin && (
                <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <Field label="Lesson title *">
                    <Input
                      value={draft.title}
                      onChange={(e) =>
                        setLessonDrafts((prev) => ({ ...prev, [mod.id]: { ...draft, title: e.target.value } }))
                      }
                      placeholder="Lesson title"
                    />
                  </Field>
                  <Field label="Lesson content">
                    <Textarea
                      value={draft.body}
                      onChange={(e) =>
                        setLessonDrafts((prev) => ({ ...prev, [mod.id]: { ...draft, body: e.target.value } }))
                      }
                      placeholder="Lesson text…"
                      rows={2}
                    />
                  </Field>
                  <Button
                    variant="outline"
                    onClick={() => addLesson.mutate(mod.id)}
                    disabled={addLesson.isPending}
                  >
                    <Plus className="mr-1 h-4 w-4" /> Add lesson
                  </Button>
                </div>
              )}

              {/* Mandatory module quiz — always below the module's lessons */}
              <div className="mt-4 border-t border-border pt-4">
                {quizActive ? (
                  <QuizRunner
                    key={`${mod.id}-${modQuestions.length}`}
                    questions={modQuestions}
                    onExit={() => setQuizModuleId(null)}
                    onFinish={(score) =>
                      submitQuiz.mutate({ moduleId: mod.id, score, total: modQuestions.length })
                    }
                  />
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold">Module quiz — mandatory</p>
                        <p className="text-xs text-muted-foreground">
                          {modQuestions.length > 0
                            ? `Pass mark 60% (${Math.ceil(modQuestions.length * QUIZ_PASS_MARK)} of ${modQuestions.length}). Complete this quiz after the lessons above — passing earns +${pointsPerLesson} pts.`
                            : "This module's quiz will appear here once an administrator adds questions."}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {modResult ? (
                          <StatusBadge tone={modResult.passed ? "success" : "warning"}>
                            {modResult.passed ? "Passed" : "Not passed yet"} · {modResult.score}/{modResult.total}
                          </StatusBadge>
                        ) : modQuestions.length > 0 ? (
                          <StatusBadge tone="warning">Not taken yet</StatusBadge>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setQuizModuleId(mod.id)}
                          disabled={modQuestions.length === 0}
                        >
                          <ClipboardCheck className="mr-1 h-4 w-4" />
                          {modResult ? "Retake module quiz" : "Take module quiz"}
                        </Button>
                      </div>
                    </div>

                    {isAdmin && (
                      <div className="mt-4 space-y-3 rounded-lg bg-muted/40 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Administrator — quiz questions ({modQuestions.length})
                        </p>
                        {modQuestions.map((q, qi) => (
                          <div key={q.id} className="flex items-start justify-between gap-2 text-sm">
                            <p>
                              <span className="font-medium">
                                {qi + 1}. {q.question}
                              </span>{" "}
                              <span className="text-xs text-muted-foreground">
                                (correct: {q.options[q.correct_index] ?? "—"})
                              </span>
                            </p>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 flex-none px-2 text-xs text-destructive hover:text-destructive"
                              onClick={() => {
                                if (window.confirm("Delete this quiz question?")) {
                                  removeRow.mutate({ table: "training_course_quiz_questions", id: q.id });
                                }
                              }}
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </Button>
                          </div>
                        ))}
                        <div className="grid gap-3">
                          <Field label="Question *">
                            <Input
                              value={qDraft.question}
                              onChange={(e) =>
                                setQuizDrafts((prev) => ({ ...prev, [mod.id]: { ...qDraft, question: e.target.value } }))
                              }
                              placeholder="Quiz question"
                            />
                          </Field>
                          <div className="grid gap-3 sm:grid-cols-2">
                            {qDraft.options.map((opt, oi) => (
                              <Field key={oi} label={`Option ${oi + 1}`}>
                                <Input
                                  value={opt}
                                  onChange={(e) =>
                                    setQuizDrafts((prev) => ({
                                      ...prev,
                                      [mod.id]: {
                                        ...qDraft,
                                        options: qDraft.options.map((o, i) => (i === oi ? e.target.value : o)),
                                      },
                                    }))
                                  }
                                  placeholder={`Option ${oi + 1}`}
                                />
                              </Field>
                            ))}
                          </div>
                          <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
                            <Field label="Correct option #">
                              <Input
                                type="number"
                                min={1}
                                max={Math.max(1, qDraft.options.length)}
                                value={qDraft.correct}
                                onChange={(e) =>
                                  setQuizDrafts((prev) => ({ ...prev, [mod.id]: { ...qDraft, correct: e.target.value } }))
                                }
                              />
                            </Field>
                            <Field label="Explanation (shown after answering)">
                              <Input
                                value={qDraft.explanation}
                                onChange={(e) =>
                                  setQuizDrafts((prev) => ({
                                    ...prev,
                                    [mod.id]: { ...qDraft, explanation: e.target.value },
                                  }))
                                }
                                placeholder="Why the correct answer is correct"
                              />
                            </Field>
                            <Button variant="outline" onClick={() => addQuestion.mutate(mod.id)} disabled={addQuestion.isPending}>
                              <Plus className="mr-1 h-4 w-4" /> Add question
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </Panel>
          );
        })
      )}
    </div>
  );
}
