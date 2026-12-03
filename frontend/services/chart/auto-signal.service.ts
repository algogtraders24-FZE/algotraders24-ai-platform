// services/chart/auto-signal.service.ts
// Admin auto signals: on every closed H1 candle the Pro Chart's own plan engine runs for the chosen symbols; a new setup is recorded in the
// signal record (so it is followed like any other) and sent to the admin's linked Telegram. Nothing is traded. Setting: latest RequestLog row
// whose type starts with "auto_signals|" (no new table); its userId is the admin who receives the signals.
import { prisma } from "@/lib/prisma";
import { marketData } from "@/services/market-data/shared-instance";
import { PROVIDER_INTERVAL } from "@/services/intelligence/hypothesis/hypothesis-outcome-evaluator.service";
import { normalizeCandles } from "@/lib/chart-engine/candle-normalizer";
import { planAt } from "@/lib/chart-engine/annotations/plan";
import { chartSignalService } from "@/services/chart/chart-signal.service";
import { isChartableSymbol } from "@/services/chart/chart-drawing.service";
import { sendTelegramToUser } from "@/services/telegram/deliver";
import { telegramConfig } from "@/services/telegram/config";
import { prismaTelegramStore } from "@/services/telegram/store";
import { AUTO_CONFIG_PREFIX, AUTO_SOURCE_TAG, AUTO_STALE_MS, AUTO_BAR_MS, AUTO_TIMEFRAME, autoMessage, closedCandles, decodeConfig, encodeConfig, isNewSetup, type AutoConfig } from "@/lib/chart-engine/signals/auto";

/** The Pro Chart loads this many candles, so the engine sees the same history as pressing Analyze. */
const CANDLES = 2000;
/** The run stops starting new symbols after this long, so the function is never cut off in the middle of one. */
const RUN_BUDGET_MS = 90_000;

export interface AutoRunRow {
  symbol: string;
  result: "sent" | "recorded (telegram not delivered)" | "no setup" | "same setup" | "market closed" | "price moved" | "no data" | "error" | "skipped (time)";
}

async function stored(): Promise<{ config: AutoConfig; userId: string | null }> {
  const row = await prisma.requestLog.findFirst({ where: { type: { startsWith: AUTO_CONFIG_PREFIX } }, orderBy: { createdAt: "desc" } });
  return { config: decodeConfig(row?.type), userId: row?.userId ?? null };
}

export class AutoSignalService {
  async status(adminId: string): Promise<{ config: AutoConfig; receiverIsYou: boolean; telegramReady: boolean }> {
    const [{ config, userId }, link] = await Promise.all([stored(), prismaTelegramStore().getByUser(adminId)]);
    return { config, receiverIsYou: userId === adminId, telegramReady: telegramConfig().enabled && !!link && link.alertsOn };
  }

  async save(adminId: string, config: AutoConfig): Promise<void> {
    await prisma.requestLog.create({ data: { userId: adminId, type: encodeConfig(config) } });
  }

  async test(adminId: string): Promise<boolean> {
    return sendTelegramToUser(adminId, "alerts", "AT24 auto signals: test message. If you can read this, signals will arrive here.");
  }

  async run(now = Date.now()): Promise<{ on: boolean; rows: AutoRunRow[] }> {
    const { config, userId } = await stored();
    if (!config.on || !userId) return { on: false, rows: [] };
    // the receiver must still be an admin: a demoted account stops receiving
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (user?.role !== "admin") return { on: false, rows: [] };

    const started = Date.now();
    const rows: AutoRunRow[] = [];
    for (const symbol of config.symbols) {
      if (Date.now() - started > RUN_BUDGET_MS) { rows.push({ symbol, result: "skipped (time)" }); continue; }
      rows.push({ symbol, result: await this.one(userId, symbol, now).catch(() => "error" as const) });
    }
    return { on: true, rows };
  }

  private async one(userId: string, symbol: string, now: number): Promise<AutoRunRow["result"]> {
    let candles;
    try {
      // registers an Exness-only instrument (indices, oil) on a fresh server instance, like the chart candles route does
      if (!(await isChartableSymbol(symbol))) return "no data";
      const res = await marketData.getTimeSeriesWithProvenance({ symbol, interval: PROVIDER_INTERVAL[AUTO_TIMEFRAME], outputSize: CANDLES });
      candles = closedCandles(normalizeCandles(res.candles).candles, now);
    } catch {
      return "no data";
    }
    const last = candles[candles.length - 1];
    if (!last) return "no data";
    if (now - (last.time + AUTO_BAR_MS) > AUTO_STALE_MS) return "market closed";

    const plan = planAt(candles);
    if (plan.state !== "plan") return "no setup";

    const prior = await prisma.chartSignal.findMany({
      where: { userId, symbol, timeframe: AUTO_TIMEFRAME },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { dir: true, stop: true, status: true, createdAt: true },
    });
    if (!isNewSetup(plan, prior.map((p) => ({ ...p, createdAt: p.createdAt.getTime() })), now)) return "same setup";

    const { recorded } = await chartSignalService.record(userId, {
      symbol,
      timeframe: AUTO_TIMEFRAME,
      dir: plan.dir,
      entryType: plan.entryType,
      entry: plan.entry,
      stop: plan.stop,
      target: plan.target,
      rr: plan.rr,
      score: plan.score,
      scoreMax: plan.scoreMax,
      confluences: plan.confluences,
      source: (AUTO_SOURCE_TAG + plan.source).slice(0, 300),
      signalTime: last.time,
      lastClose: last.close,
    });
    // not recorded = a market plan whose price has already moved away, or the same plan on the same candle: nothing is sent
    if (!recorded) return "price moved";
    const sent = await sendTelegramToUser(userId, "alerts", autoMessage(symbol, plan, last.time, telegramConfig().siteUrl));
    return sent ? "sent" : "recorded (telegram not delivered)";
  }
}

export const autoSignalService = new AutoSignalService();
