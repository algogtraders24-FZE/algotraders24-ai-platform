// app/api/private/admin/knowledge/support-articles/route.ts
// CS2.2 - admin-only: publish the support chat's articles
// (services/support/support-kb-docs.ts) using the server's own DB + embedding
// configuration, so no one needs production credentials on a laptop.
//
// POST {}                                      -> add articles missing from the KB (never touches existing ones)
// POST { mode: "refresh", titles: ["..."] }   -> republish exactly these articles (new row first, then old removed)
// Every call is audit-logged.
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { requireAdmin } from "@/lib/auth/adminRoute";
import { auditLogService } from "@/services/admin/AuditLogService";
import { publishSupportArticles } from "@/services/support/support-kb-publish";

export const maxDuration = 300;

const MAX_REFRESH_TITLES = 60;

export const POST = withContext(async (req, ctx) => {
  const gate = await requireAdmin(ctx.requestId, ctx.startedAt);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as { mode?: unknown; titles?: unknown };
  const mode = body.mode === "refresh" ? "refresh" : "missing";
  const titles = Array.isArray(body.titles) ? body.titles.filter((t): t is string => typeof t === "string") : [];
  if (mode === "refresh" && (titles.length === 0 || titles.length > MAX_REFRESH_TITLES)) {
    return ApiResponse.error(
      { code: "VALIDATION", message: `refresh needs 1-${MAX_REFRESH_TITLES} titles` },
      ctx.requestId,
      400,
      ctx.startedAt,
    );
  }

  const results = await publishSupportArticles({ actorId: gate.user.profile.id, mode, titles });

  await auditLogService.record({
    actorUserId: gate.user.profile.id,
    action: "knowledge.support_published",
    targetType: "Knowledge",
    metadata: { mode, results },
  });

  return ApiResponse.success({ mode, results }, ctx.requestId, 200, ctx.startedAt);
});
