// types/signal-engine.ts
// DTOs of the signal engine forward record (API and page).
import type { ScoreRow } from "@/services/crypto-flow/scoreboard";

export interface SignalEngineRuleRow extends ScoreRow {
  rule: string;
  label: string;
  text: string;
  /** Signals recorded and still running (open or live). */
  running: number;
  /** Share of finished trades that reached the target first, percent (null when none finished). */
  targetPct: number | null;
}

export interface SignalEngineRecent {
  id: string;
  symbol: string;
  rule: string;
  ruleLabel: string;
  dir: "long" | "short";
  signalTime: string;
  entry: number;
  stop: number;
  target: number;
  status: string;
  /** R after the cost allowance, null while running. */
  netR: number | null;
}

export interface SignalEngineBoard {
  rules: SignalEngineRuleRow[];
  recent: SignalEngineRecent[];
  /** First signal ever recorded (ISO), null before any. */
  since: string | null;
  recorded: number;
  finished: number;
  costR: number;
}
