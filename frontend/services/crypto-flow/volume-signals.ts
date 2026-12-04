// services/crypto-flow/volume-signals.ts
// Pure maths for the Crypto Flow VOLUME SIGNALS and their scorecard (no network, no database, so the validation and
// backtest scripts can import it). Input: closed Binance H1 or H4 bars (volume and taker-buy volume per bar).
//
// RULES, fixed before any H1/H4 result was looked at (2026-12-04; a first 5-minute version showed no edge and was dropped).
// delta = 2 * takerBuy - volume (buyer- minus seller-aggressor volume). Per timeframe (TIMEFRAMES below):
//   base   = baseline window: H1 168 bars (7 days), H4 180 bars (30 days)
//   cvd    = CVD window: H1 24 bars (1 day), H4 24 bars (4 days)
// Baselines use only bars BEFORE the signal bar: medVol = median volume of the previous `base` bars,
// medRange = median (high - low) / close of the previous `base` bars. rv = volume / medVol. deltaShare = delta / volume.
//  1. spike     rv >= 4 and |deltaShare| >= 0.20                              -> direction of the aggressors (follow-through)
//  2. breakout  close > highest high of the previous `base` bars, rv >= 2     -> long; close < lowest low, rv >= 2 -> short
//  3. cvd_div   close > highest close of the previous cvd-1 bars while the cvd-bar delta share <= -0.05 (net sellers) -> short;
//               close < lowest close with cvd-bar delta share >= +0.05 (net buyers) -> long (reversal)
//  4. absorb    rv >= 3, bar range <= medRange, |deltaShare| >= 0.15           -> AGAINST the aggressors (absorbed: reversal)
// Cooldown: a signal of the same symbol, timeframe and kind within `cooldown` bars (H1 4 = 4 h, H4 2 = 8 h) of a kept one is dropped.
//
// Outcome: from the CLOSE of the signal bar to the close h bars later, in the signal's direction. Horizons:
//   H1: 4 h, 24 h, 72 h (4 / 24 / 72 bars);  H4: 24 h, 3 days, 7 days (6 / 18 / 42 bars).
//   pct = dir * (close[i + h] / close[i] - 1) * 100;  net = pct - ROUND_TRIP_COST_PCT (0.2 %: Binance spot taker 0.1 % per side);
//   rX = pct / X, X = median bar range (percent) of the baseline window, so instruments are comparable.
//   excess = rX - dir * (mean forward return of ALL bars of that symbol over the same horizon, in X units): strips plain drift.
// Verdict per timeframe, kind and horizon: events are averaged per period (one day, or the horizon length when longer, so
// overlapping trades and coins that fire together are not counted as independent), t = mean / (sd / sqrt(periods)) of those
// averages of `excess`. 2 timeframes x 4 kinds x 3 horizons = 24 tests, so the bar is t >= 3.3 (about 5 % two-sided after a
// Bonferroni correction). WORKS ON THIS HISTORY needs ALL of: >= 30 periods, full-period t >= 3.3, the most recent third of the
// period with t >= 2.0 in the same direction, and mean `net` > 0 in both the earlier two thirds and the last third.
// The mirror image (signal reliably wrong, reverse trade pays after fees) is reported as WORKS REVERSED.
import type { ZoneBar } from "./zones";

export type Timeframe = "1h" | "4h";
export interface TimeframeConfig {
  tf: Timeframe;
  interval: string;
  barMs: number;
  base: number;
  cvd: number;
  cooldown: number;
  horizons: readonly [number, number, number];
  horizonLabels: readonly [string, string, string];
}
export const TIMEFRAMES: Record<Timeframe, TimeframeConfig> = {
  "1h": { tf: "1h", interval: "1h", barMs: 3_600_000, base: 168, cvd: 24, cooldown: 4, horizons: [4, 24, 72], horizonLabels: ["4h", "24h", "72h"] },
  "4h": { tf: "4h", interval: "4h", barMs: 4 * 3_600_000, base: 180, cvd: 24, cooldown: 2, horizons: [6, 18, 42], horizonLabels: ["24h", "3d", "7d"] },
};
export const TIMEFRAME_LIST: readonly Timeframe[] = ["1h", "4h"];

export const ROUND_TRIP_COST_PCT = 0.2;
export const T_FULL = 3.3;
export const T_OOS = 2.0;
export const MIN_PERIODS = 30;

export const SIGNAL_KINDS = ["spike", "breakout", "cvd_div", "absorb"] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];
export const SIGNAL_LABEL: Record<SignalKind, string> = {
  spike: "Volume spike (follow aggressors)",
  breakout: "Breakout on volume",
  cvd_div: "CVD divergence (reversal)",
  absorb: "Absorption (fade aggressors)",
};

export interface VolumeSignal {
  symbol: string;
  tf: Timeframe;
  kind: SignalKind;
  /** +1 long, -1 short. */
  dir: 1 | -1;
  /** Index of the signal bar in the input series. */
  index: number;
  /** Open time of the signal bar, epoch ms. */
  t: number;
  price: number;
  rv: number;
  deltaShare: number;
  /** Median bar range of the baseline window, percent of price (the unit of rX). */
  xRangePct: number;
}

function median(sorted: number[]): number {
  const n = sorted.length;
  const m = n >> 1;
  return n % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

function sortedInsert(arr: number[], v: number): void {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid + 1; else hi = mid; }
  arr.splice(lo, 0, v);
}
function sortedRemove(arr: number[], v: number): void {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid + 1; else hi = mid; }
  arr.splice(lo, 1);
}
const relRange = (b: ZoneBar) => (b.close > 0 ? (b.high - b.low) / b.close : 0);

/** Rolling medians of volume and relative range over the previous `base` bars (index i uses bars i-base .. i-1). */
function baselines(bars: ReadonlyArray<ZoneBar>, base: number, from: number): { medVol: Float64Array; medRange: Float64Array } {
  const n = bars.length;
  const medVol = new Float64Array(n).fill(NaN);
  const medRange = new Float64Array(n).fill(NaN);
  const vols: number[] = [];
  const rngs: number[] = [];
  for (let i = Math.max(0, from - base); i < n; i++) {
    if (vols.length === base) {
      medVol[i] = median(vols);
      medRange[i] = median(rngs);
      sortedRemove(vols, bars[i - base].volume);
      sortedRemove(rngs, relRange(bars[i - base]));
    }
    sortedInsert(vols, bars[i].volume);
    sortedInsert(rngs, relRange(bars[i]));
  }
  return { medVol, medRange };
}

/**
 * Finds the signals on closed bars `from` .. end (default: every bar with a full baseline), oldest first, with the cooldown.
 * `lastKept` (per kind, epoch ms of the last kept signal before `from`) lets the live tracker continue a cooldown across runs.
 */
export function detectVolumeSignals(
  symbol: string,
  cfg: TimeframeConfig,
  bars: ReadonlyArray<ZoneBar>,
  from = cfg.base,
  lastKept: Partial<Record<SignalKind, number>> = {},
): VolumeSignal[] {
  const out: VolumeSignal[] = [];
  if (bars.length <= cfg.base) return out;
  const start = Math.max(cfg.base, from);
  const { medVol, medRange } = baselines(bars, cfg.base, start);
  const kept: Partial<Record<SignalKind, number>> = { ...lastKept };
  for (let i = start; i < bars.length; i++) {
    const b = bars[i];
    if (!(b.volume > 0) || !(medVol[i] > 0) || !(b.close > 0) || !(medRange[i] > 0)) continue;
    const rv = b.volume / medVol[i];
    const ds = (2 * b.takerBuy - b.volume) / b.volume;
    const found: Array<[SignalKind, 1 | -1]> = [];

    if (rv >= 4 && Math.abs(ds) >= 0.2) found.push(["spike", ds > 0 ? 1 : -1]);

    if (rv >= 2) {
      let hh = -Infinity, ll = Infinity;
      for (let j = i - cfg.base; j < i; j++) { if (bars[j].high > hh) hh = bars[j].high; if (bars[j].low < ll) ll = bars[j].low; }
      if (b.close > hh) found.push(["breakout", 1]);
      else if (b.close < ll) found.push(["breakout", -1]);
    }

    let hc = -Infinity, lc = Infinity, dSum = 0, vSum = 0;
    for (let j = i - cfg.cvd + 1; j < i; j++) { if (bars[j].close > hc) hc = bars[j].close; if (bars[j].close < lc) lc = bars[j].close; }
    for (let j = i - cfg.cvd + 1; j <= i; j++) { dSum += 2 * bars[j].takerBuy - bars[j].volume; vSum += bars[j].volume; }
    const dsW = vSum > 0 ? dSum / vSum : 0;
    if (b.close > hc && dsW <= -0.05) found.push(["cvd_div", -1]);
    else if (b.close < lc && dsW >= 0.05) found.push(["cvd_div", 1]);

    if (rv >= 3 && relRange(b) <= medRange[i] && Math.abs(ds) >= 0.15) found.push(["absorb", ds > 0 ? -1 : 1]);

    for (const [kind, dir] of found) {
      const prev = kept[kind];
      if (prev !== undefined && b.t - prev < cfg.cooldown * cfg.barMs) continue;
      kept[kind] = b.t;
      out.push({ symbol, tf: cfg.tf, kind, dir, index: i, t: b.t, price: b.close, rv, deltaShare: ds, xRangePct: 100 * medRange[i] });
    }
  }
  return out;
}

/** Forward return in the signal's direction, percent, from the signal close to the close `h` bars later; null when not yet available. */
export function forwardPct(dir: 1 | -1, price: number, after: ReadonlyArray<ZoneBar>, h: number): number | null {
  const end = after[h - 1];
  if (!end || !(price > 0)) return null;
  return dir * (end.close / price - 1) * 100;
}

/** Mean forward return of every bar (no signal) over h bars, percent: the drift a signal has to beat. */
export function driftPct(bars: ReadonlyArray<ZoneBar>, h: number): number {
  let s = 0, n = 0;
  for (let i = 0; i + h < bars.length; i++) {
    if (bars[i].close > 0) { s += (bars[i + h].close / bars[i].close - 1) * 100; n++; }
  }
  return n > 0 ? s / n : 0;
}

export interface ScoredSignal {
  symbol: string;
  tf: Timeframe;
  kind: SignalKind;
  dir: 1 | -1;
  t: number;
  /** Horizon slot 0, 1 or 2 (see TIMEFRAMES[tf].horizons). */
  slot: 0 | 1 | 2;
  pct: number;
  rX: number;
  excess: number;
}

export type VolumeVerdict = "COLLECTING" | "WORKS ON THIS HISTORY" | "WORKS REVERSED" | "NO EDGE SHOWN";

export interface VolumeScoreRow {
  tf: Timeframe;
  kind: SignalKind;
  slot: 0 | 1 | 2;
  horizon: string;
  n: number;
  periods: number;
  hitPct: number | null;
  meanPct: number | null;
  meanNetPct: number | null;
  meanExcessX: number | null;
  t: number | null;
  /** Earlier two thirds and the last third (out of sample) of the period. */
  early: { n: number; meanNetPct: number | null; t: number | null };
  late: { n: number; meanNetPct: number | null; t: number | null };
  verdict: VolumeVerdict;
}

/** t over period averages; a period is one day or the horizon length, whichever is longer. */
export function clusteredT(events: ReadonlyArray<ScoredSignal>, periodMs: number): { periods: number; t: number | null } {
  const byP = new Map<number, number[]>();
  for (const e of events) {
    const p = Math.floor(e.t / periodMs);
    const arr = byP.get(p) ?? [];
    arr.push(e.excess);
    byP.set(p, arr);
  }
  const means = [...byP.values()].map((a) => a.reduce((s, v) => s + v, 0) / a.length);
  const k = means.length;
  if (k < 2) return { periods: k, t: null };
  const m = means.reduce((s, v) => s + v, 0) / k;
  const sd = Math.sqrt(means.reduce((s, v) => s + (v - m) * (v - m), 0) / (k - 1));
  return { periods: k, t: sd > 0 ? m / (sd / Math.sqrt(k)) : null };
}

const meanOf = (xs: number[]) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);

/** Scores one timeframe, kind and horizon slot. `splitT` = epoch ms where the last (out-of-sample) third starts. */
export function scoreVolumeSignals(tf: Timeframe, kind: SignalKind, slot: 0 | 1 | 2, events: ReadonlyArray<ScoredSignal>, splitT: number): VolumeScoreRow {
  const cfg = TIMEFRAMES[tf];
  const periodMs = Math.max(86_400_000, cfg.horizons[slot] * cfg.barMs);
  const ev = events.filter((e) => e.tf === tf && e.kind === kind && e.slot === slot);
  const early = ev.filter((e) => e.t < splitT);
  const late = ev.filter((e) => e.t >= splitT);
  const full = clusteredT(ev, periodMs);
  const part = (xs: ScoredSignal[]) => ({ n: xs.length, meanNetPct: meanOf(xs.map((e) => e.pct - ROUND_TRIP_COST_PCT)), t: clusteredT(xs, periodMs).t });
  const e = part(early);
  const l = part(late);
  let verdict: VolumeVerdict = "COLLECTING";
  if (full.periods >= MIN_PERIODS) {
    const pos = full.t !== null && full.t >= T_FULL && l.t !== null && l.t >= T_OOS && (e.meanNetPct ?? 0) > 0 && (l.meanNetPct ?? 0) > 0;
    const revEarly = meanOf(early.map((x) => -x.pct - ROUND_TRIP_COST_PCT));
    const revLate = meanOf(late.map((x) => -x.pct - ROUND_TRIP_COST_PCT));
    const neg = full.t !== null && full.t <= -T_FULL && l.t !== null && l.t <= -T_OOS && (revEarly ?? 0) > 0 && (revLate ?? 0) > 0;
    verdict = pos ? "WORKS ON THIS HISTORY" : neg ? "WORKS REVERSED" : "NO EDGE SHOWN";
  }
  return {
    tf,
    kind,
    slot,
    horizon: cfg.horizonLabels[slot],
    n: ev.length,
    periods: full.periods,
    hitPct: ev.length ? (100 * ev.filter((x) => x.pct > 0).length) / ev.length : null,
    meanPct: meanOf(ev.map((x) => x.pct)),
    meanNetPct: meanOf(ev.map((x) => x.pct - ROUND_TRIP_COST_PCT)),
    meanExcessX: meanOf(ev.map((x) => x.excess)),
    t: full.t,
    early: e,
    late: l,
    verdict,
  };
}

/** Full scorecard: every timeframe x kind x horizon. */
export function buildVolumeScorecard(events: ReadonlyArray<ScoredSignal>, splitT: number | Record<Timeframe, number>): VolumeScoreRow[] {
  const rows: VolumeScoreRow[] = [];
  for (const tf of TIMEFRAME_LIST) {
    const split = typeof splitT === "number" ? splitT : splitT[tf];
    for (const k of SIGNAL_KINDS) for (const s of [0, 1, 2] as const) rows.push(scoreVolumeSignals(tf, k, s, events, split));
  }
  return rows;
}

/** Backtest of one symbol's history on one timeframe: detect, then score each signal at every horizon whose bars exist. */
export function backtestSymbol(symbol: string, cfg: TimeframeConfig, bars: ReadonlyArray<ZoneBar>): ScoredSignal[] {
  const sigs = detectVolumeSignals(symbol, cfg, bars);
  const out: ScoredSignal[] = [];
  const drift = cfg.horizons.map((h) => driftPct(bars, h));
  const maxH = Math.max(...cfg.horizons);
  for (const s of sigs) {
    const after = bars.slice(s.index + 1, s.index + 1 + maxH);
    for (const slot of [0, 1, 2] as const) {
      const pct = forwardPct(s.dir, s.price, after, cfg.horizons[slot]);
      if (pct === null) continue;
      const rX = pct / s.xRangePct;
      out.push({ symbol, tf: cfg.tf, kind: s.kind, dir: s.dir, t: s.t, slot, pct, rX, excess: rX - (s.dir * drift[slot]) / s.xRangePct });
    }
  }
  return out;
}
