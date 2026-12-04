// scripts/eval-support-hybrid.ts
// Sprint CS2.1 - before/after retrieval report on the REAL support KB.
// READ-ONLY: runs each question through the support search twice
// (vector-only = pre-CS2.1, then hybrid) and prints the top passages and
// whether each path would answer or escalate. Writes nothing.
//
// Needs the live env (DATABASE_URL + Gemini key) and the CS2.1 migration
// applied; without the migration the "after" column equals "before".
// Run: npm run eval:support-hybrid -- "MT5 error 10018" "XAUUSD spread"

import { searchSupportKnowledge } from "@/services/agent-framework/tools/impl/support-knowledge-search.core";

const STRONG = 0.6; // SUPPORT_STRONG_MATCH (support.specialist.ts)
const DEFAULT_QUESTIONS = [
  "MT5 error 10018",
  "XAUUSD signal spread",
  "EURUSD lot size for my EA",
  "what is the DSR badge on a report",
  "how do I see my invoices",
  "how do I reset my password",
];

(async () => {
  const qs = process.argv.slice(2).length > 0 ? process.argv.slice(2) : DEFAULT_QUESTIONS;
  for (const q of qs) {
    console.log(`\nQ: ${q}`);
    for (const hybrid of [false, true]) {
      const { hits, available } = await searchSupportKnowledge(q, { visibilities: ["public", "customer"], hybrid });
      const sorted = [...hits].sort((a, b) => b.similarity - a.similarity);
      const verdict = !available ? "UNAVAILABLE" : (sorted[0]?.similarity ?? 0) >= STRONG ? "answers" : "escalates";
      console.log(`  ${hybrid ? "after " : "before"}: ${verdict}`);
      for (const h of sorted.slice(0, 3)) {
        const extra = h.cosine !== undefined ? ` (cosine ${h.cosine.toFixed(2)}, terms ${h.keywordMatch?.toFixed(2)})` : "";
        console.log(`     ${h.similarity.toFixed(2)}${extra}  ${h.title || h.chunkId}`);
      }
    }
  }
  process.exit(0);
})();
