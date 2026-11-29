// services/signal-engine/tracker.ts
// The timer side of the signal engine, called from the existing 5-minute sweep (app/api/live-sync/v1/sweep):
//  1. scan: each Swing Lab market once per UTC hour (a few markets per run, so the sweep stays light): read the closed H1 / H4 / D1 bars, run the fixed
//     rules (engine.ts) and record every new signal. One running signal per market and rule; a duplicate bar is ignored by the unique index.
//  2. resolve: follow running signals on the H1 candles that came after them (outcome rules shared with the Pro Chart signal record).
// Best effort: every step is isolated, nothing throws to the sweep, and a data or database failure just skips the step.
import "server-only";
import { prisma } from "@/lib/prisma";
import { resolveOutcome } from "@/lib/chart-engine/signals/outcome";
import { SWING_INSTRUMENTS } from "@/types/swing-lab";
import { fetchClosedBars } from "@/services/swing-lab/swing-lab.service";
import { generateSignals } from "./engine";

const SCAN_PER_RUN = 4;
const H1_BARS = 150;
const H4_BARS = 122;
const D1_BARS = 262;
const HOUR_MS = 3_600_000;
/** The last closed H1 bar must have closed this recently for the market to count as open. */
const FRESH_MS = 2 * HOUR_MS;
/** A running signal that cannot be followed (bars missing) for this long is voided, so it never blocks its market and rule. */
const VOID_AFTER_MS = 20 * 86_400_000;

export interface SignalTrackerResult {
  scanned: number;
  recorded: number;
  resolved: number;
}

async function scan(now: Date): Promise<{ scanned: number; recorded: number }> {
  const hourKey = now.toISOString().slice(0, 13);
  const done = new Set((await prisma.signalEngineScan.findMany({ where: { hourKey }, select: { symbol: true } })).map((r) => r.symbol));
  const pending = SWING_INSTRUMENTS.filter((i) => !done.has(i.symbol)).slice(0, SCAN_PER_RUN);
  let recorded = 0;
  for (const inst of pending) {
    const symbol = inst.symbol;
    try {
      const [h1, h4, d1] = await Promise.all([
        fetchClosedBars(symbol, "1h", H1_BARS, now.getTime()),
        fetchClosedBars(symbol, "4h", H4_BARS, now.getTime()),
        fetchClosedBars(symbol, "1d", D1_BARS, now.getTime()),
      ]);
      const lastBar = h1[h1.length - 1];
      if (lastBar && now.getTime() - (lastBar.t + HOUR_MS) <= FRESH_MS) {
        const running = new Set((await prisma.signalEngineSignal.findMany({ where: { symbol, status: { in: ["open", "live"] } }, select: { rule: true } })).map((r) => r.rule));
        for (const s of generateSignals(h1, h4, d1)) {
          if (running.has(s.rule)) continue;
          try {
            await prisma.signalEngineSignal.create({ data: { symbol, rule: s.rule, dir: s.dir, signalTime: new Date(s.signalTime), entry: s.entry, stop: s.stop, target: s.target, rr: s.rr, atr: s.atr } });
            recorded += 1;
          } catch {
            /* the same signal bar was already stored by a concurrent run */
          }
        }
      }
      await prisma.signalEngineScan.upsert({ where: { symbol }, create: { symbol, hourKey }, update: { hourKey } });
    } catch {
      /* data feed or database problem: this market is tried again on the next sweep of the same hour */
    }
  }
  return { scanned: pending.length, recorded };
}

async function resolveRunning(now: Date): Promise<number> {
  const running = await prisma.signalEngineSignal.findMany({ where: { status: { in: ["open", "live"] } }, orderBy: { signalTime: "asc" }, take: 200 });
  if (running.length === 0) return 0;
  const bySymbol = new Map<string, typeof running>();
  for (const r of running) bySymbol.set(r.symbol, [...(bySymbol.get(r.symbol) ?? []), r]);
  let n = 0;
  for (const [symbol, list] of bySymbol) {
    let bars;
    try {
      bars = await fetchClosedBars(symbol, "1h", H1_BARS, now.getTime());
    } catch {
      continue;
    }
    const candles = bars.map((b) => ({ time: b.t, high: b.high, low: b.low, close: b.close }));
    for (const r of list) {
      const t0 = r.signalTime.getTime();
      const covered = candles.length > 0 && candles[0].time <= t0 + HOUR_MS;
      if (!covered) {
        if (now.getTime() - t0 > VOID_AFTER_MS) await prisma.signalEngineSignal.update({ where: { id: r.id }, data: { status: "void" } }).catch(() => undefined);
        continue;
      }
      const o = resolveOutcome({ dir: r.dir === "short" ? "short" : "long", entryType: "market", entry: r.entry, stop: r.stop, target: r.target, rr: r.rr, signalTime: t0 }, candles);
      if (o.status === r.status && o.resolvedThrough === (r.resolvedThrough ? r.resolvedThrough.getTime() : null)) continue;
      await prisma.signalEngineSignal
        .update({
          where: { id: r.id },
          data: { status: o.status, filledAt: o.filledAt ? new Date(o.filledAt) : null, closedAt: o.closedAt ? new Date(o.closedAt) : null, resultR: o.resultR, resolvedThrough: o.resolvedThrough ? new Date(o.resolvedThrough) : null },
        })
        .then(() => {
          if (o.status !== "open" && o.status !== "live") n += 1;
        })
        .catch(() => undefined);
    }
  }
  return n;
}

export async function runSignalTracker(now: Date = new Date()): Promise<SignalTrackerResult> {
  const out: SignalTrackerResult = { scanned: 0, recorded: 0, resolved: 0 };
  try {
    const s = await scan(now);
    out.scanned = s.scanned;
    out.recorded = s.recorded;
  } catch {
    /* skip the step */
  }
  try {
    out.resolved = await resolveRunning(now);
  } catch {
    /* skip the step */
  }
  return out;
}
