"use client";

// app/dashboard/chart/page.tsx - Pro Chart: the native chart in Professional Mode layout as a full-window workstation
// (left rail, one-row top bar, footer, right panel with the trade plan, chat, trade and strategies).
import ProChartApp from "@/components/chart-engine/ProChartApp";

export default function ProChartPage() {
  return (
    // h-[100dvh]: on an iPhone the Safari toolbars change the visible height, so the page follows the real visible height instead of `inset-0`; the page itself never pinch-zooms (only the chart does)
    <div className="fixed inset-x-0 top-0 z-[60] h-[100dvh] bg-[#0b0c10]" style={{ touchAction: "pan-x pan-y" }}>
      <ProChartApp />
    </div>
  );
}
