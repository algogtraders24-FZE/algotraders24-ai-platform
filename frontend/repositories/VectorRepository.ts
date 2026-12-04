// repositories/VectorRepository.ts
// Sprint 15B.4 - Dedicated repository for vector (embedding) operations.
//
// ARCHITECTURAL RULE: all raw SQL touching the pgvector "embedding" column
// lives ONLY here. The column is intentionally absent from the Prisma schema
// (avoids Prisma 7 Unsupported("vector") drift, issue #28867), so it is
// accessed exclusively through parameterized raw SQL via the existing Prisma
// client. This repository does NOT extend PrismaBaseRepository because vector
// operations are not CRUD over an entity; it follows the same conventions
// (error translation, query instrumentation) as a standalone unit.
import { prisma } from "@/lib/prisma";
import {
  RepositoryError,
  DatabaseConnectionError,
} from "@/types/repository";

const EMBEDDING_DIMENSIONS = 768;

// CS2.1 keyword lane: the generated column, or the identical expression when
// the column's migration has not been applied. null = not probed yet.
const FTS_COLUMN = `kc."contentTsv"`;
const FTS_EXPRESSION = `to_tsvector('english'::regconfig, coalesce(kc."content", ''))`;
let ftsColumnAvailable: boolean | null = null;
const MAX_TOP_K = 100;

export interface VectorSearchResult {
  chunkId: string;
  knowledgeId: string;
  userId: string;
  content: string;
  chunkIndex: number;
  similarity: number; // 1 - cosine_distance, higher = more similar
}

export interface VectorSearchParams {
  embedding: number[];
  topK: number;
  knowledgeId?: string;
  userId?: string;
  // ── Sprint K1 — Knowledge Loop retrieval eligibility (ADDITIVE) ──────
  // When `scopes` is a non-empty array the query JOINs `Knowledge` and
  // enforces the retrieval-safety predicate (KNOWLEDGE_CONTRACT.md §10 /
  // KNOWLEDGE_RETRIEVAL_CONTRACT.md §3.1 step 4 / K1_DECISION INV-1):
  //   k."lifecycleStatus" = 'active'  AND  k."supersededById" IS NULL
  //   AND k."deletedAt" IS NULL  AND (k."expiresAt" IS NULL OR future)
  //   AND k."scope"::text = ANY(scopes)  AND k."visibility"::text = ANY(visibilities)
  // plus an OR branch for the caller's own `scope = 'user'` rows when
  // `includeUserScope` + `callerUserId` are set.
  // When `scopes` is omitted the query is byte-identical to the pre-K1
  // behaviour (K1_DECISION A-13) — no JOIN, no Knowledge predicate.
  scopes?: string[];
  visibilities?: string[];
  includeUserScope?: boolean;
  callerUserId?: string;
}

export interface IVectorRepository {
  storeEmbedding(chunkId: string, embedding: number[]): Promise<void>;
  searchSimilar(params: VectorSearchParams): Promise<VectorSearchResult[]>;
  /** CS2.1 keyword lane (scoped only). Optional so other implementations
   *  are unaffected; callers must fall back to vector-only without it. */
  searchKeyword?(params: VectorSearchParams & { terms: string[] }): Promise<VectorSearchResult[]>;
}

export class PrismaVectorRepository implements IVectorRepository {
  private readonly entityName = "KnowledgeChunk";

  // ---- validation ----

  private validateEmbedding(embedding: unknown): number[] {
    if (!Array.isArray(embedding)) {
      throw this.invalid("embedding must be an array of numbers");
    }
    if (embedding.length !== EMBEDDING_DIMENSIONS) {
      throw this.invalid(
        `embedding must have exactly ${EMBEDDING_DIMENSIONS} dimensions (got ${embedding.length})`
      );
    }
    for (const v of embedding) {
      if (typeof v !== "number" || !Number.isFinite(v)) {
        throw this.invalid("embedding must contain only finite numbers");
      }
    }
    return embedding as number[];
  }

  private validateTopK(topK: unknown): number {
    if (typeof topK !== "number" || !Number.isInteger(topK) || topK < 1) {
      throw this.invalid("topK must be a positive integer");
    }
    return Math.min(topK, MAX_TOP_K);
  }

  private validateId(id: unknown, field: string): string {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw this.invalid(`${field} must be a non-empty string`);
    }
    return id;
  }

  private invalid(message: string): RepositoryError {
    return new RepositoryError({
      code: "VALIDATION",
      entity: this.entityName,
      operation: "vector",
      message,
    });
  }

  // pgvector literal format: "[0.1,0.2,...]" (passed as a bound parameter).
  private toVectorLiteral(embedding: number[]): string {
    return `[${embedding.join(",")}]`;
  }

  // Mirrors PrismaBaseRepository error translation for connection failures.
  private translate(operation: string, error: unknown): RepositoryError {
    if (error instanceof RepositoryError) return error;
    const code = (error as { code?: string })?.code;
    if (code === "P1001" || code === "P1002" || code === "P1017") {
      return new DatabaseConnectionError(this.entityName, operation, error);
    }
    return new RepositoryError({
      code: "UNKNOWN",
      entity: this.entityName,
      operation,
      message: `${this.entityName}.${operation} failed`,
      cause: error,
    });
  }

  // ---- operations ----

  async storeEmbedding(chunkId: string, embedding: number[]): Promise<void> {
    const id = this.validateId(chunkId, "chunkId");
    const vec = this.validateEmbedding(embedding);
    const literal = this.toVectorLiteral(vec);
    try {
      // Parameterized: values are bound ($1, $2), never string-interpolated.
      await prisma.$executeRawUnsafe(
        `UPDATE "KnowledgeChunk" SET "embedding" = $1::vector, "updatedAt" = NOW() WHERE "id" = $2 AND "deletedAt" IS NULL`,
        literal,
        id
      );
    } catch (error) {
      throw this.translate("storeEmbedding", error);
    }
  }

  async searchSimilar(
    params: VectorSearchParams
  ): Promise<VectorSearchResult[]> {
    const vec = this.validateEmbedding(params.embedding);
    const topK = this.validateTopK(params.topK);
    const literal = this.toVectorLiteral(vec);

    const scoped =
      Array.isArray(params.scopes) && params.scopes.length > 0;

    let sql: string;
    const args: unknown[] = [literal];

    if (!scoped) {
      // ── Pre-K1 path — UNCHANGED (K1_DECISION A-13 backward compat). ──
      // The parent document's deletedAt too: the delete route
      // (app/api/private/knowledge/[knowledgeId]) soft-deletes only the
      // Knowledge row, so without this its chunks kept being retrieved and a
      // deleted document still showed up as a source in AI Assistant answers.
      const conditions: string[] = [
        `"deletedAt" IS NULL`,
        `"embedding" IS NOT NULL`,
        `NOT EXISTS (SELECT 1 FROM "Knowledge" k WHERE k."id" = "KnowledgeChunk"."knowledgeId" AND k."deletedAt" IS NOT NULL)`,
      ];
      let n = 2;

      if (params.knowledgeId !== undefined) {
        const kId = this.validateId(params.knowledgeId, "knowledgeId");
        conditions.push(`"knowledgeId" = $${n}`);
        args.push(kId);
        n += 1;
      }
      if (params.userId !== undefined) {
        const uId = this.validateId(params.userId, "userId");
        conditions.push(`"userId" = $${n}`);
        args.push(uId);
        n += 1;
      }

      // topK is a validated bounded integer; safe to inline as LIMIT.
      sql =
        `SELECT "id", "knowledgeId", "userId", "content", "chunkIndex", ` +
        `1 - ("embedding" <=> $1::vector) AS "similarity" ` +
        `FROM "KnowledgeChunk" ` +
        `WHERE ${conditions.join(" AND ")} ` +
        `ORDER BY "embedding" <=> $1::vector ` +
        `LIMIT ${topK}`;
    } else {
      // ── Sprint K1 — Knowledge Loop eligibility-filtered retrieval. ───
      // The retrieval-safety predicate (INV-1) is enforced in SQL here so
      // an ineligible row can never even reach the ranking layer. The
      // KnowledgeService re-checks eligibility on hydration too (cache
      // path), but this is the structural gate.
      const { conditions } = this.eligibilityConditions(params, args, 2);

      sql =
        `SELECT kc."id", kc."knowledgeId", kc."userId", kc."content", kc."chunkIndex", ` +
        `1 - (kc."embedding" <=> $1::vector) AS "similarity" ` +
        `FROM "KnowledgeChunk" kc ` +
        `JOIN "Knowledge" k ON k."id" = kc."knowledgeId" ` +
        `WHERE ${conditions.join(" AND ")} ` +
        `ORDER BY kc."embedding" <=> $1::vector ` +
        `LIMIT ${topK}`;
    }

    try {
      const rows = (await prisma.$queryRawUnsafe(sql, ...args)) as Array<{
        id: string;
        knowledgeId: string;
        userId: string;
        content: string;
        chunkIndex: number;
        similarity: number;
      }>;
      return rows.map((r) => ({
        chunkId: r.id,
        knowledgeId: r.knowledgeId,
        userId: r.userId,
        content: r.content,
        chunkIndex: r.chunkIndex,
        similarity: Number(r.similarity),
      }));
    } catch (error) {
      throw this.translate("searchSimilar", error);
    }
  }

  // Sprint K1 eligibility predicate (INV-1), shared by the vector lane
  // (searchSimilar, scoped path) and the CS2.1 keyword lane (searchKeyword)
  // so the two can never drift. Pushes bound values onto `args` starting at
  // placeholder $start. The SQL text it produces for searchSimilar is
  // byte-identical to the pre-CS2.1 inline version.
  private eligibilityConditions(
    params: Pick<
      VectorSearchParams,
      "scopes" | "visibilities" | "includeUserScope" | "callerUserId" | "knowledgeId"
    >,
    args: unknown[],
    start: number,
  ): { conditions: string[] } {
    const scopes = (params.scopes ?? []).map((s) => this.validateId(s, "scope"));
    if (scopes.length === 0) throw this.invalid("scopes must be a non-empty array");
    const visibilities = (params.visibilities ?? []).map((v) =>
      this.validateId(v, "visibility"),
    );
    const conditions: string[] = [
      `kc."deletedAt" IS NULL`,
      `kc."embedding" IS NOT NULL`,
      `k."deletedAt" IS NULL`,
      `k."supersededById" IS NULL`,
      `(k."expiresAt" IS NULL OR k."expiresAt" > now())`,
    ];
    let n = start;

    const scopesParam = `$${n}`;
    args.push(scopes);
    n += 1;

    // Verified-knowledge branch: active + in-scope + (visibility unset OR in-list).
    let verifiedBranch =
      `(k."scope"::text = ANY(${scopesParam}) ` +
      `AND k."lifecycleStatus" = 'active'`;
    if (visibilities.length > 0) {
      verifiedBranch += ` AND k."visibility"::text = ANY($${n})`;
      args.push(visibilities);
      n += 1;
    }
    verifiedBranch += `)`;

    // Own private-knowledge branch: the caller's own scope = 'user' rows.
    let ownBranch = "";
    if (params.includeUserScope && params.callerUserId) {
      const uId = this.validateId(params.callerUserId, "callerUserId");
      ownBranch =
        ` OR (k."scope"::text = 'user' AND k."userId" = $${n} ` +
        `AND (k."lifecycleStatus" IS NULL OR k."lifecycleStatus" = 'active'))`;
      args.push(uId);
      n += 1;
    }
    conditions.push(`(${verifiedBranch}${ownBranch})`);

    if (params.knowledgeId !== undefined) {
      const kId = this.validateId(params.knowledgeId, "knowledgeId");
      conditions.push(`kc."knowledgeId" = $${n}`);
      args.push(kId);
      n += 1;
    }
    return { conditions };
  }

  // ── CS2.1 — keyword (full-text) lane for hybrid retrieval. ───────────
  // Matches `terms` against the generated "contentTsv" column (migration
  // 20261204120000_add_knowledge_chunk_fts) under the SAME eligibility
  // predicate as searchSimilar, and also returns each hit's cosine
  // similarity to `embedding`, so callers can fuse both lanes on one scale.
  // Terms are reduced to [a-z0-9] tokens and OR-ed; the tsquery string is a
  // bound parameter, never interpolated. Scoped-only: `scopes` is required.
  // If the column does not exist (migration not applied), it uses the same
  // to_tsvector expression computed on the fly: identical matches, just no
  // index. Fine for the support corpus; the migration only makes it faster.
  // Any other failure throws (translated) and callers fall back to vector-only.
  async searchKeyword(
    params: VectorSearchParams & { terms: string[] },
  ): Promise<VectorSearchResult[]> {
    const vec = this.validateEmbedding(params.embedding);
    const topK = this.validateTopK(params.topK);
    const tokens = [
      ...new Set(
        (params.terms ?? [])
          .map((t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, ""))
          .filter((t) => t.length > 0 && t.length <= 64),
      ),
    ].slice(0, 16);
    if (tokens.length === 0) return [];

    const args: unknown[] = [this.toVectorLiteral(vec), tokens.join(" | ")];
    const { conditions } = this.eligibilityConditions(params, args, 3);

    const run = async (tsv: string) => {
      const sql =
        `SELECT kc."id", kc."knowledgeId", kc."userId", kc."content", kc."chunkIndex", ` +
        `1 - (kc."embedding" <=> $1::vector) AS "similarity" ` +
        `FROM "KnowledgeChunk" kc ` +
        `JOIN "Knowledge" k ON k."id" = kc."knowledgeId" ` +
        `WHERE ${[...conditions, `${tsv} @@ to_tsquery('english', $2)`].join(" AND ")} ` +
        `ORDER BY ts_rank_cd(${tsv}, to_tsquery('english', $2)) DESC, kc."id" ` +
        `LIMIT ${topK}`;
      return (await prisma.$queryRawUnsafe(sql, ...args)) as Array<{
        id: string;
        knowledgeId: string;
        userId: string;
        content: string;
        chunkIndex: number;
        similarity: number;
      }>;
    };

    try {
      let rows;
      if (ftsColumnAvailable !== false) {
        try {
          rows = await run(FTS_COLUMN);
          ftsColumnAvailable = true;
        } catch (error) {
          if (ftsColumnAvailable === true) throw error;
          // Column not there (migration not applied): remember, then use the
          // identical expression computed on the fly (same results, no index).
          ftsColumnAvailable = false;
        }
      }
      if (rows === undefined) rows = await run(FTS_EXPRESSION);
      return rows.map((r) => ({
        chunkId: r.id,
        knowledgeId: r.knowledgeId,
        userId: r.userId,
        content: r.content,
        chunkIndex: r.chunkIndex,
        similarity: Number(r.similarity),
      }));
    } catch (error) {
      throw this.translate("searchKeyword", error);
    }
  }
}
