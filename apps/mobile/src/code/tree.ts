import type { FileEntry } from "@infinite/shared";

export type FileRow =
  | {
      kind: "dir";
      id: string;
      name: string;
      path: string;
      depth: number;
      expanded: boolean;
      loading: boolean;
      ignored: boolean;
    }
  | {
      kind: "file";
      id: string;
      name: string;
      path: string;
      depth: number;
      size: number;
      ignored: boolean;
    };

export type ChildrenMap = Record<string, FileEntry[]>;

export const ROOT = "";

export function parentPath(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

export function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? path : path.slice(i + 1);
}

export function sortEntries<T extends { isDir: boolean; name: string }>(
  entries: T[],
): T[] {
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function isIgnored(
  path: string,
  isDir: boolean,
  ignored: ReadonlySet<string>,
): boolean {
  if (!path) return false;
  if (ignored.has(path)) return true;
  if (isDir && ignored.has(`${path}/`)) return true;
  const parts = path.split("/");
  let prefix = "";
  for (let i = 0; i < parts.length - 1; i++) {
    prefix += `${parts[i]}/`;
    if (ignored.has(prefix)) return true;
  }
  return false;
}

export function flattenTree(
  children: ChildrenMap,
  expanded: ReadonlySet<string>,
  loading: ReadonlySet<string>,
  ignored: ReadonlySet<string>,
): FileRow[] {
  const rows: FileRow[] = [];
  const walk = (dir: string, depth: number) => {
    for (const entry of children[dir] ?? []) {
      const dim = isIgnored(entry.path, entry.isDir, ignored);
      if (entry.isDir) {
        rows.push({
          kind: "dir",
          id: `dir:${entry.path}`,
          name: entry.name,
          path: entry.path,
          depth,
          expanded: expanded.has(entry.path),
          loading: loading.has(entry.path),
          ignored: dim,
        });
        if (expanded.has(entry.path)) walk(entry.path, depth + 1);
      } else {
        rows.push({
          kind: "file",
          id: `file:${entry.path}`,
          name: entry.name,
          path: entry.path,
          depth,
          size: entry.size,
          ignored: dim,
        });
      }
    }
  };
  walk(ROOT, 0);
  return rows;
}

export function searchRows(
  entries: FileEntry[],
  query: string,
  ignored: ReadonlySet<string>,
): FileRow[] {
  const q = query.trim().toLowerCase();
  if (q.length < 1) return [];
  return sortEntries(entries)
    .filter((entry) => entry.path.toLowerCase().includes(q))
    .map((entry) =>
      entry.isDir
        ? {
            kind: "dir" as const,
            id: `dir:${entry.path}`,
            name: entry.path,
            path: entry.path,
            depth: 0,
            expanded: false,
            loading: false,
            ignored: isIgnored(entry.path, true, ignored),
          }
        : {
            kind: "file" as const,
            id: `file:${entry.path}`,
            name: entry.path,
            path: entry.path,
            depth: 0,
            size: entry.size,
            ignored: isIgnored(entry.path, false, ignored),
          },
    );
}
