// app/api/private/pragya/analyze/route.ts
// POST { symbol, timeframe, facts } -> { text }   PRAGYA, the platform's Gemini assistant, writes a short chart analysis from MEASURED facts.
// The answer is accepted only if every number in it traces back to the facts and it makes no promise or win-rate claim (lib/ai/pragya-guard.ts);
// otherwise the route answers 422 and the chart keeps showing its measured readout. Signed-in users only; a daily cap per user bounds the cost.
import { withContext } from "@/services/backend/Middleware";
import { ApiResponse } from "@/services/backend/ApiResponse";
import { getUserOrNull } from "@/lib/auth/protectedRoute";
import { GeminiProvider } from "@/lib/ai/providers/gemini.provider";
import { chartQuotaService } from "@/services/chart/chart-quota.service";
import { cleanProse, containsForbiddenClaim, numbersAreSupported } from "@/lib/ai/pragya-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = withContext(async (req, ctx) => {
  const user = await getUserOrNull();
  if (!user) return ApiResponse.error({ code: "UNAUTHORIZED", message: "Authentication required" }, ctx.requestId, 401, ctx.startedAt);
  let body: { symbol?: unknown; timeframe?: unknown; facts?: unknown; question?: unknown; language?: unknown };
  try { body = await req.json(); } catch { body = {}; }
  const symbol = typeof body.symbol === "string" ? body.symbol.slice(0, 24) : "";
  const timeframe = typeof body.timeframe === "string" ? body.timeframe.slice(0, 6) : "";
  const facts = typeof body.facts === "string" ? body.facts.slice(0, 2500) : "";
  const hinglish = body.language === "hinglish";
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 300) : "";
  if (!symbol || !timeframe || facts.length < 40) return ApiResponse.error({ code: "VALIDATION", message: "symbol, timeframe and facts are required." }, ctx.requestId, 400, ctx.startedAt);
  // free users: 30 days free then a paid plan; daily caps for everyone (lib/access/chart-quota.ts). Counted in the database, so it holds across serverless instances.
  const quota = await chartQuotaService.consume(user.profile.id, user.profile.role, "pragya_answer");
  if (!quota.allowed) {
    return quota.reason === "trial_ended"
      ? ApiResponse.error({ code: "PRO_REQUIRED", message: "Your 30 free days are over. PRAGYA needs a paid plan." }, ctx.requestId, 403, ctx.startedAt)
      : ApiResponse.error({ code: "RATE_LIMITED", message: "Daily PRAGYA limit reached." }, ctx.requestId, 429, ctx.startedAt);
  }

  // A request that gives the user nothing (provider down, rejected answer) does not use up their daily answer.
  const giveBack = async () => {
    if (quota.reservationId) await chartQuotaService.release(quota.reservationId).catch(() => undefined);
  };

  const prompt = [
    question
      ? "You are PRAGYA, the market assistant of AT24. Answer the trader's question in 3 to 5 short plain sentences (no lists, no markdown, no headings)."
      : "You are PRAGYA, the market assistant of AT24. Write a market analysis for a trader in 4 to 5 short plain sentences (no lists, no markdown, no headings).",
    `Instrument: ${symbol}, timeframe ${timeframe}.`,
    hinglish ? "Write the answer in simple Hinglish: Hindi in Roman letters, with trading terms such as stop, target, support, resistance kept in English. Write every number exactly as in the facts, in digits." : "",
    "Use ONLY the measured facts below. Do not add any number that is not in the facts. Do not predict, promise or guarantee anything, do not quote a win rate or probability.",
    hinglish ? "" : "Write the answer in English, unless the question itself is written in Hinglish or Hindi; then answer in simple Hinglish.",
    "Do not introduce yourself; start with the market.",
    "Never write the words guarantee, guaranteed, pakka, sure shot or risk free, not even negated: they are blocked. If the trader asks for certainty or a sure profit, say that nothing in the markets is certain and that every plan can hit its stop.",
    "If the facts give a break-even percentage, write it as the share of trades that must reach the target (for example \"the target must be hit on 25% of trades\"), never as a win rate.",
    "If the facts contain a plan, describe its entry, stop and target as an educational plan with its risk. If there is no plan, say why waiting is sensible. If the facts cannot answer the question, say so plainly.",
    question ? `Question: ${question}` : "",
    "Facts:",
    facts,
  ].filter(Boolean).join("\n");

  try {
    const res = await new GeminiProvider().complete({ messages: [{ role: "user", content: prompt }], temperature: 0.3, maxTokens: 400 });
    const text = cleanProse(res.content ?? "");
    if (text.length < 40) return await giveBack(), ApiResponse.error({ code: "UNUSABLE", message: "No usable analysis." }, ctx.requestId, 422, ctx.startedAt);
    if (containsForbiddenClaim(text)) return await giveBack(), ApiResponse.error({ code: "UNUSABLE", message: "Analysis rejected by the platform's claim rules." }, ctx.requestId, 422, ctx.startedAt);
    const check = numbersAreSupported(text, `${symbol} ${timeframe} ${facts} ${question}`);
    if (!check.ok) return await giveBack(), ApiResponse.error({ code: "UNUSABLE", message: "Analysis rejected: it contained numbers that are not in the measured facts." }, ctx.requestId, 422, ctx.startedAt);
    return ApiResponse.success({ text, model: res.model }, ctx.requestId, 200, ctx.startedAt);
  } catch {
    await giveBack();
    return ApiResponse.error({ code: "UNAVAILABLE", message: "PRAGYA is not available right now." }, ctx.requestId, 503, ctx.startedAt);
  }
});
