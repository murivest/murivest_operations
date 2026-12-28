-- ============================================================================
-- MURIVEST - TRAINING PRIVACY, PER-USER POINTS & MANAGING DIRECTOR HIGHEST RANK
-- File: supabase/migrations/20261228000002_training_privacy_and_md_rank.sql
--
-- 1. Personal training records are strictly private to each staff member
--    (own rows, or Managing Director / training.admin for management).
--    Removes the public SELECT policy on training_progress that exposed every
--    staff member's records to every browser.
-- 2. Rebuilds training_leaderboard as an aggregate-only security-definer view
--    so the firm leaderboard still works after personal rows are isolated.
--    Fixes course points (CRE Terms = 5 pts/lesson, not 10) and reads roles
--    from user_roles (profiles.role is legacy/null).
-- 3. Assigns the Managing Director the highest rank, Principal, Capital &
--    Investments, in the leaderboard view.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. PERSONAL TRAINING DATA: OWN ROWS OR TRAINING ADMIN ONLY
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view leaderboard progress" ON public.training_progress;

DROP POLICY IF EXISTS "training_progress read own" ON public.training_progress;
CREATE POLICY "training_progress read own" ON public.training_progress FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('training.admin'));

DROP POLICY IF EXISTS "training_assessments read own" ON public.training_assessments;
CREATE POLICY "training_assessments read own" ON public.training_assessments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('training.admin'));

DROP POLICY IF EXISTS "course quiz results read" ON public.training_course_quiz_results;
CREATE POLICY "course quiz results read" ON public.training_course_quiz_results FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('training.admin'));

DROP POLICY IF EXISTS "course lesson progress read" ON public.training_course_lesson_progress;
CREATE POLICY "course lesson progress read" ON public.training_course_lesson_progress FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('training.admin'));

-- ---------------------------------------------------------------------------
-- 2. LEADERBOARD AGGREGATE VIEW (security definer: reads all rows to rank,
--    exposes only the leaderboard columns, never individual quiz attempts)
-- ---------------------------------------------------------------------------
DROP VIEW IF EXISTS public.training_leaderboard;

CREATE VIEW public.training_leaderboard
WITH (security_invoker = false)
AS
WITH staff_roles AS (
  SELECT
    p.id AS user_id,
    p.full_name,
    p.avatar_url,
    p.job_title,
    COALESCE(latest.role, p.role, '') AS role
  FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT ur.role::text AS role
    FROM public.user_roles ur
    WHERE ur.user_id = p.id
    ORDER BY ur.created_at DESC
    LIMIT 1
  ) latest ON true
  WHERE p.active = true
),
core_modules AS (
  SELECT tm.id AS module_id, tm.is_mandatory
  FROM public.training_modules tm
  WHERE tm.is_active = true
),
core_progress AS (
  SELECT
    tp.user_id,
    COUNT(*) FILTER (WHERE tm.is_mandatory AND tp.status = 'completed')::integer AS mandatory_complete,
    COUNT(*) FILTER (WHERE tp.status = 'completed')::integer AS modules_complete,
    COUNT(*) FILTER (WHERE tp.status = 'completed' AND tp.score = 100)::integer AS perfect_scores,
    COUNT(*) FILTER (WHERE tp.status IN ('completed', 'in_progress'))::integer AS modules_started,
    COALESCE(SUM(
      CASE
        WHEN tp.status = 'completed' THEN
          100
          + CASE WHEN tp.attempts = 1 THEN 50 ELSE 0 END
          + CASE WHEN tp.score >= 95 THEN 25 ELSE 0 END
        WHEN tp.status = 'in_progress' THEN 10
        ELSE 0
      END
    ), 0)::integer AS core_points,
    MAX(tp.completed_at) FILTER (WHERE tp.status = 'completed') AS last_core_completion
  FROM public.training_progress tp
  JOIN core_modules tm ON tm.module_id = tp.module_id
  GROUP BY tp.user_id
),
passed_assessment_days AS (
  SELECT assessment.user_id, assessment.submitted_at::date AS activity_date
  FROM public.training_assessments assessment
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
  FROM passed_assessment_days activity
),
streak_summary AS (
  SELECT activity.user_id, COUNT(*)::integer AS current_streak
  FROM ranked_assessment_days activity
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
  FROM public.deal_attributions attribution
  JOIN public.deals deal ON deal.id = attribution.deal_id
  GROUP BY attribution.user_id
),
course_points AS (
  SELECT
    progress.user_id,
    COALESCE(SUM(
      CASE
        WHEN progress.course_slug = 'commercial-real-estate-terms' THEN 5
        ELSE COALESCE(course.points_per_lesson, 10)
      END
    ), 0)::integer AS course_points,
    COUNT(*)::integer AS lessons_complete
  FROM public.training_course_lesson_progress progress
  LEFT JOIN public.training_courses course ON course.slug = progress.course_slug
  GROUP BY progress.user_id
),
activity AS (
  SELECT
    staff.user_id,
    staff.full_name,
    staff.avatar_url,
    staff.job_title,
    staff.role,
    (COALESCE(cp.core_points, 0) + COALESCE(courses.course_points, 0))::integer AS total_points,
    COALESCE(cp.modules_complete, 0) AS modules_complete,
    COALESCE(cp.mandatory_complete, 0) AS mandatory_complete,
    COALESCE(cp.perfect_scores, 0) AS perfect_scores,
    COALESCE(streak.current_streak, 0) AS current_streak,
    COALESCE(cp.last_core_completion, CURRENT_DATE::timestamptz) AS last_core_completion,
    COALESCE(rev.revenue_generated, 0)::numeric(14, 2) AS revenue_generated,
    COALESCE(rev.deals_closed, 0) AS deals_closed
  FROM staff_roles staff
  LEFT JOIN core_progress cp ON cp.user_id = staff.user_id
  LEFT JOIN streak_summary streak ON streak.user_id = staff.user_id
  LEFT JOIN revenue_summary rev ON rev.user_id = staff.user_id
  LEFT JOIN course_points courses ON courses.user_id = staff.user_id
  WHERE
    COALESCE(cp.modules_started, 0) > 0
    OR COALESCE(courses.course_points, 0) > 0
    OR COALESCE(rev.revenue_generated, 0) > 0
    OR staff.role IN ('managing_director', 'secretariat', 'operations_administrator')
),
scored AS (
  SELECT
    activity.*,
    (activity.total_points + FLOOR(activity.revenue_generated / 10000)::integer)::integer AS leaderboard_score,
    CASE
      WHEN activity.role = 'managing_director' THEN 6
      WHEN activity.total_points >= 10000 AND activity.revenue_generated >= 50000000 THEN 6
      WHEN activity.total_points >= 6000 AND activity.revenue_generated >= 25000000 THEN 5
      WHEN activity.total_points >= 3000 AND activity.revenue_generated >= 10000000 THEN 4
      WHEN activity.total_points >= 1500 AND activity.revenue_generated >= 5000000 THEN 3
      WHEN activity.total_points >= 500 AND activity.revenue_generated >= 2500000 THEN 2
      ELSE 1
    END AS rank_number,
    (
      activity.role = 'managing_director'
      OR (
        activity.total_points >= 10000
        AND activity.revenue_generated >= 100000000
      )
    ) AS principal_eligible
  FROM activity
)
SELECT
  scored.user_id,
  scored.full_name,
  scored.avatar_url,
  scored.role,
  scored.job_title,
  scored.total_points,
  scored.modules_complete,
  scored.mandatory_complete,
  scored.perfect_scores,
  scored.current_streak,
  scored.revenue_generated,
  scored.deals_closed,
  scored.leaderboard_score,
  CASE
    WHEN scored.role = 'managing_director' THEN 'Principal, Capital & Investments'
    WHEN scored.role IN ('', 'secretariat', 'operations_administrator', 'applicant') THEN NULL
    ELSE CASE scored.rank_number
      WHEN 1 THEN 'Associate Capital Analyst'
      WHEN 2 THEN 'Capital Analyst'
      WHEN 3 THEN 'Senior Capital Analyst'
      WHEN 4 THEN 'Capital Manager'
      WHEN 5 THEN 'Senior Capital Manager'
      WHEN 6 THEN 'Principal, Capital & Investments'
    END
  END AS career_rank,
  scored.principal_eligible,
  CASE
    WHEN scored.role = 'managing_director' THEN 1
    WHEN scored.role IN ('', 'secretariat', 'operations_administrator', 'applicant') THEN NULL
    ELSE ROW_NUMBER() OVER (
      PARTITION BY CASE
        WHEN scored.role IN ('', 'secretariat', 'operations_administrator', 'applicant')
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

REVOKE ALL ON public.training_leaderboard FROM PUBLIC, anon;
GRANT SELECT ON public.training_leaderboard TO authenticated;

SELECT 'training privacy and managing director rank applied' AS note;
