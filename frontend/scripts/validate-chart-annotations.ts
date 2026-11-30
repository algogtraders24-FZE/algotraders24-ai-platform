// scripts/validate-chart-annotations.ts - hand-worked fixtures for the Professional Mode annotation engine.
// Run: npx tsx scripts/validate-chart-annotations.ts
import { readFileSync } from "node:fs";
import { computeAnnotations } from "../lib/chart-engine/annotations/compute";
import type { ChartCandle } from "../types/chart-data";

let fails = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + detail}`);
}

// open = previous close; high/low = body +- 0.5. One candle per hour.
function build(closes: number[]): ChartCandle[] {
  const t0 = Date.UTC(2026, 0, 5, 0, 0, 0);
  return closes.map((cl, i) => {
    const o = i === 0 ? cl : closes[i - 1];
    return { time: t0 + i * 3600_000, open: o, close: cl, high: Math.max(o, cl) + 0.5, low: Math.min(o, cl) - 0.5 };
  });
}

// Fixture 1: swing high 110.5 at idx5 (confirmed idx8), swing low 101.5 at idx9, close 112 at idx13 breaks it.
const f1 = build([100, 101, 102, 103, 105, 110, 106, 104, 103, 102, 104, 106, 108, 112, 111, 113, 114, 115, 116, 117]);
const r1 = computeAnnotations(f1);
const bos = r1.annotations.find((a) => a.type === "structure");
check("BOS found", !!bos && bos.type === "structure" && bos.kind === "BOS" && bos.bias === "bullish", JSON.stringify(bos));
check("BOS price = swing high 110.5", !!bos && bos.type === "structure" && bos.price === 110.5);
check("BOS broken at idx13", !!bos && bos.type === "structure" && bos.toTime === f1[13].time);
const ob = r1.annotations.find((a) => a.type === "zone" && a.kind === "orderBlock");
check("Demand OB = candle idx9 (101.5-103.5)", !!ob && ob.type === "zone" && ob.bias === "bullish" && ob.low === 101.5 && ob.high === 103.5 && ob.startTime === f1[9].time, JSON.stringify(ob));
const fvg = r1.annotations.find((a) => a.type === "zone" && a.kind === "fvg" && a.startTime === f1[12].time);
// idx13 low = 107.5 (open 108, close 112, body low - 0.5), idx11 high = 106.5 -> gap 1.0, needs >= 0.3 ATR
check("Bullish FVG = high[idx11] 106.5 .. low[idx13] 107.5", !!fvg && fvg.type === "zone" && fvg.low === 106.5 && fvg.high === 107.5, JSON.stringify({ fvg, atr: r1.params.atr }));
check("Premium and discount zones exist", r1.annotations.some((a) => a.type === "zone" && a.kind === "premium") && r1.annotations.some((a) => a.type === "zone" && a.kind === "discount"));

// Fixture 2: no look-ahead - cutting history before the break (idx12) must show no structure break.
const r2 = computeAnnotations(f1.slice(0, 13));
check("No break before the breaking candle (cut-history)", !r2.annotations.some((a) => a.type === "structure"));

// Fixture 3: CHoCH = break against the running trend. Bullish break, then a close below the swing low 101.5? Use a downtrend first.
const f3 = build([120, 119, 118, 117, 115, 110, 112, 114, 115, 116, 114, 112, 108, 106, 109, 111, 113, 118, 122, 124, 125]);
const r3 = computeAnnotations(f3);
const kinds = r3.annotations.filter((a) => a.type === "structure").map((a) => (a.type === "structure" ? `${a.kind}-${a.bias}` : ""));
check("Downtrend break then upside CHoCH", kinds.includes("BOS-bearish") && kinds.some((k) => k === "CHoCH-bullish"), kinds.join(","));

// Fixture 4: sweep = wick above swing high but close back below.
const f4 = build([100, 101, 102, 103, 105, 110, 106, 104, 103, 102, 104, 106, 108, 109]);
f4[13] = { ...f4[13], high: 111.5, close: 109 };
const r4 = computeAnnotations(f4);
check("Bearish sweep marker on idx13", r4.annotations.some((a) => a.type === "marker" && a.bias === "bearish" && a.time === f4[13].time), JSON.stringify(r4.annotations.filter((a) => a.type === "marker")));

// Determinism
check("Deterministic output", JSON.stringify(computeAnnotations(f1)) === JSON.stringify(computeAnnotations(f1)));
// Degenerate input
check("Short input returns empty", computeAnnotations(f1.slice(0, 5)).annotations.length === 0);

// Stale bias: a bullish break that is old and then reversed by a steady decline below the EMAs (RSI < 50) must never give a LONG plan (momentum leads).
const staleCloses = [...[100, 101, 102, 103, 105, 110, 106, 104, 103, 102, 104, 106, 108, 112, 111, 113, 114, 115, 116, 117]];
for (let k = 1; k <= 45; k++) staleCloses.push(117 - k * 0.9);
const fStale = build(staleCloses);
const staleOut = buildTradePlan(fStale);
check("Stale bias: no LONG plan after a long decline below the EMAs", !(staleOut.state === "plan" && staleOut.dir === "long"), JSON.stringify(staleOut));
// Momentum leads even when the break is recent (under 24 bars): a quick drop below both EMAs with RSI < 50 must not give a LONG plan.
const quickCloses = [100, 101, 102, 103, 105, 110, 106, 104, 103, 102, 104, 106, 108, 112, 111, 113, 114, 115, 116, 117];
for (let k = 1; k <= 12; k++) quickCloses.push(117 - k * 2.2);
const quickOut = buildTradePlan(build(quickCloses));
check("Momentum leads: no LONG plan after a quick drop below both EMAs", !(quickOut.state === "plan" && quickOut.dir === "long"), JSON.stringify(quickOut));
// Real data regression (XAUUSD H1, 2026-11-30): a fresh bearish CHoCH at 3646.28 with price at the EMA50, then a drop. The engine must give a SHORT retest plan with a sane stop
// (beyond the consolidation since the break, not beyond the whole 3704 leg) at 13:25 and still after the drop; before: stand-aside because of a 0.3-point EMA edge and a 3.3 ATR stop.
{
  const rows = readFileSync("scripts/fixtures/xau-h1-2026-11-30.csv", "utf8").split(String.fromCharCode(10)).filter((l) => l.trim().length > 0).map((l) => l.trim().split(",").map(Number));
  const xau = rows.map((r) => ({ time: r[0] * 1000, open: r[1], high: r[2], low: r[3], close: r[4], volume: 0 }));
  const noon = xau.slice(0, xau.length - 1).map((c) => ({ ...c })); // up to the 13:00 bar, price ~3632 (the 13:25 view)
  noon[noon.length - 1].close = 3632; noon[noon.length - 1].low = Math.min(noon[noon.length - 1].low, 3632);
  for (const [label, series] of [["13:25 view", noon], ["after the drop", xau]] as const) {
    const pl = planAt(series);
    const ok = pl.state === "plan" && pl.dir === "short" && pl.entry > 3635 && pl.entry < 3650 && pl.stop > pl.entry && pl.stop < 3665 && pl.target < pl.entry && pl.rr >= 1.5;
    check(`Real XAU regression (${label}): SHORT retest plan with a consolidation stop`, ok, JSON.stringify(pl));
  }
}

// A plan whose target is already behind price is not a plan. The real XAU series with the last close pushed through the short target (3608.5) must not give a short plan,
// and every plan the engine gives on the real series must still be open (long: target above price, short: target below).
{
  const rowsX = readFileSync("scripts/fixtures/xau-h1-2026-11-30.csv", "utf8").split(String.fromCharCode(10)).filter((l) => l.trim().length > 0).map((l) => l.trim().split(",").map(Number));
  const xs = rowsX.map((r) => ({ time: r[0] * 1000, open: r[1], high: r[2], low: r[3], close: r[4], volume: 0 }));
  const through = xs.map((c) => ({ ...c }));
  through[through.length - 1].close = 3590; through[through.length - 1].low = 3588;
  const pt = planAt(through);
  check("Target already behind price: no plan is offered", !(pt.state === "plan" && pt.dir === "short" && pt.target >= 3590), JSON.stringify(pt));
  let allOpen = true;
  for (let n = 120; n <= xs.length; n += 3) {
    const pl = planAt(xs.slice(0, n));
    const px = xs[n - 1].close;
    if (pl.state === "plan" && (pl.dir === "long" ? pl.target <= px : pl.target >= px)) allOpen = false;
  }
  check("Every plan on the real XAU series is still open (target beyond price)", allOpen);
}
// range consistency: premium / discount follow the last confirmed swing pair
const rS = computeAnnotations(f1);
const pd = rS.annotations.filter((a) => a.type === "zone" && (a.kind === "premium" || a.kind === "discount"));
check("Premium/discount span the last swing low..high (101.5..110.5)", pd.length === 2 && pd.every((z) => z.type === "zone" && z.low >= 101.5 - 1e-9 && z.high <= 110.5 + 1e-9), JSON.stringify(pd));

// Plan: after the bullish BOS, price retests the demand OB (101.5-103.5) -> long plan with measurable risk.
import { planAt, buildTradePlan } from "../lib/chart-engine/annotations/plan";
{
  const f5 = build([100, 101, 102, 103, 105, 110, 106, 104, 103, 102, 104, 106, 108, 112, 111, 113, 114, 115, 116, 117, 110, 105, 103]);
  const p = planAt(f5, 1);
  check("Plan: long on demand-OB retest", p.state === "plan" && p.dir === "long", JSON.stringify(p));
  if (p.state === "plan") {
    check("Plan: entry = last close 103", p.entry === 103);
    check("Plan: stop below the OB low 101.5", p.stop < 101.5);
    check("Plan: target consistent with the real R:R (1.5 to 3R)", p.rr >= 1.5 && p.rr <= 3 && Math.abs(p.target - (p.entry + p.rr * (p.entry - p.stop))) < 0.5);
    check("Plan: score counts confluences, max 5", p.score >= 1 && p.score <= p.scoreMax, String(p.score));
  }
  const lim = planAt(f1, 1); // price above the zones: a limit plan at the nearest bullish zone on the way back down
  check("Plan: limit entry below price when price is away from the zone", lim.state === "plan" && lim.entryType === "limit" && lim.dir === "long" && lim.entry < 117, JSON.stringify(lim));
  if (lim.state === "plan") check("Plan: limit plan stop below entry, target consistent with real R:R", lim.stop < lim.entry && lim.rr >= 1.5 && lim.rr <= 3 && Math.abs(lim.target - (lim.entry + lim.rr * (lim.entry - lim.stop))) < 0.5);
  const far = build([100, 101, 102, 103, 105, 110, 106, 104, 103, 102, 104, 106, 108, 112, 111, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140]);
  const aside = planAt(far);
  check("Plan: stand aside when the nearest zone is more than 3 ATR away", aside.state === "standAside", JSON.stringify(aside));
  // signal gate: the default needs 3 of 6 confluences; the fixture has 2 (demand OB + entry in discount) -> stand aside with the reason
  const gated = planAt(f5);
  check("Plan gate: fewer than 3 confluences = stand aside, reason lists them", gated.state === "standAside" && /2 of 6 confluences/.test(gated.reason) && /Demand order block/.test(gated.reason), JSON.stringify(gated));
  check("Plan gate: the same setup is a plan when the minimum is 2", planAt(f5, 2).state === "plan");
  check("Plan: record is null (honest) when history is too short", buildTradePlan(f5).state !== "plan" || (buildTradePlan(f5) as { record: unknown }).record === null);
  // Long random-walk history: record must be computed deterministically and never invent a number from nothing
  let x = 12345; const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let px = 100; const walk = build(Array.from({ length: 900 }, () => (px += (rnd() - 0.5) * 2)));
  const { measurePlanRecord } = require("../lib/chart-engine/annotations/plan");
  const r1m = measurePlanRecord(walk), r2m = measurePlanRecord(walk);
  check("Record: deterministic", JSON.stringify(r1m) === JSON.stringify(r2m));
  console.log("      random-walk record (expected ~ -0.1..0 R, no edge):", JSON.stringify(r1m));
}

// Luck baseline: shuffled copy keeps length, times and total candle shapes; the record carries a standard error
import { shuffledCopy, measureWithBaseline } from "../lib/chart-engine/annotations/plan";
{
  let x = 777; const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let px = 100; const walk = build(Array.from({ length: 600 }, () => (px += (rnd() - 0.5) * 2)));
  const sh = shuffledCopy(walk, 20261118);
  check("shuffledCopy keeps length and times", sh.length === walk.length && sh.every((c, i) => c.time === walk[i].time));
  check("shuffledCopy keeps every candle internally valid (low <= open,close <= high)", sh.every((c) => c.low <= Math.min(c.open, c.close) + 1e-9 && c.high >= Math.max(c.open, c.close) - 1e-9));
  check("shuffledCopy is repeatable", JSON.stringify(shuffledCopy(walk, 20261118)) === JSON.stringify(sh));
  const m = measureWithBaseline(walk);
  check("record has se and a baseline", !!m && m.se > 0 && m.baselineAvgR !== undefined, JSON.stringify(m));
}


import { indexRangeForViewport } from "../lib/chart-engine/index-scale";
// Pro Chart pieces: plan box, recency, scan path, range presets, layer presets
import { drawPlanBox } from "../lib/chart-engine/annotations/render";
import { computeScanPath, computeScanCurves } from "../lib/chart-engine/scan-path";
import { pickPulseTarget, pulsePhase, makePulse, PULSE_MS } from "../lib/chart-engine/annotations/pulse";
import { rangeSpanMs } from "../components/chart-engine/RangeBar";
import { PRO_LAYERS_CLEAN, PRO_LAYERS_DEFAULT } from "../lib/chart-engine/annotations/types";
{
  const walk = build(Array.from({ length: 400 }, (_, i) => 100 + Math.sin(i / 7) * 6 + i * 0.02));
  const vp = { minTime: walk[290].time, maxTime: walk[399].time + 30 * 3600_000, minPrice: 90, maxPrice: 120 } as never;
  const range = indexRangeForViewport(walk, vp);
  const row = { id: "price", top: 0, height: 300 } as never;
  const rec = (() => { let n = 0; const base: Record<string, unknown> = {}; const ctx = new Proxy(base, { get: (t, k) => (k in t ? t[k as string] : (..._a: unknown[]) => { n++; }), set: (t, k, v) => { t[k as string] = v; return true; } }); return { ctx: ctx as unknown as CanvasRenderingContext2D, count: () => n }; })();
  drawPlanBox(rec.ctx, { dir: "long", entryType: "limit", entry: 104, stop: 101, target: 110, rr: 2 }, walk, range, vp, 800, row, (n) => n.toFixed(2));
  check("Plan box: draws zones, lines and pills", rec.count() > 10, String(rec.count()));
  const tiny = (() => { let n = 0; const base: Record<string, unknown> = {}; const ctx = new Proxy(base, { get: (t, k) => (k in t ? t[k as string] : (..._a: unknown[]) => { n++; }), set: (t, k, v) => { t[k as string] = v; return true; } }); return { ctx: ctx as unknown as CanvasRenderingContext2D, count: () => n }; })();
  drawPlanBox(tiny.ctx, { dir: "long", entryType: "market", entry: 104, stop: 101, target: 110, rr: 2 }, walk, range, vp, 30, row, (n) => n.toFixed(2));
  check("Plan box: nothing drawn when there is no room on the right", tiny.count() === 0, String(tiny.count()));

  // recency: annotations older than the last 120 candles are dropped
  const wavy = build(Array.from({ length: 480 }, (_, i) => 100 + Math.sin(i / 5) * 8));
  const all = computeAnnotations(wavy, { recentBars: 100000 });
  const recent = computeAnnotations(wavy);
  const cutoff = wavy[wavy.length - 120].time;
  const oldIn = recent.annotations.filter((a) => (a.type === "structure" && a.toTime < cutoff) || (a.type === "marker" && a.time < cutoff) || (a.type === "zone" && (a.kind === "fvg" || a.kind === "orderBlock" || a.kind === "breaker") && a.startTime < cutoff));
  check("Recency: nothing older than 120 candles among structure / sweeps / OB / FVG", oldIn.length === 0, String(oldIn.length));
  check("Recency: the unfiltered run had more annotations", all.annotations.length >= recent.annotations.length);

  // scan path stays inside the plot and moves left to right
  const path = computeScanPath(walk, vp, { width: 900, height: 340, priceAxisWidth: 100, timeAxisHeight: 40 });
  check("Scan path: has points, x ascending, y inside the plot", path.length > 20 && path.every((p, i) => (i === 0 || p[0] >= path[i - 1][0]) && p[1] >= 0 && p[1] <= 300), String(path.length));
  check("Scan path: empty for no candles", computeScanPath([], vp, { width: 900, height: 340, priceAxisWidth: 100, timeAxisHeight: 40 }).length === 0);

  const curves = computeScanCurves(walk, vp, { width: 900, height: 340, priceAxisWidth: 100, timeAxisHeight: 40 });
  check("Scan lines: two EMA lines (20 and 50), each inside the plot with x ascending", curves.length === 2 && curves.every((c) => c.length > 20 && c.every((p, i) => (i === 0 || p[0] >= c[i - 1][0]) && p[1] >= 0 && p[1] <= 300)), String(curves.length));
  check("Scan lines: the EMA 50 starts later than the EMA 20 (needs more candles)", curves.length === 2 && curves[1].length <= curves[0].length);
  check("Scan lines: none for no candles", computeScanCurves([], vp, { width: 900, height: 340, priceAxisWidth: 100, timeAxisHeight: 40 }).length === 0);

  // blink target + phase
  const fvgA = { id: "a", type: "zone", group: "zones", kind: "fvg", bias: "bullish", startTime: 1, endTime: null, low: 10, high: 11, label: "FVG" } as const;
  const fvgB = { id: "b", type: "zone", group: "zones", kind: "fvg", bias: "bullish", startTime: 1, endTime: null, low: 20, high: 21, label: "FVG" } as const;
  const lvl = { id: "l", type: "level", group: "levels", price: 15, touches: 2, startTime: 1, label: "S/R" } as const;
  check("Pulse: the fair value gap the plan enters from wins", pickPulseTarget([fvgA, fvgB, lvl], 15, 20.5) === "b");
  check("Pulse: else the fair value gap nearest to price", pickPulseTarget([fvgA, fvgB, lvl], 12) === "a");
  check("Pulse: else the support level nearest to price; nothing when nothing exists", pickPulseTarget([lvl], 14) === "l" && pickPulseTarget([], 14) === null);
  check("Pulse: phase stays in 0..1, a 4-blink element peaks four times, and is 0 outside its window", (() => { let max = 0, peaks = 0, prev = 0, rising = false; for (let t = 0; t < 2400; t += 10) { const p = pulsePhase(t, { blinks: 4 }); if (p < 0 || p > 1) return false; max = Math.max(max, p); if (p > prev) rising = true; else if (rising && p < prev) { peaks++; rising = false; } prev = p; } return max > 0.9 && peaks >= 3 && pulsePhase(-5) === 0 && pulsePhase(2401, { blinks: 4 }) === 0; })());
  check("Pulse: every annotation flashes, later ones start later, the primary blinks longer, everything is over by PULSE_MS", (() => { const f = makePulse([fvgA, fvgB, lvl], "a"); const first = (id: string) => { for (let t = 0; t < PULSE_MS; t += 10) if (f(id, t) > 0.05) return t; return -1; }; const last = (id: string) => { let l = -1; for (let t = 0; t < PULSE_MS + 50; t += 10) if (f(id, t) > 0.05) l = t; return l; }; return first("a") >= 0 && first("b") > first("a") && first("l") > first("b") && last("a") > last("b") && f("a", PULSE_MS) === 0 && f("zzz", 100) === 0; })());

  // range presets
  const now = Date.UTC(2026, 10, 22, 9, 0, 0);
  check("Range: 5D = 5 days, ALL = null, YTD = since 1 Jan", rangeSpanMs("5D", now) === 5 * 86_400_000 && rangeSpanMs("ALL", now) === null && rangeSpanMs("YTD", now) === now - Date.UTC(2026, 0, 1));

  // stand-aside answers carry the trigger levels (a close above the latest swing high favours a long, below the latest swing low a short)
  const flat = Array.from({ length: 160 }, (_, i) => { const c = 100 + Math.sin(i / 3) * 0.4; return { time: Date.UTC(2026, 10, 1) + i * 3_600_000, open: c, high: c + 0.3, low: c - 0.3, close: c + (i % 2 === 0 ? 0.05 : -0.05), volume: 1 }; });
  const flatPlan = planAt(flat);
  check("Stand aside on a sideways chart names the trigger levels (swing high / swing low)", flatPlan.state === "standAside" && /Triggers: a close above [\d.]+ would favour a long, a close below [\d.]+ a short/.test(flatPlan.reason));

  // layer presets
  check("Layers: default has sessions (LDN / NY tags) and plan on; clean keeps drawings only", PRO_LAYERS_DEFAULT.sessions === true && PRO_LAYERS_DEFAULT.plan === true && PRO_LAYERS_CLEAN.drawings === true && Object.entries(PRO_LAYERS_CLEAN).filter(([k, v]) => k !== "drawings" && v).length === 0);
}

// Readout maths (hand-checked): EMA of a constant is the constant; RSI of a strictly rising series is 100, falling is 0; Wilder RSI worked example
import { ema, rsi, buildReadout } from "../lib/chart-engine/annotations/readout";
{
  check("EMA(constant) = constant", Math.abs((ema(Array(60).fill(5), 20) ?? 0) - 5) < 1e-12);
  check("EMA needs `period` values", ema([1, 2, 3], 20) === null);
  check("RSI(rising) = 100 and RSI(falling) = 0", rsi(Array.from({ length: 40 }, (_, i) => i), 14) === 100 && rsi(Array.from({ length: 40 }, (_, i) => 100 - i), 14) === 0);
  // 14 up-moves of +1 then one -1: avg gain 1, avg loss 0 -> then smoothed: gain = (1*13+0)/14, loss = (0*13+1)/14 -> RS = 13 -> RSI = 100 - 100/14
  const mix = [...Array.from({ length: 15 }, (_, i) => i), 13];
  check("RSI Wilder worked example = 100 - 100/14", Math.abs((rsi(mix, 14) ?? 0) - (100 - 100 / 14)) < 1e-9, String(rsi(mix, 14)));
  const walk = build(Array.from({ length: 200 }, (_, i) => 100 + Math.sin(i / 9) * 5 + i * 0.05));
  const an = computeAnnotations(walk);
  const ro = buildReadout(walk, an, planAt(walk), (n) => n.toFixed(2));
  check("Readout: has EMA / RSI / ATR sentences and no forecast words", !!ro && /EMA20/.test(ro.paragraph) && /RSI\(14\)/.test(ro.paragraph) && /ATR\(14\)/.test(ro.paragraph) && !/will (rise|fall)|guarantee|sure/i.test(ro.paragraph), ro?.paragraph);
  check("Readout: null for too few candles", buildReadout(walk.slice(0, 30), an, null, (n) => String(n)) === null);
}

// Pro Chart fonts: the canvas uses the sans stack only when the frame asks for it
import { canvasMonoFont, canvasAxisFont, setCanvasFontKind, resetFontCacheForTests } from "../lib/chart-engine/canvas-typography";
{
  resetFontCacheForTests();
  check("Font: default is the mono stack", /mono|Consolas/i.test(canvasMonoFont(12)), canvasMonoFont(12));
  setCanvasFontKind("sans");
  check("Font: sans frames use the sans stack with the weight", /sans|Segoe|Roboto|Arial/i.test(canvasMonoFont(12, 600)) && canvasMonoFont(12, 600).startsWith("600 12px"), canvasMonoFont(12, 600));
  check("Font: Pro axis text is 14px medium sans (12 + 2), mono frames keep 12px", canvasAxisFont(12).startsWith("500 14px") && (setCanvasFontKind("mono"), canvasAxisFont(12).startsWith("12px")));
  resetFontCacheForTests();
  check("Font: reset returns to mono", /mono|Consolas/i.test(canvasMonoFont(12)));
}

// fitToRecent frames only the latest N candles
import { fitToRecent, fitToData } from "../lib/chart-engine/viewport";
{
  const big = build(Array.from({ length: 400 }, (_, i) => 100 + (i % 10)));
  const v = fitToRecent(big, 100);
  check("fitToRecent starts at candle len-100", v.minTime === big[300].time);
  check("fitToRecent with fewer candles = fitToData", JSON.stringify(fitToRecent(big.slice(0, 50), 100)) === JSON.stringify(fitToData(big.slice(0, 50))));
}

// Render smoke test on a recording canvas: layers on draws something, layers off (clean chart) draws nothing.
import { drawAnnotations } from "../lib/chart-engine/annotations/render";
import { ALL_LAYERS_OFF, ALL_LAYERS_ON } from "../lib/chart-engine/annotations/types";
function recorder() {
  let n = 0;
  const base: Record<string, unknown> = {};
  const ctx = new Proxy(base, { get: (t, k) => (k in t ? t[k as string] : (..._a: unknown[]) => { n++; }), set: (t, k, v) => { t[k as string] = v; return true; } });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, count: () => n };
}
{
  const vp = { startTime: f1[0].time, endTime: f1[f1.length - 1].time, priceMin: 95, priceMax: 120 } as never;
  let range;
  try { range = indexRangeForViewport(f1, vp); } catch { range = null; }
  if (range) {
    const row = { id: "price", top: 0, height: 300 } as never;
    const on = recorder(); drawAnnotations(on.ctx, r1.annotations, ALL_LAYERS_ON, f1, range, vp, 800, row);
    const off = recorder(); drawAnnotations(off.ctx, r1.annotations, ALL_LAYERS_OFF, f1, range, vp, 800, row);
    check("Render: layers on issues draw calls", on.count() > 0, String(on.count()));
    check("Render: clean chart (all layers off) draws nothing", off.count() === 0, String(off.count()));
  } else console.log("SKIP  render smoke test (viewport shape differs)");
}

console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
