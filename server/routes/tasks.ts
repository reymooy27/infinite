import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { createExecutionContext } from "./git-lib.js";
import {
  allocatePort,
  allocatePortRemote,
  bootstrapWorktree,
  bootstrapWorktreeRemote,
  createWorktree,
  currentBranch,
  removeWorktree,
  taskSlug,
  worktreeDir,
  type GitRunner,
} from "../lib/task-worktree.js";

const LOCAL_USER_ID = "local-user";
const router = Router();

function toDto(row: {
  id: string;
  projectId: string;
  name: string;
  branch: string;
  baseBranch: string;
  directory: string;
  port: number | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    branch: row.branch,
    baseBranch: row.baseBranch,
    directory: row.directory,
    port: row.port,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Task work runs in a git worktree beside the project on whichever machine
// owns the project: the backend host for local projects, or the saved SSH host.
async function projectHost(projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId: LOCAL_USER_ID },
    select: { directory: true, connectionId: true },
  });
  if (!project?.directory) return null;
  const ctx = await createExecutionContext(projectId, null, project.connectionId ?? null);
  return {
    git: ctx.runGit as GitRunner,
    runShell: ctx.runShell,
    directory: project.directory,
    remoteOs: ctx.remoteOs,
    connectionId: project.connectionId,
  };
}

function fail(res: Response, err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message : fallback;
  logger.warn("[Tasks]", { error: message });
  res.status(400).json({ error: message });
}

// GET /api/projects/:projectId/tasks
router.get("/:projectId/tasks", async (req: Request, res: Response) => {
  const tasks = await prisma.task.findMany({
    where: { projectId: String(req.params.projectId), project: { userId: LOCAL_USER_ID } },
    orderBy: { createdAt: "desc" },
  });
  res.json(tasks.map(toDto));
});

// POST /api/projects/:projectId/tasks — create branch + worktree
router.post("/:projectId/tasks", async (req: Request, res: Response) => {
  const projectId = String(req.params.projectId);
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const baseBranchInput = typeof req.body?.baseBranch === "string" ? req.body.baseBranch.trim() : "";
  if (!name) {
    res.status(400).json({ error: "name is required" });
    return;
  }
  try {
    const project = await projectHost(projectId);
    if (!project) {
      res.status(400).json({ error: "Task worktrees need a project directory configured" });
      return;
    }
    if (project.remoteOs === "windows") {
      res.status(400).json({ error: "Task worktrees are not supported on Windows SSH hosts" });
      return;
    }
    const baseBranch = baseBranchInput || (await currentBranch(project.git));
    const slug = taskSlug(name);
    const branch = `infinite/${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const directory = worktreeDir(project.directory, slug, project.remoteOs ? "posix" : "host");

    // Reserve a distinct port per task on the same host so two task dev
    // servers never collide, even across projects on that machine.
    const existing = await prisma.task.findMany({
      where: {
        port: { not: null },
        project: { connectionId: project.connectionId },
      },
      select: { port: true },
    });
    const taken = new Set(existing.map((t) => t.port as number));
    const port = project.remoteOs
      ? await allocatePortRemote(project.runShell, taken)
      : await allocatePort(taken);

    await createWorktree(project.git, { branch, dir: directory, baseBranch });
    try {
      if (project.remoteOs) {
        await bootstrapWorktreeRemote(project.runShell, project.directory, directory);
      } else {
        await bootstrapWorktree(project.directory, directory);
      }
      const row = await prisma.task.create({
        data: { projectId, name, branch, baseBranch, directory, port },
      });
      logger.info("[Tasks] created", { taskId: row.id, directory, branch, port });
      res.json(toDto(row));
    } catch (err) {
      await removeWorktree(project.git, directory, true).catch(() => null);
      throw err;
    }
  } catch (err) {
    fail(res, err, "Failed to create task");
  }
});

// DELETE /api/projects/:projectId/tasks/:id?force=1
router.delete("/:projectId/tasks/:id", async (req: Request, res: Response) => {
  const task = await prisma.task.findFirst({
    where: { id: String(req.params.id), projectId: String(req.params.projectId) },
  });
  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }
  try {
    const project = await projectHost(task.projectId);
    if (!project) {
      res.status(400).json({ error: "Project directory unavailable" });
      return;
    }
    const force = req.query.force === "1" || req.query.force === "true";
    try {
      await removeWorktree(project.git, task.directory, force);
    } catch (err) {
      // Keep the row so the user can retry with force after saving work.
      res.status(409).json({ error: err instanceof Error ? err.message : "Failed to remove worktree" });
      return;
    }
    // Threads of the task belong to the worktree; remove them with it so the
    // project sidebar does not keep dangling sessions.
    await prisma.$transaction([
      prisma.agentThread.deleteMany({ where: { taskId: task.id } }),
      prisma.task.delete({ where: { id: task.id } }),
    ]);
    res.json({ ok: true });
  } catch (err) {
    fail(res, err, "Failed to delete task");
  }
});

export default router;
