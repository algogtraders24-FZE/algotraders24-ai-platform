// services/support/support-kb-docs.ts
// The platform's SUPPORT knowledge corpus content (scope = "support").
// Moved verbatim out of scripts/seed-support-kb.ts so the seed script and the
// admin "add missing support articles" route (CS2.2) publish the SAME text.
// Server-only data: no imports beyond types.

import type { KnowledgeType, KnowledgeVisibility } from "@/types/knowledge-loop";

export const SEED_MARKER = "seed:cs1-support-kb";

export interface SeedDoc {
  title: string;
  knowledgeType: KnowledgeType;
  visibility: KnowledgeVisibility;
  category: string;
  canonicalQuestion: string;
  body: string;
}

/** The text that is chunked + embedded. Short questions ("refund policy",
 *  "how to contact support") match a passage that names its topic far better,
 *  so the title and the canonical question lead the passage unless the body
 *  already opens with that question. */
export function publishText(doc: SeedDoc): string {
  const q = doc.canonicalQuestion.trim();
  if (doc.body.trim().toLowerCase().startsWith(q.toLowerCase())) return doc.body;
  return `${doc.title}. ${q} ${doc.body}`;
}

export const DOCS: SeedDoc[] = [
  {
    title: "Changing your subscription plan",
    knowledgeType: "faq",
    visibility: "customer",
    category: "billing",
    canonicalQuestion: "How do I upgrade or downgrade my plan?",
    body:
      "You can change your plan yourself from Settings -> Billing. Open the dashboard, go to Settings, then the " +
      "Billing tab, and choose a different tier. An upgrade takes effect immediately and you are charged a " +
      "prorated amount for the rest of the current billing period. A downgrade takes effect at the end of the " +
      "current billing period, so you keep your current plan's limits until then. Your AI credit allowance " +
      "changes to match the new plan on the date the change takes effect.",
  },
  {
    title: "How AI credits work",
    knowledgeType: "faq",
    visibility: "public",
    category: "credits",
    canonicalQuestion: "What are AI credits and how are they consumed?",
    body:
      "Every plan includes a monthly AI credit allowance (Free 500, Pro 10,000, Elite 50,000, Enterprise " +
      "500,000). Credits are consumed by AI features such as the Assistant, Market Intelligence analysis, and " +
      "agent runs. The allowance resets at the start of each billing period and unused credits do not roll " +
      "over. When you reach your limit, AI features are paused until the next reset or until you upgrade. You " +
      "can see current usage on the Billing dashboard.",
  },
  {
    title: "Refund policy",
    knowledgeType: "policy",
    visibility: "public",
    category: "policies",
    canonicalQuestion: "Can I get a refund on my subscription or a marketplace purchase?",
    body:
      "Marketplace products are digital goods delivered as a signed, device-bound license, so all marketplace " +
      "sales are final once your license has been issued, except in these cases: you were charged more than " +
      "once for the same purchase (the duplicate charge is refunded in full); payment succeeded but no license " +
      "was issued to your account because of a technical fault on our side that we could not resolve; or the " +
      "product you received is genuinely and materially different from its listing (for example the wrong " +
      "platform entirely, or an unusable file the seller cannot replace within a reasonable time). We do not " +
      "refund because a strategy did not perform as you expected, because you changed your mind, or because you " +
      "did not read the listing's Trust State, Evidence or Risk Analysis before buying. A refund request must be " +
      "raised within 14 days of purchase with your order or session reference. Platform subscription plans can " +
      "be cancelled at any time: cancelling stops future billing, but the already-paid current billing period is " +
      "not refunded and you keep full access until it ends. Refund requests are reviewed by a human and are not " +
      "automatic. To request one, use the WhatsApp or Telegram links on the Contact page, or email " +
      "billing@algotraders24.ai, with your order reference and the reason. Approved refunds go back to the " +
      "original payment method; timing depends on your card issuer or payment method.",
  },
  {
    title: "Marketplace purchases and licenses",
    knowledgeType: "support",
    visibility: "customer",
    category: "licenses",
    canonicalQuestion: "How do product licenses and activations work after I buy?",
    body:
      "When a marketplace purchase completes, an entitlement and a license are issued to your account. The " +
      "license controls how many devices (activations) you can run the product on, shown as its activation " +
      "policy. You can view your licenses and their status on the Licenses page. A license can be ISSUED, " +
      "ACTIVE, SUSPENDED, EXPIRED or REVOKED. If a license shows SUSPENDED or REVOKED unexpectedly, or you " +
      "need to move an activation to a new device beyond the allowed count, contact support.",
  },
  {
    title: "Supported platforms for AT24 products",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "Which trading platforms do AT24 products run on?",
    body:
      "AT24 marketplace products target MetaTrader 5 (MT5) and MetaTrader 4 (MT4) as Expert Advisors, plus a " +
      "smaller number of TradingView Pine Script strategies and cTrader / NinjaTrader builds. Each listing " +
      "states its supported platforms explicitly on the product page. A product built for one platform does " +
      "not run on another; check the listing's Supported Platforms field before purchasing.",
  },
  {
    title: "Password reset and sign-in problems",
    knowledgeType: "support",
    visibility: "public",
    category: "troubleshooting",
    canonicalQuestion: "I forgot my password or cannot sign in - how do I reset my password?",
    body:
      "Forgot your password or can't log in? Use the 'Forgot password' link on the sign-in page to request a reset email. The email is sent to your " +
      "registered address; check spam if it does not arrive within a few minutes. If you signed up with Google, " +
      "use 'Continue with Google' rather than a password. If your account is locked, the reset email does not " +
      "arrive, or your email address has changed and you cannot receive it, contact support - an agent cannot " +
      "change your password or email for you, but human support can verify your identity and help.",
  },
  {
    title: "Verified resolution: analysis stuck on a symbol",
    knowledgeType: "support",
    visibility: "customer",
    category: "verified-resolutions",
    canonicalQuestion: "Market Intelligence analysis stays 'not available' for a symbol - is this a bug?",
    body:
      "For several instruments the platform will honestly report 'not available' rather than show a number. " +
      "This is expected when the upstream data provider does not cover that symbol on the current data key " +
      "(this affects some metals and less-liquid pairs) or when there is not enough recent data to compute a " +
      "regime. It is not a fault on your account and upgrading your plan does not change it. EURUSD and the " +
      "major supported symbols work; the workspace lists which instruments are fully covered.",
  },
  {
    title: "What AT24 Copilot can and cannot do",
    knowledgeType: "policy",
    visibility: "customer",
    category: "policies",
    canonicalQuestion: "Can AT24 Copilot change my billing or cancel my subscription?",
    body:
      "AT24 Copilot is read-only. It can look up published support articles and the status of your " +
      "own plan, subscription, purchases and licenses, and it cites everything it tells you. It cannot cancel " +
      "or change a subscription, issue a refund, move a license activation, reset a password, or change any " +
      "account setting. When you ask for one of those, or when it has no answer, it hands the request to human " +
      "support. It is not a financial adviser and does not give trading advice.",
  },

  // --- Content-expansion batch (2026-09-16) - owner-reviewed content gap
  // closure. The first 6 are sourced VERBATIM from the live public FAQ
  // (sections/FAQ.tsx) so the support corpus stops missing the platform's
  // own already-published answers; the last 2 (troubleshooting, contact
  // channels) are new, owner-approved wording, grounded only in real,
  // verified facts (the actual /company/contact channels + the real,
  // actively-used support@algotraders24.ai inbox - the other aliases shown
  // to the owner, billing@/contact@/security@/admin@, were deliberately
  // left out of these two entries; they belong in their own more specific
  // context, not a general support/troubleshooting answer).
  {
    title: "What Algotraders24 AI is",
    knowledgeType: "faq",
    visibility: "public",
    category: "product",
    canonicalQuestion: "What is Algotraders24 AI?",
    body:
      "An AI Trading Intelligence Platform. It runs market evidence through a deterministic pipeline - evidence, " +
      "reasoning, risk, and confidence - and explains every conclusion in plain language. It's built for " +
      "decision support, not for handing you a verdict to follow blindly.",
  },
  {
    title: "Is Algotraders24 AI a signal service?",
    knowledgeType: "faq",
    visibility: "public",
    category: "product",
    canonicalQuestion: "Is this a signal service? Do you tell me when to buy or sell?",
    body:
      "Is this a signal service? Do you tell me when to buy or sell? AT24 does not sell guaranteed " +
      "results and never promises profit, so it is not a signal service in that sense. It gives " +
      "evidence-backed analysis: the supporting and opposing evidence, an eight-category risk breakdown " +
      "and a confidence score. In the Pro Chart it also builds trade plans with an entry, stop and " +
      "target, a 0-100 confluence score and a measured record of how past plans resolved, or tells you to " +
      "stand aside when there is no clean setup. Plans are educational descriptions with measured " +
      "history, not financial advice; you choose and place any trade yourself.",
  },
  {
    title: "How the platform's analysis pipeline works",
    knowledgeType: "faq",
    visibility: "public",
    category: "product",
    canonicalQuestion: "How does the platform work?",
    body:
      "Every analysis runs the same services in the same order: market data is ingested, evidence is fused and " +
      "ranked, reasoning classifies each item as supporting, opposing, or unresolved, risk is assessed across " +
      "eight categories, confidence is scored, and the result is composed into a plain-language explanation. " +
      "Because it's deterministic, the same evidence always produces the same analysis.",
  },
  {
    title: "Markets and platforms covered",
    knowledgeType: "faq",
    visibility: "public",
    category: "product",
    canonicalQuestion: "Which markets are supported?",
    body:
      "Across its tools and products, the platform covers forex, crypto, and Indian markets, with integrations " +
      "for MetaTrader 5, TradingView, cTrader, NinjaTrader, and major crypto exchanges. Live analysis coverage " +
      "depends on the connected market-data provider and continues to expand.",
  },
  {
    title: "Free plan and pricing tiers",
    knowledgeType: "faq",
    visibility: "public",
    category: "billing",
    canonicalQuestion: "Is there a free plan, and can I upgrade later?",
    body:
      "Yes. The Free plan is $0 and includes core tools - 500 AI credits a month, an AI agent, and automations - " +
      "so you can try the platform before deciding to upgrade. You can move between Free, Pro, Elite, and " +
      "Enterprise from your billing dashboard at any time; your plan simply sets your limits, and upgrading " +
      "raises them right away.",
  },
  {
    title: "How data and payments are handled",
    knowledgeType: "faq",
    visibility: "public",
    category: "policies",
    canonicalQuestion: "Which payment methods do you accept, and how are my data and payment details handled?",
    body:
      "You sign in through an authenticated account, and payments are processed entirely by established " +
      "providers - Stripe for cards and NOWPayments for crypto - so sensitive payment details are handled by " +
      "them, not stored by us.",
  },
  {
    title: "Something isn't working - general troubleshooting",
    knowledgeType: "support",
    visibility: "public",
    category: "troubleshooting",
    canonicalQuestion: "Something on the platform isn't working - what should I do?",
    body:
      "If something on the platform doesn't seem to be working - a page won't load, a feature seems stuck, or " +
      "you see an unexpected error - start with the basics: refresh the page, check your internet connection, " +
      "and try signing out and signing back in. Clearing your browser cache or trying a different browser can " +
      "also help if something looks broken or out of date. This assistant is read-only and cannot diagnose or " +
      "fix a technical problem itself. If refreshing doesn't help, describe what you were doing and what " +
      "happened (including any error message you saw) and reach human support by email at " +
      "support@algotraders24.ai, through the Contact page (WhatsApp or Telegram), or the 'Talk to a human' " +
      "option in this chat - a person can look into the specific issue.",
  },
  {
    title: "How to reach human support",
    knowledgeType: "faq",
    visibility: "public",
    category: "contact",
    canonicalQuestion: "How do I contact human support or talk to a real person?",
    body:
      "You can reach human support three ways: email support@algotraders24.ai, the Contact page " +
      "(algotraders24.ai/company/contact), which links to WhatsApp and Telegram, or the 'Talk to a human' link " +
      "in this chat, which is always available if you'd rather skip straight to a person. This assistant also " +
      "hands off automatically when it doesn't have a confident, evidence-backed answer to your question, so " +
      "you don't need to ask for a human every time something is outside what it can help with.",
  },

  // --- Product-coverage batch (2026-10-14) - owner-approved. Every claim
  // below is sourced from shipped code/config (plan-limits.ts, the in-app
  // Edge Analyzer guide, lib/marketplace/earnings.ts), not from marketing.
  // Deliberately omitted: anything whose rollout state is not verifiable
  // from the repo (seller-wizard availability, saved-analysis storage).
  {
    title: "Live Sync - connect your MetaTrader account",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What is Live Sync and how do I connect my MetaTrader account?",
    body:
      "Live Sync connects a MetaTrader 5 or MetaTrader 4 account to your AT24 dashboard through a small " +
      "read-only Expert Advisor that you attach to a chart. It sends your closed deals and account snapshots to " +
      "AT24 so you can see the account's live status and run the Edge analysis on your own synced history. It " +
      "is read-only: it cannot place, modify or close trades. Open the Live Sync page in your dashboard, create " +
      "a device token (you must accept the consent box first), download the Expert Advisor for your platform, " +
      "and paste the token into its settings. The token is shown once when you create it, so copy it right " +
      "away; you can revoke a token at any time and the connection stops. On MetaTrader 4, set the terminal's " +
      "Account History to 'All History' before attaching, or older trades will not be sent. Results shown " +
      "are reported by your own terminal and are not independently verified by a broker. If it does not show " +
      "as connected, check that WebRequest is allowed for https://www.algotraders24.ai under Tools, Options, " +
      "Expert Advisors, attach the Expert Advisor to only one chart, and allow algo trading; contact support " +
      "if it still does not connect. You can sync up to 5 accounts and see them together under My portfolio " +
      "(totals, a growth chart and period results). On MetaTrader 4 each partial close counts as its own trade.",
  },
  {
    title: "Trader Edge Analyzer - analyse your MT5 trade history",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What is the Edge Analyzer and what file do I upload?",
    body:
      "The Edge Analyzer reads a MetaTrader 5 Trade History Report and returns a deterministic analysis of how " +
      "you trade: a verdict on whether your results show a statistically detectable edge, key figures checked " +
      "against the terminal's own results, breakdowns of where you win and lose, and a risk simulation. To use " +
      "it, in MetaTrader 5 open the History tab, right-click, choose Report, then HTML, save the file, and " +
      "upload it on the Edge Analyzer page. It must be the English MT5 HTML report - not CSV, PDF or a " +
      "screenshot. Only the English report from a hedging account has been verified; netting accounts, MT4 and " +
      "other platforms are not supported yet. Your file is analysed in memory; account number, name and broker " +
      "details are never read. Free accounts get the summary, the terminal-match check and three breakdowns " +
      "(strategy tag, symbol, weekday). Paid plans unlock the full analysis and a PDF export created in your " +
      "browser. The analysis is informational only and is not investment advice. If the upload says the report " +
      "layout is not recognised, re-export it with the terminal set to English. Paid plans also get rule-style " +
      "checks (how concentrated your profit is in a few days, trades without a stop loss, overlap and " +
      "hedging, very short holding times): a description of your history, not a pass or fail and not any " +
      "firm's official check.",
  },
  {
    title: "Quant Pro - build, backtest and optimise strategies",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What is Quant Pro and which plans include it?",
    body:
      "Quant Pro is AT24's strategy testing suite. In Quant Chat you describe a trading idea in plain language " +
      "and it is compiled into a structured strategy you can preview on a chart and run through a real " +
      "backtest. The Algo Testing tools add run history, a strategy library, parameter optimisation and " +
      "walk-forward testing. Quant Pro is included with every paid plan (Pro, Elite and Enterprise); the Free " +
      "plan does not include it. Backtest results describe how a strategy would have behaved on historical " +
      "data; they are not a prediction and not a guarantee of future performance, and nothing in Quant Pro is " +
      "trading advice.",
  },
  {
    title: "Selling your own product on the AT24 marketplace",
    knowledgeType: "faq",
    visibility: "public",
    category: "marketplace",
    canonicalQuestion: "Can I sell my own Expert Advisor or strategy on AT24, and how does listing work?",
    body:
      "Where self-serve selling is enabled for your account, you list a product from the Sell page without an " +
      "admin approval step: upload the product file, add a name, price and images, and optionally attach a " +
      "backtest report and a connected live account for proof. A self-serve listing is labelled 'Not checked' " +
      "until evidence exists. If you attach a report it is checked automatically and shown as 'Checked from the " +
      "seller's report', which is deliberately weaker than AT24's own Validated trust state, and a seller can " +
      "never self-assign Validated. Buyers receive a signed, device-bound license for each purchase. Selling " +
      "is being rolled out in stages, so if you do not see the Sell option on your account, contact support " +
      "to ask about access.",
  },
  {
    title: "Seller earnings, commission and payouts",
    knowledgeType: "policy",
    visibility: "public",
    category: "marketplace",
    canonicalQuestion: "How much commission does AT24 take and how do seller payouts work?",
    body:
      "On a seller's marketplace sale AT24 keeps a 10% platform commission, and an estimated payment-gateway " +
      "fee (0.5% of the sale price by default) is also deducted; the seller receives the rest. Each sale's " +
      "earnings are held for 7 days before they become available. Available earnings can be paid out in USDT on " +
      "request, on the TRC20, ERC20 or BEP20 network, with a minimum payout of 50 USD. You can see holding, " +
      "available, requested and paid amounts on the Earnings page of your dashboard. If a sale is refunded, " +
      "its earning stops being owed to the seller, unless it was already paid out. Payout requests are " +
      "reviewed and marked paid or rejected by a human on the AT24 team.",
  },

  // --- New-features batch (2026-10-14) - same sourcing rule as above.
  // Deliberately NOT covered (rollout state or terms not verifiable from the
  // repo, or still awaiting legal review): the Algo Contracts / rewards
  // program, the member Wallet and referral commissions, seller identity
  // verification, and KYC requirements.
  // Public on purpose: it only explains the generic steps (no account data), and a logged-out visitor asking
  // where a license key goes otherwise got an unrelated Live Sync / marketplace answer.
  {
    title: "Using your product license key in an Expert Advisor",
    knowledgeType: "support",
    visibility: "public",
    category: "licenses",
    canonicalQuestion: "Where do I find my license key and how do I enter it in the Expert Advisor?",
    body:
      "After a marketplace purchase you get one license key string that looks like AT24-<license id>.<key>. " +
      "It is shown on your purchase page (use the reveal option there); copy the whole string. Paste it into " +
      "the Expert Advisor's license key input (InpLicenseKey) on MetaTrader 5 or MetaTrader 4. The Expert " +
      "Advisor checks it against AT24 and by default binds the license to the trading account number and " +
      "server it first runs on, with one account slot. Running the same license on a second account is " +
      "refused with an account-limit message. If your broker or VPS changed, use the Change trading account " +
      "option for that license: you can change the account 2 times in any 30 days and the next account that " +
      "runs the Expert Advisor takes the slot; contact support if you need it sooner. A key only runs the " +
      "product it was bought for. Some older " +
      "products use four separate license values instead of the single key; the product's setup guide says " +
      "which one applies. If the Expert Advisor reports an invalid license, check that you copied the full " +
      "string with no spaces, that WebRequest is allowed for https://www.algotraders24.ai in the terminal's " +
      "Expert Advisor options, and that the license shows as ACTIVE on your Licenses page.",
  },
  {
    title: "Two-factor authentication and verification emails",
    knowledgeType: "support",
    visibility: "public",
    category: "troubleshooting",
    canonicalQuestion: "How do I turn on two-factor authentication, or get a new verification email?",
    body:
      "You can protect your account with two-factor authentication from the Settings page: choose to set it " +
      "up, scan the QR code with an authenticator app (or type in the key shown if you cannot scan), then enter " +
      "the 6-digit code the app shows. From then on, signing in asks for a code from your authenticator app. " +
      "You can turn it off again in Settings; if you are locked out of your authenticator app, contact human " +
      "support - an assistant cannot disable it for you. If the setup page says two-factor authentication is " +
      "not available yet, it has not been switched on for the platform. If your verification email never " +
      "arrived, use the resend option on the login page (no sign-in needed) and check your spam folder.",
  },
  {
    title: "Reporting a marketplace listing",
    knowledgeType: "policy",
    visibility: "customer",
    category: "marketplace",
    canonicalQuestion: "How do I report a listing that is fake, broken or not as described?",
    body:
      "Only a buyer who has paid for a listing can report it, and each buyer can report a listing once. Choose " +
      "a reason - it contains malware or does something harmful, the results or claims are fake or misleading, " +
      "it is not what the listing describes, it does not work at all, it copies someone else's product, or " +
      "something else - and describe the problem in at least 10 characters. When three different buyers have " +
      "an open report on the same listing it is suspended automatically. A report " +
      "is not a refund request: for a refund, follow the refund policy and contact human support within 14 " +
      "days of purchase.",
  },
  {
    title: "Live Results - public live account pages",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What is Live Results and how reliable are the numbers?",
    body:
      "Live Results shows the real-time results of trading accounts as reported by the account owners' own " +
      "MetaTrader terminals through Live Sync. You can browse the directory, compare accounts, and watch a " +
      "page so it updates in your dashboard by itself, which lets you see how an Expert Advisor behaves on a " +
      "live feed before choosing one. Some pages are linked from marketplace listings. The numbers are " +
      "reported by the terminal and are not independently verified by a broker, so treat them as evidence to " +
      "weigh, not a guarantee. Account owners control what is public: a broker name is shown only if the " +
      "owner opts in, and an owner can hide the account. Past results do not guarantee future results.",
  },
  {
    title: "Alerts, Telegram and installing AT24 as an app",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "How do I get alerts on my phone, in Telegram, or install AT24 as an app?",
    body:
      "AT24 can send alerts in three ways. The in-app bell shows alerts such as Live Sync account alerts. The " +
      "Alerts page lets you set market alerts - for example when a market is near yesterday's high or low, " +
      "when volatility is high, or when an important economic event is coming up - and each alert is sent " +
      "once when it triggers, then waits before it can fire again, to the bell, Telegram and push where you " +
      "have enabled them. You " +
      "can link your own Telegram chat to receive personal alerts from the AT24 bot: use the link option, open " +
      "the bot and press Start, then send /status to check or /stop to turn it off. You can also install AT24 " +
      "as an app: in your browser menu choose Install or Add to Home Screen (on iPhone or iPad open the site " +
      "in Safari first), and allow notifications when asked so alerts can arrive as push notifications. If " +
      "notifications are blocked, allow them for this site in your browser settings. Alerts are informational " +
      "and are not trading advice.",
  },
  {
    title: "Market Intelligence, Signals and the Trading Copilot",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What do Market Intelligence, AI Signals and the Trading Copilot show, and are they trade signals?",
    body:
      "Market Intelligence runs an evidence-backed analysis of a market using live data: technical evidence, " +
      "macro and cross-asset drivers, the economic calendar, news and market structure, passed through a " +
      "deterministic reasoning, risk and confidence pipeline. The AI Signals page summarises the real market " +
      "regime, macro alignment and data quality for the core markets. The Trading Copilot lets you pick a " +
      "market and get an indicator-based analysis in a brief format. Market Intelligence and AI Signals describe " +
      "regime, evidence and risk rather than a trade call; trade plans with entry, stop and target live in the " +
      "Pro Chart. When data for a market is missing they say 'not available' rather than " +
      "invent a number. Smart-money-concept structure shown in these tools is descriptive context, not a " +
      "predictor of direction. Everything is informational and is not financial advice.",
  },
  {
    title: "My Trading Rules and the Knowledge page",
    knowledgeType: "product",
    visibility: "customer",
    category: "products",
    canonicalQuestion: "Can I give the AI Assistant my own trading rules or documents?",
    body:
      "On the Knowledge page, My Trading Rules is a short guided form where you write down your own rules - " +
      "maximum risk per trade, maximum daily loss, maximum drawdown, the instruments and sessions you trade, " +
      "when you will not trade, and optionally your prop firm's own rules. It is saved as one document in your " +
      "Knowledge Base, and saving again replaces the previous one. The AI Assistant then answers with those " +
      "rules in mind and can cite them; it only restates what you typed and never adds to or changes your " +
      "rules. You can also upload your own documents as text, Markdown or Word (DOCX) files; if a PDF cannot " +
      "be read you will be asked to upload it as DOCX, text or Markdown instead. Your rules and documents " +
      "belong to your account and you can delete them at any time. Answers are informational, not financial " +
      "advice.",
  },

  // --- Program batch (2026-10-14) - owner-requested. Mirrors the in-app copy
  // of the Algo Contracts, Wallet and Referral screens. DELIBERATELY contains
  // no prices, rebate amounts, commission rates or return figures: those are
  // fixed per member in their own contract / shown on the page, may change, and
  // are still under legal review, so the assistant must point to them and never
  // quote or promise them. All `customer` visibility (logged-in only).
  {
    title: "Algo Contracts - how they work",
    knowledgeType: "faq",
    visibility: "customer",
    category: "programs",
    canonicalQuestion: "What are Algo Contracts and how does the rebate work?",
    body:
      "Algo Contracts are AI algo products offered to Pro members. A contract gives you the Expert Advisor, a " +
      "signed license and your contract PDF right after payment, plus a fixed rebate on the price you paid, " +
      "credited in instalments every 3 months as set out in your contract. The price, the rebate and the net " +
      "price are fixed in your own contract and shown on the Algo Contracts page; the assistant cannot quote, " +
      "change or waive them. The rebate is a fixed part of the price you paid: it does not depend on trading " +
      "results, on AT24 revenue or on any other customer. To buy one you need an active paid Pro plan (a plan " +
      "granted without a payment does not qualify) and a completed identity check; slots are limited each " +
      "month, and availability depends on the identity verification service being switched on. If your Pro " +
      "plan or identity check lapses, instalments are paused and kept for you, not removed, and are credited " +
      "once both are back. Credited amounts can be withdrawn from your Wallet after a short hold. The product " +
      "is software: AT24 makes no promise about trading results and trading involves a risk of loss. Sales are " +
      "final once your license is issued, with the exceptions in the refund policy. The step-by-step install " +
      "guide is on the Algo Contracts page.",
  },
  {
    title: "Wallet, USDT address and withdrawals",
    knowledgeType: "faq",
    visibility: "customer",
    category: "programs",
    canonicalQuestion: "How do I save my USDT address and withdraw from my Wallet?",
    body:
      "Your Wallet shows your balance, where each amount came from, your withdrawals and your history. To " +
      "withdraw, first save a USDT withdrawal address and choose its network. Withdrawals are sent to that " +
      "saved address only, so use an address you own on the network you choose: a payment sent to the wrong " +
      "network cannot be recovered. A newly saved or changed address goes through a 24-hour cooling period " +
      "before it can be used, and you are emailed when the address is saved or changed. Every withdrawal " +
      "needs a fresh 6-digit confirmation code, from your authenticator app if you have set one up, or by a " +
      "one-time code emailed to you. Amounts are available to withdraw only after their hold period, and " +
      "rebate that is paused because your Pro plan or identity check is not in good standing is kept for you " +
      "until both are restored. Withdrawals are reviewed and paid or rejected by a human on the AT24 team. " +
      "The assistant cannot make, speed up or cancel a withdrawal.",
  },
  {
    title: "Your referral link and referral commission",
    knowledgeType: "faq",
    visibility: "customer",
    category: "programs",
    canonicalQuestion: "How does the referral link work and when is the commission credited?",
    body:
      "You have one referral link, shown on your Profile page and on the Algo Contracts page. When someone joins through it and " +
      "buys, you earn a referral commission, credited to your Wallet as soon as their payment is confirmed. " +
      "On an Algo Contract the commission is a fixed amount; where universal referral is switched on, you " +
      "also earn a percentage on other products and on Pro payments, including renewals. The amounts and " +
      "which products qualify are shown on the Referral card and may change; the assistant cannot quote them. " +
      "Referral earnings are withdrawn the same way as any other Wallet balance, with the same address, hold " +
      "and confirmation-code rules.",
  },
  {
    title: "Identity verification (KYC)",
    knowledgeType: "faq",
    visibility: "customer",
    category: "programs",
    canonicalQuestion: "Why do I need identity verification and how does it work?",
    body:
      "Some features require a one-time identity check: an ID and selfie check done by an external verification " +
      "service. AT24 never stores your identity document. It is required to buy an Algo Contract and to " +
      "receive its rebate instalments; if it is not in good standing, instalments are paused and kept for you " +
      "and credited once it is restored. It may also be requested for paid plans or for sellers, depending on " +
      "what is switched on for the platform; sellers who list products must at least have a confirmed email. " +
      "The check usually takes a few minutes. If the verification service is not available yet, features that " +
      "depend on it open once it is switched on. If your check fails or you cannot complete it, contact human " +
      "support - an assistant cannot verify, override or reset it.",
  },

  // --- Platform refresh (2026-12-02): features shipped since the last refresh. Facts verified in code
  // (chart-quota.ts limits, Execute EA defaults, moveAccount policy); rollout of the Execute EA is hedged.
  {
    title: "Pro Chart - AI annotations and trade plans",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What is the Pro Chart and how do the trade plans work?",
    body:
      "The Pro Chart (Algo Testing Pro, then Pro Chart in the sidebar) is a full-window chart " +
      "workstation. Press Analyze and it marks structure on the chart (order blocks, fair value gaps, " +
      "liquidity sweeps, key levels) and builds a trade plan card: entry, stop, target, a 2 to 1 " +
      "reward-to-risk and a 0 to 100 score. The score is the share of 6 confluence checks that agree, and " +
      "a plan needs at least 3; it is not a probability. When there is no clean setup the card says to " +
      "stand aside and tells you why. A Live record chip shows how real past plans resolved once at least " +
      "30 have resolved, and says it is still collecting before that. Every plan is saved under My " +
      "signals (Strategies tab) and followed to target, stop or expiry, before spread and commission. A " +
      "plan describes a setup with measured history; it is not a promise or financial advice, and you " +
      "place any trade yourself.",
  },
  {
    title: "Pro Chart tools - drawing, indicators, Strategy Tester, mobile",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What drawing tools and indicators does the Pro Chart have, and does it work on a phone?",
    body:
      "Drawing tools: trendline, ray, extended line, horizontal line and ray, vertical and cross line, " +
      "Fibonacci retracement, measure, arrow and rectangle, with magnet, colour, width, undo and redo, " +
      "lock and eraser. The Indicators dropdown has the standard overlays and panels (EMA, SMA, " +
      "Bollinger, RSI, MACD, ATR, Stochastic, ADX, Ichimoku and more) plus a demo set of AT24 indicators " +
      "(Regime Pulse, Zone Pro, Divergence Pro, Setup Pro, Round Levels, Expected Range, NY Opening " +
      "Range) shown as context tools without trade plans or scorecards. Open Strategy Tester in the " +
      "Strategies tab opens a backtest drawer under the chart. On a phone the side panel becomes a bottom " +
      "sheet opened by the Plan and Chat button. The chart, indicators and drawing tools stay free after " +
      "the free trial.",
  },
  {
    title: "PRAGYA - the Pro Chart AI assistant and voice",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What is PRAGYA and can I talk to it?",
    body:
      "PRAGYA is the Pro Chart's AI assistant (the Chat and PRAGYA tabs). Analyze asks PRAGYA for a " +
      "plain-language reading of the chart, and you can ask questions in chat. It may only use measured " +
      "numbers from the chart: an answer containing a number that is not in the facts, or any promise or " +
      "win-rate claim, is rejected. Voice: tap to talk, choose English or Hindi, and it can change the " +
      "symbol and timeframe and run Analyze; if you speak Hindi the reply is in Hinglish. The Hey PRAGYA " +
      "hands-free option is off until you tick it. Speech recognition and playback run in your browser " +
      "and AT24 stores no audio. PRAGYA cannot place or change orders by voice or chat: an order is only " +
      "sent from the Trade tab after you review and confirm it yourself.",
  },
  {
    title: "Free trial and daily limits - Pro Chart, PRAGYA and the Strategy Tester",
    knowledgeType: "faq",
    visibility: "public",
    category: "billing",
    canonicalQuestion: "How many free analyses and backtests do I get, and what needs a paid plan?",
    body:
      "Pro Chart Analyze and PRAGYA are free for 30 days from your first use, with up to 10 Analyze runs " +
      "and 20 PRAGYA answers per day. After that they are part of the paid plans (Pro, Elite and " +
      "Enterprise), which allow 60 Analyze runs and 120 PRAGYA answers per day. Each Analyze uses one of " +
      "each. Daily counts reset at 00:00 UTC. The chart, indicators and drawing tools stay free. Strategy " +
      "Tester: free accounts get one completed backtest in total, up to 90 days; paid plans get 30 " +
      "backtests per day, and building a strategy from plain language with AI is paid. History goes back " +
      "up to two years for hourly and slower timeframes (shorter for fast timeframes) when the Exness " +
      "data source is available. When you hit a limit the app says which one.",
  },
  {
    title: "AT24 Execute EA - send confirmed orders to your own MetaTrader",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "How do I place a Pro Chart order in my own MT5 or MT4?",
    body:
      "The AT24 Execute EA places an order planned in the Pro Chart in your own MT5 or MT4 terminal. " +
      "Nothing is sent automatically: in the Trade tab you click Review order, then Confirm and send. " +
      "Setup is on the Live Sync page (Execute EA card): tick the consent box and create a token (shown " +
      "once, up to 5 devices), put the EA in the Experts folder, allow WebRequest for " +
      "https://www.algotraders24.ai, attach it to ONE chart, paste the token and enable Algo Trading; the " +
      "Trade tab then shows EA connected. Safety defaults: demo accounts only unless you allow live " +
      "accounts in the EA inputs, maximum lot 0.10, 5 open positions, a 5 percent daily loss limit, a " +
      "stop loss is required, and market orders expire after 30 seconds. The EA never sends your account " +
      "number, name, server or password. If the Trade tab says Execute EA coming soon, it is not enabled " +
      "for your account yet.",
  },
  {
    title: "Swing Lab, Market Board and Crypto Flow",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What are Swing Lab, Market Board and Crypto Flow?",
    body:
      "Three market-context pages under Intelligence. Swing Lab maps weekly, daily and 4-hour trend and " +
      "key levels for forex pairs, gold, silver, copper, oil and major indices, with a position-size " +
      "planner and a forward scoreboard; it is descriptive, not a signal. Market Board is a live chart " +
      "with AT24 indicators (Zone Pro, Divergence Pro, Absorption Map, Setup Pro and more), each with a " +
      "scorecard that says Too few cases, No edge shown or a measured result, plus a heatmap and a " +
      "correlation-shift table. Crypto Flow shows real buyer versus seller (taker) flow for the top coins " +
      "plus gold and silver perpetuals; its Flow Zones show where buyers and sellers traded over 4 hours, " +
      "24 hours or 7 days, and the forward scoreboard says collecting until there are enough cases. " +
      "Crypto Flow alerts go to your linked Telegram for up to 6 instruments. All of it is market " +
      "context, not signals or financial advice.",
  },
  {
    title: "AT24 Arena - the AI paper-trading experiment",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What is the AT24 Arena?",
    body:
      "The AT24 Arena is a paper-trading experiment on crypto. Several AI agents, a simple rules strategy " +
      "and a coin flip each start with 10,000 virtual USDT and trade 30 Binance spot coins every hour, so " +
      "you can watch how they compare. No real money is involved and it is not a set of trading signals. " +
      "With fewer than about 100 trades per account the results prove nothing, and the page says so.",
  },
  {
    title: "Developers, MCP and solutions pages",
    knowledgeType: "faq",
    visibility: "public",
    category: "products",
    canonicalQuestion: "Is there an API or MCP for AI apps, and pages for brokers or prop firms?",
    body:
      "Are there an API or MCP for AI apps, and pages for brokers or prop firms? The Developers page " +
      "documents the read-only AT24 MCP server (https://www.algotraders24.ai/api/mcp) for AI apps such as " +
      "Claude Desktop or Cursor: create a token under AI Tools (MCP) in your dashboard (tokens last 90 " +
      "days, up to 5 active). Its tools cover market snapshots, news, the economic calendar, risk " +
      "calculation and live results; the backtest and edge-analysis tools are for paid plans. It cannot " +
      "place orders or access your account. There is also a public JSON feed of live results. The " +
      "Solutions pages describe AT24 for retail traders, professional traders, prop firms and, on a pilot " +
      "basis, brokers and platforms and hedge funds and allocators.",
  },
  {
    title: "Free trading calculators",
    knowledgeType: "faq",
    visibility: "public",
    category: "products",
    canonicalQuestion: "Are there free calculators for position size, pip value, risk-reward and drawdown?",
    body:
      "Are there free calculators? Yes. The Tools page has free calculators that need no login: a " +
      "position size calculator, a pip value calculator, a risk-reward calculator and a drawdown recovery " +
      "calculator. They are for working out your own numbers and are not financial advice.",
  },
  {
    title: "Daily reports, market pages and methodology",
    knowledgeType: "faq",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What reports does AT24 publish and how are they made?",
    body:
      "AT24 publishes automated market reports on the Blog: daily analysis for the main instruments, a " +
      "fundamental analysis twice a week, a calendar preview on Mondays and a weekly review on Sundays " +
      "(weekends are crypto only). The Markets pages (gold, silver, EUR/USD, GBP/USD, USD/JPY, Bitcoin, " +
      "Ethereum) show the expected range, yesterday's high and low, macro drivers, upcoming releases and " +
      "the latest analyses. The Methodology page explains how the numbers are made: live data, a " +
      "deterministic evidence pipeline, risk reported as the worst category, and AI that restates the " +
      "evidence instead of deciding. They are produced by an automated system, not a named human analyst, " +
      "and are not financial advice.",
  },
  {
    title: "AT24 indicators and utilities on the marketplace",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What indicators and utility tools does AT24 sell and how do I install them?",
    body:
      "Besides Expert Advisors the marketplace sells AT24 indicators and utility tools for MetaTrader 5, " +
      "MetaTrader 4 and TradingView, for example Zone Pro, Divergence Pro, Setup Pro, Regime AI, Strategy " +
      "Fit, Position Scanner, Trade Planner, Trade Autopsy, Edge Truth Test, History Doctor, Forward " +
      "Ledger, Basket Closer and Prop Guardian. Each listing page states its platform, price and what it " +
      "measures; a product built for one platform does not run on another. MetaTrader products use a " +
      "license key (AT24-...) pasted into the license input, with WebRequest allowed for " +
      "https://www.algotraders24.ai. The scorecards inside the indicators describe past measured cases " +
      "and are not predictions. Listings carry a trust label: Validated by AT24, Checked from the " +
      "seller's report, Not checked or Demo-Tested.",
  },
  // ── CS2.2 (2026-12-04): gaps found by testing the live support chat ──────
  {
    title: "MT5 trade error codes - 10018 market closed, 10027 AutoTrading disabled and others",
    knowledgeType: "support",
    visibility: "public",
    category: "troubleshooting",
    canonicalQuestion: "What does MT5 error 10018, 4756 or another MT5 trade error code mean and how do I fix it?",
    body:
      "What does MT5 error 10018 mean? 10018 is TRADE_RETCODE_MARKET_CLOSED: the broker's market for that " +
      "symbol was closed when the order was sent, for example at the weekend, on a holiday or during the " +
      "daily break. Nothing is wrong with the EA or your license; the order will work when the market " +
      "reopens. Check the symbol's trading sessions in MT5 (Market Watch, right-click the symbol, " +
      "Specification). Other common MT5 trade error codes: 10004 requote (the price moved, try again); " +
      "10006 request rejected by the broker; 10013 invalid request; 10014 invalid volume (the lot size is " +
      "below the broker's minimum, above its maximum or not a multiple of its lot step); 10015 invalid price; " +
      "10016 invalid stops (stop loss or take profit is too close to the price for this broker); 10017 trading " +
      "is disabled for this account or symbol; 10019 not enough money (free margin) for this lot size; 10021 no " +
      "quotes to process the request; 10027 AutoTrading is disabled in the terminal (turn on the Algo Trading " +
      "button in the MT5 toolbar and allow algo trading in the EA's settings); 10030 invalid order filling " +
      "type for this broker. Error 4756 (ERR_TRADE_SEND_FAILED) means the trade request could not be sent; " +
      "the Journal usually shows the server code behind it (one of the codes above). The code is shown in the MT5 Journal and Experts tabs. If an AT24 product keeps " +
      "failing with the same code while the market is open, contact human support with a screenshot of the " +
      "Experts tab.",
  },
  {
    title: "Gold (XAUUSD) spread - what it costs and why it changes",
    knowledgeType: "faq",
    visibility: "public",
    category: "faq",
    canonicalQuestion: "What is the spread on XAUUSD (gold) and why does it change?",
    body:
      "What is the XAUUSD spread? The spread is set by your broker, not by Algotraders24, so it depends on " +
      "your broker, your account type and the time of day. It is usually tighter in the busy London and New " +
      "York sessions and wider around the daily rollover, at the weekly open and around major news. To see " +
      "your live spread in MT5, open Market Watch, right-click, choose Columns and turn on Spread. MT5 shows " +
      "the gold spread in points; on a gold price with 2 decimals one point is 0.01, so a spread of 20 points " +
      "is 0.20 USD, which costs about 20 USD per 1.00 lot (1 lot = 100 ounces). Results and signals shown on " +
      "AT24 are measured before spread and commission, so a wide spread lowers real results. The free pip " +
      "value calculator on the Tools page works out gold costs for your lot size.",
  },
  {
    title: "Lot size for EURUSD and gold - how to work it out",
    knowledgeType: "faq",
    visibility: "public",
    category: "faq",
    canonicalQuestion: "What lot size should I use for EURUSD or XAUUSD?",
    body:
      "What lot size should I use for EURUSD? There is no single right lot size: it depends on your account " +
      "balance, how much you are willing to risk on one trade and how far away your stop loss is. AT24 does " +
      "not give personal lot size advice. The usual method: decide the amount you will risk (many traders " +
      "use a small percentage of the balance), then divide it by the stop loss distance times the pip value. " +
      "On EURUSD 1.00 standard lot is 100,000 units and one pip (0.0001) is worth about 10 USD per lot, so " +
      "0.10 lot is about 1 USD per pip. On gold (XAUUSD) 1 lot is 100 ounces, so a 1.00 USD move in price is " +
      "100 USD per lot. Example: risking 50 USD with a 25 pip stop on EURUSD is 50 / (25 x 10) = 0.20 lot. " +
      "The free position size calculator on the Tools page does this for EURUSD, gold and other pairs. Your " +
      "broker also sets a minimum lot, maximum lot and lot step; an order outside them fails with MT5 error " +
      "10014 (invalid volume). Not financial advice.",
  },
  {
    title: "Invoices, receipts and billing history",
    knowledgeType: "faq",
    visibility: "public",
    category: "billing",
    canonicalQuestion: "Where can I see my invoices or get a receipt?",
    body:
      "Where can I see my invoices? Sign in, open the dashboard, go to Settings and then Billing. The billing " +
      "history table lists each invoice with its number, date, plan, amount and status. Downloading a receipt " +
      "file from that table is not available yet. Marketplace product purchases are listed separately on the " +
      "Purchases page. If you need a copy of a receipt or invoice for your records, email " +
      "support@algotraders24.ai or use 'Talk to a human' in this chat and a person will send it.",
  },
  {
    title: "Passed overfit check badge (Deflated Sharpe Ratio) on marketplace listings",
    knowledgeType: "product",
    visibility: "public",
    category: "products",
    canonicalQuestion: "What does the 'Passed overfit check' (DSR) badge on a marketplace listing mean?",
    body:
      "What is the DSR or 'Passed overfit check' badge? Sellers usually try many settings and publish the best " +
      "one, which can make a backtest look better than the strategy really is (overfitting). When a seller " +
      "attaches an MT5 Strategy Tester report, AT24 computes the Deflated Sharpe Ratio (DSR) from the trades " +
      "in that report, assuming 1,000 settings were tried. The badge is shown only when the DSR is at least " +
      "0.95 and the report has at least 100 trades, meaning the result is unlikely to be just the lucky best " +
      "of many random tries. The listing's report card shows the exact numbers. The badge is a check of the " +
      "seller's own report: it does not prove the test used real market data, it is not the independent " +
      "Trust State, and past results do not predict future results.",
  },
  {
    title: "Plans compared - Free, Pro, Elite and Enterprise",
    knowledgeType: "faq",
    visibility: "public",
    category: "billing",
    canonicalQuestion: "What is the difference between the Free, Pro, Elite and Enterprise plans?",
    body:
      "What is the difference between Pro and Elite? Free is 0 USD: 500 AI credits a month, 1 AI agent, 2 " +
      "automations, 10 knowledge documents. Pro is 20 USD a month (192 USD a year): 10,000 AI credits, 5 " +
      "agents, 25 automations, 200 knowledge documents, API access, Quant Pro, up to 3 team members. Elite " +
      "is 50 USD a month (480 USD a year): 50,000 AI credits, 20 agents, 100 automations, 1,000 knowledge " +
      "documents, API access, Quant Pro, priority support, custom branding, up to 10 team members. " +
      "Enterprise is 200 USD a month (1,920 USD a year): 500,000 AI credits, 100 agents, 1,000 automations, " +
      "priority support, custom branding, up to 100 team members. You can change plan any time from " +
      "Settings, Billing. The Pricing page always shows the current prices. Marketplace products such as " +
      "EAs are bought separately and are not included in a plan.",
  },
  {
    title: "Is my money safe? Your trading funds stay with your broker",
    knowledgeType: "faq",
    visibility: "public",
    category: "policies",
    canonicalQuestion: "Is my money safe? Does Algotraders24 hold my trading funds?",
    body:
      "Is my money safe with Algotraders24? Algotraders24 never holds your trading money: your deposit stays " +
      "in your own account at your own broker, and AT24 never places trades for you. Expert Advisors and the " +
      "Execute EA run inside your own MetaTrader, and the Execute EA only sends an order after you click " +
      "Confirm and send; it never sends your account number, server or password. Subscription and product " +
      "payments are processed by Stripe (cards) and NOWPayments (crypto), so card details are not stored by " +
      "AT24. Trading itself is risky and you can lose money; no product or signal guarantees profit. Not " +
      "financial advice.",
  },
  {
    title: "Which broker and how much deposit do I need?",
    knowledgeType: "faq",
    visibility: "public",
    category: "faq",
    canonicalQuestion: "Which broker should I use, and what is the minimum deposit for an EA?",
    body:
      "Which broker should I use and what is the minimum deposit? AT24 does not require or recommend a " +
      "particular broker and does not set a minimum deposit. AT24 MetaTrader products run in your own MT5 " +
      "(or MT4, where the listing says so) account at a broker that allows algorithmic trading. Check the " +
      "listing's Supported Platforms field before buying. How much money you need depends on the lot size " +
      "you trade, your broker's minimum lot and margin, and how much you are willing to lose; trying on a " +
      "demo account first is the safest start. If an order fails with MT5 error 10019, there is not enough " +
      "free margin for that lot size. The free position size calculator on the Tools page helps. Not " +
      "financial advice.",
  },
  {
    title: "Does it work on Mac, phone or VPS?",
    knowledgeType: "faq",
    visibility: "public",
    category: "products",
    canonicalQuestion: "Does Algotraders24 work on Mac, mobile or a VPS?",
    body:
      "Does it work on Mac? The Algotraders24 website and dashboard work in any modern browser on Mac, " +
      "Windows, Linux and phones, and can be installed as an app from the browser. MetaTrader products (EAs " +
      "and indicators) run inside the MetaTrader terminal, so they need MetaTrader on the machine where they " +
      "run. MetaTrader's maker offers MT5 for Mac; many traders run EAs on a Windows VPS so they keep running " +
      "24 hours a day when their own computer is off. An EA does not run in the MetaTrader mobile app.",
  },
];
