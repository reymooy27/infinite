type ProjectTimestamps = {
  lastAccessedAt?: string | null;
  createdAt?: string;
};

function timeOf(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Orders projects most-recently-accessed first. Ties fall back to the older
 * project first (createdAt asc) so the order stays stable.
 */
export function sortProjectsByLastAccess<T extends ProjectTimestamps>(
  projects: T[],
): T[] {
  return [...projects].sort((a, b) => {
    const accessDiff = timeOf(b.lastAccessedAt) - timeOf(a.lastAccessedAt);
    if (accessDiff !== 0) return accessDiff;
    return timeOf(a.createdAt) - timeOf(b.createdAt);
  });
}
