// lib/ai/providers/claude.provider.ts
// Sprint D2.6.8 - Verified AI Presenter, Multi-Model Fallback & Response
// Integrity. Implements the existing, UNMODIFIED AIProvider interface -
// a drop-in for GeminiIntelligencePresenter (D2.6.5) or the new
// AIPresenterOrchestratorService, exactly like GeminiProvider.
//
// No @anthropic-ai/sdk dependency - a real, documented REST contract call
// (Anthropic's Messages API) via an injectable fetch, the same "no SDK,
// injectable transport" pattern already established for
// lib/market-data/providers/angel-one.provider.ts and binance.provider.ts.
// K1_DECISION SO-1 re-locked this ("REST, no @anthropic-ai/sdk, injectable
// fetch"). Tested against fake/injected HTTP responses matching the
// documented contract (scripts/validate-knowledge-loop-claude-provider.ts).
//
// Sprint K3 (K3_PREFLIGHT §1.2, §4.1) - ADDITIVE native web search. When
// `req.tools` contains a `web_search` spec, the request carries Anthropic's
// `web_search_20250305` server tool and this provider:
//   - parses `server_tool_use` + `web_search_tool_result` content blocks
//   - collects `web_search_result_location` citations onto `webSources`
//     (with each result's `encrypted_content` for multi-turn continuation)
//   - runs the `stop_reason: "pause_turn"` continuation loop (resend the
//     paused assistant turn verbatim; capped)
//   - treats an HTTP-200 `web_search_tool_result_error` as "search
//     unavailable" (webSearchUnavailable = true), NEVER a thrown error - the
//     answer then comes from the model's own knowledge.
// A request that omits `tools` is byte-identical to the pre-K3 behaviour.
//
// Sprint K3-C (C1 - server-tool lifecycle hardening; contract §12.5):
//   - `server_tool_use` counted ONLY when `name === "web_search"`
//   - per-turn accounting: searchResultsOk (non-empty result list) vs
//     searchErrors (error block OR unrecognised tool-result shape); an empty
//     but valid result list is neither. These drive three INDEPENDENT
//     response signals:
//       webSearchUnavailable      = searchRequests>0 && searchResultsOk===0
//       webSearchFailed           = searchErrors>0        (operational fact)
//       webSearchPartialFailure   = searchErrors>0 && searchResultsOk>0
//   - `pause_turn` loop still capped; if it exits STILL paused →
//     `continuationBudgetExhausted: true` (a soft failure the orchestrator
//     acts on - a paused/placeholder body must never win). `continuationCount`
//     is surfaced for telemetry.
//   - `stop_reason: "max_tokens"` → `truncated: true` (never silently a
//     normal completion).
//   - `!res.ok` → the Anthropic `error.message` is surfaced into the typed
//     error; the request body is NEVER read back or logged.
//   - `encrypted_content` is echoed on continuation and never decoded,
//     expanded, or logged by AT24 code.
import type { AIProvider } from "../provider.interface";
import type {
  AICompletionRequest,
  AICompletionResponse,
  AIImageInput,
  AIMessage,
  AIToolSpec,
  AIWebSource,
} from "../types";
import { AIProviderError, type AIErrorKind } from "../errors";
import { loadAnthropicEnv } from "../env";

const BASE_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_TIMEOUT_MS = 30_000;
/** web-search turns run a server-side loop + fetch pages - allow longer. */
const WEB_SEARCH_TIMEOUT_MS = 90_000;
const DEFAULT_MAX_TOKENS = 2048;
/** K3_PREFLIGHT §1.2 - cap the pause_turn continuation loop. */
const MAX_WEB_SEARCH_CONTINUATIONS = 3;

interface FetchLikeResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

/** Narrow transport contract so a test can inject a controlled double instead of the real network - same convention as AngelOneFetch/BinanceFetch. */
export type ClaudeFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<FetchLikeResponse>;

// ── Anthropic response block shapes (only the fields this provider reads) ──
interface CitationBlock {
  type: string;
  url?: string;
  title?: string;
  cited_text?: string;
}
interface WebSearchResultItem {
  type: string; // "web_search_result"
  url?: string;
  title?: string;
  page_age?: string;
  encrypted_content?: string;
}
interface WebSearchToolResultError {
  type: string; // "web_search_tool_result_error"
  error_code?: string;
}
interface ClaudeContentBlock {
  type: string;
  /** server_tool_use: which server tool ran — only "web_search" is ours (§12.5). */
  name?: string;
  text?: string;
  citations?: CitationBlock[];
  // web_search_tool_result: content is a list on success, an error object on failure
  content?: WebSearchResultItem[] | WebSearchToolResultError;
}
interface ClaudeResponseBody {
  content?: ClaudeContentBlock[];
  model?: string;
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
    server_tool_use?: { web_search_requests?: number };
  };
  error?: { type?: string; message?: string };
}

/** Prompt caching: the system prompt is the same on every request (only the
 *  user turn changes), so mark it as a cache breakpoint. Repeat requests within
 *  5 minutes read it (and the tool list before it) at ~10% of the input price.
 *  Prefixes under the model's minimum just don't cache - no error. */
function cachedSystem(system: string): unknown[] {
  return [{ type: "text", text: system, cache_control: { type: "ephemeral" } }];
}

type WireMessage = { role: "user" | "assistant"; content: string | unknown[] };

/** Transport for streaming: needs the raw response body, which the JSON-only ClaudeFetch does not expose. */
export type ClaudeStreamFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; body: ReadableStream<Uint8Array> | null }>;

export interface ClaudeProviderOptions {
  fetchImpl?: ClaudeFetch;
  streamFetchImpl?: ClaudeStreamFetch;
}

export class ClaudeProvider implements AIProvider {
  readonly name = "claude" as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: ClaudeFetch;
  private readonly streamFetchImpl: ClaudeStreamFetch;

  constructor(options: ClaudeProviderOptions = {}) {
    const env = loadAnthropicEnv();
    this.apiKey = env.apiKey;
    this.model = env.model;
    this.fetchImpl = options.fetchImpl ?? (fetch as unknown as ClaudeFetch);
    this.streamFetchImpl = options.streamFetchImpl ?? (fetch as unknown as ClaudeStreamFetch);
  }

  /** Stream the model's text as it is produced (Anthropic Messages API with stream:true, plain REST,
   *  no SDK). Yields text deltas only. Throws AIProviderError on a transport/HTTP/stream error; the
   *  caller decides what to do with text it already received. No tools, no web search. */
  async *streamText(req: AICompletionRequest, timeoutMs = DEFAULT_TIMEOUT_MS): AsyncGenerator<string> {
    const { system, messages } = this.splitSystem(req.messages);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let res: Awaited<ReturnType<ClaudeStreamFetch>>;
      try {
        res = await this.streamFetchImpl(BASE_URL, {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": this.apiKey, "anthropic-version": ANTHROPIC_VERSION },
          body: JSON.stringify({
            model: req.model ?? this.model,
            max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
            stream: true,
            ...(system ? { system: cachedSystem(system) } : {}),
            messages,
          }),
          signal: controller.signal,
        });
      } catch (err) {
        throw new AIProviderError("network", `Failed to reach Claude: ${err instanceof Error ? err.message : String(err)}`, this.name, err);
      }
      if (!res.ok || !res.body) {
        throw new AIProviderError(res.status === 401 || res.status === 403 ? "auth" : res.status === 429 ? "rate_limit" : "network", `Claude stream failed (HTTP ${res.status})`, this.name);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (err) {
          throw new AIProviderError(controller.signal.aborted ? "timeout" : "network", "Claude stream was interrupted", this.name, err);
        }
        if (chunk.value) buffer += decoder.decode(chunk.value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const ev of events) {
          const dataLine = ev.split("\n").find((l) => l.startsWith("data:"));
          if (!dataLine) continue;
          let data: { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } };
          try {
            data = JSON.parse(dataLine.slice(5).trim());
          } catch {
            continue;
          }
          if (data.type === "error") throw new AIProviderError("unknown", data.error?.message ?? "Claude stream error", this.name);
          if (data.type === "content_block_delta" && data.delta?.type === "text_delta" && data.delta.text) yield data.delta.text;
          if (data.type === "message_stop") return;
        }
        if (chunk.done) return;
      }
    } finally {
      clearTimeout(timer);
      controller.abort(); // a no-op after normal completion; stops the request if the consumer quit early
    }
  }

  async complete(req: AICompletionRequest): Promise<AICompletionResponse> {
    const started = Date.now();
    const { system, messages } = this.splitSystem(req.messages);
    this.attachImages(messages, req.images);
    const anthropicTools = this.buildTools(req.tools);
    const wantsTools = anthropicTools.length > 0;
    const timeoutMs = wantsTools ? WEB_SEARCH_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;

    const bodyBase: Record<string, unknown> = {
      model: req.model ?? this.model,
      max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
      ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      ...(system ? { system: cachedSystem(system) } : {}),
      ...(wantsTools ? { tools: anthropicTools } : {}),
      // Web-search turns can loop (pause_turn) and resend the whole growing
      // conversation; automatic caching lets each continuation read it back.
      ...(wantsTools ? { cache_control: { type: "ephemeral" } } : {}),
    };

    const convo: WireMessage[] = [...messages];
    let body: ClaudeResponseBody | undefined;
    let searchRequests = 0;
    let searchResultsOk = 0;
    let searchErrors = 0;
    let continuationCount = 0;
    const sources = new Map<string, AIWebSource>();

    // Single POST for the no-tools path; a bounded pause_turn loop for tools.
    for (let attempt = 0; attempt <= MAX_WEB_SEARCH_CONTINUATIONS; attempt += 1) {
      if (attempt > 0) continuationCount += 1; // this POST is a continuation
      const res = await this.post({ ...bodyBase, messages: convo }, timeoutMs);
      body = await this.readBody(res);

      const parsed = this.scanBlocks(body.content ?? []);
      searchRequests += parsed.searchRequests;
      searchResultsOk += parsed.searchResultsOk;
      searchErrors += parsed.searchErrors;
      for (const s of parsed.sources) this.mergeSource(sources, s);

      if (body.stop_reason !== "pause_turn") break;
      // resume: append the paused assistant turn VERBATIM (blocks incl.
      // encrypted_content - never decoded/expanded/logged) and re-POST; the
      // server detects the trailing server_tool_use and continues on its own.
      convo.push({ role: "assistant", content: body.content ?? [] });
    }

    if (!body) {
      throw new AIProviderError("invalid_output", "Claude returned no response body", this.name);
    }

    // §12.5 — the loop exited while still paused → soft failure. The
    // orchestrator abandons this slot; a paused/placeholder body never wins.
    const continuationBudgetExhausted = body.stop_reason === "pause_turn";
    const truncated = body.stop_reason === "max_tokens";

    // `searchCount` = attempted web searches. `usage.server_tool_use` counts
    // billable (successful) requests, so it is only a floor.
    let searchCount = searchRequests;
    if (body.usage?.server_tool_use?.web_search_requests !== undefined) {
      searchCount = Math.max(searchCount, body.usage.server_tool_use.web_search_requests);
    }
    const webSearchUnavailable = searchRequests > 0 && searchResultsOk === 0;
    const webSearchFailed = searchErrors > 0;
    const webSearchPartialFailure = searchErrors > 0 && searchResultsOk > 0;

    const text = (body.content ?? [])
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text as string)
      .join("");
    if (text.trim().length === 0) {
      throw new AIProviderError("invalid_output", "Claude response contained no text content", this.name);
    }

    const webSources = [...sources.values()];
    return {
      content: text,
      model: body.model ?? req.model ?? this.model,
      provider: this.name,
      latencyMs: Date.now() - started,
      usage: body.usage
        ? {
            promptTokens: body.usage.input_tokens ?? 0,
            completionTokens: body.usage.output_tokens ?? 0,
            cacheReadTokens: body.usage.cache_read_input_tokens ?? 0,
            cacheWriteTokens: body.usage.cache_creation_input_tokens ?? 0,
          }
        : undefined,
      stopReason: body.stop_reason,
      truncated,
      ...(wantsTools
        ? {
            webSources,
            searchCount,
            webSearchUnavailable,
            webSearchFailed,
            webSearchPartialFailure,
            continuationCount,
            continuationBudgetExhausted,
          }
        : {}),
    };
  }

  // ── request helpers ────────────────────────────────────────────────
  private async post(
    body: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<FetchLikeResponse> {
    let res: FetchLikeResponse;
    try {
      res = await this.withTimeout(
        this.fetchImpl(BASE_URL, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": this.apiKey,
            "anthropic-version": ANTHROPIC_VERSION,
          },
          body: JSON.stringify(body),
        }),
        timeoutMs,
      );
    } catch (err) {
      if (err instanceof AIProviderError) throw err;
      throw new AIProviderError(
        "network",
        `Failed to reach Claude: ${err instanceof Error ? err.message : String(err)}`,
        this.name,
        err,
      );
    }
    if (!res.ok) {
      const kind: AIErrorKind =
        res.status === 401 || res.status === 403
          ? "auth"
          : res.status === 429
            ? "rate_limit"
            : "invalid_output";
      // §12.5 - surface Anthropic's own error message (e.g. "web search is not
      // enabled for this organization") for incident triage. Best-effort: the
      // body may not be JSON. The REQUEST body is never read back or logged.
      let detail = "";
      try {
        const errBody = (await res.json()) as ClaudeResponseBody;
        const msg = errBody?.error?.message;
        if (typeof msg === "string" && msg.length > 0) detail = `: ${msg}`;
      } catch {
        /* non-JSON error body — status alone */
      }
      throw new AIProviderError(kind, `Claude returned HTTP ${res.status}${detail}`, this.name);
    }
    return res;
  }

  private async readBody(res: FetchLikeResponse): Promise<ClaudeResponseBody> {
    try {
      return (await res.json()) as ClaudeResponseBody;
    } catch {
      throw new AIProviderError("invalid_output", "Claude response was not valid JSON", this.name);
    }
  }

  // Quant Chat "Ask AI Anything" image attachments (additive, ClaudeProvider-
  // only per `AICompletionRequest.images`'s own doc comment). Mutates the
  // LAST message (always the current user turn - buildMessages() in
  // services/knowledge-loop/orchestrator/providers.ts always ends the array
  // there) from a plain string into Anthropic's multimodal content-block
  // array: image blocks first, then the original text as its own block -
  // Anthropic reads images in document order relative to the text that
  // references them. A no-op when `images` is absent/empty, or the last
  // message isn't a plain string (defensive - never true at this call site,
  // which runs before the pause_turn loop below ever appends anything).
  private attachImages(messages: WireMessage[], images: AIImageInput[] | undefined): void {
    if (!images || images.length === 0) return;
    const last = messages[messages.length - 1];
    if (!last || typeof last.content !== "string") return;
    last.content = [
      ...images.map((img) => ({
        type: "image",
        source: { type: "base64", media_type: img.mediaType, data: img.base64 },
      })),
      { type: "text", text: last.content },
    ];
  }

  // K3_PREFLIGHT §1.2 - `web_search_20250305` (basic, every model, direct
  // caller - no code-execution environment). Dynamic filtering
  // (`web_search_20260209`) is a later optimisation, out of K3-B scope.
  private buildTools(tools?: AIToolSpec[]): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    for (const t of tools ?? []) {
      if (t.kind === "web_search") {
        const spec: Record<string, unknown> = {
          type: "web_search_20250305",
          name: "web_search",
        };
        if (t.maxUses !== undefined) spec.max_uses = t.maxUses;
        if (t.allowedDomains?.length) spec.allowed_domains = t.allowedDomains;
        else if (t.blockedDomains?.length) spec.blocked_domains = t.blockedDomains;
        if (t.userLocation) {
          spec.user_location = {
            type: "approximate",
            ...(t.userLocation.city ? { city: t.userLocation.city } : {}),
            ...(t.userLocation.region ? { region: t.userLocation.region } : {}),
            ...(t.userLocation.country ? { country: t.userLocation.country } : {}),
            ...(t.userLocation.timezone ? { timezone: t.userLocation.timezone } : {}),
          };
        }
        out.push(spec);
      }
    }
    return out;
  }

  // ── response parsing ───────────────────────────────────────────────
  private scanBlocks(blocks: ClaudeContentBlock[]): {
    searchRequests: number;
    searchResultsOk: number;
    searchErrors: number;
    sources: AIWebSource[];
  } {
    let searchRequests = 0;
    let searchResultsOk = 0;
    let searchErrors = 0;
    const sources: AIWebSource[] = [];

    for (const b of blocks) {
      if (b.type === "server_tool_use") {
        // §12.5 — only the native web_search server tool is ours. A future
        // code-execution / other server tool must NOT inflate the count.
        if (b.name === "web_search") searchRequests += 1;
        continue;
      }
      if (b.type === "web_search_tool_result") {
        const c = b.content;
        if (Array.isArray(c)) {
          let kept = 0;
          for (const r of c) {
            if (r.type === "web_search_result" && typeof r.url === "string") {
              kept += 1;
              sources.push({
                url: r.url,
                title: r.title ?? r.url,
                pageAge: r.page_age,
                encryptedContent: r.encrypted_content,
                citedTexts: [],
              });
            }
          }
          // a non-empty result list → a usable search; an empty list is a
          // valid "no matches" outcome — neither ok nor an error, it just
          // leaves searchResultsOk at 0 so webSearchUnavailable can trip.
          if (kept > 0) searchResultsOk += 1;
        } else if (c && (c as WebSearchToolResultError).type === "web_search_tool_result_error") {
          // HTTP 200 error block - NOT a thrown error. The model answers from
          // its own knowledge; the provider records webSearchFailed.
          searchErrors += 1;
        } else {
          // an unrecognised web_search_tool_result.content shape - never
          // silently ignored (§12.5); count it as an operational error.
          searchErrors += 1;
        }
        continue;
      }
      if (b.type === "text" && Array.isArray(b.citations)) {
        for (const cit of b.citations) {
          if (
            cit.type === "web_search_result_location" &&
            typeof cit.url === "string" &&
            typeof cit.cited_text === "string"
          ) {
            sources.push({
              url: cit.url,
              title: cit.title ?? cit.url,
              citedTexts: [cit.cited_text],
            });
          }
        }
      }
    }
    return { searchRequests, searchResultsOk, searchErrors, sources };
  }

  private mergeSource(map: Map<string, AIWebSource>, s: AIWebSource): void {
    const existing = map.get(s.url);
    if (!existing) {
      map.set(s.url, { ...s, citedTexts: [...s.citedTexts] });
      return;
    }
    if (!existing.encryptedContent && s.encryptedContent) existing.encryptedContent = s.encryptedContent;
    if (!existing.pageAge && s.pageAge) existing.pageAge = s.pageAge;
    if ((!existing.title || existing.title === existing.url) && s.title && s.title !== s.url) {
      existing.title = s.title;
    }
    for (const t of s.citedTexts) {
      if (t && !existing.citedTexts.includes(t)) existing.citedTexts.push(t);
    }
  }

  // Anthropic's Messages API has a dedicated top-level `system` field, not
  // a "system" role inside `messages` - unlike Gemini/OpenAI's own
  // conventions. Every system-role AIMessage is folded into that field;
  // never silently dropped.
  private splitSystem(messages: AIMessage[]): {
    system?: string;
    messages: WireMessage[];
  } {
    const systemParts = messages.filter((m) => m.role === "system").map((m) => m.content);
    const rest: WireMessage[] = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: m.content,
      }));
    return {
      system: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
      messages: rest,
    };
  }

  private async withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new AIProviderError("timeout", `Request exceeded ${ms}ms`, this.name)),
        ms,
      );
    });
    try {
      return await Promise.race([p, timeout]);
    } finally {
      clearTimeout(timer!);
    }
  }
}
