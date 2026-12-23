import { access } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Client } from "ssh2";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "../lib/crypto.js";
import { detectRemoteOs, encodePowerShell, fromSftpPath, quotePowerShellArg } from "../lib/remote.js";
import { resolveScope } from "../lib/scope.js";

const LOCAL_USER_ID = "local-user";
const execFileAsync = promisify(execFile);
const GIT_MAX_BUFFER = 1024 * 1024;
const CONFLICT_STATUSES = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

export type GitChange = {
  path: string;
  originalPath: string | null;
  indexStatus: string;
  workTreeStatus: string;
  label: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
};

export type GitLastCommit = {
  hash: string;
  subject: string;
  relativeDate: string;
  authorName: string;
};

export type GitBranchEntry = {
  name: string;
  committedAt: number | null;
};

export type GitStashEntry = {
  selector: string;
  subject: string;
};

export type GitStatusPayload = {
  projectId: string;
  projectName: string;
  directory: string | null;
  available: boolean;
  isRepo: boolean;
  reason: string | null;
  repoRoot: string | null;
  branch: string | null;
  detached: boolean;
  upstream: string | null;
  hasUpstream: boolean;
  ahead: number;
  behind: number;
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  conflictedCount: number;
  stashCount: number;
  branches: GitBranchEntry[];
  lastCommit: GitLastCommit | null;
  recentCommits: GitLastCommit[];
  stashes: GitStashEntry[];
  clean: boolean;
  changes: GitChange[];
  scannedAt: string;
  remoteUrl: string | null;
};

export type GitAction =
  | "stage"
  | "stage_all"
  | "unstage"
  | "unstage_all"
  | "discard"
  | "commit"
  | "checkout_branch"
  | "create_branch"
  | "pull"
  | "push"
  | "fetch"
  | "stash"
  | "stash_pop"
  | "stash_apply"
  | "stash_drop"
  | "merge"
  | "revert"
  | "cherry_pick"
  | "resolve_ours"
  | "resolve_theirs";

export type GitActionResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  nextStatus: GitStatusPayload;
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

type GitCommandResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
};

type GitProjectRecord = {
  id: string;
  name: string;
  directory: string | null;
};

type GitExecutionContext = {
  project: GitProjectRecord;
  directory: string;
  runGit: (args: string[]) => Promise<GitCommandResult>;
  runGh: (args: string[]) => Promise<GitCommandResult>;
  runShell: (script: string) => Promise<GitCommandResult>;
  remoteOs: "posix" | "windows" | null;
};

export class GitActionError extends Error {
  stdout: string;
  stderr: string;
  statusCode: number;

  constructor(message: string, options?: { stdout?: string; stderr?: string; statusCode?: number }) {
    super(message);
    this.name = "GitActionError";
    this.stdout = options?.stdout ?? "";
    this.stderr = options?.stderr ?? "";
    this.statusCode = options?.statusCode ?? 400;
  }
}

function createBasePayload(projectId: string, projectName: string, directory: string | null): GitStatusPayload {
  return {
    projectId,
    projectName,
    directory,
    available: Boolean(directory),
    isRepo: false,
    reason: null,
    repoRoot: null,
    branch: null,
    detached: false,
    upstream: null,
    hasUpstream: false,
    ahead: 0,
    behind: 0,
    stagedCount: 0,
    unstagedCount: 0,
    untrackedCount: 0,
    conflictedCount: 0,
    stashCount: 0,
    branches: [],
    lastCommit: null,
    recentCommits: [],
    stashes: [],
    clean: true,
    changes: [],
    scannedAt: new Date().toISOString(),
    remoteUrl: null,
  };
}

function quoteShellArg(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function getChangeLabel(indexStatus: string, workTreeStatus: string, conflicted: boolean, untracked: boolean) {
  if (conflicted) return "Conflict";
  if (untracked) return "Untracked";
  if (indexStatus === "R" || workTreeStatus === "R") return "Renamed";
  if (indexStatus === "D" || workTreeStatus === "D") return "Deleted";
  if (indexStatus === "A") return workTreeStatus === " " ? "Staged" : "Added + modified";
  if (indexStatus === "M" && workTreeStatus === "M") return "Staged + modified";
  if (indexStatus === "M") return "Staged";
  if (workTreeStatus === "M") return "Modified";
  if (indexStatus === "C" || workTreeStatus === "C") return "Copied";
  return "Changed";
}

function formatGitCommandError(stdout: string, stderr: string, exitCode: number) {
  const message = stderr.trim() || stdout.trim() || `Git command failed with exit ${exitCode}`;
  return new GitActionError(message, { stdout, stderr });
}

function getSSHConfig(connection: SSHConnectionConfig) {
  return {
    host: connection.host,
    port: connection.port || 22,
    username: connection.username,
    readyTimeout: 15000,
    keepaliveInterval: 30000,
    keepaliveCountMax: 10,
    ...(connection.authType === "key" && connection.privateKey
      ? { privateKey: connection.privateKey }
      : { password: connection.password }),
  };
}

async function loadConnection(connectionId: number) {
  const row = await prisma.connection.findFirst({
    where: { id: connectionId, userId: LOCAL_USER_ID },
    select: {
      id: true,
      name: true,
      host: true,
      port: true,
      username: true,
      authType: true,
      passwordEncrypted: true,
      privateKeyEncrypted: true,
    },
  });

  if (!row) {
    throw new GitActionError("Connection not found", { statusCode: 404 });
  }

  const secret = process.env.ENCRYPTION_SECRET;
  if (!secret) {
    throw new GitActionError("ENCRYPTION_SECRET not set", { statusCode: 500 });
  }

  const connection: SSHConnectionConfig = {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    username: row.username,
    authType: row.authType as "password" | "key",
  };

  if (row.passwordEncrypted) {
    connection.password = decrypt(row.passwordEncrypted, secret);
  }
  if (row.privateKeyEncrypted) {
    connection.privateKey = decrypt(row.privateKeyEncrypted, secret);
  }

  return connection;
}

async function runLocalCommand(binary: string, directory: string, args: string[]) {
  try {
    const { stdout, stderr } = await execFileAsync(binary, args, {
      cwd: directory,
      maxBuffer: GIT_MAX_BUFFER,
    });
    return {
      ok: true,
      stdout: stdout.trimEnd(),
      stderr: stderr.trimEnd(),
      exitCode: 0,
    } satisfies GitCommandResult;
  } catch (error) {
    const stdout =
      error && typeof error === "object" && "stdout" in error && typeof error.stdout === "string"
        ? error.stdout.trimEnd()
        : "";
    const stderr =
      error && typeof error === "object" && "stderr" in error && typeof error.stderr === "string"
        ? error.stderr.trimEnd()
        : "";
    const exitCode =
      error && typeof error === "object" && "code" in error && typeof error.code === "number"
        ? error.code
        : 1;
    const missing = error && typeof error === "object" && "code" in error && error.code === "ENOENT";
    return {
      ok: false,
      stdout,
      stderr: missing && !stderr ? `"${binary}" is not installed or not on PATH` : stderr,
      exitCode,
    } satisfies GitCommandResult;
  }
}

function buildWindowsRemoteCommand(directory: string, binary: string, args: string[]) {
  const script = [
    "$ErrorActionPreference='Stop'",
    `Set-Location -LiteralPath ${quotePowerShellArg(fromSftpPath(directory))}`,
    `& ${quotePowerShellArg(binary)} ${args.map(quotePowerShellArg).join(" ")}`,
    "exit $LASTEXITCODE",
  ].join("; ");
  return encodePowerShell(script);
}

async function runRemoteCommand(connection: SSHConnectionConfig, directory: string, binary: string, args: string[]) {
  const isWindows = (await detectRemoteOs(connection)) === "windows";
  const command = isWindows
    ? buildWindowsRemoteCommand(directory, binary, args)
    : `cd -- ${quoteShellArg(directory)} && ${binary} ${args.map(quoteShellArg).join(" ")}`;
  const conn = new Client();

  return await new Promise<GitCommandResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: GitCommandResult) => {
      if (settled) return;
      settled = true;
      conn.end();
      resolve(result);
    };

    conn.once("ready", () => {
      conn.exec(command, (err, stream) => {
        if (err) {
          finish({ ok: false, stdout, stderr: err.message, exitCode: 1 });
          return;
        }

        stream.on("data", (chunk: Buffer) => {
          stdout += chunk.toString("utf8");
        });
        stream.stderr.on("data", (chunk: Buffer) => {
          stderr += chunk.toString("utf8");
        });
        stream.on("close", (code: number | null) => {
          const exitCode = typeof code === "number" ? code : 0;
          finish({
            ok: exitCode === 0,
            stdout: stdout.trimEnd(),
            stderr: stderr.trimEnd(),
            exitCode,
          });
        });
      });
    });

    conn.once("error", (error) => {
      finish({ ok: false, stdout, stderr: error.message, exitCode: 1 });
    });

    try {
      conn.connect(getSSHConfig(connection));
    } catch (error) {
      finish({
        ok: false,
        stdout,
        stderr: error instanceof Error ? error.message : "SSH connection failed",
        exitCode: 1,
      });
    }
  });
}

// Accepts a project id or a task id; a task resolves to its worktree directory.
async function getProject(scopeId: string) {
  const scope = await resolveScope(scopeId);
  if (!scope) {
    throw new GitActionError("Project not found", { statusCode: 404 });
  }
  const project = await prisma.project.findFirst({
    where: { id: scope.projectId, userId: LOCAL_USER_ID },
    select: { name: true },
  });
  return {
    id: scope.id,
    name: project?.name ?? "Project",
    directory: scope.directory ?? null,
  } satisfies GitProjectRecord;
}

export async function createExecutionContext(projectId: string, requestedDirectory?: string | null, connectionId?: number | null) {
  const project = await getProject(projectId);
  const directory = requestedDirectory?.trim() || project.directory;

  if (!directory) {
    throw new GitActionError("Project directory not configured");
  }

  if (connectionId) {
    const connection = await loadConnection(connectionId);
    const remoteOs = await detectRemoteOs(connection);

    return {
      project,
      directory,
      runGit: (args) => runRemoteCommand(connection, directory, "git", args),
      runGh: (args) => runRemoteCommand(connection, directory, "gh", args),
      runShell: (script) =>
        remoteOs === "windows"
          ? Promise.resolve({
              ok: false,
              stdout: "",
              stderr: "Shell commands are not available on Windows SSH hosts",
              exitCode: 1,
            })
          : runRemoteCommand(connection, directory, "sh", ["-c", script]),
      remoteOs,
    } satisfies GitExecutionContext;
  }

  try {
    await access(directory, fsConstants.R_OK);
  } catch {
    throw new GitActionError("Project directory unavailable");
  }

  return {
    project,
    directory,
    runGit: (args) => runLocalCommand("git", directory, args),
    runGh: (args) => runLocalCommand("gh", directory, args),
    runShell: (script) => runLocalCommand("sh", directory, ["-c", script]),
    remoteOs: null,
  } satisfies GitExecutionContext;
}

function parseBranchSummary(line: string, payload: GitStatusPayload) {
  const summary = line.slice(3).trim();

  if (summary === "HEAD (no branch)") {
    payload.branch = "HEAD";
    payload.detached = true;
    payload.hasUpstream = false;
    return;
  }

  if (summary.startsWith("No commits yet on ")) {
    payload.branch = summary.slice("No commits yet on ".length).trim() || null;
    payload.hasUpstream = false;
    return;
  }

  const bracketStart = summary.indexOf(" [");
  const branchInfo = bracketStart >= 0 ? summary.slice(0, bracketStart) : summary;
  const aheadBehindInfo = bracketStart >= 0 ? summary.slice(bracketStart + 2, -1) : "";
  const [branchName, upstream] = branchInfo.split("...");

  payload.branch = branchName || null;
  payload.upstream = upstream || null;
  payload.hasUpstream = Boolean(upstream);

  for (const token of aheadBehindInfo.split(",")) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(ahead|behind)\s+(\d+)$/);
    if (!match) continue;
    const value = Number.parseInt(match[2], 10);
    if (match[1] === "ahead") {
      payload.ahead = value;
    } else {
      payload.behind = value;
    }
  }
}

function parseChanges(output: string, payload: GitStatusPayload) {
  const lines = output.split("\n").filter(Boolean);

  for (const line of lines) {
    if (line.startsWith("## ")) {
      parseBranchSummary(line, payload);
      continue;
    }

    if (line.length < 3) continue;

    const status = line.slice(0, 2);
    const indexStatus = status[0] ?? " ";
    const workTreeStatus = status[1] ?? " ";
    const rawPath = line.slice(3).trim();

    const renameParts = rawPath.includes(" -> ") ? rawPath.split(" -> ") : null;
    const originalPath = renameParts ? renameParts[0] ?? null : null;
    const path = renameParts ? renameParts[renameParts.length - 1] ?? rawPath : rawPath;
    const untracked = status === "??";
    const conflicted = CONFLICT_STATUSES.has(status);
    const staged = indexStatus !== " " && indexStatus !== "?";
    const unstaged = workTreeStatus !== " " && workTreeStatus !== "?";

    if (staged) payload.stagedCount += 1;
    if (unstaged) payload.unstagedCount += 1;
    if (untracked) payload.untrackedCount += 1;
    if (conflicted) payload.conflictedCount += 1;

    payload.changes.push({
      path,
      originalPath,
      indexStatus,
      workTreeStatus,
      label: getChangeLabel(indexStatus, workTreeStatus, conflicted, untracked),
      staged,
      unstaged,
      untracked,
      conflicted,
    });
  }

  payload.clean = payload.changes.length === 0;
}

function parseBranchList(output: string): GitBranchEntry[] {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, ts] = line.split("\t");
      const secs = Number.parseInt((ts ?? "").trim(), 10);
      return {
        name: (name ?? "").trim(),
        committedAt: Number.isFinite(secs) ? secs * 1000 : null,
      };
    })
    .filter((branch) => branch.name)
    .sort((a, b) => (b.committedAt ?? 0) - (a.committedAt ?? 0));
}

function parseLastCommit(output: string) {
  const [hash, subject, relativeDate, authorName] = output.split("\t");
  if (!hash || !subject || !relativeDate || !authorName) return null;
  return { hash, subject, relativeDate, authorName } satisfies GitLastCommit;
}

function parseRecentCommits(output: string) {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => parseLastCommit(line))
    .filter((entry): entry is GitLastCommit => Boolean(entry));
}

function parseStashCount(output: string) {
  const trimmed = output.trim();
  if (!trimmed) return 0;
  return trimmed.split("\n").filter(Boolean).length;
}

function parseStashes(output: string) {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [selector, subject] = line.split("\t");
      if (!selector || !subject) return null;
      return { selector, subject } satisfies GitStashEntry;
    })
    .filter((entry): entry is GitStashEntry => Boolean(entry));
}

export async function execGitOrThrow(ctx: GitExecutionContext, args: string[]) {
  const result = await ctx.runGit(args);
  if (!result.ok) {
    throw formatGitCommandError(result.stdout, result.stderr, result.exitCode);
  }
  return result.stdout;
}

export function sanitizeCommitHash(hash: string) {
  const trimmed = hash.trim();
  if (!/^[0-9a-fA-F]{1,40}$/.test(trimmed)) {
    throw new GitActionError("Invalid commit hash");
  }
  return trimmed;
}

export type GitCommitFile = {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed";
  originalPath?: string;
};

export type GitCommitDetails = {
  hash: string;
  subject: string;
  authorName: string;
  authorEmail: string;
  relativeDate: string;
  body: string;
  files: GitCommitFile[];
  diff: string;
};

export async function getCommitDetails(options: {
  projectId: string;
  hash: string;
  requestedDirectory?: string | null;
  connectionId?: number | null;
}): Promise<GitCommitDetails> {
  const ctx = await createExecutionContext(options.projectId, options.requestedDirectory, options.connectionId);
  const hash = sanitizeCommitHash(options.hash);

  const [diffOutput, commitInfoOutput, nameStatusOutput] = await Promise.all([
    execGitOrThrow(ctx, ["show", "--no-color", "--format=", hash]),
    execGitOrThrow(ctx, ["show", "--no-color", "--format=%H%x09%s%x09%an%x09%ae%x09%cr%x09%B", hash]),
    execGitOrThrow(ctx, ["show", "--name-status", "--format=", hash]),
  ]);

  const [fullHash, subject, authorName, authorEmail, relativeDate, body] = commitInfoOutput.split("\t");
  const diff = diffOutput || "No changes";

  const files: GitCommitFile[] = nameStatusOutput
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [status, ...pathParts] = line.split("\t");
      if (status?.startsWith("R") || status?.startsWith("C")) {
        return {
          status: "renamed" as const,
          originalPath: pathParts[0],
          path: pathParts[1],
        };
      }
      return {
        status: (status?.startsWith("A") ? "added" : status?.startsWith("M") ? "modified" : "deleted") as GitCommitFile["status"],
        path: pathParts.join("\t"),
      };
    });

  return {
    hash: fullHash || hash,
    subject: subject || "",
    authorName: authorName || "",
    authorEmail: authorEmail || "",
    relativeDate: relativeDate || "",
    body: body || "",
    files,
    diff,
  };
}

export async function getCommitDiff(options: {
  projectId: string;
  hash: string;
  requestedDirectory?: string | null;
  connectionId?: number | null;
}) {
  const ctx = await createExecutionContext(options.projectId, options.requestedDirectory, options.connectionId);
  const hash = sanitizeCommitHash(options.hash);
  const diff = await execGitOrThrow(ctx, ["show", "--no-color", "--format=", hash]);
  return { diff: diff || "No changes" };
}

export async function getGitStatus(options: {
  projectId: string;
  requestedDirectory?: string | null;
  connectionId?: number | null;
}) {
  const project = await getProject(options.projectId);
  const directory = options.requestedDirectory?.trim() || project.directory;
  const payload = createBasePayload(project.id, project.name, directory);

  if (!directory) {
    payload.reason = "No directory set for this project";
    payload.scannedAt = new Date().toISOString();
    return payload;
  }

  let ctx: GitExecutionContext;
  try {
    ctx = await createExecutionContext(options.projectId, options.requestedDirectory, options.connectionId);
  } catch (error) {
    if (!(error instanceof GitActionError)) throw error;
    payload.available = false;
    payload.reason = error.message;
    payload.scannedAt = new Date().toISOString();
    return payload;
  }

  try {
    payload.repoRoot = await execGitOrThrow(ctx, ["rev-parse", "--show-toplevel"]);
    payload.isRepo = true;

    const [statusOutput, branchesOutput, lastCommitOutput, recentCommitsOutput, stashOutput, remoteUrlOutput] = await Promise.all([
      execGitOrThrow(ctx, ["status", "--short", "--branch", "--untracked-files=all"]),
      execGitOrThrow(ctx, ["branch", "--format=%(refname:short)%09%(committerdate:unix)"]).catch(() => ""),
      execGitOrThrow(ctx, ["log", "-1", "--pretty=format:%h%x09%s%x09%cr%x09%an"]).catch(() => ""),
      execGitOrThrow(ctx, ["log", "-50", "--pretty=format:%h%x09%s%x09%cr%x09%an"]).catch(() => ""),
      execGitOrThrow(ctx, ["stash", "list", "--format=%gd%x09%gs"]).catch(() => ""),
      execGitOrThrow(ctx, ["remote", "get-url", "origin"]).catch(() => ""),
    ]);

    parseChanges(statusOutput, payload);
    payload.branches = parseBranchList(branchesOutput);
    payload.lastCommit = parseLastCommit(lastCommitOutput);
    payload.recentCommits = parseRecentCommits(recentCommitsOutput);
    payload.stashes = parseStashes(stashOutput);
    payload.stashCount = parseStashCount(stashOutput);
    payload.remoteUrl = remoteUrlOutput.trim() || null;
    payload.scannedAt = new Date().toISOString();
    return payload;
  } catch (error) {
    const message = error instanceof GitActionError ? error.message : "Git command failed";
    if (message.includes("not a git repository")) {
      payload.reason = "Directory is not a git repository";
      payload.scannedAt = new Date().toISOString();
      return payload;
    }
    throw error;
  }
}

function requirePaths(paths: unknown) {
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new GitActionError("No file paths provided");
  }

  const sanitized = paths
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);

  if (sanitized.length === 0) {
    throw new GitActionError("No file paths provided");
  }

  return sanitized;
}

function requireHash(hash: unknown) {
  if (typeof hash !== "string" || !/^[0-9a-f]{4,40}$/i.test(hash.trim())) {
    throw new GitActionError("Invalid commit hash");
  }
  return hash.trim();
}

function requireStashRef(ref: unknown) {
  const value = typeof ref === "string" ? ref.trim() : "";
  if (!/^stash@\{\d+\}$/.test(value)) {
    throw new GitActionError("Invalid stash reference");
  }
  return value;
}

export async function runGitAction(options: {
  projectId: string;
  requestedDirectory?: string | null;
  connectionId?: number | null;
  action: GitAction;
  paths?: string[];
  message?: string;
  branch?: string;
  hash?: string;
}) {
  const ctx = await createExecutionContext(options.projectId, options.requestedDirectory, options.connectionId);

  let args: string[] = [];

  switch (options.action) {
    case "stage":
      args = ["add", "--", ...requirePaths(options.paths)];
      break;
    case "stage_all":
      args = ["add", "-A"];
      break;
    case "unstage":
      args = ["restore", "--staged", "--", ...requirePaths(options.paths)];
      break;
    case "unstage_all":
      args = ["restore", "--staged", "--", "."];
      break;
    case "discard": {
      const paths = requirePaths(options.paths);
      const status = await getGitStatus({
        projectId: options.projectId,
        requestedDirectory: ctx.directory,
        connectionId: options.connectionId,
      });
      const trackedPaths = new Set(
        status.changes.filter((change) => !change.untracked).map((change) => change.path),
      );
      const untrackedPaths = paths.filter((path) => !trackedPaths.has(path));
      const trackedSelection = paths.filter((path) => trackedPaths.has(path));

      if (trackedSelection.length > 0) {
        const trackedResult = await ctx.runGit(["restore", "--", ...trackedSelection]);
        if (!trackedResult.ok) {
          throw formatGitCommandError(trackedResult.stdout, trackedResult.stderr, trackedResult.exitCode);
        }
      }

      if (untrackedPaths.length > 0) {
        const cleanResult = await ctx.runGit(["clean", "-f", "--", ...untrackedPaths]);
        if (!cleanResult.ok) {
          throw formatGitCommandError(cleanResult.stdout, cleanResult.stderr, cleanResult.exitCode);
        }
      }

      const nextStatus = await getGitStatus({
        projectId: options.projectId,
        requestedDirectory: ctx.directory,
        connectionId: options.connectionId,
      });
      return { ok: true, stdout: "", stderr: "", nextStatus } satisfies GitActionResult;
    }
    case "commit": {
      const message = options.message?.trim();
      if (!message) {
        throw new GitActionError("Commit message is required");
      }
      args = ["commit", "-m", message];
      break;
    }
    case "checkout_branch": {
      const branch = options.branch?.trim();
      if (!branch) {
        throw new GitActionError("Branch name is required");
      }
      args = ["checkout", branch];
      break;
    }
    case "create_branch": {
      const branch = options.branch?.trim();
      if (!branch) {
        throw new GitActionError("Branch name is required");
      }
      args = ["checkout", "-b", branch];
      break;
    }
    case "pull":
      args = ["pull", "--ff-only"];
      break;
    case "push": {
      let result = await ctx.runGit(["push"]);
      if (
        !result.ok &&
        /no upstream branch|set-upstream/i.test(`${result.stdout} ${result.stderr}`)
      ) {
        result = await ctx.runGit(["push", "--set-upstream", "origin", "HEAD"]);
      }
      if (!result.ok) {
        throw formatGitCommandError(result.stdout, result.stderr, result.exitCode);
      }
      const pushStatus = await getGitStatus({
        projectId: options.projectId,
        requestedDirectory: ctx.directory,
        connectionId: options.connectionId,
      });
      return { ok: true, stdout: result.stdout, stderr: result.stderr, nextStatus: pushStatus } satisfies GitActionResult;
    }
    case "fetch":
      args = ["fetch", "--all", "--prune"];
      break;
    case "stash": {
      const message = options.message?.trim();
      args = message ? ["stash", "push", "-u", "-m", message] : ["stash", "push", "-u"];
      break;
    }
    case "stash_pop":
      args = ["stash", "pop", requireStashRef(options.branch)];
      break;
    case "stash_apply":
      args = ["stash", "apply", requireStashRef(options.branch)];
      break;
    case "stash_drop":
      args = ["stash", "drop", requireStashRef(options.branch)];
      break;
    case "merge": {
      const branch = options.branch?.trim();
      if (!branch) {
        throw new GitActionError("Branch name is required");
      }
      args = ["merge", "--no-edit", branch];
      break;
    }
    case "revert":
      args = ["revert", "--no-edit", requireHash(options.hash)];
      break;
    case "cherry_pick":
      args = ["cherry-pick", requireHash(options.hash)];
      break;
    case "resolve_ours":
    case "resolve_theirs": {
      const side = options.action === "resolve_ours" ? "ours" : "theirs";
      const paths = requirePaths(options.paths);
      for (const path of paths) {
        const checkout = await ctx.runGit(["checkout", `--${side}`, "--", path]);
        if (!checkout.ok) {
          throw formatGitCommandError(checkout.stdout, checkout.stderr, checkout.exitCode);
        }
      }
      const add = await ctx.runGit(["add", "--", ...paths]);
      if (!add.ok) {
        throw formatGitCommandError(add.stdout, add.stderr, add.exitCode);
      }
      const resolvedStatus = await getGitStatus({
        projectId: options.projectId,
        requestedDirectory: ctx.directory,
        connectionId: options.connectionId,
      });
      return { ok: true, stdout: "", stderr: "", nextStatus: resolvedStatus } satisfies GitActionResult;
    }
    default:
      throw new GitActionError("Unsupported git action");
  }

  const result = await ctx.runGit(args);
  if (!result.ok) {
    throw formatGitCommandError(result.stdout, result.stderr, result.exitCode);
  }

  const nextStatus = await getGitStatus({
    projectId: options.projectId,
    requestedDirectory: ctx.directory,
    connectionId: options.connectionId,
  });

  return {
    ok: true,
    stdout: result.stdout,
    stderr: result.stderr,
    nextStatus,
  } satisfies GitActionResult;
}

export type GitPullRequest = {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  author: string;
  headRefName: string;
  baseRefName: string;
  url: string;
  updatedAt: string;
  mergeable: string | null;
  additions: number;
  deletions: number;
};

export type GitPullRequestList = {
  available: boolean;
  reason: string | null;
  pullRequests: GitPullRequest[];
};

export type GitPullRequestMergeResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
};

const PR_JSON_FIELDS =
  "number,title,state,isDraft,author,headRefName,baseRefName,url,updatedAt,mergeable,additions,deletions";

export async function listPullRequests(options: {
  projectId: string;
  requestedDirectory?: string | null;
  connectionId?: number | null;
  head?: string | null;
}): Promise<GitPullRequestList> {
  const ctx = await createExecutionContext(
    options.projectId,
    options.requestedDirectory,
    options.connectionId,
  );

  const args = ["pr", "list", "--state", "open", "--limit", "30", "--json", PR_JSON_FIELDS];
  const head = options.head?.trim();
  if (head) args.push("--head", head);

  const result = await ctx.runGh(args);
  if (!result.ok) {
    return {
      available: false,
      reason:
        result.stderr.trim() ||
        result.stdout.trim() ||
        "gh CLI unavailable or not authenticated",
      pullRequests: [],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout || "[]");
  } catch {
    return { available: false, reason: "Failed to parse gh output", pullRequests: [] };
  }

  const rows = Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
  return {
    available: true,
    reason: null,
    pullRequests: rows.map((pr) => ({
      number: Number(pr.number) || 0,
      title: String(pr.title ?? ""),
      state: String(pr.state ?? ""),
      isDraft: Boolean(pr.isDraft),
      author:
        pr.author && typeof pr.author === "object"
          ? String((pr.author as { login?: unknown }).login ?? "")
          : "",
      headRefName: String(pr.headRefName ?? ""),
      baseRefName: String(pr.baseRefName ?? ""),
      url: String(pr.url ?? ""),
      updatedAt: String(pr.updatedAt ?? ""),
      mergeable: pr.mergeable ? String(pr.mergeable) : null,
      additions: Number(pr.additions) || 0,
      deletions: Number(pr.deletions) || 0,
    })),
  };
}

export async function mergePullRequest(options: {
  projectId: string;
  requestedDirectory?: string | null;
  connectionId?: number | null;
  number: number;
  method?: "merge" | "squash" | "rebase";
  deleteBranch?: boolean;
}): Promise<GitPullRequestMergeResult> {
  const ctx = await createExecutionContext(
    options.projectId,
    options.requestedDirectory,
    options.connectionId,
  );

  if (!Number.isInteger(options.number) || options.number <= 0) {
    throw new GitActionError("Invalid pull request number");
  }

  const method = options.method ?? "merge";
  const args = ["pr", "merge", String(options.number), `--${method}`];
  if (options.deleteBranch) args.push("--delete-branch");

  const result = await ctx.runGh(args);
  if (!result.ok) {
    throw formatGitCommandError(result.stdout, result.stderr, result.exitCode);
  }

  return { ok: true, stdout: result.stdout, stderr: result.stderr };
}
