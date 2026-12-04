// services/crypto-flow/volume-tracker.ts
// The timer side of the Crypto Flow volume signals (H1 and H4), called from the existing 5-minute sweep (app/api/live-sync/v1/sweep):
//  1. per instrument and timeframe, fetch the last 300 closed bars, detect signals on the newest bars (rules: volume-signals.ts)
//     and record them (one row per symbol, timeframe, kind and bar; the cooldown continues from the last recorded signal);
//  2. fill in the three horizon outcomes of open signals from the same bars; a signal is done once all three are known.
// Only does work in the first 15 minutes after an hour closes (a new H1 bar can only appear then), so most sweeps cost nothing.
// Best effort: nothing here throws to the sweep; a Binance or database failure (or a missing table) just skips the step.
import "server-only";
import { prisma } from "@/lib/prisma";
import { CRYPTO_FLOW_INSTRUMENTS } from "@/types/crypto-flow";
import { fetchBinanceKlines } from "./binance.provider";
import { parseZoneBars } from "./zones";
import { TIMEFRAME_LIST, TIMEFRAMES, detectVolumeSignals, forwardPct, type SignalKind, type Timeframe } from "./volume-signals";

const FETCH_BARS = 300;
/** Newest bars checked for new signals on each run (covers missed sweeps). */
const RECHECK_BARS = 3;
const RUN_WINDOW_MS = 15 * 60_000;

export interface VolumeTrackerResult {
  recorded: number;
  evaluated: number;
}

export async function runVolumeSignalTracker(now: Date = new Date()): Promise<VolumeTrackerResult> {
  const out: VolumeTrackerResult = { recorded: 0, evaluated: 0 };
  const nowMs = now.getTime();
  if (nowMs % 3_600_000 > RUN_WINDOW_MS) return out;
  let recent: Array<{ symbol: string; timeframe: string; kind: string; barTime: Date }> = [];
  let open: Array<{ id: string; symbol: string; timeframe: string; dir: number; barTime: Date; price: number; ret1Pct: number | null; ret2Pct: number | null; ret3Pct: number | null }> = [];
  try {
    [recent, open] = await Promise.all([
      prisma.flowVolumeSignal.findMany({
        where: { barTime: { gte: new Date(nowMs - 3 * 86_400_000) } },
        select: { symbol: true, timeframe: true, kind: true, barTime: true },
      }),
      prisma.flowVolumeSignal.findMany({
        where: { status: "open" },
        select: { id: true, symbol: true, timeframe: true, dir: true, barTime: true, price: true, ret1Pct: true, ret2Pct: true, ret3Pct: true },
        orderBy: { barTime: "asc" },
        take: 3000,
      }),
    ]);
  } catch {
    return out; // table missing or database down
  }

  const jobs: Array<{ symbol: string; market: "spot" | "perp"; tf: Timeframe }> = [];
  for (const inst of CRYPTO_FLOW_INSTRUMENTS) for (const tf of TIMEFRAME_LIST) jobs.push({ symbol: inst.symbol, market: inst.market, tf });

  await Promise.allSettled(
    jobs.map(async ({ symbol, market, tf }) => {
      const cfg = TIMEFRAMES[tf];
      const rows = await fetchBinanceKlines(symbol, market, fetch, cfg.interval, FETCH_BARS + 1);
      const bars = parseZoneBars(rows, nowMs);
      if (bars.length <= cfg.base) return;

      // 1. new signals on the newest bars
      const lastKept: Partial<Record<SignalKind, number>> = {};
      for (const r of recent) {
        if (r.symbol !== symbol || r.timeframe !== tf) continue;
        const k = r.kind as SignalKind;
        const t = r.barTime.getTime();
        if (lastKept[k] === undefined || t > lastKept[k]!) lastKept[k] = t;
      }
      const from = Math.max(cfg.base, bars.length - RECHECK_BARS);
      const sigs = detectVolumeSignals(symbol, cfg, bars, from, lastKept).filter((s) => lastKept[s.kind] === undefined || s.t > lastKept[s.kind]!);
      if (sigs.length > 0) {
        const res = await prisma.flowVolumeSignal.createMany({
          data: sigs.map((s) => ({
            symbol,
            timeframe: tf,
            kind: s.kind,
            dir: s.dir,
            barTime: new Date(s.t),
            price: s.price,
            relVolume: s.rv,
            deltaShare: s.deltaShare,
            xRangePct: s.xRangePct,
          })),
          skipDuplicates: true,
        });
        out.recorded += res.count;
      }

      // 2. outcomes of open signals
      const index = new Map<number, number>();
      bars.forEach((b, i) => index.set(b.t, i));
      for (const o of open) {
        if (o.symbol !== symbol || o.timeframe !== tf) continue;
        const i = index.get(o.barTime.getTime());
        const dir = o.dir >= 0 ? 1 : -1;
        if (i === undefined) {
          // older than the fetched window: close with what is known
          if (o.barTime.getTime() < bars[0].t) await prisma.flowVolumeSignal.update({ where: { id: o.id }, data: { status: "done", evaluatedAt: now } }).catch(() => undefined);
          continue;
        }
        const after = bars.slice(i + 1);
        const r1 = o.ret1Pct ?? forwardPct(dir, o.price, after, cfg.horizons[0]);
        const r2 = o.ret2Pct ?? forwardPct(dir, o.price, after, cfg.horizons[1]);
        const r3 = o.ret3Pct ?? forwardPct(dir, o.price, after, cfg.horizons[2]);
        if (r1 === o.ret1Pct && r2 === o.ret2Pct && r3 === o.ret3Pct) continue;
        const done = r1 !== null && r2 !== null && r3 !== null;
        await prisma.flowVolumeSignal
          .update({ where: { id: o.id }, data: { ret1Pct: r1, ret2Pct: r2, ret3Pct: r3, ...(done ? { status: "done", evaluatedAt: now } : {}) } })
          .then(() => {
            if (done) out.evaluated += 1;
          })
          .catch(() => undefined);
      }
    }),
  );
  return out;
}
