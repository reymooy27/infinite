// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import HunkDiffView, { type DiffFile } from "./HunkDiffView";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";

// Module-scope so the ~5s cache survives the unmount that App.tsx close causes.
const STATUS_TTL_MS = 5000;
const statusCache = new Map<string, { data: GitStatusPayload; at: number }>();

type GitChange = {
  path: string;
  originalPath: string | null;
  indexStatus: string;
  workTreeStatus: string;
  label: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
};

type GitLastCommit = {
  hash: string;
  subject: string;
  relativeDate: string;
  authorName: string;
};

type GitBranchEntry = {
  name: string;
  committedAt: number | null;
};

function formatBranchDate(ms: number) {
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

type GitStashEntry = {
  selector: string;
  subject: string;
};

type GitCommitFile = {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed";
  originalPath?: string;
};

type GitCommitDetails = {
  hash: string;
  subject: string;
  authorName: string;
  authorEmail: string;
  relativeDate: string;
  body: string;
  files: GitCommitFile[];
  diff: string;
};

type GitStatusPayload = {
  projectId: string;
  projectName: string;
  directory: string | null;
  available: boolean;
  isRepo: boolean;
  reason: string | null;
  repoRoot: string | null;
  branch: string | null;
  detached: boolean;
  upstream: string | null;
  hasUpstream: boolean;
  ahead: number;
  behind: number;
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  conflictedCount: number;
  stashCount: number;
  branches: GitBranchEntry[];
  lastCommit: GitLastCommit | null;
  recentCommits: GitLastCommit[];
  stashes: GitStashEntry[];
  clean: boolean;
  changes: GitChange[];
  scannedAt: string;
  remoteUrl: string | null;
};

type GitAction =
  | "stage"
  | "stage_all"
  | "unstage"
  | "unstage_all"
  | "discard"
  | "commit"
  | "checkout_branch"
  | "create_branch"
  | "pull"
  | "push"
  | "fetch"
  | "stash"
  | "stash_pop"
  | "stash_apply"
  | "stash_drop"
  | "merge"
  | "revert"
  | "cherry_pick"
  | "resolve_ours"
  | "resolve_theirs";

type GitActionResponse = {
  ok: boolean;
  stdout: string;
  stderr: string;
  nextStatus: GitStatusPayload;
};

type GitPullRequestItem = {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  author: string;
  headRefName: string;
  baseRefName: string;
  url: string;
  updatedAt: string;
  mergeable: string | null;
  additions: number;
  deletions: number;
};

type GitPullRequestList = {
  available: boolean;
  reason: string | null;
  pullRequests: GitPullRequestItem[];
};

type GitTreeFileNode = {
  kind: "file";
  id: string;
  name: string;
  path: string;
  depth: number;
  change: GitChange;
};

type GitTreeFolderNode = {
  kind: "folder";
  id: string;
  name: string;
  path: string;
  depth: number;
  folders: GitTreeFolderNode[];
  files: GitTreeFileNode[];
};

type FlatRow =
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

type ConfirmationState = null | {
  title: string;
  message: string;
  action: GitAction;
  branch?: string;
  paths?: string[];
  messageText?: string;
  hash?: string;
  confirmLabel?: string;
};

interface FocusModeGitPanelProps {
  open: boolean;
  projectId: string | null;
  connectionId?: number;
  directory?: string;
  onOpenFile?: (path: string) => void;
  onClose: () => void;
  /** When true, omits the aside positioning/background — for use inside an external wrapper. */
  embedded?: boolean;
}

function getStatusText(change: GitChange) {
  if (change.conflicted) return "U";
  if (change.untracked) return "A";
  if (change.indexStatus === "R" || change.workTreeStatus === "R") return "R";
  if (change.indexStatus === "D" || change.workTreeStatus === "D") return "D";
  if (change.indexStatus === "A") return "A";
  if (change.indexStatus === "M" || change.workTreeStatus === "M") return "M";
  if (change.indexStatus === "C" || change.workTreeStatus === "C") return "C";
  return "•";
}

function getStatusClassName(change: GitChange) {
  if (change.conflicted) return "text-red-300";
  if (change.untracked) return "text-emerald-300";
  if (change.indexStatus === "R" || change.workTreeStatus === "R")
    return "text-sky-300";
  if (change.indexStatus === "D" || change.workTreeStatus === "D")
    return "text-rose-300";
  if (change.staged && change.unstaged) return "text-amber-200";
  if (change.staged) return "text-sky-300";
  if (change.workTreeStatus === "M") return "text-yellow-200";
  return "text-neutral-400";
}

function buildGitTree(changes: GitChange[]) {
  type MutableFolder = {
    name: string;
    path: string;
    folders: MutableFolder[];
    files: GitTreeFileNode[];
  };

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
      for (const folder of next.folders) {
        childMap.set(folder.path, folder);
      }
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

function flattenVisibleRows(
  folders: GitTreeFolderNode[],
  files: GitTreeFileNode[],
  collapsedFolders: Record<string, boolean>,
): FlatRow[] {
  const rows: FlatRow[] = [];

  const pushFolder = (folder: GitTreeFolderNode) => {
    const folderPaths = collectFolderPaths(folder);
    const collapsed = collapsedFolders[folder.path] ?? false;
    rows.push({
      id: folder.id,
      kind: "folder",
      name: folder.name,
      depth: folder.depth,
      path: folder.path,
      folderPaths,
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

function DiffPre({ diff }: { diff: string }) {
  return (
    <pre className="whitespace-pre font-mono text-[11px] leading-relaxed">
      {diff.split("\n").map((line, index) => {
        let className = "text-neutral-400";
        if (line.startsWith("+") && !line.startsWith("+++")) {
          className = "text-emerald-400";
        } else if (line.startsWith("-") && !line.startsWith("---")) {
          className = "text-rose-400";
        } else if (line.startsWith("@@")) {
          className = "text-sky-400";
        } else if (
          line.startsWith("diff") ||
          line.startsWith("index") ||
          line.startsWith("---") ||
          line.startsWith("+++")
        ) {
          className = "text-neutral-500";
        }
        return (
          <div key={index} className={className}>
            {line || "\u00A0"}
          </div>
        );
      })}
    </pre>
  );
}

function formatTimestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Now";
  return date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function parseGitHubUrl(url: string): { owner: string; repo: string } | null {
  if (!url) return null;
  const sshMatch = url.match(/git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/);
  if (sshMatch) return { owner: sshMatch[1], repo: sshMatch[2] };
  const httpsMatch = url.match(/https?:\/\/github\.com\/([^/]+)\/(.+?)(?:\.git)?(?:\/|$)/);
  if (httpsMatch) return { owner: httpsMatch[1], repo: httpsMatch[2] };
  return null;
}

function getFeedbackToneClass(kind: "success" | "error") {
  return kind === "success"
    ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-100"
    : "border-red-500/20 bg-red-500/10 text-red-200";
}

const BUSY_LABELS: Record<string, string> = {
  stage: "Staging…",
  stage_all: "Staging all…",
  unstage: "Unstaging…",
  unstage_all: "Unstaging all…",
  discard: "Discarding…",
  commit: "Committing…",
  checkout_branch: "Switching branch…",
  create_branch: "Creating branch…",
  pull: "Pulling…",
  push: "Pushing…",
  fetch: "Fetching…",
  stash: "Stashing…",
  stash_pop: "Popping stash…",
  stash_apply: "Applying stash…",
  stash_drop: "Dropping stash…",
  merge: "Merging…",
  revert: "Reverting…",
  cherry_pick: "Cherry-picking…",
  resolve_ours: "Resolving (ours)…",
  resolve_theirs: "Resolving (theirs)…",
};

function hasPendingStage(changes: GitChange[]) {
  return changes.some((change) => change.unstaged || change.untracked);
}

function hasStagedOnly(changes: GitChange[]) {
  return changes.some((change) => change.staged);
}

function hasDiscardable(changes: GitChange[]) {
  return changes.some((change) => change.unstaged || change.untracked);
}

export default function FocusModeGitPanel({
  open,
  projectId,
  connectionId,
  directory,
  onOpenFile,
  onClose,
  embedded = false,
}: FocusModeGitPanelProps) {
  const [data, setData] = useState<GitStatusPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyAction, setBusyAction] = useState<GitAction | null>(null);
  const [busyPaths, setBusyPaths] = useState<Set<string>>(() => new Set());
  const actionBusy = busyAction !== null;
  const [collapsedFolders, setCollapsedFolders] = useState<
    Record<string, boolean>
  >({});
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [branchSearch, setBranchSearch] = useState("");
  const [newBranchName, setNewBranchName] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [commitComposerOpen, setCommitComposerOpen] = useState(false);
  const [stageAllBeforeCommit, setStageAllBeforeCommit] = useState(false);
  const [commitGenerating, setCommitGenerating] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationState>(null);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [stashOpen, setStashOpen] = useState(false);
  const [prOpen, setPrOpen] = useState(false);
  const [prLoading, setPrLoading] = useState(false);
  const [prData, setPrData] = useState<GitPullRequestList | null>(null);
  const [prBusy, setPrBusy] = useState<number | null>(null);
  const [selectedReview, setSelectedReview] = useState<{
    path: string;
    staged: boolean;
    untracked: boolean;
    diff: string;
    file: DiffFile | null;
    error?: string;
  } | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedChange, setSelectedChange] = useState<GitChange | null>(null);
  const [selectedFileStaged, setSelectedFileStaged] = useState(false);
  const [selectedCommitHash, setSelectedCommitHash] = useState<string | null>(
    null,
  );
  const [commitModalOpen, setCommitModalOpen] = useState(false);
  const [commitFilePath, setCommitFilePath] = useState<string | null>(null);
  const [commitFileDiff, setCommitFileDiff] = useState<string | null>(null);
  const [commitFileDiffLoading, setCommitFileDiffLoading] = useState(false);
  const [commitDiff, setCommitDiff] = useState<string | null>(null);
  const [commitDiffLoading, setCommitDiffLoading] = useState(false);
  const [commitDetails, setCommitDetails] = useState<GitCommitDetails | null>(null);
  const [commitDetailsLoading, setCommitDetailsLoading] = useState(false);
  const [commitFilesCollapsed, setCommitFilesCollapsed] = useState<
    Record<string, boolean>
  >({});
  const branchSearchRef = useRef<HTMLInputElement>(null);
  const commitTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [hasRendered, setHasRendered] = useState(open);

  const loadStatus = useCallback(
    async (signal?: AbortSignal, silent = false, force = false) => {
      if (!projectId) {
        setData(null);
        setError("");
        setFeedback(null);
        return;
      }

      const cacheKey = `${projectId}:${connectionId ?? ""}:${directory ?? ""}`;
      const cached = statusCache.get(cacheKey);
      if (!force && cached && Date.now() - cached.at < STATUS_TTL_MS) {
        if (!silent) {
          setData(cached.data);
          setError("");
        }
        return;
      }

      if (!silent) setLoading(true);
      setError("");
      if (!silent) {
        setFeedback(null);
      }

      try {
        const query = new URLSearchParams();
        if (typeof connectionId === "number" && Number.isFinite(connectionId)) {
          query.set("connectionId", String(connectionId));
        }
        if (directory?.trim()) {
          query.set("directory", directory.trim());
        }
        const suffix = query.size > 0 ? `?${query.toString()}` : "";
        const res = await fetch(
          `/api/projects/${projectId}/git-status${suffix}`,
          {
            cache: "no-store",
            signal,
          },
        );
        const body = await res.json();

        if (!res.ok) {
          throw new Error(body.error || "Failed to load git status");
        }

        setData(body);
        statusCache.set(cacheKey, { data: body, at: Date.now() });
      } catch (err) {
        if (signal?.aborted) return;
        setError(
          err instanceof Error ? err.message : "Failed to load git status",
        );
      } finally {
        if (!signal?.aborted && !silent) setLoading(false);
      }
    },
    [connectionId, directory, projectId],
  );

  const fetchDiff = useCallback(
    async (filePath: string, staged: boolean, change?: GitChange | null) => {
      if (!projectId) return;

      setDiffLoading(true);
      setSelectedFilePath(filePath);
      setSelectedFileStaged(staged);
      setSelectedChange(change ?? null);

      try {
        const params = new URLSearchParams({
          file: filePath,
          staged: String(staged),
        });

        if (directory) {
          params.set("directory", directory);
        }
        if (connectionId) {
          params.set("connectionId", String(connectionId));
        }

        const res = await fetch(
          `/api/projects/${projectId}/git/review?${params}`,
          { cache: "no-store" },
        );
        const body = await res.json();

        if (!res.ok) {
          throw new Error(body.error || "Failed to load diff");
        }

        setSelectedReview({
          path: body.path ?? filePath,
          staged: Boolean(body.staged),
          untracked: Boolean(body.untracked),
          diff: body.diff ?? "",
          file: body.file ?? null,
        });
      } catch (err) {
        setSelectedReview({
          path: filePath,
          staged,
          untracked: false,
          diff: "",
          file: null,
          error: err instanceof Error ? err.message : "Failed to load diff",
        });
      } finally {
        setDiffLoading(false);
      }
    },
    [projectId, directory, connectionId],
  );

  const revertHunks = useCallback(
    async (hunkIds: string[]) => {
      if (!projectId || !selectedReview) return;
      setFeedback(null);
      setError("");
      try {
        const body = await api.post<{
          ok?: boolean;
          error?: string;
          stdout?: string;
          stderr?: string;
          nextStatus?: GitStatusPayload;
          review?: {
            path: string;
            staged: boolean;
            untracked: boolean;
            diff: string;
            file: DiffFile | null;
          } | null;
        }>(`/api/projects/${projectId}/git/revert-hunks`, {
          file: selectedReview.path,
          hunkIds,
          staged: selectedReview.staged,
          connectionId,
          directory,
        });

        if (!body.ok || !body.nextStatus) {
          throw new Error(
            body.error || body.stderr || body.stdout || "Failed to revert hunk",
          );
        }

        setData(body.nextStatus);
        statusCache.set(
          `${projectId}:${connectionId ?? ""}:${directory ?? ""}`,
          { data: body.nextStatus, at: Date.now() },
        );

        const freshChange =
          body.nextStatus.changes.find(
            (change: GitChange) => change.path === selectedReview.path,
          ) ?? null;
        setSelectedChange(freshChange);

        if (body.review) {
          setSelectedReview({
            path: body.review.path,
            staged: body.review.staged,
            untracked: body.review.untracked,
            diff: body.review.diff ?? "",
            file: body.review.file ?? null,
          });
          if (
            selectedReview.staged &&
            !body.review.file &&
            freshChange?.unstaged
          ) {
            await fetchDiff(selectedReview.path, false, freshChange);
          }
        } else {
          setSelectedReview(null);
          setSelectedFilePath(null);
        }

        setFeedback({
          kind: "success",
          text: hunkIds.length === 1 ? "Hunk reverted" : "Hunks reverted",
        });
      } catch (err) {
        setFeedback({
          kind: "error",
          text: err instanceof Error ? err.message : "Failed to revert hunk",
        });
      }
    },
    [projectId, selectedReview, connectionId, directory, fetchDiff],
  );

  const fetchCommitDiff = useCallback(
    async (hash: string) => {
      if (!projectId) return;

      setCommitDiffLoading(true);
      setSelectedCommitHash(hash);

      try {
        const params = new URLSearchParams({ hash });

        if (directory) {
          params.set("directory", directory);
        }
        if (connectionId) {
          params.set("connectionId", String(connectionId));
        }

        const res = await fetch(
          `/api/projects/${projectId}/git/commit-diff?${params}`,
        );
        const body = await res.json();

        if (!res.ok) {
          throw new Error(body.error || "Failed to load diff");
        }

        setCommitDiff(body.diff || "No changes");
      } catch (err) {
        setCommitDiff(
          err instanceof Error ? err.message : "Failed to load diff",
        );
      } finally {
        setCommitDiffLoading(false);
      }
    },
    [projectId, directory, connectionId],
  );

  const fetchCommitDetails = useCallback(
    async (hash: string) => {
      if (!projectId) return;

      setCommitDetailsLoading(true);
      setSelectedCommitHash(hash);
      setCommitDetails(null);
      setCommitDiff(null);
      setCommitFilePath(null);
      setCommitFileDiff(null);
      setCommitFileDiffLoading(false);
      setCommitFilesCollapsed({});

      try {
        const params = new URLSearchParams({ hash });

        if (directory) {
          params.set("directory", directory);
        }
        if (connectionId) {
          params.set("connectionId", String(connectionId));
        }

        const res = await fetch(
          `/api/projects/${projectId}/git/commit-details?${params}`,
        );
        const body = await res.json();

        if (!res.ok) {
          throw new Error(body.error || "Failed to load commit details");
        }

        setCommitDetails(body);
        setCommitDiff(body.diff || "No changes");
      } catch (err) {
        setCommitDetails(null);
        setCommitDiff(
          err instanceof Error ? err.message : "Failed to load commit details",
        );
      } finally {
        setCommitDetailsLoading(false);
      }
    },
    [projectId, directory, connectionId],
  );

  const fetchPullRequests = useCallback(async (): Promise<GitPullRequestList | null> => {
    if (!projectId) return null;
    setPrLoading(true);
    try {
      const params = new URLSearchParams();
      if (typeof connectionId === "number" && Number.isFinite(connectionId)) {
        params.set("connectionId", String(connectionId));
      }
      if (directory?.trim()) {
        params.set("directory", directory.trim());
      }
      const suffix = params.size > 0 ? `?${params.toString()}` : "";
      const res = await fetch(
        `/api/projects/${projectId}/git/pull-requests${suffix}`,
        { cache: "no-store" },
      );
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || "Failed to load pull requests");
      }
      setPrData(body);
      return body;
    } catch (err) {
      const fallback: GitPullRequestList = {
        available: false,
        reason:
          err instanceof Error ? err.message : "Failed to load pull requests",
        pullRequests: [],
      };
      setPrData(fallback);
      return fallback;
    } finally {
      setPrLoading(false);
    }
  }, [projectId, connectionId, directory]);

  const mergePullRequest = useCallback(
    async (number: number) => {
      if (!projectId) return;
      setPrBusy(number);
      setFeedback(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/git/pr-merge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ number, method: "merge", connectionId, directory }),
        });
        const body = await res.json();
        if (!res.ok || body.ok === false) {
          throw new Error(
            body.error || body.stderr || "Failed to merge pull request",
          );
        }
        setFeedback({ kind: "success", text: `Merged PR #${number}` });
        await fetchPullRequests();
        await loadStatus(undefined, true, true);
      } catch (err) {
        setFeedback({
          kind: "error",
          text:
            err instanceof Error
              ? err.message
              : "Failed to merge pull request",
        });
      } finally {
        setPrBusy(null);
      }
    },
    [projectId, connectionId, directory, fetchPullRequests, loadStatus],
  );

  useEffect(() => {
    if (open) setHasRendered(true);
    else {
      setHistoryOpen(false);
      setCommitModalOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchPullRequests().then((body) => {
      if (cancelled || !body?.available) return;
      setPrOpen(body.pullRequests.length > 0);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchPullRequests, open]);

  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();
    const initialLoadId = window.setTimeout(() => {
      void loadStatus(controller.signal);
    }, 0);

    const intervalId = window.setInterval(() => {
      void loadStatus(controller.signal, true);
    }, 5000);

    return () => {
      controller.abort();
      window.clearTimeout(initialLoadId);
      window.clearInterval(intervalId);
    };
  }, [loadStatus, open]);

  useEffect(() => {
    if (!feedback) return;
    const timeoutId = window.setTimeout(() => {
      setFeedback(null);
    }, 4000);
    return () => window.clearTimeout(timeoutId);
  }, [feedback]);

  useEffect(() => {
    if (!branchMenuOpen) return;
    window.setTimeout(() => branchSearchRef.current?.focus(), 0);
  }, [branchMenuOpen]);

  useEffect(() => {
    if (!commitComposerOpen) return;
    window.setTimeout(() => commitTextareaRef.current?.focus(), 0);
  }, [commitComposerOpen]);

  const tree = useMemo(
    () => (data ? buildGitTree(data.changes) : { folders: [], files: [] }),
    [data],
  );

  const visibleRows = useMemo(
    () => flattenVisibleRows(tree.folders, tree.files, collapsedFolders),
    [collapsedFolders, tree.files, tree.folders],
  );

  const activeRowId =
    selectedRowId && visibleRows.some((row) => row.id === selectedRowId)
      ? selectedRowId
      : (visibleRows[0]?.id ?? null);
  const selectedRow = visibleRows.find((row) => row.id === activeRowId) ?? null;
  const filteredBranches = useMemo(() => {
    if (!data) return [];
    const query = branchSearch.trim().toLowerCase();
    if (!query) return data.branches;
    return data.branches.filter((entry) =>
      entry.name.toLowerCase().includes(query),
    );
  }, [branchSearch, data]);

  const executeAction = useCallback(
    async (payload: {
      action: GitAction;
      paths?: string[];
      branch?: string;
      message?: string;
      hash?: string;
    }) => {
      if (!projectId) return;

      setBusyAction(payload.action);
      setBusyPaths(new Set(payload.paths ?? []));
      setFeedback(null);
      setError("");

      try {
        const body = await api.post<Partial<GitActionResponse> & { error?: string }>(`/api/projects/${projectId}/git/action`, {
          action: payload.action,
          connectionId,
          directory,
          paths: payload.paths,
          branch: payload.branch,
          message: payload.message,
          hash: payload.hash,
        });

        if (!body.ok || !body.nextStatus) {
          throw new Error(
            body.error || body.stderr || body.stdout || "Git action failed",
          );
        }

        setData(body.nextStatus);
        statusCache.set(
          `${projectId}:${connectionId ?? ""}:${directory ?? ""}`,
          { data: body.nextStatus, at: Date.now() },
        );
        if (payload.action === "commit") {
          setCommitMessage("");
          setCommitComposerOpen(false);
        }
        if (
          payload.action === "checkout_branch" ||
          payload.action === "create_branch"
        ) {
          setBranchMenuOpen(false);
          setBranchSearch("");
          setNewBranchName("");
        }

        const summary =
          body.stdout?.trim() ||
          ({
            stage: "Files staged",
            stage_all: "All changes staged",
            unstage: "Files unstaged",
            unstage_all: "All staged changes cleared",
            discard: "Changes discarded",
            commit: "Commit created",
            checkout_branch: `Switched to ${payload.branch}`,
            create_branch: `Created ${payload.branch}`,
            pull: "Pull complete",
            push: "Push complete",
            fetch: "Fetch complete",
            stash: "Changes stashed",
            stash_pop: "Stash popped",
            stash_apply: "Stash applied",
            stash_drop: "Stash dropped",
            merge: `Merged ${payload.branch}`,
            revert: `Reverted ${payload.hash?.slice(0, 8) ?? "commit"}`,
            cherry_pick: `Cherry-picked ${payload.hash?.slice(0, 8) ?? "commit"}`,
            resolve_ours: "Resolved with ours",
            resolve_theirs: "Resolved with theirs",
          }[payload.action] ??
            "Git action complete");

        setFeedback({ kind: "success", text: summary });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Git action failed";
        setFeedback({ kind: "error", text: message });
      } finally {
        setBusyAction(null);
        setBusyPaths(new Set());
      }
    },
    [connectionId, directory, projectId],
  );

  const requestAction = useCallback(
    (payload: {
      action: GitAction;
      paths?: string[];
      branch?: string;
      message?: string;
      hash?: string;
    }) => {
      if (payload.action === "discard") {
        setConfirmation({
          title: "Discard changes?",
          message:
            "This will restore tracked files and remove untracked files for selected paths.",
          confirmLabel: "Discard",
          ...payload,
        });
        return;
      }

      if (payload.action === "merge" && payload.branch) {
        setConfirmation({
          title: "Merge branch?",
          message: `Merge "${payload.branch}" into ${data?.branch ?? "current branch"}.`,
          confirmLabel: "Merge",
          ...payload,
        });
        return;
      }

      if (payload.action === "revert" && payload.hash) {
        setConfirmation({
          title: "Revert commit?",
          message: `Create a new commit that undoes ${payload.hash.slice(0, 8)}.`,
          confirmLabel: "Revert",
          ...payload,
        });
        return;
      }

      if (payload.action === "cherry_pick" && payload.hash) {
        setConfirmation({
          title: "Cherry-pick commit?",
          message: `Apply ${payload.hash.slice(0, 8)} onto ${data?.branch ?? "current branch"}.`,
          confirmLabel: "Cherry-pick",
          ...payload,
        });
        return;
      }

      if (payload.action === "stash_drop" && payload.branch) {
        setConfirmation({
          title: "Drop stash?",
          message: `Permanently drop ${payload.branch}.`,
          confirmLabel: "Drop",
          ...payload,
        });
        return;
      }

      if (
        (payload.action === "checkout_branch" ||
          payload.action === "create_branch") &&
        data &&
        !data.clean
      ) {
        setConfirmation({
          title: "Switch branch with local changes?",
          message:
            "Current working tree is dirty. Branch switch may fail or carry changes over.",
          confirmLabel: "Switch",
          ...payload,
        });
        return;
      }

      void executeAction(payload);
    },
    [data, executeAction],
  );

  const toggleFolder = useCallback((path: string) => {
    setCollapsedFolders((prev) => ({
      ...prev,
      [path]: !prev[path],
    }));
  }, []);

  const handleCommit = useCallback(async () => {
    const message = commitMessage.trim();
    if (!message) return;

    if (stageAllBeforeCommit) {
      await executeAction({ action: "stage_all" });
    }
    await executeAction({ action: "commit", message });
  }, [commitMessage, executeAction, stageAllBeforeCommit]);

  const handleGenerateCommitMessage = useCallback(async () => {
    if (!projectId) return;
    setCommitGenerating(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/git/generate-commit-message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ directory, connectionId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to generate message");
      setCommitMessage(body.message);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to generate commit message",
      });
    } finally {
      setCommitGenerating(false);
    }
  }, [projectId, directory, connectionId]);

  const handleBranchCreate = useCallback(() => {
    const branch = newBranchName.trim();
    if (!branch) return;
    requestAction({ action: "create_branch", branch });
  }, [newBranchName, requestAction]);

  const toggleStageForRow = useCallback(
    (row: FlatRow) => {
      if (row.kind === "file") {
        if (row.change.unstaged || row.change.untracked) {
          requestAction({ action: "stage", paths: [row.path] });
          return;
        }
        if (row.change.staged) {
          requestAction({ action: "unstage", paths: [row.path] });
        }
        return;
      }

      if (hasPendingStage(row.files)) {
        requestAction({ action: "stage", paths: row.folderPaths });
        return;
      }
      if (hasStagedOnly(row.files)) {
        requestAction({ action: "unstage", paths: row.folderPaths });
      }
    },
    [requestAction],
  );

  const unstageRow = useCallback(
    (row: FlatRow) => {
      if (row.kind === "file") {
        requestAction({ action: "unstage", paths: [row.path] });
        return;
      }
      requestAction({ action: "unstage", paths: row.folderPaths });
    },
    [requestAction],
  );

  const discardRow = useCallback(
    (row: FlatRow) => {
      requestAction({ action: "discard", paths: row.folderPaths });
    },
    [requestAction],
  );

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName ?? "";
      const isTextTarget =
        target?.isContentEditable ||
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT";

      if (confirmation) {
        if (event.key === "Escape") {
          event.preventDefault();
          setConfirmation(null);
        } else if (event.key === "Enter") {
          event.preventDefault();
          const next = confirmation;
          setConfirmation(null);
           void executeAction({
             action: next.action,
             branch: next.branch,
             paths: next.paths,
             message: next.messageText,
             hash: next.hash,
           });
        }
        return;
      }

      if (commitModalOpen) {
        if (event.key === "Escape") {
          event.preventDefault();
          setCommitModalOpen(false);
        }
        return;
      }

      if (isTextTarget) {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          void handleCommit();
        } else if (event.key === "Escape" && branchMenuOpen) {
          event.preventDefault();
          setBranchMenuOpen(false);
        }
        return;
      }

      const activeIndex = visibleRows.findIndex(
        (row) => row.id === activeRowId,
      );
      const moveSelection = (nextIndex: number) => {
        const next = visibleRows[nextIndex];
        if (!next) return;
        setSelectedRowId(next.id);
      };

      switch (event.key) {
        case "j":
        case "ArrowDown":
          event.preventDefault();
          if (visibleRows.length > 0) {
            moveSelection(Math.min(activeIndex + 1, visibleRows.length - 1));
          }
          break;
        case "k":
        case "ArrowUp":
          event.preventDefault();
          if (visibleRows.length > 0) {
            moveSelection(Math.max(activeIndex - 1, 0));
          }
          break;
        case "h":
        case "ArrowLeft":
          if (selectedRow?.kind === "folder" && !selectedRow.collapsed) {
            event.preventDefault();
            toggleFolder(selectedRow.path);
          }
          break;
        case "l":
        case "ArrowRight":
        case "Enter":
          if (selectedRow?.kind === "folder") {
            event.preventDefault();
            toggleFolder(selectedRow.path);
          }
          break;
        case " ":
        case "s":
          if (selectedRow) {
            event.preventDefault();
            toggleStageForRow(selectedRow);
          }
          break;
        case "u":
          if (selectedRow) {
            event.preventDefault();
            unstageRow(selectedRow);
          }
          break;
        case "x":
          if (
            selectedRow &&
            hasDiscardable(
              selectedRow.kind === "file"
                ? [selectedRow.change]
                : selectedRow.files,
            )
          ) {
            event.preventDefault();
            discardRow(selectedRow);
          }
          break;
        case "b":
          event.preventDefault();
          setBranchMenuOpen((prev) => !prev);
          break;
        case "c":
          event.preventDefault();
          setCommitComposerOpen(true);
          break;
        case "g":
          event.preventDefault();
          void loadStatus(undefined, false, true);
          break;
        case "f":
          event.preventDefault();
          requestAction({ action: "fetch" });
          break;
        case "a":
          event.preventDefault();
          requestAction({ action: "stage_all" });
          break;
        case "p":
          event.preventDefault();
          if (event.shiftKey) {
            requestAction({ action: "push" });
          } else {
            requestAction({ action: "pull" });
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    activeRowId,
    branchMenuOpen,
    confirmation,
    discardRow,
    executeAction,
    handleCommit,
    commitModalOpen,
    loadStatus,
    open,
    requestAction,
    selectedRow,
    toggleFolder,
    toggleStageForRow,
    unstageRow,
    visibleRows,
  ]);

  const renderActionIcons = (row: FlatRow, showSelected = false) => {
    const fileChanges = row.kind === "file" ? [row.change] : row.files;
    const canStage = hasPendingStage(fileChanges);
    const canUnstage = hasStagedOnly(fileChanges);
    const canDiscard = hasDiscardable(fileChanges);
    const conflictPaths = fileChanges
      .filter((change) => change.conflicted)
      .map((change) => change.path);
    const hasConflicts = conflictPaths.length > 0;

    return (
      <div
        className={`ml-2 flex shrink-0 items-center gap-1 transition-opacity ${
          showSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        {hasConflicts && (
          <>
            <button
              onClick={(event) => {
                event.stopPropagation();
                requestAction({ action: "resolve_ours", paths: conflictPaths });
              }}
              className="rounded px-1 py-0.5 text-[9px] text-sky-200 hover:bg-sky-500/10"
              title="Resolve keeping our version"
            >
              ours
            </button>
            <button
              onClick={(event) => {
                event.stopPropagation();
                requestAction({ action: "resolve_theirs", paths: conflictPaths });
              }}
              className="rounded px-1 py-0.5 text-[9px] text-emerald-200 hover:bg-emerald-500/10"
              title="Resolve keeping their version"
            >
              theirs
            </button>
          </>
        )}
        {canStage && (
          <button
            onClick={(event) => {
              event.stopPropagation();
              toggleStageForRow(row);
            }}
            className="rounded p-1 text-sky-200 hover:bg-sky-500/10"
            title="Stage"
          >
            <Plus size={12} />
          </button>
        )}
        {canUnstage && (
          <button
            onClick={(event) => {
              event.stopPropagation();
              unstageRow(row);
            }}
            className="rounded p-1 text-amber-100 hover:bg-amber-500/10"
            title="Unstage"
          >
            <Minus size={12} />
          </button>
        )}
        {canDiscard && (
          <button
            onClick={(event) => {
              event.stopPropagation();
              discardRow(row);
            }}
            className="rounded p-1 text-red-200 hover:bg-red-500/10"
            title="Discard"
          >
            <RotateCcw size={12} />
          </button>
        )}
      </div>
    );
  };

  const renderFileRow = (row: Extract<FlatRow, { kind: "file" }>) => {
    const selected = row.id === activeRowId;
    return (
      <div
        key={row.id}
        onClick={() => {
          setSelectedRowId(row.id);
          if (selectedFilePath === row.change.path && selectedReview) {
            setSelectedReview(null);
            setSelectedFilePath(null);
            setSelectedChange(null);
          } else {
            void fetchDiff(
              row.change.path,
              row.change.staged,
              row.change,
            );
          }
        }}
        className={`group flex w-full items-start gap-1.5 rounded-md px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
          selected
            ? "bg-neutral-800 text-white"
            : "text-neutral-300 hover:bg-neutral-800/70"
        }`}
        style={{ paddingLeft: `${row.depth * 14 + 8}px` }}
        title={
          row.change.originalPath
            ? `${row.change.originalPath} -> ${row.change.path}`
            : row.change.label
        }
      >
        <FileCode2 size={13} className="mt-0.5 shrink-0 text-neutral-500" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <span className="truncate">{row.name}</span>
            <div className="flex items-center gap-2">
              <span
                className={`flex shrink-0 items-center text-[11px] font-semibold ${getStatusClassName(row.change)}`}
              >
                {busyPaths.has(row.change.path) ? (
                  <LoaderCircle size={11} className="animate-spin" />
                ) : (
                  getStatusText(row.change)
                )}
              </span>
              {renderActionIcons(row, selected)}
            </div>
          </div>
          {row.change.originalPath && (
            <p className="truncate text-[10px] text-neutral-500">
              from {row.change.originalPath}
            </p>
          )}
        </div>
      </div>
    );
  };

  const renderFolderRow = (row: Extract<FlatRow, { kind: "folder" }>) => {
    const selected = row.id === activeRowId;
    return (
      <div
        key={row.id}
        onClick={() => setSelectedRowId(row.id)}
        className={`group flex w-full items-center gap-1 rounded-md px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
          selected
            ? "bg-neutral-800 text-white"
            : "text-neutral-300 hover:bg-neutral-800/70"
        }`}
        style={{ paddingLeft: `${row.depth * 14 + 8}px` }}
      >
        <span
          onClick={(event) => {
            event.stopPropagation();
            toggleFolder(row.path);
          }}
          className="inline-flex shrink-0 items-center"
        >
          {row.collapsed ? (
            <ChevronRight size={13} className="text-neutral-500" />
          ) : (
            <ChevronDown size={13} className="text-neutral-500" />
          )}
        </span>
        {row.collapsed ? (
          <Folder size={14} className="shrink-0 text-sky-300" />
        ) : (
          <FolderOpen size={14} className="shrink-0 text-sky-300" />
        )}
        <span className="min-w-0 flex-1 truncate">{row.name}</span>
        {renderActionIcons(row, selected)}
      </div>
    );
  };

  if (!open && !hasRendered) return null;

  return (
    <aside
      aria-hidden={!open}
      style={{ display: open ? undefined : "none" }}
      className={
        embedded
          ? "h-full w-full border-l border-neutral-800 bg-neutral-950 shadow-2xl"
          : "absolute inset-y-0 right-0 z-40 w-full max-w-[56rem] border-l border-neutral-800 bg-neutral-950/95 backdrop-blur-md shadow-2xl"
      }
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <GitBranch size={14} className="shrink-0 text-neutral-300" />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-neutral-100">
                Git
              </p>
              <p className="truncate text-[10px] text-neutral-500">
                {data?.projectName ?? "Active project"}
              </p>
            </div>
          </div>
          {actionBusy && (
            <span className="flex shrink-0 items-center gap-1.5 text-[10px] text-sky-300">
              <LoaderCircle size={12} className="animate-spin" />
              {BUSY_LABELS[busyAction]}
            </span>
          )}
          <button
            onClick={() => void loadStatus(undefined, false, true)}
            title="Refresh git status"
            className="rounded p-1.5 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            onClick={onClose}
            title="Close git sidebar"
            className="rounded p-1.5 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-2.5">
          {loading && !data && (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/80 px-3 py-5 text-center text-xs text-neutral-400">
              Loading git status...
            </div>
          )}

          {!loading && error && (
            <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {feedback && (
            <div
              className={`mb-2 rounded-xl border px-3 py-2 text-xs ${getFeedbackToneClass(feedback.kind)}`}
            >
              {feedback.text}
            </div>
          )}

          {!error && data && (
            <div className="space-y-3">
              <div className="rounded-xl border border-neutral-800 bg-neutral-900/80 p-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <button
                      onClick={() => setBranchMenuOpen((prev) => !prev)}
                      disabled={actionBusy || !data.isRepo}
                      className="flex w-full items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-left text-xs text-neutral-100 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="truncate">
                        {data.detached
                          ? "Detached HEAD"
                          : (data.branch ?? "No branch")}
                      </span>
                      {busyAction === "checkout_branch" ||
                      busyAction === "create_branch" ? (
                        <LoaderCircle
                          size={14}
                          className="shrink-0 animate-spin text-sky-300"
                        />
                      ) : (
                        <ChevronDown
                          size={14}
                          className="shrink-0 text-neutral-500"
                        />
                      )}
                    </button>

                    {branchMenuOpen && data.isRepo && (
                      <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
                        <div className="border-b border-neutral-800 p-2">
                          <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-2">
                            <Search
                              size={12}
                              className="shrink-0 text-neutral-500"
                            />
                            <input
                              ref={branchSearchRef}
                              value={branchSearch}
                              onChange={(event) =>
                                setBranchSearch(event.target.value)
                              }
                              placeholder="Search branches"
                              className="min-w-0 flex-1 bg-transparent text-xs text-neutral-100 outline-none placeholder:text-neutral-600"
                            />
                          </div>
                        </div>
                        <div className="max-h-48 overflow-y-auto p-1">
                          {filteredBranches.map((entry) => (
                            <div
                              key={entry.name}
                              className={`group/branch flex w-full items-center rounded-lg pr-1 ${
                                entry.name === data.branch
                                  ? "bg-neutral-800"
                                  : "hover:bg-neutral-800/60"
                              }`}
                            >
                              <button
                                onClick={() =>
                                  requestAction({
                                    action: "checkout_branch",
                                    branch: entry.name,
                                  })
                                }
                                className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs ${
                                  entry.name === data.branch
                                    ? "text-white"
                                    : "text-neutral-300 hover:text-white"
                                }`}
                              >
                                <span className="truncate">{entry.name}</span>
                                <span className="flex shrink-0 items-center gap-2">
                                  {entry.committedAt != null && (
                                    <span className="text-[10px] text-neutral-500">
                                      {formatBranchDate(entry.committedAt)}
                                    </span>
                                  )}
                                  {entry.name === data.branch && (
                                    <span className="text-[10px] uppercase text-sky-300">
                                      current
                                    </span>
                                  )}
                                </span>
                              </button>
                              {entry.name !== data.branch && (
                                <button
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    requestAction({
                                      action: "merge",
                                      branch: entry.name,
                                    });
                                  }}
                                  disabled={actionBusy}
                                  className="shrink-0 rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-700 hover:text-sky-200 disabled:opacity-30 disabled:cursor-not-allowed"
                                  title={`Merge ${entry.name} into ${data.branch ?? "current"}`}
                                >
                                  <GitMerge size={12} />
                                </button>
                              )}
                            </div>
                          ))}
                          {filteredBranches.length === 0 && (
                            <div className="px-3 py-2.5 text-xs text-neutral-500">
                              No matching branch
                            </div>
                          )}
                        </div>
                        <div className="border-t border-neutral-800 p-2">
                          <div className="flex items-center gap-2">
                            <input
                              value={newBranchName}
                              onChange={(event) =>
                                setNewBranchName(event.target.value)
                              }
                              placeholder="new-branch-name"
                              className="min-w-0 flex-1 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1.5 text-xs text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-700"
                            />
                            <button
                              onClick={handleBranchCreate}
                              disabled={!newBranchName.trim() || actionBusy}
                              className="rounded-lg border border-neutral-700 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              Create
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-neutral-500">
                  {data.upstream && <span>{data.upstream}</span>}
                  {data.ahead > 0 && (
                    <span className="text-sky-200">ahead {data.ahead}</span>
                  )}
                  {data.behind > 0 && (
                    <span className="text-amber-200">behind {data.behind}</span>
                  )}
                  {data.stashCount > 0 && <span>stash {data.stashCount}</span>}
                </div>

                {data.lastCommit && (
                  <div className="mt-2 rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-2 text-[10px] text-neutral-400">
                    <div className="flex items-center gap-2 text-neutral-300">
                      <GitCommitHorizontal size={12} className="shrink-0" />
                      <span className="font-mono text-neutral-500">
                        {data.lastCommit.hash}
                      </span>
                      <span className="truncate">
                        {data.lastCommit.subject}
                      </span>
                    </div>
                    <div className="mt-1 truncate">
                      {data.lastCommit.authorName} ·{" "}
                      {data.lastCommit.relativeDate}
                    </div>
                  </div>
                )}

                {data.remoteUrl && (() => {
                  const gh = parseGitHubUrl(data.remoteUrl);
                  if (!gh) return null;
                  return (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <a
                        href={`https://github.com/${gh.owner}/${gh.repo}/tree/${data.branch}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800"
                        title="Open branch on GitHub"
                      >
                        <GitBranch size={12} />
                        Branch
                      </a>
                      <a
                        href={`https://github.com/${gh.owner}/${gh.repo}/commits/${data.branch}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800"
                        title="Open commit history on GitHub"
                      >
                        <GitCommitHorizontal size={12} />
                        History
                      </a>
                      <a
                        href={`https://github.com/${gh.owner}/${gh.repo}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800"
                        title="Open project on GitHub"
                      >
                        <Folder size={12} />
                        Repo
                      </a>
                      {data.branch && (
                        <a
                          href={`https://github.com/${gh.owner}/${gh.repo}/compare/${encodeURIComponent(data.branch)}?expand=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20"
                          title="Open pull request form for this branch"
                        >
                          <GitPullRequest size={12} />
                          PR
                        </a>
                      )}
                    </div>
                  );
                })()}

                {data.remoteUrl && parseGitHubUrl(data.remoteUrl) && (
                  <div className="mt-2 overflow-hidden rounded-xl border border-sky-500/40 bg-neutral-900/80">
                    <button
                      onClick={() => {
                        const next = !prOpen;
                        setPrOpen(next);
                        if (next) void fetchPullRequests();
                      }}
                      className={`flex w-full items-center justify-between px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] text-neutral-300 hover:bg-neutral-800/40 ${
                        prOpen ? "border-b border-sky-500/20" : ""
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <GitPullRequest size={12} className="text-sky-300" />
                        Pull requests
                      </span>
                      <span className="flex items-center gap-2 normal-case tracking-normal text-[10px] text-neutral-400">
                        {prData?.available ? (
                          <span
                            className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-semibold ${
                              prData.pullRequests.length === 0
                                ? "bg-neutral-700 text-neutral-300"
                                : "bg-sky-500 text-white"
                            }`}
                          >
                            {prData.pullRequests.length}
                          </span>
                        ) : (
                          "check"
                        )}
                        {prOpen ? (
                          <ChevronDown size={12} />
                        ) : (
                          <ChevronRight size={12} />
                        )}
                      </span>
                    </button>
                    {prOpen && (
                      <div className="py-1">
                        {prLoading ? (
                          <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-neutral-500">
                            <LoaderCircle size={12} className="animate-spin" />
                            Checking pull requests…
                          </div>
                        ) : !prData?.available ? (
                          <div className="px-3 py-2.5 text-xs text-neutral-500">
                            {prData?.reason ?? "gh CLI unavailable"}
                          </div>
                        ) : prData.pullRequests.length === 0 ? (
                          <div className="px-3 py-2.5 text-xs text-neutral-500">
                            No open pull requests
                          </div>
                        ) : (
                          prData.pullRequests.map((pr) => (
                            <div
                              key={pr.number}
                              className="flex items-start justify-between gap-2 px-3 py-2"
                            >
                              <a
                                href={pr.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-w-0 flex-1"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-[10px] text-neutral-500">
                                    #{pr.number}
                                  </span>
                                  {pr.isDraft && (
                                    <span className="rounded bg-neutral-800 px-1 text-[9px] text-neutral-400">
                                      draft
                                    </span>
                                  )}
                                  <span className="truncate text-xs text-neutral-100 hover:underline">
                                    {pr.title}
                                  </span>
                                </div>
                                <div className="mt-0.5 truncate text-[10px] text-neutral-500">
                                  {pr.author} · {pr.headRefName} → {pr.baseRefName}
                                  {pr.mergeable === "CONFLICTING" ? " · conflicts" : ""}
                                </div>
                              </a>
                              <button
                                onClick={() => void mergePullRequest(pr.number)}
                                disabled={prBusy !== null}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-500/50 bg-sky-500/20 px-2 py-1 text-[10px] font-medium text-sky-100 hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                                title={`Merge PR #${pr.number}`}
                              >
                                {prBusy === pr.number ? (
                                  <LoaderCircle size={11} className="animate-spin" />
                                ) : (
                                  <GitMerge size={11} />
                                )}
                                Merge
                              </button>
                            </div>
                          ))
                        )}
                        {prData?.available && (
                          <div className="border-t border-neutral-800 px-3 py-1.5">
                            <button
                              onClick={() => void fetchPullRequests()}
                              disabled={prLoading}
                              className="text-[10px] text-neutral-500 hover:text-neutral-300 disabled:opacity-40"
                            >
                              Refresh
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => requestAction({ action: "pull" })}
                    disabled={actionBusy || !data.isRepo}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busyAction === "pull" ? (
                      <LoaderCircle size={12} className="animate-spin" />
                    ) : (
                      <Download size={12} />
                    )}
                    {busyAction === "pull" ? "Pulling…" : "Pull"}
                  </button>
                  <button
                    onClick={() => requestAction({ action: "push" })}
                    disabled={actionBusy || !data.isRepo}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busyAction === "push" ? (
                      <LoaderCircle size={12} className="animate-spin" />
                    ) : (
                      <Upload size={12} />
                    )}
                    {busyAction === "push" ? "Pushing…" : "Push"}
                  </button>
                  <button
                    onClick={() => requestAction({ action: "fetch" })}
                    disabled={actionBusy || !data.isRepo}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busyAction === "fetch" ? (
                      <LoaderCircle size={12} className="animate-spin" />
                    ) : (
                      <RefreshCw size={12} />
                    )}
                    {busyAction === "fetch" ? "Fetching…" : "Fetch"}
                  </button>
                  <button
                    onClick={() => requestAction({ action: "stash" })}
                    disabled={actionBusy || !data.isRepo || data.clean}
                    className="rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busyAction === "stash" ? "Stashing…" : "Stash"}
                  </button>
                  <button
                    onClick={() => requestAction({ action: "stage_all" })}
                    disabled={
                      actionBusy || !data.isRepo || data.changes.length === 0
                    }
                    className="rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busyAction === "stage_all" ? "Staging…" : "Stage all"}
                  </button>
                  <button
                    onClick={() => requestAction({ action: "unstage_all" })}
                    disabled={
                      actionBusy || !data.isRepo || data.stagedCount === 0
                    }
                    className="rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busyAction === "unstage_all" ? "Unstaging…" : "Unstage all"}
                  </button>
                </div>
              </div>

              {!data.available && (
                <div className="flex gap-2 rounded-xl border border-neutral-800 bg-neutral-900/80 px-3 py-2.5 text-xs text-neutral-300">
                  <AlertCircle
                    size={16}
                    className="mt-0.5 shrink-0 text-neutral-500"
                  />
                  <p>{data.reason ?? "Project directory not configured"}</p>
                </div>
              )}

              {data.available && !data.isRepo && (
                <div className="flex gap-2 rounded-xl border border-neutral-800 bg-neutral-900/80 px-3 py-2.5 text-xs text-neutral-300">
                  <AlertCircle
                    size={16}
                    className="mt-0.5 shrink-0 text-neutral-500"
                  />
                  <p>{data.reason ?? "Directory is not a git repository"}</p>
                </div>
              )}

              {data.isRepo && data.clean && (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
                  Working tree clean
                </div>
              )}

              {data.isRepo && data.changes.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/80">
                  <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] text-neutral-500">
                    <span>Changes</span>
                    <span className="flex items-center gap-1">
                      {actionBusy && (
                        <LoaderCircle size={11} className="animate-spin text-sky-300" />
                      )}
                      {data.changes.length}
                    </span>
                  </div>
                  <div className="py-1">
                    {visibleRows.map((row) =>
                      row.kind === "folder"
                        ? renderFolderRow(row)
                        : renderFileRow(row),
                    )}
                  </div>
                </div>
              )}

              {(selectedReview || diffLoading) && (
                <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/80">
                  <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] text-neutral-500">
                    <span className="truncate flex-1 mr-2">
                      {selectedFilePath}
                    </span>
                    <div className="flex items-center gap-1">
                      {selectedChange?.staged &&
                        selectedChange?.unstaged &&
                        selectedFilePath && (
                          <div className="mr-1 inline-flex shrink-0 overflow-hidden rounded border border-neutral-700 text-[9px] normal-case tracking-normal">
                            <button
                              onClick={() => {
                                if (!selectedFileStaged && selectedFilePath) {
                                  void fetchDiff(
                                    selectedFilePath,
                                    true,
                                    selectedChange,
                                  );
                                }
                              }}
                              className={`px-1.5 py-0.5 transition-colors ${
                                selectedFileStaged
                                  ? "bg-neutral-700 text-white"
                                  : "text-neutral-400 hover:text-white"
                              }`}
                            >
                              Staged
                            </button>
                            <button
                              onClick={() => {
                                if (selectedFileStaged && selectedFilePath) {
                                  void fetchDiff(
                                    selectedFilePath,
                                    false,
                                    selectedChange,
                                  );
                                }
                              }}
                              className={`px-1.5 py-0.5 transition-colors ${
                                !selectedFileStaged
                                  ? "bg-neutral-700 text-white"
                                  : "text-neutral-400 hover:text-white"
                              }`}
                            >
                              Unstaged
                            </button>
                          </div>
                        )}
                      {selectedReview?.untracked && (
                        <span className="mr-1 shrink-0 rounded border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[9px] normal-case tracking-normal text-amber-200">
                          Untracked
                        </span>
                      )}
                      {onOpenFile && selectedFilePath && (
                        <button
                          onClick={() => onOpenFile(selectedFilePath)}
                          className="rounded p-1 hover:bg-neutral-800 text-neutral-500 hover:text-neutral-300"
                          title="Open in editor with diff"
                        >
                          <FileCode2 size={12} />
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setSelectedReview(null);
                          setSelectedFilePath(null);
                          setSelectedChange(null);
                        }}
                        className="rounded p-1 hover:bg-neutral-800"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-[300px] overflow-auto p-2">
                    {diffLoading ? (
                      <div className="flex items-center justify-center py-4 text-neutral-500">
                        <LoaderCircle size={14} className="animate-spin mr-2" />
                        <span className="text-xs">Loading diff...</span>
                      </div>
                    ) : selectedReview?.error ? (
                      <div className="py-4 text-center text-[11px] text-rose-300">
                        {selectedReview.error}
                      </div>
                    ) : selectedReview ? (
                      <HunkDiffView
                        key={`${selectedReview.path}:${selectedReview.staged ? "staged" : "unstaged"}`}
                        file={selectedReview.file}
                        rawDiff={selectedReview.diff}
                        staged={selectedReview.staged}
                        untracked={selectedReview.untracked}
                        onRevertHunks={revertHunks}
                      />
                    ) : null}
                  </div>
                </div>
              )}
              <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/80">
                <button
                  onClick={() => setHistoryOpen((prev) => !prev)}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] text-neutral-500 hover:bg-neutral-800/40 ${
                    historyOpen ? "border-b border-neutral-800" : ""
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <GitCommitHorizontal size={12} />
                    Commit history
                  </span>
                  <span className="flex items-center gap-2 normal-case tracking-normal text-[10px] text-neutral-500">
                    {data.recentCommits.length} commits
                    {historyOpen ? (
                      <ChevronDown size={12} />
                    ) : (
                      <ChevronRight size={12} />
                    )}
                  </span>
                </button>
                {historyOpen && (
                  <div className="max-h-48 overflow-y-auto py-1">
                    {data.recentCommits.length === 0 && (
                      <div className="px-3 py-2.5 text-xs text-neutral-500">
                        No commit history
                      </div>
                    )}
                    {data.recentCommits.map((commit) => (
                      <button
                        key={`${commit.hash}-${commit.subject}`}
                        onClick={() => {
                          setCommitModalOpen(true);
                          void fetchCommitDetails(commit.hash);
                        }}
                        className="block w-full px-3 py-1.5 text-left text-xs text-neutral-300 transition-colors hover:bg-neutral-800/60"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-neutral-500">
                            {commit.hash}
                          </span>
                          <span className="truncate text-neutral-100">
                            {commit.subject}
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] text-neutral-500">
                          {commit.authorName} · {commit.relativeDate}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/80">
                <button
                  onClick={() => setStashOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between border-b border-neutral-800 px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] text-neutral-500"
                >
                  <span>Stash list</span>
                  {stashOpen ? (
                    <ChevronDown size={12} />
                  ) : (
                    <ChevronRight size={12} />
                  )}
                </button>
                {stashOpen && (
                  <div className="max-h-40 overflow-y-auto py-1">
                    {data.stashes.length === 0 && (
                      <div className="px-3 py-2.5 text-xs text-neutral-500">
                        No stashes
                      </div>
                    )}
                    {data.stashes.map((stash) => (
                      <div
                        key={`${stash.selector}-${stash.subject}`}
                        className="px-3 py-1.5 text-xs text-neutral-300"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-[10px] text-neutral-500">
                              {stash.selector}
                            </div>
                            <div className="mt-1 truncate text-neutral-100">
                              {stash.subject}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              onClick={() =>
                                requestAction({
                                  action: "stash_apply",
                                  branch: stash.selector,
                                })
                              }
                              disabled={actionBusy}
                              className="rounded px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-500/10 disabled:opacity-40"
                              title="Apply (keep in list)"
                            >
                              apply
                            </button>
                            <button
                              onClick={() =>
                                requestAction({
                                  action: "stash_pop",
                                  branch: stash.selector,
                                })
                              }
                              disabled={actionBusy}
                              className="rounded px-1.5 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-40"
                              title="Pop (apply and remove)"
                            >
                              pop
                            </button>
                            <button
                              onClick={() =>
                                requestAction({
                                  action: "stash_drop",
                                  branch: stash.selector,
                                })
                              }
                              disabled={actionBusy}
                              className="rounded px-1.5 py-0.5 text-[10px] text-red-200 hover:bg-red-500/10 disabled:opacity-40"
                              title="Drop stash"
                            >
                              drop
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-neutral-800 bg-neutral-950/95 p-3">
          {!commitComposerOpen ? (
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] text-neutral-500">
                {data?.branch ? `On ${data.branch}` : "No branch selected"}
              </div>
              <button
                onClick={() => setCommitComposerOpen(true)}
                disabled={!data?.isRepo}
                className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-100 px-2.5 py-1.5 text-[11px] font-medium text-neutral-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus size={11} />
                Commit
              </button>
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[11px] font-medium text-neutral-200">
                  Commit
                </p>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[10px] text-neutral-500">
                    <input
                      type="checkbox"
                      checked={stageAllBeforeCommit}
                      onChange={(event) =>
                        setStageAllBeforeCommit(event.target.checked)
                      }
                      className="h-3 w-3 rounded border-neutral-700 bg-neutral-900"
                    />
                    Stage all first
                  </label>
                  <button
                    onClick={() => {
                      setCommitComposerOpen(false);
                      setCommitMessage("");
                    }}
                    className="rounded px-1.5 py-1 text-[10px] text-neutral-500 hover:bg-neutral-800 hover:text-white"
                  >
                    Close
                  </button>
                </div>
              </div>
              <textarea
                ref={commitTextareaRef}
                value={commitMessage}
                onChange={(event) => setCommitMessage(event.target.value)}
                placeholder="Write commit message..."
                rows={3}
                className="w-full resize-none rounded-xl border border-neutral-800 bg-neutral-900 px-2.5 py-2 text-xs text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-700"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="text-[10px] text-neutral-500">
                  {data?.branch ? `On ${data.branch}` : "No branch selected"}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void handleGenerateCommitMessage()}
                    disabled={commitGenerating || actionBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-800 px-2 py-1.5 text-[11px] font-medium text-neutral-300 hover:bg-neutral-700 hover:text-white disabled:opacity-50"
                    title="Generate commit message with AI"
                  >
                    {commitGenerating ? (
                      <LoaderCircle size={11} className="animate-spin" />
                    ) : (
                      <Sparkles size={11} />
                    )}
                    AI
                  </button>
                  <button
                    onClick={() => void handleCommit()}
                    disabled={
                      actionBusy || !commitMessage.trim() || !data?.isRepo
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-100 px-2.5 py-1.5 text-[11px] font-medium text-neutral-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {actionBusy ? (
                      <LoaderCircle size={11} className="animate-spin" />
                    ) : (
                      <Plus size={11} />
                    )}
                    Commit
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {commitModalOpen && selectedCommitHash && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Commit details"
            data-commit-details-modal="true"
            onClick={() => setCommitModalOpen(false)}
            className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm md:p-6"
          >
            <div
              onClick={(event) => event.stopPropagation()}
              className="flex h-full max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 border-b border-neutral-800 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <GitCommitHorizontal
                    size={16}
                    className="shrink-0 text-neutral-300"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-100">
                      Commit details
                    </p>
                    <p className="truncate font-mono text-[11px] text-neutral-500">
                      {selectedCommitHash.slice(0, 8)}
                      {commitDetails ? ` · ${commitDetails.subject}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    onClick={() => {
                      setCommitModalOpen(false);
                      requestAction({
                        action: "cherry_pick",
                        hash: selectedCommitHash,
                      });
                    }}
                    disabled={actionBusy}
                    className="rounded-lg border border-neutral-700 px-2 py-1 text-[10px] text-neutral-300 hover:bg-neutral-800 hover:text-white disabled:opacity-40"
                    title="Cherry-pick this commit onto the current branch"
                  >
                    Cherry-pick
                  </button>
                  <button
                    onClick={() => {
                      setCommitModalOpen(false);
                      requestAction({ action: "revert", hash: selectedCommitHash });
                    }}
                    disabled={actionBusy}
                    className="rounded-lg border border-neutral-700 px-2 py-1 text-[10px] text-neutral-300 hover:bg-neutral-800 hover:text-white disabled:opacity-40"
                    title="Create a commit that undoes this commit"
                  >
                    Revert
                  </button>
                  <button
                    onClick={() => setCommitModalOpen(false)}
                    className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-800 hover:text-white"
                    title="Close commit details"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col">
                {commitDetailsLoading && !commitDetails ? (
                  <div className="flex flex-1 items-center justify-center text-neutral-500">
                    <LoaderCircle size={16} className="mr-2 animate-spin" />
                    <span className="text-xs">Loading commit...</span>
                  </div>
                ) : !commitDetails ? (
                  <div className="flex flex-1 items-center justify-center px-6 text-center text-xs text-rose-300">
                    {commitDiff ?? "Failed to load commit details"}
                  </div>
                ) : (
                  <>
                    <div className="border-b border-neutral-800 px-4 py-3">
                      <p className="truncate text-sm font-medium text-neutral-100">
                        {commitDetails.subject}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-neutral-500">
                        <span className="font-mono text-neutral-400">
                          {commitDetails.hash.slice(0, 8)}
                        </span>
                        <span>
                          {commitDetails.authorName} ·{" "}
                          {commitDetails.relativeDate}
                        </span>
                      </div>
                      {commitDetails.body.trim() && (
                        <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-[11px] text-neutral-400">
                          {commitDetails.body}
                        </p>
                      )}
                    </div>

                    <div className="flex gap-1 overflow-x-auto border-b border-neutral-800 bg-neutral-900/40 px-2 py-2">
                      {commitDetails.files.map((file, idx) => {
                        const isSelected = commitFilePath === file.path;
                        return (
                          <button
                            key={`${idx}-${file.path}`}
                            onClick={() => {
                              if (isSelected) {
                                setCommitFilePath(null);
                                setCommitFileDiff(null);
                                return;
                              }

                              setCommitFilePath(file.path);
                              setCommitFileDiff(null);
                              setCommitFileDiffLoading(true);
                              fetch(
                                `/api/projects/${projectId}/git/diff?${new URLSearchParams(
                                  {
                                    file: file.path,
                                    hash: commitDetails.hash,
                                    staged: "false",
                                    ...(directory ? { directory } : {}),
                                    ...(connectionId
                                      ? {
                                          connectionId: String(connectionId),
                                        }
                                      : {}),
                                  },
                                )}`,
                              )
                                .then((response) => response.json())
                                .then((body) =>
                                  setCommitFileDiff(body.diff || "No changes"),
                                )
                                .catch(() =>
                                  setCommitFileDiff("Failed to load diff"),
                                )
                                .finally(() =>
                                  setCommitFileDiffLoading(false),
                                );
                            }}
                            className={`inline-flex max-w-[18rem] shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] transition-colors ${
                              isSelected
                                ? "border-neutral-600 bg-neutral-800 text-white"
                                : "border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700 hover:text-white"
                            }`}
                            title={
                              file.originalPath
                                ? `${file.originalPath} → ${file.path}`
                                : file.path
                            }
                          >
                            <span
                              className={`shrink-0 font-medium ${
                                file.status === "added"
                                  ? "text-emerald-300"
                                  : file.status === "deleted"
                                    ? "text-rose-300"
                                    : file.status === "renamed"
                                      ? "text-sky-300"
                                      : "text-amber-300"
                              }`}
                            >
                              {file.status === "added"
                                ? "A"
                                : file.status === "deleted"
                                  ? "D"
                                  : file.status === "renamed"
                                    ? "R"
                                    : "M"}
                            </span>
                            <span className="truncate font-mono">
                              {file.path}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="min-h-0 flex-1 overflow-auto p-3">
                      {commitFileDiffLoading ? (
                        <div className="flex items-center justify-center py-8 text-neutral-500">
                          <LoaderCircle
                            size={14}
                            className="mr-2 animate-spin"
                          />
                          <span className="text-xs">Loading diff...</span>
                        </div>
                      ) : (
                        <DiffPre
                          diff={
                            commitFilePath
                              ? (commitFileDiff ?? "")
                              : commitDetails.diff
                          }
                        />
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {confirmation && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-neutral-800 bg-neutral-900 p-4 shadow-2xl">
              <h3 className="text-sm font-semibold text-white">
                {confirmation.title}
              </h3>
              <p className="mt-2 text-xs text-neutral-400">
                {confirmation.message}
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  onClick={() => setConfirmation(null)}
                  className="rounded-lg px-3 py-1.5 text-xs text-neutral-400 hover:bg-neutral-800 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    const next = confirmation;
                    setConfirmation(null);
                    void executeAction({
                      action: next.action,
                      branch: next.branch,
                      paths: next.paths,
                      message: next.messageText,
                      hash: next.hash,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs text-white hover:bg-red-500"
                >
                  <Trash2 size={14} />
                  {confirmation.confirmLabel ?? "Continue"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
