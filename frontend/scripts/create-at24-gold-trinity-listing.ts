// scripts/create-at24-gold-trinity-listing.ts
// Gold Trinity EA (MT5), the XXX Gold v1.06 code under its new name, licensed build. Introductory price 499 USD for the first 10 buyers,
// then 1999 USD (owner, 2026-12-02): change the price by hand after the 10th sale.
//   npx tsx scripts/create-at24-gold-trinity-listing.ts [--publish]
// trustState is never touched (honest "Not checked"). Data: ea-research/marketplace-research/m20-gold-trinity (built by pack_gold_trinity.py).
import "dotenv/config";
import { readFile, mkdir, copyFile, writeFile } from "fs/promises";
import { createHash } from "crypto";
import path from "path";
import { prisma } from "../lib/prisma";

const SELLER_EMAIL = "algogtraders24@gmail.com";
const ROOT = path.join(__dirname, "..", "..", "ea-research", "marketplace-research", "m20-gold-trinity");
const RELEASES_DIR = path.join(__dirname, "..", "private-releases");
const SLUG = "at24-gold-trinity-ea";
const ID = "AT24-GOLD-TRINITY";
const VERSION_ID = "AT24-GOLD-TRINITY-v1.00";
const ZIP = "Gold_Trinity_EA_MT5_v1.00.zip";
const PRICE_USD = 499;

async function main() {
  const publish = process.argv.includes("--publish");
  const seller = await prisma.user.findFirst({ where: { email: SELLER_EMAIL }, select: { id: true } });
  if (!seller) throw new Error(`No User found for ${SELLER_EMAIL}`);
  const { description } = JSON.parse(await readFile(path.join(ROOT, "listing.json"), "utf-8")) as { description: string };
  const bytes = await readFile(path.join(ROOT, ZIP));
  const artifactHash = createHash("sha256").update(bytes).digest("hex");
  await mkdir(RELEASES_DIR, { recursive: true });
  const release = await prisma.releaseArtifact.upsert({
    where: { tradingSystemId_versionId_platform_artifactHash: { tradingSystemId: ID, versionId: VERSION_ID, platform: "MT5", artifactHash } },
    create: { tradingSystemId: ID, versionId: VERSION_ID, platform: "MT5", artifactVersion: "v1.00", artifactHash, releaseStatus: "PUBLISHED" },
    update: { releaseStatus: "PUBLISHED" },
  });
  await writeFile(path.join(RELEASES_DIR, `${release.id}.zip`), bytes);
  await writeFile(path.join(RELEASES_DIR, `${release.id}.filename.txt`), ZIP, "utf-8");
  const pricing = { model: "one_time", amount: PRICE_USD, currency: "USD" };
  const listing = await prisma.marketplaceListing.upsert({
    where: { slug: SLUG },
    create: {
      sellerId: seller.id, slug: SLUG, title: "Gold Trinity EA", description, media: [], pricing,
      category: "Breakout", platformTag: "MT5", assetTag: "Gold", tags: ["breakout", "gold", "dashboard", "mt5", "live-signal"],
      tradingSystemId: ID, versionId: VERSION_ID, publicationState: "DRAFT",
    },
    update: { description, pricing, versionId: VERSION_ID, tradingSystemId: ID },
  });
  const mediaDir = path.join(__dirname, "..", "public", "marketplace", listing.id);
  await mkdir(mediaDir, { recursive: true });
  for (const [from, to] of [["icon.png", "icon2.png"], ["banner.png", "banner2.png"], ["screenshot.png", "screenshot.png"]] as const)
    await copyFile(path.join(ROOT, from), path.join(mediaDir, to));
  const media = ["icon2.png", "banner2.png", "screenshot.png"].map((f) => `/marketplace/${listing.id}/${f}`);
  const saved = await prisma.marketplaceListing.update({ where: { id: listing.id }, data: publish ? { media, publicationState: "PUBLISHED" } : { media } });
  console.log(`${saved.slug} | id ${saved.id} | ${saved.publicationState} | ${PRICE_USD} USD | release ${release.id} sha256 ${artifactHash.slice(0, 12)}`);
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
