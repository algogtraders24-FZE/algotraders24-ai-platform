import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeReturnMoments,
  deflatedSharpeRatio,
  expectedMaxSharpe,
  inverseNormalCdf,
  normalCdf,
  PboInputError,
  probabilisticSharpeRatio,
  probabilityOfBacktestOverfitting,
} from "../src/domain/overfitting.js";

const close = (actual: number, expected: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ""} expected ${expected} +/- ${tol}, got ${actual}`);

// Deterministic Mulberry32 + Box-Muller, so the tests never depend on Math.random.
function rng(seed: number) {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    const u = Math.max(uniform(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * uniform());
  };
}

test("normalCdf matches reference values (incl. tails)", () => {
  close(normalCdf(0), 0.5, 1e-15);
  close(normalCdf(1), 0.8413447460685429, 1e-13);
  close(normalCdf(-1.96), 0.024997895148220435, 1e-13);
  close(normalCdf(0.3), 0.6179114221889527, 1e-13);
  close(normalCdf(-6), 9.865876450376946e-10, 1e-20);
  close(normalCdf(5), 0.9999997133484281, 1e-13);
});

test("inverseNormalCdf inverts normalCdf", () => {
  close(inverseNormalCdf(0.99), 2.3263478740408408, 1e-10);
  close(inverseNormalCdf(0.5), 0, 1e-12);
  for (const p of [1e-9, 0.001, 0.02, 0.3, 0.7, 0.975, 0.999999]) close(normalCdf(inverseNormalCdf(p)), p, Math.max(1e-14, p * 1e-10), `p=${p}`);
  assert.ok(Number.isNaN(inverseNormalCdf(1.5)));
});

test("computeReturnMoments: hand-checked sample", () => {
  const m = computeReturnMoments([1, 2, 3, 4]);
  assert.equal(m.count, 4);
  assert.equal(m.mean, 2.5);
  close(m.stdDev, Math.sqrt(5 / 3), 1e-12);
  close(m.sharpe, 2.5 / Math.sqrt(5 / 3), 1e-12);
  close(m.skewness, 0, 1e-12);
  close(m.kurtosis, 1.64, 1e-12); // m4 / m2^2 = 2.5625 / 1.5625
  const flat = computeReturnMoments([2, 2, 2]);
  assert.equal(flat.sharpe, 0);
  assert.equal(flat.kurtosis, 3);
});

test("PSR: normal returns, SR 0.1 over 100 obs vs benchmark 0", () => {
  // z = 0.1 * sqrt(99) / sqrt(1 + 0.5 * 0.01) = 0.99251
  const psr = probabilisticSharpeRatio({ sharpe: 0.1, benchmarkSharpe: 0, observations: 100, skewness: 0, kurtosis: 3 });
  close(psr, normalCdf((0.1 * Math.sqrt(99)) / Math.sqrt(1.005)), 1e-15);
  close(psr, 0.8395, 1e-3);
  // negative skew and fat tails lower confidence
  const fat = probabilisticSharpeRatio({ sharpe: 0.1, benchmarkSharpe: 0, observations: 100, skewness: -1, kurtosis: 8 });
  assert.ok(fat < psr);
  assert.ok(Number.isNaN(probabilisticSharpeRatio({ sharpe: 0.1, benchmarkSharpe: 0, observations: 1, skewness: 0, kurtosis: 3 })));
});

test("expectedMaxSharpe: False Strategy Theorem reference value", () => {
  assert.equal(expectedMaxSharpe(1, 1), 0);
  close(expectedMaxSharpe(100, 1), 2.5306, 1e-3);
  close(expectedMaxSharpe(1000, 0.25), 0.5 * expectedMaxSharpe(1000, 1), 1e-12);
  assert.ok(expectedMaxSharpe(1000, 1) > expectedMaxSharpe(100, 1));
});

test("DSR: more trials -> lower DSR; trials = 1 equals PSR", () => {
  const g = rng(7);
  const returns = Array.from({ length: 500 }, () => 0.15 + g());
  const one = deflatedSharpeRatio({ returns, trials: 1 });
  close(one.dsr, one.psr, 1e-15);
  const many = deflatedSharpeRatio({ returns, trials: 100 });
  assert.ok(many.dsr < one.dsr);
  close(many.trialSharpeVariance, 1 / 499, 1e-15);
  close(many.benchmarkSharpe, expectedMaxSharpe(100, 1 / 499), 1e-15);
  assert.ok(many.sharpe > 0.05 && many.sharpe < 0.3, `sharpe ${many.sharpe}`);
});

test("DSR: a strong edge survives 100 trials, noise does not", () => {
  const g = rng(11);
  const edge = deflatedSharpeRatio({ returns: Array.from({ length: 1000 }, () => 0.25 + g()), trials: 100 });
  assert.ok(edge.dsr > 0.95, `edge dsr ${edge.dsr}`);
  const noise = deflatedSharpeRatio({ returns: Array.from({ length: 1000 }, () => g()), trials: 100 });
  assert.ok(noise.dsr < 0.5, `noise dsr ${noise.dsr}`);
});

test("PBO: pure-noise variants overfit about half the time (averaged over seeds)", () => {
  // One noise sample can land anywhere (the CSCV splits share data), so average several.
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  let sum = 0;
  for (const seed of seeds) {
    const g = rng(seed);
    const variants = Array.from({ length: 20 }, () => Array.from({ length: 400 }, () => g()));
    const r = probabilityOfBacktestOverfitting({ variants, blocks: 10 });
    assert.equal(r.splits, 252);
    assert.equal(r.periodsUsed, 400);
    sum += r.pbo;
  }
  const mean = sum / seeds.length;
  assert.ok(mean > 0.35 && mean < 0.65, `mean pbo ${mean}`);
});

test("PBO: one genuinely better variant -> PBO near 0", () => {
  const g = rng(5);
  const variants = Array.from({ length: 10 }, (_, j) => Array.from({ length: 640 }, () => (j === 3 ? 0.4 : 0) + g()));
  const r = probabilityOfBacktestOverfitting({ variants });
  assert.equal(r.splits, 12870);
  assert.ok(r.pbo < 0.05, `pbo ${r.pbo}`);
  assert.ok(r.medianLogit > 0);
});

test("PBO: deterministic and drops leading periods to fit equal blocks", () => {
  const g = rng(9);
  const variants = Array.from({ length: 4 }, () => Array.from({ length: 103 }, () => g()));
  const a = probabilityOfBacktestOverfitting({ variants, blocks: 4 });
  const b = probabilityOfBacktestOverfitting({ variants, blocks: 4 });
  assert.deepEqual(a, b);
  assert.equal(a.periodsUsed, 100);
});

test("PBO: rejects bad input", () => {
  assert.throws(() => probabilityOfBacktestOverfitting({ variants: [[1, 2, 3, 4]] }), PboInputError);
  assert.throws(() => probabilityOfBacktestOverfitting({ variants: [[1, 2], [1]], blocks: 2 }), PboInputError);
  assert.throws(() => probabilityOfBacktestOverfitting({ variants: [[1, 2, 3, 4], [1, 2, 3, 4]], blocks: 3 }), PboInputError);
  assert.throws(() => probabilityOfBacktestOverfitting({ variants: [[1, 2, 3], [1, 2, 3]], blocks: 2 }), PboInputError);
  assert.throws(() => probabilityOfBacktestOverfitting({ variants: [[1, Number.NaN, 3, 4], [1, 2, 3, 4]], blocks: 2 }), PboInputError);
});
