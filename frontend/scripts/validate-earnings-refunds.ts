// scripts/validate-earnings-refunds.ts
// A refunded sale must stop being owed to the seller. Run: npm run validate:earnings-refunds
// Uses the real DB with rows under a throwaway seller id (no foreign keys on these two tables) and deletes them afterwards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reverseEarningForPurchase, reverseSaleByProviderRef } from "../services/marketplace/earningsStore";
import { prisma } from "../lib/prisma";

const ROOT = join(__dirname, "..");
const SELLER = `validate-refunds-${process.pid}-${Date.now().toString(36)}`;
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

let n = 0;
async function earning(net: number, extra: { status?: string; payoutId?: string | null } = {}) {
  n += 1;
  return prisma.sellerEarning.create({
    data: {
      sellerId: SELLER, purchaseId: `${SELLER}-p${n}`, listingId: `${SELLER}-l`, grossAmount: net, commissionRate: 0.1, commissionAmount: 0,
      gatewayFee: 0, netAmount: net, availableAt: new Date(Date.now() - 1000), status: extra.status ?? "PENDING", payoutId: extra.payoutId ?? null,
    },
  });
}
const payout = (amount: number, status = "REQUESTED") =>
  prisma.sellerPayout.create({ data: { sellerId: SELLER, amount, network: "TRC20", address: "validate-address", status } });
const fresh = (id: string) => prisma.sellerEarning.findUniqueOrThrow({ where: { id } });

async function cleanup(): Promise<void> {
  await prisma.sellerEarning.deleteMany({ where: { sellerId: SELLER } });
  await prisma.sellerPayout.deleteMany({ where: { sellerId: SELLER } });
  await prisma.purchase.deleteMany({ where: { providerRef: { startsWith: SELLER } } });
}

async function main(): Promise<void> {
  console.log("\nRefunds stop seller earnings - validation\n");
  try {
    await test("a free (not yet requested) sale is reversed", async () => {
      const e = await earning(40);
      assert.deepEqual(await reverseEarningForPurchase(e.purchaseId), { ok: true });
      assert.equal((await fresh(e.id)).status, "REVERSED");
    });

    await test("reversing twice is a no-op", async () => {
      const e = await earning(10);
      await reverseEarningForPurchase(e.purchaseId);
      assert.equal((await reverseEarningForPurchase(e.purchaseId)).code, "ALREADY_REVERSED");
    });

    await test("a sale inside an open payout request is removed and the request amount goes down", async () => {
      const p = await payout(90);
      const a = await earning(60, { payoutId: p.id });
      await earning(30, { payoutId: p.id });
      assert.equal((await reverseEarningForPurchase(a.purchaseId)).code, "REMOVED_FROM_PAYOUT");
      const after = await prisma.sellerPayout.findUniqueOrThrow({ where: { id: p.id } });
      assert.equal(after.amount, 30);
      assert.equal(after.status, "REQUESTED");
      const row = await fresh(a.id);
      assert.equal(row.status, "REVERSED");
      assert.equal(row.payoutId, null);
    });

    await test("a payout request whose only sale is refunded is rejected, never left to be paid", async () => {
      const p = await payout(55);
      const e = await earning(55, { payoutId: p.id });
      await reverseEarningForPurchase(e.purchaseId);
      const after = await prisma.sellerPayout.findUniqueOrThrow({ where: { id: p.id } });
      assert.equal(after.status, "REJECTED");
      assert.equal(after.amount, 0);
    });

    await test("an already paid sale is refused (manual decision) and left untouched", async () => {
      const p = await payout(20, "PAID");
      const e = await earning(20, { status: "PAID", payoutId: p.id });
      assert.deepEqual(await reverseEarningForPurchase(e.purchaseId), { ok: false, code: "ALREADY_PAID" });
      assert.equal((await fresh(e.id)).status, "PAID");
    });

    await test("a purchase without an earning (platform's own product) is fine", async () => {
      assert.equal((await reverseEarningForPurchase(`${SELLER}-none`)).code, "NO_EARNING");
    });

    await test("a refund by payment reference marks the purchase REFUNDED (cancels referral and rebates) and reverses the earning", async () => {
      const ref = `${SELLER}-ref`;
      const sale = await prisma.purchase.create({ data: { buyerId: `${SELLER}-b`, marketplaceListingId: `${SELLER}-l`, tradingSystemId: `${SELLER}-t`, amount: 0, providerRef: ref, status: "COMPLETED" } });
      const e = await prisma.sellerEarning.create({ data: { sellerId: SELLER, purchaseId: sale.id, listingId: `${SELLER}-l`, grossAmount: 5, commissionRate: 0.1, commissionAmount: 0, gatewayFee: 0, netAmount: 5, availableAt: new Date(), status: "PENDING" } });
      assert.equal((await reverseSaleByProviderRef(ref)).ok, true);
      assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: sale.id } })).status, "REFUNDED");
      assert.equal((await fresh(e.id)).status, "REVERSED");
      assert.equal((await reverseSaleByProviderRef(`${SELLER}-unknown`)).code, "PURCHASE_NOT_FOUND");
    });

    await test("wiring: both payment webhooks and the admin route call the reversal", () => {
      for (const f of [
        ["app", "api", "webhooks", "nowpayments", "route.ts"],
        ["app", "api", "webhooks", "stripe", "route.ts"],
        ["app", "api", "private", "admin", "seller-payouts", "route.ts"],
      ]) {
        assert.match(readFileSync(join(ROOT, ...f), "utf8"), /reverseSaleByProviderRef\(/, f.join("/"));
      }
    });
  } finally {
    await cleanup();
    await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
