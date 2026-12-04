# CS2.1 — Support search: hybrid keyword + semantic retrieval (decision record)

**Amends:** CS1.2 **D2** ("Shared Knowledge foundation, `scope = "support"`, **no migration**").
CS1.2 says a change to a locked decision is a new record, not an edit; this is that record.
**Approved by:** project owner, 2026-12-04 (project thread "Improve support agent search").

## Problem

Support retrieval is vector-only (cosine over Gemini embeddings). Embeddings blur
exact identifiers, so a question with `XAUUSD`, `MT5` or an MT5 error code such as
`10018` can rank a generic passage above the one that literally contains the code,
or miss that passage entirely when it falls outside the vector top-K. The agent then
answers with the wrong passage or escalates although the KB had the answer.

## Decision

1. **One additive migration** (`20261204120000_add_knowledge_chunk_fts`): a generated
   `tsvector` column `"KnowledgeChunk"."contentTsv"` (`to_tsvector('english', content)`,
   `STORED`) plus a GIN index. Postgres computes it; no app code writes it. Like
   `embedding`, it is not in `schema.prisma` and is read only by raw SQL in
   `VectorRepository`.
2. **Keyword lane** `VectorRepository.searchKeyword` uses the **same** eligibility
   predicate as `searchSimilar` (extracted into one private builder; the existing SQL
   is byte-identical, verified) so scope / lifecycle / visibility rules (INV-1, the
   guest `public`-only rule) cannot drift between lanes.
3. **Fusion** in `support-knowledge-search.core.ts` (both the signed-in tool and the
   guest path):
   - The keyword lane runs **only** when the question has a distinctive term: a token
     with a digit (`MT5`, `10018`), an FX/metal/crypto pair (`xauusd`), or an
     ALL-CAPS word of 3+ letters. Otherwise retrieval is pure vector, **unchanged**.
   - `similarity = min(1, cosine + 0.15 × fraction of distinctive terms in the passage)`,
     and only when `cosine ≥ 0.30`, so a passage that merely contains the code but is
     about something else is never lifted. Thresholds `SUPPORT_MIN_SIMILARITY` (0.45)
     and `SUPPORT_STRONG_MATCH` (0.6) keep their meaning and are not changed.
   - Any keyword-lane error (e.g. migration not applied yet) falls back to vector-only.

Unchanged: D1, D2's scope / visibility contract, D2a evidence typing, D4–D8.

## Safety and rollback

- Deploy order does not matter: code works before and after the migration.
- `ADD COLUMN … GENERATED … STORED` rewrites `KnowledgeChunk` once (brief lock,
  proportional to the table size). Run it at a quiet time.
- Rollback (any time, app keeps working vector-only):
  ```sql
  DROP INDEX IF EXISTS "KnowledgeChunk_contentTsv_gin_idx";
  ALTER TABLE "KnowledgeChunk" DROP COLUMN IF EXISTS "contentTsv";
  DELETE FROM "_prisma_migrations" WHERE migration_name = '20261204120000_add_knowledge_chunk_fts';
  ```

## Verification

- `npm run validate:support-hybrid` — term extraction, fusion bounds, unchanged
  output for ordinary questions, fixture before/after through the real thresholds,
  migration is additive. With `HYBRID_DB_TEST=1` on a **throwaway** pgvector DB it
  also applies the migration, checks the keyword lane's eligibility/visibility and
  input sanitising, and rolls back.
- `npm run eval:support-hybrid` — read-only before/after report on the real KB
  (needs the live env and the migration applied).
