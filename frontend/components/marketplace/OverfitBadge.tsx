// components/marketplace/OverfitBadge.tsx
// "Passed overfit check": AT24 computed the Deflated Sharpe Ratio from the seller's own report (see lib/marketplace/overfitCheck.ts).
// Deliberately quieter than the Trust State chip and never placed on the product image: it is a check of the seller's report,
// not the independent Trust State.
import { OVERFIT_BADGE_HINT, OVERFIT_BADGE_LABEL } from "@/lib/marketplace/overfitCheck";

export function OverfitBadge({ large = false, href }: { large?: boolean; href?: string }) {
  const cls = `inline-flex items-center gap-1 rounded-full border border-sky-600 font-semibold text-sky-300 ${large ? "px-3 py-1 text-xs" : "px-2 py-0.5 text-[10px]"}`;
  const body = (
    <>
      <svg viewBox="0 0 16 16" width={large ? 12 : 10} height={large ? 12 : 10} aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      {OVERFIT_BADGE_LABEL}
    </>
  );
  return href ? (
    <a href={href} title={OVERFIT_BADGE_HINT} className={`${cls} hover:brightness-125`}>{body}</a>
  ) : (
    <span title={OVERFIT_BADGE_HINT} className={cls}>{body}</span>
  );
}
