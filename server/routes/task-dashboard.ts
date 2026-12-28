import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { createExecutionContext, GitActionError } from "./git-lib.js";
import {
  createTaskPullRequest,
  emptyTaskGitSummary,
  loadTaskDashboardRow,
  type DashboardTask,
  type TaskDashboardRow,
} from "../lib/task-dashboard.js";

const LOCAL_USER_ID = "local-user";
const router = Router();

interface TaskRow {
  id: string;
  projectId: string;
  name: string;
  branch: string;
  baseBranch: string;
  directory: string;
  port: number | null;
  createdAt: Date;
  updatedAt: Date;
}

function toDashboardTask(row: TaskRow): DashboardTask {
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

async function findProject(projectId: string) {
  return prisma.project.findFirst({
    where: { id: projectId, userId: LOCAL_USER_ID },
    select: { id: true, connectionId: true },
  });
}

function makeRunner(ctx: {
  runGit: (args: string[]) => Promise<{ ok: boolean; stdout: string; stderr: string; exitCode: number }>;
  runGh: (args: string[]) => Promise<{ ok: boolean; stdout: string; stderr: string; exitCode: number }>;
}) {
  return { runGit: ctx.runGit, runGh: ctx.runGh };
}

// GET /api/projects/:projectId/task-dashboard
router.get(
  "/:projectId/task-dashboard",
  async (req: Request<{ projectId: string }>, res: Response) => {
    try {
      const project = await findProject(req.params.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      const rows = await prisma.task.findMany({
        where: { projectId: project.id },
        orderBy: [{ createdAt: "desc" }],
      });
      const tasks = rows.map(toDashboardTask);
      const dashboardTasks: TaskDashboardRow[] = await Promise.all(
        tasks.map(async (task) => {
          try {
            const ctx = await createExecutionContext(
              task.id,
              null,
              project.connectionId ?? null,
            );
            return await loadTaskDashboardRow(task, makeRunner(ctx));
          } catch (error) {
            const message =
              error instanceof Error ? error.message : "Failed to load task status";
            return {
              task,
              git: emptyTaskGitSummary(message),
              pr: { available: false, reason: message, pullRequest: null },
            };
          }
        }),
      );
      res.json({ tasks: dashboardTasks, generatedAt: new Date().toISOString() });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load task dashboard";
      logger.error("[TaskDashboard] failed", { error: message });
      res.status(500).json({ error: message });
    }
  },
);

// POST /api/projects/:projectId/tasks/:taskId/pr
router.post(
  "/:projectId/tasks/:taskId/pr",
  async (
    req: Request<{ projectId: string; taskId: string }>,
    res: Response,
  ) => {
    try {
      const project = await findProject(req.params.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      const task = await prisma.task.findFirst({
        where: { id: req.params.taskId, projectId: project.id },
      });
      if (!task) {
        res.status(404).json({ error: "Task not found" });
        return;
      }
      const title =
        typeof req.body?.title === "string" ? req.body.title.trim() : "";
      if (!title) {
        res.status(400).json({ error: "PR title is required" });
        return;
      }
      const body = typeof req.body?.body === "string" ? req.body.body : "";
      const baseBranch =
        typeof req.body?.baseBranch === "string"
          ? req.body.baseBranch.trim()
          : typeof req.body?.base === "string"
            ? req.body.base.trim()
            : "";
      const draft = Boolean(req.body?.draft);
      const push = req.body?.push !== false;

      const ctx = await createExecutionContext(
        task.id,
        null,
        project.connectionId ?? null,
      );
      const result = await createTaskPullRequest({
        task: toDashboardTask(task),
        runner: makeRunner(ctx),
        title,
        body,
        baseBranch,
        draft,
        push,
      });
      res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to create pull request";
      const status = error instanceof GitActionError ? error.statusCode : 400;
      logger.warn("[TaskDashboard] create PR failed", { error: message });
      res.status(status).json({ ok: false, error: message });
    }
  },
);

export default router;
