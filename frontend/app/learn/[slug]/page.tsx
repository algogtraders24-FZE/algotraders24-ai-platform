// app/learn/[slug]/page.tsx
// One learning article: short answer, text with internal links, tables, our video on the topic and the questions. Static content.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/sections/Footer";
import PageHero from "@/components/marketing/PageHero";
import { LEARN_ARTICLES, learnArticle, type Block, type Inline } from "@/lib/learn/articles";
import { embedUrlFor } from "@/lib/marketplace/videoUrl";
import { breadcrumbJsonLd, jsonLdString } from "@/lib/seo/seo";
import { pageTitle } from "@/lib/seo/titles";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://algotraders24.ai";

export function generateStaticParams() {
  return LEARN_ARTICLES.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = learnArticle((await params).slug);
  if (!a) return { title: "Article not found", robots: { index: false, follow: false } };
  return {
    title: pageTitle(a.title),
    description: a.description,
    alternates: { canonical: `/learn/${a.slug}` },
    openGraph: { title: a.title, description: a.description, url: `/learn/${a.slug}`, type: "article", images: [{ url: "/og-image.png", width: 1200, height: 630, alt: a.title }] },
    twitter: { card: "summary_large_image", title: a.title, description: a.description, images: ["/og-image.png"] },
  };
}

function Text({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((x, i) =>
        typeof x === "string" ? (
          x
        ) : (
          <Link key={i} href={x.href} className="text-gold hover:underline">
            {x.text}
          </Link>
        ),
      )}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "h2":
      return <h2 className="pt-4 text-xl font-semibold text-text">{block.text}</h2>;
    case "p":
      return (
        <p className="leading-7 text-text-2">
          <Text parts={block.text} />
        </p>
      );
    case "list":
      return (
        <ul className="list-disc space-y-2 pl-5 leading-7 text-text-2">
          {block.items.map((item, i) => (
            <li key={i}>
              <Text parts={item} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <figure className="overflow-x-auto rounded-panel border border-border bg-ink-2 p-4">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {block.head.map((h) => (
                  <th key={h} scope="col" className="border-b border-border px-3 py-2 font-semibold text-text">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row.join("|")}>
                  {row.map((cell, i) => (
                    <td key={i} className="px-3 py-2 font-mono text-text-2">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <figcaption className="mt-3 text-xs text-text-3">{block.caption}</figcaption>
        </figure>
      );
  }
}

export default async function LearnArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const a = learnArticle((await params).slug);
  if (!a) notFound();
  const embed = a.video ? embedUrlFor(a.video.url) : null;
  const updated = new Date(`${a.updated}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: a.title,
    description: a.description,
    datePublished: a.updated,
    dateModified: a.updated,
    mainEntityOfPage: `${SITE_URL}/learn/${a.slug}`,
    author: { "@type": "Organization", name: "Algotraders24 AI", url: SITE_URL },
  };
  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: a.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
  return (
    <main className="min-h-screen bg-ink text-text">
      <Navbar />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(article) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(faq) }} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Learn", path: "/learn" }, { name: a.title, path: `/learn/${a.slug}` }])) }}
      />
      <PageHero eyebrow="Learn" title={a.title} subtitle={a.summary} />
      <article className="mx-auto max-w-3xl space-y-4 px-6 pb-16 pt-6">
        <p className="text-sm text-text-3">Updated {updated}. By Algotraders24 AI.</p>
        {a.blocks.map((b, i) => (
          <BlockView key={i} block={b} />
        ))}

        {embed && a.video && (
          <section className="pt-4">
            <h2 className="text-xl font-semibold text-text">Watch: {a.video.title}</h2>
            <div className="mt-3 aspect-video overflow-hidden rounded-panel border border-border">
              <iframe src={embed} title={a.video.title} className="h-full w-full" loading="lazy" allow="encrypted-media; picture-in-picture" allowFullScreen />
            </div>
          </section>
        )}

        <section className="pt-4">
          <h2 className="text-xl font-semibold text-text">Questions</h2>
          <div className="mt-3 space-y-4">
            {a.faq.map((f) => (
              <div key={f.q}>
                <h3 className="font-medium text-text">{f.q}</h3>
                <p className="mt-1 leading-7 text-text-2">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        <p className="border-t border-border pt-4 text-sm text-text-3">
          Education only, not financial advice or a recommendation to buy or sell. Trading carries a risk of loss. Read the{" "}
          <Link href="/company/disclaimer" className="text-gold hover:underline">disclaimer</Link>. More: <Link href="/learn" className="text-gold hover:underline">all articles</Link>.
        </p>
      </article>
      <Footer />
    </main>
  );
}
