// lib/content/release-notes.ts
// Public release notes: written by hand from what actually shipped (merged PRs), in plain language.
// Rule: only features that are live for every visitor/user. Programs still behind a switch or awaiting legal review
// (rewards, referral commissions, wallet) are deliberately NOT listed. Newest first; add an entry per release.

export interface ReleaseEntry {
  date: string; // ISO yyyy-mm-dd
  title: string;
  items: string[];
}

export const RELEASE_NOTES: readonly ReleaseEntry[] = [
  {
    date: "2026-12-02",
    title: "Guides and Copilot answers for the new tools",
    items: [
      "New how-to guides in the app: Pro Chart and PRAGYA, the Execute EA, and Swing Lab / Market Board / Crypto Flow.",
      "AT24 Copilot now answers questions about the Pro Chart, PRAGYA, the free limits, the market pages, the free calculators and the marketplace indicators.",
      "The FAQ now describes trade plans in the Pro Chart accurately.",
    ],
  },
  {
    date: "2026-11-29",
    title: "More indicators and a live signal record on the Pro Chart",
    items: [
      "AT24 demo indicators in the Indicators dropdown (Regime Pulse, Zone Pro, Divergence Pro, Setup markers, Round Levels, Expected Range, NY Opening Range and more), shown as context tools.",
      "The plan score now has a Live record chip: how real past plans at that score resolved, once at least 30 have resolved. It is a record, not a prediction.",
      "Drag the chart up and down to move the price range, with touch or mouse.",
      "Swing Lab: an alignment meter over weekly, daily, 4-hour and 1-hour, and PRAGYA buttons to explain the market and check a plan.",
    ],
  },
  {
    date: "2026-11-24",
    title: "PRAGYA voice, free limits and a longer Strategy Tester history",
    items: [
      "PRAGYA voice: tap to talk, answers in English or Hinglish, can change symbol and timeframe and run Analyze. It never places orders.",
      "Pro Chart Analyze and PRAGYA are free for 30 days from first use (10 Analyze runs a day), then part of the paid plans. The chart and drawing tools stay free.",
      "Strategy Tester: a free account gets one backtest (up to 90 days); paid plans get 30 a day. History goes back up to two years where the data source allows.",
      "Free calculators on the Tools page: position size, pip value, risk-reward and drawdown recovery. No login needed.",
    ],
  },
  {
    date: "2026-11-22",
    title: "The Pro Chart workstation",
    items: [
      "A full-window Pro Chart with a left drawing rail (trendline, ray, Fibonacci, measure, arrow and more), undo and redo, lock and eraser.",
      "Analyze draws structure and builds a trade plan with entry, stop, target and a 0 to 100 score; it says to stand aside when there is no clean setup.",
      "PRAGYA analysis in the side panel, a Strategy Tester drawer under the chart, and a mobile layout with a bottom sheet.",
    ],
  },
  {
    date: "2026-11-16",
    title: "Swing Lab, Market Board and Crypto Flow",
    items: [
      "Swing Lab: weekly, daily and 4-hour trend and key-level map with a position-size planner and a forward scoreboard.",
      "Market Board: a live chart with AT24 indicators, each with an honest scorecard (too few cases, no edge shown, or a measured result), plus a heatmap and correlation shifts.",
      "Crypto Flow: buyer versus seller flow for the top coins, gold and silver perpetuals, with Flow Zones and Telegram alerts.",
      "A Developers page for the read-only MCP server and the public live-results feed.",
      "Edge Analyzer: rule-style checks on your history (paid plans), described as a description, not a pass or fail.",
    ],
  },
  {
    date: "2026-10-18",
    title: "Licences, account moves and a simpler home page",
    items: [
      "A licence key now only runs the product it was bought for.",
      "Buyers can move a licence to a different trading account (2 changes in 30 days); a key still works on one account at a time.",
      "Pricing and FAQ now say plainly what an AI credit is: 1 credit = 1 AI chat message.",
      "A plainer home page: Start Free first, features in two groups, the marketplace right below pricing.",
      "Better search results for marketplace listings (structured data is now only sent when a listing has a real price and release).",
    ],
  },
  {
    date: "2026-10-16",
    title: "AT24 Copilot writes answers as you watch",
    items: [
      "The support Copilot streams its answer on screen as it is written.",
      "Conversations are remembered: open your history and pick up where you left off.",
      "Questions the Copilot already answered no longer open a support ticket.",
    ],
  },
  {
    date: "2026-10-15",
    title: "Live market pages and a wider volatility band around big releases",
    items: [
      "New public Markets hub: /markets and one page for each of 7 instruments, with the typical move range, key levels, drivers, upcoming events, past analyses and related listings.",
      "The stated volatility range now widens in windows that contain US CPI, payrolls or a Fed decision. Our own test showed the plain band was too narrow there. The research behind it is on the Research page.",
      "The Calibration Scoreboard splits ordinary windows from release windows, so you can see where the range is reliable.",
      "Live Sync accepts any broker symbol style (XAUUSD+, #AAPL, BTC/USD and so on).",
      "Support answers are faster and the Copilot understands short follow-up questions.",
    ],
  },
  {
    date: "2026-10-14",
    title: "Daily reports, Calibration Scoreboard and honest SMC wording",
    items: [
      "Daily market reports (Gold, a forex pair, a crypto pair, a weekly review, the economic calendar and a fundamental report) now publish automatically to the blog.",
      "New public Calibration Scoreboard: every volatility range we state is checked afterwards against what price really did.",
      "New Methodology page explains how each number is produced.",
      "Brief 2.0 adds the day's range and key levels to the market brief; Market Alerts can notify you near yesterday's high or low, when volatility is high, or before an important event.",
      "Smart-money-concept structure is now labelled as context, not a predictor, after our backtests found no reliable directional edge.",
      "My Trading Rules: write your own risk rules once and the AI Assistant answers with them in mind.",
      "Fixed document uploads that failed in production.",
    ],
  },
  {
    date: "2026-10-13",
    title: "Macro alignment, richer evidence and a clearer dashboard",
    items: [
      "Macro Alignment now covers Gold, EUR/USD, USD/JPY, Bitcoin and crude oil, each with its own set of drivers.",
      "Market data now comes from MT5 first, with a fallback provider; macro cards use real DXY, Nasdaq, S&P, oil, silver, AUD/JPY and copper readings.",
      "Market Intelligence now uses real macro, cross-asset and news evidence, and a stale reading is treated as unavailable instead of being used.",
      "New Profile page and account menu.",
      "A new dashboard Market snapshot: macro mini cards, the next risk event and your latest automation result.",
      "Resend the verification email from the sign-in page without needing a session.",
    ],
  },
  {
    date: "2026-10-12",
    title: "Automation results reach you; MT4 and MT5 install guides",
    items: [
      "Scheduled automations now complete reliably and deliver their result exactly once, in a readable form you can edit.",
      "Step-by-step MT5 and MT4 install guide with licence setup and troubleshooting.",
      "The MT4 licence download button now shows the right file type (.ex4).",
    ],
  },
  {
    date: "2026-10-10",
    title: "Live Sync portfolio and self-serve product updates",
    items: [
      "Live Sync: all your synced accounts in one table (a portfolio view).",
      "Sellers can upload a new product version and attach a backtest report from My Products.",
      "Installable app and push notifications (add AT24 to your home screen).",
    ],
  },
  {
    date: "2026-10-09",
    title: "Live Results and an MT4 Live Sync EA",
    items: [
      "Live Results: public, Myfxbook-style pages for accounts that opt in, with an export and an optional broker name.",
      "Live Sync now has an Expert Advisor for MetaTrader 4 as well as MetaTrader 5.",
      "Sellers see their earnings and the 10% platform commission, and can request USDT payouts.",
    ],
  },
  {
    date: "2026-10-08",
    title: "Live Sync alerts and following accounts",
    items: [
      "Live Sync raises alerts on your account and shows them in the in-app bell.",
      "Watch a Live Results account and see it update in your dashboard by itself.",
      "Marketplace listings can show the Live Results card of the account behind them.",
    ],
  },
];
