-- ============================================================================
-- MURIVEST — MANDATORY MODULE QUIZZES FOR ADMINISTRATOR-CREATED COURSES
--
-- Every module of every Murivest Academy course ends with a mandatory quiz:
--   * core modules  — in-module assessment (unchanged),
--   * CRE Terms     — module quizzes on the course page (unchanged),
--   * added courses — questions authored by administrators here.
--
-- training_course_quiz_questions: admin-authored questions per module.
-- training_course_quiz_results:   each staff member's latest result; a pass
--                                 (>= 60%) is required and records a
--                                 `quiz:<module_id>` lesson-progress row so
--                                 the pass earns the course's
--                                 points_per_lesson like any completed lesson.
-- Apply AFTER 20261212000009_course_points_leaderboard.sql.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.training_course_quiz_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES public.training_course_modules(id) ON DELETE CASCADE,
  question text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  correct_index integer NOT NULL DEFAULT 0,
  explanation text,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS training_course_quiz_questions_module_idx
  ON public.training_course_quiz_questions (module_id, sort_order, created_at);

CREATE TABLE IF NOT EXISTS public.training_course_quiz_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  module_id uuid NOT NULL REFERENCES public.training_course_modules(id) ON DELETE CASCADE,
  course_slug text NOT NULL,
  score integer NOT NULL DEFAULT 0,
  total integer NOT NULL DEFAULT 0,
  passed boolean NOT NULL DEFAULT false,
  completed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, module_id)
);
CREATE INDEX IF NOT EXISTS training_course_quiz_results_user_idx
  ON public.training_course_quiz_results (user_id, course_slug);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_course_quiz_questions TO authenticated;
GRANT ALL ON public.training_course_quiz_questions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_course_quiz_results TO authenticated;
GRANT ALL ON public.training_course_quiz_results TO service_role;

ALTER TABLE public.training_course_quiz_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_course_quiz_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "course quiz questions read" ON public.training_course_quiz_questions;
CREATE POLICY "course quiz questions read" ON public.training_course_quiz_questions FOR SELECT TO authenticated
  USING (public.can('training.view') OR public.can('training.manage') OR public.can('training.admin'));

DROP POLICY IF EXISTS "course quiz questions write admin" ON public.training_course_quiz_questions;
CREATE POLICY "course quiz questions write admin" ON public.training_course_quiz_questions FOR INSERT TO authenticated
  WITH CHECK (public.can('training.admin'));

DROP POLICY IF EXISTS "course quiz questions update admin" ON public.training_course_quiz_questions;
CREATE POLICY "course quiz questions update admin" ON public.training_course_quiz_questions FOR UPDATE TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));

DROP POLICY IF EXISTS "course quiz questions delete admin" ON public.training_course_quiz_questions;
CREATE POLICY "course quiz questions delete admin" ON public.training_course_quiz_questions FOR DELETE TO authenticated
  USING (public.can('training.admin'));

DROP POLICY IF EXISTS "course quiz results read" ON public.training_course_quiz_results;
CREATE POLICY "course quiz results read" ON public.training_course_quiz_results FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('training.view') OR public.can('training.manage') OR public.can('training.admin') OR public.can('users.view'));

DROP POLICY IF EXISTS "course quiz results insert own" ON public.training_course_quiz_results;
CREATE POLICY "course quiz results insert own" ON public.training_course_quiz_results FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "course quiz results update own" ON public.training_course_quiz_results;
CREATE POLICY "course quiz results update own" ON public.training_course_quiz_results FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "course quiz results delete own" ON public.training_course_quiz_results;
CREATE POLICY "course quiz results delete own" ON public.training_course_quiz_results FOR DELETE TO authenticated
  USING (user_id = auth.uid());
