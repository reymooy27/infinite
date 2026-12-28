import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "node:module";
import { logger } from "./logger.js";
import { translateV2Messages } from "./opencode-v2.js";

interface SqliteStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
}
interface SqliteDb {
  prepare(sql: string): SqliteStatement;
  pragma(source: string): unknown;
  close(): void;
}
type SqliteCtor = new (
  filename: string,
  options?: { readonly?: boolean; fileMustExist?: boolean },
) => SqliteDb;

const require = createRequire(import.meta.url);
let sqliteCtor: SqliteCtor | null = null;
function loadSqlite(): SqliteCtor | null {
  if (sqliteCtor) return sqliteCtor;
  try {
    sqliteCtor = require("better-sqlite3") as SqliteCtor;
    return sqliteCtor;
  } catch (err) {
    logger.warn("[OpenCodeHistory] better-sqlite3 unavailable", {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export const DEFAULT_LIMIT = 60;
export const MAX_LIMIT = 500;
const MAX_SEARCH_IDS = 1000;
const MAX_SNIPPET_CHARS = 180;

export interface HistorySessionSummary {
  id: string;
  title: string | null;
  directory: string | null;
  parentID: string | null;
  agent: string | null;
  model: string | null;
  created: number | null;
  updated: number | null;
}

export interface HistorySearchHit extends HistorySessionSummary {
  snippet: string | null;
}

export interface HistoryListOptions {
  limit?: number;
  includeArchived?: boolean;
  excludeSubagents?: boolean;
}

export interface HistoryPart {
  id: string;
  type?: string;
  [key: string]: unknown;
}

export interface HistoryMessageEntry {
  info: Record<string, unknown> & { id: string; role?: string };
  parts: HistoryPart[];
}

interface SessionRow {
  id: string;
  title: string | null;
  directory: string | null;
  parent_id: string | null;
  agent: string | null;
  model: string | null;
  time_created: number | null;
  time_updated: number | null;
}

interface MessageRow {
  id: string;
  data: unknown;
}

interface PartRow {
  id: string;
  message_id: string;
  data: unknown;
}

interface V2MessageRow {
  id: string;
  type: string | null;
  data: unknown;
  time_created?: number | null;
}

interface V2PartRow {
  message_id: string;
  ordinal?: number | null;
  data: unknown;
}

export function resolveOpencodeDbPath(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.OPENCODE_DB_PATH || env.OPENCODE_DB;
  if (explicit) return explicit;
  const dataHome = env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(dataHome, "opencode", "opencode.db");
}

export function normalizeDir(dir: string): string {
  return dir.replace(/\/+$/, "");
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function clampLimit(limit: number | undefined): number {
  const n = Math.floor(limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT;
  return Math.min(Math.max(1, n), MAX_LIMIT);
}

export function buildSessionSummaries(rows: SessionRow[]): HistorySessionSummary[] {
  return rows.map((r) => ({
    id: r.id,
    title: r.title ?? null,
    directory: r.directory ?? null,
    parentID: r.parent_id ?? null,
    agent: r.agent ?? null,
    model: r.model ?? null,
    created: r.time_created ?? null,
    updated: r.time_updated ?? null,
  }));
}

function parseData(value: unknown): Record<string, unknown> | null {
  let text: string;
  if (typeof value === "string") text = value;
  else if (Buffer.isBuffer(value)) text = value.toString("utf8");
  else if (value && typeof value === "object") return value as Record<string, unknown>;
  else return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function buildTranscript(messages: MessageRow[], parts: PartRow[]): HistoryMessageEntry[] {
  const entries: HistoryMessageEntry[] = [];
  const index = new Map<string, number>();
  for (const row of messages) {
    const parsed = parseData(row.data);
    if (!parsed) continue;
    index.set(row.id, entries.length);
    entries.push({ info: { ...parsed, id: row.id }, parts: [] });
  }
  for (const row of parts) {
    const idx = index.get(row.message_id);
    if (idx === undefined) continue;
    const parsed = parseData(row.data);
    if (!parsed) continue;
    entries[idx].parts.push({ ...parsed, id: row.id });
  }
  return entries;
}

function contentItemText(raw: unknown): string {
  const item = parseData(raw);
  if (!item) return "";
  if (typeof item.text === "string") return item.text;
  const state = parseData(item.state);
  if (!state) return "";
  if (typeof state.output === "string") return state.output;
  if (Array.isArray(state.content)) {
    return state.content
      .map((part) => {
        const p = parseData(part);
        return typeof p?.text === "string" ? p.text : "";
      })
      .filter(Boolean)
      .join("");
  }
  if (state.input !== undefined) return JSON.stringify(state.input);
  return "";
}

export function snippetOf(data: unknown, query: string): string | null {
  const parsed = parseData(data);
  if (!parsed) return null;
  const state = (parsed as { state?: { output?: unknown; input?: unknown } }).state;
  const candidates: string[] = [];
  if (typeof parsed.text === "string") candidates.push(parsed.text);
  if (typeof state?.output === "string") candidates.push(state.output);
  else if (state?.input !== undefined) candidates.push(JSON.stringify(state.input));
  if (Array.isArray(parsed.content)) {
    const joined = parsed.content.map(contentItemText).filter(Boolean).join("\n");
    if (joined) candidates.push(joined);
  }
  if (candidates.length === 0) return null;
  const needle = query.toLowerCase();
  const candidate = candidates.find((c) => c.toLowerCase().includes(needle)) ?? candidates[0];
  const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
  const at = candidate.toLowerCase().indexOf(needle);
  if (at === -1) return collapse(candidate.slice(0, MAX_SNIPPET_CHARS));
  const start = Math.max(0, at - 40);
  const end = Math.min(candidate.length, at + query.length + 100);
  const body = collapse(candidate.slice(start, end));
  return `${start > 0 ? "…" : ""}${body}${end < candidate.length ? "…" : ""}`;
}

export function buildV2Transcript(
  rows: V2MessageRow[],
  partRows: V2PartRow[],
): HistoryMessageEntry[] {
  const partsByMessage = new Map<string, V2PartRow[]>();
  for (const row of partRows) {
    const list = partsByMessage.get(row.message_id) ?? [];
    list.push(row);
    partsByMessage.set(row.message_id, list);
  }
  for (const list of partsByMessage.values()) {
    list.sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));
  }
  const messages: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const parsed = parseData(row.data);
    if (!parsed) continue;
    const type =
      row.type ?? (typeof parsed.type === "string" ? parsed.type : "");
    if (type !== "user" && type !== "assistant" && type !== "compaction") continue;
    const time = { ...(parseData(parsed.time) ?? {}) };
    if (time.created === undefined && row.time_created != null) {
      time.created = row.time_created;
    }
    const message: Record<string, unknown> = { ...parsed, id: row.id, type, time };
    if (type === "assistant") {
      const content = Array.isArray(parsed.content) ? parsed.content : [];
      if (content.length > 0) {
        message.content = content;
      } else {
        const stored = partsByMessage.get(row.id) ?? [];
        message.content = stored
          .map((part) => parseData(part.data))
          .filter((part): part is Record<string, unknown> => part !== null);
      }
    }
    messages.push(message);
  }
  return translateV2Messages(messages) as unknown as HistoryMessageEntry[];
}

function openReadonly(dbPath: string): SqliteDb | null {
  const Ctor = loadSqlite();
  if (!Ctor) return null;
  try {
    if (!fs.existsSync(dbPath)) return null;
    const db = new Ctor(dbPath, { readonly: true, fileMustExist: true });
    try {
      db.pragma("busy_timeout = 2000");
    } catch {
      /* read-only connections may reject messages pragmas */
    }
    return db;
  } catch (err) {
    logger.warn("[OpenCodeHistory] cannot open opencode db", {
      dbPath,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function tableExists(db: SqliteDb, name: string): boolean {
  try {
    return Boolean(
      db
        .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(name),
    );
  } catch {
    return false;
  }
}

function sessionTable(db: SqliteDb): string {
  return tableExists(db, "session_v2") ? "session_v2" : "session";
}

function sessionScope(opts: HistoryListOptions, table = "session"): string[] {
  const filters = [`rtrim(${table}.directory, '/') = ?`];
  if (!opts.includeArchived) filters.push(`${table}.time_archived IS NULL`);
  if (opts.excludeSubagents) filters.push(`${table}.parent_id IS NULL`);
  return filters;
}

export function listSessions(
  directory: string,
  opts: HistoryListOptions = {},
): HistorySessionSummary[] {
  const dbPath = resolveOpencodeDbPath();
  const db = openReadonly(dbPath);
  if (!db) return [];
  try {
    const table = sessionTable(db);
    const where = sessionScope(opts, table).join(" AND ");
    const rows = db
      .prepare(
        `SELECT id, title, directory, parent_id, agent, model, time_created, time_updated
           FROM ${table}
          WHERE ${where}
          ORDER BY time_updated DESC
          LIMIT ?`,
      )
      .all(normalizeDir(directory), clampLimit(opts.limit)) as SessionRow[];
    return buildSessionSummaries(rows);
  } catch (err) {
    logger.warn("[OpenCodeHistory] listSessions failed", {
      dbPath,
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  } finally {
    db.close();
  }
}

export function searchSessions(
  directory: string,
  query: string,
  opts: HistoryListOptions = {},
): HistorySearchHit[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const dbPath = resolveOpencodeDbPath();
  const db = openReadonly(dbPath);
  if (!db) return [];
  try {
    const v2 = tableExists(db, "session_v2");
    const table = v2 ? "session_v2" : "session";
    const where = sessionScope(opts, table).join(" AND ");
    const dir = normalizeDir(directory);
    const like = `%${escapeLike(q)}%`;
    const ids = new Set<string>();
    const titleRows = db
      .prepare(`SELECT id FROM ${table} WHERE ${where} AND title LIKE ? ESCAPE '\\' LIMIT ?`)
      .all(dir, like, MAX_SEARCH_IDS) as Array<{ id: string }>;
    for (const r of titleRows) ids.add(r.id);
    const sessionSub = `SELECT id FROM ${table} WHERE ${where}`;
    if (v2) {
      if (tableExists(db, "session_message")) {
        const messageRows = db
          .prepare(
            `SELECT DISTINCT session_id AS id FROM session_message
              WHERE session_id IN (${sessionSub})
                AND data LIKE ? ESCAPE '\\'
              LIMIT ?`,
          )
          .all(dir, like, MAX_SEARCH_IDS) as Array<{ id: string }>;
        for (const r of messageRows) ids.add(r.id);
      }
      if (tableExists(db, "session_part")) {
        const partRows = db
          .prepare(
            `SELECT DISTINCT session_id AS id FROM session_part
              WHERE session_id IN (${sessionSub})
                AND data LIKE ? ESCAPE '\\'
              LIMIT ?`,
          )
          .all(dir, like, MAX_SEARCH_IDS) as Array<{ id: string }>;
        for (const r of partRows) ids.add(r.id);
      }
    } else {
      const partRows = db
        .prepare(
          `SELECT DISTINCT part.session_id AS id FROM part
            WHERE part.session_id IN (${sessionSub})
              AND part.data LIKE ? ESCAPE '\\'
            LIMIT ?`,
        )
        .all(dir, like, MAX_SEARCH_IDS) as Array<{ id: string }>;
      for (const r of partRows) ids.add(r.id);
    }
    if (ids.size === 0) return [];
    const idList = [...ids];
    const rows = db
      .prepare(
        `SELECT id, title, directory, parent_id, agent, model, time_created, time_updated
           FROM ${table}
          WHERE id IN (${idList.map(() => "?").join(",")})
          ORDER BY time_updated DESC
          LIMIT ?`,
      )
      .all(...idList, clampLimit(opts.limit)) as SessionRow[];
    const partHit = v2
      ? null
      : db.prepare(
          `SELECT data FROM part
            WHERE session_id = ? AND data LIKE ? ESCAPE '\\'
            ORDER BY time_created DESC LIMIT 1`,
        );
    const v2MessageHit =
      v2 && tableExists(db, "session_message")
        ? db.prepare(
            `SELECT data FROM session_message
              WHERE session_id = ? AND data LIKE ? ESCAPE '\\'
              ORDER BY seq DESC LIMIT 1`,
          )
        : null;
    const v2PartHit =
      v2 && tableExists(db, "session_part")
        ? db.prepare(
            `SELECT data FROM session_part
              WHERE session_id = ? AND data LIKE ? ESCAPE '\\'
              ORDER BY time_created DESC LIMIT 1`,
          )
        : null;
    return rows.map((r) => {
      if (v2) {
        const messageHit = v2MessageHit?.get(r.id, like) as { data: unknown } | undefined;
        const partRow = v2PartHit?.get(r.id, like) as { data: unknown } | undefined;
        const snippet =
          (messageHit ? snippetOf(messageHit.data, q) : null) ??
          (partRow ? snippetOf(partRow.data, q) : null);
        return { ...buildSessionSummaries([r])[0], snippet };
      }
      const hit = partHit?.get(r.id, like) as { data: unknown } | undefined;
      return { ...buildSessionSummaries([r])[0], snippet: hit ? snippetOf(hit.data, q) : null };
    });
  } catch (err) {
    logger.warn("[OpenCodeHistory] searchSessions failed", {
      dbPath,
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  } finally {
    db.close();
  }
}

export function loadTranscript(sessionId: string): HistoryMessageEntry[] {
  const dbPath = resolveOpencodeDbPath();
  const db = openReadonly(dbPath);
  if (!db) return [];
  try {
    if (tableExists(db, "session_message")) {
      const rows = db
        .prepare(
          `SELECT id, type, data, time_created FROM session_message
            WHERE session_id = ?
            ORDER BY seq ASC, id ASC`,
        )
        .all(sessionId) as V2MessageRow[];
      if (rows.length > 0) {
        const parts = tableExists(db, "session_part")
          ? (db
              .prepare(
                `SELECT message_id, ordinal, data FROM session_part
                  WHERE session_id = ?
                  ORDER BY message_id ASC, ordinal ASC`,
              )
              .all(sessionId) as V2PartRow[])
          : [];
        return buildV2Transcript(rows, parts);
      }
    }
    if (!tableExists(db, "message")) return [];
    const messages = db
      .prepare(
        `SELECT id, data FROM message
          WHERE session_id = ?
          ORDER BY time_created ASC, id ASC`,
      )
      .all(sessionId) as MessageRow[];
    if (messages.length === 0) return [];
    const parts = tableExists(db, "part")
      ? (db
          .prepare(
            `SELECT id, message_id, data FROM part
              WHERE session_id = ?
              ORDER BY time_created ASC, id ASC`,
          )
          .all(sessionId) as PartRow[])
      : [];
    return buildTranscript(messages, parts);
  } catch (err) {
    logger.warn("[OpenCodeHistory] loadTranscript failed", {
      dbPath,
      sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  } finally {
    db.close();
  }
}
