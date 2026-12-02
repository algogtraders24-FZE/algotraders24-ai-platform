// scripts/create-at24-hedge-ea-listing.ts
// AT24 Hedge EA - gold breakout EA (MT5). Usage:
//   npx tsx scripts/create-at24-hedge-ea-listing.ts            -> creates/updates the listing as DRAFT (not visible)
//   npx tsx scripts/create-at24-hedge-ea-listing.ts --publish  -> also sets publicationState PUBLISHED (owner decision)
//
// Evidence status (2026-12-02): the platform's own M3-M7 chain ran on the one Strategy Tester report: M3 VERIFIED, M4 PASS (regime coverage and parameter sensitivity INCONCLUSIVE), M5 PARTIAL, M7 trust LIMITED; later the same day equity curve and regime tags were added and M5 became COMPLETE, M7 VALIDATED. The only evidence is one
// Strategy Tester report, so the description says exactly what was verified and what was not, labels every number
// as a simulated backtest, discloses its limits (31 % real ticks, zero commission, profit concentrated in three
// months, no news filter in the tester, correlated orders) and never touches trustState.
// The EA itself carries the AT24 licence gate (one key = one trading account; the Strategy Tester needs no key).
//
// The customer download is a .zip (EA + safe-start preset + tested settings + setup guide) stored as
// private-releases/<releaseId>.zip and served by the licensed download route.
import "dotenv/config";
import { readFile, mkdir, copyFile, writeFile } from "fs/promises";
import { createHash } from "crypto";
import path from "path";
import { prisma } from "../lib/prisma";

const SELLER_EMAIL = "algogtraders24@gmail.com";
const TRADING_SYSTEM_ID = "AT24-HEDGE-EA"; // must equal AT24_PRODUCT_ID inside the EA
const VERSION = "1.11";
const PRICE_USD = 999; // set by the owner (2026-12-02)
const SLUG = "at24-hedge-ea-xauusd";
const TITLE = "AT24 Hedge EA";
const ROOT = path.join(__dirname, "..", "..", "ea-research", "marketplace-research", "m18-at24-hedge-ea");
const RELEASES_DIR = path.join(__dirname, "..", "private-releases");

const FIRST_SENTENCE = "AT24 Hedge EA is a gold (XAUUSD) breakout Expert Advisor for MetaTrader 5 with a multi-order cluster, built-in risk limits and a live dashboard.";

const DESCRIPTION = `${FIRST_SENTENCE} Every limit is an input you control, and open trades keep being managed in every situation.

What you get
- A cluster of up to five orders per signal, each with its own take profit (needs a hedging account; on a netting account the EA reduces the cluster to one order and says so in the Experts log).
- Limits you set: maximum open positions and lots, a daily loss limit, a spread limit, trading windows and Friday flat (no new entries late on Friday, positions closed before the weekend).
- A news filter that uses the economic calendar of MetaTrader itself and pauses new entries around high-importance events of the currency you choose. It cannot run in the Strategy Tester.
- A trailing stop that keeps managing open positions in every session, at any spread and during news.
- A live on-chart dashboard (wide, at the bottom of the chart, refreshed every second): account, daily drawdown against your limit, open positions, what the EA is watching, and the reason whenever entries are off. It is switched off in the Strategy Tester by default.
- Licence key: one key works for one trading account. The Strategy Tester needs no key.
- A safe-start preset (0.01 lot per order), the tested settings and a step-by-step setup guide in the download.

Start the safe way
Load the included "SafeStart 0.01 lot" preset on a DEMO account, run it on XAUUSD and watch the dashboard for a few weeks before you change anything. Check the lot size against your balance: in the simulated runs below the balance fell by roughly a quarter to 40 percent in the early period at 0.10 lot per order on a 1,000 start.

Simulated backtests (not live results): XAUUSD, H1 data, 1 Jan 2025 to 27 Oct 2026, 1,000 USD start, 0.10 lot per order (the included tested preset).
- MetaTrader "Every tick" model, 155 million generated ticks (AT24's own run): net profit +67,866, profit factor 2.40, 9,203 orders, about 74% of orders profitable, relative drawdown 24.3% of balance and 26.4% of equity.
- The original Strategy Tester report that the platform verified (build 6230, IC Markets demo, 31% real ticks): net profit +40,333.80, profit factor 1.73, 9,050 orders from 1,819 entry signals (about five orders per signal), about 68% of orders profitable, 18 of 22 months positive. Maximum balance drawdown 2,177 (5.45%); relative drawdown 39.96% of balance and 49.75% of equity, mostly in the first month while the balance was still 1,000.
Limits of this test, please read them: the history quality was only 31% real ticks; the report shows zero commission, so real costs would lower the result; about 52% of the net profit came from three months (January to March 2026) of a strong gold rally; the first test covers one market period on one broker feed (a second test on 2024 follows below); the news filter was not active because the Strategy Tester has no economic calendar; and the orders of one signal move together, so the 9,050 orders are not 9,050 independent trades.

Second test, same settings, another year (AT24's own simulated run): XAUUSD H1, 1 Jan to 31 Dec 2024, 1,000 USD start, 0.10 lot per order, MetaTrader "Every tick" model with generated ticks. Result: net profit +2,265.86 and profit factor 1.20 over 1,824 orders, about 70% of them profitable, with profit in 5 of the 12 months. The relative balance drawdown was 71.5% (the balance is small at the start, so a few losing days weigh a lot), which is why the safe-start preset uses 0.01 lot. Results depend on how the ticks are modelled, so run your own test with real ticks and commission.

What was verified: the EA compiles with 0 errors and 0 warnings in the real MetaEditor, and the Strategy Tester runs above completed.
Not verified: live-money use; a forward test; other brokers, instruments or market periods; the news filter on a live terminal; the licence check on every terminal.

Trust Status: VALIDATED. The platform verified that the evidence file matches the Strategy Tester report, its validation checks passed, and its risk analysis is complete: drawdown and recovery were measured on an equity curve rebuilt from real 15-minute price bars between each order's own entry and exit, and every order was tagged with one of four market regimes (profit came mostly from trending and ranging high-volatility phases, and almost none from trending low-volatility phases). Validated means the evidence is consistent and complete; it is not a performance claim, and the sample is still a single backtest on one broker feed with zero commission. It is not an endorsement of future results. Run your own backtest with real ticks and commission and a demo forward test first. Requires a hedging MT5 account. Gold is volatile and trading leveraged products is risky; simulated or past results do not guarantee future results. Not financial advice.`;

// ---- listing-rule checks (frontend/docs/LISTING-CHECKLIST.md) ----
function check() {
  const problems: string[] = [];
  if (TITLE.length > 40) problems.push(`title too long (${TITLE.length})`);
  if (FIRST_SENTENCE.length < 70 || FIRST_SENTENCE.length > 155) problems.push(`first sentence ${FIRST_SENTENCE.length} chars (need 70-155)`);
  const banned = [/guarantee[ds]?\b(?! future)/i, /risk[- ]free/i, /passive income/i, /\bRSI\b/, /\bATR\b/, /\bEMA\b/, /\bSMA\b/, /stop loss of \d+/i, /\d+ ?points/i];
  for (const re of banned) if (re.test(DESCRIPTION)) problems.push(`description matches ${re}`);
  if (!/not financial advice/i.test(DESCRIPTION)) problems.push("missing 'not financial advice'");
  if (!/simulated backtest/i.test(DESCRIPTION)) problems.push("backtest numbers must be labelled");
  if (problems.length) throw new Error("Listing rule check failed: " + problems.join("; "));
}

async function main() {
  check();
  const publish = process.argv.includes("--publish");

  const seller = await prisma.user.findFirst({ where: { email: SELLER_EMAIL }, select: { id: true } });
  if (!seller) throw new Error(`No User found for ${SELLER_EMAIL}`);

  const versionId = `${TRADING_SYSTEM_ID}-v${VERSION}`;
  const zipName = `AT24_Hedge_EA_v${VERSION}_package.zip`;
  const bytes = await readFile(path.join(ROOT, zipName));
  const artifactHash = createHash("sha256").update(bytes).digest("hex");

  await mkdir(RELEASES_DIR, { recursive: true });
  const release = await prisma.releaseArtifact.upsert({
    where: { tradingSystemId_versionId_platform_artifactHash: { tradingSystemId: TRADING_SYSTEM_ID, versionId, platform: "MT5", artifactHash } },
    create: { tradingSystemId: TRADING_SYSTEM_ID, versionId, platform: "MT5", artifactVersion: `v${VERSION}`, artifactHash, releaseStatus: "PUBLISHED" },
    update: { releaseStatus: "PUBLISHED" },
  });
  await writeFile(path.join(RELEASES_DIR, `${release.id}.zip`), bytes);
  await writeFile(path.join(RELEASES_DIR, `${release.id}.filename.txt`), zipName, "utf-8");

  const tags = ["gold", "xauusd", "breakout", "dashboard", "news-filter", "risk-limits", "licensed", "mt5"];
  const listing = await prisma.marketplaceListing.upsert({
    where: { slug: SLUG },
    create: {
      sellerId: seller.id, slug: SLUG, title: TITLE, description: DESCRIPTION,
      media: [], pricing: { model: "one_time", amount: PRICE_USD, currency: "USD" },
      category: "Breakout", platformTag: "MT5", assetTag: "Gold", tags,
      tradingSystemId: TRADING_SYSTEM_ID, versionId,
      publicationState: "DRAFT",
    },
    update: { title: TITLE, description: DESCRIPTION, tags, versionId, tradingSystemId: TRADING_SYSTEM_ID, pricing: { model: "one_time", amount: PRICE_USD, currency: "USD" } },
  });

  const mediaDir = path.join(__dirname, "..", "public", "marketplace", listing.id);
  await mkdir(mediaDir, { recursive: true });
  await copyFile(path.join(ROOT, "branding", "at24-hedge-ea-icon.svg"), path.join(mediaDir, "icon.svg"));
  await copyFile(path.join(ROOT, "branding", "at24-hedge-ea-banner.svg"), path.join(mediaDir, "banner.svg"));
  const media = [`/marketplace/${listing.id}/icon.svg`, `/marketplace/${listing.id}/banner.svg`];

  const saved = await prisma.marketplaceListing.update({
    where: { id: listing.id },
    data: publish ? { media, publicationState: "PUBLISHED" } : { media },
  });

  console.log("Listing:", saved.id, saved.slug, "| publicationState:", saved.publicationState, "| trustState:", saved.trustState ?? "(none)");
  console.log("Release:", release.id, "sha256", artifactHash);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
