// scripts/validate-blog-search-text.ts
// Search-result title and description built from a post's own numbers. Pure, no database, no network.
//   npm run validate:blog-search-text
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSearchText, cleanProse, isTemplatedDescription, readPostNumbers, searchName, type SearchTextInput } from "../lib/publishing/blog-search-text";
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, pageTitle, renderedTitle } from "../lib/seo/titles";
import { TOOL_PAGES } from "../lib/tools/pages";

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL - ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
  }
}

const templated = (title: string) => `${title} — professional market analysis, key levels, and outlook from Algotraders24 AI.`;

function post(title: string, over: Partial<SearchTextInput> = {}, levels?: string): SearchTextInput {
  const nearest = levels ?? "Nearest levels: resistance 4,230 (touched 3 times, 1.2 ATR away); support 4,170 (touched 2 times, 0.8 ATR away). ATR is the usual size of a one-hour move.";
  const bullets = ["No clear short-term lean.", nearest, "Yesterday's range: high 4,241, low 4,158."].filter(Boolean);
  return {
    title,
    summary: "Gold (XAU/USD): a balanced picture, waiting for a clear move. XAU/USD 4,192, volatility normal.",
    storedDescription: templated(title),
    sections: [
      { kind: "chips", chips: [{ value: "4,192", label: "XAU/USD, +0.20% in 24 hours" }, { value: "14.20", label: "usual 1-hour move (0.34% of price)" }] },
      { kind: "bullets", bullets, body: bullets.map((b) => `- ${b}`).join("\n") },
      { kind: "check", body: "We marked 9,999 as resistance: price stayed below it. We marked 1,111 as support: price stayed above it." },
    ],
    ...over,
  };
}

const GOLD = "Gold (XAU/USD) Analysis - 3 Dec 2026";

test("the symbol is written the way people search for it", () => {
  assert.equal(searchName("Gold (XAU/USD)"), "Gold XAUUSD");
  assert.equal(searchName("EUR/USD"), "EURUSD");
  assert.equal(searchName("Bitcoin (BTC/USD)"), "Bitcoin BTCUSD");
});

test("numbers come from today's lines, not from yesterday's check", () => {
  const n = readPostNumbers(post(GOLD).sections);
  assert.deepEqual(n, { price: "4,192", support: "4,170", resistance: "4,230", prevHigh: "4,241", prevLow: "4,158", usualMove: "14.20" });
});

test("a daily post gets a title and a description with its own levels, inside the length limits", () => {
  const r = buildSearchText(post(GOLD));
  assert.equal(r.title, "Gold XAUUSD 3 Dec 2026: Support 4,170, Resistance 4,230");
  assert.ok(r.title!.length <= TITLE_MAX);
  assert.equal(renderedTitle(pageTitle(r.title!)), r.title);
  assert.ok(r.description!.startsWith("Gold XAUUSD analysis 3 Dec 2026: price 4,192, support 4,170, resistance 4,230"), r.description!);
  assert.ok(r.description!.length >= DESCRIPTION_MIN && r.description!.length <= DESCRIPTION_MAX, String(r.description!.length));
  assert.ok(!/professional market analysis/.test(r.description!));
});

test("two different days give two different descriptions", () => {
  const a = buildSearchText(post(GOLD));
  const b = buildSearchText(post("Gold (XAU/USD) Analysis - 4 Dec 2026", {}, "Nearest levels: resistance 4,260 (touched 2 times, 1.0 ATR away); support 4,201 (touched 4 times, 0.5 ATR away)."));
  assert.notEqual(a.description, b.description);
  assert.notEqual(a.title, b.title);
});

test("forex decimals survive and long names fall back to a shorter title", () => {
  const fx = buildSearchText(post("EUR/USD Forex Analysis - 3 Dec 2026", {}, "Nearest levels: resistance 1.16001 (touched 2 times, 1.0 ATR away); support 1.15734 (touched 2 times, 1.0 ATR away)."));
  assert.equal(fx.title, "EURUSD 3 Dec 2026: Support 1.15734, Resistance 1.16001");
  const btc = buildSearchText(post("Ethereum (ETH/USD) Crypto Analysis - 28 Nov 2026", {}, "Nearest levels: resistance 3,512.50 (touched 2 times, 1.0 ATR away); support 3,401.25 (touched 2 times, 1.0 ATR away)."));
  assert.ok(btc.title && btc.title.length <= TITLE_MAX, btc.title ?? "none");
  assert.ok(btc.description!.length <= DESCRIPTION_MAX);
});

test("one level only: nothing is invented for the missing one", () => {
  const r = buildSearchText(post(GOLD, {}, "Nearest levels: support 4,170 (touched 2 times, 0.8 ATR away)."));
  assert.equal(r.title, "Gold XAUUSD Analysis 3 Dec 2026: Support 4,170");
  assert.ok(!/resistance/i.test(r.description!), r.description!);
});

test("no levels at all: the title stays and the description uses the post's own words", () => {
  const input = post(GOLD, { sections: [{ body: "Gold traded in a narrow range while the dollar was steady and markets waited for the jobs report on Friday." }] });
  const r = buildSearchText(input);
  assert.equal(r.title, null);
  assert.ok(r.description!.startsWith("Gold XAUUSD, 3 Dec 2026: Gold traded in a narrow range"), r.description!);
  assert.ok(r.description!.length <= DESCRIPTION_MAX);
});

test("nothing usable: both are null so the stored text stays", () => {
  const r = buildSearchText({ title: "Hello", summary: "Hello: overview, key levels, and outlook.", storedDescription: templated("Hello"), sections: [] });
  assert.deepEqual(r, { title: null, description: null });
});

test("a hand-written description is never replaced", () => {
  const r = buildSearchText(post(GOLD, { storedDescription: "My own careful description of this report." }));
  assert.equal(r.description, null);
  assert.equal(isTemplatedDescription("My own careful description of this report."), false);
  assert.equal(isTemplatedDescription(""), true);
});

test("fundamental, weekly and calendar posts keep their title and get real text", () => {
  const f = buildSearchText(post("Gold (XAU/USD) Fundamental Analysis - 3 Dec 2026", { sections: [{ kind: "fit", body: "Real yields fell this week while the dollar index held steady, so the evidence is mixed for gold." }] }));
  assert.equal(f.title, null);
  assert.ok(f.description!.startsWith("Gold XAUUSD fundamentals, 3 Dec 2026: Real yields fell"), f.description!);
  const w = buildSearchText(post("Weekly Market Review - Week Ending 30 Nov 2026", { summary: "This week's picture for Gold, EUR/USD and Bitcoin: how far each market moved and where its nearest levels are." }));
  assert.equal(w.title, null, "a weekly review has several markets: no single pair of levels in the title");
  assert.ok(w.description!.startsWith("Week ending 30 Nov 2026: This week's picture for Gold"), w.description!);
  const same = "This week's evidence-based read on Gold, EUR/USD and Bitcoin, with the risk and confidence behind each reading.";
  const a = buildSearchText(post("Weekly Market Review - Week Ending 22 Nov 2026", { summary: same }));
  const b = buildSearchText(post("Weekly Market Review - Week Ending 15 Nov 2026", { summary: same }));
  assert.notEqual(a.description, b.description);
});

test("old markdown posts give clean text: no stars, hashes or preamble", () => {
  const body = "Here is today's market report for XAUUSD:\n\n**Summary**\nThe analysis for XAUUSD indicates a **medium** overall risk and a moderate confidence level today.";
  assert.equal(cleanProse(body), "The analysis for XAUUSD indicates a medium overall risk and a moderate confidence level today.");
  assert.equal(cleanProse("### Crypto Analysis\nXAUUSD (1h) currently trades at 4181."), "XAUUSD (1h) currently trades at 4181.");
  assert.equal(cleanProse("**Fundamental Analysis: XAUUSD (1h)** XAUUSD is currently priced at 4183."), "XAUUSD is currently priced at 4183.");
  const r = buildSearchText(post(GOLD, { sections: [{ body: "**Summary**" }, { body }] }));
  assert.ok(!/[*#]|Here is/.test(r.description!), r.description!);
});

test("pip value page leads with XAUUSD, inside the limits, with a gold FAQ", () => {
  const t = TOOL_PAGES.find((p) => p.slug === "pip-value-calculator")!;
  assert.ok(t.title.startsWith("XAUUSD Pip Value Calculator"));
  assert.ok(renderedTitle(pageTitle(t.title)).length <= TITLE_MAX);
  // The page must use the helper, otherwise the layout appends the brand and the rendered title is over the limit.
  assert.ok(readFileSync("app/tools/[slug]/page.tsx", "utf8").includes("title: pageTitle(t.title)"));
  assert.ok(t.description.length >= DESCRIPTION_MIN && t.description.length <= DESCRIPTION_MAX, String(t.description.length));
  assert.ok(t.faq.some((q) => /1 pip in gold/i.test(q.q)));
  assert.ok(t.faq.some((q) => /0\.01 lot/.test(q.q)));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
