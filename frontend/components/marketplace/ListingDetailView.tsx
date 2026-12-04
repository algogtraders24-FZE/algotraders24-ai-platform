// components/marketplace/ListingDetailView.tsx
// Sprint M12 branding follow-on - the actual detail-page rendering,
// extracted out of app/marketplace/[slug]/page.tsx unchanged so the new
// owner-only preview page (app/marketplace/preview/[id]/page.tsx) renders
// the exact same real component a buyer would see, not a recreated
// approximation. Adds hero media rendering (media[0]=icon, media[1]=banner)
// on top of the original JSX, which previously rendered no image at all.
import Link from "next/link";
import Image from "next/image";
import { embedUrlFor } from "@/lib/marketplace/videoUrl";
import Badge from "@/components/ui/Badge";
import { DemoTestedBadge } from "@/components/marketplace/DemoTestedBadge";
import { OverfitBadge } from "@/components/marketplace/OverfitBadge";
import { DEMO_TESTED_HINT, isDemoTestedUtility, trustStateLabel, trustStateTone } from "@/lib/marketplace";
import TrustStateSection from "@/components/marketplace/sections/TrustStateSection";
import EvidenceSection from "@/components/marketplace/sections/EvidenceSection";
import ValidationSection from "@/components/marketplace/sections/ValidationSection";
import RiskSection from "@/components/marketplace/sections/RiskSection";
import HistorySection from "@/components/marketplace/sections/HistorySection";
import VersionSection from "@/components/marketplace/sections/VersionSection";
import PurchaseCTA from "@/components/marketplace/PurchaseCTA";
import AskOnWhatsApp from "@/components/marketplace/AskOnWhatsApp";
import RiskDisclosure from "@/components/marketplace/RiskDisclosure";
import type { MarketplaceListingDetail } from "@/types/marketplace";

export default function ListingDetailView({
  listing,
  backHref = "/marketplace",
  backLabel = "← Back to Marketplace",
  justPurchased = false,
  liveResults,
  overfitPassed = false,
}: {
  listing: MarketplaceListingDetail;
  backHref?: string;
  backLabel?: string;
  justPurchased?: boolean;
  /** Set when a public Live Results page is attached: shows a small link to the card further down the page. */
  liveResults?: { stale: boolean };
  /** The seller's report reconciled and passed the Deflated Sharpe overfit check: links to the report card further down. */
  overfitPassed?: boolean;
}) {
  const icon = listing.media[0];
  const banner = listing.media[1];
  const screenshots = listing.media.slice(2).filter(Boolean);

  return (
    <>
      {/* Hero: seller-authored identity + AT24 trust badge, visually distinct */}
      <section className="pt-32 pb-12 px-6">
        <div className="max-w-7xl mx-auto">
          <Link href={backHref} className="text-sm text-text-3 hover:text-gold">
            {backLabel}
          </Link>

          {justPurchased && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/30 bg-gold/10 px-6 py-4">
              <p className="text-sm font-medium text-text">
                Payment successful — your license for {listing.title} has been issued.
              </p>
              <Link href="/dashboard/purchases" className="shrink-0 rounded-control bg-gold px-4 py-2 text-sm font-semibold text-ink transition hover:brightness-110">
                View your license →
              </Link>
            </div>
          )}

          {banner && (
            <div className="mt-6 overflow-hidden rounded-2xl border border-border">
              {/* eslint-disable-next-line @next/next/no-img-element -- SVG banners upload here; next/image's optimizer doesn't apply to SVG anyway */}
              <img src={banner} alt="" className="w-full h-auto block" />
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {icon && (
              <Image src={icon} alt="" width={56} height={56} className="rounded-xl border border-border" unoptimized />
            )}
            {listing.platformTag && <span className="text-xs font-semibold bg-gold/20 text-gold px-3 py-1 rounded-full">{listing.platformTag}</span>}
            {listing.assetTag && <span className="rounded-control border border-border px-2 py-0.5 text-[10px] font-medium text-text-3">{listing.assetTag}</span>}
            {isDemoTestedUtility(listing) ? (
              <DemoTestedBadge large />
            ) : (
              <Badge tone={trustStateTone(listing.trustState)}>{trustStateLabel(listing.trustState)}</Badge>
            )}
            {overfitPassed && <OverfitBadge large href="#report-check" />}
            {liveResults && (
              <a href="#live-results" className={`rounded-full border px-3 py-1 text-xs font-semibold hover:brightness-125 ${liveResults.stale ? "border-amber-600 text-amber-300" : "border-emerald-600 text-emerald-400"}`}>
                {liveResults.stale ? "Live results" : "● Live results"} ↓
              </a>
            )}
          </div>
          {isDemoTestedUtility(listing) && <p className="text-xs text-text-3 mt-2 max-w-3xl">{DEMO_TESTED_HINT}</p>}
          <h1 className="text-3xl md:text-5xl font-bold mt-4">{listing.title}</h1>
          <p className="text-text-2 mt-3 max-w-3xl whitespace-pre-line break-words">{listing.description}</p>
          <p className="text-xs text-text-3 mt-2">
            Listed by {listing.sellerName ?? "Unknown seller"} {listing.sellerIdentityVerified ? <span className="font-semibold text-emerald-400">· ✓ Identity verified</span> : <span className="text-text-3/60">· seller-provided identity</span>}
          </p>

          {embedUrlFor(listing.videoUrl) && (
            <div className="mt-6 max-w-3xl">
              <h2 className="mb-2 text-sm font-semibold text-text-2">Video walkthrough</h2>
              <div className="aspect-video overflow-hidden rounded-2xl border border-border">
                <iframe
                  src={embedUrlFor(listing.videoUrl) as string}
                  title={`${listing.title} - video walkthrough`}
                  loading="lazy"
                  allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="h-full w-full"
                />
              </div>
            </div>
          )}

          {screenshots.length > 0 && (
            <div className="mt-6 flex gap-3 overflow-x-auto pb-2">
              {screenshots.map((url, i) => (
                // eslint-disable-next-line @next/next/no-img-element -- SVG screenshots upload here too
                <img key={i} src={url} alt="" className="h-40 w-auto flex-shrink-0 rounded-xl border border-border object-cover" />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="px-6 pb-24">
        <div className="max-w-7xl mx-auto grid lg:grid-cols-3 gap-8">
          <div className="min-w-0 lg:col-span-2 space-y-6">
            <TrustStateSection trustInfo={listing.trustInfo} validation={listing.validation} />
            <EvidenceSection evidence={listing.evidence} />
            <ValidationSection validation={listing.validation} />
            <RiskSection risk={listing.risk} />
            <HistorySection history={listing.history} />
            <VersionSection versionId={listing.versionId} tradingSystemId={listing.tradingSystemId} />
          </div>
          <div className="min-w-0 space-y-6">
            <PurchaseCTA listingId={listing.id} pricing={listing.pricing} releaseId={listing.releaseId} />
            <AskOnWhatsApp title={listing.title} />
            <RiskDisclosure />
          </div>
        </div>
      </section>
    </>
  );
}
