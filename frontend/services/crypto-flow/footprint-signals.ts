// services/crypto-flow/footprint-signals.ts
// Pure maths for the Crypto Flow FOOTPRINT research test (no network, no database): price-level buy/sell aggressor volume per
// H1 / H4 candle, built from Binance aggregate trades, four footprint signals and their scorecard.
//
// RULES, fixed before any result was looked at (2026-12-04):
// Footprint: each trade's price is put in a level of size step = 0.05 % of the first trade price of its UTC day (same step for
// every candle of that day, so H1 footprints add up to H4). Per level: buy = taker-buy volume (buyer aggressor), sell = taker-sell.
// A candle needs at least 6 levels to be used. Level volume v = buy + sell; avgV = mean v over the candle's levels.
//  1. stacked     buy imbalance at level i: buy[i] >= 3 * sell[i-1] and v[i] >= 0.5 * avgV (diagonal, as footprint charts compare it);
//                 sell imbalance at level i: sell[i] >= 3 * buy[i+1] and v[i] >= 0.5 * avgV.
//                 3 or more consecutive buy-imbalance levels and no 3-stack of sell -> long; mirror -> short.
//  2. poc_shift   the candle's POC (level with most volume) is above the previous candle's high -> long (value accepted higher);
//                 below the previous candle's low -> short.
//  3. absorb_lvl  sell volume in the lowest 3 levels >= 25 % of the candle's volume and close in the upper half of the range -> long
//                 (sellers absorbed at the low); buy volume in the highest 3 levels >= 25 % and close in the lower half -> short.
//  4. delta_div   high above the previous candle's high, candle delta < 0 and close below the previous high -> short (failed push);
//                 low below the previous low, delta > 0 and close above the previous low -> long.
// Cooldown, horizons, fees, drift correction, clustering and the verdict are the same as the volume signals
// (volume-signals.ts): H1 4h / 24h / 72h, H4 24h / 3d / 7d; 0.2 % fees; pass needs t >= 3.3, last third t >= 2 and net > 0 in both parts.
import { clusteredT, driftPct, forwardPct, MIN_PERIODS, ROUND_TRIP_COST_PCT, T_FULL, T_OOS, TIMEFRAMES, type Timeframe, type VolumeVerdict } from "./volume-signals";
import type { ZoneBar } from "./zones";

export const STEP_FRAC = 0.0005;
export const FOOTPRINT_KINDS = ["stacked", "poc_shift", "absorb_lvl", "delta_div"] as const;
export type FootprintKind = (typeof FOOTPRINT_KINDS)[number];
export const FOOTPRINT_LABEL: Record<FootprintKind, string> = {
  stacked: "Stacked imbalance",
  poc_shift: "POC shift beyond previous candle",
  absorb_lvl: "Level absorption at the extreme",
  delta_div: "Delta divergence (failed push)",
};

/** One footprint candle. levels: level index (price / step, integer) -> [buy, sell] volume. */
export interface FootprintBar {
  t: number;
  open: number;
  high: number;
  low: number;
  close: number;
  step: number;
  levels: Map<number, [number, number]>;
}

/** Builds footprint candles from trades (time-ordered). barMs = candle length. step is fixed per UTC day. */
export class FootprintBuilder {
  private bars = new Map<number, FootprintBar>();
  private dayStep = new Map<number, number>();
  constructor(private readonly barMs: number) {}

  add(tMs: number, price: number, qty: number, buyerIsMaker: boolean): void {
    if (!(price > 0) || !(qty > 0)) return;
    const day = Math.floor(tMs / 86_400_000);
    let step = this.dayStep.get(day);
    if (step === undefined) {
      step = price * STEP_FRAC;
      this.dayStep.set(day, step);
    }
    const bt = Math.floor(tMs / this.barMs) * this.barMs;
    let b = this.bars.get(bt);
    if (!b) {
      b = { t: bt, open: price, high: price, low: price, close: price, step, levels: new Map() };
      this.bars.set(bt, b);
    }
    if (price > b.high) b.high = price;
    if (price < b.low) b.low = price;
    b.close = price;
    const lv = Math.floor(price / b.step);
    let cell = b.levels.get(lv);
    if (!cell) {
      cell = [0, 0];
      b.levels.set(lv, cell);
    }
    // buyer is maker -> the seller hit the bid (sell aggressor); otherwise the buyer lifted the ask
    if (buyerIsMaker) cell[1] += qty;
    else cell[0] += qty;
  }

  /** Candles sorted by time. */
  result(): FootprintBar[] {
    return [...this.bars.values()].sort((a, b) => a.t - b.t);
  }
}

/** Merges consecutive H1 footprints into H4 footprints (same UTC day, so the same step). */
export function mergeFootprints(bars: ReadonlyArray<FootprintBar>, barMs: number): FootprintBar[] {
  const out = new Map<number, FootprintBar>();
  for (const b of bars) {
    const t = Math.floor(b.t / barMs) * barMs;
    let m = out.get(t);
    if (!m) {
      m = { t, open: b.open, high: b.high, low: b.low, close: b.close, step: b.step, levels: new Map() };
      out.set(t, m);
    }
    m.high = Math.max(m.high, b.high);
    m.low = Math.min(m.low, b.low);
    m.close = b.close;
    for (const [lv, [buy, sell]] of b.levels) {
      const c = m.levels.get(lv) ?? [0, 0];
      c[0] += buy;
      c[1] += sell;
      m.levels.set(lv, c);
    }
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

interface Profile {
  idx: number[];
  buy: number[];
  sell: number[];
  total: number;
  delta: number;
  pocPrice: number;
}

function profile(b: FootprintBar): Profile {
  const keys = [...b.levels.keys()].sort((x, y) => x - y);
  // fill gaps so "consecutive" and "lowest 3 levels" mean price levels, not just traded ones
  const idx: number[] = [];
  const buy: number[] = [];
  const sell: number[] = [];
  if (keys.length) {
    for (let k = keys[0]; k <= keys[keys.length - 1]; k++) {
      const c = b.levels.get(k) ?? [0, 0];
      idx.push(k);
      buy.push(c[0]);
      sell.push(c[1]);
    }
  }
  let total = 0, delta = 0, pocV = -1, poc = 0;
  for (let i = 0; i < idx.length; i++) {
    const v = buy[i] + sell[i];
    total += v;
    delta += buy[i] - sell[i];
    if (v > pocV) { pocV = v; poc = idx[i]; }
  }
  return { idx, buy, sell, total, delta, pocPrice: (poc + 0.5) * b.step };
}

export interface FootprintSignal {
  symbol: string;
  tf: Timeframe;
  kind: FootprintKind;
  dir: 1 | -1;
  index: number;
  t: number;
  price: number;
}

function maxRun(flags: boolean[]): number {
  let best = 0, cur = 0;
  for (const f of flags) { cur = f ? cur + 1 : 0; if (cur > best) best = cur; }
  return best;
}

export function detectFootprintSignals(symbol: string, tf: Timeframe, bars: ReadonlyArray<FootprintBar>): FootprintSignal[] {
  const cfg = TIMEFRAMES[tf];
  const out: FootprintSignal[] = [];
  const kept: Partial<Record<FootprintKind, number>> = {};
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    const p = profile(b);
    if (p.idx.length < 6 || !(p.total > 0)) continue;
    const n = p.idx.length;
    const avgV = p.total / n;
    const found: Array<[FootprintKind, 1 | -1]> = [];

    const buyImb = p.idx.map((_, j) => j > 0 && p.buy[j] + p.sell[j] >= 0.5 * avgV && p.buy[j] > 0 && p.buy[j] >= 3 * p.sell[j - 1]);
    const sellImb = p.idx.map((_, j) => j < n - 1 && p.buy[j] + p.sell[j] >= 0.5 * avgV && p.sell[j] > 0 && p.sell[j] >= 3 * p.buy[j + 1]);
    const bRun = maxRun(buyImb) >= 3;
    const sRun = maxRun(sellImb) >= 3;
    if (bRun && !sRun) found.push(["stacked", 1]);
    else if (sRun && !bRun) found.push(["stacked", -1]);

    if (p.pocPrice > prev.high) found.push(["poc_shift", 1]);
    else if (p.pocPrice < prev.low) found.push(["poc_shift", -1]);

    const mid = (b.high + b.low) / 2;
    const lowSell = p.sell[0] + p.sell[1] + p.sell[2];
    const highBuy = p.buy[n - 1] + p.buy[n - 2] + p.buy[n - 3];
    if (lowSell >= 0.25 * p.total && b.close > mid) found.push(["absorb_lvl", 1]);
    else if (highBuy >= 0.25 * p.total && b.close < mid) found.push(["absorb_lvl", -1]);

    if (b.high > prev.high && p.delta < 0 && b.close < prev.high) found.push(["delta_div", -1]);
    else if (b.low < prev.low && p.delta > 0 && b.close > prev.low) found.push(["delta_div", 1]);

    for (const [kind, dir] of found) {
      const last = kept[kind];
      if (last !== undefined && b.t - last < cfg.cooldown * cfg.barMs) continue;
      kept[kind] = b.t;
      out.push({ symbol, tf, kind, dir, index: i, t: b.t, price: b.close });
    }
  }
  return out;
}

export interface ScoredFootprint {
  symbol: string;
  tf: Timeframe;
  kind: FootprintKind;
  dir: 1 | -1;
  t: number;
  slot: 0 | 1 | 2;
  pct: number;
  excess: number;
}

/** Median candle range (percent) of the series: the unit for the drift-corrected excess. */
function medianRangePct(bars: ReadonlyArray<{ high: number; low: number; close: number }>): number {
  const r = bars.filter((b) => b.close > 0).map((b) => (100 * (b.high - b.low)) / b.close).sort((a, b) => a - b);
  if (!r.length) return 1;
  const m = r.length >> 1;
  return r.length % 2 ? r[m] : (r[m - 1] + r[m]) / 2;
}

export function backtestFootprint(symbol: string, tf: Timeframe, bars: ReadonlyArray<FootprintBar>): ScoredFootprint[] {
  const cfg = TIMEFRAMES[tf];
  const zb: ZoneBar[] = bars.map((b) => ({ t: b.t, high: b.high, low: b.low, close: b.close, volume: 0, trades: 0, takerBuy: 0 }));
  const x = medianRangePct(zb) || 1;
  const drift = cfg.horizons.map((h) => driftPct(zb, h));
  const out: ScoredFootprint[] = [];
  for (const s of detectFootprintSignals(symbol, tf, bars)) {
    const after = zb.slice(s.index + 1);
    for (const slot of [0, 1, 2] as const) {
      const pct = forwardPct(s.dir, s.price, after, cfg.horizons[slot]);
      if (pct === null) continue;
      out.push({ symbol, tf, kind: s.kind, dir: s.dir, t: s.t, slot, pct, excess: (pct - s.dir * drift[slot]) / x });
    }
  }
  return out;
}

export interface FootprintScoreRow {
  tf: Timeframe;
  kind: FootprintKind;
  horizon: string;
  n: number;
  periods: number;
  hitPct: number | null;
  meanNetPct: number | null;
  t: number | null;
  earlyNetPct: number | null;
  lateNetPct: number | null;
  lateT: number | null;
  verdict: VolumeVerdict;
}

const meanOf = (xs: number[]) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);

export function scoreFootprint(events: ReadonlyArray<ScoredFootprint>, splitT: Record<Timeframe, number>): FootprintScoreRow[] {
  const rows: FootprintScoreRow[] = [];
  for (const tf of ["1h", "4h"] as const) {
    const cfg = TIMEFRAMES[tf];
    for (const kind of FOOTPRINT_KINDS) {
      for (const slot of [0, 1, 2] as const) {
        const ev = events.filter((e) => e.tf === tf && e.kind === kind && e.slot === slot);
        const periodMs = Math.max(86_400_000, cfg.horizons[slot] * cfg.barMs);
        // clusteredT reads only t and excess
        const asScored = (xs: ScoredFootprint[]) => xs.map((e) => ({ ...e, kind: "spike" as const, rX: e.excess }));
        const early = ev.filter((e) => e.t < splitT[tf]);
        const late = ev.filter((e) => e.t >= splitT[tf]);
        const full = clusteredT(asScored(ev), periodMs);
        const lateT = clusteredT(asScored(late), periodMs).t;
        const eNet = meanOf(early.map((e) => e.pct - ROUND_TRIP_COST_PCT));
        const lNet = meanOf(late.map((e) => e.pct - ROUND_TRIP_COST_PCT));
        let verdict: VolumeVerdict = "COLLECTING";
        if (full.periods >= MIN_PERIODS) {
          const pos = full.t !== null && full.t >= T_FULL && lateT !== null && lateT >= T_OOS && (eNet ?? 0) > 0 && (lNet ?? 0) > 0;
          const rE = meanOf(early.map((e) => -e.pct - ROUND_TRIP_COST_PCT));
          const rL = meanOf(late.map((e) => -e.pct - ROUND_TRIP_COST_PCT));
          const neg = full.t !== null && full.t <= -T_FULL && lateT !== null && lateT <= -T_OOS && (rE ?? 0) > 0 && (rL ?? 0) > 0;
          verdict = pos ? "WORKS ON THIS HISTORY" : neg ? "WORKS REVERSED" : "NO EDGE SHOWN";
        }
        rows.push({
          tf,
          kind,
          horizon: cfg.horizonLabels[slot],
          n: ev.length,
          periods: full.periods,
          hitPct: ev.length ? (100 * ev.filter((e) => e.pct > 0).length) / ev.length : null,
          meanNetPct: meanOf(ev.map((e) => e.pct - ROUND_TRIP_COST_PCT)),
          t: full.t,
          earlyNetPct: eNet,
          lateNetPct: lNet,
          lateT,
          verdict,
        });
      }
    }
  }
  return rows;
}
