// scripts/rnd-bos-retest.ts - R&D: a "break of structure, then retest" rule built from what the reference chart's published outputs suggest
// (momentum / chop check, fresh break, entry at the retest of the broken level, stop beyond the recent swing, target at the next real level), measured on
// the same 2.4 years of Exness H1 as scripts/rnd-plan-variants.ts, with the same trade simulation (stop first, no overlap, no spread).
// All parameters are fixed in advance (no tuning on the results). Out of sample = the last 40% of each instrument's time span.
// Run: DIR=E:/at24-mt4-build/rnd npx tsx scripts/rnd-bos-retest.ts
import { readFileSync } from "node:fs";
import { PLAN_FILL_WINDOW, PLAN_MAX_HOLD } from "../lib/chart-engine/annotations/plan";
import { planAt } from "../lib/chart-engine/annotations/plan";
import { computeAnnotations } from "../lib/chart-engine/annotations/compute";
import { ema, rsi } from "../lib/chart-engine/annotations/readout";
import { resolveOutcome } from "../lib/chart-engine/signals/outcome";
import type { ChartCandle } from "../types/chart-data";

const DIR = process.env.DIR ?? "E:/at24-mt4-build/rnd";
const SYMBOLS = (process.env.SYMBOLS ?? "XAUUSD,EURUSD,GBPUSD,BTCUSD,USOIL").split(",");
const WINDOW = 200;
const FRESH_BARS = 12; // the break must be this recent
const RETEST_TOL_ATR = 0.3; // price within this of the broken level counts as "at the retest"
const MAX_WAIT_ATR = 2; // a limit entry at the broken level is planned only when price is within this distance
const STOP_LOOKBACK = 10;
const STOP_BUFFER_ATR = 0.25;
const MAX_RISK_ATR = 3;

function load(file: string): ChartCandle[] {
  const lines = readFileSync(`${DIR}/${file}`, "utf8").trim().split(/\r?\n/).slice(1);
  return lines.map((l) => { const [ts, o, h, lo, c, v] = l.split(","); return { time: Date.parse(ts), open: +o, high: +h, low: +lo, close: +c, volume: +v }; }).sort((a, b) => a.time - b.time);
}

interface Sig { dir: "long" | "short"; entryType: "market" | "limit"; entry: number; stop: number; target: number; rr: number }
type Gen = (win: ChartCandle[]) => Sig | null;

function trapped(win: ChartCandle[]): boolean {
  const cl = win.map((c) => c.close);
  const e20 = ema(cl, 20), e50 = ema(cl, 50), px = cl[cl.length - 1];
  return e20 !== null && e50 !== null && px > Math.min(e20, e50) && px < Math.max(e20, e50);
}

/** The reference-style rule. `momentum` = price on the side of the EMA50 that agrees with the break and not trapped between the EMAs; `levelTarget` = nearest real level as the target. */
function bosRetest(opts: { momentum: boolean; levelTarget: boolean; rsiGate?: boolean }): Gen {
  return (win) => {
    const res = computeAnnotations(win);
    const atr = res.params.atr;
    if (!(atr > 0)) return null;
    const last = win[win.length - 1];
    const cl = win.map((c) => c.close);
    const e50 = ema(cl, 50);
    const breaks = res.annotations.filter((a) => a.type === "structure").sort((a, b) => (a.type === "structure" && b.type === "structure" ? a.toTime - b.toTime : 0));
    const b = breaks[breaks.length - 1];
    if (!b || b.type !== "structure" || b.kind !== "BOS") return null;
    const barsAgo = win.filter((c) => c.time > b.toTime).length;
    if (barsAgo > FRESH_BARS) return null;
    const long = b.bias === "bullish";
    if (opts.momentum) {
      if (e50 === null) return null;
      if (long ? !(last.close > e50) : !(last.close < e50)) return null;
      if (trapped(win)) return null;
    }
    if (opts.rsiGate) { const r = rsi(cl); if (r !== null && r >= 45 && r <= 55) return null; }
    const level = b.price;
    // price must still be on the right side of the broken level (above it for a long, below it for a short), else the break failed
    if (long ? last.close < level - RETEST_TOL_ATR * atr : last.close > level + RETEST_TOL_ATR * atr) return null;
    const dist = Math.abs(last.close - level);
    let entryType: "market" | "limit";
    let entry: number;
    if (dist <= RETEST_TOL_ATR * atr) { entryType = "market"; entry = last.close; }
    else if (dist <= MAX_WAIT_ATR * atr) { entryType = "limit"; entry = level; }
    else return null;
    const recent = win.slice(-STOP_LOOKBACK);
    const stop = long ? Math.min(...recent.map((c) => c.low)) - STOP_BUFFER_ATR * atr : Math.max(...recent.map((c) => c.high)) + STOP_BUFFER_ATR * atr;
    const risk = Math.abs(entry - stop);
    if (!(risk > 0) || risk > MAX_RISK_ATR * atr) return null;
    let target = long ? entry + 2 * risk : entry - 2 * risk;
    if (opts.levelTarget) {
      const levels = res.annotations.filter((a) => a.type === "level").map((a) => (a.type === "level" ? a.price : NaN)).filter((p) => Number.isFinite(p));
      const cands = levels.filter((p) => (long ? p > entry : p < entry)).map((p) => ({ p, rr: Math.abs(p - entry) / risk })).filter((x) => x.rr >= 1 && x.rr <= 3).sort((x, y) => x.rr - y.rr);
      if (cands.length > 0) target = cands[0].p;
    }
    return { dir: long ? "long" : "short", entryType, entry, stop, target, rr: Math.abs(target - entry) / risk };
  };
}

/** Sweep reversal: a liquidity sweep (wick beyond a swing, close back inside) followed by a close beyond the sweep candle's far side = the old bias is dead, trade the new direction at market, stop beyond the sweep extreme. */
function sweepReversal(opts: { notTrapped: boolean }): Gen {
  return (win) => {
    const res = computeAnnotations(win);
    const atr = res.params.atr;
    if (!(atr > 0)) return null;
    const last = win[win.length - 1];
    const marks = res.annotations.filter((a) => a.type === "marker" && a.kind === "sweep").sort((x, y) => (x.type === "marker" && y.type === "marker" ? y.time - x.time : 0));
    const m = marks[0];
    if (!m || m.type !== "marker") return null;
    const idx = win.findIndex((c) => c.time === m.time);
    if (idx < 0 || win.length - 1 - idx > 8 || idx === win.length - 1) return null;
    const sweep = win[idx];
    const long = m.bias === "bullish";
    // the move away from the sweep: a close beyond the sweep candle's far side (above its high after a low sweep, below its low after a high sweep)
    if (long ? !(last.close > sweep.high) : !(last.close < sweep.low)) return null;
    if (opts.notTrapped && trapped(win)) return null;
    const entry = last.close;
    const stop = long ? m.price - STOP_BUFFER_ATR * atr : m.price + STOP_BUFFER_ATR * atr;
    const risk = Math.abs(entry - stop);
    if (!(risk > 0) || risk > MAX_RISK_ATR * atr) return null;
    return { dir: long ? "long" : "short", entryType: "market", entry, stop, target: long ? entry + 2 * risk : entry - 2 * risk, rr: 2 };
  };
}

const baseline: Gen = (win) => {
  const p = planAt(win);
  return p.state === "plan" ? { dir: p.dir, entryType: p.entryType, entry: p.entry, stop: p.stop, target: p.target, rr: p.rr } : null;
};

interface Trade { time: number; r: number; status: string }
function run(h1: ChartCandle[], gen: Gen): Trade[] {
  const trades: Trade[] = [];
  let i = WINDOW;
  while (i < h1.length - 2) {
    const win = h1.slice(i - WINDOW + 1, i + 1);
    const s = gen(win);
    if (!s) { i += 1; continue; }
    const future = h1.slice(i + 1, i + 1 + PLAN_FILL_WINDOW + PLAN_MAX_HOLD + 5);
    const o = resolveOutcome({ dir: s.dir, entryType: s.entryType, entry: s.entry, stop: s.stop, target: s.target, rr: s.rr, signalTime: h1[i].time }, future);
    if (o.status === "open" || o.status === "live") break;
    if (o.status === "target" || o.status === "stop" || o.status === "expired") trades.push({ time: h1[i].time, r: o.resultR ?? 0, status: o.status });
    const closedAt = o.closedAt ?? (future[Math.min(future.length - 1, PLAN_FILL_WINDOW - 1)]?.time ?? h1[i].time);
    const next = h1.findIndex((c, k) => k > i && c.time >= closedAt);
    i = next < 0 ? h1.length : Math.max(i + 1, next);
  }
  return trades;
}

function stats(ts: Trade[]) {
  const n = ts.length;
  const fin = ts.filter((t) => t.status !== "expired");
  const wins = fin.filter((t) => t.status === "target").length;
  const avg = n ? ts.reduce((a, t) => a + t.r, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(ts.reduce((a, t) => a + (t.r - avg) ** 2, 0) / (n - 1)) : 0;
  return { n, avgR: avg, se: n > 1 ? sd / Math.sqrt(n) : 0, hit: fin.length ? wins / fin.length : 0 };
}

const VARIANTS: { name: string; gen: Gen }[] = [
  { name: "A baseline (current plan rule)", gen: baseline },
  { name: "Q1 BOS retest + momentum + level target", gen: bosRetest({ momentum: true, levelTarget: true }) },
  { name: "Q2 BOS retest + momentum, 2R target", gen: bosRetest({ momentum: true, levelTarget: false }) },
  { name: "Q3 BOS retest only (no momentum), 2R target", gen: bosRetest({ momentum: false, levelTarget: false }) },
  { name: "Q4 Q1 + RSI not neutral", gen: bosRetest({ momentum: true, levelTarget: true, rsiGate: true }) },
  { name: "Q5 sweep reversal (market, stop beyond the sweep, 2R)", gen: sweepReversal({ notTrapped: false }) },
  { name: "Q6 sweep reversal, not trapped between the EMAs", gen: sweepReversal({ notTrapped: true }) },
];
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const data = SYMBOLS.map((s) => ({ s, h1: load(`${s}_1h.csv`) }));
console.log(`symbols: ${SYMBOLS.join(", ")} | stop first, no spread/commission | OOS = last 40% of each symbol's span\n`);
console.log("variant".padEnd(46) + "ALL n".padStart(7) + " avgR(se)".padStart(15) + " hit%".padStart(6) + " | OOS n".padStart(8) + " avgR(se)".padStart(15) + " hit%".padStart(6));
for (const v of VARIANTS) {
  if (ONLY.length > 0 && !ONLY.includes(v.name.split(" ")[0])) continue;
  const all: Trade[] = [], oos: Trade[] = [];
  for (const d of data) {
    const t = run(d.h1, v.gen);
    const cut = d.h1[Math.floor(d.h1.length * 0.6)].time;
    all.push(...t); oos.push(...t.filter((x) => x.time >= cut));
  }
  const a = stats(all), o = stats(oos);
  const f = (s: ReturnType<typeof stats>) => `${s.avgR >= 0 ? "+" : ""}${s.avgR.toFixed(2)}(${s.se.toFixed(2)})`;
  console.log(v.name.padEnd(46) + String(a.n).padStart(7) + f(a).padStart(15) + (a.hit * 100).toFixed(0).padStart(6) + " |" + String(o.n).padStart(7) + f(o).padStart(15) + (o.hit * 100).toFixed(0).padStart(6));
}
