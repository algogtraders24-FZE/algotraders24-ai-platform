// app/api/live-sync/v1/sweep/route.ts
// Timer endpoint for the "Live Sync stopped reporting" alert. When data stops arriving nothing triggers a check,
// so a small scheduled job (the VPS watchdog) calls this every few minutes with a bearer secret:
// the dedicated LIVE_SYNC_SWEEP_SECRET (preferred) or the platform CRON_SECRET.
// Outside /api/private on purpose: it has its own bearer check and never uses a browser session.
// The same pass also tells members who WATCH a public Live Results page when it stopped reporting / is back.
// Dormant unless LIVE_SYNC_ENABLED=true. Reveals nothing about accounts (returns only counters).

import { sweepOfflineAlerts } from "@/services/live-sync/alert-runner";
import { sweepAuthorized } from "@/services/live-sync/sweep-auth";
import { sweepWatchers } from "@/services/live-results/watch-notify";
import { runFlowZoneTracker } from "@/services/crypto-flow/zone-tracker";
import { runVolumeSignalTracker } from "@/services/crypto-flow/volume-tracker";
import { runSwingTracker } from "@/services/swing-lab/swing-tracker";
import { runSignalTracker } from "@/services/signal-engine/tracker";
import { runArenaTracker } from "@/services/arena-fx/tracker";
import { announceNewListings, postWeeklyDigest, productionChannelDeps } from "@/services/telegram/channel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: Request): Promise<Response> {
  if (process.env.LIVE_SYNC_ENABLED !== "true") return Response.json({ ok: false, code: "DISABLED" }, { status: 503 });
  if (!sweepAuthorized(request.headers.get("authorization"), [process.env.LIVE_SYNC_SWEEP_SECRET, process.env.CRON_SECRET])) {
    return Response.json({ ok: false, code: "UNAUTHORIZED" }, { status: 401 });
  }
  const now = new Date();
  const r = await sweepOfflineAlerts(now);
  const w = await sweepWatchers(now);
  // AT24's own Telegram channel (dormant without a bot and a channel id): neutral listing announcements, optional weekly digest.
  let channelPosts = 0;
  const channel = await productionChannelDeps().catch(() => null);
  if (channel) {
    channelPosts += (await announceNewListings(channel)).posted;
    if (await postWeeklyDigest(channel)) channelPosts++;
  }
  // Crypto Flow Zones: hourly zone snapshots, forward scoring, member Telegram alerts (best effort, never throws).
  const flowZones = await runFlowZoneTracker(now).catch(() => null);
  // Crypto Flow volume signals: record new signals and their 1 h / 4 h / 24 h outcomes (best effort, never throws).
  const volumeSignals = await runVolumeSignalTracker(now).catch(() => null);
  // Swing Lab forward scoreboard: daily snapshots and 5-day scoring (best effort, never throws).
  const swingLab = await runSwingTracker(now).catch(() => null);
  // Signal engine forward record: hourly scan of the Swing Lab markets and follow-up of running signals (best effort, never throws).
  const signalEngine = await runSignalTracker(now).catch(() => null);
  // AI Arena (forex, gold, energy, indices): daily decision-time snapshot and the AI contestants (best effort, never throws).
  const arenaFx = await runArenaTracker(now).catch(() => null);
  return Response.json({ ok: true, ...r, flowZones, volumeSignals, swingLab, signalEngine, arenaFx, watchers: w.watched, watcherNotices: w.notified, channelPosts }, { headers: { "cache-control": "no-store" } });
}

export const GET = () => Response.json({ ok: false, code: "METHOD" }, { status: 405, headers: { allow: "POST" } });
