// services/crypto-flow/volume-signals.service.ts
// Reads the recorded volume signals (H1 / H4) and builds their live scorecard (pure rules: volume-signals.ts) plus the latest records.
import "server-only";
import { prisma } from "@/lib/prisma";
import { buildVolumeScorecard, TIMEFRAMES, type ScoredSignal, type SignalKind, type Timeframe, type VolumeScoreRow } from "./volume-signals";

const WINDOW_MS = 365 * 86_400_000;
const LATEST = 60;

export interface VolumeSignalRecord {
  symbol: string;
  tf: Timeframe;
  kind: SignalKind;
  dir: 1 | -1;
  barTime: string;
  price: number;
  relVolume: number;
  deltaShare: number;
  /** Returns at the timeframe's three horizons (labels in `horizons`). */
  rets: [number | null, number | null, number | null];
  horizons: readonly [string, string, string];
}

export interface VolumeSignalsResponse {
  rows: VolumeScoreRow[];
  latest: VolumeSignalRecord[];
  open: number;
  total: number;
  since: string | null;
}

const asTf = (v: string): Timeframe => (v === "4h" ? "4h" : "1h");

export async function getVolumeSignals(now: Date = new Date()): Promise<VolumeSignalsResponse> {
  const from = new Date(now.getTime() - WINDOW_MS);
  const [all, open] = await Promise.all([
    prisma.flowVolumeSignal.findMany({ where: { barTime: { gte: from } }, orderBy: { barTime: "desc" } }),
    prisma.flowVolumeSignal.count({ where: { status: "open" } }),
  ]);
  const events: ScoredSignal[] = [];
  for (const s of all) {
    const rets = [s.ret1Pct, s.ret2Pct, s.ret3Pct];
    for (const slot of [0, 1, 2] as const) {
      const pct = rets[slot];
      if (pct === null || !(s.xRangePct > 0)) continue;
      // live records carry no drift correction: excess = rX (the backtest report shows the drift-corrected numbers)
      events.push({ symbol: s.symbol, tf: asTf(s.timeframe), kind: s.kind as SignalKind, dir: s.dir >= 0 ? 1 : -1, t: s.barTime.getTime(), slot, pct, rX: pct / s.xRangePct, excess: pct / s.xRangePct });
    }
  }
  const first = all.length ? all[all.length - 1].barTime.getTime() : now.getTime();
  const splitT = first + ((now.getTime() - first) * 2) / 3;
  return {
    rows: buildVolumeScorecard(events, splitT),
    latest: all.slice(0, LATEST).map((s) => ({
      symbol: s.symbol,
      tf: asTf(s.timeframe),
      kind: s.kind as SignalKind,
      dir: s.dir >= 0 ? 1 : -1,
      barTime: s.barTime.toISOString(),
      price: s.price,
      relVolume: s.relVolume,
      deltaShare: s.deltaShare,
      rets: [s.ret1Pct, s.ret2Pct, s.ret3Pct],
      horizons: TIMEFRAMES[asTf(s.timeframe)].horizonLabels,
    })),
    open,
    total: all.length,
    since: all.length ? all[all.length - 1].barTime.toISOString() : null,
  };
}
