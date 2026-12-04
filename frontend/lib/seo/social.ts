// lib/seo/social.ts
// Open Graph / Twitter tags for a page from its own title, description and canonical.
//
// Why: Next.js does not derive og:title / og:description from a page's `title` / `description`. A page that sets those but no
// `openGraph` inherits the root layout's openGraph object whole, so 50+ pages were shared on WhatsApp, LinkedIn, X and Telegram with
// the HOMEPAGE title, description and no og:url. Wrapping a page's metadata in withSocial() gives every share its own card.
import type { Metadata } from "next";
import { BRAND_SUFFIX } from "./titles";

export const DEFAULT_OG_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "Algotraders24 AI — AI Trading Intelligence Platform",
} as const;

/** The title exactly as the browser tab shows it (root layout template appends the brand suffix unless `absolute`). */
function renderTitle(t: Metadata["title"]): string | undefined {
  if (!t) return undefined;
  if (typeof t === "string") return `${t}${BRAND_SUFFIX}`;
  if ("absolute" in t && t.absolute) return t.absolute;
  if ("default" in t && t.default) return t.default;
  return undefined;
}

/** Adds openGraph + twitter (title, description, url, image) to a page's metadata. Anything the page already set wins. */
export function withSocial(meta: Metadata): Metadata {
  const title = renderTitle(meta.title);
  const description = meta.description ?? undefined;
  const canonical = meta.alternates?.canonical;
  const url = typeof canonical === "string" ? canonical : canonical instanceof URL ? canonical.toString() : canonical?.url?.toString();
  return {
    ...meta,
    openGraph: {
      siteName: "Algotraders24 AI",
      type: "website",
      locale: "en_US",
      images: [DEFAULT_OG_IMAGE],
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(url ? { url } : {}),
      ...meta.openGraph,
    },
    twitter: {
      card: "summary_large_image",
      images: [DEFAULT_OG_IMAGE.url],
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...meta.twitter,
    },
  };
}
