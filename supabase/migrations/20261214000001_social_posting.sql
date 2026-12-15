-- ============================================================================
-- MURIVEST OPERATIONS — SOCIAL / ONLINE PLATFORM POSTING
-- File: supabase/migrations/20261214000001_social_posting.sql
-- Applies after 20261212000013_create_event_notifications.sql.
--
-- An admin assigns an associate (weekly frequency). Each week the associate
-- works through the platform checklist: tick each platform once posted and
-- paste the live post link. A morning reminder (run_social_posting_reminders,
-- invoked from notification-cron) alerts the assignee once per day listing
-- the platforms still missing that week. Content topics carry default AI
-- prompt templates (content + image) and reference-upload guidance.
--
-- Platform account passwords are NEVER stored here — they live in the
-- Company Accounts password vault (company_accounts), not in code or logs.
-- ============================================================================

-- ── Tables ───────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.social_posting_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  frequency text NOT NULL DEFAULT 'weekly' CHECK (frequency IN ('weekly', 'daily')),
  active boolean NOT NULL DEFAULT true,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One active assignment per associate at a time.
CREATE UNIQUE INDEX IF NOT EXISTS social_posting_assignments_one_active_idx
  ON public.social_posting_assignments (assignee_id)
  WHERE active;

CREATE TABLE IF NOT EXISTS public.social_post_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid REFERENCES public.social_posting_assignments(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  platform text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'posted')),
  post_url text,
  posted_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (week_start, platform, user_id)
);

CREATE INDEX IF NOT EXISTS social_post_logs_user_week_idx
  ON public.social_post_logs (user_id, week_start);

CREATE TABLE IF NOT EXISTS public.social_content_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL DEFAULT 'general',
  content_prompt text NOT NULL DEFAULT '',
  image_prompt text NOT NULL DEFAULT '',
  reference_notes text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Morning-reminder dedupe: one alert per assignee per day.
CREATE TABLE IF NOT EXISTS public.social_posting_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reminder_date date NOT NULL,
  missing_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, reminder_date)
);

-- ── Grants ───────────────────────────────────────────────────────────────────

GRANT SELECT, INSERT, UPDATE, DELETE ON public.social_posting_assignments TO authenticated;
GRANT ALL ON public.social_posting_assignments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.social_post_logs TO authenticated;
GRANT ALL ON public.social_post_logs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.social_content_topics TO authenticated;
GRANT ALL ON public.social_content_topics TO service_role;
GRANT ALL ON public.social_posting_reminders TO service_role;

-- ── Row-level security ───────────────────────────────────────────────────────

ALTER TABLE public.social_posting_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_post_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_content_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_posting_reminders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS social_assignments_select ON public.social_posting_assignments;
CREATE POLICY social_assignments_select ON public.social_posting_assignments
  FOR SELECT TO authenticated
  USING (assignee_id = auth.uid() OR public.can('social_posting.manage'));

DROP POLICY IF EXISTS social_assignments_write ON public.social_posting_assignments;
CREATE POLICY social_assignments_write ON public.social_posting_assignments
  FOR ALL TO authenticated
  USING (public.can('social_posting.manage'))
  WITH CHECK (public.can('social_posting.manage'));

DROP POLICY IF EXISTS social_logs_select ON public.social_post_logs;
CREATE POLICY social_logs_select ON public.social_post_logs
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can('social_posting.manage'));

-- The assignee generates their own weekly checklist rows (INSERT ... ON
-- CONFLICT DO NOTHING for all 13 platforms); managers may do it for them.
DROP POLICY IF EXISTS social_logs_insert ON public.social_post_logs;
CREATE POLICY social_logs_insert ON public.social_post_logs
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.can('social_posting.manage'));

DROP POLICY IF EXISTS social_logs_update ON public.social_post_logs;
CREATE POLICY social_logs_update ON public.social_post_logs
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.can('social_posting.manage'))
  WITH CHECK (user_id = auth.uid() OR public.can('social_posting.manage'));

DROP POLICY IF EXISTS social_logs_delete ON public.social_post_logs;
CREATE POLICY social_logs_delete ON public.social_post_logs
  FOR DELETE TO authenticated
  USING (public.can('social_posting.manage'));

DROP POLICY IF EXISTS social_topics_select ON public.social_content_topics;
CREATE POLICY social_topics_select ON public.social_content_topics
  FOR SELECT TO authenticated
  USING (public.can('social_posting.view') OR public.can('social_posting.manage'));

DROP POLICY IF EXISTS social_topics_write ON public.social_content_topics;
CREATE POLICY social_topics_write ON public.social_content_topics
  FOR ALL TO authenticated
  USING (public.can('social_posting.manage'))
  WITH CHECK (public.can('social_posting.manage'));

-- social_posting_reminders: service-role only (no client policies).

-- ── Permissions ──────────────────────────────────────────────────────────────
-- Everyone can open the section; assigning associates and managing content
-- topics is for the Managing Director and Operations Administrator.

INSERT INTO public.role_permissions (role, permission) VALUES
  ('applicant', 'social_posting.view'),
  ('junior_capital_advisor', 'social_posting.view'),
  ('capital_advisor', 'social_posting.view'),
  ('senior_advisor', 'social_posting.view'),
  ('country_office_manager', 'social_posting.view'),
  ('operations_administrator', 'social_posting.view'),
  ('secretariat', 'social_posting.view'),
  ('managing_director', 'social_posting.view'),
  ('managing_director', 'social_posting.manage'),
  ('operations_administrator', 'social_posting.manage')
ON CONFLICT DO NOTHING;

-- ── Default content topics with AI prompt templates ──────────────────────────

INSERT INTO public.social_content_topics (title, category, content_prompt, image_prompt, reference_notes)
SELECT * FROM (VALUES
  (
    'Property listing post',
    'property',
    'You are Murivest''s social media copywriter for commercial real estate in Kenya. Using the attached PROPERTY IMAGE(S) as reference, write a compelling post for [PLATFORM] about this commercial property: location, type (office/retail/industrial/land), size in sq ft, key features, target tenant/buyer, and a clear call to action (book a viewing / DM / contact agent). Follow Ogilvy principles: lead with the strongest benefit, be specific, avoid puffery. End with 5-8 relevant hashtags including #CommercialRealEstate and #Nairobi.',
    'Create a premium commercial real estate social media image from the attached property photo: clean daylight, professional architectural photography style, sharp details, true-to-life colours, no text overlays, no watermarks, 4:5 portrait crop suitable for Instagram/LinkedIn.',
    'Upload: the property photo(s) + the SEO manual for content (for keywords/headline structure) + Ogilvy copywriting strategies (for the caption). Replace [PLATFORM] and [PROPERTY DETAILS] before sending.'
  ),
  (
    'Market insight article',
    'article',
    'You are a commercial real estate analyst writing for Murivest. Based on the latest stories from Business Daily, Tuko News and Khusoko (attached/links), write a 300-450 word article on [TOPIC] for the Murivest Studio / Medium / LinkedIn. Use the SEO manual structure: keyword-rich headline, short intro with the key takeaway, 3-4 subheadings, practical implications for landlords, tenants and investors in Kenya, and a closing call to action. Apply Ogilvy copywriting: facts first, then meaning.',
    'Create a modern editorial illustration/photo for a commercial real estate market article: Nairobi skyline or office towers at golden hour, muted professional tones, no text, no logos, 16:9 landscape.',
    'Upload: the SEO manual (structure/keywords) + Ogilvy copywriting strategies (headline & body) + the latest Business Daily / Tuko / Khusoko articles for facts.'
  ),
  (
    'Commercial real estate term explained',
    'education',
    'Explain the commercial property concept "[TERM]" in under 120 words for a Kenyan business audience posting on [PLATFORM]. Start with the one-line definition, then a real-world example with numbers (rent, service charge, yield), then when it matters to a landlord/tenant/investor. End with a question to drive comments. Keep it plain-English, no jargon without explanation. Add 3-5 hashtags.',
    'Create a clean infographic-style image explaining "[TERM]": minimal flat design, Murivest deep-green and gold palette, simple icons, large readable text space left blank for the term, no watermarks.',
    'Upload: the SEO manual (plain-language headings) + Ogilvy strategies (headline hook).'
  ),
  (
    'Trending news reaction',
    'news',
    'React to this latest commercial real estate story from [Business Daily / Tuko News / Khusoko]: [PASTE HEADLINE + 3 KEY FACTS]. Write a 100-180 word post for [PLATFORM]: what happened, why it matters for Kenyan landlords, tenants and investors, and Murivest''s practical take. Neutral, factual tone; no speculation beyond the article. End with a discussion question and 5 hashtags.',
    'Create a news-style hero image: modern commercial buildings / construction in Nairobi, photojournalistic style, natural light, no text overlays, no people close-ups, 16:9 landscape.',
    'Upload: the news article link/screenshot + Ogilvy strategies for the hook and call to action.'
  ),
  (
    'Murivest brand / company post',
    'brand',
    'Write a short Murivest brand post for [PLATFORM] about [ACHIEVEMENT / SERVICE / TEAM UPDATE]. Murivest is a Kenyan commercial real estate advisory (leasing, sales, auctions, property management). Tone: confident, helpful, specific — one clear benefit, one proof point, one call to action. Under 100 words for social, or 250 for LinkedIn articles. Add 5 hashtags including #Murivest.',
    'Create a branded Murivest social image: deep green (#1C2B1E) background, gold (#C9A87C) accents, minimalist skyline motif, generous negative space, no text, no watermark.',
    'Upload: Ogilvy copywriting strategies (brand voice) + any real photo of the team/property/achievement.'
  )
) AS t(title, category, content_prompt, image_prompt, reference_notes)
WHERE NOT EXISTS (SELECT 1 FROM public.social_content_topics WHERE title = t.title);

-- ── Morning reminder RPC (invoked from notification-cron each run) ──────────

CREATE OR REPLACE FUNCTION public.run_social_posting_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_week_start date := date_trunc('week', now()::date)::date;
  v_missing text[];
  v_inserted uuid;
  v_count integer := 0;
  v_platforms constant text[] := ARRAY[
    'Murivest Instagram',
    'Murivest LinkedIn page',
    'Murivest Facebook',
    'Murivest Twitter',
    'Quora',
    'Reddit',
    'Medium',
    'Accessily',
    'Blogger',
    'Murivest Studio Article',
    'LinkedIn Groups Commercial Property',
    'WhatsApp Groups Commercial Property',
    'Facebook Groups Commercial Property'
  ];
BEGIN
  FOR r IN
    SELECT a.assignee_id, p.full_name, p.email_notifications
    FROM public.social_posting_assignments a
    JOIN public.profiles p ON p.id = a.assignee_id
    WHERE a.active AND COALESCE(p.active, true)
  LOOP
    SELECT COALESCE(array_agg(plat), ARRAY[]::text[]) INTO v_missing
    FROM unnest(v_platforms) AS plat
    WHERE NOT EXISTS (
      SELECT 1 FROM public.social_post_logs l
      WHERE l.user_id = r.assignee_id
        AND l.week_start = v_week_start
        AND l.platform = plat
        AND l.status = 'posted'
    );

    IF COALESCE(array_length(v_missing, 1), 0) = 0 THEN
      CONTINUE;
    END IF;

    -- One morning alert per assignee per day.
    INSERT INTO public.social_posting_reminders (user_id, reminder_date, missing_count)
    VALUES (r.assignee_id, CURRENT_DATE, array_length(v_missing, 1))
    ON CONFLICT (user_id, reminder_date) DO NOTHING
    RETURNING id INTO v_inserted;
    IF v_inserted IS NULL THEN
      CONTINUE;
    END IF;

    INSERT INTO public.notifications (recipient_id, type, title, body, module, record_id)
    VALUES (
      r.assignee_id,
      'social_posting_reminder',
      'Morning reminder: post on Murivest platforms',
      'Please publish this morning''s posts (first hour of the day) and tick off each platform with its link. Still missing this week (' || array_length(v_missing, 1) || '): ' || array_to_string(v_missing, ', '),
      'social_posting',
      v_week_start::text
    );

    IF r.email_notifications THEN
      BEGIN
        PERFORM public.queue_email_notification(
          r.assignee_id,
          'social_posting_reminder',
          'Morning reminder: post on Murivest platforms',
          'Missing this week (' || array_length(v_missing, 1) || '): ' || array_to_string(v_missing, ', ') || '. Open Social posting in Murivest Operations, post, then tick each platform and paste the post link.',
          'social_posting',
          v_week_start::text
        );
      EXCEPTION WHEN OTHERS THEN
        -- Email is best-effort; the in-app notification (and push) already queued.
        NULL;
      END;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

SELECT 'social posting migration applied' AS note;
