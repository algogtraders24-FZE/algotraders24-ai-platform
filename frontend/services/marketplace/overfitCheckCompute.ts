// services/marketplace/overfitCheckCompute.ts
// Server-side half of the seller-report overfit check (policy and wording: lib/marketplace/overfitCheck.ts). Kept out of lib/
// so the quant engine is never pulled into a browser bundle. Pure (no I/O).
import { deflatedSharpeRatio } from "at24-quant-engine";
import { sanitizeReportCheckResult, type ReportCheckResult } from "@/lib/marketplace/reportCheck";
import { ASSUMED_TRIALS, DSR_PASS_THRESHOLD, MAX_TRADE_PROFITS, MIN_TRADES_FOR_OVERFIT_CHECK, OVERFIT_METHOD, type OverfitCheck } from "@/lib/marketplace/overfitCheck";

/**
 * Per-trade returns: profit divided by the balance before that trade (so a compounding EA is not judged on its late, larger
 * trades). Falls back to raw profits when the deposit is unknown or the balance ever reaches zero.
 */
export function tradeReturns(profits: readonly number[], initialDeposit: number | null): number[] {
  if (initialDeposit !== null && initialDeposit > 0) {
    const out: number[] = [];
    let balance = initialDeposit;
    for (const p of profits) {
      if (!(balance > 0)) return profits.slice();
      out.push(p / balance);
      balance += p;
    }
    return out;
  }
  return profits.slice();
}

/** Returns null when there is nothing usable to check (no per-trade list, or a list that does not match the trade count). */
export function computeOverfitCheck(rawProfits: unknown, initialDeposit: number | null, reportedTradeCount: number | null): OverfitCheck | null {
  if (!Array.isArray(rawProfits) || rawProfits.length === 0 || rawProfits.length > MAX_TRADE_PROFITS) return null;
  if (!rawProfits.every((p) => typeof p === "number" && Number.isFinite(p))) return null;
  const profits = rawProfits as number[];
  // The list must be the same trades the headline numbers were computed from.
  if (reportedTradeCount !== null && Math.round(reportedTradeCount) !== profits.length) return null;
  const r = deflatedSharpeRatio({ returns: tradeReturns(profits, initialDeposit), trials: ASSUMED_TRIALS });
  if (!Number.isFinite(r.psr) || !Number.isFinite(r.dsr)) return null;
  return {
    method: OVERFIT_METHOD,
    trades: r.observations,
    sharpePerTrade: r.sharpe,
    psr: r.psr,
    dsr: r.dsr,
    assumedTrials: ASSUMED_TRIALS,
    threshold: DSR_PASS_THRESHOLD,
    passed: r.observations >= MIN_TRADES_FOR_OVERFIT_CHECK && r.dsr >= DSR_PASS_THRESHOLD,
  };
}

/**
 * What the worker posted -> what gets stored. The overfit check is ALWAYS recomputed here from the per-trade list
 * (`tradeProfits`), never taken from a posted `overfit` object, and the raw per-trade list itself is not stored.
 */
export function buildReportCheckResult(raw: unknown): ReportCheckResult | null {
  const result = sanitizeReportCheckResult(raw);
  if (!result) return null;
  const tradeProfits = raw && typeof raw === "object" ? (raw as Record<string, unknown>).tradeProfits : undefined;
  return { ...result, overfit: computeOverfitCheck(tradeProfits, result.initialDeposit, result.metrics.tradeCount) };
}
