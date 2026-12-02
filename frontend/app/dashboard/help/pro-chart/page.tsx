// app/dashboard/help/pro-chart/page.tsx
// In-app guide for the Pro Chart: Analyze, the trade plan card, PRAGYA, voice, limits and the Strategy Tester.
// Limits are imported from the constants the server enforces (lib/access/chart-quota.ts), so this page cannot drift from the product.
import PageHeader from "@/components/ui/PageHeader";
import ButtonLink from "@/components/ui/ButtonLink";
import GuideSection from "@/components/help/GuideSection";
import { CHART_QUOTA, BACKTEST_QUOTA } from "@/lib/access/chart-quota";

export default function ProChartGuidePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="HOW-TO GUIDE"
        title="Pro Chart, trade plans and PRAGYA"
        description="Read a market on the chart, get a trade plan with entry, stop and target, ask PRAGYA about it, and test an idea. A plan describes a setup with measured history: it is not a promise and not financial advice, and you place any trade yourself."
        action={<ButtonLink href="/dashboard/chart" size="sm">Open the Pro Chart</ButtonLink>}
      />

      <GuideSection title="1. Run Analyze">
        <ol className="list-decimal space-y-1 pl-5">
          <li>Open the Pro Chart and pick an instrument and timeframe.</li>
          <li>Press <b className="text-text">Analyze</b>. The chart is scanned and the structure is drawn: order blocks, fair value gaps, liquidity sweeps and key levels.</li>
          <li>The <b className="text-text">Chat</b> tab shows the reading and the trade plan card.</li>
        </ol>
        <p className="text-xs text-text-3">On a phone, the side panel opens as a bottom sheet (the Plan &amp; Chat button).</p>
      </GuideSection>

      <GuideSection title="2. Read the trade plan card">
        <ul className="list-disc space-y-1 pl-5">
          <li><b className="text-text">Entry, stop and target</b> with a reward-to-risk of 2 to 1.</li>
          <li><b className="text-text">Score 0 to 100</b>: the share of 6 confluence checks that agree (a plan needs at least 3). It is not a probability.</li>
          <li><b className="text-text">Stand aside</b> means there is no clean setup right now. The card says why and which price triggers would change that.</li>
          <li><b className="text-text">Live record chip</b>: how real past plans at this score resolved. Until at least 30 have resolved it says it is still collecting. It is a record of what happened, not a prediction.</li>
          <li><b className="text-text">My signals</b> (Strategies tab): every plan Analyze creates is saved and followed to target, stop or expiry, before spread and commission.</li>
        </ul>
      </GuideSection>

      <GuideSection title="3. Ask PRAGYA (text or voice)">
        <ul className="list-disc space-y-1 pl-5">
          <li>Use the <b className="text-text">Chat</b> or <b className="text-text">PRAGYA</b> tab to ask about the chart in plain language.</li>
          <li>PRAGYA may only use measured numbers from the chart. An answer with an unsupported number, or any promise or win-rate claim, is rejected.</li>
          <li><b className="text-text">Voice:</b> tap to talk, choose English or Hindi. It can change the symbol and timeframe and run Analyze. Speak Hindi and the reply is Hinglish.</li>
          <li>&quot;Hey PRAGYA&quot; hands-free listening is off until you switch it on. Speech runs in your browser; AT24 stores no audio.</li>
          <li><b className="text-text">PRAGYA never places or changes orders.</b> Orders are only sent from the Trade tab after you review and confirm (see the Execute EA guide).</li>
        </ul>
      </GuideSection>

      <GuideSection title="4. Tools on the chart">
        <ul className="list-disc space-y-1 pl-5">
          <li><b className="text-text">Drawing tools</b> (left rail): trendline, ray, extended line, horizontal line and ray, vertical and cross line, Fibonacci retracement, measure, arrow and rectangle, with magnet, colour, width, undo and redo, lock and eraser.</li>
          <li><b className="text-text">Indicators</b> dropdown: standard overlays and panels (EMA, SMA, Bollinger, RSI, MACD, ATR, Stochastic, ADX, Ichimoku and more) and a demo set of AT24 indicators. Those are context tools, not signals.</li>
          <li><b className="text-text">Strategy Tester</b>: Open Strategy Tester in the Strategies tab opens a backtest drawer under the chart.</li>
        </ul>
      </GuideSection>

      <GuideSection title="5. Free use and limits">
        <ul className="list-disc space-y-1 pl-5">
          <li>Analyze and PRAGYA are free for <b className="text-text">{CHART_QUOTA.freeTrialDays} days</b> from your first use: up to {CHART_QUOTA.freeAnalyzeDaily} Analyze runs and {CHART_QUOTA.freePragyaDaily} PRAGYA answers a day. After that they are part of the paid plans, which allow {CHART_QUOTA.proAnalyzeDaily} Analyze runs and {CHART_QUOTA.proPragyaDaily} PRAGYA answers a day. Each Analyze uses one of each.</li>
          <li>Daily counts reset at 00:00 UTC. The chart, indicators and drawing tools stay free.</li>
          <li>Strategy Tester: a free account gets {BACKTEST_QUOTA.freeTotal} completed backtest in total (up to {BACKTEST_QUOTA.freeMaxRangeDays} days). Paid plans get {BACKTEST_QUOTA.proDaily} a day, and building a strategy from plain language with AI is paid.</li>
        </ul>
      </GuideSection>

      <GuideSection title="Something not working?">
        <ul className="list-disc space-y-1 pl-5">
          <li><b className="text-text">&quot;Your free days are over&quot;</b>: the free period has ended; Analyze and PRAGYA need a paid plan. The chart itself stays free.</li>
          <li><b className="text-text">&quot;Daily limit reached&quot;</b>: it resets at 00:00 UTC.</li>
          <li><b className="text-text">No plan after Analyze</b>: that is a real answer. When there is no clean setup the chart says to stand aside.</li>
          <li>Still stuck? Ask AT24 Copilot (Account menu) or choose Talk to a human.</li>
        </ul>
        <p className="text-xs text-text-3">Informational analysis only. Not investment advice. Trading can lose money.</p>
      </GuideSection>
    </div>
  );
}
