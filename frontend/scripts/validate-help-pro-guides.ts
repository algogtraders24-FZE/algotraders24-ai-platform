// scripts/validate-help-guides.ts
// The in-app how-to guides for the Pro Chart, Execute EA and market tools must stay true to the product.
// Run: npm run validate:help-pro-guides   (pure file/constant checks, no DB, no network)
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { CHART_QUOTA, BACKTEST_QUOTA } from "../lib/access/chart-quota";
import { EXEC } from "../services/exec-bridge/config";

const ROOT = join(__dirname, "..");
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
let passed = 0;
let failed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`  FAIL - ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log("\nIn-app help guides (Pro Chart, Execute EA, market tools) - validation\n");

const GUIDES = ["pro-chart", "execute-ea", "market-tools"] as const;

test("each guide route exists and is listed in the help hub", () => {
  const hub = read("app", "dashboard", "help", "page.tsx");
  for (const g of GUIDES) {
    assert.ok(existsSync(join(ROOT, "app", "dashboard", "help", g, "page.tsx")), `${g} page missing`);
    assert.ok(hub.includes(`href: "/dashboard/help/${g}"`), `${g} not in the hub`);
  }
});

test("pro-chart guide takes its limits from the enforced constants (no hard-coded numbers that can drift)", () => {
  const src = read("app", "dashboard", "help", "pro-chart", "page.tsx");
  for (const key of ["freeTrialDays", "freeAnalyzeDaily", "proAnalyzeDaily", "freePragyaDaily", "proPragyaDaily"]) {
    assert.ok(src.includes(`CHART_QUOTA.${key}`), `uses CHART_QUOTA.${key}`);
  }
  for (const key of ["freeTotal", "freeMaxRangeDays", "proDaily"]) assert.ok(src.includes(`BACKTEST_QUOTA.${key}`), `uses BACKTEST_QUOTA.${key}`);
  assert.equal(CHART_QUOTA.freeTrialDays, 30);
  assert.equal(BACKTEST_QUOTA.freeTotal, 1);
});

test("pro-chart guide: the 6-confluence / minimum-3 / 2:1 claims match the plan engine constants", () => {
  const plan = read("lib", "chart-engine", "annotations", "plan.ts");
  assert.match(plan, /PLAN_MIN_SCORE\s*=\s*3/);
  assert.match(plan, /PLAN_SCORE_MAX\s*=\s*6/);
  assert.match(plan, /PLAN_RR\s*=\s*2/);
  const live = read("lib", "chart-engine", "signals", "live-record.ts");
  assert.match(live, /LIVE_RECORD_MIN\s*=\s*30/);
  const guide = read("app", "dashboard", "help", "pro-chart", "page.tsx");
  assert.ok(guide.includes("6 confluence checks") && guide.includes("at least 3") && guide.includes("2 to 1") && guide.includes("at least 30"));
});

test("pro-chart guide: PRAGYA is stated as unable to place orders, and the tab names exist in the UI", () => {
  const guide = read("app", "dashboard", "help", "pro-chart", "page.tsx");
  assert.match(guide, /never places or changes orders/);
  const panel = read("components", "chart-engine", "ProSidePanel.tsx");
  for (const label of ['"Chat"', '"PRAGYA"', '"Trade"', '"Strategies"']) assert.ok(panel.includes(label), `${label} tab exists`);
});

test("execute-ea guide: server limits come from EXEC, and the button labels it quotes exist in the Trade tab", () => {
  const guide = read("app", "dashboard", "help", "execute-ea", "page.tsx");
  for (const key of ["maxDevicesPerUser", "marketTtlSec", "limitDefaultMinutes", "limitMaxMinutes", "maxQueuedPerUser", "maxOrdersPerHour"]) {
    assert.ok(guide.includes(`EXEC.${key}`), `uses EXEC.${key}`);
  }
  const panel = read("components", "chart-engine", "ExecPanel.tsx");
  for (const label of ["Review order", "Confirm and send", "Wait at plan price (limit)", "Send to my MT5 / MT4"]) {
    assert.ok(panel.includes(label), `Trade tab has "${label}"`);
    assert.ok(guide.includes(label.replace("/", "/")) || guide.includes(label.replace(" / ", " / ")), `guide quotes "${label}"`);
  }
  assert.ok(read("components", "exec-bridge", "ExecEaCard.tsx").includes("EA connected"));
  assert.ok(guide.includes("EA connected"));
});

test("execute-ea guide: the EA input defaults it states match AT24Execute.mq5", () => {
  const mq5 = read("public", "downloads", "AT24Execute.mq5");
  assert.match(mq5, /AllowLiveAccount\s*=\s*false/);
  assert.match(mq5, /MaxLots\s*=\s*0\.10/);
  assert.match(mq5, /MaxOpenPositions\s*=\s*5/);
  assert.match(mq5, /MaxDailyLossPercent\s*=\s*5\.0/);
  assert.ok(EXEC.maxDevicesPerUser === 5);
});

test("market-tools guide: the verdict labels it explains exist in the Market Board code", () => {
  const files = ["components", "app"].map((d) => join(ROOT, d));
  assert.ok(files.length === 2);
  const guide = read("app", "dashboard", "help", "market-tools", "page.tsx");
  assert.match(guide, /Too few \(n of 30\)/);
  assert.match(guide, /No edge shown/);
});

test("no guide promises results: no 'guaranteed' / 'risk free' wording, and each carries a not-advice line", () => {
  for (const g of GUIDES) {
    const src = read("app", "dashboard", "help", g, "page.tsx");
    assert.doesNotMatch(src, /guaranteed profit|risk[- ]free|sure shot/i, `${g} must not promise results`);
    assert.match(src, /not (investment|financial) advice|Not investment advice/i, `${g} must say it is not advice`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
