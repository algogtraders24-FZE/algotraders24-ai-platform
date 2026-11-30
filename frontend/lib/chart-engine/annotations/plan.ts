// lib/chart-engine/annotations/plan.ts
// Trade-plan card for Professional Mode (policy: trade plans ARE allowed 2026-11-19, with evidence, risk and a
// MEASURED record; no promises, no invented numbers). Everything here is a pure function of the candle series.
//
// Plan rule ("structure retest"), the same rule is measured on the loaded history:
//   1. Bias = direction of the latest BOS / CHoCH.
//   2. Setup = an active order-block / OTE / FVG zone of that bias: price inside it = market entry; otherwise a limit entry at the
//      nearest zone on the retracement side (at most 3 ATR away). Stop = beyond the far edge of the zone by 0.25 ATR. Target = entry +/- 2 x risk.
//   4. Otherwise: "stand aside" with the reason stated.
// Score = number of confluences present (max 5): order block, OTE overlap, FVG overlap, price in discount (long) /
// premium (short), and a recent sweep in the same direction. It is a count of rules that agree, NOT a probability.
// Record = the same rule replayed bar by bar on the loaded candles (no look-ahead; stop first if both hit in one
// bar; open trades marked to market after PLAN_MAX_HOLD bars): n, average R, share that reached the target first.

import type { ChartCandle } from "@/types/chart-data";
import { computeAnnotations } from "./compute";
import { ema, rsi } from "./readout";
import type { ZoneAnnotation } from "./types";

export const PLAN_RR = 2;
/** Bars a limit entry may wait for its fill, and bars a live trade is held before it is marked to market (shared by the replay and by recorded signals). */
export const PLAN_MAX_HOLD = 48;
const STOP_BUFFER_ATR = 0.25;
// Break-of-structure retest (the setup the reference chart takes after a fresh break). All distances in ATR, fixed (not tuned).
const BOS_FRESH_BARS = 12; // the break must be this recent
const BOS_RETEST_TOL_ATR = 0.3; // price within this of the broken level = at the retest (market entry)
const BOS_MAX_WAIT_ATR = 2; // a limit entry at the broken level is planned only when price is within this distance
const BOS_ENTRY_BUFFER_ATR = 0.1; // the limit sits just beyond the broken level, not exactly on it
const BOS_STOP_BUFFER_ATR = 0.05;
const BOS_MAX_RISK_ATR = 3;
// EMA tests are bands, not knife edges: price within this many ATR of an EMA counts as AT it (a retest), not as clearly on one side. A 0.3-point difference must not flip a plan.
const EMA_TOL_ATR = 0.25;
// When the stop beyond the whole leg is too wide, the stop goes beyond the recent consolidation (the highest high / lowest low of the last bars), like a trader would place it.
const BOS_MINOR_STOP_MIN_BARS = 2; // at least the last 2 bars; normally every bar since the break
// Moving-average retest: price beyond both EMAs with momentum; entry at the retest of the EMA cluster (the reference chart sells the retest of EMA20/EMA50).
const EMA_RETEST_TOL_ATR = 0.3;
const EMA_RETEST_MAX_WAIT_ATR = 3;
const EMA_STOP_BARS = 6; // the minor swing: highest high (lowest low) of the last bars
const EMA_STOP_BUFFER_ATR = 0.25;
const EMA_MAX_RISK_ATR = 3;
// The next real level is used as the target only if it gives at least this reward / risk (the reference chart's plans are all 1.8R or better); nearer levels are skipped, otherwise 2R.
const MIN_TARGET_RR = 1.5;
const TARGET_SWING_BARS = 24; // "the recent local low / high"
const BOS_LEG_BARS = 10; // the leg that built the broken swing: its extreme (beyond the sweep) is the stop
const LOOKBACK = 120;
const STEP = 3;
export const PLAN_FILL_WINDOW = 24;

export interface PlanRecord {
  n: number;
  avgR: number;
  targetShare: number;
  bars: number;
  /** Standard error of avgR (std of the trade results / sqrt(n)). */
  se: number;
  /** The same rule replayed on shuffled copies of this chart (structure destroyed): what a rule with no real edge scores in this simulation. */
  baselineAvgR?: number;
  baselineN?: number;
}

export type TradePlan =
  | { state: "standAside"; reason: string }
  | {
      state: "plan";
      dir: "long" | "short";
      /** market = price is already inside the zone; limit = wait for price to retrace to the entry. */
      entryType: "market" | "limit";
      entry: number;
      stop: number;
      target: number;
      rr: number;
      score: number;
      scoreMax: number;
      confluences: string[];
      source: string;
      record: PlanRecord | null;
      /** The 50-period EMA at the time of the plan (a mean-reversion reference shown beside the targets), when it can be computed. */
      ema50?: number;
    };

type RawPlan = Exclude<TradePlan, { state: "standAside" }>;

/** A signal needs at least this many of the SCORE_MAX confluences; anything weaker is "no clean setup" (stand aside). */
export const PLAN_MIN_SCORE = 3;
export const PLAN_SCORE_MAX = 6;

function sweepWindowStart(candles: ChartCandle[]): number {
  return candles[Math.max(0, candles.length - 15)].time;
}

/**
 * A plan must still be open: its target has to lie beyond the current price in the profit direction. A limit plan whose target is already behind price (price has moved through it)
 * is a setup that played out, not a plan, so it is not offered (the chart already marks such a plan "out of date").
 */
export function planAt(candles: ChartCandle[], minScore: number = PLAN_MIN_SCORE): TradePlan {
  const p = planCore(candles, minScore);
  if (p.state !== "plan" || candles.length === 0) return p;
  const price = candles[candles.length - 1].close;
  const behind = p.dir === "long" ? p.target <= price : p.target >= price;
  if (behind) {
    return { state: "standAside", reason: `The ${p.dir} setup near ${p.entry} has already played out: price (${price}) is beyond its target (${p.target}). No clean entry right now.` };
  }
  return p;
}

function planCore(candles: ChartCandle[], minScore: number): TradePlan {
  const res = computeAnnotations(candles, { at24: false });
  const atr = res.params.atr;
  if (!(atr > 0) || candles.length < 20) return { state: "standAside", reason: "Not enough candles to read structure." };
  const last = candles[candles.length - 1];
  // Stand-aside answers also say WHAT would change the picture (the reference chart does the same): a close beyond the latest swing high favours a long, beyond the latest swing low a short.
  const recent20 = candles.slice(-20);
  const swingHigh = Math.max(...recent20.map((c) => c.high));
  const swingLow = Math.min(...recent20.map((c) => c.low));
  const pr = (v: number) => Number(v.toPrecision(7));
  const triggers = ` Triggers: a close above ${pr(swingHigh)} would favour a long, a close below ${pr(swingLow)} a short.`;
  const aside = (reason: string): TradePlan => ({ state: "standAside", reason: reason + triggers });
  const breaks = res.annotations.filter((a) => a.type === "structure").sort((a, b) => (a.type === "structure" && b.type === "structure" ? a.toTime - b.toTime : 0));
  const lastBreak = breaks[breaks.length - 1];
  const closes = candles.map((c) => c.close);
  const e20 = ema(closes, 20), e50 = ema(closes, 50);
  const rsiNow = rsi(closes, 14);
  let bias: "bullish" | "bearish";
  let biasText: string;
  if (lastBreak && lastBreak.type === "structure") {
    bias = lastBreak.bias;
    biasText = `latest ${lastBreak.kind} ${bias}`;
  } else {
    // no confirmed break in the loaded window: use price against its 50-bar average as a weaker bias
    const n = Math.min(50, candles.length);
    const avg = candles.slice(-n).reduce((sum, c) => sum + c.close, 0) / n;
    if (Math.abs(last.close - avg) < 0.25 * atr) return aside("No confirmed structure break and price sits on its 50-bar average, so there is no bias.");
    bias = last.close > avg ? "bullish" : "bearish";
    biasText = `price ${bias === "bullish" ? "above" : "below"} its 50-bar average (no structure break yet)`;
  }
  // Momentum leads: when price is beyond BOTH EMAs against the break's bias and RSI is on that side of 50, the break no longer sets the bias (age does not matter).
  let momentumLed = false;
  if (lastBreak && lastBreak.type === "structure" && e20 !== null && e50 !== null && rsiNow !== null) {
    const barsOld = candles.filter((c) => c.time > lastBreak.toTime).length;
    const against = bias === "bullish"
      ? last.close < Math.min(e20, e50) && rsiNow < 50
      : last.close > Math.max(e20, e50) && rsiNow > 50;
    if (against) {
      const was = bias;
      bias = bias === "bullish" ? "bearish" : "bullish";
      biasText = `the ${lastBreak.kind} ${was} is ${barsOld} bars old but price is now ${bias === "bullish" ? "above" : "below"} both the EMA20 and EMA50 with RSI ${rsiNow.toFixed(0)}, so momentum leads and the bias is ${bias}`;
      momentumLed = true;
    }
  }
  const bull = bias === "bullish";
  const zones = res.annotations.filter((a): a is ZoneAnnotation => a.type === "zone" && a.endTime === null);
  const kinds = new Set(["orderBlock", "ote", "fvg", "breaker"]);
  const biasZones = zones.filter((z) => z.bias === bias && kinds.has(z.kind));
  const inside = biasZones.filter((z) => last.close >= z.low && last.close <= z.high);

  if (e20 !== null && e50 !== null && rsiNow !== null && last.close > Math.min(e20, e50) + EMA_TOL_ATR * atr && last.close < Math.max(e20, e50) - EMA_TOL_ATR * atr && rsiNow >= 45 && rsiNow <= 55) {
    return aside(`Price is trapped between the EMA20 (${pr(e20)}) and the EMA50 (${pr(e50)}) and RSI(14) is neutral (${rsiNow.toFixed(1)}): there is no clean momentum, so entering now would be guessing the next leg.`);
  }
  const prem = zones.find((z) => z.kind === "premium"), disc = zones.find((z) => z.kind === "discount");
  const recentSweep = res.annotations.some((a) => a.type === "marker" && a.bias === bias && a.time >= sweepWindowStart(candles));

  /**
   * The target is the next real level beyond the entry in the profit direction (a support / resistance level, the recent local high / low, the EMA50) with a reward of 1.5 to 3 times
   * the risk, as the reference chart sets its targets; if none is in range the target is 2R. The reward / risk is the real one.
   */
  const structuralTarget = (entry: number, risk: number, long: boolean): { target: number; rr: number; note: string } => {
    const levels = res.annotations.flatMap((a) => (a.type === "level" ? [a.price] : []));
    const recent = candles.slice(-TARGET_SWING_BARS);
    const swing = long ? Math.max(...recent.map((c) => c.high)) : Math.min(...recent.map((c) => c.low));
    const refs = [...levels, swing, ...(e50 !== null ? [e50] : [])];
    const next = refs
      .filter((v) => (long ? v > entry : v < entry))
      .map((v) => ({ v, rr: Math.abs(v - entry) / risk }))
      .filter((x) => x.rr >= MIN_TARGET_RR && x.rr <= 3)
      .sort((x, y) => x.rr - y.rr)[0];
    if (next) return { target: next.v, rr: Math.round(next.rr * 100) / 100, note: "at the next real level" };
    return { target: long ? entry + PLAN_RR * risk : entry - PLAN_RR * risk, rr: PLAN_RR, note: "at 2R (no level in range)" };
  };

  /** The confluence rules that agree for an entry price (shared by the zone-retest and the break-retest entry models). */
  const confluencesFor = (entry: number, baseZones: ZoneAnnotation[], dirBull: boolean, dirBias: "bullish" | "bearish", sweepSameDir: boolean): string[] => {
    const conf: string[] = [];
    if (baseZones.some((z) => z.kind === "orderBlock" || z.kind === "breaker")) conf.push(dirBull ? "Demand order block" : "Supply order block");
    if (zones.some((z) => z.kind === "ote" && z.bias === dirBias && entry >= z.low && entry <= z.high)) conf.push("Inside OTE (61.8-78.6 %)");
    if (baseZones.some((z) => z.kind === "fvg") || zones.some((z) => z.kind === "fvg" && z.bias === dirBias && entry >= z.low && entry <= z.high)) conf.push("Overlaps a fair value gap");
    if (dirBull && disc && entry <= disc.high) conf.push("Entry in discount");
    if (!dirBull && prem && entry >= prem.low) conf.push("Entry in premium");
    if (sweepSameDir) conf.push("Liquidity sweep in the same direction");
    if (e20 !== null && e50 !== null && (dirBull ? e20 > e50 : e20 < e50)) conf.push("EMA20 / EMA50 trend aligned");
    return conf;
  };

  /** Geometry + confluences for one possible entry. Returns null when the stop would be absurdly wide. */
  const build = (entryType: "market" | "limit", entry: number, baseZones: ZoneAnnotation[]) => {
    const farEdge = bull ? Math.min(...baseZones.map((z) => z.low)) : Math.max(...baseZones.map((z) => z.high));
    const stop = bull ? farEdge - STOP_BUFFER_ATR * atr : farEdge + STOP_BUFFER_ATR * atr;
    const risk = Math.abs(entry - stop);
    if (!(risk > 0) || risk > 4 * atr) return null;
    const conf = confluencesFor(entry, baseZones, bull, bias, recentSweep);
    return { entryType, entry, baseZones, stop, risk, conf };
  };

  // Break-of-structure retest: after a FRESH break, with momentum behind it (price beyond the EMA50 on that side and not trapped between the EMAs, RSI on that side
  // of 50), enter at the retest of the broken level; the stop goes beyond the leg that built the broken swing, the target is the next real level (support /
  // resistance) with a reward of 1 to 3 times the risk, otherwise 2R. It is checked first: a fresh break outranks an older zone.
  if (lastBreak && lastBreak.type === "structure") {
    const brk = lastBreak;
    const longB = brk.bias === "bullish";
    const level = brk.price;
    const barsSince = candles.filter((c) => c.time > brk.toTime).length;
    const onSide = longB ? last.close >= level - BOS_RETEST_TOL_ATR * atr : last.close <= level + BOS_RETEST_TOL_ATR * atr;
    const trappedEma = e20 !== null && e50 !== null && last.close > Math.min(e20, e50) + EMA_TOL_ATR * atr && last.close < Math.max(e20, e50) - EMA_TOL_ATR * atr;
    const momentum = e50 !== null && rsiNow !== null && !trappedEma && (longB ? last.close > e50 - EMA_TOL_ATR * atr && rsiNow >= 50 : last.close < e50 + EMA_TOL_ATR * atr && rsiNow <= 50);
    if (barsSince <= BOS_FRESH_BARS && onSide && momentum) {
      const dist = Math.abs(last.close - level);
      const limitEntry = longB ? level + BOS_ENTRY_BUFFER_ATR * atr : level - BOS_ENTRY_BUFFER_ATR * atr;
      const atRetest = dist <= BOS_RETEST_TOL_ATR * atr || (longB ? limitEntry >= last.close : limitEntry <= last.close);
      if (atRetest || dist <= BOS_MAX_WAIT_ATR * atr) {
        const entryType: "market" | "limit" = atRetest ? "market" : "limit";
        const entry = atRetest ? last.close : limitEntry;
        const fromIdx = candles.findIndex((c) => c.time >= brk.fromTime);
        const leg = candles.slice(Math.max(0, (fromIdx < 0 ? candles.length - 1 : fromIdx) - BOS_LEG_BARS), (fromIdx < 0 ? candles.length : fromIdx + 1));
        const extreme = longB ? Math.min(...leg.map((c) => c.low)) : Math.max(...leg.map((c) => c.high));
                let stop = longB ? extreme - BOS_STOP_BUFFER_ATR * atr : extreme + BOS_STOP_BUFFER_ATR * atr;
        let stopNote = "stop beyond the leg that built the break";
        if (Math.abs(entry - stop) > BOS_MAX_RISK_ATR * atr) {
          const minor = candles.slice(-Math.max(BOS_MINOR_STOP_MIN_BARS, barsSince + 1)); // the consolidation since the break bar: if price closes back beyond it the break has failed
          stop = longB ? Math.min(...minor.map((c) => c.low)) - STOP_BUFFER_ATR * atr : Math.max(...minor.map((c) => c.high)) + STOP_BUFFER_ATR * atr;
          stopNote = "stop beyond the recent consolidation (the leg's own extreme is too far)";
        }
        const risk = Math.abs(entry - stop);
        if (risk > 0 && risk <= BOS_MAX_RISK_ATR * atr && (longB ? stop < entry : stop > entry)) {
          const st = structuralTarget(entry, risk, longB);
          const target = st.target;
          const rr = st.rr;
          const sweepSame = res.annotations.some((a) => a.type === "marker" && a.bias === brk.bias && a.time >= sweepWindowStart(candles));
          // zones of the break's side that the entry sits in (an order block, breaker or FVG at the retest) count as confluences, like in the zone model
          const entryZones = zones.filter((z) => z.bias === brk.bias && kinds.has(z.kind) && entry >= z.low - EMA_TOL_ATR * atr && entry <= z.high + EMA_TOL_ATR * atr);
          const conf = confluencesFor(entry, entryZones, longB, brk.bias, sweepSame);
          const stepB = Math.pow(10, Math.floor(Math.log10(atr)) - 2);
          const rndB = (v: number) => Math.round(v / stepB) * stepB;
          return {
            state: "plan",
            dir: longB ? "long" : "short",
            entryType,
            entry: rndB(entry), stop: rndB(stop), target: rndB(target),
            rr,
            score: conf.length,
            scoreMax: PLAN_SCORE_MAX,
            confluences: conf,
            source: `Break-of-structure retest: the ${brk.kind} ${brk.bias} at ${pr(level)} is ${barsSince} bar${barsSince === 1 ? "" : "s"} old and momentum agrees (price ${longB ? "above" : "below"} the EMA50, RSI ${rsiNow?.toFixed(0)}); ${entryType === "market" ? "price is at the retest of the broken level" : `limit entry at the retest of the broken level (${(dist / atr).toFixed(1)} ATR from price)`}; ${stopNote}; target ${st.note}`,
            record: null,
            ...(e50 !== null ? { ema50: rndB(e50) } : {}),
          };
        }
      }
    }
  }

  // Moving-average retest: price is beyond BOTH EMAs on the bias side with RSI on that side of 50 (and not trapped between them): the EMAs act as resistance (support), so the entry is the
  // retest of the cluster's far edge, the stop beyond the minor swing, the target the next real level. Used when no fresh break gives a retest entry.
  if (e20 !== null && e50 !== null && rsiNow !== null) {
    const beyond = bull ? last.close > Math.max(e20, e50) - EMA_TOL_ATR * atr && rsiNow > 50 : last.close < Math.min(e20, e50) + EMA_TOL_ATR * atr && rsiNow < 50;
    if (beyond) {
      // the retest happens back at the cluster: for a short it is above price, for a long below it
      const edge = bull ? Math.min(e20, e50) : Math.max(e20, e50);
      const dist = Math.abs(last.close - edge);
      const entryType: "market" | "limit" | null = dist <= EMA_RETEST_TOL_ATR * atr ? "market" : dist <= EMA_RETEST_MAX_WAIT_ATR * atr ? "limit" : null;
      if (entryType !== null) {
        const entry = entryType === "market" ? last.close : edge;
        const minor = candles.slice(-EMA_STOP_BARS);
        const stop = bull
          ? Math.min(...minor.map((c) => c.low), edge) - EMA_STOP_BUFFER_ATR * atr
          : Math.max(...minor.map((c) => c.high), edge) + EMA_STOP_BUFFER_ATR * atr;
        const risk = Math.abs(entry - stop);
        if (risk > 0 && risk <= EMA_MAX_RISK_ATR * atr && (bull ? stop < entry : stop > entry)) {
          const st = structuralTarget(entry, risk, bull);
          const emaZones = biasZones.filter((z) => entry >= z.low - EMA_TOL_ATR * atr && entry <= z.high + EMA_TOL_ATR * atr);
          const conf = confluencesFor(entry, emaZones, bull, bias, recentSweep);
          if (conf.length >= minScore) { // the same signal gate as the zone plans; below it the zone logic below decides
          const stepE = Math.pow(10, Math.floor(Math.log10(atr)) - 2);
          const rndE = (v: number) => Math.round(v / stepE) * stepE;
          return {
            state: "plan",
            dir: bull ? "long" : "short",
            entryType,
            entry: rndE(entry), stop: rndE(stop), target: rndE(st.target),
            rr: st.rr,
            score: conf.length,
            scoreMax: PLAN_SCORE_MAX,
            confluences: conf,
            source: `Moving-average retest: price is ${bull ? "above" : "below"} both the EMA20 (${pr(e20)}) and the EMA50 (${pr(e50)}) with RSI ${rsiNow.toFixed(0)}, so the EMAs act as ${bull ? "support" : "resistance"}${momentumLed ? ` (${biasText})` : ""}; ${entryType === "market" ? "price is at the cluster" : `limit entry at the retest of the cluster (${(dist / atr).toFixed(1)} ATR from price)`}; stop beyond the minor swing; target ${st.note}`,
            record: null,
            ema50: rndE(e50),
          };
          }
        }
      }
    }
  }

  type Cand = NonNullable<ReturnType<typeof build>>;
  let best: Cand | null = null;
  if (inside.length > 0) {
    best = build("market", last.close, inside);
    if (!best) return aside("The zone is too wide for a sensible stop (more than 4 ATR).");
  } else {
    // wait for a retest: every active zone on the retracement side of price within 3 ATR is a possible limit entry. The one with the
    // most confluences wins (ties: the nearest to price), instead of blindly taking the nearest zone.
    const side = bull ? biasZones.filter((z) => z.high < last.close) : biasZones.filter((z) => z.low > last.close);
    if (side.length === 0) return aside(`Bias is ${bias} (${biasText}), but there is no active order block / OTE / FVG zone on the retracement side to enter from.`);
    const entries = [...new Set(side.map((z) => (bull ? z.high : z.low)))].filter((e) => Math.abs(last.close - e) <= 3 * atr);
    if (entries.length === 0) {
      const nearest = side.sort((x, y) => (bull ? y.high - x.high : x.low - y.low))[0];
      return aside(`Bias is ${bias} (${biasText}), but the nearest zone (${nearest.label}) is ${(Math.abs(last.close - (bull ? nearest.high : nearest.low)) / atr).toFixed(1)} ATR away, too far to plan an entry.`);
    }
    const cands = entries
      .map((e) => build("limit", e, biasZones.filter((z) => e >= z.low - 1e-9 && e <= z.high + 1e-9)))
      .filter((x): x is Cand => x !== null);
    if (cands.length === 0) return aside("The zone is too wide for a sensible stop (more than 4 ATR).");
    cands.sort((x, y) => y.conf.length - x.conf.length || Math.abs(last.close - x.entry) - Math.abs(last.close - y.entry));
    best = cands[0];
  }
  const { entryType, entry, baseZones, stop, risk, conf } = best;
  const zoneTarget = structuralTarget(entry, risk, bull);
  const target = zoneTarget.target;
  if (conf.length < minScore) {
    return aside(`Bias is ${bias} (${biasText}) but only ${conf.length} of ${PLAN_SCORE_MAX} confluences line up${conf.length > 0 ? ` (${conf.join(", ")})` : ""}; a signal needs at least ${minScore}. No clean entry right now.`);
  }

  const step = Math.pow(10, Math.floor(Math.log10(atr)) - 2); // price rounding derived from volatility (gold 0.1, EURUSD 0.000001)
  const rnd = (v: number) => Math.round(v / step) * step;
  return {
    state: "plan",
    dir: bull ? "long" : "short",
    entryType,
    entry: rnd(entry), stop: rnd(stop), target: rnd(target),
    rr: zoneTarget.rr,
    score: conf.length,
    scoreMax: PLAN_SCORE_MAX,
    confluences: conf,
    source: entryType === "market"
      ? `Structure retest rule: ${biasText}, price inside ${baseZones.map((z) => z.label).join(" + ")}`
      : `Structure retest rule: ${biasText}; limit entry at the nearest ${baseZones.map((z) => z.label).join(" + ")} (${(Math.abs(last.close - entry) / atr).toFixed(1)} ATR from price)`,
    record: null,
    ...(e50 !== null ? { ema50: rnd(e50) } : {}),
  };
}

/** Replays planAt() over history. A limit plan only counts if price actually reaches its entry within PLAN_FILL_WINDOW bars. Deterministic; null when there are too few trades to say anything. */
export function measurePlanRecord(candles: ChartCandle[], minScore: number = PLAN_MIN_SCORE): PlanRecord | null {
  return drain(measurePlanRecordSteps(candles, minScore));
}

/** Runs a step generator to its end and returns its result (the synchronous callers: scripts, server-side brief). */
function drain<T>(g: Generator<void, T, void>): T {
  for (;;) {
    const n = g.next();
    if (n.done) return n.value;
  }
}

/** The same replay as measurePlanRecord, one yield per replay step so a browser can run it in slices and stay responsive. Result is identical. */
function* measurePlanRecordSteps(candles: ChartCandle[], minScore: number = PLAN_MIN_SCORE): Generator<void, PlanRecord | null, void> {
  const total = candles.length;
  if (total < LOOKBACK + 60) return null;
  const rs: number[] = [];
  let hits = 0;
  let i = LOOKBACK;
  while (i < total - 2) {
    yield;
    const window = candles.slice(Math.max(0, i - LOOKBACK + 1), i + 1);
    const p = planAt(window, minScore);
    if (p.state !== "plan") { i += STEP; continue; }
    const risk = Math.abs(p.entry - p.stop);
    const long = p.dir === "long";
    let start = i + 1; // first bar in which the trade is live
    if (p.entryType === "limit") {
      let filled = -1;
      for (let j = i + 1; j < Math.min(total, i + 1 + PLAN_FILL_WINDOW); j++) {
        const c = candles[j];
        if (long ? c.low <= p.stop : c.high >= p.stop) break; // went through the stop zone without a fill: cancelled
        if (long ? c.low <= p.entry : c.high >= p.entry) { filled = j; break; }
      }
      if (filled < 0) { i += STEP; continue; }
      start = filled;
    }
    let r: number | null = null;
    let j = start;
    for (; j < Math.min(total, start + PLAN_MAX_HOLD); j++) {
      const c = candles[j];
      const stopHit = long ? c.low <= p.stop : c.high >= p.stop;
      // on the bar a limit order fills, the order of high and low inside the bar is unknown: the target is only credited from the next bar (conservative)
      const tgtHit = !(p.entryType === "limit" && j === start) && (long ? c.high >= p.target : c.low <= p.target);
      if (stopHit) { r = -1; break; }
      if (tgtHit) { r = p.rr; hits++; break; }
    }
    if (r === null) {
      const endIdx = Math.min(total - 1, start + PLAN_MAX_HOLD);
      const exitPrice = candles[endIdx].close;
      r = ((long ? exitPrice - p.entry : p.entry - exitPrice) / risk);
      j = endIdx;
    }
    rs.push(r);
    i = j + 1; // one trade at a time
  }
  if (rs.length < 5) return null;
  const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
  const variance = rs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (rs.length - 1);
  return { n: rs.length, avgR: mean, targetShare: hits / rs.length, bars: total, se: Math.sqrt(variance / rs.length) };
}

/** Same candle shapes (gap, body, wicks) in a seeded random order: keeps volatility and size, destroys all structure. xorshift32, seed fixed so results are repeatable. */
export function shuffledCopy(c: ChartCandle[], seed: number): ChartCandle[] {
  let x = seed >>> 0 || 1;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  const shapes = c.slice(1).map((k, i) => ({ gap: k.open - c[i].close, body: k.close - k.open, up: k.high - Math.max(k.open, k.close), dn: Math.min(k.open, k.close) - k.low }));
  for (let i = shapes.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [shapes[i], shapes[j]] = [shapes[j], shapes[i]]; }
  const out: ChartCandle[] = [{ ...c[0] }];
  shapes.forEach((sh, i) => {
    const prev = out[out.length - 1];
    const open = prev.close + sh.gap;
    const close = open + sh.body;
    out.push({ time: c[i + 1].time, open, close, high: Math.max(open, close) + sh.up, low: Math.min(open, close) - sh.dn });
  });
  return out;
}

/** The record plus its luck baseline: the same rule on 3 shuffled copies of the chart. */
export function measureWithBaseline(candles: ChartCandle[]): PlanRecord | null {
  return drain(measureWithBaselineSteps(candles));
}

function* measureWithBaselineSteps(candles: ChartCandle[]): Generator<void, PlanRecord | null, void> {
  const rec = yield* measurePlanRecordSteps(candles);
  if (!rec) return null;
  let n = 0, sum = 0;
  for (const seed of [20261118, 20261119, 20261120]) {
    const b = yield* measurePlanRecordSteps(shuffledCopy(candles, seed));
    if (b) { n += b.n; sum += b.avgR * b.n; }
  }
  return n > 0 ? { ...rec, baselineAvgR: sum / n, baselineN: n } : rec;
}

/** Browser version of measureWithBaseline: the same numbers, computed in ~10 ms slices with the event loop free in between, so the chart never freezes. */
export async function measureWithBaselineAsync(candles: ChartCandle[], sliceMs = 10): Promise<PlanRecord | null> {
  const g = measureWithBaselineSteps(candles);
  let sliceStart = Date.now();
  for (;;) {
    const n = g.next();
    if (n.done) return n.value;
    if (Date.now() - sliceStart >= sliceMs) {
      await new Promise<void>((r) => setTimeout(r, 0));
      sliceStart = Date.now();
    }
  }
}

/** Plan for the current chart, with the measured record attached (spread / commission NOT included). */
export function buildTradePlan(candles: ChartCandle[]): TradePlan {
  const p = planAt(candles);
  if (p.state !== "plan") return p;
  return { ...(p as RawPlan), record: measureWithBaseline(candles) };
}
