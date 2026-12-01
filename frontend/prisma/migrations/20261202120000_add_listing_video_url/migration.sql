-- Additive only: optional YouTube video of a marketplace listing.
ALTER TABLE "marketplace_listings" ADD COLUMN IF NOT EXISTS "videoUrl" TEXT NOT NULL DEFAULT '';
