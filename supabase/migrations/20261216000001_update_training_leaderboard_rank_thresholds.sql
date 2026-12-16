-- ============================================================================
-- MURIVEST — UPDATE TRAINING LEADERBOARD VIEW FOR NEW RANK THRESHOLDS
-- Aligns DB view with Career & Compensation Framework v3.2 (Dec 2026)
-- Rank thresholds: 2.5M / 5M / 10M / 25M / 50M / 100M+ (Principal)
-- ============================================================================

DROP VIEW IF EXISTS public.training_leaderboard;

CREATE VIEW public.training_leaderboard
WITH (security_invoker = true) AS
WITH
core_modules AS (
  SELECT
    tm.id                                                                 AS module_id,
    tm.title                                                              AS module_title,
    tm.is_mandatory
  FROM public.training_modules tm
  WHERE tm.is_active
),
core_progress AS (
  SELECT
    tp.user_id,
    COUNT(*) FILTER (WHERE tm.is_mandatory AND tp.status = 'completed')   AS mandatory_complete,
    COUNT(*) FILTER (WHERE tp.status = 'completed')                       AS modules_complete,
    SUM(
      CASE
        WHEN tp.status = 'completed' THEN
          100
          + CASE WHEN tp.attempts = 1 THEN 50 ELSE 0 END
          + CASE WHEN tp.score >= 95 THEN 25 ELSE 0 END
        WHEN tp.status = 'in_progress' THEN 10
        ELSE 0
      END
    )                                                                     AS core_points,
    MAX(tp.completed_at) FILTER (WHERE tp.status = 'completed')           AS last_core_completion
  FROM public.training_progress tp
  JOIN core_modules tm ON tm.module_id = tp.module_id
  GROUP BY tp.user_id
),
course_points AS (
  SELECT
    tclp.user_id,
    SUM(
      COALESCE(tc.points_per_lesson, 10)
    ) AS course_points
  FROM public.training_course_lesson_progress tclp
  JOIN public.training_courses tc ON tc.slug = tclp.course_slug
  GROUP BY tclp.user_id
),
activity AS (
  SELECT
    p.id                                                                 AS user_id,
    p.full_name,
    p.avatar_url,
    p.role,
    p.job_title,
    COALESCE(cp.core_points, 0) + COALESCE(course_points.course_points, 0) AS total_points,
    COALESCE(cp.modules_complete, 0)                                      AS modules_complete,
    COALESCE(cp.mandatory_complete, 0)                                    AS mandatory_complete,
    COALESCE(cp.last_core_completion, p.created_at)                       AS last_core_completion,
    COALESCE(
      (
        SELECT SUM(da.attributed_revenue)::numeric(14, 2)
        FROM public.deal_attributions da
        JOIN public.deals d ON d.id = da.deal_id
        WHERE da.user_id = p.id
          AND da.status = 'verified'
          AND d.stage = 'completed'
      ),
      0
    ) AS revenue_generated,
    (
      SELECT COUNT(*)
      FROM public.deal_attributions da
      JOIN public.deals d ON d.id = da.deal_id
      WHERE da.user_id = p.id
        AND da.status = 'verified'
        AND d.stage = 'completed'
    ) AS deals_closed
  FROM public.profiles p
  LEFT JOIN core_progress cp ON cp.user_id = p.id
  LEFT JOIN course_points ON course_points.user_id = p.id
  WHERE p.id IS NOT NULL
    AND (
      cp.core_points IS NOT NULL
      OR course_points.course_points IS NOT NULL
      OR p.role IN ('managing_director', 'secretariat', 'operations_administrator')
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
      WHEN 6 THEN 'Principal, Capital & Investments'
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
