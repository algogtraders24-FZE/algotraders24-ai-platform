// app/marketplace/sell/page.tsx
// Sprint M9 - Seller submission entry point (M9 brief: "/marketplace/sell").
// Server-side auth gate (requireUser, same pattern as the admin dashboard's
// requireRole) before any seller UI renders - the real authorization
// decision is still enforced independently, server-side, by the API route
// itself (evaluateListingMutation) - this gate is UX, not the only defense.
import Link from "next/link";
import { requireUser } from "@/lib/auth/protectedRoute";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/sections/Footer";
import SellClient from "./SellClient";
import SelfServeSellClient from "./SelfServeSellClient";
import { selfServeAllowedFor } from "@/lib/marketplace/selfServe";
import { sellerGate, getIdentity } from "@/services/marketplace/identityStore";
import { identityRequired } from "@/lib/marketplace/identity";
import IdentityVerifyPanel from "./IdentityVerifyPanel";

export const metadata = {
  title: "Submit a Trading System - Marketplace",
  robots: { index: false, follow: false },
};

export default async function SellPage() {
  const user = await requireUser("/login?redirect=/marketplace/sell");
  const selfServe = selfServeAllowedFor(user.profile.email);
  const notVerified = selfServe ? await sellerGate({ id: user.profile.id, email: user.profile.email, emailVerified: user.profile.emailVerified }) : null;
  const identity = selfServe && notVerified && user.profile.emailVerified && identityRequired() ? await getIdentity(user.profile.id) : null;

  return (
    <main className="min-h-screen bg-ink pt-20 text-text">
      <Navbar />
      <div className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {selfServe ? (
          <header>
            <h1 className="text-2xl font-bold text-text sm:text-3xl">Sell your product</h1>
            <p className="mt-2 text-sm text-text-2">
              Upload your file, add a logo, a description and a price - then publish. Your listing goes live straight away, labelled
              &quot;Not checked&quot; unless AT24 has evidence for it. Add your demo or live account later to show real results.
            </p>
            <Link href="/resources/marketplace-seller-guide" className="mt-2 inline-block text-sm text-gold hover:underline">
              How listing works →
            </Link>
          </header>
        ) : (
          <header>
          <h1 className="text-2xl font-bold text-text sm:text-3xl">Submit a Trading System</h1>
          <p className="mt-2 text-sm text-text-2">
            This creates a draft listing only. Nothing is published, and no performance claim you write here is ever treated
            as fact - every Trust State, Evidence, Validation, and Risk figure shown on the Marketplace comes from AT24&apos;s
            own independent verification pipeline, run after you submit for review.
          </p>
          <Link href="/resources/marketplace-seller-guide" className="mt-2 inline-block text-sm text-gold hover:underline">
            Read the full seller guide →
          </Link>
        </header>
        )}
        {notVerified && identity && <IdentityVerifyPanel status={identity.status} message={identity.message} />}
        {notVerified && !identity && (
          <div role="alert" className="rounded-card border border-amber-600 bg-ink-2 p-4 text-sm text-amber-300">
            <p className="font-semibold">Verification needed</p>
            <p className="mt-1 text-text-2">{notVerified}</p>
            <Link href="/dashboard/settings" className="mt-2 inline-block font-semibold text-gold hover:underline">Open Settings →</Link>
          </div>
        )}
        {selfServe ? (notVerified ? null : <SelfServeSellClient />) : <SellClient />}
      </div>
      <Footer />
    </main>
  );
}
