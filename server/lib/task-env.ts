import { prisma } from "./prisma.js";

// Environment handed to agent processes running in a task worktree, so the
// agent can start a dev server on the task's reserved port and knows which
// branch/task it is on. Project-root runs get nothing extra.
export function taskEnv(task: {
  id: string;
  name: string;
  branch: string;
  directory: string;
  port: number | null;
}): Record<string, string> {
  const env: Record<string, string> = {
    INFINITE_TASK_ID: task.id,
    INFINITE_TASK_NAME: task.name,
    INFINITE_TASK_BRANCH: task.branch,
    INFINITE_TASK_DIR: task.directory,
  };
  if (task.port != null) env.PORT = String(task.port);
  return env;
}

export async function scopeEnv(scopeIdOrTaskId: string | null | undefined): Promise<Record<string, string>> {
  if (!scopeIdOrTaskId) return {};
  const task = await prisma.task.findUnique({ where: { id: scopeIdOrTaskId } });
  return task ? taskEnv(task) : {};
}


// Agent children inherit the backend's env, which may include the backend's own
// PORT. A dev server started by an agent would then fight the backend for it.
// Strip inherited PORT unless the task env explicitly provides one.
export function withTaskEnv(base: NodeJS.ProcessEnv, extra?: Record<string, string>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...base };
  delete out.PORT;
  return extra && Object.keys(extra).length ? { ...out, ...extra } : out;
}
