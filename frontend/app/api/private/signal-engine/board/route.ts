// app/api/private/signal-engine/board/route.ts
// GET -> the signal engine forward record (rules, per-rule results, recent signals). Signed-in users only; read-only.
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { getUserOrNull } from "@/lib/auth/protectedRoute";
import { prisma } from "@/lib/prisma";
import { buildSignalBoard } from "@/services/signal-engine/board";

export const dynamic = "force-dynamic";

export const GET = withContext(async (_req, ctx) => {
  const user = await getUserOrNull();
  if (!user) return ApiResponse.error({ code: "UNAUTHORIZED", message: "Authentication required" }, ctx.requestId, 401, ctx.startedAt);
  const rows = await prisma.signalEngineSignal.findMany({
    select: { id: true, symbol: true, rule: true, dir: true, signalTime: true, entry: true, stop: true, target: true, status: true, resultR: true },
    orderBy: { signalTime: "desc" },
    take: 5000,
  });
  return ApiResponse.success(buildSignalBoard(rows), ctx.requestId, 200, ctx.startedAt);
});
