// app/dashboard/help/execute-ea/page.tsx
// In-app guide for the AT24 Execute EA: send an order you confirmed in the Pro Chart to your own MT5 / MT4.
// Server limits are imported from services/exec-bridge/config.ts so the numbers cannot drift. The EA's own input defaults
// (demo only, max lots, positions, daily loss) are written in AT24Execute.mq5 and repeated here as defaults the user can see in the EA inputs.
import PageHeader from "@/components/ui/PageHeader";
import ButtonLink from "@/components/ui/ButtonLink";
import GuideSection from "@/components/help/GuideSection";
import { EXEC } from "@/services/exec-bridge/config";

export default function ExecuteEaGuidePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="HOW-TO GUIDE"
        title="AT24 Execute EA"
        description="Place an order you planned in the Pro Chart in your own MetaTrader 5 or MetaTrader 4. Nothing is sent by itself: you review and confirm every order. AT24 never holds your broker password."
        action={<ButtonLink href="/dashboard/live-sync" size="sm">Open Live Sync (EA setup)</ButtonLink>}
      />

      <GuideSection title="How it works">
        <p>You confirm an order in the Pro Chart. The AT24 Execute EA, running on one chart in your terminal, picks it up and places it in your account. The EA applies its own safety checks first and may refuse an order.</p>
        <p className="text-xs text-text-3">If the Trade tab shows &quot;Execute EA (coming soon)&quot;, this feature is not switched on for your account yet.</p>
      </GuideSection>

      <GuideSection title="Set it up (about 5 minutes)">
        <ol className="list-decimal space-y-1 pl-5">
          <li>On the Live Sync page, find the <b className="text-text">Execute EA</b> card, tick the consent box and create a token. It is shown once, so copy it now. You can have up to {EXEC.maxDevicesPerUser} devices.</li>
          <li>Download the EA for your platform and copy it into the terminal&apos;s <code>Experts</code> folder (<code>MQL5\Experts</code> or <code>MQL4\Experts</code>).</li>
          <li>In the terminal: Tools, Options, Expert Advisors, Allow WebRequest for listed URL, and add <code>https://www.algotraders24.ai</code>.</li>
          <li>Attach the EA to <b className="text-text">one</b> chart, paste the token into its inputs and switch on Algo Trading.</li>
          <li>In the Pro Chart, open the <b className="text-text">Trade</b> tab. It shows &quot;EA connected&quot;.</li>
        </ol>
        <p className="text-xs text-text-3">Start on a demo account. The EA has a DryRun input: set it to true to test the whole flow without placing real orders.</p>
      </GuideSection>

      <GuideSection title="Send an order">
        <ol className="list-decimal space-y-1 pl-5">
          <li>Run Analyze in the Pro Chart so there is a plan, then open the Trade tab (&quot;Send to my MT5 / MT4&quot;).</li>
          <li>For a limit plan choose <b className="text-text">Buy / Sell now (market)</b> or <b className="text-text">Wait at plan price (limit)</b>.</li>
          <li>Set the lots, then press <b className="text-text">Review order</b> and read the summary.</li>
          <li>Press <b className="text-text">Confirm and send</b>. Only now is the order queued.</li>
        </ol>
        <p>The status shows what happened: Waiting for your EA, Sent, Filled, Limit order placed, Refused, Error, Expired or Cancelled. If it says &quot;Result not reported&quot;, check your terminal before sending again.</p>
      </GuideSection>

      <GuideSection title="Safety limits">
        <ul className="list-disc space-y-1 pl-5">
          <li>A stop loss is required. A stop limits the loss but is not a guarantee.</li>
          <li>Market orders expire after {EXEC.marketTtlSec} seconds if your EA does not pick them up. Limit orders last {EXEC.limitDefaultMinutes} minutes by default (at most {EXEC.limitMaxMinutes / 60} hours).</li>
          <li>At most {EXEC.maxQueuedPerUser} orders can be waiting, and {EXEC.maxOrdersPerHour} orders can be sent per hour.</li>
          <li>EA inputs default to <b className="text-text">demo accounts only</b> (live accounts must be switched on by you), a maximum lot size of 0.10, 5 open positions and a 5 percent daily loss limit. You can see and change these in the EA inputs.</li>
          <li>The EA never opens trades on its own, and never sends your account number, name, server or password to AT24.</li>
          <li>PRAGYA and voice cannot place orders.</li>
        </ul>
      </GuideSection>

      <GuideSection title="Something not working?">
        <ul className="list-disc space-y-1 pl-5">
          <li><b className="text-text">Trade tab says &quot;Waiting for your EA&quot;</b>: the EA is not running or not connected. Check WebRequest is allowed, Algo Trading is on, the token is pasted exactly, and the EA is on one chart.</li>
          <li><b className="text-text">Refused</b>: the EA&apos;s own limits (lot size, open positions, daily loss, live account switched off) or the broker rejected it. The message says which.</li>
          <li><b className="text-text">Expired</b>: the EA did not pick the order up in time. Check the connection and send again.</li>
          <li>Still stuck? Ask AT24 Support (Account menu) or choose Talk to a human.</li>
        </ul>
        <p className="text-xs text-text-3">Trading leverage products can lose more than you expect. Not investment advice.</p>
      </GuideSection>
    </div>
  );
}
