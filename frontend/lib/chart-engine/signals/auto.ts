// lib/chart-engine/signals/auto.ts
// Admin auto signals: the pure rules (which symbols, the stored setting, when a plan is NEW, the Telegram text). No database, no network.
import type { TradePlan } from "@/lib/chart-engine/annotations/plan";
import { score100 } from "@/lib/chart-engine/signals/live-record";

export const AUTO_SYMBOLS = ["XAUUSD", "XAGUSD", "EURUSD", "GBPUSD", "USDJPY", "BTCUSD", "ETHUSD", "USOIL", "US30", "US500", "USTEC", "DE30", "JP225"] as const;
export const AUTO_TIMEFRAME = "1h";
export const AUTO_BAR_MS = 3_600_000;
/** A newest closed candle older than this means the market is closed: nothing is sent. */
export const AUTO_STALE_MS = 2.5 * AUTO_BAR_MS;
/** The same setup (same direction, same stop) is not sent again within this window, even after it finished. */
export const AUTO_REPEAT_MS = 24 * AUTO_BAR_MS;
export const AUTO_CONFIG_PREFIX = "auto_signals|";
export const AUTO_SOURCE_TAG = "[auto] ";

export interface AutoConfig {
  on: boolean;
  symbols: string[];
}

export const cleanSymbols = (list: readonly unknown[]): string[] => AUTO_SYMBOLS.filter((s) => list.includes(s));

export const encodeConfig = (c: AutoConfig): string => `${AUTO_CONFIG_PREFIX}${c.on ? 1 : 0}|${cleanSymbols(c.symbols).join(",")}`;

/** Off with every symbol selected when nothing (or something unreadable) is stored. */
export function decodeConfig(type: string | null | undefined): AutoConfig {
  if (!type || !type.startsWith(AUTO_CONFIG_PREFIX)) return { on: false, symbols: [...AUTO_SYMBOLS] };
  const [on, list] = type.slice(AUTO_CONFIG_PREFIX.length).split("|");
  return { on: on === "1", symbols: cleanSymbols((list ?? "").split(",")) };
}

/** Only candles that have finished: a plan on a half-built candle can appear and vanish within minutes. */
export function closedCandles<T extends { time: number }>(candles: readonly T[], now: number, barMs = AUTO_BAR_MS): T[] {
  return candles.filter((c) => c.time + barMs <= now);
}

export interface PriorSignal {
  dir: string;
  stop: number;
  status: string;
  createdAt: number;
}

/** A plan is new when no signal of that direction is still running for the symbol and the same stop was not sent in the last day. */
export function isNewSetup(plan: { dir: string; stop: number }, prior: readonly PriorSignal[], now: number): boolean {
  return !prior.some((p) => {
    if (p.dir !== plan.dir) return false;
    if (p.status === "open" || p.status === "live") return true;
    return now - p.createdAt < AUTO_REPEAT_MS && Math.abs(p.stop - plan.stop) <= Math.abs(plan.stop) * 1e-5;
  });
}

type Plan = Extract<TradePlan, { state: "plan" }>;

const num = (n: number) => String(Number(n.toPrecision(7)));

/** Telegram HTML mode: only fixed words and numbers go in, so nothing needs escaping. */
export function autoMessage(symbol: string, plan: Plan, candleTime: number, siteUrl: string): string {
  const closed = new Date(candleTime + AUTO_BAR_MS).toISOString().slice(0, 16).replace("T", " ");
  return [
    `<b>AT24 signal: ${symbol} H1</b>`,
    `<b>${plan.dir === "long" ? "BUY (long)" : "SELL (short)"}</b> - ${plan.entryType === "limit" ? "limit order" : "at market"}`,
    `Entry: ${num(plan.entry)}`,
    `Stop: ${num(plan.stop)}`,
    `Target: ${num(plan.target)}`,
    `R:R 1:${plan.rr} - score ${score100(plan.score, plan.scoreMax)}/100`,
    `Candle closed: ${closed} UTC`,
    `Admin test signal, not advice. Results are recorded in Admin > Signal Record.`,
    `${siteUrl}/dashboard/chart`,
  ].join("\n");
}
