// services/crypto-flow/volume-signals.ts
// Pure maths for the Crypto Flow VOLUME SIGNALS and their scorecard (no network, no database, so the validation and
// backtest scripts can import it). Input: closed 5-minute Binance bars (volume and taker-buy volume per bar).
//
// RULES, fixed before any result was looked at (2026-12-04). delta = 2 * takerBuy - volume (buyer- minus seller-aggressor volume).
// Baselines use only bars BEFORE the signal bar: medVol = median volume of the previous 288 bars (24 h),
// medRange = median (high - low) / close of the previous 288 bars. rv = volume / medVol. deltaShare = delta / volume.
//  1. spike     rv >= 4 and |deltaShare| >= 0.20                        -> direction of the aggressors (follow-through)
//  2. breakout  close > highest high of the previous 288 bars, rv >= 2  -> long;  close < lowest low, rv >= 2 -> short
//  3. cvd_div   close > highest close of the previous 47 bars (new 4 h closing high) while the 48-bar delta share <= -0.05
//               (net sellers) -> short; new 4 h closing low (close < lowest close) with 48-bar delta share >= +0.05 (net buyers) -> long (reversal)
//  4. absorb    rv >= 3, bar range <= medRange, |deltaShare| >= 0.15     -> AGAINST the aggressors (they were absorbed: reversal)
// Cooldown: a signal of the same symbol and kind less than 12 bars (1 h) after a kept one is dropped.
//
// Outcome: from the CLOSE of the signal bar to the close 12 / 48 / 288 bars later (1 h / 4 h / 24 h), in the signal's direction:
//   pct = dir * (close[i + h] / close[i] - 1) * 100;  net = pct - ROUND_TRIP_COST_PCT (0.2 %: Binance spot taker 0.1 % per side);
//   rX  = pct / X, X = the typical one-hour range (scoreboard.ts) at the signal, so instruments are comparable.
//   excess = rX - dir * (mean forward return of ALL bars of that symbol over the same horizon, in X units): strips plain market drift
//   (in a rising month every long "works").
// Verdict per kind and horizon: events are averaged per UTC day (several coins fire together, so single events are not independent),
// t = mean / (sd / sqrt(days)) over the daily means of `excess`. 4 kinds x 3 horizons = 12 tests, so the bar is t >= 3.0 (about 5 %
// two-sided after a Bonferroni correction). WORKS ON THIS HISTORY needs ALL of: >= 30 days with events, full-period t >= 3.0,
// the most recent third of the period (never used to choose these rules) with t >= 2.0 in the same direction, and mean `net` > 0
// in both the earlier two thirds and the last third. The mirror image (signal reliably wrong) is reported as WORKS REVERSED.
import { typicalHourRangePct } from "./scoreboard";
import type { ZoneBar } from "./zones";

export const BASE_BARS = 288;
export const COOLDOWN_BARS = 12;
export const HORIZONS = [12, 48, 288] as const;
export type Horizon = (typeof HORIZONS)[number];
export const HORIZON_LABEL: Record<Horizon, string> = { 12: "1h", 48: "4h", 288: "24h" };
export const ROUND_TRIP_COST_PCT = 0.2;
export const T_FULL = 3.0;
export const T_OOS = 2.0;
export const MIN_DAYS = 30;

export const SIGNAL_KINDS = ["spike", "breakout", "cvd_div", "absorb"] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];
export const SIGNAL_LABEL: Record<SignalKind, string> = {
  spike: "Volume spike (follow aggressors)",
  breakout: "24h breakout on volume",
  cvd_div: "CVD divergence (reversal)",
  absorb: "Absorption (fade aggressors)",
};

export interface VolumeSignal {
  symbol: string;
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
  /** Typical one-hour range at the signal, percent of price. */
  xRangePct: number;
}

function median(sorted: number[]): number {
  const n = sorted.length;
  const m = n >> 1;
  return n % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

/** Rolling medians of volume and relative range over the previous BASE_BARS bars (index i uses bars i-288 .. i-1). */
function baselines(bars: ReadonlyArray<ZoneBar>, from: number): { medVol: Float64Array; medRange: Float64Array } {
  const n = bars.length;
  const medVol = new Float64Array(n).fill(NaN);
  const medRange = new Float64Array(n).fill(NaN);
  const rng = (b: ZoneBar) => (b.close > 0 ? (b.high - b.low) / b.close : 0);
  // sorted windows maintained by binary insert/remove: O(n * BASE_BARS) worst case, fast enough for months of 5-minute bars
  const vols: number[] = [];
  const rngs: number[] = [];
  const insert = (arr: number[], v: number) => {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid + 1; else hi = mid; }
    arr.splice(lo, 0, v);
  };
  const remove = (arr: number[], v: number) => {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid + 1; else hi = mid; }
    arr.splice(lo, 1);
  };
  const start = Math.max(0, from - BASE_BARS);
  for (let i = start; i < n; i++) {
    if (vols.length === BASE_BARS) {
      medVol[i] = median(vols);
      medRange[i] = median(rngs);
      remove(vols, bars[i - BASE_BARS].volume);
      remove(rngs, rng(bars[i - BASE_BARS]));
    }
    insert(vols, bars[i].volume);
    insert(rngs, rng(bars[i]));
  }
  return { medVol, medRange };
}

/**
 * Finds the signals on closed bars `from` .. end (default: every bar with a full 24 h baseline), oldest first, with the cooldown.
 * `lastKept` (per kind, epoch ms of the last kept signal before `from`) lets the live tracker continue a cooldown across runs.
 */
export function detectVolumeSignals(
  symbol: string,
  bars: ReadonlyArray<ZoneBar>,
  from = BASE_BARS,
  lastKept: Partial<Record<SignalKind, number>> = {},
): VolumeSignal[] {
  const out: VolumeSignal[] = [];
  if (bars.length <= BASE_BARS) return out;
  const start = Math.max(BASE_BARS, from);
  const { medVol, medRange } = baselines(bars, start);
  const kept: Partial<Record<SignalKind, number>> = { ...lastKept };
  const barMs = 5 * 60_000;
  // rolling 24 h extremes and 4 h delta sums (previous bars only), computed directly: windows are small enough
  for (let i = start; i < bars.length; i++) {
    const b = bars[i];
    if (!(b.volume > 0) || !(medVol[i] > 0) || !(b.close > 0)) continue;
    const rv = b.volume / medVol[i];
    const delta = 2 * b.takerBuy - b.volume;
    const ds = delta / b.volume;
    const found: Array<[SignalKind, 1 | -1]> = [];

    if (rv >= 4 && Math.abs(ds) >= 0.2) found.push(["spike", ds > 0 ? 1 : -1]);

    if (rv >= 2) {
      let hh = -Infinity, ll = Infinity;
      for (let j = i - BASE_BARS; j < i; j++) { if (bars[j].high > hh) hh = bars[j].high; if (bars[j].low < ll) ll = bars[j].low; }
      if (b.close > hh) found.push(["breakout", 1]);
      else if (b.close < ll) found.push(["breakout", -1]);
    }

    let hc = -Infinity, lc = Infinity, dSum = 0, vSum = 0;
    for (let j = i - 47; j < i; j++) { if (bars[j].close > hc) hc = bars[j].close; if (bars[j].close < lc) lc = bars[j].close; }
    for (let j = i - 47; j <= i; j++) { dSum += 2 * bars[j].takerBuy - bars[j].volume; vSum += bars[j].volume; }
    const ds4 = vSum > 0 ? dSum / vSum : 0;
    if (b.close > hc && ds4 <= -0.05) found.push(["cvd_div", -1]);
    else if (b.close < lc && ds4 >= 0.05) found.push(["cvd_div", 1]);

    const range = (b.high - b.low) / b.close;
    if (rv >= 3 && range <= medRange[i] && Math.abs(ds) >= 0.15) found.push(["absorb", ds > 0 ? -1 : 1]);

    if (found.length === 0) continue;
    let x: number | null = null;
    for (const [kind, dir] of found) {
      const prev = kept[kind];
      if (prev !== undefined && b.t - prev < COOLDOWN_BARS * barMs) continue;
      if (x === null) x = typicalHourRangePct(bars.slice(Math.max(0, i + 1 - BASE_BARS), i + 1));
      if (x === null || !(x > 0)) break;
      kept[kind] = b.t;
      out.push({ symbol, kind, dir, index: i, t: b.t, price: b.close, rv, deltaShare: ds, xRangePct: x });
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

/** Mean forward return of every bar (no signal), in X units, per horizon: the drift a signal has to beat. */
export function driftPerBarX(bars: ReadonlyArray<ZoneBar>, xRangePct: number, h: number): number {
  let s = 0, n = 0;
  for (let i = 0; i + h < bars.length; i++) {
    if (bars[i].close > 0) { s += (bars[i + h].close / bars[i].close - 1) * 100; n++; }
  }
  return n > 0 && xRangePct > 0 ? s / n / xRangePct : 0;
}

export interface ScoredSignal {
  symbol: string;
  kind: SignalKind;
  dir: 1 | -1;
  t: number;
  h: Horizon;
  pct: number;
  rX: number;
  excess: number;
}

export type VolumeVerdict = "COLLECTING" | "WORKS ON THIS HISTORY" | "WORKS REVERSED" | "NO EDGE SHOWN";

export interface VolumeScoreRow {
  kind: SignalKind;
  h: Horizon;
  n: number;
  days: number;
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

function dayT(events: ReadonlyArray<ScoredSignal>): { days: number; t: number | null } {
  const byDay = new Map<number, number[]>();
  for (const e of events) {
    const d = Math.floor(e.t / 86_400_000);
    const arr = byDay.get(d) ?? [];
    arr.push(e.excess);
    byDay.set(d, arr);
  }
  const means = [...byDay.values()].map((a) => a.reduce((s, v) => s + v, 0) / a.length);
  const k = means.length;
  if (k < 2) return { days: k, t: null };
  const m = means.reduce((s, v) => s + v, 0) / k;
  const sd = Math.sqrt(means.reduce((s, v) => s + (v - m) * (v - m), 0) / (k - 1));
  return { days: k, t: sd > 0 ? m / (sd / Math.sqrt(k)) : null };
}

const meanOf = (xs: number[]) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);

/** Scores one kind and horizon. `splitT` = epoch ms where the last (out-of-sample) third starts. */
export function scoreVolumeSignals(kind: SignalKind, h: Horizon, events: ReadonlyArray<ScoredSignal>, splitT: number): VolumeScoreRow {
  const ev = events.filter((e) => e.kind === kind && e.h === h);
  const early = ev.filter((e) => e.t < splitT);
  const late = ev.filter((e) => e.t >= splitT);
  const full = dayT(ev);
  const part = (xs: ScoredSignal[]) => ({ n: xs.length, meanNetPct: meanOf(xs.map((e) => e.pct - ROUND_TRIP_COST_PCT)), t: dayT(xs).t });
  const e = part(early);
  const l = part(late);
  let verdict: VolumeVerdict = "COLLECTING";
  if (full.days >= MIN_DAYS) {
    const pos = full.t !== null && full.t >= T_FULL && l.t !== null && l.t >= T_OOS && (e.meanNetPct ?? 0) > 0 && (l.meanNetPct ?? 0) > 0;
    // reversed: the opposite trade would pay after costs in both parts
    const neg =
      full.t !== null && full.t <= -T_FULL && l.t !== null && l.t <= -T_OOS &&
      meanOf(early.map((x) => -x.pct - ROUND_TRIP_COST_PCT))! > 0 && meanOf(late.map((x) => -x.pct - ROUND_TRIP_COST_PCT))! > 0;
    verdict = pos ? "WORKS ON THIS HISTORY" : neg ? "WORKS REVERSED" : "NO EDGE SHOWN";
  }
  return {
    kind,
    h,
    n: ev.length,
    days: full.days,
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

/** Full scorecard: every kind x horizon. */
export function buildVolumeScorecard(events: ReadonlyArray<ScoredSignal>, splitT: number): VolumeScoreRow[] {
  const rows: VolumeScoreRow[] = [];
  for (const k of SIGNAL_KINDS) for (const h of HORIZONS) rows.push(scoreVolumeSignals(k, h, events, splitT));
  return rows;
}

/** Backtest of one symbol's history: detect, then score each signal at every horizon whose bars exist. */
export function backtestSymbol(symbol: string, bars: ReadonlyArray<ZoneBar>): ScoredSignal[] {
  const sigs = detectVolumeSignals(symbol, bars);
  const out: ScoredSignal[] = [];
  // drift per horizon in percent per bar-start (converted with each signal's own X)
  const driftPct: Record<number, number> = {};
  for (const h of HORIZONS) driftPct[h] = driftPerBarX(bars, 1, h);
  for (const s of sigs) {
    const after = bars.slice(s.index + 1, s.index + 1 + 288);
    for (const h of HORIZONS) {
      const pct = forwardPct(s.dir, s.price, after, h);
      if (pct === null) continue;
      const rX = pct / s.xRangePct;
      out.push({ symbol, kind: s.kind, dir: s.dir, t: s.t, h, pct, rX, excess: rX - (s.dir * driftPct[h]) / s.xRangePct });
    }
  }
  return out;
}
