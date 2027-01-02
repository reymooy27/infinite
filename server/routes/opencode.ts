import { Router, type Request, type Response } from "express";
import http from "http";
import path from "node:path";
import { cleanThreadMessages, continueThreadPrompt, hasThreadContext, stripThreadContext } from "../lib/thread-context.js";
import { createRun, finishRun } from "../lib/thread-runs.js";
import {
  archivedProviderSessions,
  bindOpenCodeThread,
  findOpenCodeThread,
  getThread,
  mergeOpenCodeMessages,
  priorThreadMessages,
  registerOpenCodeThread,
  type ThreadMessageDto,
} from "../lib/thread-store.js";
import { resolveScope } from "../lib/scope.js";
import {
  OPENCODE_PROXY_HOST,
  currentOpencodePassword,
  currentOpencodePort,
  startOpencode,
  statusOpencode,
  stopOpencode,
} from "../lib/opencode-server.js";
import {
  basicAuthHeader,
  buildFormAnswer,
  buildV2CommandRequest,
  buildV2PromptRequest,
  createV2StreamState,
  formToV1Question,
  isPermissionReply,
  modelRefFromProviderModel,
  normalizeModelRef,
  promptResponseToV1Entry,
  toV1Commands,
  toV1Config,
  toV1FilePaths,
  toV1ProviderCatalog,
  toV1Session,
  toV1StatusMap,
  translateV2Event,
  translateV2Messages,
} from "../lib/opencode-v2.js";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// Resolves a project id OR a task id to the directory the agent should run in.
// Tasks are worktrees, so a task-scoped session is isolated from the project.
async function getProjectWithDirectory(
  req: Request,
  res: Response,
): Promise<{ id: string; directory: string; connectionId: number | null } | null> {
  const scope = await resolveScope(String(req.params.projectId));
  if (!scope || !scope.directory) {
    res.status(400).json({ error: "Project not found or has no directory" });
    return null;
  }
  return { id: scope.id, directory: scope.directory, connectionId: scope.connectionId };
}

const router = Router();

// POST /api/harness/opencode/:projectId/start
router.post("/:projectId/start", async (req, res) => {
  try {
    const project = await getProjectWithDirectory(req, res);
    if (!project) return;
    const result = await startOpencode(project);
    if (result.error) {
      res.status(result.status ?? 502).json({ error: result.error });
      return;
    }
    res.json({
      running: result.running,
      ...(typeof result.port === "number" ? { port: result.port } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to start opencode";
    res.status(500).json({ error: message });
  }
});

// POST /api/harness/opencode/:projectId/stop
router.post("/:projectId/stop", async (req, res) => {
  await stopOpencode(String(req.params.projectId));
  res.json({ running: false });
});

// GET /api/harness/opencode/:projectId/status
router.get("/:projectId/status", async (req, res) => {
  const result = await statusOpencode(String(req.params.projectId));
  if (result.status) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ running: result.running, port: result.port ?? null });
});

interface ProxyContext {
  scopeId: string;
  projectId: string;
  port: number;
  password: string | null;
  directory: string;
}

async function resolveProxyContext(req: Request, res: Response): Promise<ProxyContext | null> {
  const projectId = String(req.params.projectId);
  const port = currentOpencodePort(projectId);
  if (!port) {
    res.status(409).json({ error: "opencode not running" });
    return null;
  }
  const scope = await resolveScope(projectId);
  if (!scope?.directory) {
    res.status(400).json({ error: "Project not found or has no directory" });
    return null;
  }
  return { scopeId: scope.id, projectId: scope.projectId, port, password: currentOpencodePassword(projectId), directory: scope.directory };
}

interface UpstreamReply {
  ok: boolean;
  status: number;
  json: unknown;
  text: string;
}

function headersFor(ctx: ProxyContext, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "x-opencode-directory": ctx.directory,
    ...(ctx.password ? { authorization: basicAuthHeader(ctx.password) } : {}),
    ...extra,
  };
}

async function requestV2(
  ctx: ProxyContext,
  method: string,
  path: string,
  body?: unknown,
): Promise<UpstreamReply> {
  const headers = headersFor(ctx, body !== undefined ? { "content-type": "application/json" } : {});
  const res = await fetch(`http://${OPENCODE_PROXY_HOST}:${ctx.port}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let json: unknown;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      /* keep raw text */
    }
  }
  return { ok: res.ok, status: res.status, json, text };
}

function errorText(json: unknown, text?: string): string | undefined {
  const obj = asRecord(json);
  if (typeof obj.error === "string") return obj.error;
  const nested = asRecord(obj.error);
  if (typeof nested.message === "string") return nested.message;
  if (typeof obj.message === "string") return obj.message;
  if (typeof obj._tag === "string") return obj._tag;
  if (text && text.trim() && !text.trim().startsWith("<")) return text.trim().slice(0, 300);
  return undefined;
}

function sendUpstreamError(res: Response, reply: UpstreamReply): void {
  const message = errorText(reply.json, reply.text) ?? `opencode request failed (${reply.status})`;
  res.status(reply.status >= 400 ? reply.status : 502).json({ error: message });
}

function dataOf(json: unknown): unknown {
  const obj = asRecord(json);
  return "data" in obj ? obj.data : json;
}

// Right after a fresh `opencode serve` reports ready, the catalog loads
// lazily in waves (empty -> partial providers -> full list). Wait for a
// non-empty value that repeats after a short pause so the picker never latches
// onto an empty or partial catalog on first load.
async function requestV2Stable(
  ctx: ProxyContext,
  path: string,
  signature: (json: unknown) => string | null,
  attempts = 10,
): Promise<UpstreamReply> {
  const pause = () => new Promise((resolve) => setTimeout(resolve, 400));
  let reply = await requestV2(ctx, "GET", path);
  let prev = reply.ok ? signature(reply.json) : null;
  for (let i = 1; i < attempts; i++) {
    if (!reply.ok) return reply;
    await pause();
    const next = await requestV2(ctx, "GET", path);
    if (!next.ok) return next;
    const sig = signature(next.json);
    if (prev !== null && sig !== null && sig === prev) return next;
    reply = next;
    prev = sig;
  }
  return reply;
}

function dataCountSignature(json: unknown): string | null {
  const data = asArray(dataOf(json));
  return data.length > 0 ? String(data.length) : null;
}

function defaultModelSignature(json: unknown): string | null {
  const model = asRecord(dataOf(json));
  const id = typeof model.modelID === "string" ? model.modelID : model.id;
  const providerID = model.providerID;
  if (typeof id !== "string" || typeof providerID !== "string") return null;
  return `${providerID}/${id}`;
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

async function fetchAllMessages(
  ctx: ProxyContext,
  sessionID: string,
): Promise<{ messages: unknown[]; error?: UpstreamReply }> {
  const messages: unknown[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 100; page++) {
    const path = cursor
      ? `/api/session/${encodeSegment(sessionID)}/message?cursor=${encodeURIComponent(cursor)}`
      : `/api/session/${encodeSegment(sessionID)}/message?order=asc`;
    const reply = await requestV2(ctx, "GET", path);
    if (!reply.ok) return { messages, error: reply };
    const envelope = asRecord(reply.json);
    messages.push(...asArray(envelope.data));
    const nextCursor = asRecord(envelope.cursor).next;
    if (typeof nextCursor !== "string" || !nextCursor || nextCursor === cursor) break;
    cursor = nextCursor;
  }
  return { messages };
}

export async function readOpenCodeHandoff(scopeId: string, sessionId: string, lookup: boolean) {
  const port = currentOpencodePort(scopeId);
  const scope = await resolveScope(scopeId);
  if (!port || !scope?.directory) return null;
  const ctx: ProxyContext = {
    scopeId,
    projectId: scope.projectId,
    port,
    password: currentOpencodePassword(scopeId),
    directory: scope.directory,
  };
  const active = await requestV2(ctx, "GET", "/api/session/active");
  if (!active.ok) throw new Error("Could not check OpenCode session status");
  if (Object.hasOwn(toV1StatusMap(active.json), sessionId)) {
    throw new Error("Wait for the OpenCode turn to finish before switching harnesses");
  }

  let title: string | undefined;
  if (lookup) {
    const session = await requestV2(ctx, "GET", `/api/session/${encodeSegment(sessionId)}`);
    if (!session.ok) return null;
    const data = toV1Session(dataOf(session.json));
    if (data.id !== sessionId || typeof data.directory !== "string" ||
        path.resolve(data.directory) !== path.resolve(ctx.directory)) return null;
    if (typeof data.title === "string") title = data.title;
  }
  const history = await fetchAllMessages(ctx, sessionId);
  if (history.error) throw new Error("Could not load the OpenCode conversation");
  return { title, messages: translateV2Messages(history.messages) as unknown as ThreadMessageDto[] };
}

async function openCodeContinuation(ctx: ProxyContext, sessionId: string, threadId: string, prompt: string) {
  const prior = await priorThreadMessages(threadId);
  if (!prior.length) return prompt;
  const history = await fetchAllMessages(ctx, sessionId);
  if (history.error) throw new Error("Could not load the OpenCode conversation");
  const seeded = history.messages.some((raw) => {
    const message = asRecord(raw);
    return message.type === "user" && typeof message.text === "string" && hasThreadContext(message.text);
  });
  return seeded ? prompt : continueThreadPrompt(prior, prompt);
}

function streamEvents(ctx: ProxyContext, res: Response): void {
  const headers = headersFor(ctx, { accept: "text/event-stream", "cache-control": "no-cache" });
  const upstream = http.request(
    {
      host: OPENCODE_PROXY_HOST,
      port: ctx.port,
      method: "GET",
      path: "/api/event",
      headers,
    },
    (upRes) => {
      if ((upRes.statusCode ?? 502) !== 200) {
        let raw = "";
        upRes.setEncoding("utf8");
        upRes.on("data", (chunk: string) => {
          if (raw.length < 4000) raw += chunk;
        });
        upRes.on("end", () => {
          let json: unknown;
          try {
            json = JSON.parse(raw);
          } catch {
            /* plain error text */
          }
          const status = upRes.statusCode ?? 502;
          const message = errorText(json, raw) ?? `opencode event stream failed (${status})`;
          if (!res.headersSent) res.status(status >= 400 ? status : 502).json({ error: message });
          else res.end();
        });
        return;
      }

      res.status(200);
      res.setHeader("content-type", "text/event-stream");
      res.setHeader("cache-control", "no-cache, no-transform");
      res.setHeader("x-accel-buffering", "no");
      res.setHeader("connection", "keep-alive");
      res.flushHeaders();

      const state = createV2StreamState();
      let buffer = "";
      let dataLines: string[] = [];

      const flushData = () => {
        if (dataLines.length === 0) return;
        const raw = dataLines.join("\n");
        dataLines = [];
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return;
        }
        let frames;
        try {
          frames = translateV2Event(parsed, state);
        } catch {
          return;
        }
        for (const frame of frames) {
          const part = asRecord(frame.properties.part);
          if (part.type === "text" && typeof part.text === "string") {
            part.text = stripThreadContext(part.text);
          }
          if (!res.writableEnded) res.write(`data: ${JSON.stringify(frame)}\n\n`);
        }
      };

      const handleLine = (line: string) => {
        const clean = line.endsWith("\r") ? line.slice(0, -1) : line;
        if (clean === "") {
          flushData();
          return;
        }
        if (clean.startsWith(":")) {
          if (!res.writableEnded) res.write(": heartbeat\n\n");
          return;
        }
        if (clean.startsWith("data:")) {
          dataLines.push(clean.slice(5).replace(/^ /, ""));
        }
      };

      upRes.setEncoding("utf8");
      upRes.on("data", (chunk: string) => {
        buffer += chunk;
        let nl: number;
        while ((nl = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          handleLine(line);
        }
      });
      upRes.on("end", () => {
        if (buffer) handleLine(buffer);
        flushData();
        if (!res.writableEnded) res.end();
      });
      upRes.on("error", () => {
        if (!res.writableEnded) res.end();
      });
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.status(502).json({ error: "opencode event stream failed" });
    else if (!res.writableEnded) res.end();
  });
  res.on("close", () => upstream.destroy());
  upstream.end();
}

// Proxy: exposes the legacy opencode v1 client contract on top of the v2 API.
router.use("/:projectId/proxy", async (req, res) => {
  try {
    const ctx = await resolveProxyContext(req, res);
    if (!ctx) return;

    const method = req.method.toUpperCase();
    let pathname: string;
    try {
      pathname = new URL(req.url, "http://localhost").pathname;
    } catch {
      res.status(400).json({ error: "Bad proxy path" });
      return;
    }
    const parts = pathname
      .split("/")
      .filter(Boolean)
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      });
    const [a, b, c] = parts;

    if (method === "GET" && parts.length === 1 && a === "event") {
      streamEvents(ctx, res);
      return;
    }

    if (method === "GET" && parts.length === 1 && a === "provider") {
      const [modelsReply, providersReply] = await Promise.all([
        requestV2Stable(ctx, "/api/model", dataCountSignature),
        requestV2Stable(ctx, "/api/provider", dataCountSignature),
      ]);
      const defaultReply = await requestV2Stable(
        ctx,
        "/api/model/default",
        defaultModelSignature,
      ).catch(() => null);
      if (!modelsReply.ok) return sendUpstreamError(res, modelsReply);
      if (!providersReply.ok) return sendUpstreamError(res, providersReply);
      const models = asArray(dataOf(modelsReply.json));
      const providers = asArray(dataOf(providersReply.json));
      const defaultModel =
        defaultReply && defaultReply.ok ? dataOf(defaultReply.json) : undefined;
      res.json(toV1ProviderCatalog(models, providers, defaultModel));
      return;
    }

    if (method === "GET" && parts.length === 1 && a === "config") {
      const reply = await requestV2Stable(
        ctx,
        "/api/model/default",
        defaultModelSignature,
      );
      if (!reply.ok) return sendUpstreamError(res, reply);
      res.json(toV1Config(dataOf(reply.json)));
      return;
    }

    if (method === "GET" && parts.length === 1 && a === "command") {
      const reply = await requestV2(ctx, "GET", "/api/command");
      if (!reply.ok) return sendUpstreamError(res, reply);
      res.json(toV1Commands(dataOf(reply.json)));
      return;
    }

    if (method === "GET" && parts.length === 1 && a === "question") {
      const reply = await requestV2(ctx, "GET", "/api/form");
      if (!reply.ok) return sendUpstreamError(res, reply);
      res.json(asArray(dataOf(reply.json)).map((form) => formToV1Question(form)));
      return;
    }

    if (method === "GET" && parts.length === 2 && a === "find" && b === "file") {
      const query = typeof req.query.query === "string" ? req.query.query : "";
      const limit = Number(req.query.limit) || 80;
      const reply = await requestV2(ctx, "GET", `/api/fs/find?query=${encodeURIComponent(query)}`);
      if (!reply.ok) return sendUpstreamError(res, reply);
      res.json(toV1FilePaths(dataOf(reply.json), limit));
      return;
    }

    if (method === "POST" && parts.length === 3 && a === "question" && c === "reply") {
      const requestID = b;
      const answers = asRecord(req.body).answers;
      const listReply = await requestV2(ctx, "GET", "/api/form");
      if (!listReply.ok) return sendUpstreamError(res, listReply);
      const form = asArray(dataOf(listReply.json)).find(
        (raw) => asRecord(raw).id === requestID,
      );
      if (!form) {
        res.status(404).json({ error: "question not found" });
        return;
      }
      const formObj = asRecord(form);
      const sessionID = typeof formObj.sessionID === "string" ? formObj.sessionID : "";
      if (!sessionID) {
        res.status(400).json({ error: "question has no session" });
        return;
      }
      const answer = buildFormAnswer(formObj.fields, answers);
      const reply = await requestV2(
        ctx,
        "POST",
        `/api/session/${encodeSegment(sessionID)}/form/${encodeSegment(requestID)}/reply`,
        { answer },
      );
      if (!reply.ok) return sendUpstreamError(res, reply);
      res.json({});
      return;
    }

    if (method === "POST" && parts.length === 3 && a === "permission" && c === "reply") {
      const requestID = b;
      const replyValue = asRecord(req.body).reply;
      if (!isPermissionReply(replyValue)) {
        res.status(400).json({ error: "invalid permission reply" });
        return;
      }
      const listReply = await requestV2(ctx, "GET", "/api/permission/request");
      if (!listReply.ok) return sendUpstreamError(res, listReply);
      const permission = asArray(dataOf(listReply.json)).find(
        (raw) => asRecord(raw).id === requestID,
      );
      if (!permission) {
        res.status(404).json({ error: "permission request not found" });
        return;
      }
      const sessionID = asRecord(permission).sessionID;
      if (typeof sessionID !== "string" || !sessionID) {
        res.status(400).json({ error: "permission request has no session" });
        return;
      }
      const reply = await requestV2(
        ctx,
        "POST",
        `/api/session/${encodeSegment(sessionID)}/permission/${encodeSegment(requestID)}/reply`,
        { decision: replyValue },
      );
      if (!reply.ok) return sendUpstreamError(res, reply);
      res.json({});
      return;
    }

    if (a === "session") {
      if (parts.length === 1) {
        if (method === "GET") {
          const query = new URLSearchParams({
            order: "desc",
            limit: "50",
            directory: ctx.directory,
          });
          const reply = await requestV2(ctx, "GET", `/api/session?${query.toString()}`);
          if (!reply.ok) return sendUpstreamError(res, reply);
          const archived = await archivedProviderSessions(ctx.projectId, "opencode");
          res.json(asArray(dataOf(reply.json)).map(toV1Session)
            .filter((session) => !archived.has(String(session.id))));
          return;
        }
        if (method === "POST") {
          const body = asRecord(req.body);
          const threadId = typeof body.threadId === "string" ? body.threadId : null;
          const run = threadId ? createRun(threadId) : null;
          if (threadId && !run) {
            res.status(409).json({ error: "Thread is already running" });
            return;
          }
          try {
            const thread = threadId ? await getThread(threadId) : null;
            if (threadId && (!thread || (thread.taskId ?? thread.projectId) !== ctx.scopeId || thread.harnessId !== "opencode")) {
              res.status(409).json({ error: "Thread is no longer using OpenCode in this project or task" });
              return;
            }
            if (thread?.providerSessionId) {
              res.json({ id: thread.providerSessionId, title: thread.title });
              return;
            }
            const payload: Record<string, unknown> = { location: { directory: ctx.directory } };
            if (thread) payload.title = thread.title;
            else if (typeof body.title === "string") payload.title = body.title;
            if (typeof body.agent === "string") payload.agent = body.agent;
            if (typeof body.parentID === "string") payload.parentID = body.parentID;
            const model = normalizeModelRef(body.model);
            if (model) payload.model = model;
            const reply = await requestV2(ctx, "POST", "/api/session", payload);
            if (!reply.ok) return sendUpstreamError(res, reply);
            const session = toV1Session(dataOf(reply.json));
            if (typeof session.id === "string") {
              if (thread) await bindOpenCodeThread(thread, session.id);
              else if (!body.parentID) await registerOpenCodeThread(ctx.scopeId, {
                id: session.id,
                title: typeof session.title === "string" ? session.title : undefined,
              });
            }
            res.json(session);
            return;
          } finally {
            if (threadId && run) finishRun(threadId, run);
          }
        }
      }

      if (parts.length === 2 && b === "status" && method === "GET") {
        const reply = await requestV2(ctx, "GET", "/api/session/active");
        if (!reply.ok) return sendUpstreamError(res, reply);
        res.json(toV1StatusMap(reply.json));
        return;
      }

      if (parts.length >= 2 && b) {
        const sessionID = b;

        if (parts.length === 2) {
          if (method === "GET") {
            const reply = await requestV2(
              ctx,
              "GET",
              `/api/session/${encodeSegment(sessionID)}`,
            );
            if (!reply.ok) return sendUpstreamError(res, reply);
            res.json(toV1Session(dataOf(reply.json)));
            return;
          }
          if (method === "PATCH") {
            const body = asRecord(req.body);
            const payload: Record<string, unknown> = {};
            if (typeof body.title === "string") payload.title = body.title;
            if (typeof body.archived === "boolean") payload.archived = body.archived;
            if (body.metadata !== undefined) payload.metadata = body.metadata;
            const reply = await requestV2(
              ctx,
              "PATCH",
              `/api/session/${encodeSegment(sessionID)}`,
              payload,
            );
            if (!reply.ok) return sendUpstreamError(res, reply);
            res.json({});
            return;
          }
          if (method === "DELETE") {
            const reply = await requestV2(
              ctx,
              "DELETE",
              `/api/session/${encodeSegment(sessionID)}`,
            );
            if (!reply.ok) return sendUpstreamError(res, reply);
            res.json({});
            return;
          }
        }

        if (parts.length === 3 && method === "GET" && c === "message") {
          const result = await fetchAllMessages(ctx, sessionID);
          if (result.error) return sendUpstreamError(res, result.error);
          const thread = await findOpenCodeThread(ctx.scopeId, sessionID);
          const messages = translateV2Messages(result.messages);
          res.json(thread
            ? await mergeOpenCodeMessages(thread.id, messages as unknown as ThreadMessageDto[])
            : messages);
          return;
        }

        if (parts.length === 3 && method === "POST" && (c === "message" || c === "command")) {
          const thread = await findOpenCodeThread(ctx.scopeId, sessionID);
          if (!thread && (await archivedProviderSessions(ctx.projectId, "opencode")).has(sessionID)) {
            res.status(409).json({ error: "Thread has switched harnesses" });
            return;
          }
          const run = thread ? createRun(thread.id) : null;
          if (thread && !run) {
            res.status(409).json({ error: "Thread is already running" });
            return;
          }
          try {
            if (thread && (await getThread(thread.id))?.providerSessionId !== sessionID) {
              res.status(409).json({ error: "Thread has switched harnesses" });
              return;
            }
            const sessionPath = `/api/session/${encodeSegment(sessionID)}`;
            const built = c === "message" ? buildV2PromptRequest(req.body) : buildV2CommandRequest(req.body);
            if (built.model) {
              const reply = await requestV2(ctx, "POST", `${sessionPath}/model`, { model: built.model });
              if (!reply.ok) return sendUpstreamError(res, reply);
            }
            if ("command" in built) {
              const reply = await requestV2(ctx, "POST", `${sessionPath}/command`, built.command);
              if (!reply.ok) return sendUpstreamError(res, reply);
              res.json({});
              return;
            }
            if (built.agent) {
              const reply = await requestV2(ctx, "POST", `${sessionPath}/agent`, { agent: built.agent });
              if (!reply.ok) return sendUpstreamError(res, reply);
            }
            if (thread) built.prompt.text = await openCodeContinuation(ctx, sessionID, thread.id, built.prompt.text);
            const reply = await requestV2(ctx, "POST", `${sessionPath}/prompt`, built.prompt);
            if (!reply.ok) return sendUpstreamError(res, reply);
            const entry = promptResponseToV1Entry(reply.json) as unknown as ThreadMessageDto;
            res.json(cleanThreadMessages([entry])[0]);
            return;
          } finally {
            if (thread && run) finishRun(thread.id, run);
          }
        }

        if (parts.length === 3 && method === "POST" && c === "summarize") {
          const model = modelRefFromProviderModel(req.body);
          if (model) {
            const reply = await requestV2(
              ctx,
              "POST",
              `/api/session/${encodeSegment(sessionID)}/model`,
              { model },
            );
            if (!reply.ok) return sendUpstreamError(res, reply);
          }
          const reply = await requestV2(
            ctx,
            "POST",
            `/api/session/${encodeSegment(sessionID)}/compact`,
            {},
          );
          if (!reply.ok) return sendUpstreamError(res, reply);
          res.json({});
          return;
        }

        if (parts.length === 3 && method === "POST" && c === "abort") {
          const reply = await requestV2(
            ctx,
            "POST",
            `/api/session/${encodeSegment(sessionID)}/interrupt`,
            {},
          );
          if (!reply.ok) return sendUpstreamError(res, reply);
          res.json({});
          return;
        }
      }
    }

    res.status(404).json({ error: "not found" });
  } catch (err) {
    if (!res.headersSent) {
      const message = err instanceof Error ? err.message : "opencode proxy request failed";
      res.status(502).json({ error: message });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

export default router;
