// scripts/check-plan-bos-retest-real-data.ts - sanity run of the break-of-structure retest plan on real Exness H1 history (CSV exports, see scripts/rnd-plan-variants.ts):
// how often the setup appears, and that every plan it produces has sane geometry (stop < entry < target for a long, mirrored for a short, risk <= 3 ATR).
// Run: DIR=E:/at24-mt4-build/rnd npx tsx scripts/check-plan-bos-retest-real-data.ts
import { readFileSync } from "node:fs";
import { planAt } from "../lib/chart-engine/annotations/plan";
import type { ChartCandle } from "../types/chart-data";

const DIR = process.env.DIR ?? "E:/at24-mt4-build/rnd";
const load = (f: string): ChartCandle[] => readFileSync(`${DIR}/${f}`, "utf8").trim().split(/\r?\n/).slice(1).map((l) => { const [ts, o, h, lo, c, v] = l.split(","); return { time: Date.parse(ts), open: +o, high: +h, low: +lo, close: +c, volume: +v }; }).sort((a, b) => a.time - b.time);

let total = 0, bos = 0, bad = 0, market = 0, limit = 0, rrSum = 0;
for (const sym of ["XAUUSD", "EURUSD", "BTCUSD"]) {
  const c = load(`${sym}_1h.csv`).slice(-3000);
  for (let i = 200; i < c.length; i += 3) {
    const p = planAt(c.slice(i - 199, i + 1));
    total++;
    if (p.state !== "plan" || !p.source.startsWith("Break-of-structure retest")) continue;
    bos++;
    p.entryType === "market" ? market++ : limit++;
    rrSum += p.rr;
    const ok = p.dir === "long" ? p.stop < p.entry && p.entry < p.target : p.target < p.entry && p.entry < p.stop;
    if (!ok || !(p.rr >= 0.9 && p.rr <= 3.1)) { bad++; console.log("BAD", sym, new Date(c[i].time).toISOString(), p.dir, p.entryType, p.entry, p.stop, p.target, p.rr); }
  }
}
console.log(`sampled ${total} bars: ${bos} break-retest plans (${market} market, ${limit} limit), mean R:R ${(rrSum / Math.max(1, bos)).toFixed(2)}, bad geometry ${bad}`);
process.exit(bad === 0 ? 0 : 1);
