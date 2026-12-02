// services/licensing/licenseLock.ts
// Serialises everything that changes which accounts hold a licence's slots. "Count the active accounts, then insert one" is only safe
// if two requests for the same licence cannot both count before either inserts: a Postgres transaction-scoped advisory lock keyed
// on the licence id does that (released automatically at commit/rollback, so it works through the transaction-mode pooler).
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";

export async function withLicenseLock<T>(licenseId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`license:${licenseId}`}))`;
      return fn(tx);
    },
    { maxWait: 15_000, timeout: 20_000 },
  );
}
