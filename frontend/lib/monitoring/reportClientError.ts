// lib/monitoring/reportClientError.ts
// Browser side of live error monitoring: sends one small JSON report to /api/monitoring/client-error.
// Capped at 5 reports per page load and one per distinct message, so a render loop cannot spam the server.
const sent = new Set<string>();
const MAX_PER_PAGE = 5;

export function reportClientError(error: unknown, kind: string): void {
  try {
    if (typeof window === "undefined") return;
    const err = error instanceof Error ? error : null;
    const message = err ? `${err.name !== "Error" ? err.name + ": " : ""}${err.message}` : typeof error === "string" ? error : "Unknown error";
    const digest = error && typeof error === "object" && "digest" in error ? (error as { digest?: unknown }).digest : undefined;
    // A digest means the error came from the server render, which instrumentation.ts already reported.
    if (typeof digest === "string" && digest) return;
    if (sent.size >= MAX_PER_PAGE || sent.has(message)) return;
    sent.add(message);
    const body = JSON.stringify({
      message: message.slice(0, 1000),
      stack: err?.stack?.slice(0, 4000),
      path: window.location.pathname,
      kind,
    });
    const url = "/api/monitoring/client-error";
    if (navigator.sendBeacon?.(url, new Blob([body], { type: "application/json" }))) return;
    void fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    /* monitoring must never throw */
  }
}
