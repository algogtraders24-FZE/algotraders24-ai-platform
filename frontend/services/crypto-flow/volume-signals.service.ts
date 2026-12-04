// services/crypto-flow/volume-signals.service.ts
// Reads the recorded volume signals and builds their live scorecard (pure rules: volume-signals.ts) plus the latest records.
import "server-only";
import { prisma } from "@/lib/prisma";
import { buildVolumeScorecard, HORIZONS, type Horizon, type ScoredSignal, type SignalKind, type VolumeScoreRow } from "./volume-signals";

const WINDOW_MS = 90 * 86_400_000;
const LATEST = 60;

export interface VolumeSignalRecord {
  symbol: string;
  kind: SignalKind;
  dir: 1 | -1;
  barTime: string;
  price: number;
  relVolume: number;
  deltaShare: number;
  ret1hPct: number | null;
  ret4hPct: number | null;
  ret24hPct: number | null;
}

export interface VolumeSignalsResponse {
  rows: VolumeScoreRow[];
  latest: VolumeSignalRecord[];
  open: number;
  total: number;
  since: string | null;
}

export async function getVolumeSignals(now: Date = new Date()): Promise<VolumeSignalsResponse> {
  const from = new Date(now.getTime() - WINDOW_MS);
  const [all, open] = await Promise.all([
    prisma.flowVolumeSignal.findMany({ where: { barTime: { gte: from } }, orderBy: { barTime: "desc" } }),
    prisma.flowVolumeSignal.count({ where: { status: "open" } }),
  ]);
  const events: ScoredSignal[] = [];
  for (const s of all) {
    const rets: Record<Horizon, number | null> = { 12: s.ret1hPct, 48: s.ret4hPct, 288: s.ret24hPct };
    for (const h of HORIZONS) {
      const pct = rets[h];
      if (pct === null || !(s.xRangePct > 0)) continue;
      // live records carry no drift correction: excess = rX (the backtest report shows the drift-corrected numbers)
      events.push({ symbol: s.symbol, kind: s.kind as SignalKind, dir: s.dir >= 0 ? 1 : -1, t: s.barTime.getTime(), h, pct, rX: pct / s.xRangePct, excess: pct / s.xRangePct });
    }
  }
  const first = all.length ? all[all.length - 1].barTime.getTime() : now.getTime();
  const splitT = first + ((now.getTime() - first) * 2) / 3;
  return {
    rows: buildVolumeScorecard(events, splitT),
    latest: all.slice(0, LATEST).map((s) => ({
      symbol: s.symbol,
      kind: s.kind as SignalKind,
      dir: s.dir >= 0 ? 1 : -1,
      barTime: s.barTime.toISOString(),
      price: s.price,
      relVolume: s.relVolume,
      deltaShare: s.deltaShare,
      ret1hPct: s.ret1hPct,
      ret4hPct: s.ret4hPct,
      ret24hPct: s.ret24hPct,
    })),
    open,
    total: all.length,
    since: all.length ? all[all.length - 1].barTime.toISOString() : null,
  };
}
