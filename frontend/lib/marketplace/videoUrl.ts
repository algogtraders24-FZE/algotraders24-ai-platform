// lib/marketplace/videoUrl.ts
// The optional video of a marketplace listing: a YouTube link. Only YouTube addresses are accepted, and only the 11-character video id is kept,
// so the page can build its own embed address (youtube-nocookie.com, the one the site's CSP already allows) and nothing else a seller types
// ever reaches an iframe. Pure: no network, imported by the mutation guard, the catalogue and the page.

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

export type VideoUrlResult = { ok: true; videoId: string; canonical: string } | { ok: false };

/** Accepts youtu.be/ID, youtube.com/watch?v=ID, youtube.com/shorts/ID, youtube.com/embed/ID and youtube-nocookie.com/embed/ID (https only). */
export function parseYoutubeUrl(input: string): VideoUrlResult {
  const raw = input.trim();
  if (raw.length === 0 || raw.length > 300) return { ok: false };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false };
  }
  if (u.protocol !== "https:") return { ok: false };
  const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch") id = u.searchParams.get("v");
    else if (parts[0] === "shorts" || parts[0] === "embed") id = parts[1] ?? null;
  }
  if (!id || !ID_RE.test(id)) return { ok: false };
  return { ok: true, videoId: id, canonical: `https://youtu.be/${id}` };
}

/** The value to store: "" (no video) or the canonical short link. Null when the input is not a YouTube link. */
export function normalizeVideoUrl(input: string): string | null {
  if (input.trim() === "") return "";
  const r = parseYoutubeUrl(input);
  return r.ok ? r.canonical : null;
}

/** The embed address for a stored value, or null. */
export function embedUrlFor(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const r = parseYoutubeUrl(stored);
  return r.ok ? `https://www.youtube-nocookie.com/embed/${r.videoId}` : null;
}

// The database column marketplace_listings.videoUrl exists (migration 20261202120000_add_listing_video_url).
