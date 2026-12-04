// app/learn/page.tsx
// The list of learning articles.
import type { Metadata } from "next";
import { withSocial } from "@/lib/seo/social";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/sections/Footer";
import PageHero from "@/components/marketing/PageHero";
import { LEARN_ARTICLES } from "@/lib/learn/articles";
import { PAGE_TEXT } from "@/lib/seo/titles";

export const metadata: Metadata = withSocial({
  title: PAGE_TEXT.learnIndex.title,
  description: PAGE_TEXT.learnIndex.description,
  alternates: { canonical: "/learn" },
});

export default function LearnIndexPage() {
  return (
    <main className="min-h-screen bg-ink text-text">
      <Navbar />
      <PageHero eyebrow="Learn" title="Trading questions, answered plainly" subtitle="Definitions and arithmetic with worked examples. Education only." />
      <section className="px-6 pb-16 pt-6">
        <div className="mx-auto max-w-3xl space-y-4">
          {LEARN_ARTICLES.map((a) => (
            <Link key={a.slug} href={`/learn/${a.slug}`} className="block rounded-panel border border-border bg-ink-2 p-6 transition hover:border-gold">
              <h2 className="text-lg font-semibold text-text">{a.title}</h2>
              <p className="mt-2 leading-7 text-text-2">{a.summary}</p>
            </Link>
          ))}
          <p className="text-sm text-text-3">
            Also: <Link href="/tools" className="text-gold hover:underline">free calculators</Link> and <Link href="/resources/tutorials" className="text-gold hover:underline">tutorials</Link>.
          </p>
        </div>
      </section>
      <Footer />
    </main>
  );
}
