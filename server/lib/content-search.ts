import { spawn } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

export interface ContentSearchOptions {
  regex?: boolean;
  caseSensitive?: boolean;
  maxMatches?: number;
  maxFiles?: number;
}

export interface ContentSearchMatch {
  line: number;
  column: number;
  text: string;
  match: string;
}

export interface ContentSearchFile {
  path: string;
  matches: ContentSearchMatch[];
}

export interface ContentSearchResult {
  files: ContentSearchFile[];
  totalMatches: number;
  truncated: boolean;
  engine: "ripgrep" | "node" | "grep" | "none";
}

export const DEFAULT_MAX_MATCHES = 500;
export const DEFAULT_MAX_FILES = 100;

const MAX_SNIPPET_LENGTH = 320;
const MAX_FALLBACK_FILE_BYTES = 1024 * 1024;
const MAX_RG_STDOUT_BYTES = 4 * 1024 * 1024;

const IGNORE_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  "vendor",
  "target",
]);

function normalizeRelativePath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\.\//, "");
}

function byteOffsetToStringIndex(text: string, byteOffset: number): number {
  if (byteOffset <= 0) return 0;
  const buf = Buffer.from(text, "utf8");
  if (byteOffset >= buf.length) return text.length;
  return buf.subarray(0, byteOffset).toString("utf8").length;
}

function clipMatchLine(
  text: string,
  start: number,
  matchLength: number,
): { text: string; column: number } {
  const safeStart = Math.max(0, Math.min(start, text.length));
  if (text.length <= MAX_SNIPPET_LENGTH) {
    return { text, column: safeStart + 1 };
  }
  const matchEnd = Math.min(text.length, safeStart + Math.max(1, matchLength));
  let windowStart = Math.max(0, safeStart - 100);
  // Keep the whole match visible when it is short enough.
  if (matchEnd - windowStart > MAX_SNIPPET_LENGTH) {
    windowStart = Math.max(0, matchEnd - MAX_SNIPPET_LENGTH + 1);
  }
  const prefix = windowStart > 0 ? "…" : "";
  const windowEnd = Math.min(
    text.length,
    windowStart + MAX_SNIPPET_LENGTH - prefix.length,
  );
  const suffix = windowEnd < text.length ? "…" : "";
  const clipped = `${prefix}${text.slice(windowStart, windowEnd)}${suffix}`;
  return {
    text: clipped,
    column: safeStart - windowStart + prefix.length + 1,
  };
}

export function parseRgJsonOutput(
  stdout: string,
  options: ContentSearchOptions = {},
): ContentSearchResult {
  const maxMatches = options.maxMatches ?? DEFAULT_MAX_MATCHES;
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const filesMap = new Map<string, ContentSearchFile>();
  let totalMatches = 0;
  let truncated = false;

  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("{")) continue;
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg?.type !== "match") continue;
    const data = msg.data;
    const rawPath = data?.path?.text;
    const lineNumber = data?.line_number;
    const rawText = data?.lines?.text;
    if (
      typeof rawPath !== "string" ||
      typeof lineNumber !== "number" ||
      lineNumber < 1 ||
      typeof rawText !== "string"
    ) {
      continue;
    }
    const path = normalizeRelativePath(rawPath);
    const fullLine = rawText.replace(/\r?\n$/, "");
    const submatches: any[] = Array.isArray(data?.submatches)
      ? data.submatches
      : [];
    if (submatches.length === 0) continue;

    for (const sub of submatches) {
      if (totalMatches >= maxMatches) {
        truncated = true;
        break;
      }
      let file = filesMap.get(path);
      if (!file) {
        if (filesMap.size >= maxFiles) {
          truncated = true;
          break;
        }
        file = { path, matches: [] };
        filesMap.set(path, file);
      }
      const startByte =
        typeof sub?.start === "number" ? sub.start : 0;
      const endByte =
        typeof sub?.end === "number"
          ? sub.end
          : startByte + (typeof sub?.match?.text === "string" ? sub.match.text.length : 0);
      const startChar = byteOffsetToStringIndex(rawText, startByte);
      const endChar = byteOffsetToStringIndex(rawText, endByte);
      const matchText =
        typeof sub?.match?.text === "string"
          ? sub.match.text
          : rawText.slice(startChar, endChar);
      const clipped = clipMatchLine(
        fullLine,
        startChar,
        Math.max(1, endChar - startChar),
      );
      file.matches.push({
        line: lineNumber,
        column: clipped.column,
        text: clipped.text,
        match: matchText,
      });
      totalMatches += 1;
    }
  }

  const files = [...filesMap.values()].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of files) {
    file.matches.sort((a, b) => a.line - b.line || a.column - b.column);
  }
  return {
    files,
    totalMatches,
    truncated,
    engine: "ripgrep",
  };
}

function findFirstMatch(
  text: string,
  query: string,
  options: ContentSearchOptions,
): { index: number; match: string } | null {
  if (options.regex) {
    const re = new RegExp(query, options.caseSensitive ? "" : "i");
    const match = re.exec(text);
    if (!match) return null;
    return { index: match.index, match: match[0] ?? "" };
  }
  if (options.caseSensitive) {
    const index = text.indexOf(query);
    return index === -1 ? null : { index, match: query };
  }
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index === -1) return null;
  return { index, match: text.slice(index, index + query.length) };
}

export function parseGrepOutput(
  stdout: string,
  query: string,
  options: ContentSearchOptions = {},
): ContentSearchResult {
  const maxMatches = options.maxMatches ?? DEFAULT_MAX_MATCHES;
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const filesMap = new Map<string, ContentSearchFile>();
  let totalMatches = 0;
  let truncated = false;

  for (const rawLine of stdout.split(/\r?\n/)) {
    if (!rawLine) continue;
    const parsed = /^(.*?):(\d+):(.*)$/.exec(rawLine);
    if (!parsed) continue;
    const lineNumber = Number.parseInt(parsed[2], 10);
    const text = parsed[3].replace(/\r$/, "");
    if (!Number.isFinite(lineNumber) || lineNumber < 1) continue;
    const found = findFirstMatch(text, query, options);
    if (!found) continue;
    if (totalMatches >= maxMatches) {
      truncated = true;
      break;
    }
    const path = normalizeRelativePath(parsed[1]);
    let file = filesMap.get(path);
    if (!file) {
      if (filesMap.size >= maxFiles) {
        truncated = true;
        break;
      }
      file = { path, matches: [] };
      filesMap.set(path, file);
    }
    const clipped = clipMatchLine(
      text,
      found.index,
      Math.max(1, found.match.length),
    );
    file.matches.push({
      line: lineNumber,
      column: clipped.column,
      text: clipped.text,
      match: found.match,
    });
    totalMatches += 1;
  }

  const files = [...filesMap.values()].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of files) {
    file.matches.sort((a, b) => a.line - b.line || a.column - b.column);
  }
  return {
    files,
    totalMatches,
    truncated,
    engine: "grep",
  };
}

export async function searchContentWithNode(
  baseDir: string,
  query: string,
  options: ContentSearchOptions = {},
): Promise<ContentSearchResult> {
  const maxMatches = options.maxMatches ?? DEFAULT_MAX_MATCHES;
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const results: ContentSearchFile[] = [];
  const byPath = new Map<string, ContentSearchFile>();
  let totalMatches = 0;
  let truncated = false;
  const regex = options.regex
    ? new RegExp(query, options.caseSensitive ? "" : "i")
    : null;
  const needle = options.caseSensitive ? query : query.toLowerCase();

  const walk = async (dirAbs: string, rel: string): Promise<void> => {
    if (totalMatches >= maxMatches || results.length >= maxFiles) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = await readdir(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (totalMatches >= maxMatches || results.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (entry.name.startsWith(".")) continue;
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      const absPath = join(dirAbs, entry.name);
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name)) continue;
        await walk(absPath, relPath);
        continue;
      }
      if (!entry.isFile()) continue;
      let size = 0;
      try {
        size = (await stat(absPath)).size;
      } catch {
        continue;
      }
      if (size === 0 || size > MAX_FALLBACK_FILE_BYTES) continue;
      let buf: Buffer;
      try {
        buf = await readFile(absPath);
      } catch {
        continue;
      }
      if (buf.subarray(0, 8192).includes(0)) continue;
      const text = buf.toString("utf8");
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        if (!lineText) continue;
        let index = -1;
        let matchText = "";
        if (regex) {
          const match = regex.exec(lineText);
          if (!match) continue;
          index = match.index;
          matchText = match[0] ?? "";
        } else {
          if (options.caseSensitive) {
            index = lineText.indexOf(needle);
          } else {
            index = lineText.toLowerCase().indexOf(needle);
          }
          if (index === -1) continue;
          matchText = lineText.slice(index, index + query.length);
        }
        if (totalMatches >= maxMatches) {
          truncated = true;
          return;
        }
        let file = byPath.get(relPath);
        if (!file) {
          if (results.length >= maxFiles) {
            truncated = true;
            return;
          }
          file = { path: relPath, matches: [] };
          byPath.set(relPath, file);
          results.push(file);
        }
        const clipped = clipMatchLine(
          lineText,
          index,
          Math.max(1, matchText.length),
        );
        file.matches.push({
          line: i + 1,
          column: clipped.column,
          text: clipped.text,
          match: matchText,
        });
        totalMatches += 1;
      }
    }
  };

  await walk(baseDir, "");
  return {
    files: results,
    totalMatches,
    truncated,
    engine: "node",
  };
}

export function buildRgArgs(
  query: string,
  options: ContentSearchOptions = {},
  target = ".",
): string[] {
  const args = [
    "--json",
    "--no-messages",
    "--color=never",
    "--max-filesize",
    "2M",
  ];
  args.push(options.caseSensitive ? "--case-sensitive" : "--ignore-case");
  if (!options.regex) args.push("--fixed-strings");
  for (const dirName of IGNORE_DIRS) {
    args.push("--glob", `!**/${dirName}/**`);
  }
  args.push("-e", query, target);
  return args;
}

function runRg(
  cwd: string,
  args: string[],
): Promise<{
  stdout: string;
  stderr: string;
  code: number | null;
  missing: boolean;
  overflow: boolean;
}> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn("rg", args, {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      resolve({
        stdout: "",
        stderr: err.message,
        code: null,
        missing: err.code === "ENOENT",
        overflow: false,
      });
      return;
    }
    const chunks: Buffer[] = [];
    let stderr = "";
    let size = 0;
    let overflow = false;
    let settled = false;
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      resolve({
        stdout: Buffer.concat(chunks).toString("utf8"),
        stderr,
        code,
        missing: false,
        overflow,
      });
    };
    child.stdout?.on("data", (chunk: Buffer) => {
      if (overflow) return;
      const remaining = MAX_RG_STDOUT_BYTES - size;
      if (chunk.length > remaining) {
        if (remaining > 0) {
          chunks.push(chunk.subarray(0, remaining));
          size += remaining;
        }
        overflow = true;
        child.kill("SIGKILL");
        return;
      }
      chunks.push(chunk);
      size += chunk.length;
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 8192) stderr += chunk.toString("utf8");
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (settled) return;
      if (error.code === "ENOENT") {
        settled = true;
        resolve({
          stdout: "",
          stderr: error.message,
          code: null,
          missing: true,
          overflow: false,
        });
        return;
      }
      stderr = stderr || error.message;
      finish(null);
    });
    child.on("close", (code) => finish(code));
  });
}

export async function searchContentLocal(
  baseDir: string,
  query: string,
  options: ContentSearchOptions = {},
): Promise<ContentSearchResult> {
  const result = await runRg(baseDir, buildRgArgs(query, options));
  if (result.missing) {
    return searchContentWithNode(baseDir, query, options);
  }
  if (result.code === 2 && !result.stdout.trim()) {
    throw new Error(result.stderr.trim() || "ripgrep failed");
  }
  const parsed = parseRgJsonOutput(result.stdout, options);
  if (result.overflow) parsed.truncated = true;
  return parsed;
}

function quoteShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildRemoteSearchCommand(input: {
  directory: string;
  query: string;
  regex?: boolean;
  caseSensitive?: boolean;
}): string {
  const dir = quoteShellArg(input.directory);
  const pattern = quoteShellArg(input.query);
  const rgFlags = [
    "--json",
    "--no-messages",
    "--color=never",
    "--max-filesize",
    "2M",
    input.caseSensitive ? "--case-sensitive" : "--ignore-case",
    ...(input.regex ? [] : ["--fixed-strings"]),
    ...[...IGNORE_DIRS].map(
      (dirName) => `--glob=${quoteShellArg(`!**/${dirName}/**`)}`,
    ),
  ];
  const grepFlags = [
    "-rnI",
    ...(input.caseSensitive ? [] : ["-i"]),
    input.regex ? "-E" : "-F",
    ...[...IGNORE_DIRS].map((dirName) => `--exclude-dir=${dirName}`),
    `--exclude-dir=${quoteShellArg(".*")}`,
    `--exclude=${quoteShellArg(".*")}`,
  ];
  const rgPart = `rg ${rgFlags.join(" ")} -e ${pattern} . | head -n 6000`;
  const grepPart = `grep ${grepFlags.join(" ")} -e ${pattern} . | head -n 6000`;
  return (
    `cd -- ${dir} && ` +
    `if command -v rg >/dev/null 2>&1; then ${rgPart}; else ${grepPart}; fi`
  );
}

export function parseRemoteSearchOutput(
  stdout: string,
  query: string,
  options: ContentSearchOptions = {},
): ContentSearchResult {
  const trimmed = stdout.trimStart();
  if (trimmed.startsWith("{")) {
    return parseRgJsonOutput(stdout, options);
  }
  return parseGrepOutput(stdout, query, options);
}
