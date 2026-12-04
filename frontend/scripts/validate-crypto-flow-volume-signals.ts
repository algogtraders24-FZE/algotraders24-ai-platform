// scripts/validate-crypto-flow-volume-signals.ts
// Validation for the Crypto Flow volume signals (no network, no database): hand-built H1 bar series for each signal rule,
// the cooldown, the forward return, the drift correction, the clustered t and the verdict rules.
import type { ZoneBar } from "../services/crypto-flow/zones";
import {
  TIMEFRAMES,
  backtestSymbol,
  clusteredT,
  detectVolumeSignals,
  forwardPct,
  scoreVolumeSignals,
  type ScoredSignal,
} from "../services/crypto-flow/volume-signals";

let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failures += 1;
}
const H1 = TIMEFRAMES["1h"];
const BAR = H1.barMs;
const T0 = 1_700_000_000_000 - (1_700_000_000_000 % BAR);
// quiet base: alternating closes 100 / 100.2, range 0.5, volume 10, balanced taker flow
const quiet = (n: number): ZoneBar[] =>
  Array.from({ length: n }, (_, i) => ({ t: T0 + i * BAR, high: 100.35, low: 99.85, close: i % 2 ? 100.2 : 100, volume: 10, trades: 50, takerBuy: 5 }));
const kinds = (bars: ZoneBar[]) => detectVolumeSignals("TEST", H1, bars).map((s) => `${s.kind}:${s.dir}`);

check("quiet series: no signals", kinds(quiet(300)).length === 0);

// spike: volume 50 (5x), 80 % buyers, narrow bar -> spike long and absorption short
{
  const b = quiet(300);
  b[250] = { ...b[250], high: 100.2, low: 99.9, volume: 50, takerBuy: 40 };
  const k = kinds(b);
  check("spike long fires", k.includes("spike:1"), k.join(","));
  check("same bar is an absorption short (big buying, no range expansion)", k.includes("absorb:-1"), k.join(","));
  check("no breakout inside the range", !k.some((x) => x.startsWith("breakout")));
}
// breakout above the 7-day high on 2.5x volume, balanced flow
{
  const b = quiet(300);
  b[250] = { ...b[250], high: 101.5, low: 100, close: 101.4, volume: 25, takerBuy: 12.5 };
  const k = kinds(b);
  check("breakout long fires", k.includes("breakout:1"), k.join(","));
  check("breakout bar is not a spike (only 2.5x)", !k.some((x) => x.startsWith("spike")));
}
{
  const b = quiet(300);
  b[250] = { ...b[250], high: 101.5, low: 100, close: 101.4 };
  check("breakout without volume: no signal", !kinds(b).some((x) => x.startsWith("breakout")));
}
// cvd divergence: new 1-day closing high while the last 24 bars were net selling -> short
{
  const b = quiet(300).map((x, i) => (i >= 227 && i <= 250 ? { ...x, takerBuy: 4 } : x));
  b[250] = { ...b[250], close: 100.3, high: 100.35 };
  const k = kinds(b);
  check("cvd divergence short fires", k.includes("cvd_div:-1"), k.join(","));
}
// cooldown (H1: 4 bars): spikes at 250, 252 (dropped), 254 (kept)
{
  const b = quiet(300);
  for (const i of [250, 252, 254]) b[i] = { ...b[i], volume: 50, takerBuy: 40 };
  const s = detectVolumeSignals("TEST", H1, b).filter((x) => x.kind === "spike");
  check("cooldown keeps 250 and 254, drops 252", s.map((x) => x.index).join(",") === "250,254", s.map((x) => x.index).join(","));
  const cont = detectVolumeSignals("TEST", H1, b, 252, { spike: b[251].t }).filter((x) => x.kind === "spike");
  check("cooldown continues across runs (lastKept)", cont.map((x) => x.index).join(",") === "", cont.map((x) => x.index).join(","));
}
// baseline uses only previous bars
{
  const b = quiet(H1.base + 1);
  b[H1.base] = { ...b[H1.base], volume: 50, takerBuy: 40 };
  b[10] = { ...b[10], volume: 500, takerBuy: 400 };
  const s = detectVolumeSignals("TEST", H1, b);
  check("first bar with a full baseline can fire, earlier cannot", s.every((x) => x.index >= H1.base) && s.some((x) => x.index === H1.base));
}
// forward return
{
  const after = [{ close: 101 }, { close: 102 }, { close: 99 }] as ZoneBar[];
  check("forward pct long, h=2", Math.abs((forwardPct(1, 100, after, 2) ?? NaN) - 2) < 1e-12);
  check("forward pct short, h=3", Math.abs((forwardPct(-1, 100, after, 3) ?? NaN) - 1) < 1e-9);
  check("forward pct pending", forwardPct(1, 100, after, 4) === null);
}
// drift correction: steadily rising series, one long spike; excess ~ 0 though raw return is positive
{
  const b: ZoneBar[] = Array.from({ length: 600 }, (_, i) => {
    const c = 100 * Math.pow(1.001, i) * (i % 2 ? 1.001 : 1);
    return { t: T0 + i * BAR, high: c * 1.0015, low: c * 0.9985, close: c, volume: 10, trades: 50, takerBuy: 5 };
  });
  b[300] = { ...b[300], volume: 50, takerBuy: 40 };
  const ev = backtestSymbol("UP", H1, b).filter((e) => e.kind === "spike" && e.slot === 1);
  check("rising market: raw long return positive", ev.length === 1 && ev[0].pct > 0);
  check("rising market: drift-corrected excess near zero", ev.length === 1 && Math.abs(ev[0].excess) < 0.25 * Math.abs(ev[0].rX), ev.map((e) => `${e.rX.toFixed(3)} ${e.excess.toFixed(3)}`).join(""));
}
// clustered t: two events on the same day count as one period
{
  const mk = (t: number, excess: number): ScoredSignal => ({ symbol: "S", tf: "1h", kind: "spike", dir: 1, t, slot: 0, pct: 0, rX: excess, excess });
  check("same-day events form one period", clusteredT([mk(1, 1), mk(2, 3), mk(86_400_001, 2)], 86_400_000).periods === 2);
}
// verdicts (H1, slot 0 = 4 h, period = 1 day)
{
  const D = 86_400_000;
  const mk = (day: number, excess: number, pct: number): ScoredSignal => ({ symbol: "S", tf: "1h", kind: "spike", dir: 1, t: day * D + 1, slot: 0, pct, rX: excess, excess });
  const good = Array.from({ length: 60 }, (_, d) => mk(d, 0.5 + (d % 3) * 0.1, 0.6));
  check("consistent edge -> WORKS", scoreVolumeSignals("1h", "spike", 0, good, 40 * D).verdict === "WORKS ON THIS HISTORY");
  const fade = good.map((e, i) => (i >= 40 ? { ...e, excess: -0.3 + (i % 3) * 0.05, pct: -0.4 } : e));
  check("edge that disappears out of sample -> NO EDGE", scoreVolumeSignals("1h", "spike", 0, fade, 40 * D).verdict === "NO EDGE SHOWN");
  const costly = good.map((e) => ({ ...e, pct: 0.1 }));
  check("edge smaller than costs -> NO EDGE", scoreVolumeSignals("1h", "spike", 0, costly, 40 * D).verdict === "NO EDGE SHOWN");
  const rev = good.map((e) => ({ ...e, excess: -e.excess, pct: -0.6 }));
  check("reliably wrong -> WORKS REVERSED", scoreVolumeSignals("1h", "spike", 0, rev, 40 * D).verdict === "WORKS REVERSED");
  check("few periods -> COLLECTING", scoreVolumeSignals("1h", "spike", 0, good.slice(0, 20), 15 * D).verdict === "COLLECTING");
}

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
