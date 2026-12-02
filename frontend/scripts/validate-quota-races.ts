// scripts/validate-quota-races.ts
// Daily/free limits must hold when many requests arrive at once. Run: npm run validate:quota-races
// Uses the real DB under a throwaway user id (RequestLog and ExecOrder rows have no user foreign key to satisfy here) and cleans up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chartQuotaService, backtestQuotaService } from "../services/chart/chart-quota.service";
import { CHART_QUOTA, BACKTEST_QUOTA } from "../lib/access/chart-quota";
import { prisma } from "../lib/prisma";

const ROOT = join(__dirname, "..");
const USER = `validate-quota-${process.pid}-${Date.now().toString(36)}`;
let passed = 0;
let failed = 0;
async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`  FAIL - ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
  }
}
const clear = () => prisma.requestLog.deleteMany({ where: { userId: { startsWith: USER } } });
const parallel = <T>(n: number, f: () => Promise<T>) => Promise.all(Array.from({ length: n }, f));

async function main(): Promise<void> {
  console.log("\nQuota races - validation\n");
  try {
    await test("PRAGYA: with one answer left today, 25 parallel requests use exactly one (and do not exhaust the pool)", async () => {
      const u = `${USER}-p`;
      await prisma.requestLog.createMany({ data: Array.from({ length: CHART_QUOTA.freePragyaDaily - 1 }, () => ({ userId: u, type: "pragya_answer" })) });
      const results = await parallel(25, () => chartQuotaService.consume(u, "user", "pragya_answer"));
      assert.equal(results.filter((r) => r.allowed).length, 1);
      assert.equal(await prisma.requestLog.count({ where: { userId: u, type: "pragya_answer" } }), CHART_QUOTA.freePragyaDaily);
    });

    await test("PRAGYA: a released (failed) answer can be used again", async () => {
      const u = `${USER}-r`;
      const first = await chartQuotaService.consume(u, "user", "pragya_answer");
      assert.ok(first.reservationId);
      await chartQuotaService.release(first.reservationId!);
      assert.equal(await prisma.requestLog.count({ where: { userId: u } }), 0);
    });

    await test("backtest: 6 parallel requests get the free test exactly once", async () => {
      const u = `${USER}-b`;
      const results = await parallel(6, () => backtestQuotaService.reserve(u, "user"));
      assert.equal(results.filter((r) => r.allowed).length, BACKTEST_QUOTA.freeTotal);
    });

    await test("backtest: a failed run gives the free test back; a completed one does not", async () => {
      const u = `${USER}-c`;
      const a = await backtestQuotaService.reserve(u, "user");
      await backtestQuotaService.release(a.reservationId!);
      const b = await backtestQuotaService.reserve(u, "user");
      assert.ok(b.allowed);
      await backtestQuotaService.complete(b.reservationId!);
      await backtestQuotaService.release(b.reservationId!); // release never removes a completed run
      assert.equal((await backtestQuotaService.reserve(u, "user")).allowed, false);
    });

    await test("backtest: a reservation left behind by a crashed run stops counting after 10 minutes", async () => {
      const u = `${USER}-s`;
      await prisma.requestLog.create({ data: { userId: u, type: "algo_test_pending", createdAt: new Date(Date.now() - 11 * 60_000) } });
      assert.ok((await backtestQuotaService.status(u, "user")).allowed);
    });

    await test("wiring: execute orders and devices are limited under a lock too", () => {
      assert.match(readFileSync(join(ROOT, "services", "exec-bridge", "service.ts"), "utf8"), /createOrderWithLimits\(/);
      assert.match(readFileSync(join(ROOT, "services", "exec-bridge", "prisma-store.ts"), "utf8"), /withUserLock\("exec-order"/);
      assert.match(readFileSync(join(ROOT, "app", "api", "private", "exec", "devices", "route.ts"), "utf8"), /withUserLock\("exec-device"/);
      const pragya = readFileSync(join(ROOT, "app", "api", "private", "pragya", "analyze", "route.ts"), "utf8");
      assert.equal((pragya.match(/giveBack\(\)/g) ?? []).length, 4);
    });
  } finally {
    await clear();
    await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
