// services/swing-lab/ai-facts.ts
// The measured facts that PRAGYA (the platform's Gemini assistant) is given for a Swing Lab market and for a position plan. Pure: no network.
// PRAGYA may only rewrite these facts into prose (route /api/private/pragya/analyze rejects any number that is not in them), so every number the
// page shows must be written here with the same digits. Nothing here is a prediction.
import type { SwingMapRow, SwingLevel } from "@/types/swing-lab";
import type { PlanInput, PlanResult } from "./planner";

function px(v: number): string {
  const d = v >= 1000 ? 2 : v >= 100 ? 3 : v >= 10 ? 4 : 5;
  return v.toFixed(d);
}

function level(name: string, l: SwingLevel | null): string {
  return l ? `${name} ${px(l.price)} (${l.source}), ${l.distancePct >= 0 ? "+" : ""}${l.distancePct.toFixed(2)}% from price, ${Math.abs(l.distanceAtr).toFixed(2)} ATR away.` : `${name}: none found.`;
}

/** Facts of one map row (what the table shows). */
export function swingMarketFacts(label: string, r: SwingMapRow): string {
  const t = (v: string | null) => v ?? "not enough history";
  const m = r.meter;
  return [
    `${label} on the Swing Lab map. Price ${px(r.price)}. Daily range (ATR 14) ${r.atrPct.toFixed(2)}% of price.`,
    `Trend (close vs 20 and 50 bar averages): weekly ${t(r.w1)}, daily ${t(r.d1)}, 4-hour ${t(r.h4)}, 1-hour ${t(r.h1)}.`,
    `Alignment of weekly, daily and 4-hour: ${r.alignment}. Meter over the four timeframes: ${m.label} (${m.up} up, ${m.down} down of ${m.known} known).`,
    m.shortTermAgainst ? "The 1-hour trend points against the daily trend." : "",
    level("Nearest resistance", r.resistance),
    level("Nearest support", r.support),
    `Price sits at ${r.rangePosPct.toFixed(0)}% of the last 50 daily bars' range.`,
    "The map describes where price stands; our own tests found no reliable edge in these trend rules, and the meter has not been measured as a signal.",
  ].filter(Boolean).join(" ");
}

/** Facts of a position plan: the inputs and the planner's arithmetic (plan.ok must be true). */
export function swingPlanFacts(label: string, input: PlanInput, plan: PlanResult, row: SwingMapRow | null): string {
  const parts = [
    `${label} position plan, educational. Direction ${input.side}. Entry ${px(input.entry)}, stop ${px(input.stop)}${input.target ? `, target ${px(input.target)}` : ", no target set"}.`,
    `Account ${input.account.toFixed(2)} USD, risk ${input.riskPct.toFixed(2)}% per trade, so the risk if stopped is ${plan.riskAmount.toFixed(2)} USD.`,
    `Stop is ${plan.stopDistancePct.toFixed(2)}% from the entry. Size ${plan.units.toFixed(2)} units, notional ${plan.notional.toFixed(0)} USD, leverage ${plan.leverage.toFixed(2)}x.`,
    plan.stopAtr !== null ? `Stop distance is ${plan.stopAtr.toFixed(2)} ATR of the daily range (${plan.stopNote === "tight" ? "tight, a normal day can reach it" : plan.stopNote === "wide" ? "wide" : "inside a normal daily range"}).` : "",
    plan.rMultiple !== null ? `Reward to risk is ${plan.rMultiple.toFixed(2)} R, ${(plan.rewardAmount ?? 0).toFixed(2)} USD if the target is hit; to break even the target must be hit on ${(plan.breakEvenWinPct ?? 0).toFixed(0)}% of trades.` : "",
  ];
  if (row) parts.push(swingMarketFacts(label, row));
  return parts.filter(Boolean).join(" ");
}
