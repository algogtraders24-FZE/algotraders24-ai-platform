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

export const EULER_MASCHERONI = 0.5772156649015329;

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

export function computeReturnMoments(returns: readonly number[]): ReturnMoments {
  const n = returns.length;
  if (n === 0) return { count: 0, mean: 0, stdDev: 0, sharpe: 0, skewness: 0, kurtosis: 3 };
  const mean = returns.reduce((s, r) => s + r, 0) / n;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const r of returns) {
    const d = r - mean;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  m2 /= n;
  m3 /= n;
  m4 /= n;
  const stdDev = n > 1 ? Math.sqrt((m2 * n) / (n - 1)) : 0;
  const flat = m2 === 0;
  return {
    count: n,
    mean,
    stdDev,
    sharpe: stdDev === 0 ? 0 : mean / stdDev,
    skewness: flat ? 0 : m3 / Math.pow(m2, 1.5),
    kurtosis: flat ? 3 : m4 / (m2 * m2),
  };
}

/** Standard normal CDF (W. J. Cody's rational erfc, |error| < 1e-14 in double precision). */
export function normalCdf(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  if (x === Number.POSITIVE_INFINITY) return 1;
  if (x === Number.NEGATIVE_INFINITY) return 0;
  return 0.5 * erfc(-x / Math.SQRT2);
}

function erfc(x: number): number {
  // W. J. Cody (1969) rational approximations on [0, 0.5), [0.5, 4) and [4, inf).
  const z = Math.abs(x);
  let r: number;
  if (z < 0.5) {
    const t = z * z;
    const num = ((((0.1857777061846032 * t + 3.161123743870566) * t + 113.8641541510502) * t + 377.485237685302) * t + 3209.377589138469);
    const den = ((((t + 23.60129095234412) * t + 244.0246379344442) * t + 1282.616526077372) * t + 2844.236833439171);
    return x >= 0 ? 1 - (z * num) / den : 1 + (z * num) / den;
  } else if (z < 4) {
    const num =
      (((((((2.15311535474403846e-8 * z + 0.564188496988670089) * z + 8.88314979438837594) * z + 66.1191906371416295) * z + 298.635138197400131) * z +
        881.95222124176909) * z + 1712.04761263407058) * z + 2051.07837782607147) * z + 1230.33935479799725;
    const den =
      (((((((z + 15.7449261107098347) * z + 117.693950891312499) * z + 537.181101862009858) * z + 1621.38957456669019) * z + 3290.79923573345963) * z +
        4362.61909014324716) * z + 3439.36767414372164) * z + 1230.33935480374942;
    r = (Math.exp(-z * z) * num) / den;
  } else {
    const t = 1 / (z * z);
    const num = ((((0.0163153871373020978 * t + 0.305326634961232344) * t + 0.360344899949804439) * t + 0.125781726111229246) * t + 0.0160837851487422766) * t + 6.58749161529837803e-4;
    const den = ((((t + 2.56852019228982242) * t + 1.87295284992346725) * t + 0.527905102951428412) * t + 0.0605183413124413191) * t + 2.33520497626869185e-3;
    r = (Math.exp(-z * z) / z) * (1 / Math.sqrt(Math.PI) - (t * num) / den);
  }
  return x >= 0 ? r : 2 - r;
}

/** Inverse standard normal CDF (Acklam's algorithm + one Halley refinement step, ~1e-15 relative). */
export function inverseNormalCdf(p: number): number {
  if (!(p >= 0 && p <= 1)) return Number.NaN;
  if (p === 0) return Number.NEGATIVE_INFINITY;
  if (p === 1) return Number.POSITIVE_INFINITY;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239] as const;
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1] as const;
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783] as const;
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416] as const;
  const pLow = 0.02425;
  let x: number;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - pLow) {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const e = normalCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

/**
 * PSR: probability that the true per-observation Sharpe exceeds `benchmarkSharpe`.
 * Returns NaN when fewer than 2 observations or when the variance term is not positive.
 */
export function probabilisticSharpeRatio(input: {
  readonly sharpe: number;
  readonly benchmarkSharpe: number;
  readonly observations: number;
  readonly skewness: number;
  readonly kurtosis: number;
}): number {
  const { sharpe, benchmarkSharpe, observations, skewness, kurtosis } = input;
  if (!(observations >= 2)) return Number.NaN;
  const v = 1 - skewness * sharpe + ((kurtosis - 1) / 4) * sharpe * sharpe;
  if (!(v > 0)) return Number.NaN;
  return normalCdf(((sharpe - benchmarkSharpe) * Math.sqrt(observations - 1)) / Math.sqrt(v));
}

/**
 * Expected maximum Sharpe among `trials` independent variants with zero true
 * Sharpe whose estimated Sharpes have variance `sharpeVariance` (the False
 * Strategy Theorem). 0 for a single trial.
 */
export function expectedMaxSharpe(trials: number, sharpeVariance: number): number {
  if (!(trials >= 1) || !(sharpeVariance >= 0)) return Number.NaN;
  if (trials === 1) return 0;
  const g = EULER_MASCHERONI;
  return Math.sqrt(sharpeVariance) * ((1 - g) * inverseNormalCdf(1 - 1 / trials) + g * inverseNormalCdf(1 - 1 / (trials * Math.E)));
}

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

export function deflatedSharpeRatio(input: DeflatedSharpeInput): DeflatedSharpeResult {
  const m = computeReturnMoments(input.returns);
  const trialSharpeVariance = input.trialSharpeVariance ?? (m.count > 1 ? 1 / (m.count - 1) : Number.NaN);
  const benchmarkSharpe = expectedMaxSharpe(input.trials, trialSharpeVariance);
  const base = { sharpe: m.sharpe, observations: m.count, skewness: m.skewness, kurtosis: m.kurtosis };
  return {
    observations: m.count,
    sharpe: m.sharpe,
    skewness: m.skewness,
    kurtosis: m.kurtosis,
    trials: input.trials,
    trialSharpeVariance,
    benchmarkSharpe,
    psr: probabilisticSharpeRatio({ ...base, benchmarkSharpe: 0 }),
    dsr: Number.isFinite(benchmarkSharpe) ? probabilisticSharpeRatio({ ...base, benchmarkSharpe }) : Number.NaN,
  };
}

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

export class PboInputError extends Error {}

function blockSharpe(series: readonly number[], blocks: readonly number[], blockSize: number, offset: number): number {
  let n = 0;
  let sum = 0;
  let sumSq = 0;
  for (const b of blocks) {
    const start = offset + b * blockSize;
    for (let i = start; i < start + blockSize; i++) {
      const r = series[i] ?? 0;
      n++;
      sum += r;
      sumSq += r * r;
    }
  }
  const mean = sum / n;
  const variance = n > 1 ? (sumSq - n * mean * mean) / (n - 1) : 0;
  return variance > 1e-24 ? mean / Math.sqrt(variance) : 0;
}

function combinations(n: number, k: number): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const rec = (start: number) => {
    if (cur.length === k) {
      out.push(cur.slice());
      return;
    }
    for (let i = start; i <= n - (k - cur.length); i++) {
      cur.push(i);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

/** PBO via CSCV, with Sharpe ratio as the performance measure. Deterministic: ties go to the lowest variant index. */
export function probabilityOfBacktestOverfitting(input: PboInput): PboResult {
  const blocks = input.blocks ?? 16;
  const variants = input.variants;
  if (!Number.isInteger(blocks) || blocks < 2 || blocks % 2 !== 0) throw new PboInputError("blocks must be an even integer >= 2");
  if (blocks > 20) throw new PboInputError("blocks must be <= 20 (C(20,10) = 184,756 splits)");
  if (variants.length < 2) throw new PboInputError("at least 2 variants are needed");
  const length = variants[0]?.length ?? 0;
  if (variants.some((v) => v.length !== length)) throw new PboInputError("every variant must have the same number of periods");
  if (variants.some((v) => v.some((r) => !Number.isFinite(r)))) throw new PboInputError("returns must be finite numbers");
  const blockSize = Math.floor(length / blocks);
  if (blockSize < 2) throw new PboInputError(`need at least ${2 * blocks} periods for ${blocks} blocks`);
  const offset = length - blockSize * blocks;

  const all = Array.from({ length: blocks }, (_, i) => i);
  const splits = combinations(blocks, blocks / 2);
  const logits: number[] = [];
  let overfit = 0;
  const n = variants.length;
  for (const isBlocks of splits) {
    const inIs = new Set(isBlocks);
    const oosBlocks = all.filter((b) => !inIs.has(b));
    let best = 0;
    let bestIs = Number.NEGATIVE_INFINITY;
    const oos: number[] = new Array<number>(n).fill(0);
    for (let j = 0; j < n; j++) {
      const series = variants[j] ?? [];
      const isPerf = blockSharpe(series, isBlocks, blockSize, offset);
      if (isPerf > bestIs) {
        bestIs = isPerf;
        best = j;
      }
      oos[j] = blockSharpe(series, oosBlocks, blockSize, offset);
    }
    // rank of the IS winner among OOS performances, 1 = worst; ties share the average rank
    const target = oos[best] ?? 0;
    let below = 0;
    let equal = 0;
    for (const v of oos) {
      if (v < target) below++;
      else if (v === target) equal++;
    }
    const rank = below + (equal + 1) / 2;
    const omega = rank / (n + 1);
    const logit = Math.log(omega / (1 - omega));
    logits.push(logit);
    if (logit <= 0) overfit++;
  }
  const sorted = logits.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const medianLogit = sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  return { pbo: overfit / splits.length, splits: splits.length, variants: n, blocks, periodsUsed: blockSize * blocks, medianLogit };
}
