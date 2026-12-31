import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { removeWorktree } from "../lib/task-worktree.js";
import { createTask, projectHost, toTaskDto } from "../lib/task-create.js";

const LOCAL_USER_ID = "local-user";
const router = Router();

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
  res.json(tasks.map(toTaskDto));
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
    const task = await createTask({ projectId, name, baseBranch: baseBranchInput });
    logger.info("[Tasks] created", { taskId: task.id, directory: task.directory, branch: task.branch, port: task.port });
    res.json(task);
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
