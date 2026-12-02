// services/licensing/licenseLock.ts
// Serialises everything that changes which accounts hold a licence's slots. "Count the active accounts, then insert one" is only safe
// if two requests for the same licence cannot both count before either inserts (see services/db/userLock.ts for how the lock works
// and why it does not hold a connection while waiting).
import { withUserLock } from "@/services/db/userLock";
import type { Prisma } from "@/lib/generated/prisma/client";

export function withLicenseLock<T>(licenseId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return withUserLock("license", licenseId, fn);
}
