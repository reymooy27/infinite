import { extname } from "node:path";

// Project-icon resolution, modelled on t3code's ProjectFaviconResolver.
// Precedence: explicit .infinite.json iconPath > well-known files > icons a
// project declares in its source (<link rel="icon"> / route objects) > framework
// fallback > the same checks inside monorepo child dirs (apps/*, packages/*).
// The same algorithm runs over local disk or over SFTP through IconFs.

export interface IconFs {
  statFile(rel: string): Promise<number | null>;
  read(rel: string, maxBytes: number): Promise<Buffer | null>;
  listDirs(rel: string): Promise<string[]>;
  isDir(rel: string): Promise<boolean>;
}

export interface ResolvedIcon {
  buf: Buffer;
  name: string;
}

const MAX_ICON_BYTES = 1024 * 1024;
const MAX_SOURCE_BYTES = 80 * 1024;
const MAX_CONFIG_BYTES = 16 * 1024;
const MAX_CHILD_ROOTS = 24;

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

const CONTAINER_DIRS: readonly string[] = ["apps", "packages"];
const COMMON_APP_DIRS: readonly string[] = [
  "web", "client", "frontend", "mobile", "dashboard", "ui", "site", "www",
];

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
// route-object literals `{ rel: "icon", href: "..." }`. Schemes are filtered in
// resolveHrefCandidates.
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

// Turns a declared href into project-relative file candidates (scoped to a
// source root, before any monorepo prefix is applied).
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

function scoped(prefix: string, rel: string): string {
  return prefix ? `${prefix}/${rel}` : rel;
}

async function firstExistingFile(fs: IconFs, candidates: readonly string[]): Promise<string | null> {
  const settled = await Promise.all(
    candidates.map((c) =>
      fs
        .statFile(c)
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

async function resolveInDir(fs: IconFs, prefix: string): Promise<ResolvedIcon | null> {
  const wellKnown = await firstExistingFile(
    fs,
    WELL_KNOWN_ICON_CANDIDATES.map((c) => scoped(prefix, c)),
  );
  if (wellKnown) {
    const icon = await load(fs, wellKnown);
    if (icon) return icon;
  }

  for (const sourceFile of ICON_SOURCE_FILES) {
    const rel = scoped(prefix, sourceFile);
    if ((await fs.statFile(rel)) === null) continue;
    const src = await fs.read(rel, MAX_SOURCE_BYTES);
    if (!src) continue;
    const html = sourceFile.endsWith(".html");
    for (const href of extractIconHrefs(src.toString("utf8"), html)) {
      const candidates = resolveHrefCandidates(href, sourceFile, html).map((c) => scoped(prefix, c));
      const icon = await load(fs, await firstExistingFile(fs, candidates));
      if (icon) return icon;
    }
  }

  const fallback = await firstExistingFile(
    fs,
    FRAMEWORK_FALLBACK_CANDIDATES.map((c) => scoped(prefix, c)),
  );
  return load(fs, fallback);
}

// Monorepo roots to try when the project root yields nothing: children of
// apps/ and packages/, then a few conventional single-app folders.
async function childRoots(fs: IconFs): Promise<string[]> {
  const roots: string[] = [];
  for (const container of CONTAINER_DIRS) {
    for (const child of (await fs.listDirs(container)).sort()) {
      roots.push(`${container}/${child}`);
    }
  }
  for (const dir of COMMON_APP_DIRS) {
    if (await fs.isDir(dir)) roots.push(dir);
  }
  return [...new Set(roots)].slice(0, MAX_CHILD_ROOTS);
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

  const root = await resolveInDir(fs, "");
  if (root) return root;

  for (const prefix of await childRoots(fs)) {
    const icon = await resolveInDir(fs, prefix);
    if (icon) return icon;
  }
  return null;
}