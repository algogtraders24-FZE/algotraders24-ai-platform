// scripts/seed-support-kb.ts
// Sprint CS1 - bootstrap the platform's SUPPORT knowledge corpus.
//
// Creates a small starter set of `scope = "support"` Knowledge rows across the
// CS1.2 D3 domains (FAQ / products / billing / credits / purchases / licenses /
// troubleshooting / policies / verified resolutions), publishes each through
// the EXISTING K-series flow (KnowledgeService.create -> publishKnowledge ->
// markActive + IngestionService chunk + embed), so the Support Agent's
// `support.knowledge_search` tool has real, governed material to cite.
//
// Idempotent: rows previously seeded by this script (source = SEED_MARKER) are
// hard-deleted (chunks + embeddings cascade) and recreated, so re-running
// always converges to the current content below.
//
// Run: npm run seed:support-kb
//
// NOTE (CS1.1): this is a BOOTSTRAP. Production support-corpus authoring should
// go through the K4 Governance approval path once it exists; a seed script
// calling markActive() directly is the same latitude prisma/seed.ts already
// takes for every other table.

import { prisma } from "../lib/prisma";
import {
  createKnowledgeService,
  publishKnowledge,
  realIngestionPort,
} from "../services/knowledge-loop/knowledge";

import { DOCS, SEED_MARKER, publishText } from "../services/support/support-kb-docs";

async function resolveActor(): Promise<{ id: string; email: string }> {
  const admin = await prisma.user.findFirst({
    where: { role: "admin", deletedAt: null },
    orderBy: { createdAt: "asc" },
  });
  if (admin) return { id: admin.id, email: admin.email };
  const anyUser = await prisma.user.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: "asc" } });
  if (anyUser) return { id: anyUser.id, email: anyUser.email };
  const created = await prisma.user.create({
    data: { email: "support-kb-author@algotraders24.ai", name: "Support KB Author", role: "admin", emailVerified: true },
  });
  return { id: created.id, email: created.email };
}

async function main(): Promise<void> {
  console.log("\nCS1 - seeding the SUPPORT knowledge corpus\n");
  const actor = await resolveActor();
  console.log(`  author/actor: ${actor.email}`);

  // idempotency: drop prior seed rows (chunks + embeddings cascade on delete).
  const prior = await prisma.knowledge.findMany({
    where: { scope: "support", source: SEED_MARKER },
    select: { id: true },
  });
  if (prior.length > 0) {
    await prisma.knowledge.deleteMany({ where: { id: { in: prior.map((p) => p.id) } } });
    console.log(`  removed ${prior.length} previously-seeded support row(s)`);
  }

  const service = await createKnowledgeService({ withRetrievalCache: false });
  const ingestion = realIngestionPort();

  let ok = 0;
  let reindex = 0;
  for (const doc of DOCS) {
    const draft = await service.create({
      userId: actor.id,
      title: doc.title,
      description: doc.canonicalQuestion,
      category: doc.category,
      canonicalQuestion: doc.canonicalQuestion,
      canonicalAnswer: doc.body,
      knowledgeType: doc.knowledgeType,
      scope: "support",
      visibility: doc.visibility,
      source: SEED_MARKER,
      sourceType: "admin_authored",
      provenance: { origin: "admin-authored", createdBy: actor.id, createdAt: new Date().toISOString() },
      confidence: 0.9,
      freshnessClass: "PERIODIC",
      freshnessReviewEveryDays: 90,
    });

    const res = await publishKnowledge(service, ingestion, {
      knowledgeId: draft.id,
      actorId: actor.id,
      body: publishText(doc),
      confidence: 0.9,
    });
    ok += 1;
    if (res.reindexNeeded) reindex += 1;
    console.log(
      `  + ${doc.knowledgeType.padEnd(8)} ${doc.title}  ->  ${res.ingestion.chunksCreated} chunk(s), ` +
        `${res.ingestion.embeddingsStored} embedded${res.reindexNeeded ? " (REINDEX NEEDED)" : ""}`,
    );
  }

  console.log(`\n  ${ok}/${DOCS.length} support rows active.` + (reindex > 0 ? ` ${reindex} need re-embedding (provider issue).` : ""));
  console.log("  Support Agent retrieval: searchSimilar({ scopes: ['support'], visibilities: ['public','customer'] })\n");
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("seed-support-kb failed:", err);
  try { await prisma.$disconnect(); } catch { /* ignore */ }
  process.exit(1);
});
