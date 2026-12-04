// lib/monitoring/errorReport.ts
// Pure helpers for live error monitoring (no I/O, so scripts/validate-error-monitoring.ts tests them directly):
// clean up an error into a small report, group repeats under one fingerprint, drop known browser noise, and
// throttle alerts so one broken page sends one alert, not thousands.

export type ErrorSource = "server" | "client";

export interface ErrorReport {
  source: ErrorSource;
  message: string;
  /** First few stack lines only, already scrubbed. */
  stack?: string;
  /** Page or API path, no query string. */
  path?: string;
  method?: string;
  /** Next.js error digest (links the user's "Reference" code to server logs). */
  digest?: string;
  /** e.g. "render", "route", "action", "middleware", "window.onerror", "unhandledrejection", "error-boundary". */
  kind?: string;
  userAgent?: string;
}

const MAX_MESSAGE = 500;
const MAX_STACK_LINES = 8;
const MAX_PATH = 200;

/** Removes emails, long tokens/ids and bearer secrets so no personal data or key ends up in an alert. */
export function scrub(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/(bearer|token|key|secret|password|signature)(["'\s:=]+)[^\s"'&,]+/gi, "$1$2[redacted]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[id]");
}

/** Strips the query string and hash, so tokens in URLs never reach an alert. */
export function cleanPath(path: unknown): string | undefined {
  if (typeof path !== "string" || !path) return undefined;
  let p = path;
  try {
    if (/^https?:\/\//i.test(p)) p = new URL(p).pathname;
  } catch {
    /* keep as-is */
  }
  return scrub(p.split(/[?#]/)[0]!.slice(0, MAX_PATH));
}

function str(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
}

/** Builds a safe, size-capped report from anything (Error, string, untrusted JSON). */
export function buildReport(input: {
  source: ErrorSource;
  error?: unknown;
  message?: unknown;
  stack?: unknown;
  path?: unknown;
  method?: unknown;
  digest?: unknown;
  kind?: unknown;
  userAgent?: unknown;
}): ErrorReport {
  const err = input.error;
  const rawMessage =
    str(input.message, MAX_MESSAGE * 2) ??
    (err instanceof Error ? `${err.name !== "Error" ? err.name + ": " : ""}${err.message}` : typeof err === "string" ? err : undefined) ??
    "Unknown error";
  const rawStack = str(input.stack, 8000) ?? (err instanceof Error ? err.stack : undefined);
  const digest = str(input.digest, 64) ?? (err && typeof err === "object" && "digest" in err ? str((err as { digest?: unknown }).digest, 64) : undefined);
  return {
    source: input.source,
    message: scrub(rawMessage).slice(0, MAX_MESSAGE),
    stack: rawStack ? scrub(rawStack.split("\n").slice(0, MAX_STACK_LINES).join("\n")).slice(0, 2000) : undefined,
    path: cleanPath(input.path),
    method: str(input.method, 10)?.toUpperCase(),
    digest: digest && /^[\w-]+$/.test(digest) ? digest : undefined,
    kind: str(input.kind, 40),
    userAgent: str(input.userAgent, 200),
  };
}

// Browser noise that is not a bug in this site: extensions, cross-origin scripts with no details, benign
// ResizeObserver warnings, aborted fetches, and Next.js control-flow signals (redirect / notFound).
const NOISE_PATTERNS: RegExp[] = [
  /ResizeObserver loop/i,
  /^Script error\.?$/im,
  /chrome-extension:\/\/|moz-extension:\/\/|safari-(web-)?extension:\/\//i,
  /\bAbortError\b|The user aborted a request|signal is aborted/i,
  /NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK/,
  /Non-Error promise rejection captured/i,
];

export function isNoise(report: ErrorReport): boolean {
  const hay = `${report.message}\n${report.stack ?? ""}`;
  return NOISE_PATTERNS.some((re) => re.test(hay)) || (report.digest !== undefined && /^NEXT_/.test(report.digest));
}

/** Same bug on different requests -> same fingerprint (numbers, hex and ids are blanked out). */
export function fingerprint(report: ErrorReport): string {
  const firstFrame = (report.stack ?? "").split("\n").find((l) => /^\s*at\s/.test(l)) ?? "";
  const norm = (s: string) => s.replace(/0x[0-9a-f]+/gi, "#").replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const key = `${report.source}|${norm(report.message)}|${norm(firstFrame.replace(/\?[^)\s]*/g, ""))}`;
  // FNV-1a 32-bit: short, stable, no crypto import needed (works in every runtime).
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export interface AlertThrottleOptions {
  /** Same fingerprint alerts at most once per this window. */
  perErrorMs: number;
  /** Cap on all alerts in a rolling hour, so a bad deploy cannot flood the inbox. */
  maxPerHour: number;
  maxKeys?: number;
}

export interface AlertThrottle {
  /** true = send an alert now; also returns how many repeats were suppressed since the last alert for this error. */
  check(fp: string, nowMs?: number): { alert: boolean; suppressed: number };
}

export function createAlertThrottle(opts: AlertThrottleOptions): AlertThrottle {
  const last = new Map<string, { at: number; suppressed: number }>();
  const sent: number[] = [];
  const maxKeys = opts.maxKeys ?? 1000;
  return {
    check(fp, nowMs = Date.now()) {
      const prev = last.get(fp);
      if (prev && nowMs - prev.at < opts.perErrorMs) {
        prev.suppressed++;
        return { alert: false, suppressed: prev.suppressed };
      }
      while (sent.length && sent[0]! <= nowMs - 3_600_000) sent.shift();
      if (sent.length >= opts.maxPerHour) {
        if (prev) prev.suppressed++;
        return { alert: false, suppressed: prev?.suppressed ?? 0 };
      }
      sent.push(nowMs);
      const suppressed = prev?.suppressed ?? 0;
      last.delete(fp);
      last.set(fp, { at: nowMs, suppressed: 0 });
      if (last.size > maxKeys) {
        for (const k of last.keys()) {
          last.delete(k);
          if (last.size <= maxKeys) break;
        }
      }
      return { alert: true, suppressed };
    },
  };
}
