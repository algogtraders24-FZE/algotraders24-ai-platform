// scripts/backtest-volume-signals.ts
// Historical test of the Crypto Flow volume signals on H1 and H4 (rules: services/crypto-flow/volume-signals.ts, fixed before this was run).
// Downloads public Binance klines (no key), detects the signals, scores the three horizons per timeframe and prints the scorecard.
//   npx tsx scripts/backtest-volume-signals.ts [h1Days=730] [h4Days=1460]
// `runVolumeBacktest` is exported so it can run anywhere a `fetch` reaches Binance (for example a browser page on
// data-api.binance.vision when the server cannot reach it).
import { parseZoneBars, type ZoneBar } from "../services/crypto-flow/zones";
import type { RawKline } from "../services/crypto-flow/compute";
import {
  backtestSymbol,
  buildVolumeScorecard,
  ROUND_TRIP_COST_PCT,
  SIGNAL_LABEL,
  TIMEFRAME_LIST,
  TIMEFRAMES,
  type ScoredSignal,
  type Timeframe,
  type VolumeScoreRow,
} from "../services/crypto-flow/volume-signals";

const INSTRUMENTS: Array<{ symbol: string; market: "spot" | "perp" }> = [
  { symbol: "BTCUSDT", market: "spot" }, { symbol: "ETHUSDT", market: "spot" }, { symbol: "BNBUSDT", market: "spot" },
  { symbol: "XRPUSDT", market: "spot" }, { symbol: "SOLUSDT", market: "spot" }, { symbol: "TRXUSDT", market: "spot" },
  { symbol: "HYPEUSDT", market: "spot" }, { symbol: "DOGEUSDT", market: "spot" }, { symbol: "LINKUSDT", market: "spot" },
  { symbol: "ADAUSDT", market: "spot" }, { symbol: "XAUUSDT", market: "perp" }, { symbol: "XAGUSDT", market: "perp" },
  { symbol: "PAXGUSDT", market: "spot" },
];
const BASE = { spot: "https://data-api.binance.vision/api/v3/klines", perp: "https://fapi.binance.com/fapi/v1/klines" };

async function fetchHistory(symbol: string, market: "spot" | "perp", interval: string, barMs: number, fromMs: number, toMs: number, f: typeof fetch): Promise<ZoneBar[]> {
  const rows: RawKline[] = [];
  let start = fromMs;
  while (start < toMs) {
    const res = await f(`${BASE[market]}?symbol=${symbol}&interval=${interval}&limit=1000&startTime=${start}`);
    if (!res.ok) throw new Error(`${symbol}: HTTP ${res.status}`);
    const page = (await res.json()) as RawKline[];
    if (!Array.isArray(page) || page.length === 0) break;
    rows.push(...page);
    if (page.length < 1000) break;
    start = Number(page[page.length - 1][0]) + barMs;
  }
  return parseZoneBars(rows, toMs);
}

export interface VolumeBacktestResult {
  ranges: Record<Timeframe, { from: string; to: string; splitAt: string }>;
  symbols: Array<{ symbol: string; tf: Timeframe; bars: number; error?: string }>;
  rows: VolumeScoreRow[];
  /** Per symbol, middle horizon only (to see whether one coin carries a result). */
  perSymbol: Array<{ tf: Timeframe; symbol: string; kind: string; n: number; meanNetPct: number | null; hitPct: number | null }>;
}

export async function runVolumeBacktest(days: Record<Timeframe, number> = { "1h": 730, "4h": 1460 }, f: typeof fetch = fetch, nowMs = Date.now()): Promise<VolumeBacktestResult> {
  const all: ScoredSignal[] = [];
  const symbols: VolumeBacktestResult["symbols"] = [];
  const ranges = {} as VolumeBacktestResult["ranges"];
  const split = {} as Record<Timeframe, number>;
  for (const tf of TIMEFRAME_LIST) {
    const cfg = TIMEFRAMES[tf];
    const toMs = Math.floor(nowMs / cfg.barMs) * cfg.barMs;
    const fromMs = toMs - days[tf] * 86_400_000;
    const firstT = fromMs + cfg.base * cfg.barMs;
    split[tf] = firstT + ((toMs - firstT) * 2) / 3;
    ranges[tf] = { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), splitAt: new Date(split[tf]).toISOString() };
    for (const inst of INSTRUMENTS) {
      try {
        const bars = await fetchHistory(inst.symbol, inst.market, cfg.interval, cfg.barMs, fromMs, toMs, f);
        symbols.push({ symbol: inst.symbol, tf, bars: bars.length });
        all.push(...backtestSymbol(inst.symbol, cfg, bars));
      } catch (e) {
        symbols.push({ symbol: inst.symbol, tf, bars: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  const rows = buildVolumeScorecard(all, split);
  const perSymbol: VolumeBacktestResult["perSymbol"] = [];
  const mid = all.filter((e) => e.slot === 1);
  const keys = new Set(mid.map((e) => `${e.tf}|${e.symbol}|${e.kind}`));
  for (const key of [...keys].sort()) {
    const [tf, symbol, kind] = key.split("|");
    const ev = mid.filter((e) => e.tf === tf && e.symbol === symbol && e.kind === kind);
    perSymbol.push({
      tf: tf as Timeframe,
      symbol,
      kind,
      n: ev.length,
      meanNetPct: ev.length ? ev.reduce((s, e) => s + e.pct - ROUND_TRIP_COST_PCT, 0) / ev.length : null,
      hitPct: ev.length ? (100 * ev.filter((e) => e.pct > 0).length) / ev.length : null,
    });
  }
  return { ranges, symbols, rows, perSymbol };
}

export function formatVolumeBacktest(r: VolumeBacktestResult): string {
  const f = (v: number | null, d = 2) => (v === null ? "-" : v.toFixed(d));
  const lines: string[] = [];
  for (const tf of TIMEFRAME_LIST) {
    const g = r.ranges[tf];
    lines.push(`${tf.toUpperCase()}: ${g.from.slice(0, 10)} .. ${g.to.slice(0, 10)} (out-of-sample from ${g.splitAt.slice(0, 10)})`);
  }
  lines.push(`Symbols: ${r.symbols.map((s) => `${s.tf}/${s.symbol}:${s.error ? "ERR " + s.error : s.bars}`).join(" ")}`, "");
  lines.push("tf | signal | after | n | periods | hit% | mean% | net% | excessX | t | early net% | late net% | late t | verdict");
  for (const x of r.rows) {
    lines.push([x.tf, SIGNAL_LABEL[x.kind], x.horizon, x.n, x.periods, f(x.hitPct, 1), f(x.meanPct, 3), f(x.meanNetPct, 3), f(x.meanExcessX, 3), f(x.t), f(x.early.meanNetPct, 3), f(x.late.meanNetPct, 3), f(x.late.t), x.verdict].join(" | "));
  }
  return lines.join("\n");
}

// CLI
const isMain = typeof process !== "undefined" && Array.isArray(process.argv) && /backtest-volume-signals/.test(process.argv[1] ?? "");
if (isMain) {
  const h1 = Number(process.argv[2] ?? 730);
  const h4 = Number(process.argv[3] ?? 1460);
  runVolumeBacktest({ "1h": h1, "4h": h4 }).then((r) => {
    console.log(formatVolumeBacktest(r));
    console.log("\nPer symbol, middle horizon:\n" + r.perSymbol.map((p) => `${p.tf} ${p.symbol} ${p.kind} n=${p.n} net=${p.meanNetPct?.toFixed(3)}% hit=${p.hitPct?.toFixed(1)}%`).join("\n"));
  });
}
