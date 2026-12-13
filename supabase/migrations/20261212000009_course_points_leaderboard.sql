-- ============================================================================
-- MURIVEST — ADVANCED COURSES COUNT TOWARD PROGRESS, LEADERBOARD & RANK
--
-- As the company grows, more advanced courses (Commercial Real Estate
-- Terms, administrator-created courses, future leadership/decision-making
-- courses) feed the same academy progress and career-rank systems:
--   * training_course_lesson_progress tracks per-lesson completion for
--     every non-core course (course_slug + lesson_key; CRE terms use the
--     term name, admin-created courses use the lesson id).
--   * training_courses.points_per_lesson (default 10; CRE terms = 5 in
--     code) values each completed lesson.
--   * training_leaderboard now adds course lesson points into
--     total_points — so leaderboard score, in-view rank_number and the
--     client-side resolveRank() promotion targets all include every
--     Murivest Academy course automatically.
-- Apply AFTER 20261212000008_training_courses.sql.
-- ============================================================================

ALTER TABLE public.training_courses ADD COLUMN IF NOT EXISTS points_per_lesson integer NOT NULL DEFAULT 10;

CREATE TABLE IF NOT EXISTS public.training_course_lesson_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_slug text NOT NULL,
  lesson_key text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_slug, lesson_key)
);
CREATE INDEX IF NOT EXISTS training_course_lesson_progress_user_idx
  ON public.training_course_lesson_progress (user_id, course_slug);

GRANT SELECT, INSERT, DELETE ON public.training_course_lesson_progress TO authenticated;
GRANT ALL ON public.training_course_lesson_progress TO service_role;
ALTER TABLE public.training_course_lesson_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "course lesson progress read" ON public.training_course_lesson_progress;
CREATE POLICY "course lesson progress read" ON public.training_course_lesson_progress FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('training.view') OR public.can('training.manage') OR public.can('training.admin') OR public.can('users.view'));
DROP POLICY IF EXISTS "course lesson progress insert own" ON public.training_course_lesson_progress;
CREATE POLICY "course lesson progress insert own" ON public.training_course_lesson_progress FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "course lesson progress delete own" ON public.training_course_lesson_progress;
CREATE POLICY "course lesson progress delete own" ON public.training_course_lesson_progress FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- Leaderboard: advanced-course lesson points now count toward
-- total_points (and therefore score + rank) alongside core modules.
DROP VIEW IF EXISTS public.training_leaderboard;

CREATE VIEW public.training_leaderboard
WITH (security_invoker = false)
AS
WITH staff_roles AS (
  SELECT
    profile.id AS user_id,
    profile.full_name,
    profile.avatar_url,
    COALESCE(role_assignment.role, '') AS role
  FROM public.profiles AS profile
  LEFT JOIN LATERAL (
    SELECT user_role.role::text AS role
    FROM public.user_roles AS user_role
    WHERE user_role.user_id = profile.id
    ORDER BY user_role.created_at DESC
    LIMIT 1
  ) AS role_assignment ON true
  WHERE profile.active = true
),
training_summary AS (
  SELECT
    progress.user_id,
    COUNT(*) FILTER (WHERE progress.status = 'completed')::integer AS modules_complete,
    COUNT(*) FILTER (
      WHERE progress.status = 'completed' AND progress.score >= 95
    )::integer AS perfect_scores,
    COUNT(*) FILTER (
      WHERE progress.status IN ('completed', 'in_progress')
    )::integer AS modules_started,
    COALESCE(
      SUM(
        CASE
          WHEN progress.status = 'completed' THEN
            100
            + CASE WHEN progress.attempts = 1 THEN 50 ELSE 0 END
            + CASE WHEN progress.score >= 95 THEN 25 ELSE 0 END
          WHEN progress.status = 'in_progress' THEN 10
          ELSE 0
        END
      ),
      0
    )::integer AS total_points
  FROM public.training_progress AS progress
  JOIN public.training_modules AS module ON module.id = progress.module_id
  WHERE module.is_active = true
  GROUP BY progress.user_id
),
passed_assessment_days AS (
  SELECT assessment.user_id, assessment.submitted_at::date AS activity_date
  FROM public.training_assessments AS assessment
  WHERE assessment.passed = true
  GROUP BY assessment.user_id, assessment.submitted_at::date
),
ranked_assessment_days AS (
  SELECT
    activity.user_id,
    activity.activity_date,
    ROW_NUMBER() OVER (
      PARTITION BY activity.user_id
      ORDER BY activity.activity_date DESC
    ) AS day_number,
    MAX(activity.activity_date) OVER (PARTITION BY activity.user_id) AS latest_activity
  FROM passed_assessment_days AS activity
),
streak_summary AS (
  SELECT activity.user_id, COUNT(*)::integer AS current_streak
  FROM ranked_assessment_days AS activity
  WHERE activity.latest_activity >= CURRENT_DATE - 1
    AND activity.activity_date = activity.latest_activity - (activity.day_number - 1)::integer
  GROUP BY activity.user_id
),
revenue_summary AS (
  SELECT
    attribution.user_id,
    COALESCE(
      SUM(attribution.attributed_revenue) FILTER (WHERE attribution.status = 'verified'),
      0
    )::numeric(14, 2) AS revenue_generated,
    COUNT(DISTINCT deal.id) FILTER (
      WHERE attribution.status = 'verified' AND deal.stage = 'completed'
    )::integer AS deals_closed
  FROM public.deal_attributions AS attribution
  JOIN public.deals AS deal ON deal.id = attribution.deal_id
  GROUP BY attribution.user_id
),
course_points AS (
  SELECT
    progress.user_id,
    COALESCE(SUM(COALESCE(course.points_per_lesson, 5)), 0)::integer AS course_points,
    COUNT(*)::integer AS lessons_complete
  FROM public.training_course_lesson_progress AS progress
  LEFT JOIN public.training_courses AS course ON course.slug = progress.course_slug
  GROUP BY progress.user_id
),
activity AS (
  SELECT
    staff.user_id,
    staff.full_name,
    staff.avatar_url,
    staff.role,
    (COALESCE(training.total_points, 0) + COALESCE(course_points.course_points, 0)) AS total_points,
    COALESCE(training.modules_complete, 0) AS modules_complete,
    COALESCE(training.perfect_scores, 0) AS perfect_scores,
    COALESCE(streak.current_streak, 0) AS current_streak,
    COALESCE(revenue.revenue_generated, 0)::numeric(14, 2) AS revenue_generated,
    COALESCE(revenue.deals_closed, 0) AS deals_closed
  FROM staff_roles AS staff
  LEFT JOIN training_summary AS training ON training.user_id = staff.user_id
  LEFT JOIN streak_summary AS streak ON streak.user_id = staff.user_id
  LEFT JOIN revenue_summary AS revenue ON revenue.user_id = staff.user_id
  LEFT JOIN course_points AS course_points ON course_points.user_id = staff.user_id
  WHERE (public.can('training.view') OR public.can('training.manage'))
    AND (
      COALESCE(training.modules_started, 0) > 0
      OR COALESCE(revenue.revenue_generated, 0) > 0
      OR staff.role = 'managing_director'
      OR COALESCE(course_points.course_points, 0) > 0
    )
),
scored AS (
  SELECT
    activity.*,
    (
      activity.total_points
      + FLOOR(activity.revenue_generated / 10000)::integer
    )::integer AS leaderboard_score,
    CASE
      WHEN activity.total_points >= 6000 AND activity.revenue_generated >= 50000000 THEN 5
      WHEN activity.total_points >= 3000 AND activity.revenue_generated >= 25000000 THEN 4
      WHEN activity.total_points >= 1500 AND activity.revenue_generated >= 10000000 THEN 3
      WHEN activity.total_points >= 500 AND activity.revenue_generated >= 2500000 THEN 2
      ELSE 1
    END AS rank_number,
    (
      activity.role = 'managing_director'
      OR (
        activity.total_points >= 10000
        AND activity.revenue_generated >= 5000000
      )
    ) AS principal_eligible
  FROM activity
)
SELECT
  scored.user_id,
  scored.full_name,
  scored.avatar_url,
  scored.role,
  scored.total_points,
  scored.modules_complete,
  scored.perfect_scores,
  scored.current_streak,
  scored.revenue_generated,
  scored.deals_closed,
  scored.leaderboard_score,
  CASE
    WHEN scored.role IN ('', 'managing_director', 'secretariat', 'operations_administrator', 'applicant') THEN NULL
    ELSE CASE scored.rank_number
      WHEN 1 THEN 'Associate Capital Analyst'
      WHEN 2 THEN 'Capital Analyst'
      WHEN 3 THEN 'Senior Capital Analyst'
      WHEN 4 THEN 'Capital Manager'
      WHEN 5 THEN 'Senior Capital Manager'
    END
  END AS career_rank,
  scored.principal_eligible,
  CASE
    WHEN scored.role IN ('', 'managing_director', 'secretariat', 'operations_administrator', 'applicant') THEN NULL
    ELSE ROW_NUMBER() OVER (
      PARTITION BY CASE
        WHEN scored.role IN ('', 'managing_director', 'secretariat', 'operations_administrator', 'applicant')
          THEN scored.role
        ELSE 'analyst'
      END
      ORDER BY
        scored.leaderboard_score DESC,
        scored.total_points DESC,
        scored.revenue_generated DESC,
        scored.full_name ASC,
        scored.user_id
    )::integer
  END AS rank
FROM scored;

GRANT SELECT ON public.training_leaderboard TO authenticated;
