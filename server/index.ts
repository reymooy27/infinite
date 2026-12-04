import { config } from "dotenv";
import path from "path";
config({ path: path.resolve(process.cwd(), "server/.env"), override: true });
import express from "express";
import { createServer } from "http";
import http from "http";
import https from "https";
import { WebSocket, WebSocketServer } from "ws";
import cors from "cors";
import type { IncomingMessage } from "http";
import { prisma } from "./lib/prisma.js";
import { decrypt } from "./lib/crypto.js";
import {
  createSSHSocket,
  createSFTPConnection,
  ensureLocalTunnel,
  runSSHCommand,
} from "./lib/ssh.js";
import {
  dockerStats,
  getContainerLogs,
  inspectContainer,
  listContainers,
  listImages,
  listNetworks,
  listVolumes,
  pauseContainer,
  pruneDocker,
  removeContainer,
  removeImage,
  removeNetwork,
  removeVolume,
  restartContainer,
  startContainer,
  stopContainer,
  unpauseContainer,
} from "./lib/docker.js";
import { getSysStats, killProcess } from "./lib/sysmon.js";
import { scanDiskCleanup, runDiskCleanup, isCleanupTarget, type CleanupTarget } from "./lib/diskcleanup.js";
import {
  listProfiles,
  connectVpn,
  disconnectVpn,
  getVpnLog,
  saveProfile,
  saveProfileAuth,
  deleteProfile,
  PROFILE_DIR,
} from "./lib/vpn.js";
import { logger } from "./lib/logger.js";
import bookmarksRouter from "./routes/bookmarks.js";
import notesRouter from "./routes/notes.js";
import layoutRouter from "./routes/layout.js";
import connectionsRouter from "./routes/connections.js";
import projectsRouter from "./routes/projects.js";
import devBrowserRouter from "./routes/dev-browser.js";
import routerUsageRouter from "./routes/router-usage.js";
import filesRouter from "./routes/files.js";
import pushRouter from "./routes/push.js";
import translatorRouter from "./routes/translator.js";
import voiceRouter from "./routes/voice.js";
import opencodeRouter from "./routes/opencode.js";

const LOCAL_USER_ID = "local-user";

const app = express();
app.set("trust proxy", 1);
const server = createServer(app);
const wss = new WebSocketServer({
  noServer: true,
});
const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:7890",
  "http://127.0.0.1:7890",
  "http://localhost:9871",
  "http://127.0.0.1:9871",
];

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS || DEFAULT_ALLOWED_ORIGINS.join(",")
)
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: true,
    credentials: true,
  }),
);
// ponytail: global 25mb so OpenCode image attachments (base64 file parts in a
// JSON prompt) fit. Ceiling: every JSON route shares this cap. Upgrade path:
// move the higher limit onto a path-scoped parser mounted before this line.
app.use(express.json({ limit: "25mb" }));

app.use((req, res, next) => {
  const started = Date.now();
  res.on("finish", () => {
    logger.info(
      `[HTTP] ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`,
    );
  });
  next();
});

// Domain routes
app.use("/api/bookmarks", bookmarksRouter);
app.use("/api/notes", notesRouter);
app.use("/api/layout", layoutRouter);
app.use("/api/connections", connectionsRouter);
app.use("/api/projects", projectsRouter);
app.use("/api/projects", filesRouter);
app.use("/api/dev-browser", devBrowserRouter);
app.use("/api/router-usage", routerUsageRouter);
app.use("/api/push", pushRouter);
app.use("/api/translator", translatorRouter);
app.use("/api/voice", voiceRouter);
app.use("/api/opencode", opencodeRouter);

function resolveConfiguredPublicServerBaseUrl() {
  const configured =
    process.env.PUBLIC_SERVER_URL || process.env.VITE_WS_URL || "";

  if (!configured) return null;
  if (configured.startsWith("http://") || configured.startsWith("https://")) {
    return configured.replace(/\/+$/, "");
  }
  if (configured.startsWith("ws://") || configured.startsWith("wss://")) {
    return configured.replace(/^ws/, "http").replace(/\/+$/, "");
  }
  return `https://${configured.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
}

function getPublicServerBaseUrl(req: express.Request) {
  const configured = resolveConfiguredPublicServerBaseUrl();
  if (configured) return configured;

  const forwardedProtoHeader = req.headers["x-forwarded-proto"];
  const forwardedProto = Array.isArray(forwardedProtoHeader)
    ? forwardedProtoHeader[0]
    : forwardedProtoHeader;
  const protocol = forwardedProto || req.protocol || "http";
  return `${protocol}://${req.get("host")}`.replace(/\/+$/, "");
}

function normalizeTunnelScheme(value: unknown) {
  return value === "https" ? "https" : "http";
}

app.post("/api/tunnels", async (req, res) => {
  const userId = getUserIdFromRequest(req);

  const connectionId = parseInt(String(req.body?.connectionId || "0"), 10);
  const targetHost =
    typeof req.body?.targetHost === "string" && req.body.targetHost
      ? req.body.targetHost
      : "127.0.0.1";
  const targetPort = parseInt(String(req.body?.targetPort || "0"), 10);
  const scheme = normalizeTunnelScheme(req.body?.scheme);

  if (!connectionId || !targetPort) {
    res.status(400).json({ error: "Missing connectionId or targetPort" });
    return;
  }

  try {
    const connection = await loadConnection(connectionId, userId);
    const tunnel = await ensureLocalTunnel(connection, targetHost, targetPort);
    const publicBaseUrl = getPublicServerBaseUrl(req);
    const publicTunnelBaseUrl = `${publicBaseUrl}/api/tunnels/${connectionId}/${targetPort}/${scheme}`;
    res.json({
      ...tunnel,
      url: publicTunnelBaseUrl,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create tunnel";
    logger.error("[Tunnel] Failed to create local tunnel", {
      connectionId,
      targetHost,
      targetPort,
      error: message,
    });
    res.status(500).json({ error: message });
  }
});

app.use("/api/tunnels/:connectionId/:targetPort/:scheme", async (req, res) => {
  const userId = getUserIdFromRequest(req);
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const targetPort = parseInt(String(req.params.targetPort || "0"), 10);
  const scheme = normalizeTunnelScheme(req.params.scheme);

  if (!connectionId || !targetPort) {
    res.status(400).json({ error: "Missing connectionId or targetPort" });
    return;
  }

  try {
    const connection = await loadConnection(connectionId, userId);
    const tunnel = await ensureLocalTunnel(connection, "127.0.0.1", targetPort);
    const requestPath = req.url || "/";
    const upstreamHeaders = { ...req.headers };
    upstreamHeaders.host = `localhost:${targetPort}`;
    delete upstreamHeaders.connection;
    delete upstreamHeaders["content-length"];

    const upstreamRequest = (scheme === "https" ? https : http).request(
      {
        protocol: `${scheme}:`,
        hostname: "127.0.0.1",
        port: tunnel.localPort,
        method: req.method,
        path: requestPath,
        headers: upstreamHeaders,
      },
      (upstreamResponse) => {
        const responseHeaders = { ...upstreamResponse.headers };
        const location = upstreamResponse.headers.location;

        if (location) {
          try {
            const localOrigin = `${scheme}://localhost:${targetPort}`;
            const redirectTarget = new URL(location, `${localOrigin}/`);
            const isLocalRedirect =
              (redirectTarget.hostname === "localhost" ||
                redirectTarget.hostname === "127.0.0.1" ||
                redirectTarget.hostname === "0.0.0.0") &&
              Number(redirectTarget.port || (scheme === "https" ? "443" : "80")) === targetPort;

            if (isLocalRedirect) {
              responseHeaders.location =
                `${getPublicServerBaseUrl(req)}/api/tunnels/${connectionId}/${targetPort}/${scheme}` +
                `${redirectTarget.pathname}${redirectTarget.search}${redirectTarget.hash}`;
            }
          } catch {}
        }

        res.status(upstreamResponse.statusCode || 502);
        Object.entries(responseHeaders).forEach(([key, value]) => {
          if (value === undefined) return;
          res.setHeader(key, value as string | string[]);
        });
        upstreamResponse.pipe(res);
      },
    );

    upstreamRequest.on("error", (err) => {
      logger.error("[Tunnel] Upstream proxy error", {
        connectionId,
        targetPort,
        error: err.message,
      });
      if (!res.headersSent) {
        res.status(502).json({ error: "Tunnel proxy request failed" });
      } else {
        res.end();
      }
    });

    req.pipe(upstreamRequest);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to proxy tunnel request";
    logger.error("[Tunnel] Failed to proxy request", {
      connectionId,
      targetPort,
      error: message,
    });
    if (!res.headersSent) {
      res.status(500).json({ error: message });
    }
  }
});


// ---------------- Docker Manager API ----------------
// All Docker operations run over SSH against a saved connection.

async function withConnection<T>(
  req: express.Request,
  connectionId: number,
  fn: (connection: Awaited<ReturnType<typeof loadConnection>>) => Promise<T>,
): Promise<T> {
  const userId = getUserIdFromRequest(req);
  const connection = await loadConnection(connectionId, userId);
  return fn(connection);
}

app.get("/api/docker/:connectionId/containers", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  try {
    await withConnection(req, connectionId, async (connection) => {
      const all = req.query.all === "1" || req.query.all === "true";
      const containers = await listContainers(connection, { all });
      const stats = await dockerStats(connection);
      // docker ps --no-trunc gives 64-char IDs, docker stats gives 12-char short IDs
      const merged = containers.map((c: { id: string }) => {
        const stat = stats[c.id] ?? stats[c.id.slice(0, 12)];
        return {
          ...c,
          cpuPerc: stat?.cpuPerc ?? "",
          memUsage: stat?.memUsage ?? "",
          memPerc: stat?.memPerc ?? "",
          netIO: stat?.netIO ?? "",
          blockIO: stat?.blockIO ?? "",
          pids: stat?.pids ?? "",
        };
      });
      res.json({ containers: merged });
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list containers";
    logger.error("[Docker] list containers failed", { connectionId, error: message });
    res.status(500).json({ error: message });
  }
});

app.get("/api/docker/:connectionId/images", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  try {
    await withConnection(req, connectionId, async (connection) => {
      const images = await listImages(connection);
      res.json({ images });
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list images";
    res.status(500).json({ error: message });
  }
});

app.get("/api/docker/:connectionId/volumes", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  try {
    await withConnection(req, connectionId, async (connection) => {
      const volumes = await listVolumes(connection);
      res.json({ volumes });
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list volumes";
    res.status(500).json({ error: message });
  }
});

app.get("/api/docker/:connectionId/networks", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  try {
    await withConnection(req, connectionId, async (connection) => {
      const networks = await listNetworks(connection);
      res.json({ networks });
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list networks";
    res.status(500).json({ error: message });
  }
});

app.post("/api/docker/:connectionId/containers/:action", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const action = String(req.params.action || "");
  const id = String(req.body?.id || "");
  const allowed = ["start", "stop", "restart", "pause", "unpause", "remove"];
  if (!connectionId || !id) {
    res.status(400).json({ error: "Missing connectionId or id" });
    return;
  }
  if (!allowed.includes(action)) {
    res.status(400).json({ error: `Unknown action: ${action}` });
    return;
  }
  try {
    const result = await withConnection(req, connectionId, async (connection) => {
      switch (action) {
        case "start":
          return startContainer(connection, id);
        case "stop":
          return stopContainer(connection, id);
        case "restart":
          return restartContainer(connection, id);
        case "pause":
          return pauseContainer(connection, id);
        case "unpause":
          return unpauseContainer(connection, id);
        case "remove":
          return removeContainer(connection, id, Boolean(req.body?.force));
        default:
          return { ok: false, message: "Unknown action" };
      }
    });
    if ((result as { ok: boolean }).ok) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Docker action failed";
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/docker/:connectionId/images/remove", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const id = String(req.body?.id || "");
  if (!connectionId || !id) {
    res.status(400).json({ error: "Missing connectionId or id" });
    return;
  }
  try {
    const result = await withConnection(req, connectionId, (connection) =>
      removeImage(connection, id, Boolean(req.body?.force)),
    );
    if (result.ok) res.json(result);
    else res.status(400).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to remove image";
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/docker/:connectionId/volumes/remove", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const name = String(req.body?.name || "");
  if (!connectionId || !name) {
    res.status(400).json({ error: "Missing connectionId or name" });
    return;
  }
  try {
    const result = await withConnection(req, connectionId, (connection) =>
      removeVolume(connection, name, Boolean(req.body?.force)),
    );
    if (result.ok) res.json(result);
    else res.status(400).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to remove volume";
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/docker/:connectionId/networks/remove", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const id = String(req.body?.id || "");
  if (!connectionId || !id) {
    res.status(400).json({ error: "Missing connectionId or id" });
    return;
  }
  try {
    const result = await withConnection(req, connectionId, (connection) =>
      removeNetwork(connection, id),
    );
    if (result.ok) res.json(result);
    else res.status(400).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to remove network";
    res.status(500).json({ ok: false, message });
  }
});

app.get("/api/docker/:connectionId/containers/:id/logs", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const id = String(req.params.id || "");
  if (!connectionId || !id) {
    res.status(400).json({ error: "Missing connectionId or id" });
    return;
  }
  try {
    const logs = await withConnection(req, connectionId, (connection) =>
      getContainerLogs(connection, id, {
        tail: req.query.tail ? parseInt(String(req.query.tail), 10) : undefined,
        since: req.query.since ? String(req.query.since) : undefined,
      }),
    );
    res.json({ logs });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch logs";
    res.status(500).json({ error: message });
  }
});

app.get("/api/docker/:connectionId/containers/:id/inspect", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const id = String(req.params.id || "");
  if (!connectionId || !id) {
    res.status(400).json({ error: "Missing connectionId or id" });
    return;
  }
  try {
    const inspect = await withConnection(req, connectionId, (connection) =>
      inspectContainer(connection, id),
    );
    res.json({ inspect });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to inspect container";
    res.status(500).json({ error: message });
  }
});

app.post("/api/docker/:connectionId/prune", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  try {
    const result = await withConnection(req, connectionId, (connection) =>
      pruneDocker(connection, { volumes: Boolean(req.body?.volumes) }),
    );
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to prune";
    res.status(500).json({ error: message });
  }
});

// ---------------- System Monitor API (btop-style) ----------------
app.get("/api/sysmon/:connectionId/stats", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  try {
    const stats = await withConnection(req, connectionId, (connection) =>
      getSysStats(connection, {
        sort: req.query.sort === "mem" ? "mem" : "cpu",
      }),
    );
    res.json(stats);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to read stats";
    res.status(500).json({ error: message });
  }
});

app.post("/api/sysmon/:connectionId/kill", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const pid = parseInt(String(req.body?.pid || "0"), 10);
  const signal = req.body?.signal === "KILL" ? "KILL" : "TERM";
  if (!connectionId || !pid) {
    res.status(400).json({ error: "Missing connectionId or pid" });
    return;
  }
  try {
    const result = await withConnection(req, connectionId, (connection) =>
      killProcess(connection, pid, signal),
    );
    if (result.ok) res.json(result);
    else res.status(400).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to kill process";
    res.status(500).json({ ok: false, message });
  }
});

// Reclaimable space per category. Read-only — nothing here deletes anything.
app.get("/api/sysmon/:connectionId/disk-cleanup", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  try {
    const targets = await withConnection(req, connectionId, (connection) => scanDiskCleanup(connection));
    res.json({ targets });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to scan disk cleanup";
    logger.error("[DiskCleanup] scan failed", { connectionId, error: message });
    res.status(500).json({ error: message });
  }
});

app.post("/api/sysmon/:connectionId/disk-cleanup", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  // The body is untrusted: anything that is not a known target id is dropped
  // rather than passed along, so a caller can only ever *select* a cleanup that
  // already exists in the command table.
  const raw = Array.isArray(req.body?.targets) ? req.body.targets : [];
  const targets = raw.filter(isCleanupTarget) as CleanupTarget[];
  if (targets.length === 0) {
    res.status(400).json({ error: "No valid cleanup targets" });
    return;
  }
  try {
    const result = await withConnection(req, connectionId, (connection) => runDiskCleanup(connection, targets));
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to run disk cleanup";
    logger.error("[DiskCleanup] run failed", { connectionId, error: message });
    res.status(500).json({ error: message });
  }
});

// ---------------- VPN (OpenVPN via openvpn-client@ systemd units) ----------------
app.get("/api/vpn/:connectionId/profiles", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  try {
    const profiles = await withConnection(req, connectionId, (connection) => listProfiles(connection));
    res.json({ profiles, dir: PROFILE_DIR });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list VPN profiles";
    res.status(500).json({ error: message });
  }
});

function vpnToggleHandler(action: "connect" | "disconnect") {
  return async (req: express.Request, res: express.Response) => {
    const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
    if (!connectionId) {
      res.status(400).json({ ok: false, message: "Missing connectionId" });
      return;
    }
    const profile = String(req.body?.profile || "");
    try {
      const result = await withConnection(req, connectionId, (connection) =>
        action === "connect" ? connectVpn(connection, profile) : disconnectVpn(connection, profile || undefined),
      );
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : `Failed to ${action} VPN`;
      logger.error(`[VPN] ${action} failed`, { connectionId, error: message });
      res.status(500).json({ ok: false, message });
    }
  };
}

app.post("/api/vpn/:connectionId/connect", vpnToggleHandler("connect"));
app.post("/api/vpn/:connectionId/disconnect", vpnToggleHandler("disconnect"));

app.get("/api/vpn/:connectionId/log", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ error: "Missing connectionId" });
    return;
  }
  const profile = String(req.query.profile || "");
  try {
    const log = await withConnection(req, connectionId, (connection) => getVpnLog(connection, profile || undefined));
    res.json({ log });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to read VPN log";
    res.status(500).json({ error: message });
  }
});

app.post("/api/vpn/:connectionId/profile", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ ok: false, message: "Missing connectionId" });
    return;
  }
  const { filename, content } = req.body ?? {};
  try {
    const result = await withConnection(req, connectionId, (connection) =>
      saveProfile(connection, String(filename || ""), String(content ?? "")),
    );
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save profile";
    logger.error("[VPN] save profile failed", { connectionId, error: message });
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/vpn/:connectionId/auth", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  if (!connectionId) {
    res.status(400).json({ ok: false, message: "Missing connectionId" });
    return;
  }
  const { name, username, password } = req.body ?? {};
  try {
    const result = await withConnection(req, connectionId, (connection) =>
      saveProfileAuth(connection, String(name || ""), String(username ?? ""), String(password ?? "")),
    );
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save credentials";
    logger.error("[VPN] save auth failed", { connectionId, error: message });
    res.status(500).json({ ok: false, message });
  }
});

app.delete("/api/vpn/:connectionId/profile", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const name = String(req.query.name || "");
  if (!connectionId || !name) {
    res.status(400).json({ ok: false, message: "Missing connectionId or name" });
    return;
  }
  try {
    const result = await withConnection(req, connectionId, (connection) => deleteProfile(connection, name));
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete profile";
    logger.error("[VPN] delete profile failed", { connectionId, error: message });
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/ssh/:connectionId/set-clipboard", async (req, res) => {
  const connectionId = parseInt(String(req.params.connectionId || "0"), 10);
  const filePath = String(req.body?.path || "");
  if (!connectionId || !filePath.startsWith("/")) {
    res.status(400).json({ error: "Missing connectionId or path" });
    return;
  }
  const command = [
    `if command -v wl-copy >/dev/null 2>&1 && wl-copy -t image/png < '${filePath}' 2>/dev/null; then`,
    `echo wayland`,
    `elif command -v xclip >/dev/null 2>&1 && xclip -selection clipboard -t image/png -i '${filePath}' 2>/dev/null; then`,
    `echo x11`,
    `elif [ "$(uname)" = "Darwin" ] && osascript -e 'set the clipboard to (read (POSIX file "${filePath}") as «class PNGf»)' 2>/dev/null; then`,
    `echo macos`,
    `else exit 3; fi`,
  ].join(" ");
  try {
    const result = await withConnection(req, connectionId, (connection) =>
      runSSHCommand(connection, command, { timeoutMs: 10000 }),
    );
    if (result.code === 0) {
      res.json({ ok: true, method: result.stdout.trim() });
    } else {
      res.status(400).json({
        ok: false,
        error:
          "No clipboard tool on remote (needs wl-copy, xclip, or macOS osascript)",
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to set clipboard";
    res.status(500).json({ ok: false, error: message });
  }
});


// Per-user active SSH session tracking
const userSessions = new Map<string, Set<import("ws").WebSocket>>();

app.get("/health", async (_req, res) => {
  let dbOk = false;
  try {
    await prisma.$queryRawUnsafe("SELECT 1");
    dbOk = true;
  } catch {}
  const activeConnections = Array.from(userSessions.values()).reduce(
    (sum, s) => sum + s.size,
    0,
  );
  const status = dbOk ? "ok" : "degraded";
  res.status(dbOk ? 200 : 503).json({
    status,
    db: dbOk ? "connected" : "unreachable",
    activeConnections,
    timestamp: new Date().toISOString(),
  });
});

interface ConnectionRow {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: string;
  passwordEncrypted: string | null;
  privateKeyEncrypted: string | null;
  userId: string;
}

// Local-only mode: no auth required
function getUserIdFromRequest(_req: express.Request): string {
  void _req;
  return LOCAL_USER_ID;
}

function getUserIdFromSession(_req: IncomingMessage): string {
  void _req;
  return LOCAL_USER_ID;
}

async function loadConnection(connId: number, userId: string) {
  let row: ConnectionRow | null;
  try {
    row = (await prisma.connection.findFirst({
      where: { id: connId, userId },
    })) as ConnectionRow | null;
  } catch (err) {
    logger.error(`[WS] Database error fetching connection ${connId}`, {
      error: err instanceof Error ? err.message : String(err),
    });
    throw new Error("Database error");
  }

  if (!row) {
    throw new Error("Connection not found");
  }

  const secret = process.env.ENCRYPTION_SECRET;
  if (!secret) {
    throw new Error("ENCRYPTION_SECRET not set");
  }

  const connection: {
    id: number;
    name: string;
    host: string;
    port: number;
    username: string;
    authType: "password" | "key";
    password?: string;
    privateKey?: string;
  } = {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    username: row.username,
    authType: row.authType as "password" | "key",
  };

  try {
    if (row.passwordEncrypted) {
      connection.password = decrypt(row.passwordEncrypted, secret);
    }
    if (row.privateKeyEncrypted) {
      connection.privateKey = decrypt(row.privateKeyEncrypted, secret);
    }
  } catch (err) {
    logger.error(`[WS] Connection ${connId}: Failed to decrypt credentials`, {
      error: err instanceof Error ? err.message : String(err),
    });
    throw new Error("Failed to decrypt credentials");
  }

  return connection;
}

server.on("upgrade", (req: IncomingMessage, socket, head) => {
  const pathname = req.url ? new URL(req.url, "http://localhost").pathname : "";

  if (pathname === "/ws/ssh" || pathname === "/ws/sftp") {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  } else {
    socket.destroy();
  }
});

wss.on("connection", async (ws, req) => {
  const rawUrl = req.url || "";
  const u = new URL(rawUrl, "http://localhost");
  const pathname = u.pathname;

  // SFTP endpoint — file transfer only, no shell
  if (pathname === "/ws/sftp") {
    const connId = parseInt(u.searchParams.get("connectionId") || "0", 10);

    if (!connId) {
      ws.send(JSON.stringify({ type: "error", message: "Missing connectionId" }));
      ws.close();
      return;
    }

    try {
      const connection = await loadConnection(connId, getUserIdFromSession(req));
      createSFTPConnection(connection, ws as Parameters<typeof createSFTPConnection>[1]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load connection";
      ws.send(JSON.stringify({ type: "error", message }));
      ws.close();
    }
    return;
  }

  // SSH endpoint
  const userId = getUserIdFromSession(req);

  const sessions = userSessions.get(userId) || new Set();
  sessions.add(ws);
  userSessions.set(userId, sessions);
  ws.on("close", () => {
    sessions.delete(ws);
    if (sessions.size === 0) userSessions.delete(userId);
  });

  const connId = parseInt(u.searchParams.get("connectionId") || "0", 10);
  const windowId = u.searchParams.get("windowId") || "";
  const initialDirectory = u.searchParams.get("directory") || undefined;
  const replayOnAttach = u.searchParams.get("replay") !== "0";
  const useTmux = u.searchParams.get("useTmux") === "1";
  const projectId = u.searchParams.get("projectId") || "";
  const tabId = u.searchParams.get("tabId") || "";

  logger.info(
    `[WS] SSH connection, connectionId: ${connId}, userId: ${userId}`,
  );

  if (!connId) {
    ws.send(JSON.stringify({ type: "error", message: "Missing connectionId" }));
    ws.close();
    return;
  }

  try {
    const connection = await loadConnection(connId, userId);

    createSSHSocket(
      connection,
      ws as Parameters<typeof createSSHSocket>[1],
      windowId,
      initialDirectory,
      replayOnAttach,
      useTmux,
      projectId,
      tabId,
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load SSH connection";
    logger.error(`[WS] Connection ${connId}: setup failed`, { error: message });
    ws.send(JSON.stringify({ type: "error", message }));
    ws.close();
  }
});

wss.on("error", (err) => {
  logger.error(`[WS] WebSocket server error`, { error: err.message });
});

const PORT = process.env.WS_PORT || 7891;
server.listen(PORT, () => {
  logger.info(`Server started`, {
    port: PORT,
    env: process.env.NODE_ENV || "development",
  });
});

// Graceful shutdown
function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down...`);
  wss.clients.forEach((ws) => ws.close(1001, "Server shutting down"));
  server.close(() => {
    logger.info("Server closed");
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// A stray ssh2/socket stream error must not take down every live SSH session;
// without these the process aborts on the next desynced tunnel packet.
process.on("uncaughtException", (err) =>
  logger.error("[Fatal] Uncaught exception", { error: err.stack || err.message }),
);
process.on("unhandledRejection", (reason) =>
  logger.error("[Fatal] Unhandled rejection", {
    error: String((reason as Error)?.stack || reason),
  }),
);
