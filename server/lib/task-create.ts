import { prisma } from "./prisma.js";
import { createExecutionContext } from "../routes/git-lib.js";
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
} from "./task-worktree.js";

const LOCAL_USER_ID = "local-user";

export interface TaskDto {
  id: string;
  projectId: string;
  name: string;
  branch: string;
  baseBranch: string;
  directory: string;
  port: number | null;
  createdAt: string;
  updatedAt: string;
}

export function toTaskDto(row: {
  id: string;
  projectId: string;
  name: string;
  branch: string;
  baseBranch: string;
  directory: string;
  port: number | null;
  createdAt: Date;
  updatedAt: Date;
}): TaskDto {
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
export async function projectHost(projectId: string) {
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

export interface CreateTaskInput {
  projectId: string;
  name: string;
  baseBranch?: string;
}

// Create a task branch + worktree and reserve its dev-server port.
export async function createTask(input: CreateTaskInput): Promise<TaskDto> {
  const name = input.name.trim();
  if (!name) throw new Error("name is required");
  const project = await projectHost(input.projectId);
  if (!project) throw new Error("Task worktrees need a project directory configured");
  if (project.remoteOs === "windows") {
    throw new Error("Task worktrees are not supported on Windows SSH hosts");
  }
  const baseBranchInput = input.baseBranch?.trim() ?? "";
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
      data: { projectId: input.projectId, name, branch, baseBranch, directory, port },
    });
    return toTaskDto(row);
  } catch (err) {
    await removeWorktree(project.git, directory, true).catch(() => null);
    throw err;
  }
}
