import { randomUUID } from "node:crypto";

export type DiffFileStatus = "modified" | "added" | "deleted" | "renamed" | "binary";

export interface DiffHunk {
  id: string;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
  additions: number;
  deletions: number;
}

export interface DiffFile {
  path: string;
  oldPath: string | null;
  status: DiffFileStatus;
  binary: boolean;
  renamed: boolean;
  isNew: boolean;
  isDeleted: boolean;
  headerLines: string[];
  hunks: DiffHunk[];
}

function cleanDiffPath(raw: string) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return trimmed;
}

function stripDiffPrefix(raw: string, prefix: "a/" | "b/") {
  const value = cleanDiffPath(raw);
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

function parseDiffGitPaths(rest: string): { oldPath: string | null; newPath: string } | null {
  const index = rest.lastIndexOf(" b/");
  if (index === -1) return null;
  const oldPart = rest.slice(0, index);
  const newPart = rest.slice(index + 1);
  return {
    oldPath: stripDiffPrefix(oldPart, "a/"),
    newPath: stripDiffPrefix(newPart, "b/"),
  };
}

export function parseUnifiedDiff(diff: string): DiffFile[] {
  const text = diff.replace(/\r\n/g, "\n");
  if (!text.trim()) return [];

  const lines = text.split("\n");
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let currentHunk: DiffHunk | null = null;
  let oldRemaining = 0;
  let newRemaining = 0;

  const finishHunk = () => {
    if (current && currentHunk) current.hunks.push(currentHunk);
    currentHunk = null;
    oldRemaining = 0;
    newRemaining = 0;
  };

  const finishFile = () => {
    finishHunk();
    if (!current) return;
    if (current.binary) current.status = "binary";
    else if (current.renamed) current.status = "renamed";
    else if (current.isNew) current.status = "added";
    else if (current.isDeleted) current.status = "deleted";
    else current.status = "modified";
    if (!current.path && current.oldPath) current.path = current.oldPath;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith("diff --git ")) {
      finishFile();
      const parsed = parseDiffGitPaths(line.slice("diff --git ".length));
      current = {
        path: parsed?.newPath ?? "",
        oldPath: parsed?.oldPath ?? null,
        status: "modified",
        binary: false,
        renamed: false,
        isNew: false,
        isDeleted: false,
        headerLines: [line],
        hunks: [],
      };
      files.push(current);
      continue;
    }

    if (!current) continue;

    if (currentHunk) {
      // "\ No newline at end of file" never consumes line counts and can
      // appear even after the final counted line.
      if (line.startsWith("\\")) {
        currentHunk.lines.push(line);
        continue;
      }
      if (oldRemaining <= 0 && newRemaining <= 0) {
        finishHunk();
        i--;
        continue;
      }
      if (line.startsWith("+")) {
        currentHunk.lines.push(line);
        currentHunk.additions += 1;
        newRemaining -= 1;
        continue;
      }
      if (line.startsWith("-")) {
        currentHunk.lines.push(line);
        currentHunk.deletions += 1;
        oldRemaining -= 1;
        continue;
      }
      if (line.startsWith(" ")) {
        currentHunk.lines.push(line);
        oldRemaining -= 1;
        newRemaining -= 1;
        continue;
      }
      if (line === "" && oldRemaining > 0 && newRemaining > 0) {
        currentHunk.lines.push(" ");
        oldRemaining -= 1;
        newRemaining -= 1;
        continue;
      }
      finishHunk();
      i--;
      continue;
    }

    if (line.startsWith("@@ ")) {
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!match) continue;
      const oldLines = match[2] === undefined ? 1 : Number(match[2]);
      const newLines = match[4] === undefined ? 1 : Number(match[4]);
      currentHunk = {
        id: `h${current.hunks.length}`,
        header: line,
        oldStart: Number(match[1]),
        oldLines,
        newStart: Number(match[3]),
        newLines,
        lines: [],
        additions: 0,
        deletions: 0,
      };
      oldRemaining = oldLines;
      newRemaining = newLines;
      continue;
    }

    // Header lines only belong to the file preamble; anything after hunks is
    // ignored (except a following `diff --git`, handled above).
    if (current.hunks.length > 0) continue;
    if (line === "") continue;

    current.headerLines.push(line);
    if (line.startsWith("new file mode")) current.isNew = true;
    if (line.startsWith("deleted file mode")) current.isDeleted = true;
    if (line.startsWith("rename from ")) {
      current.oldPath = cleanDiffPath(line.slice("rename from ".length));
      current.renamed = true;
    }
    if (line.startsWith("rename to ")) {
      current.path = cleanDiffPath(line.slice("rename to ".length));
      current.renamed = true;
    }
    if (line.startsWith("Binary files ") || line === "GIT binary patch") {
      current.binary = true;
    }
    if (line.startsWith("--- ")) {
      const raw = line.slice(4);
      if (cleanDiffPath(raw) === "/dev/null") {
        current.oldPath = null;
        current.isNew = true;
      } else if (!current.renamed) {
        current.oldPath = stripDiffPrefix(raw, "a/");
      }
    }
    if (line.startsWith("+++ ")) {
      const raw = line.slice(4);
      if (cleanDiffPath(raw) === "/dev/null") {
        current.isDeleted = true;
      } else if (!current.renamed) {
        current.path = stripDiffPrefix(raw, "b/");
      }
    }
  }

  finishFile();
  return files;
}

export function buildPatchForHunks(file: DiffFile, hunkIds: string[]): string {
  const wanted = new Set(hunkIds);
  const hunks = file.hunks.filter((hunk) => wanted.has(hunk.id));
  if (hunks.length === 0) return "";
  const header = file.headerLines.filter((line) => !line.startsWith("@@ ")).join("\n");
  const body = hunks
    .map((hunk) => `${hunk.header}\n${hunk.lines.join("\n")}`)
    .join("\n");
  return `${header}\n${body}\n`;
}

export function buildApplyPatchScript(
  patch: string,
  options: { reverse?: boolean; cached?: boolean } = {},
) {
  const delimiter = `INFINITE_PATCH_${randomUUID().replace(/-/g, "")}`;
  const args = ["git", "apply", "--whitespace=nowarn"];
  if (options.reverse) args.push("--reverse");
  if (options.cached) args.push("--cached");
  const normalized = patch.endsWith("\n") ? patch : `${patch}\n`;
  return `${args.join(" ")} - <<'${delimiter}'\n${normalized}${delimiter}\n`;
}
