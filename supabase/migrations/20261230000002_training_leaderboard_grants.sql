-- Ensure the rebuilt aggregate training_leaderboard view is readable by both
-- signed-in staff (authenticated) and server-side administration (service_role).
GRANT SELECT ON public.training_leaderboard TO authenticated;
GRANT SELECT ON public.training_leaderboard TO service_role;
