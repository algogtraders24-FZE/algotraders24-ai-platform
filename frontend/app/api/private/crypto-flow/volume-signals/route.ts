// app/api/private/crypto-flow/volume-signals/route.ts
// Recorded Crypto Flow volume signals and their live scorecard (rules in services/crypto-flow/volume-signals.ts, fixed before any result).
//   GET -> { rows (per signal kind and horizon), latest (newest records), open, total, since }
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { getUserOrNull } from "@/lib/auth/protectedRoute";
import { getVolumeSignals } from "@/services/crypto-flow/volume-signals.service";

export const dynamic = "force-dynamic";

export const GET = withContext(async (_req, ctx) => {
  const user = await getUserOrNull();
  if (!user) return ApiResponse.error({ code: "UNAUTHORIZED", message: "Authentication required" }, ctx.requestId, 401, ctx.startedAt);
  const result = await getVolumeSignals();
  const res = ApiResponse.success(result, ctx.requestId, 200, ctx.startedAt);
  res.headers.set("Cache-Control", "private, max-age=0, s-maxage=60, stale-while-revalidate=120");
  return res;
});
