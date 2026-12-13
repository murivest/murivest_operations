-- ============================================================================
-- MURIVEST — ADMINISTRATOR-CREATED TRAINING COURSES
--
-- Beyond the built-in Murivest Training Academy course (/app/training/academy)
-- and the Commercial Real Estate Terms course
-- (/app/training/commercial-real-estate-terms), administrators can create
-- new courses from the Training dashboard ("Add a course" card, gated by
-- training.admin). Each course appears as its own clickable course card and
-- opens at /app/training/course/$slug, where the administrator adds modules
-- and lessons. Training Murivest Academy metrics are unaffected.
--   * Read: training viewers/managers/admins.
--   * Write (create courses/modules/lessons, delete): training.admin only.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.training_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'General',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS training_courses_slug_idx ON public.training_courses (slug);

CREATE TABLE IF NOT EXISTS public.training_course_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.training_courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS training_course_modules_course_idx
  ON public.training_course_modules (course_id, sort_order);

CREATE TABLE IF NOT EXISTS public.training_course_lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES public.training_course_modules(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS training_course_lessons_module_idx
  ON public.training_course_lessons (module_id, sort_order);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_courses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_course_modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_course_lessons TO authenticated;
GRANT ALL ON public.training_courses TO service_role;
GRANT ALL ON public.training_course_modules TO service_role;
GRANT ALL ON public.training_course_lessons TO service_role;

ALTER TABLE public.training_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_course_lessons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "training courses read" ON public.training_courses;
CREATE POLICY "training courses read" ON public.training_courses FOR SELECT TO authenticated
  USING (public.can('training.view') OR public.can('training.manage') OR public.can('training.admin'));
DROP POLICY IF EXISTS "training courses admin write" ON public.training_courses;
CREATE POLICY "training courses admin write" ON public.training_courses FOR ALL TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));

DROP POLICY IF EXISTS "training course modules read" ON public.training_course_modules;
CREATE POLICY "training course modules read" ON public.training_course_modules FOR SELECT TO authenticated
  USING (public.can('training.view') OR public.can('training.manage') OR public.can('training.admin'));
DROP POLICY IF EXISTS "training course modules admin write" ON public.training_course_modules;
CREATE POLICY "training course modules admin write" ON public.training_course_modules FOR ALL TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));

DROP POLICY IF EXISTS "training course lessons read" ON public.training_course_lessons;
CREATE POLICY "training course lessons read" ON public.training_course_lessons FOR SELECT TO authenticated
  USING (public.can('training.view') OR public.can('training.manage') OR public.can('training.admin'));
DROP POLICY IF EXISTS "training course lessons admin write" ON public.training_course_lessons;
CREATE POLICY "training course lessons admin write" ON public.training_course_lessons FOR ALL TO authenticated
  USING (public.can('training.admin')) WITH CHECK (public.can('training.admin'));
