// OpenCode wire types + pure reducers, ported from the web app
// (src/apps/opencode-parts.ts) so both clients fold SSE events identically.

import type { HarnessModel } from "@infinite/shared";

export interface OcSession {
  id: string;
  title?: string;
  cost?: number;
  time?: { created?: number; updated?: number };
  model?: { id?: string; providerID?: string; variant?: string };
}

export interface OcToolState {
  status?: "pending" | "running" | "completed" | "error";
  input?: unknown;
  output?: string;
  error?: string;
  title?: string;
  time?: { start?: number; end?: number };
  metadata?: { diff?: string };
}

export interface OcPart {
  id: string;
  type: string;
  messageID?: string;
  toolUseId?: string;
  text?: string;
  tool?: string;
  mime?: string;
  filename?: string;
  url?: string;
  auto?: boolean;
  state?: OcToolState;
}

export interface OcMessageTokens {
  total?: number;
  input?: number;
  output?: number;
  reasoning?: number;
  cache?: { read?: number; write?: number };
}

export interface OcMessageInfo {
  id: string;
  role?: string;
  time?: { created?: number; completed?: number };
  error?: { name?: string; data?: { message?: string } };
  tokens?: OcMessageTokens;
  modelID?: string;
  providerID?: string;
  summary?: boolean;
}

export interface OcMessageEntry {
  info: OcMessageInfo;
  parts: OcPart[];
}

export type PermissionReply = "once" | "always" | "reject";

export interface OcPermission {
  requestID: string;
  sessionID: string;
  label: string;
  detail: string;
}

export interface OcQuestionOption {
  label: string;
  description?: string;
}

export interface OcQuestionInfo {
  question: string;
  header?: string;
  options: OcQuestionOption[];
  multiple?: boolean;
  custom?: boolean;
}

export interface OcQuestion {
  requestID: string;
  sessionID: string;
  questions: OcQuestionInfo[];
}

export interface OcTodo {
  content: string;
  status?: string;
  priority?: string;
}

export function ocErrorMessage(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const e = err as { name?: string; message?: string; data?: { message?: string } };
  return e.data?.message || e.message || e.name || null;
}

export function ocErrorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === "string" ? err : "Request failed";
}

function entryIndex(prev: OcMessageEntry[], messageID: string): number {
  for (let i = prev.length - 1; i >= 0; i--) {
    if (prev[i].info.id === messageID) return i;
  }
  return -1;
}

export function upsertPartIn(
  prev: OcMessageEntry[],
  messageID: string,
  part: OcPart,
): OcMessageEntry[] {
  const idx = entryIndex(prev, messageID);
  if (idx === -1) {
    return [
      ...prev,
      {
        info: { id: messageID, role: "assistant", time: { created: Date.now() } },
        parts: [part],
      },
    ];
  }
  const entry = prev[idx];
  const pi = entry.parts.findIndex((p) => p.id === part.id);
  if (pi !== -1 && entry.parts[pi] === part) return prev;
  const parts =
    pi === -1 ? [...entry.parts, part] : entry.parts.map((p, i) => (i === pi ? part : p));
  const next = prev.slice();
  next[idx] = { ...entry, parts };
  return next;
}

export function appendDeltaIn(
  prev: OcMessageEntry[],
  messageID: string,
  partID: string,
  field: string,
  delta: string,
): OcMessageEntry[] | null {
  if (field !== "text") return null;
  const idx = entryIndex(prev, messageID);
  if (idx === -1) return null;
  const entry = prev[idx];
  const pi = entry.parts.findIndex((p) => p.id === partID);
  if (pi === -1) return null;
  const next = prev.slice();
  next[idx] = {
    ...entry,
    parts: entry.parts.map((p, i) =>
      i === pi ? { ...p, text: (p.text ?? "") + delta } : p,
    ),
  };
  return next;
}

export function mergeToolResultIn(
  prev: OcMessageEntry[],
  toolUseId: string,
  output: string | undefined,
  isError?: boolean,
): OcMessageEntry[] | null {
  for (let i = prev.length - 1; i >= 0; i--) {
    const pi = prev[i].parts.findIndex((p) => p.type === "tool" && p.toolUseId === toolUseId);
    if (pi === -1) continue;
    const entry = prev[i];
    const next = prev.slice();
    next[i] = {
      ...entry,
      parts: entry.parts.map((p, j) =>
        j === pi
          ? { ...p, state: { ...p.state, status: isError ? "error" : "completed", output } }
          : p,
      ),
    };
    return next;
  }
  return null;
}

export function upsertInfoIn(
  prev: OcMessageEntry[],
  info: OcMessageInfo,
): OcMessageEntry[] {
  const base =
    info.role === "user"
      ? prev.filter((m) => !m.info.id.startsWith("optimistic-"))
      : prev;
  const idx = entryIndex(base, info.id);
  if (idx === -1) return [...base, { info, parts: [] }];
  const entry = base[idx];
  const next = base.slice();
  next[idx] = { ...entry, info: { ...entry.info, ...info } };
  return next;
}

export function extractLastTodos(messages: OcMessageEntry[]): OcTodo[] | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    for (let j = messages[i].parts.length - 1; j >= 0; j--) {
      const p = messages[i].parts[j];
      if (p.type === "tool" && p.tool === "todowrite") {
        const t = (p.state?.input as { todos?: unknown } | undefined)?.todos;
        return Array.isArray(t) ? (t as OcTodo[]) : [];
      }
    }
  }
  return null;
}

export function relTime(ts?: number): string {
  if (!ts) return "";
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export function turnStart(messages: OcMessageEntry[]): number | undefined {
  // anchor on the user's input so the timer spans the whole task, not each reply
  for (let i = messages.length - 1; i >= 0; i--) {
    const { role, time } = messages[i].info;
    if (role === "user" && time?.created) return time.created;
  }
  return undefined;
}

export function lastTurnDuration(messages: OcMessageEntry[]): number | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const info = messages[i].info;
    if (info.role !== "assistant" || info.time?.completed == null) continue;
    for (let j = i - 1; j >= 0; j--) {
      const prev = messages[j].info;
      if (prev.role === "user" && prev.time?.created != null) {
        return Math.max(0, info.time.completed - prev.time.created);
      }
    }
    return info.time.created != null
      ? Math.max(0, info.time.completed - info.time.created)
      : undefined;
  }
  return undefined;
}

// opencode stamps each assistant message with tokens.total (prompt + reply +
// cache); the most recent non-zero one is the context a compaction would free.
export function contextUsed(
  messages: OcMessageEntry[],
): { tokens: number; modelID?: string; providerID?: string } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const info = messages[i].info;
    if (info.role !== "assistant") continue;
    const total = info.tokens?.total;
    if (typeof total === "number" && total > 0) {
      return { tokens: total, modelID: info.modelID, providerID: info.providerID };
    }
  }
  return null;
}

// A compaction turn streams an assistant message flagged summary:true; while it
// is unfinished the agent is summarizing (auto or manual).
export function isSummarizing(messages: OcMessageEntry[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const info = messages[i].info;
    if (info.role !== "assistant") continue;
    return info.summary === true && info.time?.completed == null;
  }
  return false;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function toQuestion(
  p: { id?: string; sessionID?: string; questions?: unknown } | undefined,
): OcQuestion | null {
  if (!p?.id) return null;
  const raw = Array.isArray(p.questions) ? (p.questions as OcQuestionInfo[]) : [];
  return {
    requestID: String(p.id),
    sessionID: String(p.sessionID ?? ""),
    questions: raw.map((q) => ({
      question: String(q?.question ?? ""),
      header: q?.header ? String(q.header) : undefined,
      options: Array.isArray(q?.options)
        ? q.options.map((o) => ({
            label: String(o?.label ?? ""),
            description: o?.description ? String(o.description) : undefined,
          }))
        : [],
      multiple: Boolean(q?.multiple),
      custom: q?.custom === undefined ? true : Boolean(q.custom),
    })),
  };
}

export interface OcCommand {
  name: string;
  description?: string;
}

export type OcModel = HarnessModel;

interface ProviderModel {
  name?: string;
  status?: string;
  limit?: { context?: number };
  variants?: Record<string, unknown>;
}

interface ProviderEntry {
  id: string;
  name?: string;
  models?: Record<string, ProviderModel>;
}

export interface ProviderCatalog {
  all?: ProviderEntry[];
  connected?: string[];
  default?: Record<string, string>;
}

export function buildModelCatalog(catalog: ProviderCatalog): OcModel[] {
  const connected = new Set(catalog.connected ?? []);
  const defaults = catalog.default ?? {};
  const models: OcModel[] = [];
  for (const provider of catalog.all ?? []) {
    if (!connected.has(provider.id)) continue;
    for (const [modelID, model] of Object.entries(provider.models ?? {})) {
      if (model?.status === "deprecated") continue;
      models.push({
        harnessId: "opencode",
        providerID: provider.id,
        providerName: provider.name || provider.id,
        modelID,
        label: `${provider.id}/${modelID}`,
        name: model?.name,
        isDefault: defaults[provider.id] === modelID,
        context: model?.limit?.context,
        variants: Object.keys(model?.variants ?? {}),
      });
    }
  }
  return models;
}

export interface OcFilePart {
  type: "file";
  mime: string;
  filename: string;
  url: string;
}

const MENTION_MIME: Record<string, string> = {
  ts: "text/typescript",
  tsx: "text/tsx",
  js: "text/javascript",
  jsx: "text/jsx",
  mjs: "text/javascript",
  cjs: "text/javascript",
  json: "application/json",
  md: "text/markdown",
  css: "text/css",
  html: "text/html",
  py: "text/x-python",
  rs: "text/rust",
  go: "text/x-go",
  sh: "text/x-shellscript",
  yml: "text/yaml",
  yaml: "text/yaml",
  sql: "text/x-sql",
  txt: "text/plain",
};

function mimeFor(path: string): string {
  const ext = (/\.([\w+]+)$/.exec(path)?.[1] ?? "").toLowerCase();
  return MENTION_MIME[ext] ?? "text/plain";
}

export function buildMentionParts(
  input: string,
  tracked: string[],
  root: string | null,
): OcFilePart[] {
  if (!root) return [];
  const cleanRoot = root.replace(/\/+$/, "");
  const out: OcFilePart[] = [];
  for (const p of tracked) {
    if (!input.includes(`@${p}`)) continue;
    const full = `${cleanRoot}/${p}`.split("/").map(encodeURIComponent).join("/");
    out.push({ type: "file", mime: mimeFor(p), filename: p, url: `file://${full}` });
  }
  return out;
}

export interface SessionEdit {
  messageID: string;
  tool: string;
  patch: string;
  additions: number;
  deletions: number;
}

export interface SessionFileDiff {
  file: string;
  edits: SessionEdit[];
  additions: number;
  deletions: number;
}

const EDIT_TOOLS = new Set(["edit", "write", "multiedit", "multi_edit", "patch", "apply_patch"]);

function countPatchLines(patch: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions++;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
  }
  return { additions, deletions };
}

function synthesizePatch(file: string, oldText: string, newText: string): string {
  const lines = [`--- a/${file}`, `+++ b/${file}`];
  for (const l of oldText.split("\n")) lines.push(`-${l}`);
  for (const l of newText.split("\n")) lines.push(`+${l}`);
  return lines.join("\n");
}

interface CachedEdit {
  file: string;
  tool: string;
  patch: string;
  additions: number;
  deletions: number;
}

const editCache = new WeakMap<OcPart, CachedEdit | null>();

function editFromPart(p: OcPart): CachedEdit | null {
  if (editCache.has(p)) return editCache.get(p) ?? null;
  let edit: CachedEdit | null = null;
  const st = p.state;
  if (p.type === "tool" && p.tool && EDIT_TOOLS.has(p.tool) && st?.status === "completed") {
    const input = (st.input ?? {}) as Record<string, unknown>;
    const file = String(input.filePath ?? input.path ?? input.filename ?? "");
    if (file) {
      let patch = typeof st.metadata?.diff === "string" ? st.metadata.diff : "";
      if (!patch) {
        if (p.tool === "write") {
          patch = synthesizePatch(file, "", String(input.content ?? ""));
        } else if (p.tool === "edit") {
          patch = synthesizePatch(file, String(input.oldString ?? ""), String(input.newString ?? ""));
        } else if (Array.isArray(input.edits)) {
          patch = (input.edits as { oldString?: string; newString?: string }[])
            .map((e) => synthesizePatch(file, String(e?.oldString ?? ""), String(e?.newString ?? "")))
            .join("\n");
        }
      }
      if (patch.trim()) {
        edit = { file, tool: p.tool, patch, ...countPatchLines(patch) };
      }
    }
  }
  editCache.set(p, edit);
  return edit;
}

export function collectSessionDiffs(messages: OcMessageEntry[]): SessionFileDiff[] {
  const byFile = new Map<string, SessionFileDiff>();
  for (const m of messages) {
    for (const p of m.parts) {
      const edit = editFromPart(p);
      if (!edit) continue;
      let entry = byFile.get(edit.file);
      if (!entry) {
        entry = { file: edit.file, edits: [], additions: 0, deletions: 0 };
        byFile.set(edit.file, entry);
      }
      entry.edits.push({
        messageID: m.info.id,
        tool: edit.tool,
        patch: edit.patch,
        additions: edit.additions,
        deletions: edit.deletions,
      });
      entry.additions += edit.additions;
      entry.deletions += edit.deletions;
    }
  }
  return [...byFile.values()];
}

export const FILE_PATH_RE =
  /^(?:\.{1,2}\/)?(?:[\w@.-]+\/)*[\w@.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|mdx|css|scss|html|py|go|rs|sh|bash|yml|yaml|toml|env|prisma|sql|svg|txt|lock)$/i;