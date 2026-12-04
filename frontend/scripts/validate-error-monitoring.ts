// Validates live error monitoring helpers: scrubbing, noise filter, fingerprint grouping, alert throttle. Pure.
import assert from "node:assert/strict";
import { buildReport, cleanPath, createAlertThrottle, fingerprint, isNoise, scrub } from "../lib/monitoring/errorReport";

let checks = 0;
const eq = <T>(a: T, b: T, m: string) => { assert.deepEqual(a, b, m); checks++; };

// Scrubbing: no emails, tokens or query strings reach an alert.
eq(scrub("failed for trader@example.com"), "failed for [email]", "email removed");
eq(scrub("token=abc123 ok"), "token=[redacted] ok", "token value removed");
eq(scrub("id a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7 end"), "id [id] end", "long id removed");
eq(cleanPath("/reset?token=secret#x"), "/reset", "query and hash dropped");
eq(cleanPath("https://algotraders24.ai/dashboard?x=1"), "/dashboard", "full URL -> path");

// Report building caps sizes and reads Error + digest.
const e = Object.assign(new TypeError("boom"), { digest: "12345" });
const r = buildReport({ source: "server", error: e, path: "/a?b=c", method: "get" });
eq([r.message, r.digest, r.path, r.method], ["TypeError: boom", "12345", "/a", "GET"], "report fields");
eq(buildReport({ source: "client", message: "ab ".repeat(2000) }).message.length, 500, "message capped");
eq(buildReport({ source: "client", message: 42 }).message, "Unknown error", "non-string message");
eq(buildReport({ source: "client", message: "m", digest: "<script>" }).digest, undefined, "bad digest dropped");

// Noise filter.
eq(isNoise(buildReport({ source: "client", message: "ResizeObserver loop completed with undelivered notifications." })), true, "ResizeObserver is noise");
eq(isNoise(buildReport({ source: "client", message: "Script error." })), true, "opaque cross-origin error is noise");
eq(isNoise(buildReport({ source: "client", message: "x", stack: "at f (chrome-extension://abc/x.js:1:1)" })), true, "extension is noise");
eq(isNoise(buildReport({ source: "server", message: "NEXT_REDIRECT" })), true, "redirect is noise");
eq(isNoise(buildReport({ source: "client", message: "Cannot read properties of undefined (reading 'map')" })), false, "real bug is not noise");

// Fingerprint: same bug with different numbers groups together; different bug or source does not.
const f1 = fingerprint(buildReport({ source: "server", message: "Order 123 failed", stack: "Error\n    at run (/app/x.js:10:5)" }));
const f2 = fingerprint(buildReport({ source: "server", message: "Order 987 failed", stack: "Error\n    at run (/app/x.js:44:9)" }));
const f3 = fingerprint(buildReport({ source: "server", message: "Payment failed", stack: "Error\n    at run (/app/x.js:10:5)" }));
const f4 = fingerprint(buildReport({ source: "client", message: "Order 123 failed", stack: "Error\n    at run (/app/x.js:10:5)" }));
eq(f1, f2, "numbers ignored");
eq(f1 === f3 || f1 === f4, false, "different message/source -> different id");
eq(/^[0-9a-f]{8}$/.test(f1), true, "8 hex chars");

// Throttle: once per error per window, counts repeats, global hourly cap.
const t = createAlertThrottle({ perErrorMs: 1000, maxPerHour: 3 });
eq(t.check("a", 0), { alert: true, suppressed: 0 }, "first alerts");
eq(t.check("a", 500).alert, false, "repeat inside window suppressed");
eq(t.check("a", 600).suppressed, 2, "repeats counted");
eq(t.check("a", 1500), { alert: true, suppressed: 2 }, "after window alerts with repeat count");
eq(t.check("b", 1600).alert, true, "other error alerts");
eq(t.check("c", 1700).alert, false, "hourly cap reached (3)");
eq(t.check("d", 3_600_001).alert, true, "cap frees after an hour");

console.log(`validate-error-monitoring: ${checks} checks passed`);
