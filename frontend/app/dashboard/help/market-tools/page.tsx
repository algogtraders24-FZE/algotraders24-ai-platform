// app/dashboard/help/market-tools/page.tsx
// In-app guide for Swing Lab, Market Board and Crypto Flow: what each page shows, how to read the verdict labels, and alerts.
import PageHeader from "@/components/ui/PageHeader";
import GuideSection from "@/components/help/GuideSection";
import ButtonLink from "@/components/ui/ButtonLink";

export default function MarketToolsGuidePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="HOW-TO GUIDE"
        title="Swing Lab, Market Board and Crypto Flow"
        description="Three market-context pages under Intelligence. They describe what the market is doing and how often similar situations played out. They are not signals and not financial advice."
        action={<ButtonLink href="/dashboard/swing-lab" size="sm">Open Swing Lab</ButtonLink>}
      />

      <GuideSection title="Swing Lab">
        <ul className="list-disc space-y-1 pl-5">
          <li>A weekly, daily and 4-hour trend and key-level map for forex pairs, gold, silver, copper, oil and major indices, refreshed every few minutes.</li>
          <li>A position-size planner: enter your balance, risk and stop distance to see the lot size.</li>
          <li>A forward scoreboard that checks whether an alignment of the timeframes continued over the following days.</li>
          <li>It is descriptive: our own tests found no edge in the popular daily swing rules, so nothing here says buy or sell.</li>
        </ul>
      </GuideSection>

      <GuideSection title="Market Board">
        <ul className="list-disc space-y-1 pl-5">
          <li>A live chart with AT24 indicators (Zone Pro, Divergence Pro, Absorption Map, Setup Pro, FVG Zones, Order Block Lab and more), a market heatmap and a table of correlation shifts.</li>
          <li>Each indicator has a <b className="text-text">scorecard</b> from past cases. Read the label first: <b className="text-text">Too few (n of 30)</b> means not enough cases to judge; <b className="text-text">No edge shown</b> means the cases did not beat chance; a positive or negative result applies to the history shown only.</li>
        </ul>
      </GuideSection>

      <GuideSection title="Crypto Flow">
        <ul className="list-disc space-y-1 pl-5">
          <li>Real buyer versus seller (taker) flow for the top coins, plus gold and silver perpetuals and the PAXG token, with a buy and sell meter for each.</li>
          <li><b className="text-text">Flow Zones</b> show where buyers and sellers traded over 4 hours, 24 hours or 7 days, with order-book walls.</li>
          <li>The forward scoreboard says &quot;collecting&quot; until there are enough cases to judge.</li>
          <li><b className="text-text">Alerts</b> go to Telegram: link your Telegram on the Live Sync page first, then subscribe to up to 6 instruments on the Crypto Flow page.</li>
        </ul>
      </GuideSection>

      <GuideSection title="Something not working?">
        <ul className="list-disc space-y-1 pl-5">
          <li><b className="text-text">A number shows &quot;not available&quot;</b>: the data source had nothing reliable for that moment. AT24 does not fill gaps with guesses; try again later.</li>
          <li><b className="text-text">Alerts say &quot;not switched on yet&quot;</b>: Telegram alerts are not enabled yet, or your Telegram is not linked.</li>
          <li>Still stuck? Ask AT24 Copilot (Account menu) or choose Talk to a human.</li>
        </ul>
        <p className="text-xs text-text-3">Market context only. Not investment advice.</p>
      </GuideSection>
    </div>
  );
}
