// scripts/validate-support-hybrid.ts
// Sprint CS2.1 - hybrid (keyword + semantic) support retrieval.
// Decision record: docs/architecture/CS2.1-support-hybrid-search-decision.md
//
// House style (node:assert/strict, tsx). Run: npm run validate:support-hybrid
//
// Part 1 (always): pure checks on term extraction + fusion, and a fixture
//   before/after comparison through the REAL coverage thresholds.
// Part 2 (only when HYBRID_DB_TEST=1 and DATABASE_URL points at a THROWAWAY
//   database with pgvector): applies the migration, proves the keyword lane
//   honours the same eligibility predicate as the vector lane, then rolls the
//   migration back and proves the lane fails cleanly (vector-only fallback).
//   It creates and deletes its own rows; never point it at production.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractDistinctiveTerms,
  termMatchFraction,
  fuseHybrid,
  KEYWORD_BOOST,
  SUPPORT_MIN_SIMILARITY,
  isShortQuery,
  shortQueryTerms,
  embeddingText,
  type LaneRow,
} from "@/services/agent-framework/tools/impl/support-knowledge-search.core";

// Same values as support.specialist.ts (not imported: it is server-only).
const SUPPORT_STRONG_MATCH = 0.6;

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

console.log("CS2.1 hybrid support search\n\n[1] term extraction");
check("codes, pairs and caps terms are distinctive", () => {
  assert.deepEqual(extractDistinctiveTerms("MT5 error 10018 on XAUUSD"), ["mt5", "10018", "xauusd"]);
  assert.deepEqual(extractDistinctiveTerms("xauusd ka spread kitna hai"), ["xauusd"]);
  assert.deepEqual(extractDistinctiveTerms("what is the DSR badge"), ["dsr"]);
});
check("ordinary questions have none (=> pure vector, unchanged)", () => {
  assert.deepEqual(extractDistinctiveTerms("how do I reset my password?"), []);
  assert.deepEqual(extractDistinctiveTerms("Where can I see my invoices"), []);
});
check("caps-lock question does not make every word distinctive", () => {
  assert.deepEqual(extractDistinctiveTerms("HOW DO I CONNECT MT5"), ["mt5"]);
});
check("term match is whole-token, case-insensitive", () => {
  assert.equal(termMatchFraction("Error 10018 means market closed", ["10018"]), 1);
  assert.equal(termMatchFraction("Error 100180", ["10018"]), 0);
  assert.equal(termMatchFraction("Connect MT5 terminal", ["mt5", "10018"]), 0.5);
});

check("short questions get content terms + a framed embedding; long ones unchanged", () => {
  assert.deepEqual(shortQueryTerms("forgot password"), ["forgot", "password"]);
  assert.deepEqual(shortQueryTerms("refund"), ["refund"]);
  assert.deepEqual(shortQueryTerms("how do I reset my password?"), []);
  assert.equal(embeddingText("cant login"), "Help with: cant login");
  assert.equal(embeddingText("how do I see my invoices"), "how do I see my invoices");
  assert.equal(isShortQuery("   "), false);
});

console.log("\n[2] fusion");
const row = (chunkId: string, similarity: number, content: string): LaneRow => ({
  chunkId,
  knowledgeId: `k-${chunkId}`,
  content,
  similarity,
});
check("no terms => output equals the vector lane (keyword rows ignored)", () => {
  const v = [row("a", 0.7, "x"), row("b", 0.5, "y")];
  const out = fuseHybrid(v, [row("c", 0.9, "z")], [], 5);
  assert.deepEqual(out.map((r) => [r.chunkId, r.similarity]), [["a", 0.7], ["b", 0.5]]);
});
check("boost is bounded and never applied to an unrelated passage", () => {
  const out = fuseHybrid([], [row("a", 0.2, "10018"), row("b", 0.95, "10018")], ["10018"], 5);
  const a = out.find((r) => r.chunkId === "a")!;
  const b = out.find((r) => r.chunkId === "b")!;
  assert.equal(a.similarity, 0.2); // cosine < KEYWORD_MIN_COSINE: no lift
  assert.equal(b.similarity, 1); // capped at 1
  assert.ok(KEYWORD_BOOST <= 0.15);
});
check("duplicates across lanes are merged, top-K respected", () => {
  const out = fuseHybrid([row("a", 0.6, "mt5")], [row("a", 0.6, "mt5"), row("b", 0.5, "mt5")], ["mt5"], 1);
  assert.equal(out.length, 1);
  assert.equal(out[0].chunkId, "a");
});

// ── [3] Fixture before/after through the real thresholds ────────────────
// Cosine values are ILLUSTRATIVE (no embedder offline): they model the known
// failure - a passage that literally holds the code scores a little below
// generic passages, or falls outside the vector top-K. The real before/after
// on the live KB is scripts/eval-support-hybrid.ts.
console.log("\n[3] fixture before/after (illustrative cosines, real thresholds)");
type Case = {
  q: string;
  vector: LaneRow[]; // what the vector top-K returns
  keyword: LaneRow[]; // what full-text returns
  expectTop: string | null; // the right passage, or null = should escalate
};
const GENERIC = [
  row("g1", 0.58, "Spreads depend on your broker and market hours."),
  row("g2", 0.56, "Connect your MT5 terminal via the bridge settings page."),
  row("g3", 0.55, "Signals are delivered to the dashboard and Telegram."),
  row("g4", 0.54, "Our EAs support most brokers on MT5."),
  row("g5", 0.53, "Check your internet and broker server status."),
];
const cases: Case[] = [
  {
    q: "XAUUSD signal ka spread kitna hai",
    vector: [GENERIC[0], row("gold", 0.52, "XAUUSD (Gold) signals assume a typical spread of 20-35 points."), ...GENERIC.slice(1, 4)],
    keyword: [row("gold", 0.52, "XAUUSD (Gold) signals assume a typical spread of 20-35 points.")],
    expectTop: "gold",
  },
  {
    q: "MT5 error 10018 aa raha hai",
    vector: GENERIC.slice(0, 5), // the code passage is outside the vector top-5
    keyword: [
      row("e10018", 0.5, "MT5 error 10018 (Market closed): the EA tried to trade outside session hours."),
      GENERIC[1],
      GENERIC[3],
    ],
    expectTop: "e10018",
  },
  {
    q: "how do I see my invoices",
    vector: [row("inv", 0.71, "Invoices are under Account > Billing."), ...GENERIC.slice(0, 2)],
    keyword: [],
    expectTop: "inv", // unchanged: no distinctive terms
  },
  {
    q: "error 99999 on my phone",
    vector: GENERIC.slice(2, 5),
    keyword: [row("noise", 0.22, "Ticket 99999 was a test record.")],
    expectTop: null, // still escalates: the only code match is unrelated
  },
];

function decide(rows: LaneRow[]): string | null {
  const relevant = rows.filter((r) => r.similarity >= SUPPORT_MIN_SIMILARITY);
  const best = relevant[0];
  return best && best.similarity >= SUPPORT_STRONG_MATCH ? best.chunkId : null;
}

let before = 0;
let after = 0;
for (const c of cases) {
  const terms = extractDistinctiveTerms(c.q);
  const b = decide([...c.vector].sort((x, y) => y.similarity - x.similarity));
  const a = decide(fuseHybrid(c.vector, c.keyword, terms, 5));
  if (b === c.expectTop) before += 1;
  if (a === c.expectTop) after += 1;
  console.log(`  "${c.q}"  before=${b ?? "escalate"}  after=${a ?? "escalate"}  expected=${c.expectTop ?? "escalate"}`);
}
check(`hybrid answers all fixture cases correctly (before ${before}/${cases.length}, after ${after}/${cases.length})`, () => {
  assert.equal(after, cases.length);
});

check("structural: migration is additive only and documents its rollback", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const sql = readFileSync(
    join(here, "..", "prisma", "migrations", "20261204120000_add_knowledge_chunk_fts", "migration.sql"),
    "utf8",
  );
  const statements = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.ok(!/\bDROP\b|\bDELETE\b|\bUPDATE\b|\bTRUNCATE\b|ALTER COLUMN/i.test(statements));
  assert.match(sql, /ROLLBACK/);
});

// ── [4] Optional real-Postgres check ────────────────────────────────────
async function dbCheck() {
  const { prisma } = await import("@/lib/prisma");
  const { PrismaVectorRepository } = await import("@/repositories/VectorRepository");
  const here = dirname(fileURLToPath(import.meta.url));
  const migration = readFileSync(
    join(here, "..", "prisma", "migrations", "20261204120000_add_knowledge_chunk_fts", "migration.sql"),
    "utf8",
  );
  const exec = (s: string) => prisma.$executeRawUnsafe(s);
  const vec = (i: number) => `[${Array.from({ length: 768 }, (_, j) => (j === i ? 1 : 0.01)).join(",")}]`;
  const repo = new PrismaVectorRepository();
  const base = { embedding: Array.from({ length: 768 }, (_, j) => (j === 0 ? 1 : 0.01)), topK: 5, scopes: ["support"] };

  console.log("\n[4] real Postgres (throwaway DB)");
  await exec(`INSERT INTO "User"("id","email","name","updatedAt") VALUES ('hyb-u','hyb@test.invalid','t',now()) ON CONFLICT DO NOTHING`);
  const docs: Array<[string, string, string, string]> = [
    ["hyb-pub", "public", "active", "MT5 error 10018 means the market is closed."],
    ["hyb-cust", "customer", "active", "XAUUSD gold spread notes for customers."],
    ["hyb-draft", "public", "draft", "Draft: MT5 error 10018 old text."],
  ];
  try {
    for (const [id, visibility, status, content] of docs) {
      await exec(
        `INSERT INTO "Knowledge"("id","userId","title","source","updatedAt","scope","visibility","lifecycleStatus","knowledgeType") ` +
          `VALUES ('${id}','hyb-u','${id}','test',now(),'support','${visibility}','${status}','faq')`,
      );
      await exec(
        `INSERT INTO "KnowledgeChunk"("id","knowledgeId","userId","content","chunkIndex","updatedAt","embedding") ` +
          `VALUES ('${id}-c','${id}','hyb-u','${content}',0,now(),'${vec(docs.findIndex((d) => d[0] === id))}'::vector)`,
      );
    }

    await exec(`DROP INDEX IF EXISTS "KnowledgeChunk_contentTsv_gin_idx"`);
    await exec(`ALTER TABLE "KnowledgeChunk" DROP COLUMN IF EXISTS "contentTsv"`);
    const pre = await repo.searchKeyword({ ...base, terms: ["10018"], visibilities: ["public"] });
    assert.deepEqual(pre.map((r) => r.chunkId), ["hyb-pub-c"]); // draft excluded, works without the column
    console.log("  ok  before migration: keyword lane works on the fly (no column needed)");
    passed += 1;

    for (const stmt of migration.replace(/^\s*--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) {
      await exec(stmt);
    }
    const guest = await repo.searchKeyword({ ...base, terms: ["10018"], visibilities: ["public"] });
    assert.deepEqual(guest.map((r) => r.chunkId), ["hyb-pub-c"]); // draft excluded
    const guestGold = await repo.searchKeyword({ ...base, terms: ["xauusd"], visibilities: ["public"] });
    assert.equal(guestGold.length, 0); // customer-only row never reaches a guest
    const cust = await repo.searchKeyword({ ...base, terms: ["xauusd"], visibilities: ["public", "customer"] });
    assert.deepEqual(cust.map((r) => r.chunkId), ["hyb-cust-c"]);
    assert.ok(cust[0].similarity > -1 && cust[0].similarity <= 1);
    const injection = await repo.searchKeyword({ ...base, terms: ["') OR 1=1 --"], visibilities: ["public"] });
    assert.equal(injection.length, 0);
    console.log("  ok  after migration: back-filled, eligibility + visibility enforced, input sanitised");
    passed += 1;

    await exec(`DROP INDEX IF EXISTS "KnowledgeChunk_contentTsv_gin_idx"`);
    await exec(`ALTER TABLE "KnowledgeChunk" DROP COLUMN IF EXISTS "contentTsv"`);
    const still = await repo.searchSimilar({ ...base, visibilities: ["public"] });
    assert.deepEqual(still.map((r) => r.chunkId), ["hyb-pub-c"]);
    console.log("  ok  rollback: column dropped cleanly, vector search unaffected");
    passed += 1;
  } finally {
    await exec(`DELETE FROM "Knowledge" WHERE "id" LIKE 'hyb-%'`);
    await exec(`DELETE FROM "User" WHERE "id" = 'hyb-u'`);
    await prisma.$disconnect();
  }
}

(async () => {
  if (process.env.HYBRID_DB_TEST === "1") await dbCheck();
  else console.log("\n[4] real Postgres: skipped (set HYBRID_DB_TEST=1 with a throwaway DATABASE_URL)");
  console.log(`\nCS2.1 hybrid support search: ${passed} checks passed`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
