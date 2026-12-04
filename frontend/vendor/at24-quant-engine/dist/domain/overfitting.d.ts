/**
 * Backtest-overfitting statistics (Q-OF1). Pure, deterministic, no I/O.
 *
 * 1. Probabilistic Sharpe Ratio (PSR) and Deflated Sharpe Ratio (DSR) —
 *    Bailey & López de Prado, "The Deflated Sharpe Ratio: Correcting for
 *    Selection Bias, Backtest Overfitting and Non-Normality" (2014).
 *    PSR = P(true Sharpe > benchmark) given T observations, their skew and
 *    kurtosis. DSR is PSR with the benchmark raised to the Sharpe a person
 *    would expect to find by luck alone after trying N strategy variants.
 *
 * 2. Probability of Backtest Overfitting (PBO) via Combinatorially Symmetric
 *    Cross-Validation (CSCV) — Bailey, Borwein, López de Prado & Zhu,
 *    "The Probability of Backtest Overfitting" (2017). Given the return
 *    series of N variants tried on the same periods, PBO is the share of
 *    in-sample/out-of-sample splits where the in-sample winner ranks in the
 *    bottom half out of sample.
 *
 * Every Sharpe ratio here is PER OBSERVATION (per trade or per bar/day as the
 * caller supplied), never annualized: the formulas need the same unit as T.
 */
export declare const EULER_MASCHERONI = 0.5772156649015329;
export interface ReturnMoments {
    /** number of observations */
    readonly count: number;
    readonly mean: number;
    /** sample standard deviation (n - 1) */
    readonly stdDev: number;
    /** per-observation Sharpe ratio, mean / stdDev; 0 when stdDev is 0 */
    readonly sharpe: number;
    /** skewness (population moments); 0 for a normal distribution */
    readonly skewness: number;
    /** kurtosis, NOT excess (population moments); 3 for a normal distribution */
    readonly kurtosis: number;
}
export declare function computeReturnMoments(returns: readonly number[]): ReturnMoments;
/** Standard normal CDF (W. J. Cody's rational erfc, |error| < 1e-14 in double precision). */
export declare function normalCdf(x: number): number;
/** Inverse standard normal CDF (Acklam's algorithm + one Halley refinement step, ~1e-15 relative). */
export declare function inverseNormalCdf(p: number): number;
/**
 * PSR: probability that the true per-observation Sharpe exceeds `benchmarkSharpe`.
 * Returns NaN when fewer than 2 observations or when the variance term is not positive.
 */
export declare function probabilisticSharpeRatio(input: {
    readonly sharpe: number;
    readonly benchmarkSharpe: number;
    readonly observations: number;
    readonly skewness: number;
    readonly kurtosis: number;
}): number;
/**
 * Expected maximum Sharpe among `trials` independent variants with zero true
 * Sharpe whose estimated Sharpes have variance `sharpeVariance` (the False
 * Strategy Theorem). 0 for a single trial.
 */
export declare function expectedMaxSharpe(trials: number, sharpeVariance: number): number;
export interface DeflatedSharpeInput {
    readonly returns: readonly number[];
    /** how many strategy variants were tried before this one was picked (>= 1) */
    readonly trials: number;
    /**
     * Variance of the Sharpe ratios across those trials. When unknown, pass
     * nothing: 1 / (T - 1) is used, the sampling variance of a Sharpe estimate
     * when the true Sharpe is 0 (i.e. every trial assumed to be pure noise).
     */
    readonly trialSharpeVariance?: number;
}
export interface DeflatedSharpeResult {
    readonly observations: number;
    readonly sharpe: number;
    readonly skewness: number;
    readonly kurtosis: number;
    readonly trials: number;
    readonly trialSharpeVariance: number;
    /** the Sharpe expected from luck alone across `trials` tries */
    readonly benchmarkSharpe: number;
    /** PSR against a benchmark of 0 */
    readonly psr: number;
    /** PSR against `benchmarkSharpe`; NaN when it cannot be computed */
    readonly dsr: number;
}
export declare function deflatedSharpeRatio(input: DeflatedSharpeInput): DeflatedSharpeResult;
export interface PboInput {
    /**
     * One return series per strategy variant, all the same length and aligned
     * on the same periods (row t of every series is the same day/bar).
     */
    readonly variants: readonly (readonly number[])[];
    /** number of equal blocks the periods are cut into; even, >= 2. Default 16 (12,870 splits). */
    readonly blocks?: number;
}
export interface PboResult {
    /** share of splits where the in-sample best variant finished at or below the out-of-sample median; 0..1 */
    readonly pbo: number;
    readonly splits: number;
    readonly variants: number;
    readonly blocks: number;
    /** periods actually used (leading periods are dropped so every block is the same size) */
    readonly periodsUsed: number;
    /** median of the logit of the in-sample winner's out-of-sample relative rank (> 0 is good) */
    readonly medianLogit: number;
}
export declare class PboInputError extends Error {
}
/** PBO via CSCV, with Sharpe ratio as the performance measure. Deterministic: ties go to the lowest variant index. */
export declare function probabilityOfBacktestOverfitting(input: PboInput): PboResult;
