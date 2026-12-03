// scripts/validate-blog-plan.ts
// Blog plan of 2026-12-04, phases 1 and 2: last-session range after a weekend, missing levels said plainly, the data-quality gate,
// and the monthly gold hub. Pure: no database, no network.
//   npm run validate:blog-plan
import assert from "node:assert/strict";
import type { ChartCandle } from "../types/chart-data";
import { buildBriefFacts, previousSessionRange } from "../lib/publishing/brief/facts";
import { buildBriefSections } from "../lib/publishing/brief/templates";
import { briefQualityProblem } from "../lib/publishing/brief/quality-gate";
import { readPostNumbers } from "../lib/publishing/blog-search-text";
import { monthSoFar, type DailyBar } from "../services/markets/hub";
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, hubDescription, hubTitle, renderedTitle } from "../lib/seo/titles";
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

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Hourly forex-like candles ending on Monday 30 Nov 2026 06:00 UTC: closed all Saturday, two bars on Sunday night. */
function weekdayCandles(): ChartCandle[] {
  const end = Date.UTC(2026, 10, 30, 6);
  const out: ChartCandle[] = [];
  for (let t = end - 40 * DAY, i = 0; t <= end; t += HOUR) {
    const d = new Date(t);
    const day = d.getUTCDay();
    if (day === 6 || (day === 0 && d.getUTCHours() < 22) || (day === 5 && d.getUTCHours() >= 21)) continue;
    const mid = 4000 + 30 * Math.sin(i / 9) + 10 * Math.sin(i / 3);
    out.push({ time: t, open: mid - 1, high: mid + 4, low: mid - 4, close: mid + 1 } as ChartCandle);
    i += 1;
  }
  return out;
}

test("on Monday the last session is Friday, not the Sunday stub", () => {
  const c = weekdayCandles();
  const r = previousSessionRange(c, "metal")!;
  const friday = c.filter((k) => new Date(k.time).toISOString().startsWith("2026-11-27"));
  assert.equal(r.name, "Friday");
  assert.equal(r.high, Math.max(...friday.map((k) => k.high)));
  assert.equal(r.low, Math.min(...friday.map((k) => k.low)));
});

test("a feed with a full Sunday of quotes: forex and gold still look at Friday, crypto looks at Sunday", () => {
  const end = Date.UTC(2026, 10, 30, 6);
  const c: ChartCandle[] = [];
  for (let t = end - 10 * DAY; t <= end; t += HOUR) {
    const mid = new Date(t).getUTCDay() === 0 ? 5000 : 4000;
    c.push({ time: t, open: mid, high: mid + 4, low: mid - 4, close: mid } as ChartCandle);
  }
  assert.deepEqual(previousSessionRange(c, "forex"), { high: 4004, low: 3996, name: "Friday" });
  assert.deepEqual(previousSessionRange(c, "crypto"), { high: 5004, low: 4996, name: "Yesterday" });
});

test("midweek it is still called Yesterday; with no full session at all it is null", () => {
  const c = weekdayCandles().filter((k) => k.time <= Date.UTC(2026, 10, 26, 6));
  assert.equal(previousSessionRange(c, "metal")!.name, "Yesterday");
  assert.equal(previousSessionRange(c.slice(-3), "metal"), null);
});

const INPUT = { symbol: "XAUUSD", displayName: "Gold", pair: "XAU/USD", category: "metal" as const, timeframeLabel: "H1" };

test("the Monday brief writes Friday's range and the search text still reads it", () => {
  const facts = buildBriefFacts({ ...INPUT, candles: weekdayCandles() })!;
  assert.equal(facts.prevDayName, "Friday");
  const built = buildBriefSections(facts, { chartUrl: "https://algotraders24.ai/x.png" });
  const text = built.sections.map((s) => s.body).join("\n");
  assert.ok(/Friday's range: high [0-9,]+, low [0-9,]+\./.test(text), "Friday's range missing");
  assert.ok(!/Yesterday's range/.test(text));
  assert.ok(readPostNumbers(built.sections).prevHigh, "search text did not read the weekday range");
});

test("a side with no mapped level is said plainly and never turned into a support number", () => {
  const facts = buildBriefFacts({ ...INPUT, candles: weekdayCandles() })!;
  const noSupport = { ...facts, support: null, price: 4000, prevDayLow: 3990, prevDayHigh: 4020 };
  const built = buildBriefSections(noSupport, { chartUrl: "https://algotraders24.ai/x.png" });
  const text = built.sections.map((s) => s.body).join("\n");
  assert.ok(text.includes("No mapped support below price in this edition. The nearest reference is the low of the last session, 3,990."), text.slice(0, 900));
  assert.equal(readPostNumbers(built.sections).support, null);
  const above = buildBriefSections({ ...noSupport, prevDayLow: 4010 }, { chartUrl: "https://algotraders24.ai/x.png" }).sections.map((s) => s.body).join("\n");
  assert.ok(above.includes("No mapped support below price in this edition.") && !above.includes("low of the last session"), "a low above price is not a reference below it");
});

test("quality gate: good data passes, old, broken or jumping data is stopped", () => {
  const c = weekdayCandles();
  const now = c[c.length - 1].time + 15 * 60_000;
  assert.equal(briefQualityProblem(c, "metal", now), null);
  assert.match(briefQualityProblem(c, "metal", now + 30 * HOUR)!, /hours old/);
  const jump = c.map((k, i) => (i === c.length - 5 ? { ...k, close: k.close * 1.2 } : k));
  assert.match(briefQualityProblem(jump, "metal", now)!, /between two hourly candles/);
  const zero = c.map((k, i) => (i === c.length - 2 ? { ...k, close: 0 } : k));
  assert.match(briefQualityProblem(zero, "metal", now)!, /zero or not a number/);
  assert.equal(briefQualityProblem([], "metal", now), "no candles");
});

const NOW = Date.UTC(2026, 11, 4, 12);
const bar = (month: number, day: number, open: number, high: number, low: number, close: number): DailyBar => ({ time: Date.UTC(2026, month, day), open, high, low, close });
const DAILY = [bar(10, 30, 3600, 3610, 3590, 3600), bar(11, 1, 3600, 3705, 3590, 3633), bar(11, 2, 3633, 3677, 3547, 3653), bar(11, 4, 3653, 3760, 3640, 3750)];

test("month so far: open, high, low, last and change come from this month's candles only", () => {
  const m = monthSoFar(DAILY, NOW)!;
  assert.equal(m.label, "December 2026");
  for (const part of ["3600.00", "3547.00", "3760.00", "3750.00", "+4.17%", "upper third"]) assert.ok(m.text.includes(part), `${part} in: ${m.text}`);
});

test("month so far is left out when the series starts mid-month, is stale or is empty", () => {
  assert.equal(monthSoFar(DAILY.slice(1), NOW), null);
  assert.equal(monthSoFar(DAILY, NOW + 9 * DAY), null);
  assert.equal(monthSoFar([], NOW), null);
});

test("gold hub title carries the month, every month fits the limits; other hubs keep their title", () => {
  const gold = MARKETS.find((m) => m.slug === "gold")!;
  assert.equal(renderedTitle(hubTitle(gold, new Date(NOW))), "XAUUSD Technical Analysis December 2026: Gold Levels");
  for (let month = 0; month < 12; month += 1) {
    const at = new Date(Date.UTC(2027, month, 15));
    assert.ok(renderedTitle(hubTitle(gold, at)).length <= TITLE_MAX);
    const d = hubDescription(gold, at);
    assert.ok(d.length >= DESCRIPTION_MIN && d.length <= DESCRIPTION_MAX, `${d.length}: ${d}`);
  }
  const eur = MARKETS.find((m) => m.slug === "eur-usd")!;
  assert.ok(!/December/.test(renderedTitle(hubTitle(eur, new Date(NOW)))));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
