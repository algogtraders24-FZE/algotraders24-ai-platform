# Crypto Flow volume signals: 6-month backtest (2026-12-04)

**Short answer: none of the 4 volume signals made money on this history.** After 0.2 % round-trip fees every signal loses about 0.2 % per trade on average, and before fees the average move is about zero. Checked per coin for 7 coins: none is an exception.

## What was tested
Rules were fixed in code (`frontend/services/crypto-flow/volume-signals.ts`) before the test was run, and not changed after.
On Binance 5-minute bars (volume and buyer/seller aggressor volume per bar):

| Signal | Rule | Trade |
|---|---|---|
| Volume spike | volume 4x the 24h median, buyers or sellers at least 60/40 | with the aggressors |
| 24h breakout on volume | close beyond the 24h high/low, volume 2x | with the break |
| CVD divergence | new 4h closing high while 4h net selling (or low with net buying) | reversal |
| Absorption | volume 3x, aggressors clear, bar range not bigger than normal | against the aggressors |

Outcome: price change 1h, 4h and 24h after the signal close, in the signal direction. Same signal on the same coin within 1 hour counted once.

Data: 2026-06-07 to 2026-12-04 (180 days), 11 coins: BTC, ETH, BNB, XRP, SOL, TRX, HYPE (since listing), DOGE, LINK, ADA, PAXG. Gold and silver perpetuals (XAU, XAG) could not be downloaded in this run.
The last third (from 2026-10-05) is the "new data" check.

## Result

| Signal | After | Signals | Win rate | Avg before fees | Avg after fees | t (per day) | Verdict |
|---|---|---|---|---|---|---|---|
| Volume spike | 1h | 12,326 | 46.9 % | +0.00 % | -0.20 % | -0.58 | No edge |
| Volume spike | 4h | 12,319 | 48.2 % | -0.01 % | -0.21 % | -1.31 | No edge |
| Volume spike | 24h | 12,263 | 49.8 % | +0.02 % | -0.19 % | -0.40 | No edge |
| Breakout on volume | 1h | 4,234 | 44.1 % | +0.00 % | -0.20 % | 0.37 | No edge |
| Breakout on volume | 4h | 4,233 | 45.3 % | -0.05 % | -0.25 % | -2.51 | No edge |
| Breakout on volume | 24h | 4,225 | 48.3 % | -0.01 % | -0.21 % | -0.10 | No edge |
| CVD divergence | 1h | 4,471 | 53.7 % | +0.00 % | -0.20 % | -0.77 | No edge |
| CVD divergence | 4h | 4,470 | 53.2 % | +0.02 % | -0.18 % | -0.56 | No edge |
| CVD divergence | 24h | 4,446 | 51.3 % | -0.07 % | -0.27 % | -1.97 | No edge |
| Absorption | 1h | 3,724 | 49.8 % | -0.00 % | -0.20 % | -1.51 | No edge |
| Absorption | 4h | 3,722 | 48.7 % | -0.02 % | -0.22 % | -3.43 | No edge |
| Absorption | 24h | 3,719 | 48.8 % | -0.01 % | -0.21 % | 0.02 | No edge |

"t" uses one average per day (coins move together, so single trades are not independent) after removing plain market drift. A pass needed t >= 3 overall, t >= 2 on the new-data third, and profit after fees in both parts.
Absorption at 4h has t = -3.43 (it tends to go the wrong way), but it fails the new-data check (t = -1.61) and the reverse trade would still lose to fees, so it is not a usable "reverse" signal either.

Per coin at 4h: all 28 coin x signal combinations checked (ADA, BNB, BTC, DOGE, ETH, HYPE, LINK) are negative after fees (best: DOGE CVD divergence, -0.06 %). The per-coin rows for PAXG, SOL, TRX and XRP were not read in this run.

## What this means
- Volume and buy/sell pressure on 5-minute candles alone do not predict the next 1-24h on these coins. Win rates near 50 % and moves smaller than fees.
- CVD divergence wins slightly more often (53-54 %) but the wins are small; not enough to pay fees.
- The signals fire very often (spike: about 7 per coin per day). Stricter thresholds would fire less, but picking thresholds after seeing this result is curve fitting; any new rule needs its own fresh test.

## Next
- Live recording is built (PR): every new signal is saved and scored on real forward data, visible on the Crypto Flow page. Needs one new database table.
- Real footprint (price-level bid/ask, stacked imbalance) needs trade-level data: Binance trade files for BTC/ETH, 1-2 months, as a separate test.

Re-run: `cd frontend && npx tsx scripts/backtest-volume-signals.ts 180` from a machine that reaches Binance.
