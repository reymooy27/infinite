import { Router, type Request, type Response } from "express";
import http from "http";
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
  return { port, password: currentOpencodePassword(projectId), directory: scope.directory };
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
          res.json(asArray(dataOf(reply.json)).map((session) => toV1Session(session)));
          return;
        }
        if (method === "POST") {
          const body = asRecord(req.body);
          const payload: Record<string, unknown> = { location: { directory: ctx.directory } };
          if (typeof body.title === "string") payload.title = body.title;
          if (typeof body.agent === "string") payload.agent = body.agent;
          if (typeof body.parentID === "string") payload.parentID = body.parentID;
          const model = normalizeModelRef(body.model);
          if (model) payload.model = model;
          const reply = await requestV2(ctx, "POST", "/api/session", payload);
          if (!reply.ok) return sendUpstreamError(res, reply);
          res.json(toV1Session(dataOf(reply.json)));
          return;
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
          res.json(translateV2Messages(result.messages));
          return;
        }

        if (parts.length === 3 && method === "POST" && c === "message") {
          const built = buildV2PromptRequest(req.body);
          if (built.model) {
            const reply = await requestV2(
              ctx,
              "POST",
              `/api/session/${encodeSegment(sessionID)}/model`,
              { model: built.model },
            );
            if (!reply.ok) return sendUpstreamError(res, reply);
          }
          if (built.agent) {
            const reply = await requestV2(
              ctx,
              "POST",
              `/api/session/${encodeSegment(sessionID)}/agent`,
              { agent: built.agent },
            );
            if (!reply.ok) return sendUpstreamError(res, reply);
          }
          const reply = await requestV2(
            ctx,
            "POST",
            `/api/session/${encodeSegment(sessionID)}/prompt`,
            built.prompt,
          );
          if (!reply.ok) return sendUpstreamError(res, reply);
          res.json(promptResponseToV1Entry(reply.json));
          return;
        }

        if (parts.length === 3 && method === "POST" && c === "command") {
          const built = buildV2CommandRequest(req.body);
          if (built.model) {
            const reply = await requestV2(
              ctx,
              "POST",
              `/api/session/${encodeSegment(sessionID)}/model`,
              { model: built.model },
            );
            if (!reply.ok) return sendUpstreamError(res, reply);
          }
          const reply = await requestV2(
            ctx,
            "POST",
            `/api/session/${encodeSegment(sessionID)}/command`,
            built.command,
          );
          if (!reply.ok) return sendUpstreamError(res, reply);
          res.json({});
          return;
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
