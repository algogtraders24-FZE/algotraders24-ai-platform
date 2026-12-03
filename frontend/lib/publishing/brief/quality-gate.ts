// lib/publishing/brief/quality-gate.ts
// Checks the candles a daily brief would be written from (pure). A brief built on old or broken prices must not be published at all,
// not even in the older report format (it would use the same data), so the publisher reports the reason to the admin instead.

export class BriefQualityError extends Error {
  constructor(reason: string) {
    super(`quality check: ${reason}`);
    this.name = "BriefQualityError";
  }
}

export interface GateCandle { time: number; close: number }

/** Oldest acceptable latest hourly candle (the cron runs on days when the market it writes about is open). */
export const MAX_CANDLE_AGE_HOURS = 6;
/** Largest believable move from one hourly close to the next; anything bigger is treated as a data fault until a person looks. */
export const MAX_HOURLY_MOVE: Record<string, number> = { forex: 0.03, metal: 0.06, index: 0.08, crypto: 0.15 };
const LOOKBACK_BARS = 48;

export function briefQualityProblem(candles: readonly GateCandle[], category: string, nowMs: number): string | null {
  if (candles.length === 0) return "no candles";
  const recent = candles.slice(-LOOKBACK_BARS);
  if (recent.some((c) => !Number.isFinite(c.close) || c.close <= 0)) return "a price is zero or not a number";
  const ageHours = (nowMs - recent[recent.length - 1].time) / 3_600_000;
  if (ageHours > MAX_CANDLE_AGE_HOURS) return `the latest hourly candle is ${Math.floor(ageHours)} hours old`;
  const limit = MAX_HOURLY_MOVE[category] ?? MAX_HOURLY_MOVE.crypto;
  for (let i = 1; i < recent.length; i += 1) {
    const move = Math.abs(recent[i].close / recent[i - 1].close - 1);
    if (move > limit) return `the price moved ${(move * 100).toFixed(1)}% between two hourly candles (limit ${(limit * 100).toFixed(0)}%)`;
  }
  return null;
}
