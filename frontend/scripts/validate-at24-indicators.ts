// Validates the AT24 demo indicators in the Pro Chart (lib/chart-engine/annotations/at24-indicators.ts) on synthetic candles.
import { AT24_INDICATORS, at24Source, computeAt24Selected, computeAt24Demo, computeExpectedRange, computeNyOpeningRange, computeRegime, computeRoundLevels, computeZonePro, squeezeState } from "../lib/chart-engine/annotations/at24-indicators";
import { computeAnnotations } from "../lib/chart-engine/annotations/compute";
import { measureWithBaseline, measureWithBaselineAsync } from "../lib/chart-engine/annotations/plan";

let fails = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) fails++; };
let seed = 11;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const t0 = Date.UTC(2026, 10, 16, 0, 0);
const c: { time: number; open: number; high: number; low: number; close: number; volume: number }[] = [];
let p = 2300;
for (let i = 0; i < 1500; i++) {
  const o = p, cl = p + Math.sin(i / 60) * 0.9 + (rnd() - 0.5) * 2.2;
  c.push({ time: t0 + i * 300000, open: o, high: Math.max(o, cl) + rnd() * 0.8, low: Math.min(o, cl) - rnd() * 0.8, close: cl, volume: 1 });
  p = cl;
}
const r = computeRegime(c);
check("Regime Pulse returns a regime with ER 0..1 and rank 0..100", !!r && r.er >= 0 && r.er <= 1 && r.rank >= 0 && r.rank <= 100);
check("Squeeze state is a string", typeof squeezeState(c) === "string");
check("Round levels: gold uses 10/50/100 grid", computeRoundLevels(c).every((x) => Math.abs(x.price / 50 - Math.round(x.price / 50)) < 1e-6));
check("Expected range: three finite lines", (() => { const e = computeExpectedRange(c); return e.length === 3 && e.every((x) => Number.isFinite(x.price)); })());
check("Expected range: too little history gives nothing", computeExpectedRange(c.slice(0, 200)).length === 0);
check("NY opening range: boxes have high >= low and start <= end", computeNyOpeningRange(c).every((z) => z.high >= z.low && (z.endTime ?? 0) >= z.startTime));
check("Short history never throws and gives no regime, zones, divergences or setups", computeAt24Demo(c.slice(0, 20)).every((x) => x.type === "hline"));
// a base followed by a strong impulse must create a fresh demand zone
const z: typeof c = [];
let q = 2000;
for (let i = 0; i < 200; i++) {
  const o = q; let cl: number, h: number, l: number;
  if (i === 150) { cl = q + 12; h = cl + 0.2; l = o - 0.2; }
  else if ([148, 149].includes(i)) { cl = q + 0.1; h = Math.max(o, cl) + 0.1; l = Math.min(o, cl) - 0.1; }
  else { cl = q + (i % 2 ? 1 : -1); h = Math.max(o, cl) + 0.6; l = Math.min(o, cl) - 0.6; }
  z.push({ time: t0 + i * 300000, open: o, high: h, low: l, close: cl, volume: 1 }); q = cl;
}
check("Zone Pro finds the fresh demand zone", computeZonePro(z).some((x) => x.bias === "bullish"));
const res = computeAnnotations(c, { at24: true });
check("Demo layer never mixes into the plan-facing annotations", res.annotations.every((a) => a.group !== "at24") && (res.at24 ?? []).every((a) => a.group === "at24"));
check("counts.at24 equals the demo list length", res.counts.at24 === (res.at24 ?? []).length);
check("computeAnnotations skips the demo layer by default (the plan engine relies on it for speed)", (computeAnnotations(c).at24 ?? []).length === 0 && res.at24!.length > 0);
check("Menu: computeAt24Selected returns only the chosen indicators", (() => { const a = computeAt24Selected(c, new Set(["round"])); return a.length > 0 && a.every((x) => at24Source(x) === "round"); })());
check("Menu: every catalogue entry maps back from its own annotations", AT24_INDICATORS.every((ind) => computeAt24Selected(c, new Set([ind.id])).every((x) => at24Source(x) === ind.id)));
check("Menu: nothing selected computes nothing", computeAt24Selected(c, new Set()).length === 0);
// ---- batch 2: Candle Pattern Lab, Auto Fib Zones, Liquidity Levels, Weekend Gap Tracker, Session Range Box
{
  const H = 3600_000, DAY = 86400_000;
  const start = Date.UTC(2026, 10, 2, 0, 0); // Monday 2 Nov 2026 00:00 UTC
  const h: { time: number; open: number; high: number; low: number; close: number; volume: number }[] = [];
  let px = 2000, seed2 = 5;
  const r2 = () => (seed2 = (seed2 * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 24 * 12; i++) { // 12 days of hourly candles, weekend gap between day 5 (Sat) and day 7 (Mon): remove Sat+Sun candles
    const t = start + i * H;
    const dow = new Date(t).getUTCDay();
    if (dow === 6 || dow === 0) continue;
    const o = px, cl = px + Math.sin(i / 9) * 2 + (r2() - 0.5) * 3;
    h.push({ time: t, open: o, high: Math.max(o, cl) + r2() * 1.2, low: Math.min(o, cl) - r2() * 1.2, close: cl, volume: 1 });
    px = cl;
  }
  // make the first candle after the weekend open 12 points higher so a real gap exists
  const mon = h.findIndex((x, i) => i > 0 && x.time - h[i - 1].time > 12 * H);
  h[mon].open = h[mon - 1].close + 12; h[mon].high = Math.max(h[mon].high, h[mon].open + 1); h[mon].close = h[mon].open + 1;
  const sel = (id: string) => computeAt24Selected(h, new Set([id as never]));
  check("Weekend Gap Tracker finds the gap after the weekend", sel("gap").length === 1 && (sel("gap")[0] as { high: number; low: number }).high - (sel("gap")[0] as { low: number }).low > 10);
  const lv = sel("levels") as { label: string; price: number }[];
  const lastDay = Math.floor(h[h.length - 1].time / DAY);
  const prev = h.filter((x) => Math.floor(x.time / DAY) === lastDay - 1 || (Math.floor(x.time / DAY) === lastDay - 3 && new Date(h[h.length - 1].time).getUTCDay() === 1));
  check("Liquidity Levels: PDH / PDL are the previous trading day's high and low", lv.some((x) => x.label.startsWith("PDH")) && lv.some((x) => x.label.startsWith("PDL")) && prev.length > 0 && Math.abs(lv.find((x) => x.label.startsWith("PDH"))!.price - Math.max(...prev.map((x) => x.high))) < 1e-9);
  check("Session Range Box: one box per recent day, high >= low", (() => { const z = sel("asia") as { high: number; low: number }[]; return z.length > 0 && z.length <= 5 && z.every((x) => x.high >= x.low); })());
  const fib = sel("fib") as { type: string; price?: number; high?: number; low?: number }[];
  check("Auto Fib Zones: five lines and one zone", fib.filter((x) => x.type === "hline").length === 5 && fib.filter((x) => x.type === "zone").length === 1);
  const eng = h.slice(0, 60).map((x) => ({ ...x }));
  eng[58] = { ...eng[58], open: 2010, close: 2000, high: 2011, low: 1999 };           // bearish candle, body 10
  eng[59] = { ...eng[59], open: 1999, close: 2013, high: 2014, low: 1998 };           // bullish engulfing, body 14 (>= 0.5 ATR)
  check("Candle Pattern Lab marks a bullish engulfing candle", (computeAt24Selected(eng, new Set(["candles"])) as { label: string }[]).some((x) => x.label === "E+"));
}
(async () => {
  const sync = measureWithBaseline(c.slice(-700));
  const asy = await measureWithBaselineAsync(c.slice(-700), 5);
  check("Async record (sliced, keeps the page responsive) is identical to the synchronous record", JSON.stringify(sync) === JSON.stringify(asy));
  if (fails > 0) { console.log(`\n${fails} FAILED`); process.exit(1); }
  console.log("\nALL PASS");
})();
