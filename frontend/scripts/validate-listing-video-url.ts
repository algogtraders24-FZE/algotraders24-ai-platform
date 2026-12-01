// scripts/validate-listing-video-url.ts
// Checks the YouTube link handling of marketplace listings (lib/marketplace/videoUrl.ts) and its place in the seller mutation guard.
// Run: npx tsx scripts/validate-listing-video-url.ts
import { embedUrlFor, normalizeVideoUrl, parseYoutubeUrl } from "../lib/marketplace/videoUrl";
import { evaluateListingMutation } from "../services/marketplace/listingMutationGuard";

let failures = 0;
function check(name: string, ok: boolean, extra = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failures += 1;
}
const ID = "ZostFyl9hDg";
check("youtu.be link", normalizeVideoUrl(`https://youtu.be/${ID}`) === `https://youtu.be/${ID}`);
check("youtu.be link with tracking query is cleaned", normalizeVideoUrl(`https://youtu.be/${ID}?si=abc123&t=10`) === `https://youtu.be/${ID}`);
check("watch link", normalizeVideoUrl(`https://www.youtube.com/watch?v=${ID}&list=PL123`) === `https://youtu.be/${ID}`);
check("mobile watch link", normalizeVideoUrl(`https://m.youtube.com/watch?v=${ID}`) === `https://youtu.be/${ID}`);
check("shorts link", normalizeVideoUrl(`https://www.youtube.com/shorts/${ID}`) === `https://youtu.be/${ID}`);
check("embed and nocookie embed links", normalizeVideoUrl(`https://www.youtube.com/embed/${ID}`) === `https://youtu.be/${ID}` && normalizeVideoUrl(`https://www.youtube-nocookie.com/embed/${ID}`) === `https://youtu.be/${ID}`);
check("empty string clears the video", normalizeVideoUrl("") === "" && normalizeVideoUrl("   ") === "");
for (const bad of [`http://youtu.be/${ID}`, "https://youtu.be/short", `https://youtu.be/${ID}extra`, `https://evil.com/watch?v=${ID}`, `https://youtube.com.evil.com/watch?v=${ID}`, `javascript:alert(1)`, `https://vimeo.com/123456789`, "not a url", `https://www.youtube.com/watch?v=${ID}%22%3E%3Cscript`, `https://youtu.be/`, "x".repeat(400)])
  check(`rejects: ${bad.slice(0, 48)}`, normalizeVideoUrl(bad) === null && !parseYoutubeUrl(bad).ok);
check("embed address uses youtube-nocookie and only the id", embedUrlFor(`https://youtu.be/${ID}`) === `https://www.youtube-nocookie.com/embed/${ID}`);
check("embed address is null for empty or stored junk", embedUrlFor("") === null && embedUrlFor(undefined) === null && embedUrlFor("https://evil.com/x") === null);

// mutation guard: a seller may set / clear the video, nothing else about it
const ok = evaluateListingMutation({ videoUrl: `https://www.youtube.com/watch?v=${ID}` });
check("guard accepts a YouTube link and stores the canonical form", ok.ok && ok.data.videoUrl === `https://youtu.be/${ID}`);
const clear = evaluateListingMutation({ videoUrl: "" });
check("guard accepts an empty value (clears the video)", clear.ok && clear.data.videoUrl === "");
const bad = evaluateListingMutation({ videoUrl: "https://evil.com/video.mp4" });
check("guard rejects a non-YouTube address", !bad.ok && bad.reason === "INVALID_FIELD_TYPE" && bad.fields.includes("videoUrl"));
const wrongType = evaluateListingMutation({ videoUrl: 12345 });
check("guard rejects a non-string value", !wrongType.ok && wrongType.reason === "INVALID_FIELD_TYPE");
const mixed = evaluateListingMutation({ title: "T", videoUrl: `https://youtu.be/${ID}` });
check("guard still writes the other seller fields together with the video", mixed.ok && mixed.data.title === "T" && mixed.data.videoUrl === `https://youtu.be/${ID}`);
const forbidden = evaluateListingMutation({ videoUrl: `https://youtu.be/${ID}`, trustState: "VALIDATED" });
check("guard still refuses AT24-only fields in the same request", !forbidden.ok && forbidden.reason === "FORBIDDEN_FIELD");

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
