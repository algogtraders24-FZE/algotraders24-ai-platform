// app/api/monitoring/client-error/route.ts
// Receives browser errors from components/monitoring/ClientErrorReporter.tsx and the error boundaries, and hands
// them to the error monitor. Public on purpose (a crash can happen before login), so it is guarded instead:
// same-site Origin only, 8 KB body cap, 10 reports per minute per IP, and every field is size-capped and scrubbed.
import { buildReport } from "@/lib/monitoring/errorReport";
import { clientKey, createPublicReadLimiter } from "@/lib/security/publicReadLimit";
import { reportError } from "@/services/monitoring/errorAlerts";

const limiter = createPublicReadLimiter({ max: 10, windowMs: 60_000 });
const MAX_BODY = 8_192;

function sameSite(origin: string | null): boolean {
  if (!origin) return true; // browsers always send Origin on these POSTs; a script without one is still rate-limited and size-capped
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://algotraders24.ai";
  try {
    const o = new URL(origin);
    return o.origin === new URL(site).origin || o.hostname === "localhost";
  } catch {
    return false;
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!sameSite(req.headers.get("origin"))) return new Response(null, { status: 403 });
  if (!limiter.check(clientKey(req.headers)).allowed) return new Response(null, { status: 429 });
  const text = await req.text().catch(() => "");
  if (!text || text.length > MAX_BODY) return new Response(null, { status: 413 });
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return new Response(null, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return new Response(null, { status: 400 });
  }
  await reportError(
    buildReport({
      source: "client",
      message: body.message,
      stack: body.stack,
      path: body.path,
      digest: body.digest,
      kind: body.kind,
      userAgent: req.headers.get("user-agent"),
    }),
  );
  return new Response(null, { status: 204 });
}
