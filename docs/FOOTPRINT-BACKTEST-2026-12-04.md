# Crypto Flow footprint signals on BTC and ETH: backtest (2026-12-04)

**Short answer: none of the 4 footprint signals shows an edge on H1 or H4.** The strongest result has t = 1.61, far below the bar of 3.3, and most rows lose about the fee.

## What was tested
Real footprint from every trade: Binance public aggregate-trade files (spot, with the aggressor side), 2026-08-06 to 2026-12-03 (120 days).
BTCUSDT 114.8 million trades, ETHUSDT 86.2 million trades, no missing days. Price levels of 0.05 % per UTC day; H1 footprints, H4 by adding four H1.

Rules were fixed in code (`frontend/services/crypto-flow/footprint-signals.ts`) before the run:

| Signal | Rule | Trade |
|---|---|---|
| Stacked imbalance | 3+ consecutive levels where buyers lifted at least 3x what sellers hit one level below (diagonal), on non-thin levels | with the stack |
| POC shift | the candle's busiest price (POC) is above the previous candle's high (or below its low) | with the shift |
| Level absorption | 25 %+ of the candle's volume was selling in its lowest 3 levels, yet it closed in the upper half (or the mirror at the high) | reversal |
| Delta divergence | new high above the previous candle, net selling, close back below the previous high (or mirror) | reversal |

Scoring exactly as the volume signals: H1 after 4h / 24h / 72h, H4 after 24h / 3d / 7d, 0.2 % fees, market drift removed, t over day (or horizon) blocks, last third (from 2026-11-03) as new data. Pass: t >= 3.3, new-data t >= 2, profit after fees in both parts.

## Result

| TF | Signal | After | Signals | Win rate | Avg after fees | t | Verdict |
|---|---|---|---|---|---|---|---|
| H1 | Stacked imbalance | 4h | 179 | 49.2 % | -0.20 % | 0.21 | No edge |
| H1 | Stacked imbalance | 24h | 178 | 47.2 % | -0.26 % | 0.24 | No edge |
| H1 | Stacked imbalance | 72h | 176 | 51.7 % | -0.01 % | 0.29 | No edge |
| H1 | POC shift | 4h | 1,003 | 49.0 % | -0.20 % | 0.24 | No edge |
| H1 | POC shift | 24h | 994 | 48.0 % | -0.07 % | 1.24 | No edge |
| H1 | POC shift | 72h | 974 | 48.5 % | -0.02 % | 0.90 | No edge |
| H1 | Level absorption | 4h | 233 | 55.4 % | -0.18 % | 0.49 | No edge |
| H1 | Level absorption | 24h | 233 | 50.6 % | -0.18 % | 0.20 | No edge |
| H1 | Level absorption | 72h | 232 | 47.8 % | -0.57 % | -1.29 | No edge |
| H1 | Delta divergence | 4h | 714 | 50.7 % | -0.17 % | 1.19 | No edge |
| H1 | Delta divergence | 24h | 711 | 47.3 % | -0.25 % | -0.57 | No edge |
| H1 | Delta divergence | 72h | 699 | 51.2 % | -0.04 % | 1.16 | No edge |
| H4 | Stacked imbalance | 24h | 32 | 50.0 % | +0.35 % | 0.36 | No edge |
| H4 | Stacked imbalance | 3d / 7d | 31 / 28 | 48 / 36 % | +0.35 / +0.13 % | 0.24 / 0.28 | Too few |
| H4 | POC shift | 24h | 351 | 49.3 % | +0.10 % | 1.61 | No edge |
| H4 | POC shift | 3d | 346 | 49.1 % | -0.06 % | 0.75 | No edge |
| H4 | POC shift | 7d | 332 | 47.3 % | +0.06 % | 0.38 | Too few periods |
| H4 | Level absorption | all | 16 | - | - | - | Too few |
| H4 | Delta divergence | 24h | 263 | 52.1 % | -0.27 % | -0.05 | No edge |
| H4 | Delta divergence | 3d | 258 | 51.9 % | -0.13 % | 0.34 | No edge |
| H4 | Delta divergence | 7d | 246 | 48.4 % | -0.01 % | 0.58 | Too few periods |

## Reading it
- Win rates sit at 47-55 %, the same as a coin toss, and the average move is smaller than the fee.
- H1 level absorption wins 55 % at 4h, but the wins are small (-0.18 % after fees) and the new-data part is worse (t -1.64).
- H4 POC shift is the "best" (+0.10 % after fees at 24h, t 1.61) and is not significant; it would need far more data to mean anything.
- Limits: 120 days and 2 coins only; footprint on candles of an hour or more blurs the fine structure that scalpers read on seconds-to-minutes charts. That shorter timeframe was not tested at the owner's request (H1/H4 only).

## Conclusion across all three tests (5-minute, H1/H4 volume, H1/H4 footprint)
Volume and order-flow rules on their own did not predict BTC/ETH/top-coin moves after fees on this history. The live record (flow_volume_signals, Crypto Flow page) keeps scoring the volume signals on new data.

Re-run: `cd frontend && npx tsx scripts/backtest-footprint-signals.ts 120 BTCUSDT,ETHUSDT` (about 2 GB download).
