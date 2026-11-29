// services/signal-engine/board.ts
// Pure: turns finished signals into the forward-record table (no database, no network).
import { scoreEvents } from "@/services/crypto-flow/scoreboard";
import type { SignalEngineBoard, SignalEngineRecent } from "@/types/signal-engine";
import { COST_R, SIGNAL_RULES } from "./engine";

export interface StoredSignal {
  id: string;
  symbol: string;
  rule: string;
  dir: string;
  signalTime: Date;
  entry: number;
  stop: number;
  target: number;
  status: string;
  resultR: number | null;
}

const FINISHED = new Set(["target", "stop", "expired"]);
const RUNNING = new Set(["open", "live"]);

export function buildSignalBoard(rows: ReadonlyArray<StoredSignal>, recentLimit = 15): SignalEngineBoard {
  const counted = rows.filter((r) => r.status !== "void");
  const rules = SIGNAL_RULES.map((def) => {
    const mine = counted.filter((r) => r.rule === def.id);
    const done = mine.filter((r) => FINISHED.has(r.status) && r.resultR !== null);
    const net = done.map((r) => (r.resultR as number) - COST_R);
    const row = scoreEvents(net);
    const targetPct = done.length > 0 ? (100 * done.filter((r) => r.status === "target").length) / done.length : null;
    return { rule: def.id, label: def.label, text: def.text, running: mine.filter((r) => RUNNING.has(r.status)).length, targetPct, ...row };
  });
  const sorted = [...counted].sort((a, b) => b.signalTime.getTime() - a.signalTime.getTime());
  const recent: SignalEngineRecent[] = sorted.slice(0, recentLimit).map((r) => ({
    id: r.id,
    symbol: r.symbol,
    rule: r.rule,
    ruleLabel: SIGNAL_RULES.find((d) => d.id === r.rule)?.label ?? r.rule,
    dir: r.dir === "short" ? "short" : "long",
    signalTime: r.signalTime.toISOString(),
    entry: r.entry,
    stop: r.stop,
    target: r.target,
    status: r.status,
    netR: FINISHED.has(r.status) && r.resultR !== null ? r.resultR - COST_R : null,
  }));
  const first = counted.length > 0 ? counted.reduce((m, r) => (r.signalTime < m ? r.signalTime : m), counted[0].signalTime) : null;
  return { rules, recent, since: first ? first.toISOString() : null, recorded: counted.length, finished: counted.filter((r) => FINISHED.has(r.status)).length, costR: COST_R };
}
