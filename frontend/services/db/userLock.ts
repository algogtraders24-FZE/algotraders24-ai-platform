// services/db/userLock.ts
// "Count, then insert" limits are only real when two requests of the same user cannot both count before either inserts. A Postgres
// transaction-scoped advisory lock keyed on (scope, user) serialises them; everything inside must use the given transaction client
// (so a waiting request never needs a second pooled connection while holding the lock).
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";

export async function withUserLock<T>(scope: string, userId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${scope}:${userId}`}))`;
      return fn(tx);
    },
    { maxWait: 15_000, timeout: 20_000 },
  );
}
