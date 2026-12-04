// components/monitoring/ClientErrorReporter.tsx
// Mounted once in the root layout: reports uncaught browser errors and unhandled promise rejections that no
// React error boundary sees (event handlers, timers, async code). Renders nothing.
"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/monitoring/reportClientError";

export default function ClientErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => reportClientError(e.error ?? e.message, "window.onerror");
    const onRejection = (e: PromiseRejectionEvent) => reportClientError(e.reason, "unhandledrejection");
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
