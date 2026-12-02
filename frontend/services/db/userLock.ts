// services/db/userLock.ts
// "Count, then insert" limits are only real when two requests of the same user cannot both count before either inserts. A Postgres
// transaction-scoped advisory lock keyed on (scope, id) serialises them; everything inside must use the given transaction client.
//
// NON-blocking on purpose (same reason as lib/security/aiRateLimit.ts): a blocking lock keeps a pooled connection while it queues,
// so a burst of simultaneous requests can exhaust the pool and break unrelated endpoints. Each attempt tries the lock, and if it is
// taken, ends its transaction at once and retries after a short jittered pause.
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";

const ATTEMPTS = 60;
const BASE_DELAY_MS = 25;
const MAX_DELAY_MS = 250;
const BUSY = Symbol("lock-busy");

export class LockBusyError extends Error {
  constructor(key: string) {
    super(`could not get the lock for ${key} - too many simultaneous requests`);
    this.name = "LockBusyError";
  }
}

export async function withUserLock<T>(scope: string, id: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const key = `${scope}:${id}`;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const result = await prisma.$transaction(
      async (tx) => {
        const [{ acquired }] = await tx.$queryRaw<{ acquired: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${key})) AS acquired`;
        return acquired ? await fn(tx) : (BUSY as unknown as T);
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
    if (result !== (BUSY as unknown as T)) return result;
    await new Promise((r) => setTimeout(r, Math.min(BASE_DELAY_MS * (attempt + 1), MAX_DELAY_MS) + Math.random() * 20));
  }
  throw new LockBusyError(key);
}
