// services/agent-framework/tools/impl/support-knowledge-search.core.ts
// AT24 Agent Framework - CS1/P1. The shared retrieval core behind
// `support.knowledge_search` (support-knowledge-search.tool.ts, authenticated
// users, scope=support + visibility public/customer) AND the P1 guest-safe
// KB query (services/support/guest-knowledge-query.ts, anonymous visitors,
// visibility public ONLY).
//
// Extracted, non-behaviorally, from the CS1 tool
// (AUTONOMOUS_SUPPORT_P1_CONTRACT.md SS17): identical embed -> searchSimilar
// -> min-similarity filter -> title-join sequence, byte-identical output for
// the authenticated tool's existing ["public","customer"] call. The ONLY
// parameter that differs between callers is `visibilities` - the
// authenticated tool always passes ["public","customer"], the guest path
// always passes ["public"]. Neither caller may pass a caller-supplied value
// here - both hard-code their own literal array (P1 SS11/SS16: the
// visibility filter must never be derived from a request body or a model's
// judgment).

export const SUPPORT_SCOPES = ["support"] as const;

// `searchSimilar` returns the top-K by cosine similarity regardless of how
// weak the match is. A support answer must not be built on noise, and the
// "no answer -> escalate" path (CS1.2 D5) depends on genuinely-empty
// results. So drop anything below this floor here.
export const SUPPORT_MIN_SIMILARITY = 0.45;
export const MAX_SUPPORT_TOP_K = 8;

// ── CS2.1 hybrid retrieval (CS2.1-support-hybrid-search-decision.md) ─────
// Embeddings blur exact identifiers ("XAUUSD", "MT5", error "10018"), so a
// passage that literally contains the code the user typed can rank below a
// generic one, or miss the vector top-K entirely. The keyword lane recalls
// those passages via Postgres full-text search, and a bounded boost lifts a
// passage that contains the user's distinctive terms.
//
// Behaviour is UNCHANGED for a question with no distinctive term: the
// keyword lane is not queried and no boost is applied (pure vector, exactly
// as before). A keyword-lane failure (e.g. migration not applied yet) also
// falls back to vector-only.
//
// `similarity` on a hit stays on the cosine scale (so SUPPORT_MIN_SIMILARITY
// / SUPPORT_STRONG_MATCH keep their meaning): it is cosine + boost, capped
// at 1. `cosine` keeps the raw vector score for audit.
export const KEYWORD_BOOST = 0.15;
// A keyword hit whose meaning is unrelated (cosine below this) never gets a
// boost: containing the code alone is not enough to be an answer.
export const KEYWORD_MIN_COSINE = 0.3;
const MAX_DISTINCTIVE_TERMS = 8;
const FX_OR_METAL_PAIR = /^(xau|xag|xpt|xpd|eur|usd|gbp|jpy|aud|nzd|cad|chf|btc|eth)(xau|xag|eur|usd|gbp|jpy|aud|nzd|cad|chf|btc|eth|usdt)$/i;

/** Pure. The "exact-term" tokens of a question: anything with a digit (MT5,
 *  10018, H1), an FX/metal/crypto pair in any case (xauusd, EURUSD), or an
 *  ALL-CAPS word of 3+ letters (EA, too short; PBO, DSR) - unless the whole
 *  question is in caps lock. Lower-cased, de-duplicated, capped. */
export function extractDistinctiveTerms(query: string): string[] {
  const raw = query.match(/[A-Za-z0-9]+/g) ?? [];
  const letters = query.replace(/[^A-Za-z]/g, "");
  const capsLock = letters.length > 0 && letters === letters.toUpperCase();
  const out: string[] = [];
  for (const t of raw) {
    const distinctive =
      (/\d/.test(t) && t.length >= 2) ||
      FX_OR_METAL_PAIR.test(t) ||
      (!capsLock && t.length >= 3 && /^[A-Z]+$/.test(t));
    const lower = t.toLowerCase();
    if (distinctive && !out.includes(lower)) out.push(lower);
    if (out.length >= MAX_DISTINCTIVE_TERMS) break;
  }
  return out;
}

/** Pure. Fraction (0..1) of `terms` present as whole tokens in `content`. */
export function termMatchFraction(content: string, terms: readonly string[]): number {
  if (terms.length === 0) return 0;
  const tokens = new Set((content.toLowerCase().match(/[a-z0-9]+/g) ?? []));
  let hit = 0;
  for (const t of terms) if (tokens.has(t)) hit += 1;
  return hit / terms.length;
}

export interface LaneRow {
  chunkId: string;
  knowledgeId: string;
  content: string;
  similarity: number; // cosine
}

export interface FusedRow extends LaneRow {
  cosine: number;
  keywordMatch: number;
}

/** Pure. Union of both lanes by chunkId, boosted score, sorted desc, top-K.
 *  With no terms this is the vector lane unchanged (keyword lane ignored). */
export function fuseHybrid(
  vectorRows: readonly LaneRow[],
  keywordRows: readonly LaneRow[],
  terms: readonly string[],
  topK: number,
): FusedRow[] {
  const byId = new Map<string, LaneRow>();
  for (const r of vectorRows) byId.set(r.chunkId, r);
  if (terms.length > 0) for (const r of keywordRows) if (!byId.has(r.chunkId)) byId.set(r.chunkId, r);

  const fused: FusedRow[] = [...byId.values()].map((r) => {
    const keywordMatch = termMatchFraction(r.content, terms);
    const boost = r.similarity >= KEYWORD_MIN_COSINE ? KEYWORD_BOOST * keywordMatch : 0;
    return {
      ...r,
      cosine: r.similarity,
      keywordMatch,
      similarity: Math.min(1, r.similarity + boost),
    };
  });
  // stable: ties keep vector-lane order first
  return fused
    .map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.similarity - a.r.similarity || a.i - b.i)
    .map((x) => x.r)
    .slice(0, topK);
}

export interface SupportHit {
  chunkId: string;
  knowledgeId: string;
  /** the support row's knowledgeType (faq | support | policy | product | ...) or its free-text category. */
  topic: string;
  title: string;
  content: string;
  similarity: number;
  /** CS2.1: raw vector cosine (similarity = cosine + keyword boost). */
  cosine?: number;
  /** CS2.1: fraction of the question's distinctive terms in this passage. */
  keywordMatch?: number;
}

export interface SupportKnowledgeSearchResult {
  hits: SupportHit[];
  available: boolean;
}

/** The shared embed -> searchSimilar -> filter -> title-join sequence. Never
 *  throws - an embedding/DB failure returns an honest empty result
 *  (available:false), never a fabricated answer. */
export async function searchSupportKnowledge(
  query: string,
  opts: {
    visibilities: readonly string[];
    topK?: number;
    /** CS2.1: false = the pre-CS2.1 vector-only path (used by the before/after eval). Default true. */
    hybrid?: boolean;
  },
): Promise<SupportKnowledgeSearchResult> {
  const topK = Math.min(opts.topK ?? 5, MAX_SUPPORT_TOP_K);

  try {
    const [{ GeminiEmbeddingProvider }, { RepositoryFactory }, { prisma }] = await Promise.all([
      import("@/lib/ai"),
      import("@/repositories/RepositoryFactory"),
      import("@/lib/prisma"),
    ]);

    const embedder = new GeminiEmbeddingProvider();
    const embedded = await embedder.embed({ text: query });
    const repo = RepositoryFactory.vectors();
    const vectorRows = await repo.searchSimilar({
      embedding: embedded.embedding,
      topK,
      scopes: [...SUPPORT_SCOPES],
      visibilities: [...opts.visibilities],
      includeUserScope: false, // the support corpus only - never a caller's own rows
    });

    // CS2.1 keyword lane - only when the question has an exact-term token.
    const terms = opts.hybrid === false ? [] : extractDistinctiveTerms(query);
    let keywordRows: typeof vectorRows = [];
    if (terms.length > 0 && repo.searchKeyword) {
      try {
        keywordRows = await repo.searchKeyword({
          embedding: embedded.embedding,
          topK,
          terms,
          scopes: [...SUPPORT_SCOPES],
          visibilities: [...opts.visibilities],
          includeUserScope: false,
        });
      } catch {
        keywordRows = []; // lane unavailable (e.g. migration not applied) - vector-only
      }
    }
    const rows = fuseHybrid(vectorRows, keywordRows, terms, topK);

    const relevant = rows.filter((r) => r.similarity >= SUPPORT_MIN_SIMILARITY);
    const knowledgeIds = [...new Set(relevant.map((r) => r.knowledgeId))];
    const docs = await prisma.knowledge.findMany({
      where: { id: { in: knowledgeIds }, scope: "support", deletedAt: null },
      select: { id: true, category: true, title: true, knowledgeType: true },
    });
    const docById = new Map(docs.map((d) => [d.id, d]));

    const hits: SupportHit[] = relevant.map((r) => {
      const doc = docById.get(r.knowledgeId);
      return {
        chunkId: r.chunkId,
        knowledgeId: r.knowledgeId,
        topic: doc?.knowledgeType ?? doc?.category ?? "support",
        title: doc?.title ?? "",
        content: r.content,
        similarity: r.similarity,
        // only when the hybrid lane was in play - otherwise output is unchanged
        ...(terms.length > 0 ? { cosine: r.cosine, keywordMatch: r.keywordMatch } : {}),
      };
    });

    return { hits, available: true };
  } catch {
    // embedding provider / DB unavailable - honest empty, never fatal, never
    // a fabricated answer.
    return { hits: [], available: false };
  }
}
