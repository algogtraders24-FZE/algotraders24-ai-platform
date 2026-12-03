// services/chart/chart-signal.service.ts
// Pro Chart signal record. record(): stores a generated trade plan once (a re-run of the same plan on the same candle is the same signal).
// resolveOpen(): follows unfinished signals on the candles that came after them and writes what happened (lib/chart-engine/signals/outcome.ts).
// Lazy: it runs when somebody opens the record, no scheduler. Everything is measured, before spread and commission; nothing is predicted.
import { prisma } from "@/lib/prisma";
import { marketData } from "@/services/market-data/shared-instance";
import { PROVIDER_INTERVAL } from "@/services/intelligence/hypothesis/hypothesis-outcome-evaluator.service";
import { normalizeCandles } from "@/lib/chart-engine/candle-normalizer";
import { isSignalTimeframe, type SignalTimeframe } from "@/types/signal";
import { isChartableSymbol } from "@/services/chart/chart-drawing.service";
import { Errors } from "@/services/backend/ErrorHandler";
import { dedupeKeyOf, parseRecordInput, judgedFrom, marketEntryIsCurrent, type RecordInput } from "@/lib/chart-engine/signals/record-input";
export { parseRecordInput, dedupeKeyOf };
export type { RecordInput };
import { isFinished, resolveOutcome, type SignalStatus } from "@/lib/chart-engine/signals/outcome";
import { summarize, type SignalSummary } from "@/lib/chart-engine/signals/stats";
import { LIVE_RECORD_WINDOW, liveRecordFor, type LiveRecord } from "@/lib/chart-engine/signals/live-record";

export const MAX_SIGNALS_PER_USER_PER_DAY = 100;
const MAX_ROWS_PER_RESOLVE = 60;
const CANDLES_PER_FETCH = 400;

export interface SignalView {
  id: string;
  symbol: string;
  timeframe: string;
  dir: string;
  entryType: string;
  entry: number;
  stop: number;
  target: number;
  rr: number;
  score: number;
  scoreMax: number;
  status: SignalStatus;
  resultR: number | null;
  createdAt: string;
  closedAt: string | null;
}

type Row = Awaited<ReturnType<typeof prisma.chartSignal.findFirstOrThrow>>;
const view = (r: Row): SignalView => ({
  id: r.id, symbol: r.symbol, timeframe: r.timeframe, dir: r.dir, entryType: r.entryType, entry: r.entry, stop: r.stop, target: r.target, rr: r.rr,
  score: r.score, scoreMax: r.scoreMax, status: r.status as SignalStatus, resultR: r.resultR, createdAt: r.createdAt.toISOString(), closedAt: r.closedAt ? r.closedAt.toISOString() : null,
});

/** A target closer than the stop can be hit almost every time: such plans are not part of the shared record. */
const LIVE_RECORD_MIN_RR = 1;

/** One plan on one candle counts once, however many users saved it. */
function onePerSetup<T extends { symbol: string; timeframe: string; dir: string; signalTime: Date }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = `${r.symbol}|${r.timeframe}|${r.dir}|${r.signalTime.getTime()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

let liveRowsCache: { at: number; rows: { score: number; scoreMax: number; status: string }[] } | null = null;

export class ChartSignalService {
  /** Stores the plan (idempotent per user + plan + candle). Returns whether a NEW signal was recorded. */
  async record(userId: string, input: RecordInput): Promise<{ recorded: boolean }> {
    if (!(await isChartableSymbol(input.symbol))) throw Errors.validation("Unknown symbol", { symbol: input.symbol });
    const since = new Date(Date.now() - 86_400_000);
    const today = await prisma.chartSignal.count({ where: { userId, createdAt: { gte: since } } });
    const dedupeKey = dedupeKeyOf(input);
    const exists = await prisma.chartSignal.findUnique({ where: { userId_dedupeKey: { userId, dedupeKey } }, select: { id: true } });
    if (exists) return { recorded: false };
    if (today >= MAX_SIGNALS_PER_USER_PER_DAY) throw Errors.validation("Daily signal record limit reached.");
    // A market plan is "filled" at its entry, so the entry must be the price now: otherwise a plan already in profit could be
    // recorded. Unknown current price = not recorded (nothing is guessed).
    if (input.entryType === "market" && !(await this.entryIsCurrent(input))) return { recorded: false };
    try {
      await prisma.chartSignal.create({
        data: {
        userId, symbol: input.symbol, timeframe: input.timeframe, dir: input.dir, entryType: input.entryType, entry: input.entry, stop: input.stop, target: input.target, rr: input.rr,
        score: input.score, scoreMax: input.scoreMax, confluences: input.confluences, source: input.source ?? null, signalTime: new Date(input.signalTime), lastClose: input.lastClose, dedupeKey,
        },
      });
    } catch (e) {
      // two identical requests at once (double Analyze, two tabs): the unique key stopped the second one, which is the same signal
      if ((e as { code?: string })?.code === "P2002") return { recorded: false };
      throw e;
    }
    return { recorded: true };
  }

  /** Is a market plan's entry within half its risk of the latest candle's close? */
  async entryIsCurrent(input: RecordInput): Promise<boolean> {
    if (!isSignalTimeframe(input.timeframe)) return false;
    try {
      await isChartableSymbol(input.symbol); // registers an Exness-only instrument on a fresh server instance
      const res = await marketData.getTimeSeriesWithProvenance({ symbol: input.symbol, interval: PROVIDER_INTERVAL[input.timeframe], outputSize: 5 });
      return marketEntryIsCurrent(input, normalizeCandles(res.candles).candles);
    } catch {
      return false;
    }
  }

  /** Follows unfinished signals on the candles after them. One candle fetch per symbol + timeframe. Returns how many rows changed. */
  async resolveOpen(where: { userId?: string }): Promise<number> {
    const rows = await prisma.chartSignal.findMany({ where: { ...where, status: { in: ["open", "live"] } }, orderBy: { createdAt: "desc" }, take: MAX_ROWS_PER_RESOLVE });
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const k = `${r.symbol}|${r.timeframe}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    let changed = 0;
    for (const [key, list] of groups) {
      const [symbol, timeframe] = key.split("|") as [string, SignalTimeframe];
      if (!isSignalTimeframe(timeframe)) continue;
      let candles: { time: number; high: number; low: number; close: number }[];
      try {
        // an instrument the static catalog does not know (indices, oil, BTCUSDT) must be registered first, otherwise no provider serves it and the signal is never followed
        await isChartableSymbol(symbol);
        const res = await marketData.getTimeSeriesWithProvenance({ symbol, interval: PROVIDER_INTERVAL[timeframe], outputSize: CANDLES_PER_FETCH });
        candles = normalizeCandles(res.candles).candles;
      } catch {
        continue; // data unavailable right now: the signals simply stay unresolved, nothing is guessed
      }
      for (const r of list) {
        // the fetched window must reach back to the signal candle: a signal older than the window cannot be followed from its start, and judging it from the
        // window's first candle would skip what happened in between. It is left unresolved rather than measured wrongly.
        if (candles.length === 0 || candles[0].time > r.signalTime.getTime()) continue;
        // judged only on candles that open after the plan was RECORDED: the client's signalTime cannot reach back into candles whose
        // outcome was already known
        const from = judgedFrom(r.signalTime, r.createdAt);
        const o = resolveOutcome({ dir: r.dir as "long" | "short", entryType: r.entryType as "market" | "limit", entry: r.entry, stop: r.stop, target: r.target, rr: r.rr, signalTime: from }, candles);
        const same = o.status === r.status && (o.resolvedThrough ?? null) === (r.resolvedThrough ? r.resolvedThrough.getTime() : null);
        if (same) continue;
        await prisma.chartSignal.update({
          where: { id: r.id },
          data: { status: o.status, filledAt: o.filledAt ? new Date(o.filledAt) : null, closedAt: o.closedAt ? new Date(o.closedAt) : null, resultR: o.resultR, resolvedThrough: o.resolvedThrough ? new Date(o.resolvedThrough) : null },
        });
        if (isFinished(o.status) || o.status !== r.status) changed++;
      }
    }
    return changed;
  }

  async mine(userId: string, limit = 30): Promise<{ signals: SignalView[]; summary: SignalSummary }> {
    await this.resolveOpen({ userId });
    const [recent, all] = await Promise.all([
      prisma.chartSignal.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: Math.min(100, Math.max(1, limit)) }),
      prisma.chartSignal.findMany({ where: { userId }, select: { status: true, resultR: true, rr: true } }),
    ]);
    return { signals: recent.map(view), summary: summarize(all.map((r) => ({ status: r.status as SignalStatus, resultR: r.resultR, rr: r.rr }))) };
  }

  /**
   * What setups at a score have really done: the latest resolved signals of ALL users (target or stop reached on the candles that followed), grouped by the 0-100
   * score. Cached for a minute (one query serves every chart).
   */
  async liveRecord(score: number): Promise<LiveRecord> {
    const now = Date.now();
    if (!liveRowsCache || now - liveRowsCache.at > 60_000) {
      const rows = await prisma.chartSignal.findMany({
        where: { status: { in: ["target", "stop"] }, rr: { gte: LIVE_RECORD_MIN_RR } },
        orderBy: { closedAt: "desc" },
        take: LIVE_RECORD_WINDOW * 3, // bounded read; duplicates are removed below
        select: { score: true, scoreMax: true, status: true, symbol: true, timeframe: true, dir: true, signalTime: true },
      });
      liveRowsCache = { at: now, rows: onePerSetup(rows).slice(0, LIVE_RECORD_WINDOW) };
    }
    return liveRecordFor(liveRowsCache.rows, score);
  }

  /** Cron: follows the open signals of every user (a batch at a time) so the live record keeps growing without anybody opening the page. */
  async resolveAllOpen(maxBatches = 5): Promise<number> {
    let changed = 0;
    for (let i = 0; i < maxBatches; i++) {
      const c = await this.resolveOpen({});
      changed += c;
      if (c === 0) break;
    }
    liveRowsCache = null;
    return changed;
  }

  /** Platform-wide scoreboard for the admin page. */
  async platform(): Promise<{ summary: SignalSummary; bySymbol: { symbol: string; summary: SignalSummary }[]; recent: SignalView[]; users: number }> {
    await this.resolveOpen({});
    const [all, recent, users] = await Promise.all([
      prisma.chartSignal.findMany({ select: { symbol: true, status: true, resultR: true, rr: true } }),
      prisma.chartSignal.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
      prisma.chartSignal.findMany({ distinct: ["userId"], select: { userId: true } }),
    ]);
    const rows = all.map((r) => ({ symbol: r.symbol, status: r.status as SignalStatus, resultR: r.resultR, rr: r.rr }));
    const symbols = [...new Set(rows.map((r) => r.symbol))];
    return {
      summary: summarize(rows),
      bySymbol: symbols.map((symbol) => ({ symbol, summary: summarize(rows.filter((r) => r.symbol === symbol)) })).sort((a, b) => b.summary.total - a.summary.total),
      recent: recent.map(view),
      users: users.length,
    };
  }
}

export const chartSignalService = new ChartSignalService();
