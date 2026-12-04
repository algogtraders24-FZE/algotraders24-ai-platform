// scripts/validate-support-kb-docs.ts
// CS2.2 - sanity checks on the support chat's article set (no DB, no network).
// Run: npm run validate:support-kb-docs
import assert from "node:assert/strict";
import { DOCS, publishText } from "@/services/support/support-kb-docs";

const titles = DOCS.map((d) => d.title);
assert.equal(new Set(titles).size, titles.length, "article titles must be unique (refresh matches by title)");
for (const d of DOCS) {
  assert.ok(d.body.trim().length > 80, `${d.title}: body too short`);
  assert.ok(d.canonicalQuestion.trim().endsWith("?"), `${d.title}: canonicalQuestion should be a question`);
  const text = publishText(d);
  assert.ok(text.includes(d.body), `${d.title}: published text must contain the body`);
  assert.ok(text.toLowerCase().includes(d.canonicalQuestion.toLowerCase().slice(0, 20)) || d.body.toLowerCase().startsWith(d.canonicalQuestion.toLowerCase()));
  assert.ok(!/guaranteed? (profit|returns)(?! )/i.test(d.body.replace(/no product or signal guarantees profit/i, "")), `${d.title}: never promise profit`);
}
// a body that already opens with its question is published unchanged
assert.equal(publishText({ ...DOCS[0], canonicalQuestion: "Why?", body: "Why? Because." }), "Why? Because.");
for (const t of ["MT5 trade error codes", "Gold (XAUUSD) spread", "Lot size for EURUSD", "Invoices, receipts", "Passed overfit check"]) {
  assert.ok(titles.some((x) => x.startsWith(t)), `missing article: ${t}`);
}
console.log(`support KB docs: ${DOCS.length} articles OK`);
