import { Client, ClientChannel, SFTPWrapper } from "ssh2";
import net from "net";
import type { AddressInfo } from "net";
import path from "path";
import { logger } from "./logger.js";
import { fromSftpPath } from "./win-path.js";

const ERR_UNHANDLED = "ERR_UNHANDLED_ERROR";

export interface SSHConnection {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: "password" | "key";
  password?: string;
  privateKey?: string;
}

interface WebSocketMessage {
  type: string;
  data?: string;
  cols?: number;
  rows?: number;
}

function safeSocketSend(
  ws: { send: (data: string | Buffer) => void } | undefined,
  data: string | Buffer,
) {
  if (!ws) return;
  try {
    ws.send(data);
  } catch {}
}

function safeSocketClose(ws: { close: () => void } | undefined) {
  if (!ws) return;
  try {
    ws.close();
  } catch {}
}

function quoteShellArg(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// APC string the terminal never renders — marks the end of the injected bootstrap.
// The server withholds all PTY output until it sees this, then forwards only what
// follows, so bootstrap commands never reach the browser (see gate in stream.on("data")).
const BOOTSTRAP_SENTINEL = "\x1b_INFBOOT\x1b\\";
// Never stay blank: if the sentinel is somehow missed, open the gate anyway.
const BOOTSTRAP_GATE_TIMEOUT_MS = 4000;
// Tags bootstrap lines so each shell's own history filter drops them. Uses `: TAG`
// (a no-op arg) not `# TAG` — zsh raises a parse error on `#` inside a pasted compound line.
const HISTORY_TAG = "__INFBOOT_HIST__";

function buildInitialDirectoryCommand(initialDirectory?: string) {
  if (!initialDirectory) return "";
  return `cd -- ${quoteShellArg(initialDirectory)} 2>/dev/null`;
}

function buildTmuxAutoAttachCommand(sessionName: string, initialDirectory?: string) {
  const dirArg = initialDirectory ? ` -c ${quoteShellArg(initialDirectory)}` : "";
  const n = quoteShellArg(sessionName);
  // Single physical line: shares the final bootstrap line with the sentinel so the
  // command echo lands *before* the sentinel (and is gated away), and a later detach
  // resumes mid-line without emitting a fresh prompt. set-titles scoped to this session
  // (no -g) keeps the user's global tmux config untouched; #T passes the pane title
  // through verbatim for tab naming and the bell notification.
  return (
    `if command -v tmux >/dev/null 2>&1 && [ -z "$TMUX" ]; then ` +
    `tmux has-session -t ${n} 2>/dev/null || tmux new-session -d -s ${n}${dirArg}; ` +
    `tmux set-option -t ${n} set-titles on 2>/dev/null; ` +
    `tmux set-option -t ${n} set-titles-string '#T' 2>/dev/null; ` +
    `tmux attach-session -t ${n}; fi; `
  );
}

function buildCwdTrackingBootstrap(
  initialDirectory?: string,
  opts?: { useTmux?: boolean; connectionId?: number; projectId?: string; tabId?: string },
) {
  const tmuxSessionName =
    opts?.useTmux && opts?.connectionId
      ? `inf-${opts.connectionId}${opts.projectId ? `-${opts.projectId}` : ""}${opts.tabId ? `-${opts.tabId}` : ""}`
      : undefined;
  const tmuxCmd = tmuxSessionName
    ? buildTmuxAutoAttachCommand(tmuxSessionName, initialDirectory)
    : "";

  // History guard ON — one tagged line per shell. bash: disable history recording.
  // zsh (ignores `set +o history`): append our tag to HISTORY_IGNORE and push a
  // throwaway history stack with `fc -p` so the bootstrap body isn't recorded.
  const histOn =
    `if [ -n "${"${ZSH_VERSION-}"}" ]; then HISTORY_IGNORE="${"${HISTORY_IGNORE:+$HISTORY_IGNORE|}"}*${HISTORY_TAG}*"; fc -p /dev/null 2>/dev/null; ` +
    `elif [ -n "${"${BASH_VERSION-}"}" ]; then set +o history; fi; : ${HISTORY_TAG}`;

  // History guard OFF — restore each shell. bash: drop the leaked `set +o history`
  // entry, then re-enable. zsh: pop the throwaway stack. Shares the final line with
  // the sentinel + tmux so all of it is gated / echo-free.
  const histOff =
    `if [ -n "${"${ZSH_VERSION-}"}" ]; then fc -P 2>/dev/null; ` +
    `elif [ -n "${"${BASH_VERSION-}"}" ]; then history -d ${"$(history 1 | awk '{print $1}')"} 2>/dev/null; set -o history; fi; : ${HISTORY_TAG}`;

  const commands = [
    histOn,
    buildInitialDirectoryCommand(initialDirectory),
    "__infinite_emit_cwd() { printf '\\033]7;file://%s%s\\007' \"${HOSTNAME:-localhost}\" \"$PWD\"; }",
    // Single-line hook install: zsh's line editor mangles multi-line if/then/fi pasted as one write.
    "if [ -n \"${ZSH_VERSION-}\" ]; then autoload -Uz add-zsh-hook 2>/dev/null; add-zsh-hook precmd __infinite_emit_cwd 2>/dev/null || precmd_functions+=(__infinite_emit_cwd); elif [ -n \"${BASH_VERSION-}\" ]; then case \";${PROMPT_COMMAND-};\" in *\";__infinite_emit_cwd;\"*) ;; *) PROMPT_COMMAND=\"__infinite_emit_cwd${PROMPT_COMMAND:+;$PROMPT_COMMAND}\" ;; esac; fi",
    "__infinite_emit_cwd",
    // Final physical line: sentinel opens the output gate, THEN tmux attaches (what the
    // user should see), THEN history is restored on detach.
    `printf '${"\\033_INFBOOT\\033\\\\"}'; ${tmuxCmd}${histOff}`,
  ].filter(Boolean);

  return `${commands.join("\n")}\r`;
}

const shellOsCache = new Map<number, boolean>();

function detectPosixShell(conn: Client, connectionId: number): Promise<boolean> {
  const cached = shellOsCache.get(connectionId);
  if (cached !== undefined) return Promise.resolve(cached);
  return new Promise((resolve) => {
    let settled = false;
    const done = (isPosix: boolean) => {
      if (settled) return;
      settled = true;
      shellOsCache.set(connectionId, isPosix);
      resolve(isPosix);
    };
    conn.exec("uname -s", (err, stream) => {
      if (err || !stream) {
        done(true);
        return;
      }
      let out = "";
      stream.on("data", (d: Buffer) => {
        out += d.toString("utf8");
      });
      stream.on("close", (code: number) => {
        done(code === 0 && /(linux|darwin|bsd|solaris|aix|gnu)/i.test(out));
      });
      stream.on("error", () => done(true));
    });
  });
}

interface ActiveSession {
  conn: Client;
  stream: ClientChannel;
  ws?: {
    send: (data: string | Buffer) => void;
    close: () => void;
    on: (event: string, cb: (msg: unknown) => void) => void;
  };
  cleanupTimer?: ReturnType<typeof setTimeout>;
  recentOutput: Buffer[];
  recentOutputBytes: number;
  tmuxSessionName?: string;
  posix?: boolean;
  // Output gate: withhold PTY bytes from the browser until the bootstrap sentinel
  // is seen, so injected bootstrap commands never render. Undefined once the gate is open.
  gateBuffer?: Buffer;
  gateTimer?: ReturnType<typeof setTimeout>;
}

interface PendingSessionStart {
  conn: Client;
  ws?: {
    send: (data: string | Buffer) => void;
    close: () => void;
    on: (event: string, cb: (msg: unknown) => void) => void;
  };
  cancelled: boolean;
}

interface ActiveTunnel {
  conn: Client;
  server: net.Server;
  localPort: number;
}

const sessions = new Map<string, ActiveSession>();
const pendingSessionStarts = new Map<string, PendingSessionStart>();
const tunnels = new Map<string, ActiveTunnel>();
const tunnelCreations = new Map<string, Promise<ActiveTunnel>>();
const SESSION_TIMEOUT = 1000 * 60 * 60 * 8; // 8 hours
const CHUNK_SIZE = 64 * 1024; // 64KB for file transfer chunks
const MAX_RECENT_OUTPUT_BYTES = 256 * 1024;

interface ActiveUpload {
  sftp: SFTPWrapper;
  handle: Buffer;
  filePath: string;
  bytesWritten: number;
  fileSize: number;
}

interface ActiveDownload {
  fileName: string;
  fileSize: number;
  cleanup: () => void;
}

interface RemoteDirectoryEntry {
  filename: string;
  attrs: {
    isDirectory?: () => boolean;
    size?: number;
  };
}

const activeUploads = new Map<string, ActiveUpload>();
const activeDownloads = new Map<string, ActiveDownload>();

function cleanupDownload(downloadId: string) {
  const download = activeDownloads.get(downloadId);
  if (!download) return;
  activeDownloads.delete(downloadId);
  download.cleanup();
}

function openGate(session: ActiveSession) {
  if (session.gateTimer) {
    clearTimeout(session.gateTimer);
    session.gateTimer = undefined;
  }
  const pending = session.gateBuffer;
  session.gateBuffer = undefined;
  if (pending && pending.length > 0) {
    appendRecentOutput(session, pending);
    safeSocketSend(session.ws, pending);
  }
}

// Returns the bytes that should reach the browser. While the gate is closed,
// buffers everything and looks for the bootstrap sentinel; once seen, drops the
// sentinel and everything before it (the injected bootstrap) and opens the gate,
// returning only the trailing bytes. Returns null while still withholding.
function gateOutput(session: ActiveSession, data: Buffer): Buffer | null {
  if (session.gateBuffer === undefined) return data; // gate already open
  session.gateBuffer = Buffer.concat([session.gateBuffer, data]);
  const sentinel = Buffer.from(BOOTSTRAP_SENTINEL, "binary");
  const idx = session.gateBuffer.indexOf(sentinel);
  if (idx === -1) return null;
  const after = session.gateBuffer.subarray(idx + sentinel.length);
  session.gateBuffer = undefined;
  if (session.gateTimer) {
    clearTimeout(session.gateTimer);
    session.gateTimer = undefined;
  }
  return after.length > 0 ? Buffer.from(after) : null;
}

function appendRecentOutput(session: ActiveSession, data: Buffer) {
  session.recentOutput.push(data);
  session.recentOutputBytes += data.length;

  while (
    session.recentOutputBytes > MAX_RECENT_OUTPUT_BYTES &&
    session.recentOutput.length > 1
  ) {
    const dropped = session.recentOutput.shift();
    if (!dropped) break;
    session.recentOutputBytes -= dropped.length;
  }
}

// Terminal capability queries — Device Attributes (final byte `c`) and Device
// Status Report (final byte `n`) — make xterm.js auto-reply. On the live stream the
// querying program consumes that reply; on replay it hits a bare shell prompt and is
// echoed as literal junk (e.g. `1;2c0;276;0c`). The original query was already
// answered live, so drop these from replayed output only.
const TERMINAL_QUERY_RE = /\x1b\[[>=?]?[0-9;]*[cn]/g;

export function stripTerminalQueries(buf: Buffer): Buffer {
  // latin1 keeps bytes 1:1 (query bytes are ASCII; UTF-8 continuation bytes 0x80–0xBF
  // never collide with them), so this is safe over multibyte output.
  return Buffer.from(buf.toString("binary").replace(TERMINAL_QUERY_RE, ""), "binary");
}

function replayRecentOutput(session: ActiveSession) {
  if (!session.ws || session.recentOutput.length === 0) return;
  session.ws.send(stripTerminalQueries(Buffer.concat(session.recentOutput)));
}

function attachSessionSocket(
  session: ActiveSession,
  ws: {
    send: (data: string | Buffer) => void;
    close: () => void;
    on: (event: string, cb: (msg: unknown) => void) => void;
  },
  onDetach: () => void,
) {
  session.ws = ws;

  ws.on("message", (msg: unknown) => {
    if (session.ws !== ws) return;
    try {
      const parsed = JSON.parse(msg as string) as WebSocketMessage;
      if (parsed.type === "data" && parsed.data) {
        session.stream.write(parsed.data);
      } else if (parsed.type === "resize" && parsed.cols && parsed.rows) {
        session.stream.setWindow(parsed.rows, parsed.cols, 0, 0);
      } else if (parsed.type === "cleanup" && session.tmuxSessionName) {
        logger.info(`[SSH] Cleanup requested for tmux session ${session.tmuxSessionName}`);
        session.stream.write(`tmux kill-session -t ${session.tmuxSessionName}\r`);
      } else {
        handleFileTransferMessage(
          session.conn,
          ws,
          parsed as unknown as Record<string, unknown>,
        );
      }
    } catch {
      logger.debug("[SSH] Malformed message from attached socket");
    }
  });

  ws.on("close", () => {
    if (session.ws !== ws) return;
    onDetach();
  });
}

function attachPendingSessionSocket(
  windowId: string,
  pending: PendingSessionStart,
  ws: {
    send: (data: string | Buffer) => void;
    close: () => void;
    on: (event: string, cb: (msg: unknown) => void) => void;
  },
) {
  pending.ws = ws;

  ws.on("close", () => {
    if (pendingSessionStarts.get(windowId) !== pending) return;
    if (pending.ws !== ws) return;
    logger.info(`[SSH] Pending WebSocket closed for session ${windowId}`);
    pending.ws = undefined;
    pending.cancelled = true;
    pendingSessionStarts.delete(windowId);
    pending.conn.end();
  });
}

function validatePrivateKey(keyStr: string): {
  valid: boolean;
  error?: string;
} {
  if (!keyStr || typeof keyStr !== "string") {
    return { valid: false, error: "No key data provided" };
  }
  const trimmed = keyStr.trim();
  if (!trimmed.startsWith("-----BEGIN")) {
    return {
      valid: false,
      error: "Key does not appear to be a valid PEM-encoded private key",
    };
  }
  return { valid: true };
}

function getSSHConfig(connection: SSHConnection) {
  const config: {
    host: string;
    port: number;
    username: string;
    readyTimeout: number;
    keepaliveInterval?: number;
    keepaliveCountMax?: number;
    password?: string;
    privateKey?: string;
  } = {
    host: connection.host,
    port: connection.port || 22,
    username: connection.username,
    readyTimeout: 15000,
    keepaliveInterval: 30000,
    keepaliveCountMax: 10,
  };

  if (connection.authType === "key" && connection.privateKey) {
    const validation = validatePrivateKey(connection.privateKey);
    if (!validation.valid) {
      throw new Error(`Invalid private key: ${validation.error}`);
    }
    config.privateKey = connection.privateKey;
  } else {
    config.password = connection.password;
  }

  return config;
}

function connectSSH(connection: SSHConnection): Promise<Client> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    const config = getSSHConfig(connection);

    conn.once("ready", () => resolve(conn));
    conn.once("error", reject);

    try {
      conn.connect(config);
    } catch (err) {
      reject(err);
    }
  });
}


/**
 * One-shot commands used to open a fresh SSH connection (and handshake) for
 * every single command. Anything that reads several things per request (Agent
 * Config, file icons, git status) then fans out dozens of handshakes, which
 * trips sshd's MaxStartups and comes back as "Connection lost before
 * handshake". Keep one authenticated client per connection row and reuse it.
 */
interface PooledClient {
  conn: Client;
  authKey: string;
  pending: number;
  lastUsed: number;
  closed: boolean;
}

const POOL_IDLE_MS = 120_000;
const pooledClients = new Map<number, PooledClient>();
let poolSweeper: NodeJS.Timeout | null = null;

function poolAuthKey(connection: SSHConnection): string {
  return [
    connection.host,
    connection.port || 22,
    connection.username,
    connection.authType,
    connection.password ?? "",
    connection.privateKey ?? "",
  ].join("\u0000");
}

function isPooledUsable(connection: SSHConnection): boolean {
  const entry = pooledClients.get(connection.id);
  return Boolean(entry && !entry.closed && entry.authKey === poolAuthKey(connection));
}

function dropPooledClient(id: number) {
  const entry = pooledClients.get(id);
  if (!entry) return;
  pooledClients.delete(id);
  entry.closed = true;
  try { entry.conn.end(); } catch {}
}

function startPoolSweeper() {
  if (poolSweeper) return;
  poolSweeper = setInterval(() => {
    const now = Date.now();
    for (const [id, entry] of pooledClients) {
      if (entry.pending === 0 && now - entry.lastUsed > POOL_IDLE_MS) {
        dropPooledClient(id);
      }
    }
  }, 30_000);
  poolSweeper.unref?.();
}

async function acquirePooledClient(
  connection: SSHConnection,
): Promise<PooledClient> {
  const authKey = poolAuthKey(connection);
  const existing = pooledClients.get(connection.id);
  if (existing && !existing.closed && existing.authKey === authKey) {
    existing.lastUsed = Date.now();
    return existing;
  }
  if (existing) dropPooledClient(connection.id);
  const conn = await connectSSH(connection);
  const entry: PooledClient = {
    conn,
    authKey,
    pending: 0,
    lastUsed: Date.now(),
    closed: false,
  };
  const forget = () => {
    entry.closed = true;
    if (pooledClients.get(connection.id) === entry) {
      pooledClients.delete(connection.id);
    }
  };
  conn.on("close", forget);
  conn.on("error", forget);
  pooledClients.set(connection.id, entry);
  startPoolSweeper();
  return entry;
}

function execOnClient(
  conn: Client,
  command: string,
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let channel: ClientChannel | null = null;

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { channel?.close(); } catch {}
      reject(new Error("SSH command timed out"));
    }, timeoutMs);

    conn.exec(command, (err, stream) => {
      if (err) {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(err);
        }
        return;
      }
      channel = stream;
      let stdout = "";
      let stderr = "";
      stream.on("data", (d: Buffer) => { stdout += d.toString("utf8"); });
      stream.stderr.on("data", (d: Buffer) => { stderr += d.toString("utf8"); });
      stream.on("close", (code: number | null) => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          resolve({ stdout, stderr, code });
        }
      });
      stream.on("error", (streamErr: Error) => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(streamErr);
        }
      });
    });
  });
}

/**
 * Run a one-shot command over SSH and resolve with stdout/stderr and exit code.
 * Used by REST API routes (e.g. Docker manager) that do not need an interactive shell.
 */
export async function runSSHCommand(
  connection: SSHConnection,
  command: string,
  opts: { timeoutMs?: number } = {},
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  // Surface bad credentials the same way as before (no pool entry created).
  getSSHConfig(connection);

  const timeoutMs = opts.timeoutMs ?? 30000;
  for (let attempt = 0; ; attempt++) {
    const reused = isPooledUsable(connection);
    const entry = await acquirePooledClient(connection);
    entry.pending++;
    try {
      return await execOnClient(entry.conn, command, timeoutMs);
    } catch (err) {
      // The client may have died while idle: drop it and retry once on a fresh
      // connection. A failure on a freshly opened connection is a real error.
      dropPooledClient(connection.id);
      if (!reused || attempt > 0) throw err;
    } finally {
      entry.pending = Math.max(0, entry.pending - 1);
      entry.lastUsed = Date.now();
    }
  }
}


export async function ensureLocalTunnel(
  connection: SSHConnection,
  targetHost: string,
  targetPort: number,
) {
  const key = `${connection.id}:${targetHost}:${targetPort}`;
  const existing = tunnels.get(key);
  if (existing) {
    return {
      localPort: existing.localPort,
      url: `http://127.0.0.1:${existing.localPort}`,
    };
  }

  // Single-flight: one page load fires dozens of parallel proxy requests;
  // without this each opens its own SSH connection and sshd drops the
  // surplus, desyncing ssh2 badly enough to crash the process.
  let creating = tunnelCreations.get(key);
  if (!creating) {
    creating = createTunnel(connection, key, targetHost, targetPort).finally(() =>
      tunnelCreations.delete(key),
    );
    tunnelCreations.set(key, creating);
  }
  const tunnel = await creating;
  return { localPort: tunnel.localPort, url: `http://127.0.0.1:${tunnel.localPort}` };
}

async function createTunnel(
  connection: SSHConnection,
  key: string,
  targetHost: string,
  targetPort: number,
): Promise<ActiveTunnel> {
  const conn = await connectSSH(connection);
  const server = net.createServer((socket) => {
    conn.forwardOut(
      socket.localAddress || "127.0.0.1",
      socket.localPort || 0,
      targetHost,
      targetPort,
      (err, stream) => {
        if (err) {
          logger.error("[SSH] Tunnel forward error", {
            connectionId: connection.id,
            targetHost,
            targetPort,
            error: err.message,
          });
          socket.destroy();
          return;
        }

        socket.pipe(stream);
        stream.pipe(socket);

        stream.on("error", () => {
          socket.destroy();
        });

        socket.on("error", () => {
          stream.close();
        });
      },
    );
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo | null;
  if (!address?.port) {
    server.close();
    conn.end();
    throw new Error("Failed to allocate local tunnel port");
  }

  const tunnel: ActiveTunnel = {
    conn,
    server,
    localPort: address.port,
  };
  tunnels.set(key, tunnel);

  conn.on("error", (err: Error) => {
    logger.error("[SSH] Tunnel connection error", { key, error: err.message });
    tunnels.delete(key);
    try {
      server.close();
    } catch {}
  });

  conn.on("close", () => {
    tunnels.delete(key);
    server.close();
  });

  server.on("close", () => {
    tunnels.delete(key);
    conn.end();
  });

  logger.info("[SSH] Local tunnel ready", {
    connectionId: connection.id,
    targetHost,
    targetPort,
    localPort: address.port,
  });

  return tunnel;
}

function readNextChunk(
  sftp: SFTPWrapper,
  handle: Buffer,
  ws: { send: (data: string) => void },
  downloadId: string,
  fileSize: number,
  position: number,
) {
  const buffer = Buffer.alloc(CHUNK_SIZE);
  sftp.read(handle, buffer, 0, CHUNK_SIZE, position, (err, bytesRead, dataBuffer) => {
    if (err) {
      ws.send(JSON.stringify({ type: "download_error", downloadId, message: err.message }));
      cleanupDownload(downloadId);
      return;
    }

    if (bytesRead === 0) {
      ws.send(JSON.stringify({ type: "download_complete", downloadId }));
      cleanupDownload(downloadId);
      return;
    }

    const chunk = dataBuffer.subarray(0, bytesRead);
    ws.send(JSON.stringify({
      type: "download_chunk",
      downloadId,
      data: chunk.toString("base64"),
      offset: position,
      total: fileSize,
    }));

    readNextChunk(sftp, handle, ws, downloadId, fileSize, position + bytesRead);
  });
}

function sanitizeRelativeUploadPath(value: string) {
  const normalized = path.posix.normalize(value);
  const parts = normalized
    .split("/")
    .filter((part) => part && part !== "." && part !== "..");

  if (parts.length === 0) {
    throw new Error("Invalid upload path");
  }

  return parts.join("/");
}

function buildUploadPath(msg: {
  fileName: string;
  destPath: string;
  relativePath?: string;
  treatDestAsDirectory?: boolean;
}) {
  if (!msg.treatDestAsDirectory) {
    return msg.destPath.endsWith("/")
      ? msg.destPath + msg.fileName
      : msg.destPath;
  }

  const relativePath = sanitizeRelativeUploadPath(msg.relativePath || msg.fileName);
  const basePath = msg.destPath.trim() || ".";
  return path.posix.join(basePath, relativePath);
}

function ensureRemoteDirectory(
  sftp: SFTPWrapper,
  directoryPath: string,
): Promise<void> {
  const normalized = path.posix.normalize(directoryPath);
  const parts = normalized
    .split("/")
    .filter((part) => part && part !== ".");

  if (parts.length === 0) {
    return Promise.resolve();
  }

  const isAbsolute = normalized.startsWith("/");

  return new Promise((resolve, reject) => {
    let currentPath = isAbsolute ? "/" : "";

    const step = (index: number) => {
      if (index >= parts.length) {
        resolve();
        return;
      }

      currentPath = currentPath === "/"
        ? `/${parts[index]}`
        : currentPath
          ? `${currentPath}/${parts[index]}`
          : parts[index];

      sftp.stat(currentPath, (statErr) => {
        if (!statErr) {
          step(index + 1);
          return;
        }

        sftp.mkdir(currentPath, (mkdirErr) => {
          if (mkdirErr) {
            reject(mkdirErr);
            return;
          }
          step(index + 1);
        });
      });
    };

    step(0);
  });
}

function handleUploadStart(
  conn: Client,
  ws: { send: (data: string) => void },
  msg: {
    uploadId: string;
    fileName: string;
    fileSize: number;
    destPath: string;
    relativePath?: string;
    treatDestAsDirectory?: boolean;
  },
) {
  const fullPath = buildUploadPath(msg);
  const parentDir = path.posix.dirname(fullPath);

  conn.sftp((err, sftp) => {
    if (err) {
      ws.send(JSON.stringify({ type: "upload_error", uploadId: msg.uploadId, message: err.message }));
      return;
    }

    ensureRemoteDirectory(sftp, parentDir).then(() => {
      sftp.open(fullPath, "w", (openErr, handle) => {
        if (openErr) {
          ws.send(JSON.stringify({ type: "upload_error", uploadId: msg.uploadId, message: openErr.message }));
          sftp.end();
          return;
        }

        activeUploads.set(msg.uploadId, {
          sftp,
          handle,
          filePath: fullPath,
          bytesWritten: 0,
          fileSize: msg.fileSize,
        });

        ws.send(JSON.stringify({ type: "upload_ack", uploadId: msg.uploadId }));
      });
    }).catch((mkdirErr: Error) => {
      ws.send(JSON.stringify({ type: "upload_error", uploadId: msg.uploadId, message: mkdirErr.message }));
      sftp.end();
    });
  });
}

function handleUploadChunk(
  ws: { send: (data: string) => void },
  msg: { uploadId: string; data: string; offset: number },
) {
  const upload = activeUploads.get(msg.uploadId);
  if (!upload) return;

  const decoded = Buffer.from(msg.data, "base64");
  upload.sftp.write(upload.handle, decoded, 0, decoded.length, msg.offset, (err) => {
    if (err) {
      ws.send(JSON.stringify({ type: "upload_error", uploadId: msg.uploadId, message: err.message }));
      upload.sftp.close(upload.handle, () => {});
      upload.sftp.end();
      activeUploads.delete(msg.uploadId);
      return;
    }

    upload.bytesWritten += decoded.length;

    ws.send(JSON.stringify({
      type: "upload_progress",
      uploadId: msg.uploadId,
      bytesWritten: upload.bytesWritten,
      fileSize: upload.fileSize,
    }));
  });
}

function handleUploadEnd(
  ws: { send: (data: string) => void },
  msg: { uploadId: string },
) {
  const upload = activeUploads.get(msg.uploadId);
  if (!upload) return;

  upload.sftp.close(upload.handle, (err) => {
    upload.sftp.end();
    activeUploads.delete(msg.uploadId);

    if (err) {
      ws.send(JSON.stringify({ type: "upload_error", uploadId: msg.uploadId, message: err.message }));
    } else {
      ws.send(JSON.stringify({ type: "upload_complete", uploadId: msg.uploadId, path: upload.filePath }));
    }
  });
}

function handleDownloadRequest(
  conn: Client,
  ws: { send: (data: string) => void },
  msg: { downloadId: string; remotePath: string },
) {
  conn.sftp((err, sftp) => {
    if (err) {
      ws.send(JSON.stringify({ type: "download_error", downloadId: msg.downloadId, message: err.message }));
      return;
    }

    sftp.stat(msg.remotePath, (statErr, stats) => {
      if (statErr) {
        ws.send(JSON.stringify({ type: "download_error", downloadId: msg.downloadId, message: `File not found: ${statErr.message}` }));
        sftp.end();
        return;
      }

      if (typeof stats.isDirectory === "function" && stats.isDirectory()) {
        sftp.end();
        streamDirectoryArchive(conn, ws, msg.downloadId, msg.remotePath);
        return;
      }

      sftp.open(msg.remotePath, "r", (openErr, handle) => {
        if (openErr) {
          ws.send(JSON.stringify({ type: "download_error", downloadId: msg.downloadId, message: openErr.message }));
          sftp.end();
          return;
        }

        const fileName = msg.remotePath.split("/").pop() || "download";
        const fileSize = stats.size;

        ws.send(JSON.stringify({
          type: "download_start",
          downloadId: msg.downloadId,
          fileName,
          fileSize,
        }));

        activeDownloads.set(msg.downloadId, {
          fileName,
          fileSize,
          cleanup: () => {
            sftp.close(handle, () => {});
            sftp.end();
          },
        });

        readNextChunk(sftp, handle, ws, msg.downloadId, fileSize, 0);
      });
    });
  });
}

function streamDirectoryArchive(
  conn: Client,
  ws: { send: (data: string) => void },
  downloadId: string,
  remotePath: string,
) {
  const normalizedPath = path.posix.normalize(remotePath);
  const parentDir = path.posix.dirname(normalizedPath);
  const baseName = path.posix.basename(normalizedPath);
  const archiveName = `${baseName || "download"}.tar.gz`;

  const posixCommand = `tar -C ${quoteShellArg(parentDir)} -czf - -- ${quoteShellArg(baseName)}`;
  // Windows 10+ ships bsdtar as `tar.exe`. Drive paths are C:/ (no leading
  // slash) and double quotes work under both cmd.exe and PowerShell.
  const windowsCommand = `tar -C "${fromSftpPath(parentDir)}" -czf - -- "${baseName}"`;

  const start = (command: string) => {
    conn.exec(command, (err, stream) => {
      if (err) {
        ws.send(JSON.stringify({ type: "download_error", downloadId, message: err.message }));
        return;
      }

      let bytesSent = 0;
      let finished = false;

      ws.send(JSON.stringify({
        type: "download_start",
        downloadId,
        fileName: archiveName,
        fileSize: 0,
        isArchive: true,
      }));

      activeDownloads.set(downloadId, {
        fileName: archiveName,
        fileSize: 0,
        cleanup: () => {
          if (!stream.destroyed) {
            stream.close();
          }
        },
      });

      stream.on("data", (chunk: Buffer) => {
        bytesSent += chunk.length;
        ws.send(JSON.stringify({
          type: "download_chunk",
          downloadId,
          data: chunk.toString("base64"),
          offset: bytesSent - chunk.length,
          total: 0,
        }));
      });

      stream.stderr.on("data", (chunk: Buffer) => {
        logger.warn("[SFTP] Archive stderr", {
          downloadId,
          remotePath,
          message: chunk.toString("utf8"),
        });
      });

      stream.on("close", (code?: number) => {
        if (finished) return;
        finished = true;
        cleanupDownload(downloadId);
        if (code && code !== 0) {
          ws.send(JSON.stringify({
            type: "download_error",
            downloadId,
            message: `Failed to archive folder (exit ${code})`,
          }));
          return;
        }
        ws.send(JSON.stringify({ type: "download_complete", downloadId }));
      });

      stream.on("error", (streamErr: Error) => {
        if (finished) return;
        finished = true;
        cleanupDownload(downloadId);
        ws.send(JSON.stringify({ type: "download_error", downloadId, message: streamErr.message }));
      });
    });
  };

  conn.exec("uname -s", (probeErr, probe) => {
    if (probeErr || !probe) {
      start(posixCommand);
      return;
    }
    let out = "";
    let settled = false;
    const decide = (code: number | null) => {
      if (settled) return;
      settled = true;
      const isPosix = code === 0 && /(linux|darwin|bsd|solaris|aix|gnu)/i.test(out);
      start(isPosix ? posixCommand : windowsCommand);
    };
    probe.on("data", (d: Buffer) => { out += d.toString("utf8"); });
    probe.on("close", (code: number) => decide(code));
    probe.on("error", () => decide(null));
  });
}

function handleListRequest(
  conn: Client,
  ws: { send: (data: string) => void },
  msg: { requestPath?: string },
) {
  const requestedPath = msg.requestPath?.trim() || ".";

  conn.sftp((err, sftp) => {
    if (err) {
      ws.send(JSON.stringify({ type: "list_error", requestPath: requestedPath, message: err.message }));
      return;
    }

    sftp.realpath(requestedPath, (realErr, resolvedPath) => {
      if (realErr || !resolvedPath) {
        ws.send(JSON.stringify({
          type: "list_error",
          requestPath: requestedPath,
          message: realErr?.message || "Path not found",
        }));
        sftp.end();
        return;
      }

      const currentPath = path.posix.normalize(resolvedPath);
      sftp.readdir(currentPath, (readErr, entries) => {
        if (readErr) {
          ws.send(JSON.stringify({
            type: "list_error",
            requestPath: requestedPath,
            message: readErr.message,
          }));
          sftp.end();
          return;
        }

        const list = ((entries as RemoteDirectoryEntry[] | undefined) || [])
          .filter((entry) => entry.filename !== "." && entry.filename !== "..")
          .map((entry) => {
            const entryPath = currentPath === "/"
              ? `/${entry.filename}`
              : path.posix.join(currentPath, entry.filename);
            return {
              name: entry.filename,
              path: entryPath,
              isDirectory: Boolean(entry.attrs?.isDirectory?.()),
              size: entry.attrs?.size || 0,
            };
          })
          .sort((a, b) => {
            if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
            return a.name.localeCompare(b.name);
          });

        ws.send(JSON.stringify({
          type: "list_response",
          requestPath: requestedPath,
          currentPath,
          parentPath: currentPath === "/" ? null : path.posix.dirname(currentPath),
          entries: list,
        }));
        sftp.end();
      });
    });
  });
}

function handleFileTransferMessage(
  conn: Client,
  ws: { send: (data: string) => void },
  msg: Record<string, unknown>,
) {
  switch (msg.type) {
    case "upload_start":
      handleUploadStart(conn, ws, msg as {
        uploadId: string;
        fileName: string;
        fileSize: number;
        destPath: string;
        relativePath?: string;
        treatDestAsDirectory?: boolean;
      });
      break;
    case "upload_chunk":
      handleUploadChunk(ws, msg as { uploadId: string; data: string; offset: number });
      break;
    case "upload_end":
      handleUploadEnd(ws, msg as { uploadId: string });
      break;
    case "download_request":
      handleDownloadRequest(conn, ws, msg as { downloadId: string; remotePath: string });
      break;
    case "list_request":
      handleListRequest(conn, ws, msg as { requestPath?: string });
      break;
  }
}

export function createSSHSocket(
  connection: SSHConnection,
  ws: {
    send: (data: string | Buffer) => void;
    close: () => void;
    on: (event: string, cb: (msg: unknown) => void) => void;
  },
  windowId?: string,
  initialDirectory?: string,
  replayOnAttach = true,
  useTmux = false,
  projectId?: string,
  tabId?: string,
) {
  if (windowId && sessions.has(windowId)) {
    const session = sessions.get(windowId)!;
    logger.info(`[SSH] Re-attaching to session ${windowId}`);

    if (session.cleanupTimer) {
      clearTimeout(session.cleanupTimer);
      session.cleanupTimer = undefined;
    }

    // Ensure tmuxSessionName is set for re-attached sessions
    if (!session.tmuxSessionName && useTmux && session.posix) {
      session.tmuxSessionName = `inf-${connection.id}${projectId ? `-${projectId}` : ""}${tabId ? `-${tabId}` : ""}`;
    }

    // Send connected status immediately
    ws.send(JSON.stringify({ type: "connected" }));
    attachSessionSocket(session, ws, () => {
      if (sessions.get(windowId) !== session) return;
      logger.info(`[SSH] WebSocket closed for session ${windowId}, detaching...`);
      session.ws = undefined;
      session.cleanupTimer = setTimeout(() => {
        logger.info(`[SSH] Cleaning up idle session ${windowId}`);
        session.stream.close();
        session.conn.end();
        sessions.delete(windowId);
      }, SESSION_TIMEOUT);
    });
    // Replay after attach so session.ws points to the new socket
    if (replayOnAttach) {
      replayRecentOutput(session);
    }

    return;
  }

  if (windowId && pendingSessionStarts.has(windowId)) {
    const pending = pendingSessionStarts.get(windowId)!;
    logger.info(`[SSH] Re-attaching to pending session ${windowId}`);
    attachPendingSessionSocket(windowId, pending, ws);
    return;
  }

  logger.info(`[SSH] Connecting to ${connection.host}:${connection.port} as ${connection.username}`, {
    connectionId: connection.id,
    name: connection.name,
    authType: connection.authType,
    windowId
  });

  const conn = new Client();
  let session: ActiveSession | null = null;
  let pendingStart: PendingSessionStart | null = null;

  let config;
  try {
    config = getSSHConfig(connection);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Invalid SSH configuration";
    logger.warn(`[SSH] Invalid SSH config for connection ${connection.id}`, {
      error: message,
    });
    ws.send(JSON.stringify({ type: "error", message }));
    ws.close();
    return null;
  }

  const initialCols = 80;
  const initialRows = 24;

  if (windowId) {
    pendingStart = {
      conn,
      ws,
      cancelled: false,
    };
    pendingSessionStarts.set(windowId, pendingStart);
    attachPendingSessionSocket(windowId, pendingStart, ws);
  }

  const openShell = (isPosix: boolean) => {
    const shellOptions = {
      term: "xterm-256color",
      cols: initialCols,
      rows: initialRows,
    };

    (conn.shell as (...args: unknown[]) => void)(shellOptions, (err: Error | undefined, stream: ClientChannel) => {
      if (pendingStart?.cancelled) {
        stream.close();
        conn.end();
        return;
      }

      if (err) {
        logger.error(`[SSH] Shell error for connection ${connection.id}`, { error: err.message });
        safeSocketSend(
          pendingStart?.ws ?? ws,
          JSON.stringify({
            type: "error",
            message: `Shell error: ${err.message}`,
          }),
        );
        safeSocketClose(pendingStart?.ws ?? ws);
        if (windowId && pendingSessionStarts.get(windowId) === pendingStart) {
          pendingSessionStarts.delete(windowId);
        }
        return;
      }

      const tmuxSessionName = isPosix && useTmux
        ? `inf-${connection.id}${projectId ? `-${projectId}` : ""}${tabId ? `-${tabId}` : ""}`
        : undefined;

      session = {
        conn,
        stream,
        ws: pendingStart?.ws ?? ws,
        recentOutput: [],
        recentOutputBytes: 0,
        tmuxSessionName,
        posix: isPosix,
        gateBuffer: isPosix ? Buffer.alloc(0) : undefined,
      };
      const currentSession = session;
      if (windowId && pendingSessionStarts.get(windowId) === pendingStart) {
        pendingSessionStarts.delete(windowId);
      }
      if (windowId) sessions.set(windowId, session);

      logger.info(`[SSH] Shell stream opened for connection ${connection.id}`);

      if (isPosix) {
        currentSession.gateTimer = setTimeout(() => openGate(currentSession), BOOTSTRAP_GATE_TIMEOUT_MS);
        stream.write(buildCwdTrackingBootstrap(initialDirectory, { useTmux, connectionId: connection.id, projectId, tabId }));
      } else {
        logger.info(`[SSH] Non-POSIX shell for connection ${connection.id}; skipping POSIX bootstrap`);
      }

      stream.on("data", (data: Buffer) => {
        const out = gateOutput(currentSession, data);
        if (!out) return;
        appendRecentOutput(currentSession, out);
        safeSocketSend(currentSession.ws, out);
      });
      stream.stderr.on("data", (data: Buffer) => {
        const out = gateOutput(currentSession, data);
        if (!out) return;
        appendRecentOutput(currentSession, out);
        safeSocketSend(currentSession.ws, out);
      });

      attachSessionSocket(currentSession, currentSession.ws!, () => {
        if (windowId && sessions.get(windowId) !== currentSession) return;
        if (windowId) {
          logger.info(`[SSH] WebSocket closed for session ${windowId}, detaching...`);
          currentSession.ws = undefined;
          currentSession.cleanupTimer = setTimeout(() => {
            logger.info(`[SSH] Cleaning up idle session ${windowId}`);
            stream.close();
            conn.end();
            sessions.delete(windowId);
          }, SESSION_TIMEOUT);
        } else {
          logger.info("[SSH] WebSocket closed for ephemeral connection, ending...");
          stream.close();
          conn.end();
        }
      });

      stream.on("close", () => {
        logger.info(`[SSH] Shell stream closed for connection ${connection.id}`);
        if (!session) return;
        safeSocketSend(session.ws, JSON.stringify({ type: "disconnected" }));
        safeSocketClose(session.ws);
        if (windowId) sessions.delete(windowId);
      });

      stream.on("error", (streamErr: Error) => {
        logger.error(`[SSH] Shell stream error for connection ${connection.id}`, {
          error: streamErr.message,
        });
        safeSocketSend(
          session?.ws ?? ws,
          JSON.stringify({ type: "error", message: streamErr.message }),
        );
        safeSocketClose(session?.ws ?? ws);
        if (windowId && pendingSessionStarts.get(windowId) === pendingStart) {
          pendingSessionStarts.delete(windowId);
        }
        if (windowId) sessions.delete(windowId);
        conn.end();
      });
    });
  };

  conn.on("ready", () => {
    if (pendingStart?.cancelled) return;
    logger.info(`[SSH] Shell ready for connection ${connection.id}`);
    safeSocketSend(pendingStart?.ws ?? ws, JSON.stringify({ type: "connected" }));
    detectPosixShell(conn, connection.id).then((isPosix) => {
      if (pendingStart?.cancelled) return;
      openShell(isPosix);
    });
  });

  conn.on("error", (err: Error & { code?: string }) => {
    logger.error(`[SSH] Connection error for ${connection.id}`, {
      error: err.message,
      code: err.code
    });
    safeSocketSend(
      session?.ws ?? pendingStart?.ws ?? ws,
      JSON.stringify({ type: "error", message: err.message }),
    );
    safeSocketClose(session?.ws ?? pendingStart?.ws ?? ws);
    if (windowId && pendingSessionStarts.get(windowId) === pendingStart) {
      pendingSessionStarts.delete(windowId);
    }
    if (windowId) sessions.delete(windowId);
  });

  conn.on("close", () => {
    logger.info(`[SSH] Connection closed for ${connection.id}`);
    safeSocketSend(
      session?.ws ?? pendingStart?.ws ?? ws,
      JSON.stringify({ type: "disconnected" }),
    );
    safeSocketClose(session?.ws ?? pendingStart?.ws ?? ws);
    if (windowId && pendingSessionStarts.get(windowId) === pendingStart) {
      pendingSessionStarts.delete(windowId);
    }
    if (windowId) sessions.delete(windowId);
  });

  try {
    logger.debug(`[SSH] Initiating connection to ${connection.host}:${connection.port}`);
    conn.connect(config);
  } catch (err: unknown) {
    const error = err as Error & { code?: string };
    logger.error(`[SSH] Connect failed for ${connection.id}`, {
      error: error.message,
      code: error.code
    });
    if (error.code === ERR_UNHANDLED) {
      ws.send(
        JSON.stringify({
          type: "error",
          message: "Invalid private key format",
        }),
      );
    } else {
      ws.send(JSON.stringify({ type: "error", message: error.message }));
    }
    if (windowId && pendingSessionStarts.get(windowId) === pendingStart) {
      pendingSessionStarts.delete(windowId);
    }
    ws.close();
    return null;
  }

  return conn;
}

export function createSFTPConnection(
  connection: SSHConnection,
  ws: {
    send: (data: string) => void;
    close: () => void;
    on: (event: string, cb: (msg: unknown) => void) => void;
  },
) {
  logger.info(`[SFTP] Connecting to ${connection.host}:${connection.port} as ${connection.username}`, {
    connectionId: connection.id,
    name: connection.name,
    authType: connection.authType,
  });

  const conn = new Client();

  let config;
  try {
    config = getSSHConfig(connection);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid SSH configuration";
    ws.send(JSON.stringify({ type: "error", message }));
    ws.close();
    return null;
  }

  conn.on("ready", () => {
    logger.info(`[SFTP] Ready for connection ${connection.id}`);
    ws.send(JSON.stringify({ type: "connected" }));

    ws.on("message", (msg: unknown) => {
      try {
        const parsed = JSON.parse(msg as string);
        handleFileTransferMessage(conn, ws, parsed as unknown as Record<string, unknown>);
      } catch {
        logger.debug(`[SFTP] Malformed message from connection ${connection.id}`);
      }
    });
  });

  conn.on("error", (err: Error & { code?: string }) => {
    logger.error(`[SFTP] Connection error for ${connection.id}`, {
      error: err.message,
      code: err.code,
    });
    ws.send(JSON.stringify({ type: "error", message: err.message }));
  });

  ws.on("close", () => {
    logger.info(`[SFTP] WebSocket closed for connection ${connection.id}`);
    conn.end();
  });

  conn.on("close", () => {
    logger.info(`[SFTP] Connection closed for ${connection.id}`);
  });

  try {
    conn.connect(config);
  } catch (err: unknown) {
    const error = err as Error & { code?: string };
    ws.send(JSON.stringify({ type: "error", message: error.message }));
    ws.close();
    return null;
  }

  return conn;
}

// One-shot SFTP text-file write, reusing the shared client config (used by the
// VPN profile store; credentials never travel as command arguments).
export function sftpPutFile(connection: SSHConnection, remotePath: string, data: string): Promise<void> {
  return connectSSH(connection).then(
    (conn) =>
      new Promise<void>((resolve, reject) => {
        conn.sftp((err, sftp) => {
          if (err) {
            conn.end();
            reject(err);
            return;
          }
          sftp.writeFile(remotePath, Buffer.from(data, "utf8"), { mode: 0o600 }, (writeErr) => {
            conn.end();
            if (writeErr) reject(writeErr);
            else resolve();
          });
        });
      }),
  );
}
