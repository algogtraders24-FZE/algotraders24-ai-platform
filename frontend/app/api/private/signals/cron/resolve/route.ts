// app/api/private/signals/cron/resolve/route.ts
// Cron (every 30 minutes): follows the open Pro Chart signals of every user on the candles that came after them, so the live record (target or stop reached)
// keeps growing without anybody opening the page. PRIVILEGED: a valid cron secret or an admin, never a plain user.
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { requireAdmin } from "@/lib/auth/adminRoute";
import { isValidCronSecret } from "@/lib/intelligence/cron-auth";
import { chartSignalService } from "@/services/chart/chart-signal.service";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function handle(req: Request, ctx: { requestId: string; startedAt: number }) {
  if (!isValidCronSecret(req)) {
    const gate = await requireAdmin(ctx.requestId, ctx.startedAt);
    if (!gate.ok) return gate.response;
  }
  const changed = await chartSignalService.resolveAllOpen();
  return ApiResponse.success({ changed }, ctx.requestId, 200, ctx.startedAt);
}

// GET is Vercel Cron's invocation method; POST kept for manual runs.
export const GET = withContext(handle);
export const POST = withContext(handle);
