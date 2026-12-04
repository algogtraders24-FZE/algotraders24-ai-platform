// scripts/backtest-footprint-signals.ts
// Footprint research test (rules: services/crypto-flow/footprint-signals.ts, fixed before this was run).
// Downloads Binance's public daily aggregate-trade files (data.binance.vision, spot), builds H1 footprints (H4 by merging),
// detects the four footprint signals and scores them like the volume signals.
//   npx tsx scripts/backtest-footprint-signals.ts [days=120] [symbols=BTCUSDT,ETHUSDT]
// Heavy: about 5-12 MB download per coin per day. `runFootprintBacktest` is exported so it can run in a browser page on
// data.binance.vision (same origin) when the server cannot reach Binance.
import { backtestFootprint, FootprintBuilder, mergeFootprints, scoreFootprint, type FootprintScoreRow, type ScoredFootprint } from "../services/crypto-flow/footprint-signals";
import { TIMEFRAMES, type Timeframe } from "../services/crypto-flow/volume-signals";

const DATA = "https://data.binance.vision/data/spot/daily/aggTrades";

/** Unzips the single file of a Binance daily zip (deflate) into a text stream. */
async function unzipText(buf: ArrayBuffer): Promise<ReadableStream<string>> {
  const dv = new DataView(buf);
  // end of central directory -> central directory entry -> sizes and local header offset
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70_000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("zip: no end record");
  const cd = dv.getUint32(eocd + 16, true);
  if (dv.getUint32(cd, true) !== 0x02014b50) throw new Error("zip: bad central directory");
  const method = dv.getUint16(cd + 10, true);
  const compSize = dv.getUint32(cd + 20, true);
  const local = dv.getUint32(cd + 42, true);
  const nameLen = dv.getUint16(local + 26, true);
  const extraLen = dv.getUint16(local + 28, true);
  const start = local + 30 + nameLen + extraLen;
  const body = new Blob([buf.slice(start, start + compSize)]).stream();
  const raw = method === 8 ? body.pipeThrough(new DecompressionStream("deflate-raw")) : body;
  return raw.pipeThrough(new TextDecoderStream());
}

async function addDay(symbol: string, day: string, h1: FootprintBuilder, f: typeof fetch): Promise<number> {
  const res = await f(`${DATA}/${symbol}/${symbol}-aggTrades-${day}.zip`);
  if (!res.ok) throw new Error(`${symbol} ${day}: HTTP ${res.status}`);
  const text = await unzipText(await res.arrayBuffer());
  const reader = text.getReader();
  let rest = "";
  let rows = 0;
  const line = (s: string) => {
    // agg_id, price, qty, first_id, last_id, transact_time, is_buyer_maker, is_best_match
    const c1 = s.indexOf(","), c2 = s.indexOf(",", c1 + 1), c3 = s.indexOf(",", c2 + 1), c4 = s.indexOf(",", c3 + 1), c5 = s.indexOf(",", c4 + 1), c6 = s.indexOf(",", c5 + 1);
    if (c6 < 0) return;
    const price = Number(s.slice(c1 + 1, c2));
    if (!Number.isFinite(price)) return; // header row
    const qty = Number(s.slice(c2 + 1, c3));
    let t = Number(s.slice(c5 + 1, c6));
    if (t > 1e14) t = Math.floor(t / 1000); // microseconds (Binance spot files since 2025)
    const maker = s.charCodeAt(c6 + 1) === 84 || s.charCodeAt(c6 + 1) === 116; // "True" / "true"
    h1.add(t, price, qty, maker);
    rows++;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunk = rest + value;
    let from = 0;
    for (;;) {
      const nl = chunk.indexOf("\n", from);
      if (nl < 0) break;
      line(chunk.slice(from, nl));
      from = nl + 1;
    }
    rest = chunk.slice(from);
  }
  if (rest) line(rest);
  return rows;
}

export interface FootprintBacktestResult {
  from: string;
  to: string;
  symbols: Array<{ symbol: string; days: number; trades: number; errors: string[] }>;
  rows: FootprintScoreRow[];
}

export async function runFootprintBacktest(days = 120, symbols = ["BTCUSDT", "ETHUSDT"], f: typeof fetch = fetch, nowMs = Date.now(), onProgress?: (msg: string) => void): Promise<FootprintBacktestResult> {
  const lastDay = Math.floor(nowMs / 86_400_000) - 1; // yesterday (today's file is not published yet)
  const firstDay = lastDay - days + 1;
  const events: ScoredFootprint[] = [];
  const info: FootprintBacktestResult["symbols"] = [];
  for (const symbol of symbols) {
    const h1 = new FootprintBuilder(TIMEFRAMES["1h"].barMs);
    let trades = 0, okDays = 0;
    const errors: string[] = [];
    for (let d = firstDay; d <= lastDay; d++) {
      const day = new Date(d * 86_400_000).toISOString().slice(0, 10);
      try {
        trades += await addDay(symbol, day, h1, f);
        okDays++;
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
      onProgress?.(`${symbol} ${day} done (${okDays} days, ${trades} trades)`);
    }
    const bars1 = h1.result();
    const bars4 = mergeFootprints(bars1, TIMEFRAMES["4h"].barMs);
    events.push(...backtestFootprint(symbol, "1h", bars1), ...backtestFootprint(symbol, "4h", bars4));
    info.push({ symbol, days: okDays, trades, errors: errors.slice(0, 5) });
  }
  const fromMs = firstDay * 86_400_000;
  const toMs = (lastDay + 1) * 86_400_000;
  const split = fromMs + ((toMs - fromMs) * 2) / 3;
  const splitT: Record<Timeframe, number> = { "1h": split, "4h": split };
  return { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), symbols: info, rows: scoreFootprint(events, splitT) };
}

// CLI
const isMain = typeof process !== "undefined" && Array.isArray(process.argv) && /backtest-footprint-signals/.test(process.argv[1] ?? "");
if (isMain) {
  const days = Number(process.argv[2] ?? 120);
  const symbols = (process.argv[3] ?? "BTCUSDT,ETHUSDT").split(",");
  runFootprintBacktest(days, symbols, fetch, Date.now(), (m) => console.error(m)).then((r) => {
    console.log(JSON.stringify({ from: r.from, to: r.to, symbols: r.symbols }, null, 1));
    for (const x of r.rows) console.log([x.tf, x.kind, x.horizon, x.n, x.periods, x.hitPct?.toFixed(1), x.meanNetPct?.toFixed(3), x.t?.toFixed(2), x.earlyNetPct?.toFixed(3), x.lateNetPct?.toFixed(3), x.lateT?.toFixed(2), x.verdict].join(" | "));
  });
}
