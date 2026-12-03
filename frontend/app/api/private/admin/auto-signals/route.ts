// app/api/private/admin/auto-signals/route.ts
// Admin setting for auto signals: GET the setting; POST { action: "save" | "test" | "run" }. Admin only (cross-origin posts are refused by proxy.ts).
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { requireAdmin } from "@/lib/auth/adminRoute";
import { autoSignalService } from "@/services/chart/auto-signal.service";
import { cleanSymbols } from "@/lib/chart-engine/signals/auto";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

export const GET = withContext(async (_req: Request, ctx: { requestId: string; startedAt: number }) => {
  const gate = await requireAdmin(ctx.requestId, ctx.startedAt);
  if (!gate.ok) return gate.response;
  return ApiResponse.success(await autoSignalService.status(gate.user.profile.id), ctx.requestId, 200, ctx.startedAt);
});

export const POST = withContext(async (req: Request, ctx: { requestId: string; startedAt: number }) => {
  const gate = await requireAdmin(ctx.requestId, ctx.startedAt);
  if (!gate.ok) return gate.response;
  const body = (await req.json().catch(() => null)) as { action?: unknown; on?: unknown; symbols?: unknown } | null;
  if (body?.action === "test") return ApiResponse.success({ delivered: await autoSignalService.test(gate.user.profile.id) }, ctx.requestId, 200, ctx.startedAt);
  if (body?.action === "run") return ApiResponse.success(await autoSignalService.run(), ctx.requestId, 200, ctx.startedAt);
  if (body?.action === "save" && typeof body.on === "boolean" && Array.isArray(body.symbols)) {
    await autoSignalService.save(gate.user.profile.id, { on: body.on, symbols: cleanSymbols(body.symbols) });
    return ApiResponse.success(await autoSignalService.status(gate.user.profile.id), ctx.requestId, 200, ctx.startedAt);
  }
  return ApiResponse.error({ code: "VALIDATION", message: "Unknown action." }, ctx.requestId, 400, ctx.startedAt);
});
