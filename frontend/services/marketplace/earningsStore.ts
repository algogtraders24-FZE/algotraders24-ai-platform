// services/marketplace/earningsStore.ts
// Seller self-serve Phase 4: the earnings ledger and payout requests. Pure policy lives in lib/marketplace/earnings.ts.
//   recordSaleEarning   - called INSIDE the purchase transaction (a sale can never exist without its ledger row)
//   getSellerEarnings   - the seller's own dashboard numbers
//   requestPayout       - reserves every available earning for one USDT payout request (all-or-nothing, no partial splits)
//   adminListPayouts / markPayoutPaid / rejectPayout - the only admin work: confirm a transfer was sent
//   reverseEarningForPurchase / reverseSaleByProviderRef - a refunded sale stops being owed (also taken out of an open
//   payout request); refused once the money was paid out (needs a manual decision)
import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isPlatformOwner } from "@/lib/marketplace/selfServe";
import { availableAtFor, computeSaleSplit, payoutBlocker, summarizeEarnings, validatePayoutAddress, cents, type EarningsSummary } from "@/lib/marketplace/earnings";

type Tx = Prisma.TransactionClient;

/** Write the ledger row for one completed purchase. No row (returns null) for the platform owner's own products. */
export async function recordSaleEarning(
  tx: Tx,
  input: { purchaseId: string; marketplaceListingId: string; amount: number; currency: string; purchasedAt: Date },
) {
  const listing = await tx.marketplaceListing.findUnique({ where: { id: input.marketplaceListingId }, select: { sellerId: true } });
  if (!listing) return null;
  const seller = await tx.user.findUnique({ where: { id: listing.sellerId }, select: { email: true } });
  if (!seller || isPlatformOwner(seller.email)) return null;
  if (!(input.amount > 0)) return null;
  const split = computeSaleSplit(input.amount);
  return tx.sellerEarning.create({
    data: {
      sellerId: listing.sellerId,
      purchaseId: input.purchaseId,
      listingId: input.marketplaceListingId,
      currency: input.currency,
      ...split,
      availableAt: availableAtFor(input.purchasedAt),
    },
  });
}

export interface SellerEarningsView {
  summary: EarningsSummary;
  sales: { id: string; listingId: string; listingTitle: string; grossAmount: number; commissionAmount: number; gatewayFee: number; netAmount: number; status: string; availableAt: string; createdAt: string }[];
  payouts: { id: string; amount: number; network: string; address: string; status: string; txRef: string | null; note: string | null; createdAt: string; decidedAt: string | null }[];
}

export async function getSellerEarnings(sellerId: string, now: Date = new Date()): Promise<SellerEarningsView> {
  const all = await prisma.sellerEarning.findMany({ where: { sellerId }, orderBy: { createdAt: "desc" } });
  const payouts = await prisma.sellerPayout.findMany({ where: { sellerId }, orderBy: { createdAt: "desc" }, take: 50 });
  const titles = new Map(
    (await prisma.marketplaceListing.findMany({ where: { id: { in: Array.from(new Set(all.map((e) => e.listingId))) } }, select: { id: true, title: true } })).map((l) => [l.id, l.title]),
  );
  return {
    summary: summarizeEarnings(all, now),
    sales: all.slice(0, 100).map((e) => ({
      id: e.id, listingId: e.listingId, listingTitle: titles.get(e.listingId) ?? "(listing)", grossAmount: e.grossAmount, commissionAmount: e.commissionAmount,
      gatewayFee: e.gatewayFee, netAmount: e.netAmount, status: e.status, availableAt: e.availableAt.toISOString(), createdAt: e.createdAt.toISOString(),
    })),
    payouts: payouts.map((p) => ({
      id: p.id, amount: p.amount, network: p.network, address: p.address, status: p.status, txRef: p.txRef, note: p.note,
      createdAt: p.createdAt.toISOString(), decidedAt: p.decidedAt?.toISOString() ?? null,
    })),
  };
}

export type PayoutResult = { ok: true; payoutId: string; amount: number } | { ok: false; code: string; message: string };

/** Reserve ALL currently available earnings for one payout request. */
export async function requestPayout(sellerId: string, input: { network: string; address: string }, now: Date = new Date()): Promise<PayoutResult> {
  const addrErr = validatePayoutAddress(input.network, input.address);
  if (addrErr) return { ok: false, code: "BAD_ADDRESS", message: addrErr };
  return prisma.$transaction(async (tx) => {
    const open = await tx.sellerPayout.count({ where: { sellerId, status: "REQUESTED" } });
    if (open > 0) return { ok: false as const, code: "OPEN_REQUEST", message: "You already have a payout request waiting for payment." };
    const rows = await tx.sellerEarning.findMany({ where: { sellerId, status: "PENDING", payoutId: null, availableAt: { lte: now } }, orderBy: { createdAt: "asc" } });
    const total = cents(rows.reduce((s, r) => s + r.netAmount, 0));
    const blocked = payoutBlocker(total);
    if (blocked) return { ok: false as const, code: "BELOW_MINIMUM", message: blocked };
    const payout = await tx.sellerPayout.create({ data: { sellerId, amount: total, network: input.network, address: input.address.trim(), method: "USDT" } });
    // The WHERE re-states "still free", so a concurrent request cannot reserve the same earnings twice.
    const claimed = await tx.sellerEarning.updateMany({ where: { id: { in: rows.map((r) => r.id) }, status: "PENDING", payoutId: null }, data: { payoutId: payout.id } });
    if (claimed.count !== rows.length) throw new Error("Earnings changed while the payout was being created - please try again.");
    return { ok: true as const, payoutId: payout.id, amount: total };
  });
}

export async function adminListPayouts(status?: string) {
  const rows = await prisma.sellerPayout.findMany({ where: status ? { status } : {}, orderBy: { createdAt: "desc" }, take: 200 });
  const users = new Map((await prisma.user.findMany({ where: { id: { in: Array.from(new Set(rows.map((r) => r.sellerId))) } }, select: { id: true, email: true, name: true } })).map((u) => [u.id, u]));
  return rows.map((p) => ({
    id: p.id, sellerId: p.sellerId, sellerEmail: users.get(p.sellerId)?.email ?? null, sellerName: users.get(p.sellerId)?.name ?? null,
    amount: p.amount, network: p.network, address: p.address, status: p.status, txRef: p.txRef, note: p.note,
    createdAt: p.createdAt.toISOString(), decidedAt: p.decidedAt?.toISOString() ?? null,
  }));
}

export async function markPayoutPaid(payoutId: string, txRef: string): Promise<{ ok: boolean; code?: string }> {
  const ref = txRef.trim();
  if (ref.length < 6 || ref.length > 200) return { ok: false, code: "BAD_TX_REF" };
  return prisma.$transaction(async (tx) => {
    const p = await tx.sellerPayout.findUnique({ where: { id: payoutId } });
    if (!p) return { ok: false, code: "NOT_FOUND" };
    if (p.status !== "REQUESTED") return { ok: false, code: "NOT_OPEN" };
    await tx.sellerPayout.update({ where: { id: payoutId }, data: { status: "PAID", txRef: ref, decidedAt: new Date() } });
    await tx.sellerEarning.updateMany({ where: { payoutId, status: "PENDING" }, data: { status: "PAID" } });
    return { ok: true };
  });
}

export async function rejectPayout(payoutId: string, note: string): Promise<{ ok: boolean; code?: string }> {
  return prisma.$transaction(async (tx) => {
    const p = await tx.sellerPayout.findUnique({ where: { id: payoutId } });
    if (!p) return { ok: false, code: "NOT_FOUND" };
    if (p.status !== "REQUESTED") return { ok: false, code: "NOT_OPEN" };
    await tx.sellerPayout.update({ where: { id: payoutId }, data: { status: "REJECTED", note: note.trim().slice(0, 300) || null, decidedAt: new Date() } });
    // The money goes back to "available"/"holding" by its own date.
    await tx.sellerEarning.updateMany({ where: { payoutId, status: "PENDING" }, data: { payoutId: null } });
    return { ok: true };
  });
}

/** A refunded sale stops being owed. A sale waiting inside an open payout request is taken out of it (the request amount goes
 *  down; an emptied request is rejected). Refused (needs a manual decision) once the money has been paid out. Every write is
 *  conditional, so it cannot race the payout request or the "mark paid" action. */
export async function reverseEarningForPurchase(purchaseId: string): Promise<{ ok: boolean; code?: string }> {
  return prisma.$transaction(async (tx) => {
    const e = await tx.sellerEarning.findUnique({ where: { purchaseId } });
    if (!e) return { ok: true, code: "NO_EARNING" };
    if (e.status === "REVERSED") return { ok: true, code: "ALREADY_REVERSED" };
    if (e.status === "PAID") return { ok: false, code: "ALREADY_PAID" };

    const claimed = await tx.sellerEarning.updateMany({ where: { id: e.id, status: "PENDING", payoutId: e.payoutId }, data: { status: "REVERSED", payoutId: null } });
    if (claimed.count !== 1) throw new Error("The sale changed while it was being reversed - please try again.");
    if (!e.payoutId) return { ok: true };

    const payout = await tx.sellerPayout.findUnique({ where: { id: e.payoutId } });
    if (!payout || payout.status !== "REQUESTED") throw new Error("The payout request changed while the sale was being reversed - please try again.");
    const amount = cents(Math.max(0, payout.amount - e.netAmount));
    const updated = await tx.sellerPayout.updateMany({
      where: { id: payout.id, status: "REQUESTED" },
      data: amount > 0 ? { amount, note: "Adjusted: a refunded sale was removed from this request." } : { amount: 0, status: "REJECTED", note: "All sales in this request were refunded.", decidedAt: new Date() },
    });
    if (updated.count !== 1) throw new Error("The payout request changed while the sale was being reversed - please try again.");
    return { ok: true, code: "REMOVED_FROM_PAYOUT" };
  });
}

/** Refund entry point for payment webhooks and the admin: find the sale by the payment provider's reference. The purchase is
 *  marked REFUNDED, which is what cancels its referral commission and contract rebates (lib/rewards/lifecycle.ts purchaseVoided),
 *  then the seller earning is reversed. The buyer's licence is not touched here. */
export async function reverseSaleByProviderRef(providerRef: string): Promise<{ ok: boolean; code?: string; purchaseId?: string }> {
  const purchase = await prisma.purchase.findUnique({ where: { providerRef }, select: { id: true } });
  if (!purchase) return { ok: false, code: "PURCHASE_NOT_FOUND" };
  await prisma.purchase.updateMany({ where: { id: purchase.id, status: "COMPLETED" }, data: { status: "REFUNDED" } });
  const r = await reverseEarningForPurchase(purchase.id);
  return { ...r, purchaseId: purchase.id };
}
