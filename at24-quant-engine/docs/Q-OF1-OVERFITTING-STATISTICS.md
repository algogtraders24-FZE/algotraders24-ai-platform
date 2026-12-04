# Q-OF1 — Backtest-overfitting statistics (DSR + PBO)

**Status:** Implemented. `src/domain/overfitting.ts`, tests in `test/overfitting.test.ts`. Removes "PBO, DSR" from the
blueprint's deferred list; CPCV and a Monte Carlo engine stay deferred.

## What ships

| Function | Source | Answers |
|---|---|---|
| `probabilisticSharpeRatio` | Bailey & López de Prado (2012/2014) | P(true Sharpe > benchmark) given T, skew, kurtosis |
| `expectedMaxSharpe` | False Strategy Theorem | Sharpe expected from luck alone after N tries |
| `deflatedSharpeRatio` | Bailey & López de Prado, *The Deflated Sharpe Ratio* (2014) | PSR against that luck benchmark |
| `probabilityOfBacktestOverfitting` | Bailey, Borwein, López de Prado & Zhu, *The Probability of Backtest Overfitting* (2017), CSCV | share of IS/OOS splits where the IS winner lands at or below the OOS median |

All Sharpe ratios are per observation (per trade or per bar), never annualized. Everything is pure and deterministic:
no I/O, no `Math.random`, PBO ties go to the lowest variant index.

When the trial-Sharpe variance is unknown, `deflatedSharpeRatio` uses `1 / (T - 1)`, the sampling variance of a Sharpe
estimate when every trial is pure noise.

## First consumer: seller report check (marketplace)

`frontend/lib/marketplace/overfitCheck.ts` (policy, browser-safe) + `frontend/services/marketplace/overfitCheckCompute.ts`
(math, server only). The VPS report worker now also sends `tradeProfits` (net profit per closed trade, ≤ 12,000); the
complete route recomputes the DSR check itself (a posted `overfit` object is ignored) and stores only the summary.

- Assumed trials: **1,000** (the seller never says how many optimizer passes they ran).
- Pass: DSR ≥ **0.95** with ≥ **100** trades, AND the report reconciles with its own summary.
- Shown as "Passed overfit check" on the card and listing, inside "Checked from the seller's report". It is **not** a
  Trust State and never implies VALIDATED (SELLER-SELF-SERVE-SPEC §2 rule; M0.1 principles 8 and 11).

PBO needs the return series of every variant tried, which a seller report does not contain. It is ready for the
optimization experiments (P4.9), which do keep every candidate's run; wiring it there is a separate change.
