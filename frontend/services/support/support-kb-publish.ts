// services/support/support-kb-publish.ts
// CS2.2 - publish support articles (scope = "support") from support-kb-docs.ts.
// Shared by scripts/seed-support-kb.ts and the admin route
// app/api/private/admin/knowledge/support-articles/route.ts.
//
// Safe order for a refresh: the NEW row is created and made active first,
// and only then are older rows with the same title (same seed marker)
// removed, so the article never disappears from the chat mid-way.
import "server-only";

import { prisma } from "@/lib/prisma";
import {
  createKnowledgeService,
  publishKnowledge,
  realIngestionPort,
} from "@/services/knowledge-loop/knowledge";
import { DOCS, SEED_MARKER, publishText } from "@/services/support/support-kb-docs";

export interface PublishOutcome {
  title: string;
  status: "published" | "skipped-exists" | "failed";
  chunks?: number;
  embedded?: number;
  removedOld?: number;
  error?: string;
}

/** mode "missing": publish only articles not in the KB yet.
 *  mode "refresh": (re)publish exactly the given titles. */
export async function publishSupportArticles(opts: {
  actorId: string;
  mode: "missing" | "refresh";
  titles?: readonly string[];
}): Promise<PublishOutcome[]> {
  const wanted =
    opts.mode === "refresh" ? DOCS.filter((d) => (opts.titles ?? []).includes(d.title)) : [...DOCS];

  const existing = await prisma.knowledge.findMany({
    where: { scope: "support", source: SEED_MARKER, deletedAt: null, title: { in: wanted.map((d) => d.title) } },
    select: { id: true, title: true },
  });
  const existingByTitle = new Map<string, string[]>();
  for (const e of existing) existingByTitle.set(e.title, [...(existingByTitle.get(e.title) ?? []), e.id]);

  const service = await createKnowledgeService({ withRetrievalCache: false });
  const ingestion = realIngestionPort();
  const out: PublishOutcome[] = [];

  for (const doc of wanted) {
    const oldIds = existingByTitle.get(doc.title) ?? [];
    if (opts.mode === "missing" && oldIds.length > 0) {
      out.push({ title: doc.title, status: "skipped-exists" });
      continue;
    }
    try {
      const draft = await service.create({
        userId: opts.actorId,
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
        provenance: { origin: "admin-authored", createdBy: opts.actorId, createdAt: new Date().toISOString() },
        confidence: 0.9,
        freshnessClass: "PERIODIC",
        freshnessReviewEveryDays: 90,
      });
      const res = await publishKnowledge(service, ingestion, {
        knowledgeId: draft.id,
        actorId: opts.actorId,
        body: publishText(doc),
        confidence: 0.9,
      });
      if (res.ingestion.embeddingsStored === 0) {
        // Never swap out a working article for one the chat cannot find.
        await prisma.knowledge.delete({ where: { id: draft.id } });
        out.push({ title: doc.title, status: "failed", error: "embedding failed; old article kept" });
        continue;
      }
      if (oldIds.length > 0) await prisma.knowledge.deleteMany({ where: { id: { in: oldIds } } });
      out.push({
        title: doc.title,
        status: "published",
        chunks: res.ingestion.chunksCreated,
        embedded: res.ingestion.embeddingsStored,
        removedOld: oldIds.length,
      });
    } catch (e) {
      out.push({ title: doc.title, status: "failed", error: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
    }
  }
  return out;
}
