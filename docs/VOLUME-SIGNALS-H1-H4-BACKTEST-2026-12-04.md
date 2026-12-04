# Crypto Flow volume signals on H1 and H4: backtest (2026-12-04)

**Short answer: none of the 4 volume signals shows a real edge on H1 or H4.** Some rows show a profit, but the test shows it comes from the market's general rise, or it is too weak and inconsistent to trust.

## What was tested
Rules were fixed in code (`frontend/services/crypto-flow/volume-signals.ts`) before the test was run, and not changed after. A first 5-minute version (180 days) also showed no edge and was dropped at the owner's request.

| Signal | Rule (H1 / H4 candles) | Trade |
|---|---|---|
| Volume spike | candle volume 4x the median (H1: last 7 days, H4: last 30 days), buyers or sellers at least 60/40 | with the aggressors |
| Breakout on volume | close beyond the 7-day (H1) / 30-day (H4) high or low, volume 2x | with the break |
| CVD divergence | new 24-candle closing high while those 24 candles were net selling (or low with net buying) | reversal |
| Absorption | volume 3x, aggressors clear, candle range not bigger than normal | against the aggressors |

Outcome after: H1 4h / 24h / 72h; H4 24h / 3 days / 7 days. Fees 0.2 % per trade. Same signal on the same coin within 4h (H1) / 8h (H4) counted once.

Data: H1 2024-12-04 to 2026-12-04 (2 years), H4 2022-12-05 to 2026-12-04 (4 years). 11 coins: BTC, ETH, BNB, XRP, SOL, TRX, HYPE (since listing), DOGE, LINK, ADA, PAXG. Gold and silver perpetuals could not be downloaded.
The last third of each period is the "new data" check (H1 from 2026-04-07, H4 from 2025-08-14).

To pass, a signal needed: t >= 3.3 overall after removing the market's own drift (24 combinations tested at once), t >= 2 on the new-data third, and profit after fees in both the old and new part.

## Result

| TF | Signal | After | Signals | Win rate | Avg after fees | t | Verdict |
|---|---|---|---|---|---|---|---|
| H1 | Volume spike | 4h | 1,512 | 47.2 % | -0.22 % | -1.78 | No edge |
| H1 | Volume spike | 24h | 1,501 | 51.0 % | -0.02 % | 0.67 | No edge |
| H1 | Volume spike | 72h | 1,490 | 48.4 % | -0.21 % | -0.54 | No edge |
| H1 | Breakout | 4h | 2,444 | 48.0 % | -0.13 % | -4.30 | No edge |
| H1 | Breakout | 24h | 2,438 | 48.4 % | -0.14 % | -2.88 | No edge |
| H1 | Breakout | 72h | 2,422 | 47.2 % | -0.26 % | -2.12 | No edge |
| H1 | CVD divergence | 4h | 1,585 | 51.0 % | -0.24 % | 0.05 | No edge |
| H1 | CVD divergence | 24h | 1,584 | 50.2 % | -0.36 % | -1.24 | No edge |
| H1 | CVD divergence | 72h | 1,572 | 50.1 % | -0.23 % | 0.03 | No edge |
| H1 | Absorption | 4h | 175 | 48.0 % | -0.16 % | 0.50 | No edge |
| H1 | Absorption | 24h | 175 | 48.6 % | +0.02 % | 1.68 | No edge |
| H1 | Absorption | 72h | 174 | 52.3 % | +0.25 % | 2.23 | No edge |
| H4 | Volume spike | 24h | 205 | 44.9 % | -0.53 % | -1.68 | No edge |
| H4 | Volume spike | 3d | 205 | 41.0 % | -0.91 % | -2.21 | No edge |
| H4 | Volume spike | 7d | 205 | 42.9 % | -0.77 % | -1.16 | No edge |
| H4 | Breakout | 24h | 1,313 | 48.3 % | +0.20 % | -0.04 | No edge |
| H4 | Breakout | 3d | 1,309 | 50.2 % | +0.66 % | -1.75 | No edge |
| H4 | Breakout | 7d | 1,307 | 51.3 % | +1.70 % | 0.06 | No edge |
| H4 | CVD divergence | 24h | 611 | 51.1 % | -0.38 % | -1.76 | No edge |
| H4 | CVD divergence | 3d | 611 | 47.6 % | -0.55 % | -1.77 | No edge |
| H4 | CVD divergence | 7d | 608 | 47.5 % | -0.44 % | -0.64 | No edge |
| H4 | Absorption | 24h / 3d / 7d | 21 | - | - | - | Too few signals |

## Reading it
- **H4 breakout looks profitable (+1.7 % after 7 days) but is not an edge.** After removing what an average random entry in the same direction earned in that period (t about 0), nothing is left: the profit is the market trend, not the signal.
- **H1 absorption at 72h (+0.25 %, t 2.23)** is the closest to something, but it is below the bar, weaker in the new-data third (t 1.36), based on only 174 signals, and mixed by coin (SOL, HYPE, ADA up; XRP, ETH, DOGE down). Worth watching in the live record, not trading.
- **H1 breakout is reliably slightly wrong at 4h (t -4.30)**, but it fails on the new-data check for a reversed trade after fees, so it is not usable reversed either.
- **Per coin**, results are mixed for every signal (for example H4 breakout at 3 days: 7 of 11 coins positive, but HYPE -5.6 %, LINK, TRX negative). No signal is positive on most coins after drift.

## Next
- Live recording on H1 / H4 is built (PR 703): every new signal is saved and scored on real forward data and shown on the Crypto Flow page. It needs one new database table, not applied yet.
- Real footprint (price-level bid/ask, stacked imbalance) needs trade-level data; separate test, on hold until the owner decides.

Re-run: `cd frontend && npx tsx scripts/backtest-volume-signals.ts 730 1460` from a machine that reaches Binance.
