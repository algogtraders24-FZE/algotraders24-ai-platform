// lib/publishing/blog-search-text.ts
// Search-result text for a published blog post (pure, no database): a title and a description built from that post's OWN numbers.
//
// Why at read time: stored posts carry one templated description ("... professional market analysis, key levels, and outlook ..."),
// and the stored metaDescription is part of the pinned content hash, so rewriting it in the database would hide the post. The stored
// title, slug and body are never changed here; only what <title>, the meta description and the list excerpt show.
import { DESCRIPTION_MAX, TITLE_MAX } from "@/lib/seo/titles";

export interface SearchTextSection {
  heading?: string;
  body?: string;
  kind?: string;
  bullets?: string[];
  chips?: { value: string; label: string }[];
}

export interface SearchTextInput {
  title: string;
  summary: string;
  storedDescription: string;
  sections: SearchTextSection[];
}

export interface SearchText {
  /** Replacement for <title>, or null to keep the stored title. */
  title: string | null;
  /** Replacement description, or null to keep the stored one. */
  description: string | null;
}

/** The two generic sentences the old generators wrote for every post. */
const TEMPLATED = /professional market analysis, key levels, and outlook|: overview, key levels, and outlook\./i;

/** Single-market daily reports only: "<market> [Forex |Crypto |Fundamental ]Analysis - <d Mon yyyy>". */
const DAILY = /^(.+?) (?:Forex |Crypto )?(Fundamental )?Analysis - (\d{1,2} [A-Za-z]{3,9} \d{4})$/;

// Thousands commas only between digit groups, so the comma after "high 4,241," is not taken as part of the number.
const NUM = "([0-9]+(?:,[0-9]{3})*(?:\\.[0-9]+)?)";

export function isTemplatedDescription(text: string): boolean {
  const t = text.trim();
  return t.length === 0 || TEMPLATED.test(t);
}

/** "Gold (XAU/USD)" -> "Gold XAUUSD", "EUR/USD" -> "EURUSD": the way people type the symbol into a search box. */
export function searchName(label: string): string {
  return label.replace(/\(?\b([A-Z]{3,4})\/([A-Z]{3})\b\)?/, "$1$2").replace(/\s+/g, " ").trim();
}

export interface PostNumbers {
  price: string | null;
  support: string | null;
  resistance: string | null;
  prevHigh: string | null;
  prevLow: string | null;
  usualMove: string | null;
}

/** Reads the numbers the Market Brief wrote into this post. Anything that is not found stays null: nothing is estimated. */
export function readPostNumbers(sections: SearchTextSection[]): PostNumbers {
  const lines = sections.flatMap((s) => (s.bullets?.length ? s.bullets : (s.body ?? "").split("\n"))).map((l) => l.replace(/^-\s*/, ""));
  // Only the "Nearest levels:" line: "Yesterday's check" also mentions support and resistance, but those are yesterday's.
  const levels = lines.find((l) => l.startsWith("Nearest levels:")) ?? "";
  // "Yesterday's range:" or, after a weekend or holiday, "Friday's range:" and the like.
  const prev = lines.find((l) => /^(Yesterday|(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)'s range:/.test(l)) ?? "";
  const chips = sections.find((s) => s.kind === "chips")?.chips ?? [];
  const pick = (text: string, re: string) => new RegExp(re).exec(text)?.[1] ?? null;
  const isPrice = (v: string | undefined) => (v && new RegExp(`^${NUM}$`).test(v) ? v : null);
  return {
    price: isPrice(chips[0]?.value),
    support: pick(levels, `\\bsupport ${NUM}`),
    resistance: pick(levels, `\\bresistance ${NUM}`),
    prevHigh: pick(prev, `\\bhigh ${NUM}`),
    prevLow: pick(prev, `\\blow ${NUM}`),
    usualMove: isPrice(chips.find((c) => c.label.startsWith("usual 1-hour move"))?.value),
  };
}

function cutOnWord(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 60 ? space : max - 1).replace(/[\s,;:\-–—|.]+$/, "")}…`;
}

function levelTitle(name: string, date: string, n: PostNumbers): string | null {
  const parts = [n.support && `Support ${n.support}`, n.resistance && `Resistance ${n.resistance}`].filter(Boolean) as string[];
  if (parts.length === 0) return null;
  const candidates = [
    `${name} Analysis ${date}: ${parts.join(", ")}`,
    `${name} ${date}: ${parts.join(", ")}`,
    `${name} ${date}: ${[n.support, n.resistance].filter(Boolean).join(" / ")} Levels`,
    `${name} Analysis ${date}: Key Levels`,
  ];
  return candidates.find((c) => c.length <= TITLE_MAX) ?? null;
}

/** Adds whole phrases while they fit, so a number is never cut in half. */
function levelDescription(name: string, date: string, n: PostNumbers): string | null {
  if (!n.support && !n.resistance) return null;
  const parts = [
    n.price && `price ${n.price}`,
    n.support && `support ${n.support}`,
    n.resistance && `resistance ${n.resistance}`,
    n.prevLow && n.prevHigh && `prior range ${n.prevLow} to ${n.prevHigh}`,
    n.usualMove && `usual 1-hour move ${n.usualMove}`,
  ].filter(Boolean) as string[];
  const tail = " Education, not advice.";
  let text = `${name} analysis ${date}:`;
  let used = 0;
  for (const p of parts) {
    const next = `${text}${used ? "," : ""} ${p}`;
    if (next.length + 1 > DESCRIPTION_MAX) break;
    text = next;
    used += 1;
  }
  text += ".";
  return text.length + tail.length <= DESCRIPTION_MAX ? text + tail : text;
}

/** Older posts kept the AI's markdown: drop heading lines, "Here is ...:" preambles and the markup itself. */
export function cleanProse(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => !/^(#{1,6}\s.*|\*\*[^*]+\*\*:?|(summary|overview):?|here(?:'s| is)\b.*:)$/i.test(l))
    .map((l) => l.replace(/^(#{1,6}\s*|[-*]\s+)/, ""))
    .join(" ")
    .replace(/^\s*\*\*[^*]{0,80}\*\*:?/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*here(?:'s| is)\b[^:]{0,120}:/i, "")
    .replace(/^\s*(summary|overview)\b:?(?=\s+[A-Z])/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** First real sentence(s) of the post, for posts without level lines (older posts, fundamental reports). */
function firstProse(sections: SearchTextSection[]): string {
  const fit = sections.find((x) => x.kind === "fit");
  if (fit) return cleanProse(fit.body ?? "");
  // The first plain section that still has a real sentence once headings and preambles are removed.
  return sections.filter((x) => !x.kind).map((x) => cleanProse(x.body ?? "")).find((t) => t.length >= 60) ?? "";
}

export function buildSearchText(input: SearchTextInput): SearchText {
  const m = DAILY.exec(input.title.trim());
  const name = m ? searchName(m[1]) : "";
  const fundamental = Boolean(m?.[2]);
  const date = m?.[3] ?? "";
  const numbers = readPostNumbers(input.sections);

  const title = m && !fundamental ? levelTitle(name, date, numbers) : null;

  if (!isTemplatedDescription(input.storedDescription)) return { title, description: null };

  let description: string | null = m && !fundamental ? levelDescription(name, date, numbers) : null;
  if (!description) {
    const summary = isTemplatedDescription(input.summary) ? "" : input.summary.trim();
    const prose = firstProse(input.sections);
    if (m) {
      const text = prose || summary;
      description = text ? cutOnWord(`${name}${fundamental ? " fundamentals" : ""}, ${date}: ${text}`, DESCRIPTION_MAX) : null;
    } else {
      // Weekly reviews and calendar previews can share a summary word for word: the week makes each one distinct.
      const week = /Week (Ending|of) (\d{1,2} [A-Za-z]{3,9} \d{4})$/i.exec(input.title.trim());
      const lead = week ? `Week ${week[1].toLowerCase()} ${week[2]}: ` : "";
      const text = summary || prose;
      description = text ? cutOnWord(`${lead}${text}`, DESCRIPTION_MAX) : null;
    }
  }
  return { title, description };
}
