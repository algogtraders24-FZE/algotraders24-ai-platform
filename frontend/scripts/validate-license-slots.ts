// scripts/validate-license-slots.ts
// Licence slot rules: a released account needs a free slot to come back; slot changes are serialised per licence; releasing a slot
// through the API counts as a move. Run: npm run validate:license-slots   (the lock test uses the DB but writes no rows)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decideActivation, type ExistingActivation } from "../services/licensing/licenseCore";
import { withLicenseLock } from "../services/licensing/licenseLock";
import { prisma } from "../lib/prisma";

const ROOT = join(__dirname, "..");
const ONE = { maxActivations: 1 };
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
const act = (deviceBindingId: string, status: "ACTIVE" | "DEACTIVATED"): ExistingActivation => ({ deviceBindingId, status });

async function main(): Promise<void> {
  console.log("\nLicence slots - validation\n");

  await test("same ACTIVE account again is idempotent", () => {
    assert.equal(decideActivation("ACTIVE", ONE as never, [act("A", "ACTIVE")], "A").action, "REACTIVATE_EXISTING");
  });

  await test("BYPASS CLOSED: a released account cannot come back while another account holds the only slot", () => {
    const d = decideActivation("ACTIVE", ONE as never, [act("A", "DEACTIVATED"), act("B", "ACTIVE")], "A");
    assert.equal(d.action, "REJECT");
    assert.equal((d as { reason: string }).reason, "ACTIVATION_LIMIT_EXCEEDED");
  });

  await test("a released account may come back when a slot is free", () => {
    assert.equal(decideActivation("ACTIVE", ONE as never, [act("A", "DEACTIVATED")], "A").action, "REACTIVATE_EXISTING");
    assert.equal(decideActivation("ACTIVE", { maxActivations: 2 } as never, [act("A", "DEACTIVATED"), act("B", "ACTIVE")], "A").action, "REACTIVATE_EXISTING");
  });

  await test("a new account is created when there is room and rejected when there is not", () => {
    assert.equal(decideActivation("ACTIVE", ONE as never, [], "A").action, "CREATE");
    assert.equal(decideActivation("ACTIVE", ONE as never, [act("B", "ACTIVE")], "A").action, "REJECT");
  });

  await test("a non-usable licence is still refused first", () => {
    assert.equal((decideActivation("REVOKED", ONE as never, [], "A") as { reason: string }).reason, "LICENSE_NOT_USABLE");
  });

  await test("DB: two holders of the same licence lock never overlap", async () => {
    const id = `validate-slots-${process.pid}-${Date.now()}`;
    let inside = 0;
    let overlap = false;
    const job = () =>
      withLicenseLock(id, async () => {
        inside += 1;
        if (inside > 1) overlap = true;
        await new Promise((r) => setTimeout(r, 150));
        inside -= 1;
      });
    await Promise.all(Array.from({ length: 12 }, job));
    assert.equal(overlap, false);
  });

  await test("DB: different licences are not blocked by each other", async () => {
    const t0 = Date.now();
    const job = (id: string) => withLicenseLock(id, async () => new Promise((r) => setTimeout(r, 1500)));
    await Promise.all([job(`validate-slots-x-${Date.now()}`), job(`validate-slots-y-${Date.now()}`)]);
    assert.ok(Date.now() - t0 < 2900, "two different locks ran one after the other");
  });

  await test("wiring: activate, check, API deactivate and Change-account all go through the same lock; deactivate counts as a move", () => {
    const svc = readFileSync(join(ROOT, "services", "licensing", "licenseService.ts"), "utf8");
    assert.equal((svc.match(/withLicenseLock\(license\.id/g) ?? []).length, 3);
    assert.match(svc, /action: MOVE_AUDIT_ACTION/);
    assert.match(svc, /MOVE_LIMIT_REACHED/);
    assert.match(readFileSync(join(ROOT, "services", "licensing", "moveAccountStore.ts"), "utf8"), /withLicenseLock\(licenseId/);
    assert.match(readFileSync(join(ROOT, "app", "api", "license", "deactivate", "route.ts"), "utf8"), /MOVE_LIMIT_REACHED/);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
