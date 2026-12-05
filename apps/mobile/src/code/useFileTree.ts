import type { FileEntry } from "@infinite/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { filesApi } from "@/api/endpoints";
import { ROOT, parentPath, type ChildrenMap } from "@/code/tree";

export function useFileTree(projectId: string | null, connectionId: number | null) {
  const [children, setChildren] = useState<ChildrenMap>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState<Set<string>>(() => new Set());
  const [ignored, setIgnored] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const loadDir = useCallback(
    async (path: string, silent = false) => {
      if (!projectId) return;
      if (!silent) {
        setLoading((prev) => new Set(prev).add(path));
      }
      try {
        const res = await filesApi.list(projectId, path, connectionId);
        if (!live.current) return;
        setChildren((prev) => ({ ...prev, [path]: res.entries }));
        setError(null);
      } catch (e) {
        if (live.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (live.current) {
          setLoading((prev) => {
            const next = new Set(prev);
            next.delete(path);
            return next;
          });
        }
      }
    },
    [projectId, connectionId],
  );

  useEffect(() => {
    setChildren({});
    setExpanded(new Set());
    setLoading(new Set());
    setReady(false);
    setError(null);
    if (!projectId) return;
    void Promise.all([
      filesApi
        .ignored(projectId, connectionId)
        .then((res) => {
          if (live.current) setIgnored(new Set(res.ignored));
        })
        .catch(() => {
          if (live.current) setIgnored(new Set());
        }),
      loadDir(ROOT),
    ]).finally(() => {
      if (live.current) setReady(true);
    });
  }, [projectId, connectionId, loadDir]);

  const toggleDir = useCallback(
    (path: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(path)) {
          next.delete(path);
          return next;
        }
        next.add(path);
        if (!(path in children)) void loadDir(path);
        return next;
      });
    },
    [children, loadDir],
  );

  const setExpandedPaths = useCallback(
    (paths: string[]) => {
      setExpanded(new Set(paths));
      for (const path of paths) void loadDir(path, true);
    },
    [loadDir],
  );

  const reload = useCallback(
    (path: string) => {
      void loadDir(path, true);
    },
    [loadDir],
  );

  const refresh = useCallback(() => {
    if (!projectId) return;
    void loadDir(ROOT);
    for (const path of expanded) void loadDir(path, true);
  }, [projectId, expanded, loadDir]);

  const createEntry = useCallback(
    async (dir: string, name: string, isDir: boolean): Promise<FileEntry | null> => {
      if (!projectId || !name.trim()) return null;
      const path = dir ? `${dir}/${name.trim()}` : name.trim();
      await filesApi.create(projectId, path, isDir, connectionId);
      if (dir && !expanded.has(dir)) {
        setExpanded((prev) => new Set(prev).add(dir));
      }
      await loadDir(dir, true);
      return { name: name.trim(), path, isDir, size: 0, mtime: "" };
    },
    [projectId, connectionId, expanded, loadDir],
  );

  const renameEntry = useCallback(
    async (path: string, newPath: string) => {
      if (!projectId) return;
      await filesApi.rename(projectId, path, newPath, connectionId);
      const dirs = new Set([parentPath(path), parentPath(newPath)]);
      await Promise.all([...dirs].map((d) => loadDir(d, true)));
    },
    [projectId, connectionId, loadDir],
  );

  const removeEntry = useCallback(
    async (path: string) => {
      if (!projectId) return;
      await filesApi.remove(projectId, path, connectionId);
      await loadDir(parentPath(path), true);
    },
    [projectId, connectionId, loadDir],
  );

  return {
    children,
    expanded,
    loading,
    ignored,
    error,
    ready,
    toggleDir,
    setExpandedPaths,
    reload,
    refresh,
    createEntry,
    renameEntry,
    removeEntry,
  };
}
