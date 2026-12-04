// lib/marketplace/overfitCheck.ts
// Overfit check on a seller's MT5 report: the Deflated Sharpe Ratio (Bailey & Lopez de Prado 2014), computed by the AT24 quant
// engine from the per-trade results in the report's own Deals table.
//
// The question it answers: "is this backtest's Sharpe still convincing after allowing for the many settings the seller probably
// tried before picking this one?" The seller never tells us how many they tried, so we ASSUME a generous number
// (ASSUMED_TRIALS) and that every one of those tries was pure noise. Passing means the result is unlikely to be the lucky best of
// that many random tries. It does not prove the report ran on real data (the report file can be edited) and it is not the
// independent Trust State; it is shown inside "Checked from the seller's report" only.
//
// Policy + shaping only, safe for the browser. The math runs server-side in services/marketplace/overfitCheckCompute.ts.

export const OVERFIT_METHOD = "DSR-v1" as const;
/** MT5's optimizer commonly runs thousands of passes; 1,000 is the assumption when the seller does not say. */
export const ASSUMED_TRIALS = 1000;
/** DSR is a probability; 0.95 is the usual confidence bar from the paper. */
export const DSR_PASS_THRESHOLD = 0.95;
/** Below this many trades the higher moments (skew, kurtosis) are too noisy to trust. */
export const MIN_TRADES_FOR_OVERFIT_CHECK = 100;
/** The worker sends at most this many per-trade results (keeps the request under the route's 200 KB limit). */
export const MAX_TRADE_PROFITS = 12_000;

export interface OverfitCheck {
  method: typeof OVERFIT_METHOD;
  trades: number;
  /** per-trade Sharpe ratio (not annualized) */
  sharpePerTrade: number;
  /** probability the true Sharpe is above 0 */
  psr: number;
  /** probability the true Sharpe is above what luck alone gives after ASSUMED_TRIALS tries */
  dsr: number;
  assumedTrials: number;
  threshold: number;
  passed: boolean;
}

const unit = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);

/** Re-shapes a stored check (known typed fields only) and re-derives `passed` from the numbers, never trusting a stored flag. */
export function sanitizeOverfitCheck(raw: unknown): OverfitCheck | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.method !== OVERFIT_METHOD) return null;
  const psr = unit(o.psr);
  const dsr = unit(o.dsr);
  const trades = typeof o.trades === "number" && Number.isInteger(o.trades) && o.trades > 0 ? o.trades : null;
  const sharpe = typeof o.sharpePerTrade === "number" && Number.isFinite(o.sharpePerTrade) ? o.sharpePerTrade : null;
  if (psr === null || dsr === null || trades === null || sharpe === null) return null;
  return {
    method: OVERFIT_METHOD,
    trades,
    sharpePerTrade: sharpe,
    psr,
    dsr,
    assumedTrials: ASSUMED_TRIALS,
    threshold: DSR_PASS_THRESHOLD,
    passed: trades >= MIN_TRADES_FOR_OVERFIT_CHECK && dsr >= DSR_PASS_THRESHOLD,
  };
}

export const OVERFIT_BADGE_LABEL = "Passed overfit check";
export const OVERFIT_BADGE_HINT =
  `Computed by AT24 from the seller's own backtest report: the Deflated Sharpe Ratio is at least ${DSR_PASS_THRESHOLD} after assuming ` +
  `${ASSUMED_TRIALS.toLocaleString("en-US")} settings were tried, so the result is unlikely to be the lucky best of many random tries. ` +
  `It does not prove the report used real market data and it is not the Trust State.`;
