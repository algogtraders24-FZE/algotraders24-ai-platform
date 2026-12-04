// services/monitoring/errorAlerts.ts
// Live error monitoring: every server error (instrumentation.ts onRequestError) and every browser error
// (/api/monitoring/client-error) lands here. Each one is logged; the first of each kind per 30 minutes also alerts
// the team by email (Resend, already set up) and, when configured, Telegram - so a broken page is known before a
// user reports it. Free: no third-party monitoring account. Never throws: monitoring must not break a request.
import { logger } from "@/services/backend/Logger";
import { createAlertThrottle, fingerprint, isNoise, type ErrorReport } from "@/lib/monitoring/errorReport";

const log = logger.child("error-monitor");

// Per server instance. The email's hourly dedupeKey covers repeats across instances.
const throttle = createAlertThrottle({ perErrorMs: 30 * 60_000, maxPerHour: 20 });

function environment(): string {
  return process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown";
}

/** Alerts go out from production only (preview and local errors are just logged), and can be switched off with ERROR_ALERTS_ENABLED=false. */
function alertsEnabled(): boolean {
  if (process.env.ERROR_ALERTS_ENABLED === "false") return false;
  if (process.env.ERROR_ALERTS_ENABLED === "true") return true;
  return process.env.VERCEL_ENV ? process.env.VERCEL_ENV === "production" : process.env.NODE_ENV === "production";
}

async function sendTelegram(fp: string, report: ErrorReport, suppressed: number): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.ERROR_ALERT_TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  const { createTelegramClient, escapeHtml } = await import("@/services/telegram/client");
  const lines = [
    `🚨 <b>Site error</b> (${report.source === "server" ? "server" : "browser"})`,
    `Page: ${escapeHtml(`${report.method ? report.method + " " : ""}${report.path ?? "unknown"}`)}`,
    `Error: <code>${escapeHtml(report.message.slice(0, 300))}</code>`,
    `ID: ${fp}${suppressed > 0 ? ` · ${suppressed} repeats since last alert` : ""}`,
  ];
  await createTelegramClient(token).sendMessage(chatId, lines.join("\n"));
}

export async function reportError(report: ErrorReport): Promise<void> {
  try {
    if (isNoise(report)) return;
    const fp = fingerprint(report);
    log.error(`${report.source} error: ${report.message}`, { fp, path: report.path, method: report.method, kind: report.kind, digest: report.digest });
    if (!alertsEnabled()) return;
    const { alert, suppressed } = throttle.check(fp);
    if (!alert) return;
    const { sendErrorAlertEmail } = await import("@/services/notifications/EmailService");
    const results = await Promise.allSettled([
      sendErrorAlertEmail({ fingerprint: fp, ...report, suppressed, environment: environment() }),
      sendTelegram(fp, report, suppressed),
    ]);
    for (const r of results) if (r.status === "rejected") log.warn("error alert delivery failed", { fp, reason: String(r.reason).slice(0, 200) });
  } catch (err) {
    console.error("[error-monitor] failed to report error", err);
  }
}
