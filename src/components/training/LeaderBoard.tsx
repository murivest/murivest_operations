// src/components/training/LeaderboardPanel.tsx
// Murivest Training Academy · Firm leaderboard
//
// Rows come from the training_leaderboard SQL view, which ranks analysts on
// leaderboard_score = verified points + floor(verified revenue generated / 10,000).
// Revenue generated is also required to move up the career ranks — the tier chip
// on each row is resolved from points AND revenue (resolveRank).

import { Crown, Flame, Medal, Wallet } from "lucide-react";
import { formatKsh } from "@/lib/commission";
import { HIGHEST_RANK, rankByTitle, resolveRank, type CareerRank } from "@/lib/trainingAcademy";

export interface LeaderboardRow {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  role: string;
  total_points: number;
  modules_complete: number;
  perfect_scores: number;
  current_streak: number;
  revenue_generated: number;
  deals_closed: number;
  leaderboard_score: number;
  career_rank: string | null;
  principal_eligible?: boolean;
  rank: number | null;
}

const NON_ANALYST_ROLES = new Set([
  "",
  "managing_director",
  "secretariat",
  "operations_administrator",
  "applicant",
]);

const tierChip = (rank: CareerRank) => {
  const styles: Record<number, string> = {
    1: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    2: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
    3: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300",
    4: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
    5: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    6: "bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300",
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${styles[rank.rank] ?? styles[1]}`}>
      <span aria-hidden>{rank.icon}</span>
      {rank.title}
    </span>
  );
};

export function LeaderboardPanel({
  rows,
  currentUserId,
  loading,
}: {
  rows: LeaderboardRow[];
  currentUserId?: string;
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    );
  }

  if (!rows || rows.length === 0) {
    return (
      <EmptyState
        message="The leaderboard starts populating once the first module is completed or the first deal is verified."
      />
    );
  }

  const analysts = rows.filter((row) => !NON_ANALYST_ROLES.has(row.role));
  const appointments = rows
    .filter((row) => NON_ANALYST_ROLES.has(row.role))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const sorted = analysts.sort(
    (a, b) =>
      b.leaderboard_score - a.leaderboard_score ||
      b.total_points - a.total_points ||
      b.revenue_generated - a.revenue_generated,
  );
  const top = sorted.slice(0, 20);
  const meIndex = sorted.findIndex((r) => r.user_id === currentUserId);
  const me = meIndex >= 20 ? sorted[meIndex] : null;
  const careerRank = (row: LeaderboardRow) =>
    (row.role === "managing_director" ? HIGHEST_RANK : undefined) ??
    (row.career_rank ? rankByTitle(row.career_rank) : undefined) ??
    resolveRank(row.total_points, row.revenue_generated, row.role).rank;

  return (
    <div className="space-y-2">
      {appointments.length > 0 && (
        <section className="mb-4 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Executive and operational appointments
          </h3>
          {appointments.map((row) => (
            <div
              key={row.user_id}
              className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                row.user_id === currentUserId ? "border-amber-300 bg-amber-50/50 dark:border-amber-700/50 dark:bg-amber-950/20" : "border-border"
              }`}
            >
                {row.avatar_url ? (
                  <img
                    src={row.avatar_url}
                    alt={row.full_name}
                    className="h-9 w-9 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                    {(row.full_name || "E")
                      .split(" ")
                      .map((n) => n[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {row.full_name || "Employee"}
                  {row.user_id === currentUserId && (
                    <span className="ml-2 text-[10px] uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      You
                    </span>
                  )}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {row.role === "managing_director" ? (
                    <>
                      <span>Managing Director</span>
                      {tierChip(HIGHEST_RANK)}
                    </>
                  ) : (
                    row.role.replace(/_/g, " ")
                  )}
                </p>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {row.modules_complete} modules · {row.total_points.toLocaleString()} training points
              </span>
            </div>
          ))}
        </section>
      )}

      {top.length === 0 ? (
        <EmptyState message="No analyst career-ranking data has been recorded yet." />
      ) : null}

      {top.map((row, index) => {
        const isMe = row.user_id === currentUserId;
        const tier = careerRank(row);
        const rank = row.rank ?? index + 1;
        const rankBadge =
          rank === 1 ? (
            <Crown className="h-5 w-5 text-amber-500" />
          ) : rank === 2 ? (
            <Medal className="h-5 w-5 text-slate-400" />
          ) : rank === 3 ? (
            <Medal className="h-5 w-5 text-amber-700" />
          ) : (
            <span className="w-5 text-center font-mono text-xs text-muted-foreground">{rank}</span>
          );

        return (
          <div
            key={row.user_id}
            className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${
              isMe
                ? "border-amber-300 bg-amber-50/50 dark:border-amber-700/50 dark:bg-amber-950/20"
                : "border-border"
            }`}
          >
            <div className="flex w-6 items-center justify-center">{rankBadge}</div>
            {row.avatar_url ? (
              <img
                src={row.avatar_url}
                alt={row.full_name}
                className="h-8 w-8 shrink-0 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                {(row.full_name || "A")
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {row.full_name}
                {isMe && (
                  <span className="ml-2 text-[10px] uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    You
                  </span>
                )}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                {tierChip(tier)}
                <span>{row.modules_complete} modules</span>
                {row.perfect_scores > 0 && <span>· {row.perfect_scores} perfect</span>}
                <span className="inline-flex items-center gap-1">
                  <Wallet className="h-3 w-3" /> {formatKsh(row.revenue_generated)}
                  {row.deals_closed > 0 && ` · ${row.deals_closed} closed`}
                </span>
              </div>
            </div>
            {row.current_streak >= 3 && (
              <div className="flex items-center gap-1 text-xs text-orange-500">
                <Flame className="h-3.5 w-3.5" />
                {row.current_streak}
              </div>
            )}
            <div className="text-right">
              <p className="font-mono text-sm font-semibold">
                {row.leaderboard_score.toLocaleString()}
              </p>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {row.total_points.toLocaleString()} pts + rev
              </p>
            </div>
          </div>
        );
      })}

      {me && (
        <p className="pt-1 text-center text-xs text-muted-foreground">
          Your position: <span className="font-semibold">{me.rank}</span> · score{" "}
          {me.leaderboard_score.toLocaleString()} · {careerRank(me).title}
        </p>
      )}

      <p className="pt-1 text-[11px] leading-relaxed text-muted-foreground">
        Score = verified points + 1 point per KSh 10,000 of verified company revenue attributed to
        the analyst. Revenue generated is also required to move up the five analyst career ranks.
        Executive and operational appointments are shown separately and are not analyst career ranks.
      </p>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}