// services/crypto-flow/volume-tracker.ts
// The timer side of the Crypto Flow volume signals, called from the existing 5-minute sweep (app/api/live-sync/v1/sweep):
//  1. per instrument, fetch the last 1000 closed 5-minute bars (about 83 h), detect signals on the newest bars (rules: volume-signals.ts)
//     and record them (one row per symbol, kind and bar; the cooldown continues from the last recorded signal);
//  2. fill in the 1 h / 4 h / 24 h outcome of open signals from the same bars; a signal is done once all three are known.
// Best effort: nothing here throws to the sweep; a Binance or database failure (or a missing table) just skips the step.
import "server-only";
import { prisma } from "@/lib/prisma";
import { CRYPTO_FLOW_INSTRUMENTS } from "@/types/crypto-flow";
import { fetchBinanceKlines } from "./binance.provider";
import { parseZoneBars, type ZoneBar } from "./zones";
import { BASE_BARS, COOLDOWN_BARS, detectVolumeSignals, forwardPct, type SignalKind } from "./volume-signals";

const BAR_MS = 5 * 60_000;
/** Newest bars checked for new signals on each run (covers a few missed sweeps). */
const RECHECK_BARS = 6;
/** An open signal whose bars are no longer in the fetched window is closed with what is known. */
const MAX_OPEN_AGE_MS = 80 * 3_600_000;

export interface VolumeTrackerResult {
  recorded: number;
  evaluated: number;
}

export async function runVolumeSignalTracker(now: Date = new Date()): Promise<VolumeTrackerResult> {
  const out: VolumeTrackerResult = { recorded: 0, evaluated: 0 };
  const nowMs = now.getTime();
  let recent: Array<{ symbol: string; kind: string; barTime: Date }> = [];
  let open: Array<{ id: string; symbol: string; dir: number; barTime: Date; price: number; ret1hPct: number | null; ret4hPct: number | null; ret24hPct: number | null }> = [];
  try {
    [recent, open] = await Promise.all([
      prisma.flowVolumeSignal.findMany({
        where: { barTime: { gte: new Date(nowMs - (COOLDOWN_BARS + RECHECK_BARS + 2) * BAR_MS) } },
        select: { symbol: true, kind: true, barTime: true },
      }),
      prisma.flowVolumeSignal.findMany({
        where: { status: "open" },
        select: { id: true, symbol: true, dir: true, barTime: true, price: true, ret1hPct: true, ret4hPct: true, ret24hPct: true },
        orderBy: { barTime: "asc" },
        take: 2000,
      }),
    ]);
  } catch {
    return out; // table missing or database down
  }

  await Promise.allSettled(
    CRYPTO_FLOW_INSTRUMENTS.map(async (inst) => {
      const rows = await fetchBinanceKlines(inst.symbol, inst.market, fetch, "5m", 1000);
      const bars: ZoneBar[] = parseZoneBars(rows, nowMs);
      if (bars.length <= BASE_BARS) return;

      // 1. new signals on the newest bars
      const lastKept: Partial<Record<SignalKind, number>> = {};
      for (const r of recent) {
        if (r.symbol !== inst.symbol) continue;
        const k = r.kind as SignalKind;
        const t = r.barTime.getTime();
        if (lastKept[k] === undefined || t > lastKept[k]!) lastKept[k] = t;
      }
      const from = Math.max(BASE_BARS, bars.length - RECHECK_BARS);
      // a signal at or before the last recorded one of its kind is already in the table: the cooldown skips it too
      const sigs = detectVolumeSignals(inst.symbol, bars, from, lastKept).filter((s) => lastKept[s.kind] === undefined || s.t > lastKept[s.kind]!);
      if (sigs.length > 0) {
        const res = await prisma.flowVolumeSignal.createMany({
          data: sigs.map((s) => ({
            symbol: s.symbol,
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
        if (o.symbol !== inst.symbol) continue;
        const i = index.get(o.barTime.getTime());
        const dir = o.dir >= 0 ? 1 : -1;
        if (i === undefined) {
          if (nowMs - o.barTime.getTime() > MAX_OPEN_AGE_MS) {
            await prisma.flowVolumeSignal.update({ where: { id: o.id }, data: { status: "done", evaluatedAt: now } }).catch(() => undefined);
          }
          continue;
        }
        const after = bars.slice(i + 1);
        const r1 = o.ret1hPct ?? forwardPct(dir, o.price, after, 12);
        const r4 = o.ret4hPct ?? forwardPct(dir, o.price, after, 48);
        const r24 = o.ret24hPct ?? forwardPct(dir, o.price, after, 288);
        if (r1 === o.ret1hPct && r4 === o.ret4hPct && r24 === o.ret24hPct) continue;
        const done = r1 !== null && r4 !== null && r24 !== null;
        await prisma.flowVolumeSignal
          .update({ where: { id: o.id }, data: { ret1hPct: r1, ret4hPct: r4, ret24hPct: r24, ...(done ? { status: "done", evaluatedAt: now } : {}) } })
          .then(() => {
            if (done) out.evaluated += 1;
          })
          .catch(() => undefined);
      }
    }),
  );
  return out;
}
