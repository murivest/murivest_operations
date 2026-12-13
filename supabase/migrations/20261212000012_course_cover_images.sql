-- ============================================================================
-- MURIVEST — COURSE COVER IMAGES
--
-- Every course card on the Training dashboard shows a thumbnail, and every
-- course page opens with a small hero banner. Administrator-created courses
-- store their cover here (image_url, set when the course is added and
-- editable on the course page); when empty the app renders a branded
-- Murivest fallback tile, so every card always has imagery.
-- Apply AFTER 20261212000011_push_notifications.sql.
-- ============================================================================

ALTER TABLE public.training_courses ADD COLUMN IF NOT EXISTS image_url text;
