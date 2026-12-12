import { extname } from "node:path";

// Project-icon resolution, modelled on t3code's ProjectFaviconResolver.
// Precedence: explicit .infinite.json iconPath > well-known files > icons a
// project declares in its source (<link rel="icon"> / route objects) > framework
// fallback. The same algorithm runs over local disk or over SFTP through IconFs.

export interface IconFs {
  stat(rel: string): Promise<number | null>;
  read(rel: string, maxBytes: number): Promise<Buffer | null>;
}

export interface ResolvedIcon {
  buf: Buffer;
  name: string;
}

const MAX_ICON_BYTES = 1024 * 1024;
const MAX_SOURCE_BYTES = 80 * 1024;
const MAX_CONFIG_BYTES = 16 * 1024;

export const WELL_KNOWN_ICON_CANDIDATES: readonly string[] = [
  "favicon.svg", "favicon.ico", "favicon.png",
  "public/favicon.svg", "public/favicon.ico", "public/favicon.png",
  "public/icon.svg", "public/icon.png", "public/icon.ico",
  "public/logo.svg", "public/logo.png", "public/logo192.png", "public/apple-touch-icon.png",
  "app/favicon.ico", "app/favicon.png", "app/favicon.svg",
  "app/icon.svg", "app/icon.png", "app/icon.ico",
  "src/app/favicon.ico", "src/app/favicon.png", "src/app/favicon.svg",
  "src/app/icon.svg", "src/app/icon.png", "src/app/icon.ico",
  "src/favicon.ico", "src/favicon.svg", "src/favicon.png",
  "static/favicon.ico", "static/favicon.png", "static/icon.svg", "static/icon.png",
  "assets/icon.svg", "assets/icon.png", "assets/logo.svg", "assets/logo.png",
  "assets/favicon.svg", "assets/favicon.png",
  "src/assets/icon.svg", "src/assets/icon.png", "src/assets/logo.svg", "src/assets/logo.png",
  ".idea/icon.svg", "Resources/AppIcon.icns", "AppIcon.icns",
  "icon.svg", "icon.png", "icon.ico", "logo.svg", "logo.png",
];

const ICON_SOURCE_FILES: readonly string[] = [
  "index.html", "public/index.html", "src/index.html",
  "app/routes/__root.tsx", "src/routes/__root.tsx",
  "app/root.tsx", "src/root.tsx",
];

const FRAMEWORK_FALLBACK_CANDIDATES: readonly string[] = ["web/favicon.png"];

const CONTENT_TYPES: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".icns": "image/icns",
};

export function iconContentType(name: string): string {
  return CONTENT_TYPES[extname(name).toLowerCase()] ?? "application/octet-stream";
}

function attrs(tag: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const m of tag.matchAll(re)) {
    const key = m[1].toLowerCase();
    if (!out.has(key)) out.set(key, m[3] ?? m[4] ?? m[5] ?? "");
  }
  return out;
}

// Pulls icon URLs from HTML <link rel="icon"> tags (document order) and from JS
// route-object literals `{ rel: "icon", href: "..." }`. Skips nothing here —
// schemes are filtered in resolveHrefCandidates.
export function extractIconHrefs(source: string, html: boolean): string[] {
  const hrefs: string[] = [];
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

// Turns a declared href into real project-relative file candidates. External
// schemes (data:, https:, //host) name no project file; `..` is rejected.
export function resolveHrefCandidates(href: string, sourceFile: string, html: boolean): string[] {
  const raw = href.trim();
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(raw)) return [];
  let clean = raw.replace(/^\/+/, "");
  try {
    clean = decodeURIComponent(clean);
  } catch {
    /* keep raw on bad escapes */
  }
  if (!clean || clean.includes("\0") || clean.split("/").includes("..")) return [];
  const candidates = [`public/${clean}`, clean];
  const slash = sourceFile.lastIndexOf("/");
  if (html && slash !== -1 && !raw.startsWith("/")) {
    candidates.push(`${sourceFile.slice(0, slash)}/${clean}`);
  }
  return candidates;
}

async function firstExistingFile(fs: IconFs, candidates: readonly string[]): Promise<string | null> {
  const settled = await Promise.all(
    candidates.map((c) =>
      fs
        .stat(c)
        .then((size) => (size === null ? null : { c, size }))
        .catch(() => null),
    ),
  );
  for (const hit of settled) {
    if (hit && hit.size <= MAX_ICON_BYTES) return hit.c;
  }
  return null;
}

async function load(fs: IconFs, rel: string | null): Promise<ResolvedIcon | null> {
  if (!rel) return null;
  const buf = await fs.read(rel, MAX_ICON_BYTES);
  return buf ? { buf, name: rel } : null;
}

export async function resolveProjectIcon(fs: IconFs): Promise<ResolvedIcon | null> {
  const config = await fs.read(".infinite.json", MAX_CONFIG_BYTES);
  if (config) {
    try {
      const parsed = JSON.parse(config.toString("utf8")) as { iconPath?: unknown };
      if (typeof parsed.iconPath === "string") {
        const hit = await firstExistingFile(fs, resolveHrefCandidates(parsed.iconPath, ".", false));
        const icon = await load(fs, hit);
        if (icon) return icon;
      }
    } catch {
      /* ignore malformed config, fall through */
    }
  }

  const wellKnown = await firstExistingFile(fs, WELL_KNOWN_ICON_CANDIDATES);
  if (wellKnown) {
    const icon = await load(fs, wellKnown);
    if (icon) return icon;
  }

  for (const sourceFile of ICON_SOURCE_FILES) {
    const size = await fs.stat(sourceFile);
    if (size === null) continue;
    const src = await fs.read(sourceFile, MAX_SOURCE_BYTES);
    if (!src) continue;
    const html = sourceFile.endsWith(".html");
    for (const href of extractIconHrefs(src.toString("utf8"), html)) {
      const hit = await firstExistingFile(fs, resolveHrefCandidates(href, sourceFile, html));
      const icon = await load(fs, hit);
      if (icon) return icon;
    }
  }

  const fallback = await firstExistingFile(fs, FRAMEWORK_FALLBACK_CANDIDATES);
  return load(fs, fallback);
}