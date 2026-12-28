import { sortProjectsByLastAccess } from "./projectSort";

type SidebarProject = {
  id: string;
  lastAccessedAt?: string | null;
  createdAt?: string;
};

/**
 * Sidebar project ordering: the active project stays pinned first, the rest
 * follow most-recently-accessed first.
 */
export function orderProjectsForSidebar<T extends SidebarProject>(
  projects: T[],
  activeProjectId: string | null,
): T[] {
  const sorted = sortProjectsByLastAccess(projects);
  if (!activeProjectId) return sorted;
  const activeIndex = sorted.findIndex((p) => p.id === activeProjectId);
  if (activeIndex <= 0) return sorted;
  const active = sorted[activeIndex];
  return [active, ...sorted.slice(0, activeIndex), ...sorted.slice(activeIndex + 1)];
}

/**
 * Sessions shown under a project card: every running session when there are
 * any, otherwise only the most recently updated session. Newest first.
 */
export function pickProjectSessions<T extends { updatedAt: string }>(
  threads: T[] | undefined,
  isRunning: (thread: T) => boolean,
): T[] {
  if (!threads || threads.length === 0) return [];
  const sorted = [...threads].sort((a, b) => {
    const aTime = Date.parse(a.updatedAt);
    const bTime = Date.parse(b.updatedAt);
    return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
  });
  const running = sorted.filter(isRunning);
  return running.length > 0 ? running : sorted.slice(0, 1);
}
