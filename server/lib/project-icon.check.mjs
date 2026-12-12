// Self-check for project-icon href parsing. Run: node server/lib/project-icon.check.mjs
// Inlined copies of the two pure functions under test (source is TS; no build step).
import assert from "node:assert/strict";

function attrs(tag) {
  const out = new Map();
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const m of tag.matchAll(re)) {
    const key = m[1].toLowerCase();
    if (!out.has(key)) out.set(key, m[3] ?? m[4] ?? m[5] ?? "");
  }
  return out;
}

function extractIconHrefs(source, html) {
  const hrefs = [];
  if (html) {
    for (const [tag] of source.matchAll(/<link\b[^>]*>/gi)) {
      const a = attrs(tag);
      const rel = a.get("rel");
      const href = a.get("href");
      if (!rel || !href) continue;
      const tokens = rel.toLowerCase().split(/\s+/);
      if (tokens.includes("icon")) hrefs.push(href);
    }
    return hrefs;
  }
  for (const piece of source.split("}")) {
    if (!/rel\s*:\s*["'][^"']*icon[^"']*["']/i.test(piece)) continue;
    const m = /href\s*:\s*["']([^"']+)["']/i.exec(piece);
    if (m) hrefs.push(m[1]);
  }
  return hrefs;
}

function resolveHrefCandidates(href, sourceFile, html) {
  const raw = href.trim();
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(raw)) return [];
  let clean = raw.replace(/^\/+/, "");
  try {
    clean = decodeURIComponent(clean);
  } catch {
    /* keep raw */
  }
  if (!clean || clean.includes("\0") || clean.split("/").includes("..")) return [];
  const candidates = [`public/${clean}`, clean];
  const slash = sourceFile.lastIndexOf("/");
  if (html && slash !== -1 && !raw.startsWith("/")) {
    candidates.push(`${sourceFile.slice(0, slash)}/${clean}`);
  }
  return candidates;
}

// HTML link parsing
assert.deepEqual(
  extractIconHrefs('<link rel="icon" type="image/ico" href="/favicon.ico" />', true),
  ["/favicon.ico"],
);
assert.deepEqual(
  extractIconHrefs('<LINK REL="shortcut icon" HREF=\'/f.ico\'>', true),
  ["/f.ico"],
);
assert.deepEqual(
  extractIconHrefs('<link rel="apple-touch-icon" href="/x.png">', true),
  [],
  "apple-touch-icon is not rel=icon",
);
assert.deepEqual(
  extractIconHrefs('<link rel="stylesheet" href="/a.css"><link rel="icon" href="/i.svg">', true),
  ["/i.svg"],
);

// JSX / route-object literal parsing
assert.deepEqual(
  extractIconHrefs('const meta = { rel: "icon", href: "/brand.svg" };', false),
  ["/brand.svg"],
);

// href -> candidate resolution
assert.deepEqual(resolveHrefCandidates("/favicon.ico", "index.html", true), [
  "public/favicon.ico",
  "favicon.ico",
]);
assert.deepEqual(resolveHrefCandidates("/images/LOGO white.png", "index.html", true), [
  "public/images/LOGO white.png",
  "images/LOGO white.png",
]);
assert.deepEqual(resolveHrefCandidates("/images/LOGO%20white.png", "index.html", true), [
  "public/images/LOGO white.png",
  "images/LOGO white.png",
]);
assert.deepEqual(resolveHrefCandidates("logo.png", "src/index.html", true), [
  "public/logo.png",
  "logo.png",
  "src/logo.png",
]);
assert.deepEqual(resolveHrefCandidates("/brand.svg", "src/root.tsx", false), [
  "public/brand.svg",
  "brand.svg",
]);

// External schemes and traversal name no project file
assert.deepEqual(resolveHrefCandidates("data:image/svg+xml,<svg/>", "index.html", true), []);
assert.deepEqual(resolveHrefCandidates("https://cdn.example/x.png", "index.html", true), []);
assert.deepEqual(resolveHrefCandidates("//cdn.example/x.png", "index.html", true), []);
assert.deepEqual(resolveHrefCandidates("../secret.png", "index.html", true), []);
assert.deepEqual(resolveHrefCandidates("a/../../secret.png", "index.html", true), []);

console.log("project-icon.check: ok");