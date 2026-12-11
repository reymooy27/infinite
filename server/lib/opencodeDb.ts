import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "node:module";
import { logger } from "./logger.js";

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

export function snippetOf(data: unknown, query: string): string | null {
  const parsed = parseData(data);
  if (!parsed) return null;
  const state = (parsed as { state?: { output?: unknown; input?: unknown } }).state;
  const candidate =
    typeof parsed.text === "string"
      ? parsed.text
      : typeof state?.output === "string"
        ? state.output
        : state?.input !== undefined
          ? JSON.stringify(state.input)
          : null;
  if (!candidate) return null;
  const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
  const at = candidate.toLowerCase().indexOf(query.toLowerCase());
  if (at === -1) return collapse(candidate.slice(0, MAX_SNIPPET_CHARS));
  const start = Math.max(0, at - 40);
  const end = Math.min(candidate.length, at + query.length + 100);
  const body = collapse(candidate.slice(start, end));
  return `${start > 0 ? "…" : ""}${body}${end < candidate.length ? "…" : ""}`;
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

function sessionScope(opts: HistoryListOptions): string[] {
  const filters = ["rtrim(session.directory, '/') = ?"];
  if (!opts.includeArchived) filters.push("session.time_archived IS NULL");
  if (opts.excludeSubagents) filters.push("session.parent_id IS NULL");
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
    const where = sessionScope(opts).join(" AND ");
    const rows = db
      .prepare(
        `SELECT id, title, directory, parent_id, agent, model, time_created, time_updated
           FROM session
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
    const where = sessionScope(opts).join(" AND ");
    const dir = normalizeDir(directory);
    const like = `%${escapeLike(q)}%`;
    const ids = new Set<string>();
    const titleRows = db
      .prepare(`SELECT id FROM session WHERE ${where} AND title LIKE ? ESCAPE '\\' LIMIT ?`)
      .all(dir, like, MAX_SEARCH_IDS) as Array<{ id: string }>;
    for (const r of titleRows) ids.add(r.id);
    const sessionSub = `SELECT id FROM session WHERE ${where}`;
    const partRows = db
      .prepare(
        `SELECT DISTINCT part.session_id AS id FROM part
          WHERE part.session_id IN (${sessionSub})
            AND part.data LIKE ? ESCAPE '\\'
          LIMIT ?`,
      )
      .all(dir, like, MAX_SEARCH_IDS) as Array<{ id: string }>;
    for (const r of partRows) ids.add(r.id);
    if (ids.size === 0) return [];
    const idList = [...ids];
    const rows = db
      .prepare(
        `SELECT id, title, directory, parent_id, agent, model, time_created, time_updated
           FROM session
          WHERE id IN (${idList.map(() => "?").join(",")})
          ORDER BY time_updated DESC
          LIMIT ?`,
      )
      .all(...idList, clampLimit(opts.limit)) as SessionRow[];
    const partHit = db.prepare(
      `SELECT data FROM part
        WHERE session_id = ? AND data LIKE ? ESCAPE '\\'
        ORDER BY time_created DESC LIMIT 1`,
    );
    return rows.map((r) => {
      const hit = partHit.get(r.id, like) as { data: unknown } | undefined;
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
    const messages = db
      .prepare(
        `SELECT id, data FROM message
          WHERE session_id = ?
          ORDER BY time_created ASC, id ASC`,
      )
      .all(sessionId) as MessageRow[];
    if (messages.length === 0) return [];
    const parts = db
      .prepare(
        `SELECT id, message_id, data FROM part
          WHERE session_id = ?
          ORDER BY time_created ASC, id ASC`,
      )
      .all(sessionId) as PartRow[];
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
