import { Router } from "express";
import { readdir, readFile, writeFile, stat, mkdir, rm, rename as fsRename } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join, relative, resolve, sep } from "node:path";
import { Client } from "ssh2";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { runRemote, quotePowerShellArg, fromSftpPath } from "../lib/remote.js";
import { resolveProjectIcon, iconContentType, type IconFs, type ResolvedIcon } from "../lib/project-icon.js";
import { resolveScope } from "../lib/scope.js";

const LOCAL_USER_ID = "local-user";
const MAX_FILE_SIZE = 512 * 1024; // 512KB
const router = Router();

type FileEntry = {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtime: string;
};

type SSHConnectionConfig = {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: "password" | "key";
  password?: string;
  privateKey?: string;
};

// Accepts a project id or a task id; a task resolves to its worktree directory.
async function loadProject(id: string) {
  const scope = await resolveScope(id);
  if (!scope) throw new Error("Project not found");
  const project = await prisma.project.findFirst({
    where: { id: scope.projectId, userId: LOCAL_USER_ID },
    select: { name: true },
  });
  return {
    id: scope.id,
    name: project?.name ?? "Project",
    directory: scope.directory,
    connectionId: scope.connectionId,
  };
}

async function loadProjectIconOwner(id: string) {
  return prisma.project.findFirst({
    where: { id, userId: LOCAL_USER_ID },
    select: { id: true, name: true, directory: true, connectionId: true },
  });
}

async function loadConnection(connectionId: number): Promise<SSHConnectionConfig> {
  const row = await prisma.connection.findFirst({
    where: { id: connectionId, userId: LOCAL_USER_ID },
    select: {
      id: true, name: true, host: true, port: true, username: true,
      authType: true, passwordEncrypted: true, privateKeyEncrypted: true,
    },
  });
  if (!row) throw new Error("Connection not found");

  const secret = process.env.ENCRYPTION_SECRET;
  if (!secret) throw new Error("ENCRYPTION_SECRET not set");

  const conn: SSHConnectionConfig = {
    id: row.id, name: row.name, host: row.host, port: row.port,
    username: row.username, authType: row.authType as "password" | "key",
  };
  if (row.passwordEncrypted) conn.password = decrypt(row.passwordEncrypted, secret);
  if (row.privateKeyEncrypted) conn.privateKey = decrypt(row.privateKeyEncrypted, secret);
  return conn;
}

function resolvePath(baseDir: string, requestedPath: string): string {
  const normalizedBase = resolve(baseDir);
  const resolved = resolve(normalizedBase, requestedPath);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + sep)) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}

// Clients may send project-relative paths, absolute host paths, or file:// URLs
// (agent file chips/diffs are absolute). Remote reads build `baseDir + "/" + path`,
// which doubles an absolute path; normalize to a base-relative path so local
// (resolvePath) and remote (SFTP) agree.
function requestedRelPath(baseDir: string, raw: string): string {
  let p = (raw ?? "").trim();
  if (p.startsWith("file://")) p = decodeURIComponent(p.slice("file://".length));
  const base = baseDir.replace(/\/+$/, "");
  if (p === base) return "";
  if (p.startsWith(`${base}/`)) p = p.slice(base.length + 1);
  return p.replace(/^\.\//, "");
}

const SEARCH_IGNORE_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", ".cache",
  ".venv", "venv", "__pycache__", "vendor", "target",
]);
const SEARCH_MAX_RESULTS = 500;

function quoteShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// Recursively walk the local tree collecting entries whose relative path matches
// the (already lowercased) query. Skips heavy vendored dirs and caps results.
async function searchLocal(baseDir: string, query: string): Promise<FileEntry[]> {
  const results: FileEntry[] = [];
  const walk = async (dir: string, rel: string): Promise<void> => {
    if (results.length >= SEARCH_MAX_RESULTS) return;
    let items;
    try {
      items = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (results.length >= SEARCH_MAX_RESULTS) return;
      const relPath = rel ? `${rel}/${item.name}` : item.name;
      const isDir = item.isDirectory();
      if (relPath.toLowerCase().includes(query)) {
        results.push({ name: item.name, path: relPath, isDir, size: 0, mtime: "" });
      }
      if (isDir && !SEARCH_IGNORE_DIRS.has(item.name)) {
        await walk(join(dir, item.name), relPath);
      }
    }
  };
  await walk(baseDir, "");
  return results;
}

async function isBinaryFile(filePath: string): Promise<boolean> {
  try {
    const handle = await readFile(filePath);
    const chunk = handle.subarray(0, 8192);
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] === 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function runSFTP<T>(
  connection: SSHConnectionConfig,
  fn: (sftp: import("ssh2").SFTPWrapper) => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let settled = false;

    const done = (err: Error | null, result?: T) => {
      if (settled) return;
      settled = true;
      conn.end();
      if (err) reject(err);
      else resolve(result as T);
    };

    conn.on("ready", () => {
      conn.sftp((err, sftp) => {
        if (err) return done(err);
        fn(sftp)
          .then((result) => done(null, result))
          .catch((e) => done(e instanceof Error ? e : new Error(String(e))));
      });
    });

    conn.on("error", (err) => done(err));

    const config: Record<string, unknown> = {
      host: connection.host,
      port: connection.port || 22,
      username: connection.username,
      readyTimeout: 15000,
      keepaliveInterval: 30000,
    };
    if (connection.authType === "key" && connection.privateKey) {
      config.privateKey = connection.privateKey;
    } else {
      config.password = connection.password;
    }
    conn.connect(config);
  });
}

// GET /api/projects/:id/files?path=...&connectionId=...
router.get("/:id/files", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const relativePath = (req.query.path as string) || "";
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;
    const baseDir = project.directory;

    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    if (connectionId) {
      if (relativePath) assertSafeRelPath(relativePath);
      // Remote via SFTP
      const connection = await loadConnection(connectionId);
      const remotePath = relativePath ? `${baseDir}/${relativePath}` : baseDir;

      const entries = await runSFTP(connection, (sftp) =>
        new Promise<FileEntry[]>((resolveEntries, rejectEntries) => {
          sftp.readdir(remotePath, (err, list) => {
            if (err) return rejectEntries(err);
            const entries: FileEntry[] = (list || [])
              .map((item) => ({
                name: item.filename,
                path: relativePath ? `${relativePath}/${item.filename}` : item.filename,
                isDir: (item.attrs.mode & 0o170000) === 0o040000,
                size: item.attrs.size,
                mtime: new Date(item.attrs.mtime * 1000).toISOString(),
              }))
              .sort((a, b) => {
                if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
                return a.name.localeCompare(b.name);
              });
            resolveEntries(entries);
          });
        }),
      );

      res.json({ path: relativePath, entries });
    } else {
      // Local filesystem
      const fullPath = resolvePath(baseDir, relativePath);
      const dirStat = await stat(fullPath);
      if (!dirStat.isDirectory()) {
        res.status(400).json({ error: "Not a directory" });
        return;
      }

      const items = await readdir(fullPath, { withFileTypes: true });
      const entries: FileEntry[] = [];

      for (const item of items) {
        try {
          const itemPath = join(fullPath, item.name);
          const itemStat = await stat(itemPath);
          entries.push({
            name: item.name,
            path: relativePath ? `${relativePath}/${item.name}` : item.name,
            isDir: item.isDirectory(),
            size: itemStat.size,
            mtime: itemStat.mtime.toISOString(),
          });
        } catch {
          // skip inaccessible entries
        }
      }

      entries.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

      res.json({ path: relativePath, entries });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to list files";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] List failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// GET /api/projects/:id/files/read?path=...&connectionId=...
router.get("/:id/files/read", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const rawPath = (req.query.path as string)?.trim();
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;

    if (!rawPath) {
      res.status(400).json({ error: "File path is required" });
      return;
    }

    const baseDir = project.directory;
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    const relativePath = requestedRelPath(baseDir, rawPath);
    if (!relativePath) {
      res.status(400).json({ error: "File path is required" });
      return;
    }
    assertSafeRelPath(relativePath);

    if (connectionId) {
      const connection = await loadConnection(connectionId);
      const remotePath = `${baseDir}/${relativePath}`;

      const content = await runSFTP(connection, (sftp) =>
        new Promise<string>((resolveContent, rejectContent) => {
          const chunks: Buffer[] = [];
          const stream = sftp.createReadStream(remotePath, { highWaterMark: MAX_FILE_SIZE });

          stream.on("data", (chunk: Buffer) => {
            chunks.push(chunk);
            const totalSize = chunks.reduce((sum, c) => sum + c.length, 0);
            if (totalSize > MAX_FILE_SIZE) {
              stream.destroy();
              rejectContent(new Error("File too large"));
            }
          });

          stream.on("end", () => {
            const buf = Buffer.concat(chunks);
            // Check for binary
            const checkLen = Math.min(buf.length, 8192);
            for (let i = 0; i < checkLen; i++) {
              if (buf[i] === 0) {
                rejectContent(new Error("Binary file"));
                return;
              }
            }
            resolveContent(buf.toString("utf8"));
          });

          stream.on("error", (err: Error) => rejectContent(err));
        }),
      );

      res.json({ path: relativePath, content });
    } else {
      const fullPath = resolvePath(baseDir, relativePath);
      const fileStat = await stat(fullPath);

      if (fileStat.isDirectory()) {
        res.status(400).json({ error: "Cannot read a directory" });
        return;
      }
      if (fileStat.size > MAX_FILE_SIZE) {
        res.status(400).json({ error: "File too large" });
        return;
      }
      if (await isBinaryFile(fullPath)) {
        res.status(400).json({ error: "Binary file" });
        return;
      }

      const content = await readFile(fullPath, "utf8");
      res.json({ path: relativePath, content });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to read file";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] Read failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// PUT /api/projects/:id/files/write
router.put("/:id/files/write", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const { path: rawPath, content } = req.body as { path?: string; content?: string };
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;

    if (!rawPath || typeof rawPath !== "string") {
      res.status(400).json({ error: "File path is required" });
      return;
    }
    if (typeof content !== "string") {
      res.status(400).json({ error: "Content is required" });
      return;
    }
    if (Buffer.byteLength(content, "utf8") > MAX_FILE_SIZE) {
      res.status(400).json({ error: "Content too large" });
      return;
    }

    const baseDir = project.directory;
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    const relativePath = requestedRelPath(baseDir, rawPath);
    if (!relativePath) {
      res.status(400).json({ error: "File path is required" });
      return;
    }
    assertSafeRelPath(relativePath);

    if (connectionId) {
      const connection = await loadConnection(connectionId);
      const remotePath = `${baseDir}/${relativePath}`;

      await runSFTP(connection, (sftp) =>
        new Promise<void>((resolveWrite, rejectWrite) => {
          const stream = sftp.createWriteStream(remotePath);
          stream.on("error", (err: Error) => rejectWrite(err));
          stream.on("close", () => resolveWrite());
          stream.end(Buffer.from(content, "utf8"));
        }),
      );

      res.json({ ok: true, path: relativePath });
    } else {
      const fullPath = resolvePath(baseDir, relativePath);
      await writeFile(fullPath, content, "utf8");
      res.json({ ok: true, path: relativePath });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to write file";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] Write failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// GET /api/projects/:id/files/search?q=...&connectionId=...
// Walks the FULL tree (not just fetched folders) so matches in unopened
// subfolders are found.
router.get("/:id/files/search", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const rawQuery = ((req.query.q as string) || "").trim();
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;
    const baseDir = project.directory;

    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }
    if (rawQuery.length < 2) {
      res.json({ query: rawQuery, entries: [] });
      return;
    }
    const query = rawQuery.toLowerCase();

    if (connectionId) {
      const connection = await loadConnection(connectionId);
      const prune = [...SEARCH_IGNORE_DIRS]
        .map((d) => `-name ${quoteShellArg(d)}`)
        .join(" -o ");
      const cmd =
        `cd ${quoteShellArg(baseDir)} && ` +
        `find . \\( ${prune} \\) -prune -o -iname ${quoteShellArg(`*${rawQuery}*`)} -print 2>/dev/null | head -n ${SEARCH_MAX_RESULTS}`;
      const psScript = [
        "$ErrorActionPreference='SilentlyContinue'",
        `Set-Location -LiteralPath ${quotePowerShellArg(fromSftpPath(baseDir))}`,
        "$base = (Get-Location).Path",
        `$ignore = @(${[...SEARCH_IGNORE_DIRS].map(quotePowerShellArg).join(", ")})`,
        `$q = ${quotePowerShellArg(rawQuery)}`,
        "Get-ChildItem -Recurse -File -Force | Where-Object { $rel = $_.FullName.Substring($base.Length + 1); $parts = $rel -split '[\\\\/]'; -not ($parts | Where-Object { $ignore -contains $_ }) } | Where-Object { $_.Name.IndexOf($q, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -First " +
          `${SEARCH_MAX_RESULTS} | ForEach-Object { $_.FullName.Substring($base.Length + 1).Replace('\\\\','/') }`,
      ].join("; ");

      const { stdout } = await remoteRun(connection, cmd, psScript);

      const entries: FileEntry[] = stdout
        .split("\n")
        .map((l) => l.replace(/^\.\//, "").trim())
        .filter(Boolean)
        .map((path) => ({
          name: path.split("/").pop() || path,
          path,
          isDir: false, // find -print doesn't distinguish cheaply; tree resolves on open
          size: 0,
          mtime: "",
        }));

      res.json({ query: rawQuery, entries });
    } else {
      const entries = await searchLocal(baseDir, query);
      res.json({ query: rawQuery, entries });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] Search failed", { error: message });
    res.status(500).json({ error: message });
  }
});

const execFileAsync = promisify(execFile);

// --- Mutations + gitignore -------------------------------------------------

// Remote/`..` paths bypass resolvePath's containment check, so reject them up
// front for every mutating route regardless of local/remote mode.
function assertSafeRelPath(relativePath: string): void {
  if (!relativePath || relativePath.split("/").includes("..")) {
    throw new Error("Path traversal not allowed");
  }
}

function remoteRun(
  connection: SSHConnectionConfig,
  posix: string,
  powershell?: string,
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return runRemote(connection, { posix, powershell }, { timeoutMs: 20000 });
}

async function remoteOrThrow(
  connection: SSHConnectionConfig,
  posix: string,
  powershell?: string,
): Promise<string> {
  const { stdout, stderr, code } = await remoteRun(connection, posix, powershell);
  if (code !== 0) throw new Error((stderr || stdout || `Command failed (${code})`).trim());
  return stdout;
}

async function resolveConnection(req: { query: Record<string, unknown> }) {
  const param = req.query.connectionId as string;
  return param ? await loadConnection(parseInt(param, 10)) : null;
}

// GET /api/projects/:id/files/ignored?connectionId=...
// Paths excluded by .gitignore, relative to the project dir. Directories keep
// their trailing slash so the client can prefix-match whole subtrees.
router.get("/:id/files/ignored", async (req, res) => {
  const GIT_ARGS = ["ls-files", "-o", "-i", "--exclude-standard", "--directory"];
  try {
    const project = await loadProject(req.params.id);
    const baseDir = project.directory;
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    const connection = await resolveConnection(req);
    let stdout = "";
    if (connection) {
      const gitArgs = GIT_ARGS.map(quoteShellArg).join(" ");
      const r = await remoteRun(
        connection,
        `cd -- ${quoteShellArg(baseDir)} && git ${gitArgs}`,
        `Set-Location -LiteralPath ${quotePowerShellArg(fromSftpPath(baseDir))}; & ${quotePowerShellArg("git")} ${GIT_ARGS.map(quotePowerShellArg).join(" ")}`,
      );
      stdout = r.stdout;
    } else {
      stdout = await execFileAsync("git", GIT_ARGS, { cwd: baseDir, maxBuffer: 8 * 1024 * 1024 })
        .then((r) => r.stdout)
        .catch(() => ""); // not a git repo, or git missing — nothing to dim
    }

    res.json({ ignored: stdout.split("\n").map((l) => l.trim()).filter(Boolean) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to read gitignore";
    logger.error("[Files] Ignored failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// POST /api/projects/:id/files/create  body: { path, isDir }
router.post("/:id/files/create", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const baseDir = project.directory;
    const { path: rawPath, isDir } = req.body as { path?: string; isDir?: boolean };
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }
    if (typeof rawPath !== "string") {
      res.status(400).json({ error: "File path is required" });
      return;
    }
    const relativePath = rawPath.trim().replace(/\/+$/, "");
    assertSafeRelPath(relativePath);

    const connection = await resolveConnection(req);
    if (connection) {
      const target = `${baseDir}/${relativePath}`;
      const q = quoteShellArg(target);
      const wq = quotePowerShellArg(fromSftpPath(target));
      if (isDir) {
        await remoteOrThrow(
          connection,
          `mkdir -p -- ${q}`,
          `New-Item -ItemType Directory -Force -Path ${wq} | Out-Null`,
        );
      } else {
        // 17 = already exists; report that instead of silently truncating.
        const r = await remoteRun(
          connection,
          `test -e ${q} && exit 17; mkdir -p -- "$(dirname -- ${q})" && : > ${q}`,
          `$p = ${wq}; if (Test-Path -LiteralPath $p) { exit 17 }; $d = Split-Path -Parent $p; if ($d) { New-Item -ItemType Directory -Force -Path $d | Out-Null }; New-Item -ItemType File -Path $p | Out-Null`,
        );
        if (r.code === 17) throw new Error("Already exists");
        if (r.code !== 0) throw new Error((r.stderr || "Failed to create file").trim());
      }
    } else {
      const fullPath = resolvePath(baseDir, relativePath);
      if (isDir) {
        await mkdir(fullPath, { recursive: true });
      } else {
        try {
          await writeFile(fullPath, "", { flag: "wx" });
        } catch (err) {
          if ((err as NodeJS.ErrnoException)?.code === "EEXIST") throw new Error("Already exists");
          if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
            await mkdir(join(fullPath, ".."), { recursive: true });
            await writeFile(fullPath, "", { flag: "wx" });
          } else throw err;
        }
      }
    }

    res.json({ ok: true, path: relativePath });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create";
    logger.error("[Files] Create failed", { error: message });
    res.status(message.includes("traversal") ? 400 : 500).json({ error: message });
  }
});

// POST /api/projects/:id/files/rename  body: { path, newPath }
router.post("/:id/files/rename", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const baseDir = project.directory;
    const { path: relativePath, newPath } = req.body as { path?: string; newPath?: string };
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }
    if (typeof relativePath !== "string" || typeof newPath !== "string" || !newPath.trim()) {
      res.status(400).json({ error: "Both paths are required" });
      return;
    }
    assertSafeRelPath(relativePath);
    assertSafeRelPath(newPath.trim());

    const connection = await resolveConnection(req);
    if (connection) {
      const from = `${baseDir}/${relativePath}`;
      const to = `${baseDir}/${newPath.trim()}`;
      const q = quoteShellArg(from);
      const nq = quoteShellArg(to);
      const wq = quotePowerShellArg(fromSftpPath(from));
      const wnq = quotePowerShellArg(fromSftpPath(to));
      const r = await remoteRun(
        connection,
        `test -e ${nq} && exit 17; mv -- ${q} ${nq}`,
        `$n = ${wnq}; if (Test-Path -LiteralPath $n) { exit 17 }; Move-Item -LiteralPath ${wq} -Destination $n`,
      );
      if (r.code === 17) throw new Error("Already exists");
      if (r.code !== 0) throw new Error((r.stderr || "Failed to rename").trim());
    } else {
      const from = resolvePath(baseDir, relativePath);
      const to = resolvePath(baseDir, newPath.trim());
      try {
        await stat(to);
        throw new Error("Already exists");
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
      }
      await fsRename(from, to);
    }

    res.json({ ok: true, path: newPath.trim(), from: relativePath });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to rename";
    logger.error("[Files] Rename failed", { error: message });
    res.status(message.includes("traversal") ? 400 : 500).json({ error: message });
  }
});

// DELETE /api/projects/:id/files?path=...&connectionId=...
router.delete("/:id/files", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const baseDir = project.directory;
    const relativePath = ((req.query.path as string) || "").trim();
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }
    assertSafeRelPath(relativePath);

    const connection = await resolveConnection(req);
    if (connection) {
      const target = `${baseDir}/${relativePath}`;
      await remoteOrThrow(
        connection,
        `rm -rf -- ${quoteShellArg(target)}`,
        `Remove-Item -LiteralPath ${quotePowerShellArg(fromSftpPath(target))} -Recurse -Force`,
      );
    } else {
      await rm(resolvePath(baseDir, relativePath), { recursive: true, force: true });
    }

    res.json({ ok: true, path: relativePath });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete";
    logger.error("[Files] Delete failed", { error: message });
    res.status(message.includes("traversal") ? 400 : 500).json({ error: message });
  }
});

// --- Project icon ---------------------------------------------------------

function localIconFs(baseDir: string): IconFs {
  return {
    async statFile(rel) {
      try {
        const s = await stat(resolvePath(baseDir, rel));
        return s.isFile() ? s.size : null;
      } catch {
        return null;
      }
    },
    async read(rel, maxBytes) {
      try {
        const full = resolvePath(baseDir, rel);
        const s = await stat(full);
        if (!s.isFile() || s.size > maxBytes) return null;
        return await readFile(full);
      } catch {
        return null;
      }
    },
    async listDirs(rel) {
      try {
        const items = await readdir(resolvePath(baseDir, rel), { withFileTypes: true });
        return items.filter((i) => i.isDirectory()).map((i) => i.name);
      } catch {
        return [];
      }
    },
    async isDir(rel) {
      try {
        return (await stat(resolvePath(baseDir, rel))).isDirectory();
      } catch {
        return false;
      }
    },
  };
}

function remoteIconFs(sftp: import("ssh2").SFTPWrapper, baseDir: string): IconFs {
  const safe = (rel: string) => (rel.split("/").includes("..") ? null : `${baseDir}/${rel}`);
  return {
    statFile(rel) {
      const p = safe(rel);
      if (!p) return Promise.resolve(null);
      return new Promise((res) => {
        sftp.stat(p, (err, st) => res(err || !st || !st.isFile() ? null : st.size));
      });
    },
    read(rel, maxBytes) {
      const p = safe(rel);
      if (!p) return Promise.resolve(null);
      return new Promise((res) => {
        sftp.stat(p, (err, st) => {
          if (err || !st || !st.isFile() || st.size > maxBytes) return res(null);
          const chunks: Buffer[] = [];
          const stream = sftp.createReadStream(p);
          stream.on("data", (chunk: Buffer) => chunks.push(chunk));
          stream.on("end", () => res(Buffer.concat(chunks)));
          stream.on("error", () => res(null));
        });
      });
    },
    listDirs(rel) {
      const p = safe(rel);
      if (!p) return Promise.resolve([]);
      return new Promise((res) => {
        sftp.readdir(p, (err, list) => {
          if (err || !list) return res([]);
          res(
            list
              .filter((e) => (e.attrs.mode & 0o170000) === 0o040000)
              .map((e) => e.filename),
          );
        });
      });
    },
    isDir(rel) {
      const p = safe(rel);
      if (!p) return Promise.resolve(false);
      return new Promise((res) => {
        sftp.stat(p, (err, st) => res(Boolean(!err && st && st.isDirectory())));
      });
    },
  };
}

// Positive hits live 10 min, misses 1 min — a missing icon must not re-run the
// full candidate scan (many SSH round-trips) on every sidebar render.
const ICON_POSITIVE_TTL = 10 * 60_000;
const ICON_NEGATIVE_TTL = 60_000;
const iconCache = new Map<string, { at: number; icon: ResolvedIcon | null }>();

async function getProjectIcon(project: {
  id: string;
  directory: string | null;
  connectionId: number | null;
}): Promise<ResolvedIcon | null> {
  const dir = project.directory;
  if (!dir) return null;
  const key = `${project.id}\0${project.connectionId ?? "local"}\0${dir}`;
  const now = Date.now();
  const cached = iconCache.get(key);
  if (cached && now - cached.at < (cached.icon ? ICON_POSITIVE_TTL : ICON_NEGATIVE_TTL)) {
    return cached.icon;
  }
  let icon: ResolvedIcon | null = null;
  try {
    icon = project.connectionId
      ? await runSFTP(await loadConnection(project.connectionId), (sftp) =>
          resolveProjectIcon(remoteIconFs(sftp, dir)),
        )
      : await resolveProjectIcon(localIconFs(dir));
  } catch (error) {
    logger.warn("[Files] Icon resolve failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    icon = null;
  }
  iconCache.set(key, { at: now, icon });
  if (iconCache.size > 500) {
    for (const [k, v] of iconCache) if (now - v.at > ICON_POSITIVE_TTL) iconCache.delete(k);
  }
  return icon;
}

// Drop cached icons for a project (or all) after its directory/connection
// changes, so the new location is resolved immediately instead of after TTL.
export function clearProjectIconCache(projectId?: string): void {
  if (!projectId) {
    iconCache.clear();
    return;
  }
  const prefix = `${projectId}\0`;
  for (const key of iconCache.keys()) if (key.startsWith(prefix)) iconCache.delete(key);
}

// GET /api/projects/:id/icon — the project's own favicon/logo for the sidebar.
// 404 lets the client render a per-project monogram.
router.get("/:id/icon", async (req, res) => {
  const project = await loadProjectIconOwner(req.params.id);
  if (!project) {
    res.status(404).end();
    return;
  }
  const icon = await getProjectIcon(project);
  if (!icon) {
    res.setHeader("cache-control", "private, max-age=60");
    res.status(404).end();
    return;
  }
  res.setHeader("content-type", iconContentType(icon.name));
  res.setHeader("cache-control", "private, max-age=300");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("content-security-policy", "default-src 'none'; sandbox");
  res.send(icon.buf);
});

export default router;