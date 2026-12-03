// validate-auto-signals.ts - pure rules of the admin auto signals.
import { readFileSync } from "node:fs";
import { AUTO_SYMBOLS, autoMessage, closedCandles, decodeConfig, encodeConfig, isNewSetup, AUTO_BAR_MS } from "../lib/chart-engine/signals/auto";
let fail = 0, pass = 0;
const check = (n: string, ok: boolean, d = "") => { if (ok) pass++; else { fail++; console.log("FAIL", n, d); } };
const now = 1_800_000_000_000;
check("default is OFF with all symbols", decodeConfig(null).on === false && decodeConfig(null).symbols.length === AUTO_SYMBOLS.length);
check("unreadable setting is OFF", decodeConfig("chart_analyze").on === false);
const rt = decodeConfig(encodeConfig({ on: true, symbols: ["US30", "XAUUSD", "HACK|1", "nope"] }));
check("round trip keeps only known symbols", rt.on && rt.symbols.join() === "XAUUSD,US30", rt.symbols.join());
check("no symbols stays empty", decodeConfig(encodeConfig({ on: true, symbols: [] })).symbols.length === 0);
const cs = [{ time: now - 2 * AUTO_BAR_MS }, { time: now - AUTO_BAR_MS }, { time: now - AUTO_BAR_MS / 2 }];
check("the forming candle is dropped", closedCandles(cs, now).length === 2);
const plan = { dir: "short", stop: 100 };
check("nothing before: new", isNewSetup(plan, [], now));
check("a running one of the same direction blocks", !isNewSetup(plan, [{ dir: "short", stop: 90, status: "open", createdAt: now - 100 * AUTO_BAR_MS }], now));
check("a running one of the other direction does not", isNewSetup(plan, [{ dir: "long", stop: 100, status: "live", createdAt: now }], now));
check("same stop stopped out an hour ago blocks", !isNewSetup(plan, [{ dir: "short", stop: 100, status: "stop", createdAt: now - AUTO_BAR_MS }], now));
check("same stop two days ago is new", isNewSetup(plan, [{ dir: "short", stop: 100, status: "stop", createdAt: now - 48 * AUTO_BAR_MS }], now));
check("a different stop is new", isNewSetup(plan, [{ dir: "short", stop: 101, status: "stop", createdAt: now - AUTO_BAR_MS }], now));
const msg = autoMessage("US30", { state: "plan", dir: "short", entryType: "limit", entry: 45000.5, stop: 45100, target: 44800, rr: 2, score: 3, scoreMax: 6, confluences: [], source: "x", record: null } as never, now, "https://example.test");
check("message has symbol, side, levels, score, disclaimer", /US30 H1/.test(msg) && /SELL/.test(msg) && /45000.5/.test(msg) && /50\/100/.test(msg) && /not advice/.test(msg), msg);
// the cron paths must be reachable without a session, otherwise Vercel Cron is refused by proxy.ts
const proxy = readFileSync("proxy.ts", "utf8"), vercel = readFileSync("vercel.json", "utf8");
for (const p of ["/api/private/signals/cron/auto", "/api/private/signals/cron/resolve"]) check(`cron path exempt and scheduled: ${p}`, proxy.includes(`"${p}"`) && vercel.includes(`"${p}"`));
// an instrument unknown to the static catalog must be registered before its candles are read (indices were "no data" without it)
for (const f of ["services/chart/auto-signal.service.ts", "services/chart/chart-signal.service.ts"]) {
  const src = readFileSync(f, "utf8");
  const reg = src.indexOf("isChartableSymbol(symbol)"), read = src.indexOf("getTimeSeriesWithProvenance({ symbol, interval");
  check(`instrument registered before candles: ${f}`, reg >= 0 && read >= 0 && reg < read);
}
console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
