-- CS2.1 - hybrid (keyword + semantic) retrieval for the support agent.
-- Decision record: docs/architecture/CS2.1-support-hybrid-search-decision.md
--
-- ADDITIVE ONLY. Adds one generated full-text column and its GIN index to
-- "KnowledgeChunk". No existing column, row, index or constraint changes.
-- The column is computed by Postgres from "content", so no application
-- code ever writes it and existing rows are back-filled by this statement.
--
-- Like "embedding", the column is deliberately NOT in schema.prisma; it is
-- read only by raw SQL in repositories/VectorRepository.ts (searchKeyword).
--
-- The app is safe before AND after this runs: if the column is missing,
-- searchKeyword throws and the support search falls back to vector-only.
--
-- ROLLBACK (manual, safe at any time, the app keeps working vector-only):
--   DROP INDEX IF EXISTS "KnowledgeChunk_contentTsv_gin_idx";
--   ALTER TABLE "KnowledgeChunk" DROP COLUMN IF EXISTS "contentTsv";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261204120000_add_knowledge_chunk_fts';

ALTER TABLE "KnowledgeChunk"
  ADD COLUMN IF NOT EXISTS "contentTsv" tsvector
  GENERATED ALWAYS AS (to_tsvector('english'::regconfig, coalesce("content", ''))) STORED;

CREATE INDEX IF NOT EXISTS "KnowledgeChunk_contentTsv_gin_idx"
  ON "KnowledgeChunk" USING gin ("contentTsv");
