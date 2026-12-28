import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { clearProjectIconCache } from "./files.js";
import {
  GitActionError,
  getGitStatus,
  getCommitDiff,
  getCommitDetails,
  runGitAction,
  createExecutionContext,
  execGitOrThrow,
  listPullRequests,
  mergePullRequest,
  type GitAction,
} from "./git-lib.js";

const LOCAL_USER_ID = "local-user";
const router = Router();

// GET /api/projects
router.get("/", async (_req, res) => {
  try {
    const projects = await prisma.project.findMany({
      where: { userId: LOCAL_USER_ID },
      orderBy: [{ lastAccessedAt: "desc" }, { createdAt: "asc" }],
      select: { id: true, name: true, directory: true, connectionId: true, isDefault: true, lastAccessedAt: true, createdAt: true, updatedAt: true },
    });
    res.json(projects);
  } catch {
    res.status(500).json({ error: "Failed to fetch projects" });
  }
});

// POST /api/projects
router.post("/", async (req, res) => {
  try {
    const { name, directory, connectionId } = req.body;
    if (!name || typeof name !== "string") {
      res.status(400).json({ error: "name is required" });
      return;
    }

    const existing = await prisma.project.count({ where: { userId: LOCAL_USER_ID } });

    const project = await prisma.project.create({
      data: {
        name,
        userId: LOCAL_USER_ID,
        isDefault: existing === 0,
        canvasData: { windows: [] },
        ...(directory && typeof directory === "string" && { directory }),
        ...(typeof connectionId === "number" && { connectionId }),
      },
    });

    res.json(project);
  } catch {
    res.status(500).json({ error: "Failed to create project" });
  }
});

// GET /api/projects/:id
router.get("/:id", async (req, res) => {
  try {
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, userId: LOCAL_USER_ID },
    });
    if (!project) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(project);
  } catch {
    res.status(500).json({ error: "Failed to fetch project" });
  }
});

// POST /api/projects/:id/access — mark project as opened/accessed
router.post("/:id/access", async (req, res) => {
  try {
    const lastAccessedAt = new Date();
    const updated = await prisma.project.updateMany({
      where: { id: req.params.id, userId: LOCAL_USER_ID },
      data: { lastAccessedAt },
    });
    if (updated.count === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json({ ok: true, lastAccessedAt: lastAccessedAt.toISOString() });
  } catch {
    res.status(500).json({ error: "Failed to update project access" });
  }
});

// PATCH /api/projects/:id
router.patch("/:id", async (req, res) => {
  try {
    const { name, directory, connectionId } = req.body;
    if (!name || typeof name !== "string") {
      res.status(400).json({ error: "name is required" });
      return;
    }
    const updated = await prisma.project.updateMany({
      where: { id: req.params.id, userId: LOCAL_USER_ID },
      data: {
        name,
        ...(directory !== undefined && { directory: directory || null }),
        ...(connectionId !== undefined && {
          connectionId: typeof connectionId === "number" ? connectionId : null,
        }),
      },
    });
    if (updated.count === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    clearProjectIconCache(req.params.id);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Failed to update project" });
  }
});

// DELETE /api/projects/:id
router.delete("/:id", async (req, res) => {
  try {
    const count = await prisma.project.count({ where: { userId: LOCAL_USER_ID } });
    if (count <= 1) {
      res.status(409).json({ error: "Cannot delete the last project" });
      return;
    }
    // Removing a project removes its task rows via FK cascade; also drop the
    // worktrees so they do not linger beside the deleted project directory.
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, userId: LOCAL_USER_ID },
      select: { id: true, directory: true, connectionId: true, tasks: { select: { directory: true } } },
    });
    if (project && project.directory && project.tasks.length > 0) {
      const ctx = await createExecutionContext(
        project.id,
        null,
        project.connectionId ?? null,
      ).catch(() => null);
      if (ctx) {
        const { removeWorktree } = await import("../lib/task-worktree.js");
        for (const task of project.tasks) {
          await removeWorktree(ctx.runGit, task.directory, true).catch(() => null);
        }
      }
    }
    await prisma.project.deleteMany({ where: { id: req.params.id, userId: LOCAL_USER_ID } });
    clearProjectIconCache(req.params.id);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Failed to delete project" });
  }
});

// GET /api/projects/:id/canvas
router.get("/:id/canvas", async (req, res) => {
  try {
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, userId: LOCAL_USER_ID },
      select: { canvasData: true },
    });
    if (!project) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const canvasData = project.canvasData as { windows?: unknown[] } | null;
    res.json({
      windows: Array.isArray(canvasData?.windows) ? canvasData.windows : [],
    });
  } catch {
    res.status(500).json({ error: "Failed to fetch canvas" });
  }
});

// POST /api/projects/:id/canvas
router.post("/:id/canvas", async (req, res) => {
  try {
    const { windows } = req.body;
    const updated = await prisma.project.updateMany({
      where: { id: req.params.id, userId: LOCAL_USER_ID },
      data: {
        canvasData: { windows: windows ?? [] },
      },
    });
    if (updated.count === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Failed to save canvas" });
  }
});

// GET /api/projects/:id/git-status
router.get("/:id/git-status", async (req, res) => {
  try {
    const requestedDirectory = (req.query.directory as string)?.trim() || null;
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? Number.parseInt(connectionIdParam, 10) : null;

    const payload = await getGitStatus({
      projectId: req.params.id,
      requestedDirectory,
      connectionId,
    });

    res.json(payload);
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: "Failed to fetch git status" });
  }
});

// GET /api/projects/:id/git/diff
router.get("/:id/git/diff", async (req, res) => {
  try {
    const file = (req.query.file as string)?.trim();
    const directory = (req.query.directory as string)?.trim() || null;
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? Number.parseInt(connectionIdParam, 10) : null;
    const staged = req.query.staged === "true";
    const hash = (req.query.hash as string)?.trim();

    if (!file) {
      res.status(400).json({ error: "File path is required" });
      return;
    }

    const { createExecutionContext, execGitOrThrow, sanitizeCommitHash } = await import("./git-lib.js");
    const ctx = await createExecutionContext(req.params.id, directory, connectionId);

    let diff: string;

    if (hash) {
      const sanitizedHash = sanitizeCommitHash(hash);
      diff = await execGitOrThrow(ctx, ["show", "--no-color", "--format=", sanitizedHash, "--", file]).catch(() => {
        return execGitOrThrow(ctx, ["diff", "--no-color", `${sanitizedHash}^..${sanitizedHash}`, "--", file]).catch(() => "No changes");
      });
    } else {
      const statusOutput = await execGitOrThrow(ctx, ["status", "--short", "--", file]);
      const isUntracked = statusOutput.startsWith("??");

      if (isUntracked) {
        diff = await execGitOrThrow(ctx, ["diff", "--no-color", "--no-index", "/dev/null", file]).catch(() => {
          return execGitOrThrow(ctx, ["show", `:${file}`]).catch(() => "Unable to read file content");
        });
      } else {
        const args = ["diff", "--no-color"];
        if (staged) args.push("--cached");
        args.push("--", file);
        diff = await execGitOrThrow(ctx, args);
      }
    }

    res.json({ diff });
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: "Failed to fetch diff" });
  }
});

// GET /api/projects/:id/git/file-head?path=...&connectionId=...&directory=...
// Returns { content } — the committed (HEAD) version of a file
router.get("/:id/git/file-head", async (req, res) => {
  try {
    const filePath = (req.query.path as string)?.trim();
    const directory = (req.query.directory as string)?.trim() || null;
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? Number.parseInt(connectionIdParam, 10) : null;

    if (!filePath) {
      res.status(400).json({ error: "File path is required" });
      return;
    }

    const ctx = await createExecutionContext(req.params.id, directory, connectionId);

    try {
      const content = await execGitOrThrow(ctx, ["show", `HEAD:${filePath}`]);
      res.json({ content });
    } catch {
      // File is untracked — no HEAD version
      res.json({ content: "" });
    }
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: "Failed to fetch HEAD version" });
  }
});

// GET /api/projects/:id/git/commit-diff
router.get("/:id/git/commit-diff", async (req, res) => {
  try {
    const hash = (req.query.hash as string)?.trim();
    const directory = (req.query.directory as string)?.trim() || null;
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? Number.parseInt(connectionIdParam, 10) : null;

    if (!hash) {
      res.status(400).json({ error: "Commit hash is required" });
      return;
    }

    const result = await getCommitDiff({
      projectId: req.params.id,
      hash,
      requestedDirectory: directory,
      connectionId,
    });

    res.json(result);
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: "Failed to fetch commit diff" });
  }
});

// GET /api/projects/:id/git/commit-details
router.get("/:id/git/commit-details", async (req, res) => {
  try {
    const hash = (req.query.hash as string)?.trim();
    const directory = (req.query.directory as string)?.trim() || null;
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? Number.parseInt(connectionIdParam, 10) : null;

    if (!hash) {
      res.status(400).json({ error: "Commit hash is required" });
      return;
    }

    const result = await getCommitDetails({
      projectId: req.params.id,
      hash,
      requestedDirectory: directory,
      connectionId,
    });

    res.json(result);
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: "Failed to fetch commit details" });
  }
});

// POST /api/projects/:id/git/action
router.post("/:id/git/action", async (req, res) => {
  try {
    const body = req.body;
    if (!body.action) {
      res.status(400).json({ error: "Git action is required" });
      return;
    }

    const result = await runGitAction({
      projectId: req.params.id,
      requestedDirectory: body.directory?.trim() || null,
      connectionId:
        typeof body.connectionId === "number" && Number.isFinite(body.connectionId)
          ? body.connectionId
          : null,
      action: body.action as GitAction,
      paths: body.paths,
      message: body.message,
      branch: body.branch,
      hash: body.hash,
    });

    res.json(result);
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({
        ok: false,
        error: error.message,
        stdout: error.stdout,
        stderr: error.stderr,
      });
      return;
    }
    res.status(500).json({ ok: false, error: "Failed to run git action", stdout: "", stderr: "" });
  }
});

// GET /api/projects/:id/git/pull-requests?head=...&connectionId=...&directory=...
router.get("/:id/git/pull-requests", async (req, res) => {
  try {
    const directory = (req.query.directory as string)?.trim() || null;
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? Number.parseInt(connectionIdParam, 10) : null;
    const head = (req.query.head as string)?.trim() || null;

    const result = await listPullRequests({
      projectId: req.params.id,
      requestedDirectory: directory,
      connectionId,
      head,
    });

    res.json(result);
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: "Failed to fetch pull requests" });
  }
});

// POST /api/projects/:id/git/pr-merge
router.post("/:id/git/pr-merge", async (req, res) => {
  try {
    const body = req.body;
    const number = Number(body.number);
    if (!Number.isInteger(number) || number <= 0) {
      res.status(400).json({ error: "Pull request number is required" });
      return;
    }

    const method =
      body.method === "squash" || body.method === "rebase" ? body.method : "merge";

    const result = await mergePullRequest({
      projectId: req.params.id,
      requestedDirectory: body.directory?.trim() || null,
      connectionId:
        typeof body.connectionId === "number" && Number.isFinite(body.connectionId)
          ? body.connectionId
          : null,
      number,
      method,
      deleteBranch: Boolean(body.deleteBranch),
    });

    res.json(result);
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({
        ok: false,
        error: error.message,
        stdout: error.stdout,
        stderr: error.stderr,
      });
      return;
    }
    res.status(500).json({ ok: false, error: "Failed to merge pull request", stdout: "", stderr: "" });
  }
});

// POST /api/projects/:id/git/generate-commit-message
router.post("/:id/git/generate-commit-message", async (req, res) => {
  try {
    const { directory, connectionId: connectionIdParam } = req.body;
    const connectionId = typeof connectionIdParam === "number" && Number.isFinite(connectionIdParam) ? connectionIdParam : null;

    const { createExecutionContext, execGitOrThrow } = await import("./git-lib.js");
    const ctx = await createExecutionContext(req.params.id, directory?.trim() || null, connectionId);
    
    const diff = await execGitOrThrow(ctx, ["diff", "--cached"]).catch(() => "");

    if (!diff.trim()) {
      res.status(400).json({ error: "No staged changes to generate commit message for" });
      return;
    }

    const SYSTEM_PROMPT = `You are a helpful AI that generates git commit messages.
Given a diff of staged changes, write a clear, concise commit message in the imperative mood (e.g., "add feature", "fix bug").
Output ONLY the commit message, no explanations, no markdown, no extra text.
Keep the subject line under 50 characters if possible.`;

    const NINEROUTER_BASE_URL = process.env.ROUTER_USAGE_BASE_URL || "https://api.9router.com";
    const NINEROUTER_API_KEY = process.env.ROUTER_USAGE_API_KEY || process.env.NINEROUTER_API_KEY || "";
    const NINEROUTER_MODEL = process.env.NINEROUTER_MODEL || "gpt-4o-mini";

    if (!NINEROUTER_API_KEY) {
      res.status(500).json({ error: "AI API key not configured" });
      return;
    }

    try {
      const response = await fetch(`${NINEROUTER_BASE_URL}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${NINEROUTER_API_KEY}`,
        },
        body: JSON.stringify({
          model: NINEROUTER_MODEL,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: `Here is the diff:\n\n${diff}` },
          ],
          temperature: 0.2,
          max_tokens: 100,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        throw new Error(`AI request failed with status ${response.status}`);
      }

      const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const message = data.choices?.[0]?.message?.content?.trim();

      if (!message) {
        throw new Error("AI returned empty message");
      }

      res.json({ message });
    } catch (error) {
      console.error("[GenerateCommit] AI Error:", error);
      res.status(500).json({ error: "Failed to generate commit message" });
    }
  } catch (error) {
    console.error("[GenerateCommit] Error:", error);
    res.status(500).json({ error: "Failed to generate commit message" });
  }
});

export default router;
