import fs from "fs";
import os from "os";
import path from "path";
import { logger } from "./logger.js";

// Read-only scanners for the claude/codex CLIs' on-disk session stores, so the
// sidebar lists sessions created outside Infinite too. Mirrors opencodeDb.ts:
// best-effort, never throws, returns [] when the store is absent.

export interface DiskSessionSummary {
  providerSessionId: string;
  title: string | null;
  directory: string | null;
  model: string | null;
  created: number | null;
  updated: number | null;
  filePath: string;
}

function normalizeDir(dir: string): string {
  return dir.replace(/\/+$/, "");
}

function safeStat(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

// Cache key must include mtime+size or unchanged files serve stale summaries.
interface SummaryCacheEntry {
  mtimeMs: number;
  size: number;
  summary: Omit<DiskSessionSummary, "filePath"> | null;
}
const summaryCache = new Map<string, SummaryCacheEntry>();

function summarizeCached(
  file: string,
  kind: "claude" | "codex",
): Omit<DiskSessionSummary, "filePath"> | null {
  const stat = safeStat(file);
  if (!stat || !stat.isFile()) return null;
  const hit = summaryCache.get(file);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.summary;
  const summary =
    kind === "claude" ? summarizeClaudeFile(file) : summarizeCodexFile(file);
  summaryCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, summary });
  return summary;
}

function readLines(file: string): Record<string, unknown>[] {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const out: Record<string, unknown>[] = [];
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      const o = JSON.parse(t);
      if (o && typeof o === "object") out.push(o as Record<string, unknown>);
    } catch {
      /* skip malformed line */
    }
  }
  return out;
}

// Claude Code slug: cwd with every '/' (and '.') turned into '-'. e.g.
// /home/rey/project/infinite -> -home-rey-project-infinite
function claudeSlug(directory: string): string {
  return directory.replace(/[/.]/g, "-");
}

function claudeProjectsRoot(): string {
  const explicit = process.env.CLAUDE_CONFIG_DIR;
  if (explicit) return path.join(explicit, "projects");
  return path.join(os.homedir(), ".claude", "projects");
}

function firstHumanText(content: unknown): string | null {
  if (typeof content === "string") return content.trim() || null;
  if (!Array.isArray(content)) return null;
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (
      (b.type === "text" || b.type === "input_text" || b.type === "output_text") &&
      typeof b.text === "string" &&
      b.text.trim()
    ) {
      return b.text.trim();
    }
  }
  return null;
}

// A claude session file may contain many turns; scan top-level records only to
// derive the sidebar summary (title = first human prompt).
function summarizeClaudeFile(file: string): Omit<DiskSessionSummary, "filePath"> | null {
  const records = readLines(file);
  let sessionId = "";
  let directory: string | null = null;
  let title: string | null = null;
  let model: string | null = null;
  let created: number | null = null;
  let updated: number | null = null;

  for (const rec of records) {
    const type = String(rec.type ?? "");
    if (!sessionId && typeof rec.sessionId === "string") sessionId = rec.sessionId;
    if (!directory && typeof rec.cwd === "string") directory = rec.cwd;
    if (typeof rec.timestamp === "string") {
      const ts = Date.parse(rec.timestamp);
      if (!Number.isNaN(ts)) {
        if (created == null || ts < created) created = ts;
        if (updated == null || ts > updated) updated = ts;
      }
    }
    if (!title && type === "user") {
      const msg = rec.message as Record<string, unknown> | undefined;
      // Sidechains and tool-result echoes are not user prompts.
      if (rec.isSidechain === true) continue;
      const text = firstHumanText(msg?.content);
      if (text && !text.startsWith("<") && !text.includes("<command-name>")) title = text;
    }
    if (!model && type === "assistant") {
      const msg = rec.message as Record<string, unknown> | undefined;
      if (typeof msg?.model === "string") model = msg.model;
    }
  }

  if (!sessionId) {
    // Fallback: file name without .jsonl.
    sessionId = path.basename(file, ".jsonl");
  }
  if (!sessionId) return null;
  const stat = safeStat(file);
  return {
    providerSessionId: sessionId,
    title: title ? title.slice(0, 80) : null,
    directory,
    model,
    created: created ?? (stat ? stat.birthtimeMs || stat.ctimeMs : null),
    updated: updated ?? (stat ? stat.mtimeMs : null),
  };
}

export function listClaudeSessions(directory: string, limit = 200): DiskSessionSummary[] {
  const root = path.join(claudeProjectsRoot(), claudeSlug(normalizeDir(directory)));
  let entries: string[];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return [];
  }
  const target = normalizeDir(directory);
  const out: DiskSessionSummary[] = [];
  for (const name of entries) {
    if (!name.endsWith(".jsonl")) continue;
    const file = path.join(root, name);
    const summary = summarizeCached(file, "claude");
    if (!summary) continue;
    // Directory from the record wins; fall back to the requested directory.
    if (summary.directory && normalizeDir(summary.directory) !== target) continue;
    out.push({ ...summary, directory: summary.directory ?? target, filePath: file });
  }
  out.sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0));
  return out.slice(0, limit);
}

function codexSessionsRoot(): string {
  const explicit = process.env.CODEX_HOME;
  const base = explicit ? explicit : path.join(os.homedir(), ".codex");
  return path.join(base, "sessions");
}

function walkRollouts(dir: string, out: string[], depth = 0): void {
  if (depth > 5) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkRollouts(full, out, depth + 1);
    else if (e.isFile() && e.name.startsWith("rollout-") && e.name.endsWith(".jsonl")) {
      out.push(full);
    }
  }
}

function summarizeCodexFile(file: string): Omit<DiskSessionSummary, "filePath"> | null {
  const records = readLines(file);
  let sessionId = "";
  let directory: string | null = null;
  let title: string | null = null;
  let model: string | null = null;
  let created: number | null = null;
  let updated: number | null = null;

  for (const rec of records) {
    if (typeof rec.timestamp === "string") {
      const ts = Date.parse(rec.timestamp);
      if (!Number.isNaN(ts)) {
        if (created == null || ts < created) created = ts;
        if (updated == null || ts > updated) updated = ts;
      }
    }
    const payload = rec.payload as Record<string, unknown> | undefined;
    if (rec.type === "session_meta" && payload) {
      if (typeof payload.id === "string") sessionId = payload.id;
      else if (typeof payload.session_id === "string") sessionId = payload.session_id;
      if (typeof payload.cwd === "string") directory = payload.cwd;
      if (typeof payload.model === "string") model = payload.model;
    }
    if (rec.type === "turn_context" && payload && !directory) {
      if (typeof payload.cwd === "string") directory = payload.cwd;
    }
    if (!title && rec.type === "response_item" && payload) {
      if (payload.type === "message" && payload.role === "user") {
        const text = firstHumanText(payload.content);
        // Skip injected context: AGENTS.md, environment, skills blobs.
        if (text && !text.startsWith("<") && !text.startsWith("# AGENTS.md")) {
          title = text;
        }
      }
    }
    if (!model && rec.type === "token_usage_record" && payload) {
      if (typeof payload.model === "string") model = payload.model;
    }
  }

  if (!sessionId) {
    // rollout-<timestamp>-<uuid>.jsonl -> trailing uuid.
    const m = /-([0-9a-f-]{36})\.jsonl$/.exec(path.basename(file));
    if (m) sessionId = m[1];
  }
  if (!sessionId) return null;
  const stat = safeStat(file);
  return {
    providerSessionId: sessionId,
    title: title ? title.slice(0, 80) : null,
    directory,
    model,
    created: created ?? (stat ? stat.birthtimeMs || stat.ctimeMs : null),
    updated: updated ?? (stat ? stat.mtimeMs : null),
  };
}

export function listCodexSessions(directory: string, limit = 200): DiskSessionSummary[] {
  const files: string[] = [];
  walkRollouts(codexSessionsRoot(), files);
  if (files.length === 0) return [];
  const target = normalizeDir(directory);
  const out: DiskSessionSummary[] = [];
  // Newest files first keeps the scan bounded for long-lived stores.
  const withStat = files
    .map((f) => ({ f, stat: safeStat(f) }))
    .filter((x): x is { f: string; stat: fs.Stats } => !!x.stat)
    .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
  for (const { f } of withStat) {
    if (out.length >= limit) break;
    const summary = summarizeCached(f, "codex");
    if (!summary) continue;
    if (summary.directory && normalizeDir(summary.directory) !== target) continue;
    out.push({ ...summary, directory: summary.directory ?? target, filePath: f });
  }
  return out;
}

export function listDiskHarnessSessions(
  harnessId: "claude" | "codex",
  directory: string,
  limit = 200,
): DiskSessionSummary[] {
  try {
    return harnessId === "claude"
      ? listClaudeSessions(directory, limit)
      : listCodexSessions(directory, limit);
  } catch (err) {
    logger.warn("[HarnessSessions] scan failed", {
      harnessId,
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

// Transcript parts reuse the { info, parts } shape thread-store.loadThreadMessages
// already returns, so the sidebar renders claude/codex history without a parallel type.

export interface TranscriptPart {
  id: string;
  type: "text" | "tool";
  text?: string;
  tool?: string;
  state?: { status: string; input?: unknown; output?: string };
}

export interface TranscriptMessage {
  info: { id: string; role: string; time: { created: number } };
  parts: TranscriptPart[];
}

function findClaudeFile(sessionId: string, directory: string): string | null {
  const root = path.join(claudeProjectsRoot(), claudeSlug(normalizeDir(directory)));
  const direct = path.join(root, `${sessionId}.jsonl`);
  if (fs.existsSync(direct)) return direct;
  const projectsRoot = claudeProjectsRoot();
  let dirs: string[];
  try {
    dirs = fs.readdirSync(projectsRoot);
  } catch {
    return null;
  }
  for (const d of dirs) {
    const candidate = path.join(projectsRoot, d, `${sessionId}.jsonl`);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function loadClaudeTranscript(sessionId: string, directory: string): TranscriptMessage[] {
  const file = findClaudeFile(sessionId, directory);
  if (!file) return [];
  const records = readLines(file);
  const out: TranscriptMessage[] = [];
  const toolUses = new Map<string, { entry: number; part: number }>();

  for (const rec of records) {
    const type = String(rec.type ?? "");
    if (type !== "user" && type !== "assistant") continue;
    if (rec.isSidechain === true) continue;
    const msg = rec.message as Record<string, unknown> | undefined;
    if (!msg) continue;
    const created = typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
    const id = typeof rec.uuid === "string" ? rec.uuid : `${out.length}-${created}`;
    const parts: TranscriptPart[] = [];
    const pendingToolUses: { toolUseId: string; part: number }[] = [];
    const content = msg.content;

    if (typeof content === "string") {
      if (content.trim()) parts.push({ id: `${id}-t`, type: "text", text: content });
    } else if (Array.isArray(content)) {
      let pi = 0;
      for (const block of content) {
        if (!block || typeof block !== "object") continue;
        const b = block as Record<string, unknown>;
        if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
          parts.push({ id: `${id}-p${pi++}`, type: "text", text: b.text });
        } else if (b.type === "tool_use") {
          const toolUseId = typeof b.id === "string" ? b.id : "";
          parts.push({
            id: `${id}-p${pi++}`,
            type: "tool",
            tool: String(b.name ?? "tool"),
            state: { status: "completed", input: b.input },
          });
          if (toolUseId) pendingToolUses.push({ toolUseId, part: parts.length - 1 });
        } else if (b.type === "tool_result") {
          const output =
            typeof b.content === "string"
              ? b.content
              : Array.isArray(b.content)
                ? firstHumanText(b.content)
                : undefined;
          const toolUseId = typeof b.tool_use_id === "string" ? b.tool_use_id : "";
          const target = toolUseId ? toolUses.get(toolUseId) : undefined;
          if (target) {
            const part = out[target.entry].parts[target.part];
            part.state = {
              ...part.state,
              status: b.is_error ? "error" : "completed",
              output: output ?? undefined,
            };
          } else {
            parts.push({
              id: `${id}-p${pi++}`,
              type: "tool",
              tool: "tool_result",
              state: { status: b.is_error ? "error" : "completed", output: output ?? undefined },
            });
          }
        }
      }
    }
    if (parts.length === 0) continue;
    // Claude stores tool_result echoes as `user` records; keep them on the
    // assistant lane so a resumed session doesn't render them as "You" cards.
    const role = type === "user" && parts.every((p) => p.type === "tool") ? "assistant" : type;
    out.push({
      info: {
        id,
        role,
        time: { created: Number.isNaN(created) ? out.length : created },
      },
      parts,
    });
    for (const { toolUseId, part } of pendingToolUses) {
      toolUses.set(toolUseId, { entry: out.length - 1, part });
    }
  }
  return out;
}

function findCodexFile(sessionId: string): string | null {
  const files: string[] = [];
  walkRollouts(codexSessionsRoot(), files);
  for (const f of files) {
    const base = path.basename(f);
    if (base.includes(sessionId)) return f;
  }
  return null;
}

const CODEX_TOOL_ITEMS = new Set([
  "function_call",
  "function_call_output",
  "local_shell_call",
  "custom_tool_call",
  "custom_tool_call_output",
  "mcp_tool_call",
  "web_search_call",
  "file_change",
]);

export function loadCodexTranscript(sessionId: string): TranscriptMessage[] {
  const file = findCodexFile(sessionId);
  if (!file) return [];
  const records = readLines(file);
  const out: TranscriptMessage[] = [];

  for (const rec of records) {
    if (rec.type !== "response_item") continue;
    const payload = rec.payload as Record<string, unknown> | undefined;
    if (!payload) continue;
    const created = typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
    const id =
      typeof payload.id === "string" ? payload.id : `codex-${out.length}-${created}`;
    const parts: TranscriptPart[] = [];

    if (payload.type === "message") {
      const role = String(payload.role ?? "");
      if (role !== "user" && role !== "assistant") continue; // drop developer/system
      const text = firstHumanText(payload.content);
      if (!text) continue;
      if (role === "user" && (text.startsWith("<") || text.startsWith("# AGENTS.md"))) {
        continue; // injected context, not a human prompt
      }
      parts.push({ id: `${id}-t`, type: "text", text });
    } else if (typeof payload.type === "string" && CODEX_TOOL_ITEMS.has(payload.type)) {
      const output =
        typeof payload.output === "string"
          ? payload.output
          : payload.output !== undefined
            ? JSON.stringify(payload.output)
            : typeof payload.arguments === "string"
              ? undefined
              : undefined;
      parts.push({
        id: `${id}-p`,
        type: "tool",
        tool: payload.type,
        state: { status: "completed", input: payload.arguments ?? payload, output },
      });
    }
    if (parts.length === 0) continue;
    out.push({
      info: {
        id,
        role: String(payload.role ?? "assistant"),
        time: { created: Number.isNaN(created) ? out.length : created },
      },
      parts,
    });
  }
  return out;
}

export function loadDiskTranscript(
  harnessId: "claude" | "codex",
  sessionId: string,
  directory: string,
): TranscriptMessage[] | null {
  try {
    return harnessId === "claude"
      ? loadClaudeTranscript(sessionId, directory)
      : loadCodexTranscript(sessionId);
  } catch (err) {
    logger.warn("[HarnessSessions] transcript failed", {
      harnessId,
      sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
