// scripts/backtest-volume-signals.ts
// Historical test of the Crypto Flow volume signals (rules: services/crypto-flow/volume-signals.ts, fixed before this was run).
// Downloads public Binance 5-minute klines (no key), detects the signals, scores 1 h / 4 h / 24 h outcomes and prints the scorecard.
//   npx tsx scripts/backtest-volume-signals.ts [days=180]
// The same `runVolumeBacktest` is exported so it can run anywhere a `fetch` reaches Binance (for example a browser page on
// data-api.binance.vision when the server cannot reach it).
import { parseZoneBars, type ZoneBar } from "../services/crypto-flow/zones";
import type { RawKline } from "../services/crypto-flow/compute";
import { backtestSymbol, buildVolumeScorecard, HORIZON_LABEL, SIGNAL_LABEL, type ScoredSignal, type VolumeScoreRow } from "../services/crypto-flow/volume-signals";

const INSTRUMENTS: Array<{ symbol: string; market: "spot" | "perp" }> = [
  { symbol: "BTCUSDT", market: "spot" }, { symbol: "ETHUSDT", market: "spot" }, { symbol: "BNBUSDT", market: "spot" },
  { symbol: "XRPUSDT", market: "spot" }, { symbol: "SOLUSDT", market: "spot" }, { symbol: "TRXUSDT", market: "spot" },
  { symbol: "HYPEUSDT", market: "spot" }, { symbol: "DOGEUSDT", market: "spot" }, { symbol: "LINKUSDT", market: "spot" },
  { symbol: "ADAUSDT", market: "spot" }, { symbol: "XAUUSDT", market: "perp" }, { symbol: "XAGUSDT", market: "perp" },
  { symbol: "PAXGUSDT", market: "spot" },
];
const BASE = { spot: "https://data-api.binance.vision/api/v3/klines", perp: "https://fapi.binance.com/fapi/v1/klines" };
const BAR_MS = 5 * 60_000;

async function fetchHistory(symbol: string, market: "spot" | "perp", fromMs: number, toMs: number, f: typeof fetch): Promise<ZoneBar[]> {
  const rows: RawKline[] = [];
  let start = fromMs;
  while (start < toMs) {
    const res = await f(`${BASE[market]}?symbol=${symbol}&interval=5m&limit=1000&startTime=${start}`);
    if (!res.ok) throw new Error(`${symbol}: HTTP ${res.status}`);
    const page = (await res.json()) as RawKline[];
    if (!Array.isArray(page) || page.length === 0) break;
    rows.push(...page);
    const last = Number(page[page.length - 1][0]);
    if (page.length < 1000) break;
    start = last + BAR_MS;
  }
  return parseZoneBars(rows, toMs);
}

export interface VolumeBacktestResult {
  from: string;
  to: string;
  splitAt: string;
  symbols: Array<{ symbol: string; bars: number; error?: string }>;
  rows: VolumeScoreRow[];
  /** Per symbol, 4 h horizon only (to see whether one coin carries a result). */
  perSymbol4h: Array<{ symbol: string; kind: string; n: number; meanNetPct: number | null; hitPct: number | null }>;
}

export async function runVolumeBacktest(days = 180, f: typeof fetch = fetch, nowMs = Date.now()): Promise<VolumeBacktestResult> {
  const toMs = Math.floor(nowMs / BAR_MS) * BAR_MS;
  const fromMs = toMs - days * 86_400_000;
  const all: ScoredSignal[] = [];
  const symbols: VolumeBacktestResult["symbols"] = [];
  for (const inst of INSTRUMENTS) {
    try {
      const bars = await fetchHistory(inst.symbol, inst.market, fromMs, toMs, f);
      symbols.push({ symbol: inst.symbol, bars: bars.length });
      all.push(...backtestSymbol(inst.symbol, bars));
    } catch (e) {
      symbols.push({ symbol: inst.symbol, bars: 0, error: e instanceof Error ? e.message : String(e) });
    }
  }
  // the first 24 h of each series is baseline only; split the scored period into the earlier 2/3 and the last 1/3
  const firstT = fromMs + 86_400_000;
  const splitT = firstT + ((toMs - firstT) * 2) / 3;
  const rows = buildVolumeScorecard(all, splitT);
  const perSymbol4h: VolumeBacktestResult["perSymbol4h"] = [];
  const keys = new Set(all.filter((e) => e.h === 48).map((e) => `${e.symbol}|${e.kind}`));
  for (const key of [...keys].sort()) {
    const [symbol, kind] = key.split("|");
    const ev = all.filter((e) => e.h === 48 && e.symbol === symbol && e.kind === kind);
    perSymbol4h.push({
      symbol,
      kind,
      n: ev.length,
      meanNetPct: ev.length ? ev.reduce((s, e) => s + e.pct - 0.2, 0) / ev.length : null,
      hitPct: ev.length ? (100 * ev.filter((e) => e.pct > 0).length) / ev.length : null,
    });
  }
  return { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), splitAt: new Date(splitT).toISOString(), symbols, rows, perSymbol4h };
}

export function formatVolumeBacktest(r: VolumeBacktestResult): string {
  const f = (v: number | null, d = 2) => (v === null ? "-" : v.toFixed(d));
  const lines = [
    `Volume signals backtest ${r.from.slice(0, 10)} .. ${r.to.slice(0, 10)} (out-of-sample from ${r.splitAt.slice(0, 10)})`,
    `Symbols: ${r.symbols.map((s) => `${s.symbol}:${s.error ? "ERR " + s.error : s.bars}`).join(" ")}`,
    "",
    "signal | horizon | n | days | hit% | mean% | net% | excessX | t | early net% | late net% | late t | verdict",
  ];
  for (const x of r.rows) {
    lines.push(
      [SIGNAL_LABEL[x.kind], HORIZON_LABEL[x.h], x.n, x.days, f(x.hitPct, 1), f(x.meanPct, 3), f(x.meanNetPct, 3), f(x.meanExcessX, 3), f(x.t), f(x.early.meanNetPct, 3), f(x.late.meanNetPct, 3), f(x.late.t), x.verdict].join(" | "),
    );
  }
  return lines.join("\n");
}

// CLI
const isMain = typeof process !== "undefined" && Array.isArray(process.argv) && /backtest-volume-signals/.test(process.argv[1] ?? "");
if (isMain) {
  const days = Number(process.argv[2] ?? 180);
  runVolumeBacktest(days).then((r) => {
    console.log(formatVolumeBacktest(r));
    console.log("\nPer symbol, 4h:\n" + r.perSymbol4h.map((p) => `${p.symbol} ${p.kind} n=${p.n} net=${p.meanNetPct?.toFixed(3)}% hit=${p.hitPct?.toFixed(1)}%`).join("\n"));
  });
}
