// scripts/apply-gold-trinity-trust.ts
// Applies the Trust State of the real M2-M7 chain (loaded with load-marketplace-evidence.ts) to the Gold Trinity listing,
// adds the backtest facts to the description and removes claims about features that do not work in v1.00
// (max trades per day, dashboard trade statistics: the EA never calls HistorySelect). publicationState is not touched.
//   npx tsx scripts/apply-gold-trinity-trust.ts
import "dotenv/config";
import { prisma } from "../lib/prisma";
import { runIngestionPipeline } from "../services/marketplace/factory/ingestion";

const SLUG = "at24-gold-trinity-ea";
const MARK = "BACKTEST AND TRUST STATUS";
const BACKTEST = `\n\n${MARK}\n\nStrategy Tester, XAUUSD M15, 2025.01.01 - 2026.12.01, 10,000 USD deposit, 1:500, 0.01 lot, IC Markets demo data: net profit 22,883 USD, profit factor 1.10, maximum equity drawdown 24.6 percent, 29,479 trades, 52 percent profitable. Only 34 percent of the period had real ticks (from April 2026); in that part alone the profit factor was 1.05, a thin margin that higher spread or slippage can remove. Platform Trust State: LIMITED (the risk analysis is incomplete). A smaller account with the same lot has a much larger drawdown in percent. Backtests do not predict future results.`;

function clean(d: string): string {
  return d
    .replace("Spread limit, weekend pause, maximum trades per day.", "Spread limit and weekend pause.")
    .replace("magic number, maximum trades per day, dashboard", "magic number, dashboard")
    .replace("drawdown, win rate, number of trades and spread.", "drawdown and spread.")
    .replace("Module and shield status, last five trades, Pause and Close all buttons.", "Module and shield status, Pause and Close all buttons.");
}

async function main() {
  const listing = await prisma.marketplaceListing.findFirst({ where: { slug: SLUG, deletedAt: null } });
  if (!listing?.tradingSystemId || !listing.versionId) throw new Error(`No listing / version for slug ${SLUG}`);
  let description = clean(listing.description);
  if (!description.includes(MARK)) description += BACKTEST;
  if (/maximum trades per day|win rate|last five trades/i.test(description)) throw new Error("a claim to remove is still in the description");
  const ingestion = await runIngestionPipeline({
    title: listing.title, description, platformTag: listing.platformTag,
    tradingSystemId: listing.tradingSystemId, versionId: listing.versionId,
  });
  if (ingestion.failedAt) throw new Error(`Ingestion failed at ${ingestion.failedAt}: ${JSON.stringify(ingestion.stages)}`);
  const updated = await prisma.marketplaceListing.update({
    where: { id: listing.id },
    data: {
      description,
      evidenceId: ingestion.evidenceId, evidenceHash: ingestion.evidenceHash,
      validationId: ingestion.validationId, validationHash: ingestion.validationHash,
      riskAnalysisId: ingestion.riskAnalysisId, riskAnalysisHash: ingestion.riskAnalysisHash,
      trustState: ingestion.trustState, trustReasonCode: ingestion.trustReasonCode,
      trustExplanation: ingestion.trustExplanation ?? "", trustStatusId: ingestion.trustStatusId,
      lastEvidenceAt: ingestion.lastEvidenceAt ? new Date(ingestion.lastEvidenceAt) : null,
    },
  });
  console.log(updated.slug, "|", updated.publicationState, "|", updated.trustState, updated.trustReasonCode);
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
