import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Urbanist } from "next/font/google";
import { ToastProvider } from "@/components/ui/Toast";
import SupportWidget from "@/components/support/SupportWidget";
import ClientErrorReporter from "@/components/monitoring/ClientErrorReporter";
import { SOCIAL_URLS } from "@/config/social";
import "./globals.css";

// Geist (sans/mono) power body + code. Urbanist is the official Brand
// Identity v1.0 primary typeface for all headers and logotype structures
// (globals.css maps --font-display and the h1-h6 rule to it, and BrandLogo
// renders the wordmark in it).
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const urbanist = Urbanist({
  variable: "--font-urbanist",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  display: "swap",
});

// Sprint H1.3 - Replaces the legacy "Expert Advisors, indicators and bots"
// positioning with the approved AI Trading Intelligence Platform messaging
// (Sprint H1.2A Brand Messaging Bible).
// Sprint H1.6 - completes launch metadata: canonical URL, Open Graph,
// Twitter Card, and robots. SITE_URL matches the real domain already used
// elsewhere in this codebase (services/ai/publishing/seo.service.ts,
// prisma/seed.ts demo accounts), not invented for this sprint.
// Sprint D2.1 (Phase 10) - the previously-missing social/brand metadata is
// now complete: a real 1200x630 Open Graph/Twitter card built from the
// OFFICIAL brand lockup (public/og-image.png), a themeColor via the viewport
// export, and a JSON-LD Organization logo pointing at the official logo asset
// (public/brand/logo-512.png). Nothing here is invented - every asset is the
// approved Brand Identity v1.0 artwork.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://algotraders24.ai";
const TITLE = "Algotraders24 AI — AI Trading Intelligence Platform";
const DESCRIPTION =
  "Deterministic, evidence-based market analysis explained in plain language. Explainable AI intelligence for retail traders, professionals, brokers, and institutions.";
const OG_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "Algotraders24 AI — AI Trading Intelligence Platform",
};
const LOGO_URL = "/brand/logo-512.png";

export const viewport: Viewport = {
  themeColor: "#0b0f19",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: TITLE,
    template: "%s — Algotraders24 AI",
  },
  description: DESCRIPTION,
  // No site-wide canonical / og:url here on purpose: every page that did not set its own (all marketplace listings, login,
  // signup) inherited "/" and told search engines it was a copy of the homepage. The homepage sets its own below in app/page.tsx;
  // every other indexable page sets a self-referential canonical.
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    siteName: "Algotraders24 AI",
    type: "website",
    locale: "en_US",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [OG_IMAGE.url],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
    },
  },
};

// Sprint H1.6 - minimal, honest structured data: only facts already true
// elsewhere in the codebase (name, real domain, the same description used
// in metadata above). sameAs lists the real, verified profiles from config/social.ts; no address/
// founding date/SearchAction - all would be invented.
// Sprint D2.1 (Phase 10) - the Organization logo is now populated: a real,
// official Brand Identity v1.0 asset finally exists in public/, so the one
// field H1.6 had to leave out can be filled honestly.
const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      name: "Algotraders24 AI",
      url: SITE_URL,
      description: DESCRIPTION,
      logo: `${SITE_URL}${LOGO_URL}`,
      sameAs: SOCIAL_URLS,
    },
    {
      "@type": "WebSite",
      name: "Algotraders24 AI",
      url: SITE_URL,
    },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${urbanist.variable}`}>
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <ToastProvider>{children}</ToastProvider>
        {/* AT24 Support - P1 (AUTONOMOUS_SUPPORT_P1_CONTRACT.md SS6/SS7):
            the ONLY place a widget can reach both public and dashboard pages
            - not app/dashboard/layout.tsx, which is dashboard-only. Not wrapped
            in UserProvider (it isn't
            available here) - the widget determines auth state itself via a
            non-authoritative session probe. */}
        <SupportWidget />
        <ClientErrorReporter />
      </body>
    </html>
  );
}
