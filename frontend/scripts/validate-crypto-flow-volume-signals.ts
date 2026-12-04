// scripts/validate-crypto-flow-volume-signals.ts
// Validation for the Crypto Flow volume signals (no network, no database): hand-built bar series for each signal rule,
// the cooldown, the forward return, the drift correction and the verdict rules.
import type { ZoneBar } from "../services/crypto-flow/zones";
import {
  BASE_BARS,
  backtestSymbol,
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
const BAR = 5 * 60_000;
const T0 = 1_700_000_000_000;
// quiet base: alternating closes 100 / 100.2, range 0.5, volume 10, balanced taker flow
const quiet = (n: number): ZoneBar[] =>
  Array.from({ length: n }, (_, i) => ({ t: T0 + i * BAR, high: 100.35, low: 99.85, close: i % 2 ? 100.2 : 100, volume: 10, trades: 50, takerBuy: 5 }));
const kinds = (bars: ZoneBar[]) => detectVolumeSignals("TEST", bars).map((s) => `${s.kind}:${s.dir}`);

// nothing fires on a quiet series
check("quiet series: no signals", kinds(quiet(400)).length === 0);

// spike: volume 50 (5x), 80 % buyers (deltaShare 0.6), price inside the range -> spike long only (range 0.5 = medRange -> also absorb short)
{
  const b = quiet(400);
  b[350] = { ...b[350], high: 100.2, low: 99.9, volume: 50, takerBuy: 40 };
  const k = kinds(b);
  check("spike long fires", k.includes("spike:1"), k.join(","));
  check("same bar is an absorption short (big buying, no range expansion)", k.includes("absorb:-1"), k.join(","));
  check("no breakout inside the range", !k.some((x) => x.startsWith("breakout")));
}
// breakout: close above 24 h high on 2.5x volume, balanced flow, wide bar -> breakout long only
{
  const b = quiet(400);
  b[350] = { ...b[350], high: 101.5, low: 100, close: 101.4, volume: 25, takerBuy: 12.5 };
  const k = kinds(b);
  check("breakout long fires", k.includes("breakout:1"), k.join(","));
  check("breakout bar is not a spike (only 2.5x)", !k.some((x) => x.startsWith("spike")));
}
// breakout needs volume: same bar on normal volume -> nothing
{
  const b = quiet(400);
  b[350] = { ...b[350], high: 101.5, low: 100, close: 101.4 };
  check("breakout without volume: no signal", !kinds(b).some((x) => x.startsWith("breakout")));
}
// cvd divergence: new 4 h closing high while the last 48 bars were net selling -> short
{
  const b = quiet(400).map((x, i) => (i >= 303 && i <= 350 ? { ...x, takerBuy: 4 } : x)); // deltaShare -0.2 for 48 bars
  b[350] = { ...b[350], close: 100.3, high: 100.35 };
  const k = kinds(b);
  check("cvd divergence short fires", k.includes("cvd_div:-1"), k.join(","));
}
// cooldown: two spikes 6 bars apart -> one; 12 bars apart -> two
{
  const b = quiet(420);
  b[350] = { ...b[350], volume: 50, takerBuy: 40 };
  b[356] = { ...b[356], volume: 50, takerBuy: 40 };
  b[368] = { ...b[368], volume: 50, takerBuy: 40 };
  const s = detectVolumeSignals("TEST", b).filter((x) => x.kind === "spike");
  check("cooldown keeps 350 and 368, drops 356", s.map((x) => x.index).join(",") === "350,368", s.map((x) => x.index).join(","));
  const cont = detectVolumeSignals("TEST", b, 360, { spike: b[358].t });
  check("cooldown continues across runs (lastKept)", cont.filter((x) => x.kind === "spike").map((x) => x.index).join(",") === "", cont.map((x) => x.index).join(","));
}
// baseline uses only previous bars: a spike at index BASE_BARS is detected, earlier bars are never signals
{
  const b = quiet(BASE_BARS + 1);
  b[BASE_BARS] = { ...b[BASE_BARS], volume: 50, takerBuy: 40 };
  b[10] = { ...b[10], volume: 500, takerBuy: 400 };
  const s = detectVolumeSignals("TEST", b);
  check("first bar with a full 24 h baseline can fire, earlier cannot", s.every((x) => x.index >= BASE_BARS) && s.some((x) => x.index === BASE_BARS));
}
// forward return
{
  const after = [{ close: 101 }, { close: 102 }, { close: 99 }] as ZoneBar[];
  check("forward pct long, h=2", Math.abs((forwardPct(1, 100, after, 2) ?? NaN) - 2) < 1e-12);
  check("forward pct short, h=3", Math.abs((forwardPct(-1, 100, after, 3) ?? NaN) - 1) < 1e-9);
  check("forward pct pending", forwardPct(1, 100, after, 4) === null);
}
// drift correction: a steadily rising series, long signals; excess should be ~0 even though raw return is positive
{
  const b: ZoneBar[] = Array.from({ length: 900 }, (_, i) => {
    const c = 100 * Math.pow(1.0005, i) * (i % 2 ? 1.001 : 1);
    return { t: T0 + i * BAR, high: c * 1.0015, low: c * 0.9985, close: c, volume: 10, trades: 50, takerBuy: 5 };
  });
  b[400] = { ...b[400], volume: 50, takerBuy: 40 };
  const ev = backtestSymbol("UP", b).filter((e) => e.kind === "spike" && e.h === 48);
  check("rising market: raw long return positive", ev.length === 1 && ev[0].pct > 0);
  check("rising market: drift-corrected excess near zero", ev.length === 1 && Math.abs(ev[0].excess) < 0.25 * Math.abs(ev[0].rX), ev.map((e) => `${e.rX.toFixed(3)} ${e.excess.toFixed(3)}`).join(""));
}
// verdicts
{
  const mk = (day: number, excess: number, pct: number): ScoredSignal => ({ symbol: "S", kind: "spike", dir: 1, t: day * 86_400_000 + 1, h: 48, pct, rX: excess, excess });
  const good = Array.from({ length: 60 }, (_, d) => mk(d, 0.5 + (d % 3) * 0.1, 0.6));
  check("consistent edge -> WORKS", scoreVolumeSignals("spike", 48, good, 40 * 86_400_000).verdict === "WORKS ON THIS HISTORY");
  const fade = good.map((e, i) => (i >= 40 ? { ...e, excess: -0.3 + (i % 3) * 0.05, pct: -0.4 } : e));
  check("edge that disappears out of sample -> NO EDGE", scoreVolumeSignals("spike", 48, fade, 40 * 86_400_000).verdict === "NO EDGE SHOWN");
  const costly = good.map((e) => ({ ...e, pct: 0.1 }));
  check("edge smaller than costs -> NO EDGE", scoreVolumeSignals("spike", 48, costly, 40 * 86_400_000).verdict === "NO EDGE SHOWN");
  const rev = good.map((e) => ({ ...e, excess: -e.excess, pct: -0.6 }));
  check("reliably wrong -> WORKS REVERSED", scoreVolumeSignals("spike", 48, rev, 40 * 86_400_000).verdict === "WORKS REVERSED");
  check("few days -> COLLECTING", scoreVolumeSignals("spike", 48, good.slice(0, 20), 15 * 86_400_000).verdict === "COLLECTING");
}

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
