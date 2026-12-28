import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { delimiter, join } from "node:path";

export type DiagnosticSeverity = "error" | "warning" | "info" | "hint";

export interface DiagnosticItem {
  path: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  severity: DiagnosticSeverity;
  message: string;
  source: string;
  code?: string;
}

export type DiagnosticSourceName = "typescript" | "eslint" | "ruff";

export interface DiagnosticSourceStatus {
  name: string;
  status: "ok" | "error" | "timeout" | "unavailable";
  count: number;
  durationMs?: number;
  message?: string;
}

export interface DiagnosticsResult {
  diagnostics: DiagnosticItem[];
  sources: DiagnosticSourceStatus[];
  truncated: boolean;
  generatedAt: string;
  durationMs: number;
}

export interface DiagnosticsOptions {
  maxDiagnostics?: number;
  timeoutMs?: number;
}

export const DEFAULT_MAX_DIAGNOSTICS = 500;
export const DEFAULT_TOOL_TIMEOUT_MS = 60_000;
export const REMOTE_SECTION_PREFIX = "\x1e@@INFINITE_SECTION:";
export const REMOTE_UNAVAILABLE_MARKER = "\x1e@@INFINITE_UNAVAILABLE@@";

const MAX_TOOL_OUTPUT = 4 * 1024 * 1024;
const ESLINT_CONFIG_FILES = [
  "eslint.config.js",
  "eslint.config.mjs",
  "eslint.config.cjs",
  "eslint.config.ts",
  ".eslintrc",
  ".eslintrc.json",
  ".eslintrc.js",
  ".eslintrc.cjs",
  ".eslintrc.yml",
  ".eslintrc.yaml",
];
const PYTHON_SIGNAL_FILES = [
  "pyproject.toml",
  "ruff.toml",
  ".ruff.toml",
  "requirements.txt",
  "setup.py",
];

interface ParsedDiagnostics {
  diagnostics: DiagnosticItem[];
  truncated: boolean;
}

interface ToolProcessResult {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
  overflow: boolean;
  spawnError: NodeJS.ErrnoException | null;
}

interface SourceRun {
  source: DiagnosticSourceStatus;
  diagnostics: DiagnosticItem[];
  truncated: boolean;
}

function normalizeDiagnosticPath(raw: string, baseDir?: string): string {
  let p = raw.trim().replace(/\\/g, "/");
  if (p.startsWith("file://")) {
    try {
      p = decodeURIComponent(p.slice("file://".length)).replace(/\\/g, "/");
    } catch {
      p = p.slice("file://".length).replace(/\\/g, "/");
    }
  }
  const base = baseDir?.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (base) {
    if (p === base) p = "";
    else if (p.startsWith(`${base}/`)) p = p.slice(base.length + 1);
  }
  return p.replace(/^\.\//, "");
}

const SEVERITY_RANK: Record<DiagnosticSeverity, number> = {
  error: 0,
  warning: 1,
  info: 2,
  hint: 3,
};

function compareDiagnostics(a: DiagnosticItem, b: DiagnosticItem): number {
  return (
    a.path.localeCompare(b.path) ||
    a.line - b.line ||
    a.column - b.column ||
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    a.message.localeCompare(b.message)
  );
}

function finalizeDiagnostics(
  diagnostics: DiagnosticItem[],
  maxDiagnostics: number,
): ParsedDiagnostics {
  const sorted = [...diagnostics].sort(compareDiagnostics);
  const truncated = sorted.length > maxDiagnostics;
  return {
    diagnostics: truncated ? sorted.slice(0, maxDiagnostics) : sorted,
    truncated,
  };
}

function parsePositiveInt(value: unknown, fallback = 1): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : fallback;
}

export function parseTscOutput(
  stdout: string,
  options: { baseDir?: string; maxDiagnostics?: number } = {},
): ParsedDiagnostics {
  const maxDiagnostics = options.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS;
  const diagnostics: DiagnosticItem[] = [];

  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    // Classic format: src/app.ts:12:5 - error TS2322: message
    let match =
      /^(.+?):(\d+):(\d+)\s+-\s+(error|warning)\s+(TS\d+):\s*(.*)$/.exec(line);
    if (match) {
      const path = normalizeDiagnosticPath(match[1], options.baseDir);
      if (!path) continue;
      diagnostics.push({
        path,
        line: parsePositiveInt(Number.parseInt(match[2], 10)),
        column: parsePositiveInt(Number.parseInt(match[3], 10)),
        severity: match[4] as DiagnosticSeverity,
        code: match[5],
        message: match[6].trim(),
        source: "typescript",
      });
      continue;
    }

    // Cross-platform format: src/app.ts(12,5): error TS2322: message
    match =
      /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s*(.*)$/.exec(line);
    if (match) {
      const path = normalizeDiagnosticPath(match[1], options.baseDir);
      if (!path) continue;
      diagnostics.push({
        path,
        line: parsePositiveInt(Number.parseInt(match[2], 10)),
        column: parsePositiveInt(Number.parseInt(match[3], 10)),
        severity: match[4] as DiagnosticSeverity,
        code: match[5],
        message: match[6].trim(),
        source: "typescript",
      });
      continue;
    }

    // Global errors without a file location.
    match = /^(error|warning)\s+(TS\d+):\s*(.*)$/.exec(line);
    if (match) {
      diagnostics.push({
        path: "tsconfig.json",
        line: 1,
        column: 1,
        severity: match[1] as DiagnosticSeverity,
        code: match[2],
        message: match[3].trim(),
        source: "typescript",
      });
    }
  }

  return finalizeDiagnostics(diagnostics, maxDiagnostics);
}

function extractJsonArray(text: string, label: string): unknown[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const start = trimmed.indexOf("[");
  const end = trimmed.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`Invalid ${label} JSON output`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    throw new Error(`Invalid ${label} JSON output`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid ${label} JSON output`);
  }
  return parsed;
}

export function parseEslintJson(
  stdout: string,
  options: { baseDir?: string; maxDiagnostics?: number } = {},
): ParsedDiagnostics {
  const maxDiagnostics = options.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS;
  const diagnostics: DiagnosticItem[] = [];
  const files = extractJsonArray(stdout, "ESLint");

  for (const file of files) {
    if (!file || typeof file !== "object") continue;
    const entry = file as {
      filePath?: unknown;
      messages?: unknown;
    };
    if (typeof entry.filePath !== "string") continue;
    const path = normalizeDiagnosticPath(entry.filePath, options.baseDir);
    if (!path) continue;
    if (!Array.isArray(entry.messages)) continue;

    for (const rawMessage of entry.messages) {
      if (!rawMessage || typeof rawMessage !== "object") continue;
      const msg = rawMessage as {
        line?: unknown;
        column?: unknown;
        endLine?: unknown;
        endColumn?: unknown;
        severity?: unknown;
        message?: unknown;
        ruleId?: unknown;
        fatal?: unknown;
      };
      const message = typeof msg.message === "string" ? msg.message.trim() : "";
      if (!message) continue;
      const fatal = Boolean(msg.fatal);
      const severity: DiagnosticSeverity = fatal
        ? "error"
        : msg.severity === 2
          ? "error"
          : msg.severity === 1
            ? "warning"
            : "info";
      const item: DiagnosticItem = {
        path,
        line: parsePositiveInt(msg.line),
        column: parsePositiveInt(msg.column),
        severity,
        message,
        source: "eslint",
      };
      if (typeof msg.ruleId === "string" && msg.ruleId) {
        item.code = msg.ruleId;
      } else if (fatal) {
        item.code = "fatal";
      }
      if (typeof msg.endLine === "number" && msg.endLine >= 1) {
        item.endLine = Math.floor(msg.endLine);
      }
      if (typeof msg.endColumn === "number" && msg.endColumn >= 1) {
        item.endColumn = Math.floor(msg.endColumn);
      }
      diagnostics.push(item);
    }
  }

  return finalizeDiagnostics(diagnostics, maxDiagnostics);
}

export function parseRuffJson(
  stdout: string,
  options: { baseDir?: string; maxDiagnostics?: number } = {},
): ParsedDiagnostics {
  const maxDiagnostics = options.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS;
  const diagnostics: DiagnosticItem[] = [];
  const entries = extractJsonArray(stdout, "Ruff");

  for (const rawEntry of entries) {
    if (!rawEntry || typeof rawEntry !== "object") continue;
    const entry = rawEntry as {
      filename?: unknown;
      code?: unknown;
      message?: unknown;
      location?: { row?: unknown; column?: unknown };
      end_location?: { row?: unknown; column?: unknown };
    };
    if (typeof entry.filename !== "string") continue;
    const path = normalizeDiagnosticPath(entry.filename, options.baseDir);
    if (!path) continue;
    const message = typeof entry.message === "string" ? entry.message.trim() : "";
    if (!message) continue;
    const code = typeof entry.code === "string" ? entry.code : undefined;
    const severity: DiagnosticSeverity =
      code && code.startsWith("W") ? "warning" : "error";
    const item: DiagnosticItem = {
      path,
      line: parsePositiveInt(entry.location?.row),
      column: parsePositiveInt(entry.location?.column),
      severity,
      message,
      source: "ruff",
    };
    if (code) item.code = code;
    const endLine = entry.end_location?.row;
    const endColumn = entry.end_location?.column;
    if (typeof endLine === "number" && endLine >= 1) {
      item.endLine = Math.floor(endLine);
    }
    if (typeof endColumn === "number" && endColumn >= 1) {
      item.endColumn = Math.floor(endColumn);
    }
    diagnostics.push(item);
  }

  return finalizeDiagnostics(diagnostics, maxDiagnostics);
}

function quoteShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildRemoteDiagnosticsCommand(input: {
  directory: string;
}): string {
  const dir = quoteShellArg(input.directory);
  const marker = (name: string) =>
    `printf '\\036@@INFINITE_SECTION:${name}\\n'`;
  const unavailable = `printf '\\036@@INFINITE_UNAVAILABLE@@\\n'`;
  const tscSection = [
    "if [ -x node_modules/.bin/tsc ]; then",
    "./node_modules/.bin/tsc --noEmit --pretty false 2>&1 | head -n 4000;",
    "elif command -v tsc >/dev/null 2>&1; then",
    "tsc --noEmit --pretty false 2>&1 | head -n 4000;",
    "else",
    `${unavailable};`,
    "fi",
  ].join(" ");
  const eslintConfigCheck = [
    ...ESLINT_CONFIG_FILES.map((file) => `[ -f ${file} ]`),
    `grep -q '"eslintConfig"' package.json 2>/dev/null`,
  ].join(" || ");
  const eslintSection = [
    `if [ -x node_modules/.bin/eslint ] && { ${eslintConfigCheck}; }; then`,
    "./node_modules/.bin/eslint . --format json 2>/dev/null | head -c 2000000;",
    "else",
    `${unavailable};`,
    "fi",
  ].join(" ");
  const ruffCheck = [
    "command -v ruff >/dev/null 2>&1",
    "&& {",
    ...PYTHON_SIGNAL_FILES.map((file) => `[ -f ${file} ] ||`),
    "ls *.py >/dev/null 2>&1; }",
  ].join(" ");
  const ruffSection = [
    `if ${ruffCheck}; then`,
    "ruff check --output-format json . 2>/dev/null | head -c 2000000;",
    "else",
    `${unavailable};`,
    "fi",
  ].join(" ");

  return [
    `cd -- ${dir} || exit 1`,
    marker("typescript"),
    tscSection,
    marker("eslint"),
    eslintSection,
    marker("ruff"),
    ruffSection,
    marker("end"),
  ].join("; ");
}

function unavailableSource(name: string, message: string): SourceRun {
  return {
    source: { name, status: "unavailable", count: 0, message },
    diagnostics: [],
    truncated: false,
  };
}

function combineRuns(
  runs: SourceRun[],
  maxDiagnostics: number,
): { diagnostics: DiagnosticItem[]; sources: DiagnosticSourceStatus[]; truncated: boolean } {
  const all = runs.flatMap((run) => run.diagnostics);
  const truncatedByRuns = runs.some((run) => run.truncated);
  const finalized = finalizeDiagnostics(all, maxDiagnostics);
  return {
    diagnostics: finalized.diagnostics,
    sources: runs.map((run) => run.source),
    truncated: truncatedByRuns || finalized.truncated,
  };
}

export function parseRemoteDiagnosticsOutput(
  stdout: string,
  options: { baseDir?: string; maxDiagnostics?: number } = {},
): { diagnostics: DiagnosticItem[]; sources: DiagnosticSourceStatus[]; truncated: boolean } {
  const maxDiagnostics = options.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS;
  const sections = new Map<string, string[]>();
  let current: string | null = null;

  for (const rawLine of stdout.split(/\r?\n/)) {
    if (rawLine.startsWith(REMOTE_SECTION_PREFIX)) {
      current = rawLine.slice(REMOTE_SECTION_PREFIX.length).trim();
      sections.set(current, []);
      continue;
    }
    if (current && current !== "end") {
      sections.get(current)?.push(rawLine);
    }
  }

  const runs: SourceRun[] = [];
  for (const [name, lines] of sections) {
    if (name === "end") continue;
    if (name !== "typescript" && name !== "eslint" && name !== "ruff") continue;
    const body = lines.join("\n");
    if (body.trim() === REMOTE_UNAVAILABLE_MARKER) {
      runs.push(unavailableSource(name, `${name} not available on remote host`));
      continue;
    }
    try {
      const parsed =
        name === "typescript"
          ? parseTscOutput(body, { baseDir: options.baseDir, maxDiagnostics })
          : name === "eslint"
            ? parseEslintJson(body, { baseDir: options.baseDir, maxDiagnostics })
            : parseRuffJson(body, { baseDir: options.baseDir, maxDiagnostics });
      runs.push({
        source: { name, status: "ok", count: parsed.diagnostics.length },
        diagnostics: parsed.diagnostics,
        truncated: parsed.truncated,
      });
    } catch (error) {
      runs.push({
        source: {
          name,
          status: "error",
          count: 0,
          message: error instanceof Error ? error.message : "Parse failed",
        },
        diagnostics: [],
        truncated: false,
      });
    }
  }

  return combineRuns(runs, maxDiagnostics);
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveLocalBin(baseDir: string, name: string): Promise<string | null> {
  const names =
    process.platform === "win32" ? [`${name}.cmd`, `${name}.exe`, name] : [name];
  const localBinDir = join(baseDir, "node_modules", ".bin");
  for (const candidate of names) {
    const full = join(localBinDir, candidate);
    if (await isExecutable(full)) return full;
  }
  const pathEntries = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const dir of pathEntries) {
    for (const candidate of names) {
      const full = join(dir, candidate);
      if (await isExecutable(full)) return full;
    }
  }
  return null;
}

async function hasTsConfig(baseDir: string): Promise<boolean> {
  return (
    (await exists(join(baseDir, "tsconfig.json"))) ||
    (await exists(join(baseDir, "jsconfig.json")))
  );
}

async function hasEslintConfig(baseDir: string): Promise<boolean> {
  for (const file of ESLINT_CONFIG_FILES) {
    if (await exists(join(baseDir, file))) return true;
  }
  try {
    const pkg = JSON.parse(await readFile(join(baseDir, "package.json"), "utf8"));
    if (pkg && typeof pkg === "object" && "eslintConfig" in pkg) return true;
  } catch {
    // missing or invalid package.json
  }
  return false;
}

async function hasPythonSignal(baseDir: string): Promise<boolean> {
  for (const file of PYTHON_SIGNAL_FILES) {
    if (await exists(join(baseDir, file))) return true;
  }
  try {
    const entries = await readdir(baseDir, { withFileTypes: true });
    return entries.some((entry) => entry.isFile() && entry.name.endsWith(".py"));
  } catch {
    return false;
  }
}

function runToolProcess(
  bin: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
): Promise<ToolProcessResult> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, {
        cwd,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({
        stdout: "",
        stderr: "",
        code: null,
        timedOut: false,
        overflow: false,
        spawnError: error as NodeJS.ErrnoException,
      });
      return;
    }

    const chunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderr = "";
    let overflow = false;
    let timedOut = false;
    let settled = false;

    const finish = (code: number | null, spawnError: NodeJS.ErrnoException | null = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve({
        stdout: Buffer.concat(chunks).toString("utf8"),
        stderr,
        code,
        timedOut,
        overflow,
        spawnError,
      });
    };

    const timeout = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      finish(null);
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      if (settled || overflow) return;
      const remaining = MAX_TOOL_OUTPUT - stdoutBytes;
      if (chunk.length > remaining) {
        if (remaining > 0) {
          chunks.push(chunk.subarray(0, remaining));
          stdoutBytes += remaining;
        }
        overflow = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        finish(null);
        return;
      }
      chunks.push(chunk);
      stdoutBytes += chunk.length;
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 8192) stderr += chunk.toString("utf8");
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish(null, error);
    });
    child.on("close", (code) => {
      finish(code);
    });
  });
}

async function runSource(
  name: DiagnosticSourceName,
  bin: string,
  args: string[],
  baseDir: string,
  timeoutMs: number,
  parse: (stdout: string) => ParsedDiagnostics,
  maxDiagnostics: number,
): Promise<SourceRun> {
  const started = Date.now();
  const res = await runToolProcess(bin, args, baseDir, timeoutMs);
  const durationMs = Date.now() - started;

  if (res.spawnError) {
    if (res.spawnError.code === "ENOENT") {
      return unavailableSource(name, `${name} tool not found`);
    }
    return {
      source: {
        name,
        status: "error",
        count: 0,
        durationMs,
        message: res.spawnError.message,
      },
      diagnostics: [],
      truncated: false,
    };
  }

  let parsed: ParsedDiagnostics = { diagnostics: [], truncated: false };
  let parseError: string | null = null;
  if (res.stdout.trim()) {
    try {
      const result = parse(res.stdout);
      parsed = { diagnostics: result.diagnostics, truncated: result.truncated };
    } catch (error) {
      parseError = error instanceof Error ? error.message : "Failed to parse output";
    }
  }

  let status: DiagnosticSourceStatus["status"] = "ok";
  let message: string | undefined;
  if (res.timedOut) {
    status = "timeout";
    message = `Timed out after ${timeoutMs}ms`;
  } else if (parseError) {
    status = "error";
    message = parseError;
  } else if (res.overflow && parsed.diagnostics.length === 0) {
    status = "error";
    message = "Output exceeded limit";
  } else if (
    parsed.diagnostics.length === 0 &&
    res.code !== 0 &&
    res.code !== 1
  ) {
    status = "error";
    const detail = res.stderr.trim();
    message = detail || `Exited with code ${res.code ?? "unknown"}`;
  }

  return {
    source: {
      name,
      status,
      count: parsed.diagnostics.length,
      durationMs,
      ...(message ? { message } : {}),
    },
    diagnostics: parsed.diagnostics.slice(0, maxDiagnostics),
    truncated: parsed.truncated || res.overflow,
  };
}

export async function runLocalDiagnostics(
  baseDir: string,
  options: DiagnosticsOptions = {},
): Promise<DiagnosticsResult> {
  const started = Date.now();
  const maxDiagnostics = options.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;

  const info = await stat(baseDir);
  if (!info.isDirectory()) {
    throw new Error("Project directory not found");
  }

  const tasks: Promise<SourceRun | null>[] = [];

  tasks.push(
    (async () => {
      if (!(await hasTsConfig(baseDir))) return null;
      const bin = await resolveLocalBin(baseDir, "tsc");
      if (!bin) return unavailableSource("typescript", "tsc not found");
      return runSource(
        "typescript",
        bin,
        ["--noEmit", "--pretty", "false"],
        baseDir,
        timeoutMs,
        (stdout) => parseTscOutput(stdout, { baseDir, maxDiagnostics }),
        maxDiagnostics,
      );
    })(),
  );

  tasks.push(
    (async () => {
      if (!(await hasEslintConfig(baseDir))) return null;
      const bin = await resolveLocalBin(baseDir, "eslint");
      if (!bin) return unavailableSource("eslint", "eslint not found");
      return runSource(
        "eslint",
        bin,
        [".", "--format", "json"],
        baseDir,
        timeoutMs,
        (stdout) => parseEslintJson(stdout, { baseDir, maxDiagnostics }),
        maxDiagnostics,
      );
    })(),
  );

  tasks.push(
    (async () => {
      if (!(await hasPythonSignal(baseDir))) return null;
      const bin = await resolveLocalBin(baseDir, "ruff");
      if (!bin) return unavailableSource("ruff", "ruff not found");
      return runSource(
        "ruff",
        bin,
        ["check", "--output-format", "json", "."],
        baseDir,
        timeoutMs,
        (stdout) => parseRuffJson(stdout, { baseDir, maxDiagnostics }),
        maxDiagnostics,
      );
    })(),
  );

  const resolved = await Promise.all(tasks);
  const runs = resolved.filter((run): run is SourceRun => run !== null);
  const combined = combineRuns(runs, maxDiagnostics);

  return {
    diagnostics: combined.diagnostics,
    sources: combined.sources,
    truncated: combined.truncated,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
  };
}
