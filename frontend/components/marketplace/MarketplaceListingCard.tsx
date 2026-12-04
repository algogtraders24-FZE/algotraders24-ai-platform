// components/marketplace/MarketplaceListingCard.tsx
// Sprint M8, redesigned M12 branding follow-on ("look at MQL5's product
// section UI" - session direction) - same visual family as
// components/product/ProductCard.tsx, but now logo/poster-first like a
// real marketplace grid needs to be at scale (MQL5's own card: a big
// square product image is the dominant element, name/price/rating are
// small text below it). Kept ONE honest difference on purpose: MQL5 bakes
// marketing claims ("40% OFF", "only N left") directly into the image
// pixels; AT24 never does that - the only thing overlaid on the image is
// the real AT24 Trust State (section 8: always the literal M7 value,
// never a score/star/percentage), which is computed data, not marketing
// copy, and stays visually distinct from the seller-authored image below
// it via a semi-opaque chip rather than being drawn into the artwork.
//
// Poster source is media[0] (the icon/logo), NOT media[1] (the banner) -
// found a real bug shipping this: banner.svg is a wide 1600x500 hero
// graphic with its own embedded title/tagline/stat-tiles text, meant for
// the detail-page top banner. Forcing it into this card's square
// object-cover crop center-cropped it down to a thin unreadable sliver of
// overlapping text. The icon is the one asset AT24 actually guarantees is
// square (media upload API enforces exactly 200x200px), so it's the only
// safe choice for an object-cover square thumbnail regardless of what
// aspect ratio a seller's banner happens to be - and it's the product's
// real logo, which is what a grid card should lead with anyway.
import Link from "next/link";
import Image from "next/image";
import Badge from "@/components/ui/Badge";
import { DemoTestedBadge } from "@/components/marketplace/DemoTestedBadge";
import { OverfitBadge } from "@/components/marketplace/OverfitBadge";
import { formatListingPrice, isDemoTestedUtility, trustStateLabel, trustStateTone } from "@/lib/marketplace";
import type { MarketplaceListingSummary } from "@/types/marketplace";

export default function MarketplaceListingCard({ listing }: { listing: MarketplaceListingSummary }) {
  const logo = listing.media[0] ?? listing.media[1];

  return (
    <Link
      href={`/marketplace/${listing.slug}`}
      className="group flex flex-col overflow-hidden rounded-card border border-border bg-ink-3 transition duration-300 hover:border-gold hover:shadow-raised"
    >
      {/* Product logo - the dominant visual, like MQL5's grid. Real
          uploaded icon only; no placeholder marketing graphic. */}
      <div className="relative aspect-square w-full overflow-hidden bg-ink-2">
        {logo ? (
          <Image
            src={logo}
            alt=""
            fill
            unoptimized
            className="object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-5xl font-bold text-text-3/25">
            {listing.title.slice(0, 1)}
          </div>
        )}
        {listing.platformTag && (
          <span className="absolute left-3 top-3 rounded-full bg-ink/80 px-3 py-1 text-xs font-semibold text-gold backdrop-blur">
            {listing.platformTag}
          </span>
        )}
        {/* AT24-computed fact, overlaid but never blended into the seller's
            own image content - a real chip, not a drawn-in badge. */}
        <span className="absolute right-3 top-3">
          {isDemoTestedUtility(listing) ? (
            <DemoTestedBadge />
          ) : (
            <Badge tone={trustStateTone(listing.trustState)}>{trustStateLabel(listing.trustState)}</Badge>
          )}
        </span>
      </div>

      {/* Seller-authored, kept minimal - full description lives on the
          detail page only, not in the scan-grid. */}
      <div className="flex flex-1 flex-col p-4">
        <h3 className="truncate text-base font-bold">{listing.title}</h3>
        <p className="mt-1 truncate text-xs text-text-3">by {listing.sellerName ?? "Unknown seller"}</p>
        {listing.overfitPassed && (
          <div className="mt-2">
            <OverfitBadge />
          </div>
        )}

        <div className="flex-grow" />

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-lg font-bold">{formatListingPrice(listing.pricing)}</span>
          {listing.assetTag && (
            <span className="rounded-control border border-border px-2 py-0.5 text-[10px] font-medium text-text-3">{listing.assetTag}</span>
          )}
        </div>
      </div>
    </Link>
  );
}
