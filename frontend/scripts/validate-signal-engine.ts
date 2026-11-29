// scripts/validate-signal-engine.ts
// Checks of the signal engine's pure parts: rule triggers, no look-ahead, stop/target geometry, outcome follow-up and the board maths.
// Run: npx tsx scripts/validate-signal-engine.ts
import type { Bar } from "../services/swing-lab/compute";
import { COST_R, RR, STOP_ATR, TARGET_ATR, emaSeries, generateSignals, rsi2Last } from "../services/signal-engine/engine";
import { buildSignalBoard, type StoredSignal } from "../services/signal-engine/board";
import { resolveOutcome } from "../lib/chart-engine/signals/outcome";

let failures = 0;
function check(name: string, ok: boolean, extra = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failures += 1;
}
const H = 3_600_000;
const bar = (t: number, o: number, h: number, l: number, c: number): Bar => ({ t, open: o, high: h, low: l, close: c });

// uptrend series (all trends up) with a tunable last bars
function up(n: number, step: number, base = 100, range = 0.4): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const c = base + i * step;
    return bar(i * H, c - step / 2, c + range, c - range, c);
  });
}
const d1 = up(80, 1);
const h4 = up(80, 0.5);
const flat = (n: number) => Array.from({ length: n }, (_, i) => bar(i * H, 100, 100.5, 99.5, 100));

// context: mixed daily trend gives nothing
check("no signal when the daily trend is mixed", generateSignals(up(120, 0.1), h4, flat(80)).length === 0);
check("no signal when daily and 4H disagree", generateSignals(up(120, 0.1), h4, Array.from({ length: 80 }, (_, i) => bar(i * H, 200 - i, 200.4 - i, 199.6 - i, 200 - i))).length === 0);
check("no signal with too little H1 history", generateSignals(up(40, 0.1), h4, d1).length === 0);

// R2 breakout: a steady uptrend closes above the previous 20-bar high on its last bar
const h1b = up(119, 0.1);
h1b.push(bar(119 * H, 111.8, 114, 111.7, 113.8)); // closes well above the previous 20-bar high
const sigB = generateSignals(h1b, h4, d1);
const b = sigB.find((s) => s.rule === "R2_BREAKOUT");
check("R2 breakout fires on a new 20-bar high in an aligned uptrend", !!b && b.dir === "long");
if (b) {
  const risk = b.entry - b.stop;
  check("geometry: stop below, target above, 1.5 ATR / 3 ATR / 2R", risk > 0 && Math.abs((b.target - b.entry) / risk - RR) < 1e-9 && Math.abs((b.target - b.entry) / b.atr - TARGET_ATR) < 1e-9 && Math.abs(risk / b.atr - STOP_ATR) < 1e-9);
  check("entry is the last closed H1 close, signalTime is its open", b.entry === h1b[h1b.length - 1].close && b.signalTime === h1b[h1b.length - 1].t);
}
// no look-ahead: dropping the last bar changes the signal time, never uses a later bar
const sigPrev = generateSignals(h1b.slice(0, -1), h4, d1);
check("no look-ahead: signal time follows the last bar given", sigPrev.every((s) => s.signalTime === h1b[h1b.length - 2].t));

// short mirror
const d1d = Array.from({ length: 80 }, (_, i) => bar(i * H, 300 - i + 0.5, 300 - i + 0.4, 300 - i - 0.4, 300 - i));
const h4d = Array.from({ length: 80 }, (_, i) => bar(i * H, 300 - i * 0.5, 300.4 - i * 0.5, 299.6 - i * 0.5, 300 - i * 0.5));
const h1d = Array.from({ length: 119 }, (_, i) => bar(i * H, 300 - i * 0.1, 300.3 - i * 0.1, 299.7 - i * 0.1, 300 - i * 0.1));
h1d.push(bar(119 * H, 288.2, 288.3, 286, 286.2)); // closes well below the previous 20-bar low
const s = generateSignals(h1d, h4d, d1d).find((x) => x.rule === "R2_BREAKOUT");
check("R2 breakout fires short in an aligned downtrend with stop above and target below", !!s && s.dir === "short" && s.stop > s.entry && s.target < s.entry);

// R1 pullback: uptrend, one dip bar under EMA20 then a close back above it
const pb = up(118, 0.1);
pb.push(bar(118 * H, 111, 111, 108, 109)); // sharp dip below the average
pb.push(bar(119 * H, 109, 113, 108.8, 112.5)); // back above
const r1 = generateSignals(pb, h4, d1).find((x) => x.rule === "R1_PULLBACK");
check("R1 pullback fires when the close returns above EMA20", !!r1 && r1.dir === "long");

// R4 dip: RSI(2) stretched low inside the aligned uptrend
const dip = up(116, 0.1);
for (let i = 0; i < 4; i++) dip.push(bar((116 + i) * H, 111, 111, 108 - i, 109 - i));
check("RSI(2) of a falling tail is below 10", (rsi2Last(dip.map((x) => x.close)) ?? 100) < 10);
check("R4 dip fires in an aligned uptrend", generateSignals(dip, h4, d1).some((x) => x.rule === "R4_DIP"));
check("rsi2 of a flat series is null, not NaN", rsi2Last([1, 1, 1, 1, 1, 1]) === null);
check("EMA of a constant series is the constant", emaSeries([5, 5, 5, 5], 20).every((v) => v === 5));

// outcome follow-up (market entry; shared with the Pro Chart record)
const sig = { dir: "long" as const, entryType: "market" as const, entry: 100, stop: 98, target: 104, rr: 2, signalTime: 1000 };
const candle = (time: number, high: number, low: number, close: number) => ({ time, high, low, close });
check("outcome: target first gives +rr", resolveOutcome(sig, [candle(2000, 101, 99.5, 100.5), candle(3000, 104.2, 100, 104)]).resultR === 2);
check("outcome: stop first gives -1", resolveOutcome(sig, [candle(2000, 101, 97.5, 98)]).resultR === -1);
check("outcome: stop and target in one bar counts the stop", resolveOutcome(sig, [candle(2000, 104.5, 97.5, 100)]).resultR === -1);
check("outcome: only candles after the signal are used", resolveOutcome(sig, [candle(500, 110, 90, 100)]).status === "open");
check("outcome: still running with no touch", resolveOutcome(sig, [candle(2000, 101, 99, 100)]).status === "live");

// board
const T0 = new Date("2026-12-01T10:00:00Z");
const row = (id: string, rule: string, status: string, r: number | null, mins = 0): StoredSignal => ({ id, symbol: "EURUSD", rule, dir: "long", signalTime: new Date(T0.getTime() + mins * 60000), entry: 1, stop: 0.9, target: 1.2, status, resultR: r });
const bd = buildSignalBoard([row("a", "R1_PULLBACK", "target", 2), row("b", "R1_PULLBACK", "stop", -1, 5), row("c", "R1_PULLBACK", "live", null, 10), row("d", "R2_BREAKOUT", "void", null, 20)]);
const r1row = bd.rules.find((x) => x.rule === "R1_PULLBACK")!;
check("board: cost allowance is subtracted from each finished trade", r1row.n === 2 && Math.abs((r1row.meanR ?? 0) - ((2 - COST_R + (-1 - COST_R)) / 2)) < 1e-9);
check("board: running count and target share", r1row.running === 1 && r1row.targetPct === 50);
check("board: fewer than 30 finished is COLLECTING (no claim)", r1row.verdict === "COLLECTING");
check("board: void signals are not counted anywhere", bd.recorded === 3 && bd.recent.every((x) => x.status !== "void"));
check("board: recent list is newest first and empty rules stay COLLECTING", bd.recent[0].id === "c" && bd.rules.find((x) => x.rule === "R3_METER_FLIP")!.verdict === "COLLECTING");
check("board: empty input gives a board with no since date", buildSignalBoard([]).since === null);

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
