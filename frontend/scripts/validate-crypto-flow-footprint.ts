// scripts/validate-crypto-flow-footprint.ts
// Validation for the footprint research rules (no network): footprint building, merging, and each signal on hand-built trades.
import { detectFootprintSignals, FootprintBuilder, mergeFootprints, type FootprintBar } from "../services/crypto-flow/footprint-signals";

let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failures += 1;
}
const H = 3_600_000;
const T0 = 1_700_006_400_000 - (1_700_006_400_000 % 86_400_000); // a UTC midnight

// builder: step = 0.05 % of the first price of the day; buyer-maker trades are sells
{
  const b = new FootprintBuilder(H);
  b.add(T0 + 1, 100, 1, false);
  b.add(T0 + 2, 100.06, 2, true);
  b.add(T0 + H + 1, 100.2, 3, false);
  const bars = b.result();
  check("two H1 candles", bars.length === 2);
  check("step from the day's first price", Math.abs(bars[0].step - 0.05) < 1e-12);
  const l0 = bars[0].levels.get(Math.floor(100 / 0.05));
  const l1 = bars[0].levels.get(Math.floor(100.06 / 0.05));
  check("buy aggressor counted as buy", !!l0 && l0[0] === 1 && l0[1] === 0);
  check("buyer-maker counted as sell", !!l1 && l1[0] === 0 && l1[1] === 2);
  const m = mergeFootprints(bars, 4 * H);
  check("merge to H4 keeps volume and OHLC", m.length === 1 && m[0].open === 100 && m[0].close === 100.2 && m[0].high === 100.2 && [...m[0].levels.values()].reduce((s, c) => s + c[0] + c[1], 0) === 6);
}

// helper: a candle from explicit levels (index -> [buy, sell]) on step 1
function bar(i: number, rows: Array<[number, number, number]>, close: number): FootprintBar {
  const levels = new Map<number, [number, number]>();
  for (const [k, buy, sell] of rows) levels.set(k, [buy, sell]);
  const ks = rows.map((r) => r[0]);
  return { t: T0 + i * H, open: close, high: Math.max(...ks) + 1, low: Math.min(...ks), close, step: 1, levels };
}
const flat = (i: number, base: number, close: number) => bar(i, [0, 1, 2, 3, 4, 5].map((k) => [base + k, 10, 10] as [number, number, number]), close);
const kinds = (bars: FootprintBar[]) => detectFootprintSignals("T", "1h", bars).map((s) => `${s.kind}:${s.dir}`);

check("balanced candles: no signals", kinds([flat(0, 100, 103), flat(1, 100, 103)]).length === 0);
{
  // levels 100..105: buy at 101,102,103 = 30 vs sell one level below = 10 -> 3 stacked buy imbalances
  const b = bar(1, [[100, 10, 10], [101, 30, 10], [102, 30, 10], [103, 30, 10], [104, 10, 10], [105, 10, 10]], 103);
  check("stacked buy imbalance -> long", kinds([flat(0, 100, 103), b]).includes("stacked:1"), kinds([flat(0, 100, 103), b]).join(","));
}
{
  // previous candle 100..106 (high 106); this candle's POC at 110
  const b = bar(1, [[107, 5, 5], [108, 5, 5], [109, 5, 5], [110, 40, 40], [111, 5, 5], [112, 5, 5]], 111);
  check("POC above previous high -> poc_shift long", kinds([flat(0, 100, 103), b]).includes("poc_shift:1"));
}
{
  // heavy selling in the lowest 3 levels (60 of 150), close in the upper half
  const b = bar(1, [[100, 0, 20], [101, 0, 20], [102, 0, 20], [103, 10, 10], [104, 20, 10], [105, 30, 10]], 105.5);
  check("sellers absorbed at the low -> absorb_lvl long", kinds([flat(0, 100, 103), b]).includes("absorb_lvl:1"), kinds([flat(0, 100, 103), b]).join(","));
}
{
  // new high above previous high 106, negative delta, close back below 106
  const b = bar(1, [[101, 5, 20], [102, 5, 20], [103, 5, 20], [104, 5, 20], [105, 5, 20], [106, 5, 20]], 104);
  check("failed push with negative delta -> delta_div short", kinds([flat(0, 100, 103), b]).includes("delta_div:-1"), kinds([flat(0, 100, 103), b]).join(","));
}
check("fewer than 6 levels: ignored", kinds([flat(0, 100, 103), bar(1, [[200, 50, 1], [201, 50, 1]], 201)]).length === 0);

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
