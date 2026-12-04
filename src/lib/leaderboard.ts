// src/lib/leaderboard.ts
// Murivest Training Academy · Leaderboard hook
//
// Reads the training_leaderboard SQL view (see the migration). The view ranks
// analysts on leaderboard_score = verified points + floor(verified revenue
// generated / 10,000) and exposes revenue_generated, career_rank and rank.
// Revenue thresholds that gate rank advancement live in trainingAcademy.ts
// (RANKS + resolveRank) and are mirrored in the SQL view.

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { LeaderboardRow } from "../components/training/LeaderBoard";

export type { LeaderboardRow };

export const LEADERBOARD_KEY = ["training-leaderboard"] as const;

export function useLeaderboard() {
  return useQuery({
    queryKey: LEADERBOARD_KEY,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("training_leaderboard")
        .select(
          "user_id, full_name, avatar_url, role, total_points, modules_complete, perfect_scores, current_streak, revenue_generated, deals_closed, leaderboard_score, career_rank, principal_eligible, rank",
        )
        .order("leaderboard_score", { ascending: false })
        .order("total_points", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as LeaderboardRow[];
    },
    refetchInterval: 60_000, // refresh every minute
  });
}