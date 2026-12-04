// scripts/validate-report-check.ts
// Seller self-serve Phase 2: the policy that decides what a seller's backtest report may claim on a listing.
// Pure - no database, no network. Run: npx tsx scripts/validate-report-check.ts
import { buildReportCheckResult, computeOverfitCheck, tradeReturns } from "../services/marketplace/overfitCheckCompute";
import { MAX_TRADE_PROFITS } from "../lib/marketplace/overfitCheck";
import { overfitBadgeEarned, sanitizeReportCheckResult, reportCheckLabel, safeFailureReason, isAllowedReportFile, SAFE_FAILURE_REASONS } from "../lib/marketplace/reportCheck";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
}

const good = {
  symbol: "BTCUSD",
  broker: "Exness Technologies Ltd",
  timeframe: "M15 (2026.06.01 - 2026.08.08)",
  periodStart: "2026-06-01T00:19:01",
  periodEnd: "2026-08-07T23:49:54",
  initialDeposit: 10000,
  metrics: { tradeCount: 6291, netProfit: 187603.5, profitFactor: 1.7379, winRate: 0.6179, maxDrawdownPercent: 0.1834, maxDrawdownAbsolute: 5398.5, recoveryFactor: 34.75, largestWin: 1013, largestLoss: -418.7, avgTrade: 29.82 },
  crossCheck: [
    { label: "netProfit", computed: 187603.5, reportValue: 187603.5, withinTolerance: true },
    { label: "tradeCount", computed: 6291, reportValue: 6291, withinTolerance: true },
    { label: "profitFactor", computed: 1.7379, reportValue: 1.737931, withinTolerance: true },
    { label: "largestWin", computed: 1013, reportValue: null, withinTolerance: null },
  ],
};

const a = sanitizeReportCheckResult(good);
check("a consistent report is accepted", !!a && a.consistent === true);
check("label for a consistent report", reportCheckLabel(a) === "Checked from the seller's report");
check("label is never 'Validated'", !/valid/i.test(reportCheckLabel(a)) && !/valid/i.test(reportCheckLabel(null)));
check("no listing without a check says Not checked", reportCheckLabel(null) === "Not checked");

const mismatch = sanitizeReportCheckResult({ ...good, crossCheck: [{ label: "netProfit", computed: 100, reportValue: 5000, withinTolerance: false }, { label: "tradeCount", computed: 6291, reportValue: 6291, withinTolerance: true }] });
check("a mismatch makes the report 'did not reconcile'", !!mismatch && mismatch.consistent === false && reportCheckLabel(mismatch) === "Seller's report did not reconcile");
check("a mismatch adds a visible flag", !!mismatch && mismatch.flags.some((f) => /do not all agree/.test(f)));

const noHeadline = sanitizeReportCheckResult({ ...good, crossCheck: [{ label: "profitFactor", computed: 1.7, reportValue: 1.7, withinTolerance: true }] });
check("nothing compared on profit + trade count -> not consistent", !!noHeadline && noHeadline.consistent === false);

const small = sanitizeReportCheckResult({ ...good, metrics: { ...good.metrics, tradeCount: 12 }, crossCheck: [{ label: "netProfit", computed: 1, reportValue: 1, withinTolerance: true }, { label: "tradeCount", computed: 12, reportValue: 12, withinTolerance: true }] });
check("small sample is flagged", !!small && small.flags.some((f) => /Only 12 trades/.test(f)));
const short = sanitizeReportCheckResult({ ...good, periodStart: "2026-08-01T00:00:00", periodEnd: "2026-08-10T00:00:00" });
check("short period is flagged", !!short && short.flags.some((f) => /only 9 days/.test(f)));

check("garbage input is rejected", sanitizeReportCheckResult(null) === null && sanitizeReportCheckResult("x") === null && sanitizeReportCheckResult({}) === null);
check("a result without profit/trade count is rejected", sanitizeReportCheckResult({ metrics: { tradeCount: 5 } }) === null);

const dirty = sanitizeReportCheckResult({ ...good, symbol: "<script>alert(1)</script>".repeat(20), extra: "ignored", metrics: { ...good.metrics, netProfit: 1, hacked: "x" } }) as unknown as Record<string, unknown>;
check("unknown keys are dropped", !!dirty && !("extra" in dirty) && !("hacked" in (dirty.metrics as object)));
check("free text is length-capped", typeof dirty.symbol === "string" && (dirty.symbol as string).length <= 40);
check("non-finite numbers become null", sanitizeReportCheckResult({ ...good, metrics: { ...good.metrics, profitFactor: Infinity } })?.metrics.profitFactor === null);

check("failure reasons: known text passes through", safeFailureReason(SAFE_FAILURE_REASONS[1]) === SAFE_FAILURE_REASONS[1]);
check("failure reasons: arbitrary text is replaced", safeFailureReason("Traceback (most recent call last): C:\\secret\\path") === "The report could not be read.");

check("report extensions", isAllowedReportFile("R.xlsx") && isAllowedReportFile("R.HTML") && isAllowedReportFile("r.htm") && !isAllowedReportFile("r.exe") && !isAllowedReportFile("r.zip") && !isAllowedReportFile("r"));

// --- Overfit check (Deflated Sharpe Ratio from the per-trade list) ---
// Deterministic pseudo-random trades so this script never depends on Math.random.
function trades(n: number, edge: number, seed: number): number[] {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Array.from({ length: n }, () => Math.round((edge + Math.sqrt(-2 * Math.log(Math.max(u(), 1e-12))) * Math.cos(2 * Math.PI * u())) * 1000) / 100);
}
const consistentFor = (n: number) => [{ label: "netProfit", computed: 1, reportValue: 1, withinTolerance: true }, { label: "tradeCount", computed: n, reportValue: n, withinTolerance: true }];
const strong = trades(2000, 0.3, 1);
const built = buildReportCheckResult({ ...good, initialDeposit: 100000, metrics: { ...good.metrics, tradeCount: 2000 }, crossCheck: consistentFor(2000), tradeProfits: strong });
check("strong edge over 2000 trades passes the overfit check", !!built?.overfit?.passed && overfitBadgeEarned(built), JSON.stringify(built?.overfit));
check("the raw per-trade list is not stored", !!built && !("tradeProfits" in (built as object)));
const noise = buildReportCheckResult({ ...good, initialDeposit: 100000, metrics: { ...good.metrics, tradeCount: 2000 }, crossCheck: consistentFor(2000), tradeProfits: trades(2000, 0, 2) });
check("noise does not pass the overfit check", !!noise?.overfit && noise.overfit.passed === false && !overfitBadgeEarned(noise), JSON.stringify(noise?.overfit));
const forged = buildReportCheckResult({ ...good, metrics: { ...good.metrics, tradeCount: 2000 }, crossCheck: consistentFor(2000), overfit: { method: "DSR-v1", trades: 5000, sharpePerTrade: 1, psr: 1, dsr: 1, passed: true } });
check("a posted overfit object is ignored (always recomputed)", !!forged && forged.overfit === null && !overfitBadgeEarned(forged));
const unreconciled = buildReportCheckResult({ ...good, initialDeposit: 100000, metrics: { ...good.metrics, tradeCount: 2000 }, crossCheck: [{ label: "netProfit", computed: 1, reportValue: 9, withinTolerance: false }, { label: "tradeCount", computed: 2000, reportValue: 2000, withinTolerance: true }], tradeProfits: strong });
check("no badge when the report does not reconcile, even if DSR passes", !!unreconciled?.overfit?.passed && !overfitBadgeEarned(unreconciled));
check("per-trade list must match the trade count", computeOverfitCheck(strong.slice(1), 100000, 2000) === null);
check("non-numbers / too many trades are rejected", computeOverfitCheck([1, "2", 3], null, 3) === null && computeOverfitCheck(new Array(MAX_TRADE_PROFITS + 1).fill(1), null, null) === null);
const few = computeOverfitCheck(trades(60, 1.5, 3), null, 60);
check("under 100 trades never passes, however good", !!few && few.passed === false && few.dsr > 0.95, JSON.stringify(few));
check("returns are relative to the running balance", JSON.stringify(tradeReturns([100, -55], 1000)) === JSON.stringify([0.1, -0.05]));
check("stored overfit 'passed' flag is re-derived, never trusted", sanitizeReportCheckResult({ ...good, overfit: { ...built!.overfit!, dsr: 0.5, passed: true } })?.overfit?.passed === false);
check("older stored results without overfit still load", sanitizeReportCheckResult(good)?.overfit === null);

console.log(failed === 0 ? "\nAll checks passed." : `\n${failed} check(s) FAILED.`);
process.exit(failed === 0 ? 0 : 1);
