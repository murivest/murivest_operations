-- ============================================================================
-- MURIVEST - PASSPORT PHOTO AS PROFILE PHOTO
--
-- The passport photo uploaded on the engagement form doubles as the staff
-- member's profile photo:
--   1. profiles.avatar_url holds the public profile-photo URL.
--   2. A PUBLIC 'avatars' storage bucket holds a copy of the passport photo
--      (the engagement-form original stays in the private staff-documents
--      bucket). Users may only write into their own folder; everyone can
--      read avatars so profile photos display across the app.
--   3. training_leaderboard now surfaces profiles.avatar_url instead of NULL.
-- On engagement-form submission the client uploads/copies the passport photo
-- into avatars/<user_id>/profile.<ext> and stores its public URL (with a
-- cache-busting ?v=) on the profile.
-- ============================================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;

INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "avatars public read" ON storage.objects;
CREATE POLICY "avatars public read" ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars insert own" ON storage.objects;
CREATE POLICY "avatars insert own" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "avatars update own" ON storage.objects;
CREATE POLICY "avatars update own" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "avatars delete own" ON storage.objects;
CREATE POLICY "avatars delete own" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Leaderboard: surface the real profile photo (was hardcoded NULL).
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
activity AS (
  SELECT
    staff.user_id,
    staff.full_name,
    staff.avatar_url,
    staff.role,
    COALESCE(training.total_points, 0) AS total_points,
    COALESCE(training.modules_complete, 0) AS modules_complete,
    COALESCE(training.perfect_scores, 0) AS perfect_scores,
    COALESCE(streak.current_streak, 0) AS current_streak,
    COALESCE(revenue.revenue_generated, 0)::numeric(14, 2) AS revenue_generated,
    COALESCE(revenue.deals_closed, 0) AS deals_closed
  FROM staff_roles AS staff
  LEFT JOIN training_summary AS training ON training.user_id = staff.user_id
  LEFT JOIN streak_summary AS streak ON streak.user_id = staff.user_id
  LEFT JOIN revenue_summary AS revenue ON revenue.user_id = staff.user_id
  WHERE (public.can('training.view') OR public.can('training.manage'))
    AND (
      COALESCE(training.modules_started, 0) > 0
      OR COALESCE(revenue.revenue_generated, 0) > 0
      OR staff.role = 'managing_director'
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
