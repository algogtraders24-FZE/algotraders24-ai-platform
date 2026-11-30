// lib/chart-engine/annotations/at24-indicators.ts
// AT24 marketplace indicators, DEMO edition for the Pro Chart: Regime Pulse, Zone Pro and Divergence Pro.
// Ported from the TradingView versions (same measurements, same thresholds). The demo shows what the indicator DRAWS
// (regime badge, fresh zones, divergence lines) so it can be explained in education videos. It deliberately leaves out
// the paid parts: no trade plan, no retest / divergence scorecard, no alerts, and only the most recent items.
// Descriptive tools. Not signals, no prediction.
import type { ChartCandle } from "@/types/chart-data";
import type { ChartAnnotation, DivergenceAnnotation, HLineAnnotation, MarkerAnnotation, RegimeAnnotation, ZoneAnnotation } from "./types";

/** Wilder smoothing (TradingView's ta.rma), seeded with the simple average of the first `n` values. */
function rma(values: number[], n: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  if (values.length < n) return out;
  let s = 0;
  for (let i = 0; i < n; i++) s += values[i];
  out[n - 1] = s / n;
  for (let i = n; i < values.length; i++) out[i] = (out[i - 1] * (n - 1) + values[i]) / n;
  return out;
}

function trueRange(c: readonly ChartCandle[]): number[] {
  return c.map((x, i) => (i === 0 ? x.high - x.low : Math.max(x.high - x.low, Math.abs(x.high - c[i - 1].close), Math.abs(x.low - c[i - 1].close))));
}

export function atrSeries14(c: readonly ChartCandle[]): number[] {
  return rma(trueRange(c), 14);
}

function rsiSeries(close: number[], n: number): number[] {
  const up: number[] = [0];
  const dn: number[] = [0];
  for (let i = 1; i < close.length; i++) {
    const d = close[i] - close[i - 1];
    up.push(Math.max(d, 0));
    dn.push(Math.max(-d, 0));
  }
  const u = rma(up, n);
  const d = rma(dn, n);
  return u.map((x, i) => (Number.isNaN(x) || Number.isNaN(d[i]) ? NaN : d[i] === 0 ? 100 : 100 - 100 / (1 + x / d[i])));
}

// ---------- Squeeze Meter (state only: Bollinger(20, 2) inside Keltner(20, 1.5 x ATR14); a release counts after a squeeze of 6+ bars)
function sma(values: number[], n: number, i: number): number {
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += values[k];
  return s / n;
}

function squeezeFlags(c: readonly ChartCandle[]): boolean[] {
  const close = c.map((x) => x.close);
  const atr = atrSeries14(c);
  return close.map((_v, i) => {
    if (i < 20 || Number.isNaN(atr[i])) return false;
    const basis = sma(close, 20, i);
    let v = 0;
    for (let k = i - 19; k <= i; k++) v += (close[k] - basis) ** 2;
    const dev = Math.sqrt(v / 20);
    return basis + 2 * dev < basis + 1.5 * atr[i] && basis - 2 * dev > basis - 1.5 * atr[i];
  });
}

export function squeezeState(c: readonly ChartCandle[]): string {
  const f = squeezeFlags(c);
  const n = f.length;
  if (n < 30) return "";
  if (f[n - 1]) {
    let run = 0;
    for (let i = n - 1; i >= 0 && f[i]; i--) run++;
    return `SQUEEZE ON ${run} bars`;
  }
  let since = 0;
  for (let i = n - 1; i >= 0 && !f[i] && since <= 5; i--) since++;
  if (since <= 5 && n - 1 - since >= 0) {
    let run = 0;
    for (let i = n - 1 - since; i >= 0 && f[i]; i--) run++;
    if (run >= 6) return since === 1 ? "squeeze released on the last bar" : `squeeze released ${since - 1} bar${since === 2 ? "" : "s"} ago`;
  }
  return "";
}

// ---------- Regime Pulse
export const REGIME_DEFAULTS = { erLen: 20, lookback: 500, erTrend: 0.35, erRange: 0.2, pctHigh: 70, pctQuiet: 25 } as const;

export function computeRegime(c: readonly ChartCandle[]): RegimeAnnotation | null {
  const d = REGIME_DEFAULTS;
  const n = c.length;
  if (n < d.erLen + 40) return null;
  const atr = atrSeries14(c);
  const i = n - 1;
  const net = Math.abs(c[i].close - c[i - d.erLen].close);
  let path = 0;
  for (let k = i - d.erLen + 1; k <= i; k++) path += Math.abs(c[k].close - c[k - 1].close);
  const er = path > 0 ? net / path : 0;
  // percentrank: share of the previous `lookback` bars whose ATR is lower than the current one (0..100)
  const from = Math.max(0, i - d.lookback);
  let lower = 0;
  let cnt = 0;
  for (let k = from; k < i; k++) {
    if (Number.isNaN(atr[k])) continue;
    cnt++;
    if (atr[k] < atr[i]) lower++;
  }
  if (cnt < 30 || Number.isNaN(atr[i])) return null;
  const rank = (100 * lower) / cnt;
  const regime: RegimeAnnotation["regime"] =
    rank <= d.pctQuiet ? "QUIET" : er >= d.erTrend ? (rank >= d.pctHigh ? "STRONG TREND" : "TREND") : er <= d.erRange ? (rank >= d.pctHigh ? "CHOP" : "RANGE") : "MIXED";
  return { id: "at24-regime", group: "at24", label: "AT24 Regime Pulse", type: "regime", regime, er, rank, squeeze: squeezeState(c) };
}

// ---------- Zone Pro (fresh supply and demand zones, no plan, no scorecard)
export const ZONE_DEFAULTS = { impK: 1.5, baseMax: 0.9, maxBase: 3, maxH: 2.0, maxAge: 200, drawPerSide: 3 } as const;

export function computeZonePro(c: readonly ChartCandle[]): ZoneAnnotation[] {
  const d = ZONE_DEFAULTS;
  const n = c.length;
  if (n < 60) return [];
  const atr = atrSeries14(c);
  interface Z { j: number; start: number; dir: 1 | -1; top: number; bot: number }
  const zones: Z[] = [];
  for (let j = 30; j < n; j++) {
    const a = atr[j - 1];
    if (!(a > 0)) continue;
    const rg = c[j].high - c[j].low;
    const bd = Math.abs(c[j].close - c[j].open);
    if (!(rg >= d.impK * a && bd >= 0.6 * rg)) continue;
    const dir: 1 | -1 = c[j].close > c[j].open ? 1 : -1;
    let cb = 0;
    let zh = -Infinity;
    let zl = Infinity;
    let first = j;
    for (let k = j - 1; k >= 1; k--) {
      if (cb >= d.maxBase) break;
      if (c[k].high - c[k].low >= d.baseMax * a) break;
      zh = Math.max(zh, c[k].high);
      zl = Math.min(zl, c[k].low);
      first = k;
      cb++;
    }
    if (cb === 0) continue;
    if (dir > 0 && !(c[j].close > zh)) continue;
    if (dir < 0 && !(c[j].close < zl)) continue;
    if (zh - zl > d.maxH * a) continue;
    zones.push({ j, start: first, dir, top: zh, bot: zl });
  }
  // fresh = price has not come back into the zone since the impulse, and the zone is not older than maxAge bars
  const fresh = zones.filter((z) => {
    if (n - 1 - z.j > d.maxAge) return false;
    for (let k = z.j + 1; k < n; k++) {
      if (z.dir > 0 ? c[k].low <= z.top : c[k].high >= z.bot) return false;
    }
    return true;
  });
  const px = c[n - 1].close;
  const mid = (z: Z) => (z.top + z.bot) / 2;
  const pick = (dir: 1 | -1) => fresh.filter((z) => z.dir === dir).sort((a, b) => Math.abs(mid(a) - px) - Math.abs(mid(b) - px)).slice(0, d.drawPerSide);
  return [...pick(1), ...pick(-1)].map((z): ZoneAnnotation => ({
    id: `at24-zone-${z.dir > 0 ? "d" : "s"}-${c[z.j].time}`,
    group: "at24",
    label: z.dir > 0 ? "Zone Pro demand" : "Zone Pro supply",
    type: "zone",
    kind: "zonePro",
    bias: z.dir > 0 ? "bullish" : "bearish",
    startTime: c[z.start].time,
    endTime: null,
    low: z.bot,
    high: z.top,
  }));
}

// ---------- Divergence Pro (RSI divergence between confirmed swings, no plan, no scorecard)
export const DIVERGENCE_DEFAULTS = { rsiLen: 14, swK: 5, minSep: 6, maxSep: 60, minDiff: 2.0, drawN: 6 } as const;

export function computeDivergencePro(c: readonly ChartCandle[]): DivergenceAnnotation[] {
  const d = DIVERGENCE_DEFAULTS;
  const n = c.length;
  if (n < 2 * d.swK + 30) return [];
  const rsi = rsiSeries(c.map((x) => x.close), d.rsiLen).map((x) => (Number.isNaN(x) ? 50 : x));
  const events: DivergenceAnnotation[] = [];
  let lastLow = -1;
  let lastHigh = -1;
  for (let p = d.swK + 1; p <= n - 1 - d.swK; p++) {
    let isLow = true;
    let isHigh = true;
    for (let j = p - d.swK; j < p; j++) {
      if (c[j].low <= c[p].low) isLow = false;
      if (c[j].high >= c[p].high) isHigh = false;
    }
    for (let j = p + 1; j <= p + d.swK; j++) {
      if (c[j].low < c[p].low) isLow = false;
      if (c[j].high > c[p].high) isHigh = false;
    }
    if (isLow) {
      if (lastLow >= 0 && p - lastLow >= d.minSep && p - lastLow <= d.maxSep && c[p].low < c[lastLow].low && rsi[p] > rsi[lastLow] + d.minDiff) {
        events.push({ id: `at24-div-bull-${c[p].time}`, group: "at24", label: "bull", type: "divergence", bias: "bullish", t1: c[lastLow].time, t2: c[p].time, price1: c[lastLow].low, price2: c[p].low });
      }
      lastLow = p;
    }
    if (isHigh) {
      if (lastHigh >= 0 && p - lastHigh >= d.minSep && p - lastHigh <= d.maxSep && c[p].high > c[lastHigh].high && rsi[p] < rsi[lastHigh] - d.minDiff) {
        events.push({ id: `at24-div-bear-${c[p].time}`, group: "at24", label: "bear", type: "divergence", bias: "bearish", t1: c[lastHigh].time, t2: c[p].time, price1: c[lastHigh].high, price2: c[p].high });
      }
      lastHigh = p;
    }
  }
  return events.slice(-d.drawN);
}

/** The AT24 demo indicators a trader can add one by one from the Indicators menu. */
export type At24Id = "regime" | "zones" | "divergence" | "setup" | "round" | "expected" | "nyor" | "candles" | "fib" | "levels" | "gap" | "asia";
export const AT24_INDICATORS: readonly { id: At24Id; label: string; hint: string }[] = [
  { id: "regime", label: "Regime Pulse", hint: "Trend / range / chop badge + squeeze state" },
  { id: "zones", label: "Zone Pro", hint: "Fresh supply and demand zones" },
  { id: "divergence", label: "Divergence Pro", hint: "RSI divergence lines" },
  { id: "setup", label: "Setup Pro", hint: "Pullback and squeeze-release markers" },
  { id: "round", label: "Round Levels", hint: "Round-number grid around price" },
  { id: "expected", label: "Expected Range", hint: "Day open and expected high / low" },
  { id: "nyor", label: "NY Opening Range", hint: "09:30-10:00 New York box (M30 and below)" },
  { id: "asia", label: "Session Range Box", hint: "Asian range 00:00-07:00 UTC, coloured by the break (H4 and below)" },
  { id: "levels", label: "Liquidity Levels", hint: "Previous day / week / month high and low (UTC)" },
  { id: "fib", label: "Auto Fib Zones", hint: "Last swing leg with 38.2-61.8 zone and retracement lines" },
  { id: "gap", label: "Weekend Gap Tracker", hint: "Latest weekend gap and whether it filled (H1 and below)" },
  { id: "candles", label: "Candle Pattern Lab", hint: "Engulfing (E) and pin bar (P) markers" },
];

/** Which indicator an annotation belongs to (ids are prefixed by the compute functions). */
export function at24Source(a: ChartAnnotation): At24Id | null {
  const id = a.id;
  if (id.startsWith("at24-regime")) return "regime";
  if (id.startsWith("at24-zone-")) return "zones";
  if (id.startsWith("at24-div-")) return "divergence";
  if (id.startsWith("at24-setup-")) return "setup";
  if (id.startsWith("at24-rn-")) return "round";
  if (id.startsWith("at24-er-")) return "expected";
  if (id.startsWith("at24-nyor-")) return "nyor";
  if (id.startsWith("at24-asia-")) return "asia";
  if (id.startsWith("at24-lv-")) return "levels";
  if (id.startsWith("at24-fib-")) return "fib";
  if (id.startsWith("at24-gap-")) return "gap";
  if (id.startsWith("at24-cpl-")) return "candles";
  return null;
}

/** Only the chosen indicators (the menu adds them one by one). */
export function computeAt24Selected(c: readonly ChartCandle[], ids: ReadonlySet<At24Id>): ChartAnnotation[] {
  const out: ChartAnnotation[] = [];
  if (ids.has("regime")) { const r = computeRegime(c); if (r) out.push(r); }
  if (ids.has("zones")) out.push(...computeZonePro(c));
  if (ids.has("divergence")) out.push(...computeDivergencePro(c));
  if (ids.has("setup")) out.push(...computeSetupMarkers(c));
  if (ids.has("round")) out.push(...computeRoundLevels(c));
  if (ids.has("expected")) out.push(...computeExpectedRange(c));
  if (ids.has("nyor")) out.push(...computeNyOpeningRange(c));
  if (ids.has("asia")) out.push(...computeAsiaRange(c));
  if (ids.has("levels")) out.push(...computeLiquidityLevels(c));
  if (ids.has("fib")) out.push(...computeAutoFib(c));
  if (ids.has("gap")) out.push(...computeWeekendGap(c));
  if (ids.has("candles")) out.push(...computeCandlePatterns(c));
  return out;
}

/** All demo indicators together. */
export function computeAt24Demo(c: readonly ChartCandle[]): ChartAnnotation[] {
  return computeAt24Selected(c, new Set(AT24_INDICATORS.map((x) => x.id)));
}

// ---------- Round Levels (grid of round numbers around price; step chosen from the price size: 2000 gives 10 / 50 / 100, 1.08 gives 0.01 / 0.05 / 0.1)
export function computeRoundLevels(c: readonly ChartCandle[]): HLineAnnotation[] {
  if (c.length < 2) return [];
  const last = c[c.length - 1];
  if (!(last.close > 0)) return [];
  const big = Math.pow(10, Math.floor(Math.log10(last.close)) - 1);
  const mid = big / 2;
  const out: HLineAnnotation[] = [];
  const t0 = c[0].time;
  const decimals = big >= 1 ? 0 : Math.min(5, Math.ceil(-Math.log10(big)) + 1);
  const add = (step: number, lines: number, colorKey: HLineAnnotation["colorKey"], skipStep: number | null) => {
    const base = Math.floor(last.close / step) * step;
    for (let k = -lines + 1; k <= lines; k++) {
      const lv = base + k * step;
      if (skipStep && Math.abs(lv / skipStep - Math.round(lv / skipStep)) < 1e-6) continue;
      out.push({ id: `at24-rn-${step}-${k}`, group: "at24", label: lv.toFixed(decimals), type: "hline", price: lv, startTime: t0, colorKey, dashed: true });
    }
  };
  add(big, 3, "gold", null);
  add(mid, 3, "aqua", big);
  return out;
}

// ---------- Expected Range (average range of the previous complete UTC days: day open, expected high = day low so far + range, expected low = day high so far - range)
export function computeExpectedRange(c: readonly ChartCandle[]): HLineAnnotation[] {
  const n = c.length;
  if (n < 50) return [];
  const gaps = c.slice(1).map((x, i) => x.time - c[i].time).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)];
  if (!(step > 0) || step > 4 * 3600_000) return [];
  const DAY = 86400_000;
  const days = new Map<number, { open: number; hi: number; lo: number; first: number }>();
  for (const x of c) {
    const k = Math.floor(x.time / DAY);
    const d = days.get(k);
    if (!d) days.set(k, { open: x.open, hi: x.high, lo: x.low, first: x.time });
    else { d.hi = Math.max(d.hi, x.high); d.lo = Math.min(d.lo, x.low); }
  }
  const keys = [...days.keys()].sort((a, b) => a - b);
  if (keys.length < 5) return []; // the first day is partial and today is still running: need at least 3 complete days between them
  const today = days.get(keys[keys.length - 1])!;
  const complete = keys.slice(1, -1).map((k) => days.get(k)!.hi - days.get(k)!.lo);
  const use = complete.slice(-14);
  if (use.length < 3) return [];
  const exp = use.reduce((a, b) => a + b, 0) / use.length;
  const t = today.first;
  return [
    { id: "at24-er-open", group: "at24", label: `day open ${today.open.toFixed(2)}`, type: "hline", price: today.open, startTime: t, colorKey: "grey", dashed: false },
    { id: "at24-er-hi", group: "at24", label: `expected high ${(today.lo + exp).toFixed(2)} (${use.length}d avg)`, type: "hline", price: today.lo + exp, startTime: t, colorKey: "red", dashed: false },
    { id: "at24-er-lo", group: "at24", label: `expected low ${(today.hi - exp).toFixed(2)}`, type: "hline", price: today.hi - exp, startTime: t, colorKey: "green", dashed: false },
  ];
}

// ---------- NY Opening Range (09:30-10:00 New York time box per day, coloured by the first close beyond it until 16:00)
const NY_FMT = typeof Intl !== "undefined"
  ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
  : null;
function nyParts(ms: number): { key: string; min: number } | null {
  if (!NY_FMT) return null;
  const p: Record<string, string> = {};
  for (const x of NY_FMT.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { key: `${p.year}${p.month}${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

export function computeNyOpeningRange(c: readonly ChartCandle[], maxDays = 5): ZoneAnnotation[] {
  if (c.length < 20) return [];
  const gaps = c.slice(1).map((x, i) => x.time - c[i].time).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)];
  if (!(step > 0) || step > 30 * 60_000) return [];
  const S = 9 * 60 + 30, L = 30, E = 16 * 60;
  interface D { hi: number; lo: number; first: number; lastT: number; brk: 0 | 1 | -1; has: boolean }
  const byDay = new Map<string, D>();
  const order: string[] = [];
  for (const x of c) {
    const q = nyParts(x.time);
    if (!q) return [];
    let d = byDay.get(q.key);
    if (!d) { d = { hi: -Infinity, lo: Infinity, first: 0, lastT: 0, brk: 0, has: false }; byDay.set(q.key, d); order.push(q.key); }
    if (q.min >= S && q.min < S + L) {
      if (!d.has) { d.has = true; d.first = x.time; }
      d.hi = Math.max(d.hi, x.high); d.lo = Math.min(d.lo, x.low); d.lastT = x.time;
    } else if (q.min >= S + L && q.min <= E && d.has) {
      d.lastT = x.time;
      if (d.brk === 0) { if (x.close > d.hi) d.brk = 1; else if (x.close < d.lo) d.brk = -1; }
    }
  }
  return order.filter((k) => byDay.get(k)!.has).slice(-maxDays).map((k): ZoneAnnotation => {
    const d = byDay.get(k)!;
    return { id: `at24-nyor-${k}`, group: "at24", label: d.brk === 1 ? "NY OR broke up" : d.brk === -1 ? "NY OR broke down" : "NY OR", type: "zone", kind: "zonePro", bias: d.brk === 1 ? "bullish" : d.brk === -1 ? "bearish" : null, startTime: d.first, endTime: d.lastT, low: d.lo, high: d.hi };
  });
}

// ---------- Setup Pro (demo: only the setup MARKERS; no entry / stop / target levels and no scorecard)
function emaSeries(v: number[], n: number): number[] {
  const out: number[] = new Array(v.length).fill(NaN);
  if (v.length < n) return out;
  let s = 0;
  for (let i = 0; i < n; i++) s += v[i];
  out[n - 1] = s / n;
  const k = 2 / (n + 1);
  for (let i = n; i < v.length; i++) out[i] = v[i] * k + out[i - 1] * (1 - k);
  return out;
}

export function computeSetupMarkers(c: readonly ChartCandle[], drawN = 4, recent = 200): MarkerAnnotation[] {
  const n = c.length;
  if (n < 215) return [];
  const close = c.map((x) => x.close);
  const ef = emaSeries(close, 20), em = emaSeries(close, 50), es = emaSeries(close, 200);
  const atr = atrSeries14(c);
  const sq = squeezeFlags(c);
  const trend: number[] = new Array(n).fill(0);
  for (let i = 205; i < n; i++) {
    const slope = em[i] - em[i - 5];
    trend[i] = ef[i] > em[i] && em[i] > es[i] && slope > 0.1 * atr[i] ? 1 : ef[i] < em[i] && em[i] < es[i] && -slope > 0.1 * atr[i] ? -1 : 0;
  }
  const out: MarkerAnnotation[] = [];
  let run = 0;
  for (let i = 1; i < n; i++) {
    const runPrev = run;
    run = sq[i] ? run + 1 : 0;
    if (i < n - recent) continue;
    const touchUp = trend[i] === 1 && c[i].low <= ef[i] && (c[i - 1].low > ef[i - 1] || trend[i - 1] !== 1);
    const touchDn = trend[i] === -1 && c[i].high >= ef[i] && (c[i - 1].high < ef[i - 1] || trend[i - 1] !== -1);
    const pb = touchUp ? 1 : touchDn ? -1 : 0;
    const sqDir = !sq[i] && runPrev >= 6 && atr[i] > 0 ? (c[i].close >= sma(close, 20, i) ? 1 : -1) : 0;
    const dir = pb !== 0 ? pb : sqDir;
    if (dir === 0) continue;
    out.push({ id: `at24-setup-${c[i].time}`, group: "at24", type: "marker", kind: "setup", bias: dir > 0 ? "bullish" : "bearish", time: c[i].time, price: dir > 0 ? c[i].low : c[i].high, label: `${pb !== 0 ? "PB" : "SQ"} ${dir > 0 ? "long" : "short"}` });
  }
  return out.slice(-drawN);
}

// ---------- Candle Pattern Lab (engulfing and pin-bar markers on candles of at least 0.5 ATR; the statistics table of the paid version is not part of the demo)
export function computeCandlePatterns(c: readonly ChartCandle[], lookback = 150, drawN = 14): MarkerAnnotation[] {
  const n = c.length;
  if (n < 30) return [];
  const atr = atrSeries14(c);
  const out: MarkerAnnotation[] = [];
  for (let i = Math.max(1, n - lookback); i < n; i++) {
    const a = atr[i];
    const rg = c[i].high - c[i].low;
    if (!(a > 0) || rg < 0.5 * a || rg <= 0) continue;
    const o = c[i].open, cl = c[i].close, po = c[i - 1].open, pc = c[i - 1].close;
    const body = Math.abs(cl - o), pbody = Math.abs(pc - po);
    const lowerW = Math.min(o, cl) - c[i].low, upperW = c[i].high - Math.max(o, cl);
    const add = (tag: string, bull: boolean) => out.push({ id: `at24-cpl-${tag}-${c[i].time}`, group: "at24", type: "marker", kind: "setup", bias: bull ? "bullish" : "bearish", time: c[i].time, price: bull ? c[i].low : c[i].high, label: tag });
    if (cl > o && pc < po && o <= pc && cl >= po && body > pbody) add("E+", true);
    if (cl < o && pc > po && o >= pc && cl <= po && body > pbody) add("E-", false);
    if (body <= 0.3 * rg && lowerW >= 0.6 * rg) add("P+", true);
    if (body <= 0.3 * rg && upperW >= 0.6 * rg) add("P-", false);
  }
  return out.slice(-drawN);
}

// ---------- Auto Fib Zones (the last confirmed swing leg with its 23.6 / 38.2 / 50 / 61.8 / 78.6 retracement lines and the 38.2-61.8 zone)
export function computeAutoFib(c: readonly ChartCandle[], k = 5): (HLineAnnotation | ZoneAnnotation)[] {
  const n = c.length;
  if (n < 2 * k + 10) return [];
  const sw: { i: number; p: number; d: 1 | -1 }[] = [];
  const add = (d: 1 | -1, i: number, p: number) => {
    const last = sw[sw.length - 1];
    if (last && last.d === d) {
      if ((d === 1 && p > last.p) || (d === -1 && p < last.p)) { last.i = i; last.p = p; }
    } else sw.push({ i, p, d });
  };
  for (let i = k; i < n - k; i++) {
    let isH = true, isL = true;
    for (let j = i - k; j < i; j++) { if (c[j].high >= c[i].high) isH = false; if (c[j].low <= c[i].low) isL = false; }
    for (let j = i + 1; j <= i + k; j++) { if (c[j].high >= c[i].high) isH = false; if (c[j].low <= c[i].low) isL = false; }
    if (isH) add(1, i, c[i].high);
    if (isL) add(-1, i, c[i].low);
  }
  if (sw.length < 2) return [];
  const a = sw[sw.length - 2], b = sw[sw.length - 1];
  const t = c[b.i].time;
  const priceAt = (lv: number) => b.p - lv * (b.p - a.p); // lv 0 = the end of the leg, 1 = its start
  const out: (HLineAnnotation | ZoneAnnotation)[] = [];
  for (const lv of [0.236, 0.382, 0.5, 0.618, 0.786]) {
    out.push({ id: `at24-fib-${lv}`, group: "at24", label: `fib ${(lv * 100).toFixed(1).replace(".0", "")}%`, type: "hline", price: priceAt(lv), startTime: t, colorKey: "gold", dashed: true });
  }
  out.push({ id: "at24-fib-zone", group: "at24", label: b.d === 1 ? "fib zone (pullback of the up leg)" : "fib zone (pullback of the down leg)", type: "zone", kind: "zonePro", bias: null, startTime: t, endTime: null, low: Math.min(priceAt(0.382), priceAt(0.618)), high: Math.max(priceAt(0.382), priceAt(0.618)) });
  return out;
}

// ---------- Liquidity Levels (previous day / week / month high and low, UTC periods)
export function computeLiquidityLevels(c: readonly ChartCandle[]): HLineAnnotation[] {
  const n = c.length;
  if (n < 30) return [];
  const gaps = c.slice(1).map((x, i) => x.time - c[i].time).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)];
  if (!(step > 0) || step > 24 * 3600_000) return [];
  const DAY = 86400_000;
  const keyOf: Record<"D" | "W" | "M", (t: number) => number> = {
    D: (t) => Math.floor(t / DAY),
    W: (t) => Math.floor((t - 4 * DAY) / (7 * DAY)), // weeks start on Monday 00:00 UTC (1970-01-01 was a Thursday)
    M: (t) => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); },
  };
  const out: HLineAnnotation[] = [];
  const spec: { f: "D" | "W" | "M"; hi: string; lo: string; colorKey: HLineAnnotation["colorKey"]; span: number }[] = [
    { f: "D", hi: "PDH", lo: "PDL", colorKey: "gold", span: DAY },
    { f: "W", hi: "PWH", lo: "PWL", colorKey: "aqua", span: 7 * DAY },
    { f: "M", hi: "PMH", lo: "PML", colorKey: "grey", span: 28 * DAY },
  ];
  for (const s of spec) {
    const cur = keyOf[s.f](c[n - 1].time);
    let startCur = n - 1;
    while (startCur > 0 && keyOf[s.f](c[startCur - 1].time) === cur) startCur--;
    const prevKey = keyOf[s.f](c[Math.max(0, startCur - 1)].time);
    if (startCur === 0 || prevKey === cur) continue;
    let hi = -Infinity, lo = Infinity, first = startCur - 1;
    for (let i = startCur - 1; i >= 0 && keyOf[s.f](c[i].time) === prevKey; i--) { hi = Math.max(hi, c[i].high); lo = Math.min(lo, c[i].low); first = i; }
    // the previous period must be fully covered: either earlier candles exist, or the history starts at (within two candles of) its first moment
    if (first === 0) {
      const startOf = s.f === "D" ? prevKey * DAY : s.f === "W" ? prevKey * 7 * DAY + 4 * DAY : Date.UTC(Math.floor(prevKey / 12), prevKey % 12, 1);
      if (c[0].time - startOf > step * 2) continue;
    }
    out.push({ id: `at24-lv-${s.hi}`, group: "at24", label: `${s.hi} ${hi.toFixed(2)}`, type: "hline", price: hi, startTime: c[startCur].time, colorKey: s.colorKey, dashed: false });
    out.push({ id: `at24-lv-${s.lo}`, group: "at24", label: `${s.lo} ${lo.toFixed(2)}`, type: "hline", price: lo, startTime: c[startCur].time, colorKey: s.colorKey, dashed: false });
  }
  return out;
}

// ---------- Weekend Gap Tracker (the latest gap after a break of more than 12 hours; hourly or smaller candles; filled when price trades back to the old close)
export function computeWeekendGap(c: readonly ChartCandle[]): ZoneAnnotation[] {
  const n = c.length;
  if (n < 40) return [];
  const gaps = c.slice(1).map((x, i) => x.time - c[i].time).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)];
  if (!(step > 0) || step > 3600_000) return [];
  const atr = atrSeries14(c);
  for (let i = n - 1; i >= 16; i--) {
    if (c[i].time - c[i - 1].time <= 12 * 3600_000) continue;
    const a = atr[i - 1];
    const size = c[i].open - c[i - 1].close;
    if (!(a > 0) || Math.abs(size) < 0.1 * a) continue;
    let filled = -1;
    for (let j = i; j < n; j++) {
      if ((size > 0 && c[j].low <= c[i - 1].close) || (size < 0 && c[j].high >= c[i - 1].close)) { filled = j; break; }
    }
    return [{ id: `at24-gap-${c[i].time}`, group: "at24", label: filled >= 0 ? "weekend gap (filled)" : "weekend gap (open)", type: "zone", kind: "zonePro", bias: null, startTime: c[i].time, endTime: filled >= 0 ? c[filled].time : null, low: Math.min(c[i - 1].close, c[i].open), high: Math.max(c[i - 1].close, c[i].open) }];
  }
  return [];
}

// ---------- Session Range Box (the Asian range 00:00-07:00 UTC per day, coloured by the first close beyond it until 21:00 UTC; last 5 days)
export function computeAsiaRange(c: readonly ChartCandle[], maxDays = 5): ZoneAnnotation[] {
  const n = c.length;
  if (n < 40) return [];
  const gaps = c.slice(1).map((x, i) => x.time - c[i].time).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)];
  if (!(step > 0) || step > 4 * 3600_000) return [];
  const DAY = 86400_000;
  interface D { hi: number; lo: number; first: number; lastT: number; brk: 0 | 1 | -1; has: boolean }
  const byDay = new Map<number, D>();
  const order: number[] = [];
  for (const x of c) {
    const key = Math.floor(x.time / DAY);
    const h = ((x.time % DAY) / 3600_000);
    let d = byDay.get(key);
    if (!d) { d = { hi: -Infinity, lo: Infinity, first: 0, lastT: 0, brk: 0, has: false }; byDay.set(key, d); order.push(key); }
    if (h < 7) {
      if (!d.has) { d.has = true; d.first = x.time; }
      d.hi = Math.max(d.hi, x.high); d.lo = Math.min(d.lo, x.low); d.lastT = x.time;
    } else if (h < 21 && d.has) {
      d.lastT = x.time;
      if (d.brk === 0) { if (x.close > d.hi) d.brk = 1; else if (x.close < d.lo) d.brk = -1; }
    }
  }
  return order.filter((k) => byDay.get(k)!.has).slice(-maxDays).map((k): ZoneAnnotation => {
    const d = byDay.get(k)!;
    return { id: `at24-asia-${k}`, group: "at24", label: d.brk === 1 ? "Asia range, broke up" : d.brk === -1 ? "Asia range, broke down" : "Asia range", type: "zone", kind: "zonePro", bias: d.brk === 1 ? "bullish" : d.brk === -1 ? "bearish" : null, startTime: d.first, endTime: d.lastT, low: d.lo, high: d.hi };
  });
}
