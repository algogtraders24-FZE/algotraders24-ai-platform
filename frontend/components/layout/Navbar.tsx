"use client";

// Sprint H1.3 - Rebuilt per the approved Sprint H1.2B specification:
// professional, minimal, sticky, keyboard accessible, no placeholder
// links. The scroll-crossfade (transparent -> solid glass surface) is the
// only interaction here that genuinely needs JavaScript - everything else
// (hover, focus) is plain CSS.
//
// Sprint D2.4.A1 - extended from 2 flat links to the approved IA: Platform/
// Solutions/Resources/Company are dropdowns, each showing only real,
// working destinations (no href="#", matching Footer.tsx's own established
// rule). Desktop dropdowns open on hover/focus; mobile collapses each into
// an accordion inside the existing sheet. Every dropdown parent is itself a
// real link to its hub page, not a non-clickable label.
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X, ChevronDown } from "lucide-react";
import BrandLogo from "@/components/brand/BrandLogo";

const SCROLL_THRESHOLD = 80;

interface NavChild {
  label: string;
  href: string;
}
interface NavItem {
  label: string;
  href: string;
  children?: NavChild[];
}

const NAV_ITEMS: NavItem[] = [
  // Sprint M12 branding follow-on - the public Marketplace catalog
  // (independently verified, seller-listed products) had no top-nav entry
  // anywhere; only reachable by scrolling the homepage's "From The
  // Marketplace" section. Distinct from "My Products" in the dashboard
  // sidebar, which is the seller-only backoffice, not this public browse
  // page.
  //
  // The standalone "Products" nav entry (-> /products) was removed once
  // every legacy Product-table entry was migrated into a real
  // MarketplaceListing and /products became a redirect into /marketplace -
  // one catalogue, one nav entry, not two pointing at the same content.
  { label: "Marketplace", href: "/marketplace" },
  // Public market hubs (live range, key levels, drivers per instrument) - also the main internal-link path to them for search engines.
  {
    label: "Markets",
    href: "/markets",
    children: [
      { label: "Gold (XAU/USD)", href: "/markets/gold" },
      { label: "Silver (XAG/USD)", href: "/markets/silver" },
      { label: "EUR/USD", href: "/markets/eur-usd" },
      { label: "GBP/USD", href: "/markets/gbp-usd" },
      { label: "USD/JPY", href: "/markets/usd-jpy" },
      { label: "Bitcoin", href: "/markets/bitcoin" },
      { label: "Ethereum", href: "/markets/ethereum" },
      { label: "Calibration scoreboard", href: "/calibration" },
    ],
  },
  // Sprint Q1.6 - same gap as Marketplace above had before M12: Quant Lite
  // (app/quant-lite/**, built out across Q0.7-Q1.5) had zero entry point
  // anywhere in site navigation - reachable only if you already knew the
  // URL. A free, standalone strategy-builder product gets the same
  // top-level, no-dropdown treatment as Marketplace (it isn't one of the
  // Platform dropdown's AI-intelligence modules, and burying a free
  // acquisition product under a submenu works against its own purpose).
  { label: "Quant Lite", href: "/quant-lite" },
  {
    label: "Platform",
    href: "/platform",
    children: [
      { label: "AI Assistant", href: "/platform/assistant" },
      { label: "Market Intelligence", href: "/platform/market-intelligence" },
      { label: "Trading Workspace", href: "/platform/workspace" },
      { label: "Publishing", href: "/platform/publishing" },
      { label: "Knowledge Base", href: "/platform/knowledge-base" },
    ],
  },
  {
    label: "Solutions",
    href: "/solutions",
    children: [
      { label: "Retail Traders", href: "/solutions/retail-traders" },
      { label: "Professional Traders", href: "/solutions/professional-traders" },
    ],
  },
  { label: "Pricing", href: "/pricing" },
  {
    label: "Resources",
    href: "/resources",
    children: [
      { label: "FAQ", href: "/resources/faq" },
      { label: "Seller Guide", href: "/resources/marketplace-seller-guide" },
    ],
  },
  {
    label: "Company",
    href: "/company",
    children: [
      { label: "Our Story", href: "/company/story" },
      { label: "About", href: "/company/about" },
      { label: "Vision", href: "/company/vision" },
      { label: "Contact", href: "/company/contact" },
      { label: "Disclaimer", href: "/company/disclaimer" },
    ],
  },
];

function DesktopDropdown({ item }: { item: NavItem }) {
  if (!item.children) {
    return (
      <Link href={item.href} className="whitespace-nowrap transition-colors hover:text-text">
        {item.label}
      </Link>
    );
  }
  return (
    <div className="group relative">
      <Link href={item.href} className="flex items-center gap-1 whitespace-nowrap transition-colors hover:text-text">
        {item.label}
        <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-180" aria-hidden="true" />
      </Link>
      <div className="invisible absolute left-1/2 top-full mt-2 w-56 -translate-x-1/2 rounded-card border border-border bg-ink-2 p-2 opacity-0 shadow-raised transition-all duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
        {item.children.map((child) => (
          // Hidden dropdown items still count as "in the viewport" for Next's prefetcher, so every page load was
          // prefetching ~20 routes nobody had opened. They load on click instead.
          <Link
            key={child.href}
            href={child.href}
            prefetch={false}
            className="block rounded-control px-3 py-2 text-sm text-text-2 transition-colors hover:bg-ink-3 hover:text-text"
          >
            {child.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

function MobileAccordion({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  const [open, setOpen] = useState(false);
  if (!item.children) {
    return (
      <Link href={item.href} className="text-text-2 hover:text-text" onClick={onNavigate}>
        {item.label}
      </Link>
    );
  }
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between text-text-2 hover:text-text"
      >
        {item.label}
        <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-3 border-l border-border pl-4">
          <Link href={item.href} className="text-sm text-text-3 hover:text-text" onClick={onNavigate}>
            All {item.label}
          </Link>
          {item.children.map((child) => (
            <Link key={child.href} href={child.href} className="text-sm text-text-2 hover:text-text" onClick={onNavigate}>
              {child.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Navbar({ isAuthenticated: knownAuthenticated }: { isAuthenticated?: boolean } = {}) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [selfCheckedAuth, setSelfCheckedAuth] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > SCROLL_THRESHOLD);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Sprint fix - this Navbar is shared by every public page (homepage,
  // Marketplace, Quant Lite, Products, etc.) and none of them knew whether
  // the visitor was already logged in, so an authenticated user always saw
  // "Login" here - reading as being logged out on every public page, not
  // just Quant Lite (which got a page-specific fix first; this replaces
  // that with a self-contained one that works everywhere at once). Uses
  // the existing guest-reachable /api/support/session probe (already
  // built for this exact "which UI to show" purpose, grants nothing on
  // its own) rather than requiring every page to check its own session
  // server-side and thread a prop through. A caller that already knows
  // (like a Server Component that did its own session check) can still
  // pass `isAuthenticated` to skip this fetch entirely.
  useEffect(() => {
    if (knownAuthenticated !== undefined) return;
    let cancelled = false;
    fetch("/api/support/session")
      .then((res) => res.json())
      .then((body) => {
        if (!cancelled && body?.data?.authenticated) setSelfCheckedAuth(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [knownAuthenticated]);

  const isAuthenticated = knownAuthenticated ?? selfCheckedAuth;

  // Mobile sheet: close on route change (browser back/forward never hits a
  // link's onClick), close on Escape, and mark <html> while open so the page
  // behind stops scrolling and the fixed Copilot launcher (SupportWidget,
  // z-[60]) stops painting over the sheet's "Start Free" button. Both rules
  // live in globals.css under html[data-nav-open].
  const pathname = usePathname();
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.dataset.navOpen = "true";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      delete root.dataset.navOpen;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 border-b transition-colors duration-200 ${
        scrolled ? "glass-surface" : "bg-transparent border-transparent"
      }`}
    >
      <nav className="max-w-7xl 2xl:max-w-[1480px] mx-auto flex items-center justify-between gap-4 h-20 px-6">
        <Link href="/" aria-label="Algotraders24 AI home" className="flex shrink-0 items-center">
          <span className="hidden sm:inline-flex">
            <BrandLogo variant="full" size="sm" withDescriptor={false} />
          </span>
          <span className="sm:hidden">
            <BrandLogo variant="icon" className="h-7" />
          </span>
        </Link>

        <div className="hidden xl:flex items-center gap-4 2xl:gap-7 text-sm text-text-2">
          <Link href="/" className="transition-colors hover:text-text">
            Home
          </Link>
          {NAV_ITEMS.map((item) => (
            <DesktopDropdown key={item.href} item={item} />
          ))}
        </div>

        <div className="hidden xl:flex shrink-0 items-center gap-5">
          {isAuthenticated ? (
            <Link href="/dashboard" className="text-sm font-medium text-text-2 transition-colors hover:text-text">
              Dashboard
            </Link>
          ) : (
            <Link href="/login" className="text-sm font-medium text-text-2 transition-colors hover:text-text">
              Login
            </Link>
          )}
          <Link
            href={isAuthenticated ? "/dashboard/assistant" : "/signup"}
            className="inline-flex whitespace-nowrap rounded-control bg-gold px-5 py-2 text-sm font-semibold text-ink transition hover:brightness-110"
          >
            {isAuthenticated ? (
              <>
                <span className="2xl:hidden">AI Assistant</span>
                <span className="hidden 2xl:inline">Ask the AI Assistant</span>
              </>
            ) : (
              "Start Free"
            )}
          </Link>
        </div>

        <button
          type="button"
          className="text-text xl:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
        </button>
      </nav>

      {open && (
        <div id="mobile-menu" className="flex max-h-[calc(100dvh-5rem)] flex-col gap-5 overflow-y-auto border-t border-border bg-ink px-6 py-6 xl:hidden">
          <Link href="/" className="text-text-2 hover:text-text" onClick={() => setOpen(false)}>
            Home
          </Link>
          {NAV_ITEMS.map((item) => (
            <MobileAccordion key={item.href} item={item} onNavigate={() => setOpen(false)} />
          ))}
          {isAuthenticated ? (
            <Link href="/dashboard" className="text-text-2 hover:text-text" onClick={() => setOpen(false)}>
              Dashboard
            </Link>
          ) : (
            <Link href="/login" className="text-text-2 hover:text-text" onClick={() => setOpen(false)}>
              Login
            </Link>
          )}
          <Link
            href={isAuthenticated ? "/dashboard/assistant" : "/signup"}
            className="rounded-control bg-gold px-5 py-2 text-center font-semibold text-ink"
            onClick={() => setOpen(false)}
          >
            {isAuthenticated ? "Ask the AI Assistant" : "Start Free"}
          </Link>
        </div>
      )}
    </header>
  );
}
