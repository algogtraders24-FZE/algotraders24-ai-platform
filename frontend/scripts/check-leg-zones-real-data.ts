// scripts/check-leg-zones-real-data.ts - sanity run of the leg-based premium / discount / OTE and the session range zones on real Exness H1 history.
// Run: DIR=E:/at24-mt4-build/rnd npx tsx scripts/check-leg-zones-real-data.ts
import { readFileSync } from "node:fs";
import { computeAnnotations } from "../lib/chart-engine/annotations/compute";
import type { ChartCandle } from "../types/chart-data";

const DIR = process.env.DIR ?? "E:/at24-mt4-build/rnd";
const load = (f: string): ChartCandle[] => readFileSync(`${DIR}/${f}`, "utf8").trim().split(/\r?\n/).slice(1).map((l) => { const [ts, o, h, lo, c, v] = l.split(","); return { time: Date.parse(ts), open: +o, high: +h, low: +lo, close: +c, volume: +v }; }).sort((a, b) => a.time - b.time);
let n = 0, bad = 0, withPd = 0, sessions = 0;
for (const sym of ["XAUUSD", "BTCUSD", "EURUSD"]) {
  const c = load(`${sym}_1h.csv`).slice(-2500);
  for (let i = 200; i < c.length; i += 7) {
    const r = computeAnnotations(c.slice(i - 199, i + 1), { at24: false });
    n++;
    const z = (k: string) => r.annotations.find((a) => a.type === "zone" && a.kind === k);
    const prem = z("premium"), disc = z("discount"), ote = z("ote");
    if (prem?.type === "zone" && disc?.type === "zone" && ote?.type === "zone") {
      withPd++;
      const ok = Math.abs(disc.high - prem.low) < 1e-9 && disc.low < disc.high && prem.low < prem.high && ote.low >= disc.low - 1e-9 && ote.high <= prem.high + 1e-9 && ote.low < ote.high;
      if (!ok) { bad++; console.log("BAD", sym, new Date(c[i].time).toISOString(), disc.low, disc.high, prem.high, ote.low, ote.high); }
    }
    sessions += r.annotations.filter((a) => a.type === "zone" && a.kind === "session").length;
  }
}
console.log(`${n} analyses, ${withPd} with premium/discount/OTE, ${bad} inconsistent, ${sessions} session ranges`);
process.exit(bad === 0 ? 0 : 1);
