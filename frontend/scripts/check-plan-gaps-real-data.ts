// Sanity on real Exness candles (CSV exports): plan geometry, stale-bias flips, EMA-retest share, level / FVG counts. Not a performance test.
import fs from "node:fs";
import path from "node:path";
import { computeAnnotations } from "../lib/chart-engine/annotations/compute";
import { planAt } from "../lib/chart-engine/annotations/plan";
const dir = "E:/at24-mt4-build/rnd";
let plans = 0, ema = 0, bad = 0, momentum = 0, lv = 0, fv = 0, samples = 0, rrSum = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".csv"))) {
  const rows = fs.readFileSync(path.join(dir, f), "utf8").trim().split(/\r?\n/).slice(1).map((l) => l.split(","));
  const candles = rows.map((r) => ({ time: Date.parse(r[0]), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: 0 })).filter((c) => c.close > 0);
  if (candles.length < 400) continue;
  for (let n = 300; n < candles.length; n += 25) {
    const w = candles.slice(Math.max(0, n - 300), n);
    samples++;
    const a = computeAnnotations(w).annotations;
    lv += a.filter((x) => x.type === "level").length;
    fv += a.filter((x) => x.type === "zone" && x.kind === "fvg").length;
    const p = planAt(w);
    if (p.state !== "plan") continue;
    plans++; rrSum += p.rr;
    if (/Moving-average retest/.test(p.source)) ema++;
    if (/momentum leads/.test(p.source)) momentum++;
    const long = p.dir === "long";
    if (long ? !(p.stop < p.entry && p.target > p.entry) : !(p.stop > p.entry && p.target < p.entry)) bad++;
  }
}
console.log(`samples ${samples}: plans ${plans} (EMA retest ${ema}, momentum-led ${momentum}), mean R:R ${(rrSum / Math.max(1, plans)).toFixed(2)}, bad geometry ${bad}, avg levels ${(lv / samples).toFixed(1)}, avg FVG ${(fv / samples).toFixed(1)}`);
