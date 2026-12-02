// app/api/private/support/ask/route.ts
// AT24 Copilot - Phase 2 (AT24_COPILOT_SUPPORT_RND.md W1b). ONE request per question:
// starts the SUPPORT run and drives it to its terminal state server-side, streaming progress as
// newline-delimited JSON, instead of the browser making 5-6 sequential create/read/advance calls.
// Same engine as before: startAgentRun + advanceAgentRun (A1-A15 runtime, Phase A generation,
// the AI_ESCALATION policy hook), only the driver moved from the browser to the server.
//
// Events: {type:"accepted"} -> {type:"stage", label} per step -> {type:"done", run, conversationId,
// handoff} | {type:"error", message}. userId comes from the session only, never the body.
import { NextResponse } from "next/server";
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { getUserOrNull } from "@/lib/auth/protectedRoute";
import { Errors } from "@/services/backend/ErrorHandler";
import { checkAndRecordAiRateLimit, AI_RATE_LIMIT_MESSAGE } from "@/lib/security/aiRateLimit";
import { startAgentRun, advanceAgentRun, getAgentRun } from "@/services/agent-framework/api/agent-run-service";
import { composeSupportAnswerStreaming, isEligibleForComposition } from "@/services/support/compose-answer";
import { getActiveHandoffForUserConversation } from "@/services/support/handoff-service";
import { supportStageLabel } from "@/services/support/stage-labels";

export const maxDuration = 60;

const MAX_QUESTION_CHARS = 2000;
const MAX_ADVANCES = 12;
const encoder = new TextEncoder();

function ndjson(event: Record<string, unknown>): Uint8Array {
  return encoder.encode(`${JSON.stringify(event)}\n`);
}

export const POST = withContext(async (req, ctx) => {
  const sessionUser = await getUserOrNull();
  if (!sessionUser) {
    return ApiResponse.error({ code: "UNAUTHORIZED", message: "Authentication required" }, ctx.requestId, 401, ctx.startedAt);
  }

  const body = await req.json().catch(() => null);
  const question = (body as { question?: unknown } | null)?.question;
  const conversationId = (body as { conversationId?: unknown } | null)?.conversationId;
  if (typeof question !== "string" || question.trim().length === 0) {
    throw Errors.validation("question is required (non-empty string)");
  }
  if (question.length > MAX_QUESTION_CHARS) {
    throw Errors.validation(`question must be ${MAX_QUESTION_CHARS} characters or fewer`);
  }
  if (conversationId !== undefined && typeof conversationId !== "string") {
    throw Errors.validation("conversationId must be a string when provided");
  }

  const userId = sessionUser.profile.id;
  const limit = await checkAndRecordAiRateLimit(userId, "support_ask");
  if (!limit.allowed) {
    return ApiResponse.error({ code: "RATE_LIMITED", message: AI_RATE_LIMIT_MESSAGE }, ctx.requestId, 429, ctx.startedAt);
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // If the browser goes away, writing throws: stop writing but let the run finish (answer, credits and ticket stay consistent).
      let gone = false;
      const send = (event: Record<string, unknown>) => {
        if (gone) return;
        try {
          controller.enqueue(ndjson(event));
        } catch {
          gone = true;
        }
      };
      try {
        // Flush something immediately so the response (and the first progress line) does not wait
        // for startAgentRun's database writes.
        send({ type: "open" });
        const started = await startAgentRun({
          userId,
          agentType: "SUPPORT",
          goal: { question: question.trim() },
          conversationId,
        });
        send({ type: "accepted", runId: started.runId, conversationId: started.conversationId });
        // Every SUPPORT run begins with a knowledge search: say so BEFORE it runs, not after.
        send({ type: "stage", label: "Searching the knowledge base…", index: -1, kind: "pre" });

        let announced = 0;
        for (let i = 0; i < MAX_ADVANCES; i++) {
          const result = await advanceAgentRun(userId, started.runId, { skipComposition: true });
          if (!result) throw new Error("run not found");

          const timeline = result.observability.timeline;
          for (const item of timeline) {
            if (item.index >= announced) {
              send({ type: "stage", label: supportStageLabel(item), index: item.index, kind: item.kind });
              announced = item.index + 1;
            }
          }

          if (result.terminal) {
            // AT24 Copilot Phase 3.3: write the answer to the user as it is composed (whole, compliance-
            // scanned sentences). If nothing was stored the client discards any text it showed ("reset")
            // and the raw cited passages render exactly as before.
            let observability = result.observability;
            if (isEligibleForComposition(observability.run?.output)) {
              send({ type: "stage", label: "Writing the answer…", index: -2, kind: "compose" });
              const composed = await composeSupportAnswerStreaming(started.runId, userId, (text) => send({ type: "token", text })).catch(() => false);
              if (composed) {
                const refreshed = await getAgentRun(userId, started.runId);
                if (refreshed) observability = refreshed;
              } else {
                send({ type: "reset" });
              }
            }
            const handoff = started.conversationId
              ? await getActiveHandoffForUserConversation(userId, started.conversationId).catch(() => null)
              : null;
            send({ type: "done", run: observability, runId: started.runId, conversationId: started.conversationId, handoff });
            return;
          }
        }
        send({ type: "error", message: "This is taking longer than expected. Please try again." });
      } catch (err) {
        console.error("[support-ask] failed", err);
        send({ type: "error", message: "Something went wrong while answering. Please try again." });
      } finally {
        try {
          controller.close();
        } catch {
          // already closed because the client disconnected
        }
      }
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Request-Id": ctx.requestId,
    },
  });
});
