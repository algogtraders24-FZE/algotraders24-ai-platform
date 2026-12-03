// scripts/validate-learn.ts
// Learning articles: length limits, links that exist, a video the site is allowed to embed, wording rules and the pip arithmetic.
//   npm run validate:learn
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { LEARN_ARTICLES, inlineText, type Inline, type LearnArticle } from "../lib/learn/articles";
import { embedUrlFor } from "../lib/marketplace/videoUrl";
import { DESCRIPTION_MAX, DESCRIPTION_MIN, PAGE_TEXT, TITLE_MAX, pageTitle, renderedTitle } from "../lib/seo/titles";
import { getInstrument, pipValuePerLotUsd, positionSize } from "../lib/tools/calculators";
import { TOOL_PAGES } from "../lib/tools/pages";
import { MARKETS } from "../services/markets/hub";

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

const inlines = (a: LearnArticle): Inline[] => a.blocks.flatMap((b) => (b.type === "p" ? b.text : b.type === "list" ? b.items.flat() : []));
const allText = (a: LearnArticle): string =>
  [
    a.title, a.description, a.summary,
    ...a.blocks.map((b) => (b.type === "h2" ? b.text : b.type === "p" ? inlineText(b.text) : b.type === "list" ? b.items.map(inlineText).join(" ") : [b.caption, ...b.head, ...b.rows.flat()].join(" "))),
    ...a.faq.flatMap((f) => [f.q, f.a]),
  ].join(" ");

const routeExists = (href: string): boolean => {
  if (href.startsWith("/tools/")) return TOOL_PAGES.some((t) => `/tools/${t.slug}` === href);
  if (href.startsWith("/markets/")) return MARKETS.some((m) => `/markets/${m.slug}` === href);
  if (href.startsWith("/learn/")) return LEARN_ARTICLES.some((a) => `/learn/${a.slug}` === href);
  return existsSync(`app${href}/page.tsx`);
};

test("slugs are unique and titles and descriptions are within the search limits", () => {
  assert.equal(new Set(LEARN_ARTICLES.map((a) => a.slug)).size, LEARN_ARTICLES.length);
  for (const a of LEARN_ARTICLES) {
    assert.match(a.slug, /^[a-z0-9-]+$/);
    assert.ok(renderedTitle(pageTitle(a.title)).length <= TITLE_MAX, `${a.slug}: title`);
    assert.ok(a.description.length >= DESCRIPTION_MIN && a.description.length <= DESCRIPTION_MAX, `${a.slug}: description is ${a.description.length}`);
    assert.match(a.updated, /^\d{4}-\d{2}-\d{2}$/);
  }
  assert.ok(PAGE_TEXT.learnIndex.description.length >= DESCRIPTION_MIN && PAGE_TEXT.learnIndex.description.length <= DESCRIPTION_MAX);
});

test("every link is internal and points to a page that exists; tables are rectangular", () => {
  for (const a of LEARN_ARTICLES) {
    for (const x of inlines(a)) if (typeof x !== "string") assert.ok(x.href.startsWith("/") && routeExists(x.href), `${a.slug}: ${x.href}`);
    for (const b of a.blocks) if (b.type === "table") assert.ok(b.rows.every((r) => r.length === b.head.length), `${a.slug}: table`);
  }
  assert.ok(!routeExists("/tools/nothing") && !routeExists("/nothing-here"), "the check itself must fail on a dead link");
});

test("videos are YouTube links the site may embed", () => {
  for (const a of LEARN_ARTICLES) if (a.video) assert.ok(embedUrlFor(a.video.url)?.startsWith("https://www.youtube-nocookie.com/embed/"), a.slug);
});

test("wording: no promises and no instructions to trade", () => {
  for (const a of LEARN_ARTICLES) assert.ok(!/guaranteed profit|risk[- ]free|sure shot|you should (buy|sell)|will make (money|profit)/i.test(allText(a)), a.slug);
});

test("gold pip article: every figure in its table and examples is the calculator's arithmetic", () => {
  const a = LEARN_ARTICLES.find((x) => x.slug === "one-pip-in-gold-xauusd-lot-size")!;
  const gold = getInstrument("XAUUSD")!;
  const perPip = pipValuePerLotUsd(gold, null)!;
  const table = a.blocks.find((b) => b.type === "table")!;
  assert.ok(table.type === "table");
  const money = (s: string) => Number(s.replace(/[$,]/g, ""));
  for (const [lots, ounces, pip, one, ten] of table.rows) {
    const l = Number(lots);
    assert.equal(Number(ounces), l * gold.contractSize);
    assert.ok(Math.abs(money(pip) - perPip * l) < 1e-9, `${lots}: pip`);
    assert.ok(Math.abs(money(one) - 1 * gold.contractSize * l) < 1e-9, `${lots}: 1.00 move`);
    assert.ok(Math.abs(money(ten) - 10 * gold.contractSize * l) < 1e-9, `${lots}: 10.00 move`);
  }
  // 1,000 balance, 1% risk, stops of 5.00 (50 pips) and 8.00 (80 pips)
  assert.equal(positionSize({ balance: 1000, riskPct: 1, stopPips: 50, pipValuePerLot: perPip })!.lotsRounded, 0.02);
  const wide = positionSize({ balance: 1000, riskPct: 1, stopPips: 80, pipValuePerLot: perPip })!;
  assert.ok(Math.abs(wide.lots - 0.0125) < 1e-9);
  assert.equal(wide.lotsRounded, 0.01);
});

test("the article is reachable: sitemap, footer and the pip calculator page link to it", () => {
  assert.ok(readFileSync("app/sitemap.ts", "utf8").includes("LEARN_ARTICLES.map"));
  assert.ok(readFileSync("sections/Footer.tsx", "utf8").includes('href: "/learn"'));
  const pip = TOOL_PAGES.find((t) => t.slug === "pip-value-calculator")!;
  assert.ok(pip.read && routeExists(pip.read.href), "pip page reading link");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
