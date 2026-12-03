"use client";
// components/admin/AutoSignalsPanel.tsx
// Admin switch for auto signals: on / off, symbols, a Telegram test and "run now".
import { useEffect, useState } from "react";
import { AUTO_SYMBOLS } from "@/lib/chart-engine/signals/auto";

interface Status { config: { on: boolean; symbols: string[] }; receiverIsYou: boolean; telegramReady: boolean }

async function call(body?: unknown) {
  const r = await fetch("/api/private/admin/auto-signals", body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json();
  if (j?.status !== "ok") throw new Error(j?.error?.message ?? "Request failed");
  return j.data;
}

export default function AutoSignalsPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const apply = (s: Status) => { setStatus(s); setSymbols(s.config.symbols); };
  useEffect(() => { call().then((s) => apply(s as Status)).catch((e: Error) => setNote(e.message)); }, []);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setNote(null);
    try { await fn(); } catch (e) { setNote((e as Error).message); } finally { setBusy(false); }
  };
  const save = (on: boolean) => act(async () => { apply((await call({ action: "save", on, symbols })) as Status); setNote(on ? "Auto signals are ON." : "Auto signals are OFF."); });
  const test = () => act(async () => { const d = (await call({ action: "test" })) as { delivered: boolean }; setNote(d.delivered ? "Test message sent to your Telegram." : "Not delivered: link Telegram and switch alerts on (Dashboard > Market Alerts)."); });
  const run = () => act(async () => {
    const d = (await call({ action: "run" })) as { on: boolean; rows: { symbol: string; result: string }[] };
    setNote(d.on ? d.rows.map((r) => `${r.symbol}: ${r.result}`).join(" · ") : "Switched off: save with Turn on first.");
  });

  const btn = "rounded-control border border-border px-3 py-1.5 text-sm font-semibold text-text-2 hover:bg-ink-4 disabled:opacity-50";
  return (
    <div className="space-y-3 rounded-panel border border-border bg-ink-2 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-text">Auto signals to Telegram (admin) · H1</p>
        <span className={status?.config.on ? "font-semibold text-green-400" : "text-text-3"}>{status ? (status.config.on ? "ON" : "OFF") : "…"}</span>
      </div>
      <p className="text-text-3">Every closed H1 candle the chart engine checks the chosen symbols and sends a new setup to your Telegram. No Analyze button needed. Nothing is traded; every signal is also recorded below.</p>
      {status && !status.telegramReady && <p className="text-amber-400">Telegram is not ready for your account: link it and switch alerts on first.</p>}
      {status?.config.on && !status.receiverIsYou && <p className="text-amber-400">Signals currently go to another admin. Press Turn on to receive them yourself.</p>}
      <div className="flex flex-wrap gap-2">
        {AUTO_SYMBOLS.map((s) => (
          <label key={s} className="flex items-center gap-1.5 rounded-control border border-border px-2 py-1 text-text-2">
            <input type="checkbox" checked={symbols.includes(s)} onChange={(e) => setSymbols((prev) => (e.target.checked ? [...prev, s] : prev.filter((x) => x !== s)))} />
            {s}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !status || symbols.length === 0} onClick={() => save(true)} className={`${btn} border-gold/50 text-gold`}>Turn on / save</button>
        <button type="button" disabled={busy || !status} onClick={() => save(false)} className={btn}>Turn off</button>
        <button type="button" disabled={busy} onClick={test} className={btn}>Send test message</button>
        <button type="button" disabled={busy} onClick={run} className={btn}>{busy ? "Working…" : "Run now"}</button>
      </div>
      {note && <p className="text-text-2">{note}</p>}
    </div>
  );
}
