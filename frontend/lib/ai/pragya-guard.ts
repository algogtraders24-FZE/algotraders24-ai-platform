// lib/ai/pragya-guard.ts
// Guards for PRAGYA's chart analysis (the platform's Gemini assistant). The model only rewrites measured facts into prose;
// its answer is accepted only if it invents no number and makes no promise. Pure functions, unit-tested.
import { autoScanPhrases } from "./terminology";

/** Numbers in a text, commas removed ("61,129.29" -> 61129.29). Only numbers with 2+ digits or a decimal part count (single digits such as "2 R" or "4 sentences" are ignored),
 *  so an invented RSI like "80" is caught. */
export function extractNumbers(text: string): number[] {
  return extractWithUnits(text).map((x) => x.n);
}

/** Each number with the rounding unit its own writing implies: "1.085" -> 0.001, "61,129" -> 1, "59,600" -> 100, "60" -> 1 (trailing zeros of small numbers are not rounding). */
function extractWithUnits(text: string): { n: number; unit: number }[] {
  const out: { n: number; unit: number }[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const raw = m[0].replace(/,+$/, "").replace(/,/g, "");
    const digits = raw.replace(".", "").length;
    if (digits < 2 && !raw.includes(".")) continue;
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    const dot = raw.indexOf(".");
    const unit = dot >= 0 ? 10 ** -(raw.length - dot - 1) : n >= 1000 ? 10 ** (raw.match(/0*$/)?.[0].length ?? 0) : 1;
    out.push({ n, unit });
  }
  return out;
}

/** Every number in `answer` must be a fact number rounded to the precision the answer writes it in, and for prices (100 and up) also within `tolerance` of it.
 *  "1.085" or "61,129" for 1.08512 / 61,129.29 pass; an invented "1.0890" near a fact of 1.08512 fails even though it is within 0.5 %. */
export function numbersAreSupported(answer: string, facts: string, tolerance = 0.005): { ok: boolean; unsupported: number[] } {
  const known = extractNumbers(facts);
  const unsupported: number[] = [];
  for (const { n, unit } of extractWithUnits(answer)) {
    const hit = known.some((f) => {
      if (f === 0) return n === 0;
      const rounded = Math.abs(n - f) <= unit / 2 + 1e-9 * Math.max(1, Math.abs(f));
      return rounded && (Math.abs(f) < 100 || Math.abs(n - f) / Math.abs(f) <= tolerance);
    });
    if (!hit) unsupported.push(n);
  }
  return { ok: unsupported.length === 0, unsupported };
}

const PROMISES = /\b(guarantee[sd]?|sure[- ]?shot|risk[- ]?free|can'?t lose|will (?:definitely|certainly|surely) (?:rise|fall|reach|win)|100 ?% (?:accurate|certain|sure|win))\b/i;
const WIN_RATE = /\b\d{1,3}\s?(?:%|percent|per cent)\s*(?:win|success|accuracy|chance|probab)/i;

// the same promises in Hinglish (Hindi in Roman letters) and Hindi: a Hinglish answer is held to the same rules as an English one
const PROMISES_HI = /\b(pakka|pakki|guarantee|gaurantee|sure ?shot|loss nahi|nuksan nahi|nukasan nahi|risk nahi|risk free|zaroor (?:badhega|girega|jeetega|profit)|(?:paisa|paise) (?:double|doguna|dugna)|pakka profit|jeet pakki|kabhi loss nahi)\b|100 ?% ?(?:pakka|sahi|sure|profit)|गारंटी|पक्का मुनाफ़ा|पक्का मुनाफा|नुकसान नहीं/i;
const WIN_RATE_HI = /\b\d{1,3}\s?(?:%|percent|pratishat|प्रतिशत)\s*(?:jeet|safal|safalta|chance|sambhavna|accuracy|sahi)|\b(?:jeet|safalta|accuracy) (?:dar|rate)\b/i;

/** True when the answer contains a promise, a win-rate / probability claim or any phrase the platform's terminology rules forbid. */
export function containsForbiddenClaim(answer: string): boolean {
  if (PROMISES.test(answer) || WIN_RATE.test(answer) || PROMISES_HI.test(answer) || WIN_RATE_HI.test(answer)) return true;
  const lower = answer.toLowerCase();
  return autoScanPhrases().some((p) => lower.includes(p.phrase.toLowerCase()));
}

/** Plain text only: strips markdown markers and collapses whitespace; the panel shows prose, not formatting. */
export function cleanProse(answer: string): string {
  return answer.replace(/[*_`#>]+/g, "").replace(/\s*\n+\s*/g, " ").replace(/\s{2,}/g, " ").trim();
}

/** The trader asks for certainty (guarantee, sure profit, 100 %): the route answers that part with a fixed sentence instead of trusting the model with it. */
export function asksForCertainty(question: string): boolean {
  return /\b(guarantee[sd]?|gaurantee|pakka|pakki|sure[- ]?shot|sure profit|risk[- ]?free|certain(?:ly)?|definitely|can'?t lose|loss nahi|100 ?%)/i.test(question) || /गारंटी|पक्का/.test(question);
}

const HINGLISH_WORDS = /\b(kya|kyun|kaise|kahan|kab|kitna|kitni|hai|hain|hoga|hogi|karu|karun|karna|karein|lu|lun|lena|dega|degi|abhi|mein|mujhe|batao|bataiye|chahiye|nahi|sahi|ye|yeh|wo|aur|ka|ki|ke|ko|se|par)\b/gi;
/** A question typed in Hinglish (Hindi in Roman letters) or Hindi script; the typed chat sends no language, so the route detects it. */
export function looksHinglish(question: string): boolean {
  if (/[\u0900-\u097F]/.test(question)) return true;
  return (question.match(HINGLISH_WORDS) ?? []).length >= 2;
}
