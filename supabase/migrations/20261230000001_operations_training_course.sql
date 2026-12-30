-- ============================================================================
-- MURIVEST - MURIVEST OPERATIONS TRAINING COURSE
-- File: supabase/migrations/20261230000001_operations_training_course.sql
--
-- Adds module-level video illustration fields and seeds the
-- "Murivest Operations Training" course with its operational modules.
-- Administrators paste each module's YouTube unlisted link on the course
-- page (/app/training/course/murivest-operations-training); the player uses
-- privacy-enhanced youtube-nocookie.com embeds with rel=0 / modestbranding=1
-- / iv_load_policy=3 to minimise suggested-video distractions.
-- ============================================================================

BEGIN;

ALTER TABLE public.training_course_modules
  ADD COLUMN IF NOT EXISTS video_url text;
ALTER TABLE public.training_course_modules
  ADD COLUMN IF NOT EXISTS video_caption text;

DO $$
DECLARE
  v_course_id uuid;
  v_module record;
  v_module_id uuid;
  v_lesson_id uuid;
BEGIN
  INSERT INTO public.training_courses (
    slug, title, description, category, points_per_lesson, image_url
  )
  VALUES (
    'murivest-operations-training',
    'Murivest Operations Training',
    'Practical day-to-day operations training for Murivest staff: Jiji account setup, agent attribution and commission, the Internal System, property publishing in the UK and Kenya, article publishing, social media posting, client follow-up and reporting. Each module includes a video illustration.',
    'Operations',
    10,
    NULL
  )
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    points_per_lesson = EXCLUDED.points_per_lesson,
    updated_at = now()
  RETURNING id INTO v_course_id;

  FOR v_module IN
    SELECT *
    FROM (
      VALUES
        (1, 'Jiji account setup',
         'Set up and optimise the Murivest Jiji seller account, profile, categories, contact details and verification.',
         'Walkthrough of creating and verifying the Murivest Jiji account, optimising the profile, choosing the correct property categories, adding the approved company contact details and keeping credentials in the company accounts vault. Never use a personal Jiji account for company listings.',
         'Video illustration - unlisted YouTube walkthrough'),
        (2, 'Agent attribution block for each property and how you get commission',
         'Use the approved agent attribution block on every property and understand how attribution and commission work.',
         'Every property listing must end with the approved agent attribution block: full name, title, phone, WhatsApp, email and Murivest link. Attribution tracks enquiries to the publishing agent and protects origination credit. Associate Capital Analyst commission is 3% of the collected Murivest fee; attributed revenue is used only for revenue-target tracking. Never edit or remove another agent''s attribution block.',
         'Video illustration - unlisted YouTube walkthrough'),
        (3, 'Murivest Internal System Guide',
         'Navigate operations.murivest.com confidently: dashboard, tasks, properties, training, work log, notifications and Studio.',
         'Sign in at operations.murivest.com, complete onboarding, and use the sidebar to reach the dashboard, properties, training, work log, notifications, company files and Studio. Keep your profile and notification settings current, respond to assigned tasks and use the system as the single source of operational records.',
         'Video illustration - unlisted YouTube walkthrough'),
        (4, 'Property publishing in UK',
         'Publish UK property listings to Murivest standards, including tenure, jurisdiction, currency and regulatory details.',
         'Prepare a UK listing with the correct title, address, city and postcode, property type, tenure (freehold or leasehold), GBP pricing and yield data, gallery images, brochure and supporting documents. Verify regulatory and EPC details, avoid unverified claims, and submit the record for review before publishing.',
         'Video illustration - unlisted YouTube walkthrough'),
        (5, 'Property publishing in Kenya',
         'Publish Kenya property listings accurately: title details, location, tenure, pricing, media and approvals.',
         'Prepare a Kenya listing with the exact title deed and land reference numbers, registered owner matching the title, full address and GPS coordinates, tenure, KES asking price, annual rent or yield where available, high-resolution photos and floor plan. Disclose known encumbrances and wait for approval before publishing.',
         'Video illustration - unlisted YouTube walkthrough'),
        (6, 'Article publishing',
         'Write, review and publish Murivest articles with the master prompt, editorial standards and attribution.',
         'Use the Master AI Article Prompt in the training documents, replace every bracketed variable, apply the seven editorial standards, and check facts before publishing. End every article with the approved attribution block, publish across the approved channels with the same slug, and submit the links in your work log.',
         'Video illustration - unlisted YouTube walkthrough'),
        (7, 'Online/Social media posting',
         'Publish consistent Murivest content on LinkedIn, Instagram, Facebook, Google Posts, Quora and Reddit.',
         'Use the content calendar and approved brand voice for every social post. Match each platform format, include the approved attribution block, avoid prohibited phrases and confidential deal details, and record the published links in the work log. Keep responses professional and route enquiries into the internal system.',
         'Video illustration - unlisted YouTube walkthrough'),
        (8, 'Client enquiries, follow-up and weekly reporting',
         'Handle client enquiries, follow up on time, log activity and file the weekly report.',
         'Respond to website and internal enquiries promptly, log calls and follow-ups against the client record, record appointments and next actions, and escalate complex matters to management. Submit your daily activity and weekly report every Friday by 17:00. Keep client data confidential and comply with the Data Protection Act.',
         'Video illustration - unlisted YouTube walkthrough')
    ) AS t(sort_order, title, description, body, video_caption)
  LOOP
    SELECT id INTO v_module_id
    FROM public.training_course_modules
    WHERE course_id = v_course_id AND title = v_module.title
    LIMIT 1;

    IF v_module_id IS NULL THEN
      INSERT INTO public.training_course_modules (
        course_id, title, description, sort_order, video_caption
      )
      VALUES (
        v_course_id, v_module.title, v_module.description, v_module.sort_order, v_module.video_caption
      )
      RETURNING id INTO v_module_id;
    ELSE
      UPDATE public.training_course_modules
      SET description = v_module.description,
          sort_order = v_module.sort_order,
          video_caption = COALESCE(video_caption, v_module.video_caption),
          updated_at = now()
      WHERE id = v_module_id;
    END IF;

    SELECT id INTO v_lesson_id
    FROM public.training_course_lessons
    WHERE module_id = v_module_id AND title = v_module.title || ' walkthrough'
    LIMIT 1;

    IF v_lesson_id IS NULL THEN
      INSERT INTO public.training_course_lessons (
        module_id, title, body, sort_order
      )
      VALUES (
        v_module_id,
        v_module.title || ' walkthrough',
        v_module.body,
        0
      );
    ELSE
      UPDATE public.training_course_lessons
      SET body = v_module.body,
          updated_at = now()
      WHERE id = v_lesson_id;
    END IF;
  END LOOP;
END $$;

COMMIT;

SELECT 'Murivest Operations Training course seeded' AS note;
