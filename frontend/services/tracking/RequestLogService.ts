// services/tracking/RequestLogService.ts
// Sprint L2.7 - Phase 6: real, durable request tracking for the two
// metrics L2.5/L2.6 disclosed as "not yet tracked". Backed by the new
// RequestLog Prisma model (append-only, no update/delete path - a pure
// event log). Written by a single additive, best-effort call at the end of
// the market-intelligence analyze route and the knowledge search route -
// this service itself has zero imports from either pipeline, and neither
// route's core logic is touched beyond that one line.
//
// AT24 Security Hardening P1.1 - three new types added for
// lib/security/aiRateLimit.ts's per-user burst limiter and global
// emergency guard (same RequestLog table/infrastructure, no new schema).
// "market_analysis" and "knowledge_search" keep their original,
// unmodified metrics-only meaning; only routes with no prior RequestLog
// history gain a new type.
//
// AT24 Security Hardening P2.2 - "checkout" added for
// lib/security/checkoutRateLimit.ts's shared per-user checkout limiter
// (same table/type reuse pattern as P1.1). That file has its own
// dedicated enforcement logic (count+insert under an advisory lock) - it
// does not call this service's record()/countForUser() for enforcement;
// this class stays what it always was, a logging/observability helper,
// not a rate-limit engine.
import { prisma } from "@/lib/prisma";

export type RequestLogType = "market_analysis" | "knowledge_search" | "quant_chat" | "trading_copilot" | "algo_test_compile" | "checkout" | "chart_analyze" | "pragya_answer" | "algo_test_run" | "support_ask" | "algo_test_ai_run";

export class RequestLogService {
  async record(userId: string, type: RequestLogType): Promise<void> {
    await prisma.requestLog.create({ data: { userId, type } });
  }

  async countForUser(userId: string, type: RequestLogType, periodStart: Date, periodEnd: Date): Promise<number> {
    return prisma.requestLog.count({
      where: { userId, type, createdAt: { gte: periodStart, lte: periodEnd } },
    });
  }

  async countAll(type: RequestLogType, periodStart?: Date, periodEnd?: Date): Promise<number> {
    return prisma.requestLog.count({
      where: {
        type,
        ...(periodStart && periodEnd ? { createdAt: { gte: periodStart, lte: periodEnd } } : {}),
      },
    });
  }
}

export const requestLogService = new RequestLogService();
