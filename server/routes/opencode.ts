import { Router, type Request, type Response } from "express";
import http from "http";
import { resolveScope } from "../lib/scope.js";
import {
  OPENCODE_PROXY_HOST,
  currentOpencodePort,
  startOpencode,
  statusOpencode,
  stopOpencode,
} from "../lib/opencode-server.js";

function copyHeaders(source: http.IncomingHttpHeaders, skip: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (skip.includes(key.toLowerCase())) continue;
    if (typeof value === "string") out[key] = value;
    else if (Array.isArray(value)) out[key] = value[0];
  }
  return out;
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

// Proxy: forwards every method/path/query to the opencode HTTP API.
// Express 5: the remaining path (with query string) lands in req.url.
router.use("/:projectId/proxy", (req, res) => {
  const port = currentOpencodePort(String(req.params.projectId));
  if (!port) {
    res.status(409).json({ error: "opencode not running" });
    return;
  }

  // express.json() runs before routes and consumes JSON bodies; re-serialize
  // what it parsed. Any other body is still on the wire and gets piped.
  const contentType = String(req.headers["content-type"] || "");
  const bodyParsed = req.body !== undefined && contentType.includes("application/json");
  const headers = copyHeaders(req.headers, ["host", "connection", "transfer-encoding", "content-length"]);
  headers.host = `${OPENCODE_PROXY_HOST}:${port}`;

  const upstream = http.request(
    {
      host: OPENCODE_PROXY_HOST,
      port,
      method: req.method,
      path: `/${req.url.replace(/^\/+/, "")}`,
      headers,
    },
    (upRes) => {
      const upType = String(upRes.headers["content-type"] || "");
      res.status(upRes.statusCode || 502);
      const upHeaders = copyHeaders(upRes.headers, ["transfer-encoding", "content-length"]);
      for (const [key, value] of Object.entries(upHeaders)) res.setHeader(key, value);

      if (upType.includes("text/event-stream")) {
        res.setHeader("cache-control", "no-cache, no-transform");
        res.setHeader("x-accel-buffering", "no");
        res.flushHeaders();
        upRes.on("data", (chunk: Buffer) => res.write(chunk));
        upRes.on("end", () => res.end());
      } else {
        upRes.pipe(res);
      }
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.status(502).json({ error: "opencode proxy request failed" });
    else res.end();
  });
  res.on("close", () => upstream.destroy());

  if (bodyParsed) {
    const body = Buffer.from(JSON.stringify(req.body));
    upstream.setHeader("content-type", "application/json");
    upstream.setHeader("content-length", String(body.length));
    upstream.end(body);
  } else if (req.method !== "GET" && req.method !== "HEAD") {
    req.pipe(upstream);
  } else {
    upstream.end();
  }
});

export default router;
