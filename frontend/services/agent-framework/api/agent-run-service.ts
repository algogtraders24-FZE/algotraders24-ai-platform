// services/agent-framework/api/agent-run-service.ts
// AT24 Agent Framework - A15. The API-facing orchestration seam for
// /dashboard/agents.
//
// LOCKED (owner G14):
//  - This module NEVER reimplements the runtime, planner, authorization,
//    credit or integrity logic. It selects a canonical AgentDefinition for
//    a requested agent type and DELEGATES to the shared `agentRuntime`
//    (startRun / tick) + the ownership-scoped observability read model.
//  - `userId` is ALWAYS supplied by the caller from the server session -
//    never from a request body. Every run read/advance is ownership-checked
//    (getRunForUser / getRunObservability({ requesterId })).
//  - Execution stays bounded + resumable: startRun creates a queued run and
//    returns; each `advance` drives ONE `tick()` (one persisted slice) and
//    returns. No route ever runs a whole agent to completion in one request.

import type { AgentType } from "../agent-type-registry";
import { AGENT_TYPE_REGISTRY, isRegisteredAgentType } from "../agent-type-registry";
import { agentRuntime } from "../runtime/agent-runtime";
import { agentRunRepository } from "../runtime/agent-run.repository";
import { isTerminalRunStatus } from "@/types/agent-framework";
import { getRunObservability, type RunObservability } from "../evaluation/observability";
import { researchAgentDefinition } from "../agents/research-agent";
import { marketIntelligenceAgentDefinition } from "../agents/market-intelligence-agent";
import { strategyResearchAgentDefinition } from "../agents/strategy-research-agent";
import { supportAgentDefinition } from "../agents/support-agent";
import type { AgentDefinition } from "@/types/agent-framework";
import { generateSupportAnswerForRun, isEligibleForGeneration } from "@/services/support/generate-answer";
import { normalizeConversationId } from "@/services/support/conversation-context";
import { ensureSupportHandoff, shouldAutoCreateHandoff, autoTicketBudgetLeft } from "@/services/support/handoff-service";
import { buildRetrievalQuery, looksLikeFollowUp } from "@/services/support/follow-up-query";
import { composeSupportAnswerForRun, isEligibleForComposition } from "@/services/support/compose-answer";
import { randomUUID } from "node:crypto";

/** The agent types that have a real, callable canonical definition today
 *  (A11-A13, + CS1 SUPPORT). The other AGENT_TYPE_REGISTRY entries are declared
 *  but have no specialist/definition yet - they are not startable through this API. */
export const RUNNABLE_AGENT_TYPES = ["RESEARCH", "MARKET_INTELLIGENCE", "STRATEGY_RESEARCH", "SUPPORT"] as const;
export type RunnableAgentType = (typeof RUNNABLE_AGENT_TYPES)[number];

const DEFINITION_FACTORIES: Record<RunnableAgentType, () => AgentDefinition> = {
  RESEARCH: () => researchAgentDefinition(),
  MARKET_INTELLIGENCE: () => marketIntelligenceAgentDefinition(),
  STRATEGY_RESEARCH: () => strategyResearchAgentDefinition(),
  SUPPORT: () => supportAgentDefinition(),
};

export function isRunnableAgentType(value: unknown): value is RunnableAgentType {
  return typeof value === "string" && (RUNNABLE_AGENT_TYPES as readonly string[]).includes(value);
}

export interface AgentTypeInfo {
  type: RunnableAgentType;
  label: string;
  description: string;
  defaultTools: readonly string[];
  autonomyCap: number;
  goalHint: string;
}

const GOAL_HINTS: Record<RunnableAgentType, string> = {
  RESEARCH: 'e.g. { "question": "What does my knowledge base say about gold liquidity?", "symbol": "XAUUSD" }',
  MARKET_INTELLIGENCE: 'e.g. { "symbol": "XAUUSD", "timeframe": "1h" }',
  STRATEGY_RESEARCH: 'e.g. { "strategyId": "golden", "symbol": "XAUUSD", "timeframe": "5m" }',
  SUPPORT: 'e.g. { "question": "How do I upgrade my plan, and what is my subscription status?" }',
};

/** The types a user can actually start, with display metadata. Pure read of
 *  the code registry - no DB. */
export function listRunnableAgentTypes(): AgentTypeInfo[] {
  return RUNNABLE_AGENT_TYPES.map((type) => {
    const spec = AGENT_TYPE_REGISTRY[type];
    return {
      type,
      label: spec.label,
      description: spec.description,
      defaultTools: spec.defaultTools,
      autonomyCap: spec.autonomyCap,
      goalHint: GOAL_HINTS[type],
    };
  });
}

export class UnknownAgentTypeError extends Error {
  constructor(type: string) {
    super(
      isRegisteredAgentType(type as AgentType)
        ? `agent type "${type}" is registered but has no runnable definition yet`
        : `unknown agent type "${type}"`,
    );
    this.name = "UnknownAgentTypeError";
  }
}

export interface StartAgentRunInput {
  /** From the server session. Never a request-body value. */
  userId: string;
  agentType: string;
  /** The goal - a string or a plain object; shape is the agent's concern. */
  goal: unknown;
  /** How the run was initiated. Defaults to "manual" (the interactive
   *  /dashboard/agents path). AT24 Automation passes "schedule" for a
   *  scheduled automation run so the AgentRun row records the real origin. */
  trigger?: "manual" | "schedule";
  /** Phase B (Support conversation continuity), SUPPORT only - continues an
   *  existing conversation when supplied and well-shaped, otherwise a new
   *  conversation id is generated. Ignored for every other agent type. */
  conversationId?: string;
}

export interface StartAgentRunResult {
  runId: string;
  /** Present only when agentType is SUPPORT (Phase B). The caller should
   *  pass this back as `conversationId` on the NEXT turn to continue the
   *  same conversation. */
  conversationId?: string;
}

/** SUPPORT only: when this turn continues a conversation and is a short follow-up ("and what
 *  about the Pro plan?"), add `retrievalQuestion` so the knowledge search anchors on the previous
 *  question. The user's own question is left exactly as typed. Best-effort: any failure leaves the
 *  goal unchanged. */
async function withFollowUpRetrievalQuery(input: StartAgentRunInput): Promise<unknown> {
  const goal = input.goal ?? {};
  if (input.agentType !== "SUPPORT") return goal;
  const conversationId = normalizeConversationId(input.conversationId);
  const question = typeof goal === "string" ? goal : (goal as { question?: unknown }).question;
  if (!conversationId || typeof question !== "string" || !looksLikeFollowUp(question)) return goal;
  try {
    const prior = await agentRunRepository.listRunsForConversation(input.userId, conversationId, 3);
    const previousQuestions = prior
      .map((r) => (r.input as { question?: unknown } | null)?.question)
      .filter((q): q is string => typeof q === "string" && q.trim().length > 0);
    const retrievalQuestion = buildRetrievalQuery(question, previousQuestions);
    if (retrievalQuestion === question.trim()) return goal;
    return typeof goal === "string" ? { question: goal, retrievalQuestion } : { ...(goal as object), retrievalQuestion };
  } catch {
    return goal;
  }
}

/** Create a queued run for `agentType` and return its id. No execution
 *  happens here (startRun persists a `queued` row and returns).
 *
 *  SUPPORT runs additionally get a `conversation.id` tag written into the
 *  run's own `metadata` Json column (additive patch, same zero-migration
 *  pattern P1's resolutionConfirmation and Phase A's output patch already
 *  used) - this is what services/support/generate-answer.ts reads to find
 *  a conversation's prior turns. Every other agent type is untouched. */
export async function startAgentRun(input: StartAgentRunInput): Promise<StartAgentRunResult> {
  if (!isRunnableAgentType(input.agentType)) throw new UnknownAgentTypeError(input.agentType);
  const definition = DEFINITION_FACTORIES[input.agentType]();
  const goal = await withFollowUpRetrievalQuery(input);
  const { runId } = await agentRuntime.startRun({
    definition,
    input: goal,
    userId: input.userId,
    trigger: input.trigger ?? "manual",
  });

  if (input.agentType !== "SUPPORT") return { runId };

  const conversationId = normalizeConversationId(input.conversationId) ?? randomUUID();
  const created = await agentRunRepository.getRun(runId);
  const existingMetadata = (created?.metadata ?? {}) as Record<string, unknown>;
  await agentRunRepository.patchRun(runId, {
    metadata: { ...existingMetadata, conversation: { id: conversationId } },
  });

  return { runId, conversationId };
}

/** Read credits + evaluation from the SAME instances the shared runtime
 *  wrote with, so the model is internally consistent regardless of the
 *  backing store (Prisma in prod; in-memory under the test escape hatch). */
function observabilityDeps(userId: string) {
  return {
    requesterId: userId,
    creditLedger: agentRuntime.creditLedger,
    evaluation: agentRuntime.evaluation,
  };
}

/** The ownership-scoped observability model for one run, or null if the run
 *  does not exist OR does not belong to `userId`. */
export async function getAgentRun(userId: string, runId: string): Promise<RunObservability | null> {
  return getRunObservability(runId, observabilityDeps(userId));
}

export interface AdvanceResult {
  observability: RunObservability;
  terminal: boolean;
  /** true when this call actually executed a slice (vs. the run was already terminal). */
  advanced: boolean;
}

/** Drive ONE bounded slice of the run (one `tick()`), then return the
 *  ownership-scoped observability model. A no-op (advanced:false) if the run
 *  is already terminal. Returns null if the run is not the caller's. */
export async function advanceAgentRun(
  userId: string,
  runId: string,
  options: { skipComposition?: boolean } = {},
): Promise<AdvanceResult | null> {
  const owned = await agentRunRepository.getRunForUser(runId, userId);
  if (!owned) return null;

  let advanced = false;
  if (!isTerminalRunStatus(owned.status)) {
    await agentRuntime.tick(runId); // exactly one persisted slice
    advanced = true;
  }

  let observability = await getRunObservability(runId, observabilityDeps(userId));
  if (!observability) return null; // deleted between the check and the read - treat as gone
  const terminal = isTerminalRunStatus(observability.run!.status);

  // Phase A generative fallback (SUPPORT_CHAT_MASTER_ARCHITECTURE.md
  // "GENERATION ACCOUNTING DECISION"): runs entirely OUTSIDE
  // agentRuntime.tick()'s own state machine, delegated to a Support-owned
  // module exactly like every other piece of Support-specific behavior in
  // this file already delegates to agentRuntime itself - this does not
  // reimplement the runtime, planner, authorization, credit, or integrity
  // logic (owner G14, still holds), it calls a sibling service that does.
  // Only ever attempted once, right after a SUPPORT run newly reaches a
  // terminal, eligible (no-coverage, non-mutation) state - never on an
  // already-terminal run re-polled later (isEligibleForGeneration() would
  // already see "kb-generated", not "no-coverage", so this is a safe no-op
  // even if called again).
  const metadata = (observability.run!.metadata ?? {}) as { definition?: { type?: string } };
  if (
    terminal &&
    advanced &&
    metadata.definition?.type === "SUPPORT" &&
    isEligibleForGeneration(observability.run!.output)
  ) {
    const generated = await generateSupportAnswerForRun(runId, userId).catch(() => false);
    if (generated) {
      // re-read once so the caller (and the widget) sees the patched
      // output/evidence in the SAME response - no extra round trip needed.
      const refreshed = await getRunObservability(runId, observabilityDeps(userId));
      if (refreshed) observability = refreshed;
    }
  }

  // AT24 Copilot Phase 3.2: a SUPPORT run the knowledge base already answered (kb-answered, with
  // citations, not a mutation request) gets a short written answer grounded on exactly those cited
  // passages. Runs after the Phase A fallback above (which only handles no-coverage) and before the
  // handoff policy below. Best-effort: on any failure the raw cited passages render exactly as before.
  if (
    terminal &&
    advanced &&
    metadata.definition?.type === "SUPPORT" &&
    !options.skipComposition && // the streaming route composes itself so the user sees the text as it is written
    isEligibleForComposition(observability.run!.output)
  ) {
    const composed = await composeSupportAnswerForRun(runId, userId).catch(() => false);
    if (composed) {
      const refreshedAfterCompose = await getRunObservability(runId, observabilityDeps(userId));
      if (refreshedAfterCompose) observability = refreshedAfterCompose;
    }
  }

  // Support Human Handoff MVP (SUPPORT_HUMAN_HANDOFF_ARCHITECTURE_LOCK.md
  // D2/D3): the AI_ESCALATION trigger. Runs AFTER the Phase A generation
  // attempt above, on the (possibly refreshed) output - a generation that
  // clears escalate:true must never still create a handoff. This consumes
  // the specialist's own already-computed escalate/escalationReason
  // (D3 - never re-derives or reinterprets it) and Phase B's own
  // metadata.conversation.id; a run with no conversation tag (pre-Phase-B,
  // or a non-conversational start) is skipped - there is nothing to anchor
  // a handoff to. Best-effort (.catch), matching the same house pattern the
  // Phase A hook right above already uses - a handoff-creation failure must
  // never unwind an already-persisted escalation; the existing "Talk to a
  // human" link still renders regardless. Only an UNRESOLVED question
  // (coverage "no-coverage") creates a ticket on its own - an answered
  // "how do I upgrade" keeps its answer and just offers the button
  // (shouldAutoCreateHandoff).
  const metadataAfterGeneration = (observability.run!.metadata ?? {}) as { definition?: { type?: string }; conversation?: { id?: string } };
  if (
    terminal &&
    advanced &&
    metadataAfterGeneration.definition?.type === "SUPPORT" &&
    shouldAutoCreateHandoff(observability.run!.output as { escalate?: boolean; coverage?: string } | null)
  ) {
    const conversationId = metadataAfterGeneration.conversation?.id;
    const escalationReason = (observability.run!.output as { escalationReason?: string | null } | null)?.escalationReason;
    if (conversationId && (await autoTicketBudgetLeft(userId).catch(() => false))) {
      await ensureSupportHandoff({
        userId,
        conversationId,
        triggerSource: "AI_ESCALATION",
        reason: escalationReason ?? "the-support-knowledge-base-did-not-contain-an-answer",
        agentRunId: runId,
      }).catch(() => null);
    }
  }

  return { observability, terminal, advanced };
}

export interface AgentRunListItem {
  runId: string;
  agentId: string;
  agentType: string | null;
  status: string;
  trigger: string;
  createdAt: string;
  completedAt: string | null;
  creditsConsumed: number;
  errorCode: string | null;
}

export interface ResolutionConfirmation {
  confirmed: boolean;
  confirmedAt: string;
}

/** Thrown when a POSITIVE (confirmed:true) resolution confirmation is
 *  attempted on a run that is escalated or has no-coverage - the server-side
 *  half of "Resolved must mean an explicit Yes on a real answer, never just
 *  an AI reply" (AUTONOMOUS_SUPPORT_P1_CONTRACT.md SS10/SS22 G5). The
 *  widget's own gating (only showing the prompt for an eligible run) is the
 *  other half - this is defense in depth, not the only check. */
export class ResolutionNotEligibleError extends Error {
  constructor(runId: string, reason: string) {
    super(`run "${runId}" is not eligible for a resolution confirmation: ${reason}`);
    this.name = "ResolutionNotEligibleError";
  }
}

/** Thrown when a confirmation is attempted on a run that has not reached a
 *  terminal state yet - nothing to confirm. */
export class RunNotTerminalError extends Error {
  constructor(runId: string) {
    super(`run "${runId}" has not reached a terminal state yet`);
    this.name = "RunNotTerminalError";
  }
}

/** Record the user's explicit resolution confirmation into the run's
 *  existing `metadata` Json column (additive key, no schema change -
 *  AUTONOMOUS_SUPPORT_P1_CONTRACT.md SS10/SS17). Ownership-scoped via the
 *  same getRunForUser primitive every other run mutation in this module
 *  uses. Returns null if the run does not exist or is not the caller's. */
export async function recordResolutionConfirmation(
  userId: string,
  runId: string,
  confirmed: boolean,
): Promise<{ observability: RunObservability } | null> {
  const owned = await agentRunRepository.getRunForUser(runId, userId);
  if (!owned) return null;

  if (!isTerminalRunStatus(owned.status)) throw new RunNotTerminalError(runId);

  // MERGE-BLOCKER FIX 3 (P1 review): a resolution confirmation - true or
  // false - is only meaningful for a SUPPORT-agent conversation ("did this
  // resolve your issue?" is a SUPPORT-specific concept, contract SS10).
  // Without this check, a RESEARCH/MARKET_INTELLIGENCE/STRATEGY_RESEARCH
  // run's output has no `coverage`/`escalate` fields, so the eligibility
  // check below silently no-ops (undefined !== "no-coverage" and
  // undefined !== true are both false) and would treat ANY terminal
  // non-SUPPORT run as eligible for a positive confirmation. `definition`
  // is stashed on every run's metadata at startRun (agent-runtime.ts) -
  // this reads the same field listAgentRuns already reads, not a new one.
  const runMetadata = (owned.metadata ?? {}) as { definition?: { type?: string } };
  if (runMetadata.definition?.type !== "SUPPORT") {
    throw new ResolutionNotEligibleError(runId, "not a SUPPORT agent run");
  }

  if (confirmed) {
    const output = (owned.output ?? {}) as { coverage?: string; escalate?: boolean };
    if (output.coverage === "no-coverage" || output.escalate === true) {
      throw new ResolutionNotEligibleError(runId, "no-coverage or escalated");
    }
  }

  const existingMetadata = (owned.metadata ?? {}) as Record<string, unknown>;
  const confirmation: ResolutionConfirmation = { confirmed, confirmedAt: new Date().toISOString() };
  await agentRunRepository.patchRun(runId, {
    metadata: { ...existingMetadata, resolutionConfirmation: confirmation },
  });

  const observability = await getRunObservability(runId, observabilityDeps(userId));
  if (!observability) return null;
  return { observability };
}

/** The authenticated user's own runs, newest first. */
export async function listAgentRuns(userId: string, limit = 50): Promise<AgentRunListItem[]> {
  const rows = await agentRunRepository.listRunsForUser(userId, limit);
  return rows.map((r) => {
    const md = (r.metadata ?? {}) as { definition?: { type?: string } };
    return {
      runId: r.id,
      agentId: r.agentId,
      agentType: md.definition?.type ?? null,
      status: r.status,
      trigger: r.trigger,
      createdAt: r.createdAt.toISOString(),
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      creditsConsumed: r.creditsConsumed,
      errorCode: r.errorCode ?? null,
    };
  });
}
