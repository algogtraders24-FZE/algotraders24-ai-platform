// app/api/private/signals/live-record/route.ts
// GET ?score=0..100 -> what setups at this score have really done (latest resolved signals of all users). Used by the chip on the plan card.
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { getUserOrNull } from "@/lib/auth/protectedRoute";
import { chartSignalService } from "@/services/chart/chart-signal.service";
import { LIVE_RECORD_WINDOW } from "@/lib/chart-engine/signals/live-record";

export const dynamic = "force-dynamic";

export const GET = withContext(async (req, ctx) => {
  const user = await getUserOrNull();
  if (!user) return ApiResponse.error({ code: "UNAUTHORIZED", message: "Authentication required" }, ctx.requestId, 401, ctx.startedAt);
  const score = Number(new URL(req.url).searchParams.get("score"));
  if (!Number.isInteger(score) || score < 0 || score > 100) return ApiResponse.error({ code: "VALIDATION", message: "score must be a whole number from 0 to 100." }, ctx.requestId, 400, ctx.startedAt);
  const record = await chartSignalService.liveRecord(score);
  return ApiResponse.success({ ...record, windowSize: LIVE_RECORD_WINDOW }, ctx.requestId, 200, ctx.startedAt);
});
