// app/api/private/signals/cron/auto/route.ts
// Cron (every 15 minutes): admin auto signals (services/chart/auto-signal.service.ts). Does nothing while the admin setting is off.
// PRIVILEGED: a valid cron secret or an admin, never a plain user. Listed in CRON_SECRET_EXEMPT_PATHS (proxy.ts) and vercel.json.
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { requireAdmin } from "@/lib/auth/adminRoute";
import { isValidCronSecret } from "@/lib/intelligence/cron-auth";
import { autoSignalService } from "@/services/chart/auto-signal.service";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

async function handle(req: Request, ctx: { requestId: string; startedAt: number }) {
  if (!isValidCronSecret(req)) {
    const gate = await requireAdmin(ctx.requestId, ctx.startedAt);
    if (!gate.ok) return gate.response;
  }
  return ApiResponse.success(await autoSignalService.run(), ctx.requestId, 200, ctx.startedAt);
}

export const GET = withContext(handle);
export const POST = withContext(handle);
