import type { GitChange } from "@infinite/shared";

export type GitTreeFileNode = {
  kind: "file";
  id: string;
  name: string;
  path: string;
  depth: number;
  change: GitChange;
};

export type GitTreeFolderNode = {
  kind: "folder";
  id: string;
  name: string;
  path: string;
  depth: number;
  folders: GitTreeFolderNode[];
  files: GitTreeFileNode[];
};

export type FlatRow =
  | {
      id: string;
      kind: "folder";
      name: string;
      depth: number;
      path: string;
      folderPaths: string[];
      collapsed: boolean;
      files: GitChange[];
    }
  | {
      id: string;
      kind: "file";
      name: string;
      depth: number;
      path: string;
      folderPaths: string[];
      change: GitChange;
    };

type MutableFolder = {
  name: string;
  path: string;
  folders: MutableFolder[];
  files: GitTreeFileNode[];
};

export function buildGitTree(changes: GitChange[]): {
  folders: GitTreeFolderNode[];
  files: GitTreeFileNode[];
} {
  const root = new Map<string, MutableFolder>();

  for (const change of changes) {
    const parts = change.path.split("/").filter(Boolean);
    if (parts.length <= 1) {
      let bucket = root.get("__root__");
      if (!bucket) {
        bucket = { name: "", path: "", folders: [], files: [] };
        root.set("__root__", bucket);
      }
      bucket.files.push({
        kind: "file",
        id: `file:${change.path}`,
        name: change.path,
        path: change.path,
        depth: 0,
        change,
      });
      continue;
    }

    const fileName = parts[parts.length - 1];
    const folders = parts.slice(0, -1);
    let currentMap = root;
    let currentNode: MutableFolder | null = null;
    let currentPath = "";

    for (const segment of folders) {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      let next = currentMap.get(currentPath);
      if (!next) {
        next = { name: segment, path: currentPath, folders: [], files: [] };
        currentMap.set(currentPath, next);
        if (currentNode) currentNode.folders.push(next);
      }
      currentNode = next;
      const childMap = new Map<string, MutableFolder>();
      for (const folder of next.folders) childMap.set(folder.path, folder);
      currentMap = childMap;
    }

    if (currentNode) {
      currentNode.files.push({
        kind: "file",
        id: `file:${change.path}`,
        name: fileName,
        path: change.path,
        depth: folders.length,
        change,
      });
    }
  }

  const convertFolder = (
    folder: MutableFolder,
    depth: number,
  ): GitTreeFolderNode => {
    const sortedFolders = [...folder.folders]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((child) => convertFolder(child, depth + 1));
    const sortedFiles = [...folder.files].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    return {
      kind: "folder",
      id: `folder:${folder.path}`,
      name: folder.name,
      path: folder.path,
      depth,
      folders: sortedFolders,
      files: sortedFiles.map((file) => ({ ...file, depth: depth + 1 })),
    };
  };

  const rootFolder = root.get("__root__");
  return {
    folders: Array.from(root.values())
      .filter((folder) => folder.path !== "")
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((folder) => convertFolder(folder, 0)),
    files: [...(rootFolder?.files ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
  };
}

function collectFolderPaths(folder: GitTreeFolderNode): string[] {
  return [
    ...folder.files.map((file) => file.path),
    ...folder.folders.flatMap((child) => collectFolderPaths(child)),
  ];
}

function collectFolderChanges(folder: GitTreeFolderNode): GitChange[] {
  return [
    ...folder.files.map((file) => file.change),
    ...folder.folders.flatMap((child) => collectFolderChanges(child)),
  ];
}

export function flattenVisibleRows(
  folders: GitTreeFolderNode[],
  files: GitTreeFileNode[],
  collapsedFolders: Record<string, boolean>,
): FlatRow[] {
  const rows: FlatRow[] = [];

  const pushFolder = (folder: GitTreeFolderNode) => {
    const collapsed = collapsedFolders[folder.path] ?? false;
    rows.push({
      id: folder.id,
      kind: "folder",
      name: folder.name,
      depth: folder.depth,
      path: folder.path,
      folderPaths: collectFolderPaths(folder),
      collapsed,
      files: collectFolderChanges(folder),
    });
    if (collapsed) return;
    for (const child of folder.folders) pushFolder(child);
    for (const file of folder.files) {
      rows.push({
        id: file.id,
        kind: "file",
        name: file.name,
        depth: file.depth,
        path: file.path,
        folderPaths: [file.path],
        change: file.change,
      });
    }
  };

  for (const folder of folders) pushFolder(folder);
  for (const file of files) {
    rows.push({
      id: file.id,
      kind: "file",
      name: file.name,
      depth: 0,
      path: file.path,
      folderPaths: [file.path],
      change: file.change,
    });
  }

  return rows;
}

export function getStatusText(change: GitChange): string {
  if (change.conflicted) return "U";
  if (change.untracked) return "A";
  if (change.indexStatus === "R" || change.workTreeStatus === "R") return "R";
  if (change.indexStatus === "D" || change.workTreeStatus === "D") return "D";
  if (change.indexStatus === "A") return "A";
  if (change.indexStatus === "M" || change.workTreeStatus === "M") return "M";
  if (change.indexStatus === "C" || change.workTreeStatus === "C") return "C";
  return "•";
}

export function hasPendingStage(changes: GitChange[]): boolean {
  return changes.some((change) => change.unstaged || change.untracked);
}

export function hasStagedOnly(changes: GitChange[]): boolean {
  return changes.some((change) => change.staged);
}

export function hasDiscardable(changes: GitChange[]): boolean {
  return changes.some((change) => change.unstaged || change.untracked);
}

export function formatBranchDate(ms: number): string {
  const mins = Math.floor((Date.now() - ms) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function parseGitHubUrl(url: string): { owner: string; repo: string } | null {
  if (!url) return null;
  const sshMatch = url.match(/git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/);
  if (sshMatch) return { owner: sshMatch[1], repo: sshMatch[2] };
  const httpsMatch = url.match(
    /https?:\/\/github\.com\/([^/]+)\/(.+?)(?:\.git)?(?:\/|$)/,
  );
  if (httpsMatch) return { owner: httpsMatch[1], repo: httpsMatch[2] };
  return null;
}
