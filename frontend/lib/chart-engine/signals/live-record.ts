// lib/chart-engine/signals/live-record.ts
// The score shown on a plan and what setups at that score have REALLY done: the same idea as the reference chart's "Live-realized from N resolved predictions:
// setups at this score won X% so far". Nothing here is replayed or simulated: the numbers come from the platform's own recorded signals (ChartSignal), each
// resolved on the candles that followed it. Pure and unit-tested (scripts/validate-chart-signals.ts).

/** How many of the most recent resolved signals the live record looks at. */
export const LIVE_RECORD_WINDOW = 1000;
/** Fewer resolved signals than this at a score: the chart says it is still collecting instead of showing a percentage. */
export const LIVE_RECORD_MIN = 30;

/** Score 0 to 100: the share of the confluence rules that agree (a rating of the setup, not a probability). */
export const score100 = (score: number, scoreMax: number): number => (scoreMax > 0 ? Math.max(0, Math.min(100, Math.round((100 * score) / scoreMax))) : 0);

export interface ResolvedRow { score: number; scoreMax: number; status: string }

export interface LiveRecord {
  /** The 0 to 100 score this record is for. */
  score: number;
  /** Resolved signals at this score (target or stop reached) among the latest LIVE_RECORD_WINDOW. */
  n: number;
  wins: number;
  /** Share that reached the target first, or null while there are too few resolved signals. */
  winRate: number | null;
  enough: boolean;
  /** How many resolved signals (all scores) the window holds. */
  window: number;
}

/** `rows` = the latest resolved signals (target / stop only), newest first or in any order; the caller limits them to the window. */
export function liveRecordFor(rows: readonly ResolvedRow[], score: number): LiveRecord {
  const resolved = rows.filter((r) => r.status === "target" || r.status === "stop");
  const same = resolved.filter((r) => score100(r.score, r.scoreMax) === score);
  const wins = same.filter((r) => r.status === "target").length;
  const enough = same.length >= LIVE_RECORD_MIN;
  return { score, n: same.length, wins, winRate: enough ? wins / same.length : null, enough, window: resolved.length };
}
