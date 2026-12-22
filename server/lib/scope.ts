import { prisma } from "./prisma.js";

// A "scope" is wherever an agent run happens: a project's own directory, or a
// task's git worktree. Routes take an id and get back the working directory, so
// task ids and project ids are interchangeable on every agent and workspace route.
export interface Scope {
  kind: "project" | "task";
  id: string;
  projectId: string;
  directory: string | null;
  connectionId: number | null;
}

export async function resolveScope(id: string): Promise<Scope | null> {
  const project = await prisma.project.findFirst({
    where: { id, userId: "local-user" },
    select: { id: true, directory: true, connectionId: true },
  });
  if (project) {
    return {
      kind: "project",
      id: project.id,
      projectId: project.id,
      directory: project.directory,
      connectionId: project.connectionId,
    };
  }
  const task = await prisma.task.findFirst({
    where: { id, project: { userId: "local-user" } },
    select: { id: true, projectId: true, directory: true, project: { select: { connectionId: true } } },
  });
  if (!task) return null;
  return {
    kind: "task",
    id: task.id,
    projectId: task.projectId,
    directory: task.directory,
    connectionId: task.project.connectionId,
  };
}