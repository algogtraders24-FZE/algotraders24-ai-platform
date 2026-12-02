// services/chart/chart-quota.service.ts
// The database side of the Analyze / PRAGYA limits (rules: lib/access/chart-quota.ts). Uses the existing RequestLog table (no schema change):
// one row per Analyze run ("chart_analyze") and per PRAGYA answer ("pragya_answer"). The free period starts at the user's first row of either kind.
import { prisma } from "@/lib/prisma";
import { withUserLock } from "@/services/db/userLock";
import type { Prisma } from "@/lib/generated/prisma/client";
import { hasQuantProAccess } from "@/lib/access/quant-pro";
import { decideBacktest, decideQuota, utcDayStart, type BacktestDecision, type QuotaDecision, type QuotaKind } from "@/lib/access/chart-quota";

const KINDS: QuotaKind[] = ["chart_analyze", "pragya_answer"];
/** A backtest that is still running holds its place for this long; a crashed run frees itself afterwards. */
const PENDING_BACKTEST_MS = 10 * 60_000;

type Db = Prisma.TransactionClient | typeof prisma;

async function load(db: Db, userId: string, role: string | undefined, kind: QuotaKind, now: Date, isPro: boolean): Promise<QuotaDecision> {
  const isAdmin = role === "admin";
  const first = await db.requestLog.findFirst({ where: { userId, type: { in: KINDS } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  const usedToday = await db.requestLog.count({ where: { userId, type: kind, createdAt: { gte: utcDayStart(now) } } });
  return decideQuota({ kind, now, firstUseAt: first?.createdAt ?? null, usedToday, isPro: isPro && !isAdmin, isAdmin });
}

const proAccess = (userId: string, role: string | undefined) => (role === "admin" ? Promise.resolve(true) : hasQuantProAccess(userId));

export const chartQuotaService = {
  /** Where the user stands, without using anything up. */
  status: async (userId: string, role: string | undefined, kind: QuotaKind, now = new Date()) => load(prisma, userId, role, kind, now, await proAccess(userId, role)),

  /** Uses one run when the user is within the limits (counted under a per-user lock, so parallel requests cannot overshoot). The
   *  returned decision is the state after counting; `reservationId` lets the caller give it back if the work then fails. */
  async consume(userId: string, role: string | undefined, kind: QuotaKind, now = new Date()): Promise<QuotaDecision & { reservationId?: string }> {
    const isPro = await proAccess(userId, role);
    return withUserLock(`quota-${kind}`, userId, async (tx) => {
      const d = await load(tx, userId, role, kind, now, isPro);
      if (!d.allowed) return d;
      const row = await tx.requestLog.create({ data: { userId, type: kind }, select: { id: true } });
      return { ...d, usedToday: d.usedToday + 1, remainingToday: Math.max(0, d.remainingToday - 1), reservationId: row.id };
    });
  },

  /** Give back a run that produced nothing for the user. */
  async release(reservationId: string): Promise<void> {
    await prisma.requestLog.deleteMany({ where: { id: reservationId } });
  },
};

async function backtestCounts(db: Db, userId: string, now: Date): Promise<{ usedTotal: number; usedToday: number }> {
  const pendingSince = new Date(now.getTime() - PENDING_BACKTEST_MS);
  const counted = (since?: Date) => ({
    userId,
    OR: [
      { type: "algo_test_run", ...(since ? { createdAt: { gte: since } } : {}) },
      { type: "algo_test_pending", createdAt: { gte: since && since > pendingSince ? since : pendingSince } },
    ],
  });
  const usedTotal = await db.requestLog.count({ where: counted() });
  const usedToday = await db.requestLog.count({ where: counted(utcDayStart(now)) });
  return { usedTotal, usedToday };
}

/** Strategy Tester backtests (registry strategies): one free test, then a paid plan. A run reserves its place before it starts
 *  ("algo_test_pending"); it becomes "algo_test_run" when it completes and is removed when it does not. */
export const backtestQuotaService = {
  async status(userId: string, role: string | undefined, now = new Date()): Promise<BacktestDecision> {
    const isAdmin = role === "admin";
    const isPro = await proAccess(userId, role);
    return decideBacktest({ ...(await backtestCounts(prisma, userId, now)), isPro: isPro && !isAdmin, isAdmin });
  },

  async reserve(userId: string, role: string | undefined, now = new Date()): Promise<BacktestDecision & { reservationId?: string }> {
    const isAdmin = role === "admin";
    const isPro = await proAccess(userId, role);
    return withUserLock("quota-backtest", userId, async (tx) => {
      const d = decideBacktest({ ...(await backtestCounts(tx, userId, now)), isPro: isPro && !isAdmin, isAdmin });
      if (!d.allowed) return d;
      const row = await tx.requestLog.create({ data: { userId, type: "algo_test_pending" }, select: { id: true } });
      return { ...d, reservationId: row.id };
    });
  },

  async complete(reservationId: string): Promise<void> {
    await prisma.requestLog.updateMany({ where: { id: reservationId }, data: { type: "algo_test_run" } });
  },

  async release(reservationId: string): Promise<void> {
    await prisma.requestLog.deleteMany({ where: { id: reservationId, type: "algo_test_pending" } });
  },
};
