import { Router, type Request, type Response } from "express";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { runRemote } from "../lib/remote.js";
import { resolveScope, type Scope } from "../lib/scope.js";
import type { SSHConnection } from "../lib/ssh.js";
import {
  AGENT_CONFIG_MAX_BYTES,
  buildPowerShellReadAllCommand,
  buildPowerShellReadFileCommand,
  buildPowerShellWriteFileCommand,
  buildRemoteReadAllCommand,
  buildRemoteReadFileCommand,
  buildRemoteWriteFileCommand,
  ENV_FILE_NAMES,
  findRuleFile,
  MCP_CONFIG_PATH,
  parseEnvSecretKeys,
  parseMcpConfig,
  parsePermissions,
  parseRemoteReadAllOutput,
  parseRemoteReadFileOutput,
  PERMISSIONS_PATH,
  RULE_FILES,
  serializePermissions,
  validatePermissionInput,
  type EnvSecretKey,
  type McpParseResult,
  type PermissionPolicy,
  type RemoteFileEntry,
  type RuleFileDefinition,
} from "../lib/agent-config.js";

const LOCAL_USER_ID = "local-user";
const router = Router();

class AgentConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

interface RuleEntry extends RuleFileDefinition {
  exists: boolean;
  content: string;
}

interface McpEntry {
  path: string;
  exists: boolean;
  content: string;
  parsed: McpParseResult;
}

interface PermissionsEntry {
  path: string;
  exists: boolean;
  content: string;
  policy: PermissionPolicy;
}

interface SecretFileEntry {
  file: string;
  keys: EnvSecretKey[];
}

interface ConfigScope {
  scope: Scope;
  directory: string;
  connection: SSHConnection | null;
}

async function loadConfigScope(scopeId: string): Promise<ConfigScope> {
  const scope = await resolveScope(scopeId);
  if (!scope) throw new AgentConfigError("Project not found", 404);
  const directory = scope.directory?.trim();
  if (!directory) {
    throw new AgentConfigError("Project directory not configured", 400);
  }
  let connection: SSHConnection | null = null;
  if (scope.connectionId) {
    const row = await prisma.connection.findFirst({
      where: { id: scope.connectionId, userId: LOCAL_USER_ID },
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
    if (!row) throw new AgentConfigError("Connection not found", 404);
    const secret = process.env.ENCRYPTION_SECRET;
    if (!secret) throw new AgentConfigError("ENCRYPTION_SECRET not set", 500);
    connection = {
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
  }
  return { scope, directory, connection };
}

/**
 * Read every config file the panel shows in one SSH command. Reading them one
 * per connection meant ~15 SSH handshakes per panel load (every 30s with the
 * poller), which tripped sshd's MaxStartups and surfaced as "Connection lost
 * before handshake". Local scopes skip this and read the files directly.
 */
async function readConfigBatch(
  ctx: ConfigScope,
): Promise<Map<string, RemoteFileEntry>> {
  if (!ctx.connection) return new Map();
  const result = await runRemote(ctx.connection, {
    posix: buildRemoteReadAllCommand(ctx.directory),
    powershell: buildPowerShellReadAllCommand(ctx.directory),
  });
  return parseRemoteReadAllOutput(result.stdout);
}

function remoteEntryToContent(
  relativePath: string,
  entry: RemoteFileEntry,
): string | null {
  if (!entry.found) return null;
  if (entry.error || entry.content === null) {
    throw new AgentConfigError(entry.error ?? "Failed to read remote file", 500);
  }
  if (Buffer.byteLength(entry.content, "utf8") > AGENT_CONFIG_MAX_BYTES) {
    throw new AgentConfigError(`${relativePath} is too large to edit`, 400);
  }
  return entry.content;
}

async function readConfigFile(
  ctx: ConfigScope,
  relativePath: string,
  batch?: Map<string, RemoteFileEntry>,
): Promise<string | null> {
  if (ctx.connection) {
    const batched = batch?.get(relativePath);
    if (batched) return remoteEntryToContent(relativePath, batched);
    const result = await runRemote(ctx.connection, {
      posix: buildRemoteReadFileCommand(ctx.directory, relativePath),
      powershell: buildPowerShellReadFileCommand(ctx.directory, relativePath),
    });
    return remoteEntryToContent(
      relativePath,
      parseRemoteReadFileOutput(result.stdout),
    );
  }

  const fullPath = join(ctx.directory, relativePath);
  try {
    const info = await stat(fullPath);
    if (!info.isFile()) return null;
    if (info.size > AGENT_CONFIG_MAX_BYTES) {
      throw new AgentConfigError(`${relativePath} is too large to edit`, 400);
    }
    return await readFile(fullPath, "utf8");
  } catch (error) {
    if (error instanceof AgentConfigError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeConfigFile(
  ctx: ConfigScope,
  relativePath: string,
  content: string,
): Promise<void> {
  if (Buffer.byteLength(content, "utf8") > AGENT_CONFIG_MAX_BYTES) {
    throw new AgentConfigError("Content too large", 400);
  }
  if (ctx.connection) {
    const result = await runRemote(ctx.connection, {
      posix: buildRemoteWriteFileCommand(ctx.directory, relativePath, content),
      powershell: buildPowerShellWriteFileCommand(
        ctx.directory,
        relativePath,
        content,
      ),
    });
    if (result.code !== 0) {
      throw new AgentConfigError(
        result.stderr.trim() || "Failed to write remote file",
        500,
      );
    }
    return;
  }
  const fullPath = join(ctx.directory, relativePath);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, "utf8");
}

async function loadRules(
  ctx: ConfigScope,
  batch?: Map<string, RemoteFileEntry>,
): Promise<RuleEntry[]> {
  return Promise.all(
    RULE_FILES.map(async (rule) => {
      const content = await readConfigFile(ctx, rule.path, batch);
      return {
        ...rule,
        exists: content !== null,
        content: content ?? "",
      };
    }),
  );
}

async function loadMcp(
  ctx: ConfigScope,
  batch?: Map<string, RemoteFileEntry>,
): Promise<McpEntry> {
  const content = await readConfigFile(ctx, MCP_CONFIG_PATH, batch);
  return {
    path: MCP_CONFIG_PATH,
    exists: content !== null,
    content: content ?? "",
    parsed: parseMcpConfig(content),
  };
}

async function loadPermissions(
  ctx: ConfigScope,
  batch?: Map<string, RemoteFileEntry>,
): Promise<PermissionsEntry> {
  const content = await readConfigFile(ctx, PERMISSIONS_PATH, batch);
  return {
    path: PERMISSIONS_PATH,
    exists: content !== null,
    content: content ?? "",
    policy: parsePermissions(content),
  };
}

async function loadSecrets(
  ctx: ConfigScope,
  batch?: Map<string, RemoteFileEntry>,
): Promise<SecretFileEntry[]> {
  const entries = await Promise.all(
    ENV_FILE_NAMES.map(async (file) => {
      const content = await readConfigFile(ctx, file, batch);
      if (content === null) return null;
      return { file, keys: parseEnvSecretKeys(content) };
    }),
  );
  return entries.filter((entry): entry is SecretFileEntry => entry !== null);
}

async function loadConfigResponse(ctx: ConfigScope) {
  const batch = await readConfigBatch(ctx);
  const [rules, mcp, permissions, secrets] = await Promise.all([
    loadRules(ctx, batch),
    loadMcp(ctx, batch),
    loadPermissions(ctx, batch),
    loadSecrets(ctx, batch),
  ]);
  return {
    scopeId: ctx.scope.id,
    kind: ctx.scope.kind,
    directory: ctx.directory,
    connectionId: ctx.scope.connectionId,
    rules,
    mcp,
    permissions,
    secrets,
  };
}

function sendError(res: Response, error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  const status = error instanceof AgentConfigError ? error.statusCode : 500;
  if (status >= 500) {
    logger.error("[AgentConfig] failed", { error: message });
  }
  res.status(status).json({ error: message });
}

// GET /api/projects/:scopeId/agent-config
router.get("/:scopeId/agent-config", async (req: Request, res: Response) => {
  try {
    const ctx = await loadConfigScope(String(req.params.scopeId));
    res.json(await loadConfigResponse(ctx));
  } catch (error) {
    sendError(res, error, "Failed to load agent config");
  }
});

// PUT /api/projects/:scopeId/agent-config/rules
router.put("/:scopeId/agent-config/rules", async (req: Request, res: Response) => {
  try {
    const ctx = await loadConfigScope(String(req.params.scopeId));
    const requested =
      typeof req.body?.id === "string" && req.body.id.trim()
        ? req.body.id
        : typeof req.body?.path === "string"
          ? req.body.path
          : "";
    const rule = findRuleFile(requested);
    if (!rule) {
      res.status(400).json({ error: "Unknown rule file" });
      return;
    }
    const content = req.body?.content;
    if (typeof content !== "string") {
      res.status(400).json({ error: "Content is required" });
      return;
    }
    await writeConfigFile(ctx, rule.path, content);
    const entry: RuleEntry = { ...rule, exists: true, content };
    res.json({ rule: entry });
  } catch (error) {
    sendError(res, error, "Failed to save rule file");
  }
});

// PUT /api/projects/:scopeId/agent-config/mcp
router.put("/:scopeId/agent-config/mcp", async (req: Request, res: Response) => {
  try {
    const ctx = await loadConfigScope(String(req.params.scopeId));
    const content = req.body?.content;
    if (typeof content !== "string") {
      res.status(400).json({ error: "Content is required" });
      return;
    }
    const parsed = parseMcpConfig(content);
    if (!parsed.valid) {
      res.status(400).json({ error: parsed.error ?? "Invalid MCP config" });
      return;
    }
    await writeConfigFile(ctx, MCP_CONFIG_PATH, content);
    const entry: McpEntry = {
      path: MCP_CONFIG_PATH,
      exists: true,
      content,
      parsed,
    };
    res.json({ mcp: entry });
  } catch (error) {
    sendError(res, error, "Failed to save MCP config");
  }
});

// PUT /api/projects/:scopeId/agent-config/permissions
router.put(
  "/:scopeId/agent-config/permissions",
  async (req: Request, res: Response) => {
    try {
      const ctx = await loadConfigScope(String(req.params.scopeId));
      const validationError = validatePermissionInput(req.body);
      if (validationError) {
        res.status(400).json({ error: validationError });
        return;
      }
      const content = serializePermissions({
        allow: req.body?.allow,
        deny: req.body?.deny,
        ask: req.body?.ask,
      });
      await writeConfigFile(ctx, PERMISSIONS_PATH, content);
      const entry: PermissionsEntry = {
        path: PERMISSIONS_PATH,
        exists: true,
        content,
        policy: parsePermissions(content),
      };
      res.json({ permissions: entry });
    } catch (error) {
      sendError(res, error, "Failed to save permissions");
    }
  },
);

export default router;
