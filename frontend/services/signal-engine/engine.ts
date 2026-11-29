// services/signal-engine/engine.ts
// The AT24 signal engine: pure rules (no network, no database; validate-signal-engine.ts imports it).
//
// RULES, fixed on 2026-11-29 BEFORE any live result existed. They are recorded live (forward record) and never changed to fit results; a new
// version gets a new rule id.
//   Context (all rules): the daily trend AND the 4-hour trend point the same way d (trend = close > SMA20 > SMA50 up, reverse down, as in Swing Lab;
//   only CLOSED bars are used).
//   R1 pullback    : the previous H1 close was on the wrong side of EMA20, the last H1 close is back on the right side.
//   R2 breakout    : the last H1 close is beyond the highest high / lowest low of the 20 H1 bars before it.
//   R3 meter flip  : the H1 trend has just turned to d (fresh full alignment of D1, H4 and H1).
//   R4 dip         : RSI(2) below 10 for a long (above 90 for a short).
//   Entry = close of the last closed H1 bar, stop = 1.5 x ATR(14 on H1), target = 3 x ATR (2R), time exit after 48 H1 bars (outcome rules: lib/chart-engine/signals/outcome.ts).
//   Cost: COST_R is subtracted from every finished trade (an allowance for spread and slippage, stated with the numbers).
// A signal is a recorded, measured setup. It is not advice, a prediction or a promise.
import { atr14, trendOf, type Bar } from "@/services/swing-lab/compute";

export type SignalRule = "R1_PULLBACK" | "R2_BREAKOUT" | "R3_METER_FLIP" | "R4_DIP";
export const SIGNAL_RULES: ReadonlyArray<{ id: SignalRule; label: string; text: string }> = [
  { id: "R1_PULLBACK", label: "Pullback", text: "Daily and 4H trend agree; price dips under the 20-bar average on 1H and closes back above it (mirrored for shorts)." },
  { id: "R2_BREAKOUT", label: "Breakout", text: "Daily and 4H trend agree; 1H closes beyond the previous 20-bar high (low for shorts)." },
  { id: "R3_METER_FLIP", label: "Meter flip", text: "Daily and 4H trend agree; the 1H trend has just turned the same way, so D1, 4H and 1H are all aligned." },
  { id: "R4_DIP", label: "Dip in trend", text: "Daily and 4H trend agree; RSI(2) is stretched against the trend (below 10 for longs, above 90 for shorts)." },
];

export const STOP_ATR = 1.5;
export const TARGET_ATR = 3;
export const RR = TARGET_ATR / STOP_ATR;
/** Allowance for spread and slippage per trade, in R (0.03 ATR of cost / 1.5 ATR of risk). Applied when a trade is scored. */
export const COST_R = 0.02;
/** H1 bars needed: trend (50) + warm-up for EMA / RSI. */
export const MIN_H1_BARS = 80;

export interface EngineSignal {
  rule: SignalRule;
  dir: "long" | "short";
  /** Open time (ms) of the last closed H1 bar, the bar the signal was read from. */
  signalTime: number;
  entry: number;
  stop: number;
  target: number;
  rr: number;
  atr: number;
}

export function emaSeries(values: ReadonlyArray<number>, period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0];
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

/** RSI(2) with Wilder smoothing (alpha 1/2). Null while it cannot be computed (flat series). */
export function rsi2Last(closes: ReadonlyArray<number>): number | null {
  if (closes.length < 5) return null;
  let up = 0;
  let dn = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    up = 0.5 * Math.max(d, 0) + 0.5 * up;
    dn = 0.5 * Math.max(-d, 0) + 0.5 * dn;
  }
  if (dn === 0) return up === 0 ? null : 100;
  return 100 - 100 / (1 + up / dn);
}

/** Signals read from the last closed H1 bar. `h1`, `h4`, `d1` are closed bars, oldest first. At most one signal per rule. */
export function generateSignals(h1: ReadonlyArray<Bar>, h4: ReadonlyArray<Bar>, d1: ReadonlyArray<Bar>): EngineSignal[] {
  if (h1.length < MIN_H1_BARS) return [];
  const dTrend = trendOf(d1);
  const hTrend = trendOf(h4);
  if (dTrend === null || hTrend === null || dTrend !== hTrend || dTrend === "mixed") return [];
  const dir: "long" | "short" = dTrend === "up" ? "long" : "short";
  const sgn = dir === "long" ? 1 : -1;
  const atr = atr14(h1);
  if (atr === null || !(atr > 0)) return [];
  const last = h1[h1.length - 1];
  const prev = h1[h1.length - 2];
  const closes = h1.map((b) => b.close);
  const ema = emaSeries(closes, 20);
  const e = ema[ema.length - 1];
  const ePrev = ema[ema.length - 2];
  const hits: SignalRule[] = [];
  // R1
  if (sgn * (last.close - e) > 0 && sgn * (prev.close - ePrev) < 0) hits.push("R1_PULLBACK");
  // R2
  const before = h1.slice(h1.length - 21, h1.length - 1);
  if (dir === "long" ? last.close > Math.max(...before.map((b) => b.high)) : last.close < Math.min(...before.map((b) => b.low))) hits.push("R2_BREAKOUT");
  // R3
  const t1 = trendOf(h1);
  const t1Prev = trendOf(h1.slice(0, h1.length - 1));
  const want = dir === "long" ? "up" : "down";
  if (t1 === want && t1Prev !== want) hits.push("R3_METER_FLIP");
  // R4
  const r = rsi2Last(closes);
  if (r !== null && (dir === "long" ? r < 10 : r > 90)) hits.push("R4_DIP");
  const entry = last.close;
  return hits.map((rule) => ({ rule, dir, signalTime: last.t, entry, stop: entry - sgn * STOP_ATR * atr, target: entry + sgn * TARGET_ATR * atr, rr: RR, atr }));
}
