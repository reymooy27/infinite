// @ts-nocheck
import { useEffect, useRef, useState, useCallback, useSyncExternalStore } from "react";
import { Boxes, Activity } from "lucide-react";
import ProjectIcon from "@/components/ProjectIcon";
import { api, API_BASE } from "@/lib/api";
import { normalizeRouterUsageBaseUrl } from "@/lib/routerUsage";
import {
  subscribeBusySince,
  getBusySince,
  markBusySince,
  clearBusySince,
} from "@/lib/busySince";
import { HARNESS_LABELS, HARNESS_PROTOCOLS, type AgentThread } from "@infinite/shared";
import { useProjectStore } from "@/stores/useProjectStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { useActivityStore, anyTerminalBusy } from "@/stores/useActivityStore";
import { useDockerStore } from "@/stores/useDockerStore";
import { useSysMonStore } from "@/stores/useSysMonStore";
import { useSSHStore } from "@/stores/useSSHStore";
import { getPref, setPref } from "@/lib/prefs";
import { orderProjectsForSidebar, pickProjectSessions } from "@/lib/sidebarProjects";
import type { Project } from "@/types";

interface ProjectSwitcherProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenSection: (section: string) => void;
  embedded?: boolean;
}

const SIDEBAR_SECTIONS = [
  { id: "projects", label: "Projects", icon: "projects" },
  { id: "settings", label: "Settings", icon: "settings" },
] as const;

const OC_POLL_MS = 5000;
const SIDEBAR_MODE_KEY = "sidebar-mode";

type SidebarMode = "sessions" | "projects";

interface SessionEntry {
  project: Project;
  thread: AgentThread;
  machine: string;
}

const threadCache = new Map<string, AgentThread[]>();

function cachedThreads(): Record<string, AgentThread[]> {
  return Object.fromEntries(threadCache);
}

type ProjectSwitcherUsageStats = {
  totalPromptTokens?: number;
  recentRequests?: Array<{
    timestamp: string;
    model: string;
    provider?: string;
    promptTokens: number;
    completionTokens: number;
  }>;
};

function formatCompact(value: number | undefined) {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value ?? 0);
}

function formatDate(value: string | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const now = Date.now();
  const diffMs = Math.max(0, now - date.getTime());
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay < 30) return `${diffDay}d ago`;
  return date.toLocaleString("en-US", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatSessionTime(updated: number | undefined) {
  if (!updated) return "";
  return formatDate(new Date(updated).toISOString());
}

function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

function Spinner({ className = "text-blue-400" }: { className?: string }) {
  return (
    <svg
      className={`animate-spin ${className}`}
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      aria-label="working"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="3"
        opacity="0.25"
      />
      <path
        d="M21 12a9 9 0 00-9-9"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function ProjectSwitcher({
  isOpen,
  onOpenChange,
  onOpenSection,
  embedded = false,
}: ProjectSwitcherProps) {
  const projects = useProjectStore((s) => s.projects);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const activeSession = useProjectStore((s) => s.activeSession);
  const connections = useSSHStore((s) => s.connections);
  const fetchConnections = useSSHStore((s) => s.fetchConnections);
  const routerUsageBaseUrl = useSettingsStore((s) => s.routerUsageBaseUrl);
  const terminals = useActivityStore((s) => s.terminals);
  const activeProjectName =
    projects.find((p) => p.id === activeProjectId)?.name ?? null;
  const [switching, setSwitching] = useState<string | null>(null);
  const [usageStats, setUsageStats] =
    useState<ProjectSwitcherUsageStats | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState("");
  const [threadsByProject, setThreadsByProject] =
    useState<Record<string, AgentThread[]>>(cachedThreads);
  const [taskNames, setTaskNames] = useState<Record<string, string>>({});
  const [ocBusy, setOcBusy] = useState<Record<string, Record<string, boolean>>>({});
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(20);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [mode, setMode] = useState<SidebarMode>(() =>
    getPref<unknown>(SIDEBAR_MODE_KEY, "sessions") === "projects"
      ? "projects"
      : "sessions",
  );
  const [now, setNow] = useState(() => Date.now());
  const busySince = useSyncExternalStore(
    subscribeBusySince,
    getBusySince,
    getBusySince,
  );
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(e.target as Node)
      ) {
        onOpenChange(false);
      }
    };
    document.addEventListener("mousedown", handler, true);
    return () => document.removeEventListener("mousedown", handler, true);
  }, [isOpen, onOpenChange]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onOpenChange(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [isOpen, onOpenChange]);

  useEffect(() => {
    if (isOpen) {
      const isMobile = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
      if (!isMobile) {
        requestAnimationFrame(() => {
          searchRef.current?.focus();
        });
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && connections.length === 0) fetchConnections();
  }, [isOpen, connections.length, fetchConnections]);

  useEffect(() => {
    if (!isOpen) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen]);

  const loadUsage = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (!silent) {
        setUsageLoading(true);
      }
      setUsageError("");

      try {
        const query = new URLSearchParams({
          period: "today",
          baseUrl: normalizeRouterUsageBaseUrl(routerUsageBaseUrl),
        });
        const body = await api.get<Record<string, unknown>>(
          `/api/router-usage/stats?${query.toString()}`,
        );

        setUsageStats(body);
      } catch (err) {
        if (signal?.aborted) return;
        setUsageError(
          err instanceof Error ? err.message : "Failed to load usage",
        );
      } finally {
        if (!signal?.aborted && !silent) {
          setUsageLoading(false);
        }
      }
    },
    [routerUsageBaseUrl],
  );

  useEffect(() => {
    if (!isOpen) return;

    const controller = new AbortController();
    const initialLoadId = window.setTimeout(() => {
      void loadUsage(controller.signal);
    }, 0);

    const intervalId = window.setInterval(() => {
      void loadUsage(controller.signal, true);
    }, 5000);

    return () => {
      controller.abort();
      window.clearTimeout(initialLoadId);
      window.clearInterval(intervalId);
    };
  }, [isOpen, loadUsage]);

  useEffect(() => {
    if (!isOpen) setVisibleCount(20);
  }, [isOpen]);

  // Poll threads (all harnesses) per project while the panel is open, plus
  // opencode session status so running opencode threads show elapsed time.
  const searchActive = search.trim().length > 0;

  useEffect(() => {
    if (!isOpen || projects.length === 0) return;

    const controller = new AbortController();
    const threadLimit = searchActive || mode === "projects" ? 200 : visibleCount;
    const fetchJson = async (path: string) => {
      const res = await fetch(`${API_BASE}${path}`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    };

    const poll = async () => {
      const nextBusy: Record<string, Record<string, boolean>> = {};
      const nextThreads: Record<string, AgentThread[]> = {};
      await Promise.all(
        projects.map(async (project) => {
          const pid = encodeURIComponent(project.id);
          try {
            const threads = await fetchJson(
              `/api/projects/${pid}/threads?limit=${threadLimit}&includeTasks=1`,
            );
            if (Array.isArray(threads)) nextThreads[project.id] = threads;
          } catch {
          }
          try {
            const st = await fetchJson(`/api/harness/opencode/${pid}/status`);
            if (!st?.running) return;
            const status = await fetchJson(
              `/api/harness/opencode/${pid}/proxy/session/status`,
            );
            const busy: Record<string, boolean> = {};
            for (const [sid, entry] of Object.entries(status ?? {})) {
              const type = (entry as { type?: string })?.type;
              if (type && type !== "idle") busy[sid] = true;
            }
            nextBusy[project.id] = busy;
            const list = nextThreads[project.id] ?? [];
            for (const t of list) {
              if (HARNESS_PROTOCOLS[t.harnessId] !== "proxy" || !t.providerSessionId) continue;
              if (busy[t.providerSessionId]) markBusySince(t.providerSessionId);
              else clearBusySince(t.providerSessionId);
            }
          } catch {
          }
        }),
      );
      if (!controller.signal.aborted) {
        setOcBusy(nextBusy);
        for (const project of projects) {
          const fresh = nextThreads[project.id];
          if (fresh) threadCache.set(project.id, fresh);
        }
        setThreadsByProject((prev) => {
          const next = { ...prev };
          for (const project of projects) {
            const fresh = nextThreads[project.id];
            if (fresh) next[project.id] = fresh;
          }
          return next;
        });
      }
    };

    void poll();
    const intervalId = window.setInterval(() => void poll(), OC_POLL_MS);
    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [isOpen, projects, visibleCount, searchActive, mode]);

  useEffect(() => {
    if (!isOpen || projects.length === 0) return;
    let cancelled = false;
    void Promise.all(
      projects.map(async (project) => {
        try {
          const tasks = await api.get<Array<{ id: string; name: string }>>(
            `/api/projects/${encodeURIComponent(project.id)}/tasks`,
          );
          if (cancelled || !Array.isArray(tasks)) return [];
          return tasks.map((t) => [t.id, t.name] as const);
        } catch {
          return [];
        }
      }),
    ).then((lists) => {
      if (cancelled) return;
      setTaskNames(Object.fromEntries(lists.flat()));
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, projects]);

  const recentRequests = (usageStats?.recentRequests ?? []).slice(0, 3);
  const terminalBusy = anyTerminalBusy(terminals);

  const machineName = (connectionId: number | null | undefined) => {
    if (connectionId == null) return "No machine";
    const conn = connections.find((c) => c.id === connectionId);
    return conn ? conn.name : `Connection #${connectionId}`;
  };

  const isActiveEntry = (entry: SessionEntry) =>
    !!activeSession &&
    activeSession.projectId === entry.project.id &&
    (activeSession.sessionId === entry.thread.id ||
      (HARNESS_PROTOCOLS[entry.thread.harnessId] === "proxy" &&
        entry.thread.providerSessionId === activeSession.sessionId));
  const threadBusy = (projectId: string, thread: AgentThread) =>
    thread.status === "running" ||
    (HARNESS_PROTOCOLS[thread.harnessId] === "proxy" &&
      !!thread.providerSessionId &&
      !!ocBusy[projectId]?.[thread.providerSessionId]);
  const sessionEntries: SessionEntry[] = [];
  for (const project of projects) {
    const threads = threadsByProject[project.id];
    if (!threads) continue;
    for (const thread of threads) {
      sessionEntries.push({
        project,
        thread,
        machine: machineName(project.connectionId),
      });
    }
  }
  sessionEntries.sort((a, b) => {
    const aActive = isActiveEntry(a);
    const bActive = isActiveEntry(b);
    if (aActive !== bActive) return aActive ? -1 : 1;
    const aBusy = threadBusy(a.project.id, a.thread);
    const bBusy = threadBusy(b.project.id, b.thread);
    if (aBusy !== bBusy) return aBusy ? -1 : 1;
    return Date.parse(b.thread.updatedAt) - Date.parse(a.thread.updatedAt);
  });
  const sessionsReady = projects.every(
    (project) => threadsByProject[project.id] !== undefined,
  );
  const normalizedSearch = search.trim().toLowerCase();
  const filteredEntries = normalizedSearch
    ? sessionEntries.filter(({ project, thread, machine }) =>
        `${thread.title} ${HARNESS_LABELS[thread.harnessId]} ${project.name} ${machine}`
          .toLowerCase()
          .includes(normalizedSearch),
      )
    : sessionEntries;
  const visibleEntries = normalizedSearch
    ? filteredEntries
    : filteredEntries.slice(0, visibleCount);
  const hasMore = !normalizedSearch && filteredEntries.length >= visibleCount;

  const orderedProjects = orderProjectsForSidebar(projects, activeProjectId);
  const projectGroups = orderedProjects.map((project) => {
    const threads = threadsByProject[project.id];
    const shownThreads = pickProjectSessions(threads, (thread) =>
      threadBusy(project.id, thread),
    );
    return { project, threads, shownThreads };
  });
  const filteredProjectGroups = normalizedSearch
    ? projectGroups.flatMap((group) => {
        const { project } = group;
        const projectText =
          `${project.name} ${project.directory ?? ""} ${machineName(project.connectionId)}`.toLowerCase();
        if (projectText.includes(normalizedSearch)) return [group];
        const matched = (group.threads ?? [])
          .filter((thread) =>
            `${thread.title ?? ""} ${HARNESS_LABELS[thread.harnessId]}`
              .toLowerCase()
              .includes(normalizedSearch),
          )
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
        return matched.length > 0 ? [{ ...group, shownThreads: matched }] : [];
      })
    : projectGroups;
  const navCount =
    mode === "sessions" ? filteredEntries.length : filteredProjectGroups.length;

  const handleOpenSession = useCallback(
    async (entry: SessionEntry) => {
      if (switching) return;
      setSwitching(entry.project.id);
      const store = useProjectStore.getState();
      if (store.activeProjectId !== entry.project.id) {
        await store.switchProject(entry.project.id);
      }
      // A task thread opens its worktree scope so the agent panel lands on the
      // same directory the session was created in.
      const taskId = entry.thread.taskId ?? null;
      if (useProjectStore.getState().activeTaskId !== taskId) {
        await useProjectStore.getState().switchTask(taskId);
      }
      useProjectStore.setState({ pendingOpenThread: { projectId: entry.project.id, threadId: entry.thread.id } });
      setSwitching(null);
      onOpenChange(false);
    },
    [onOpenChange, switching],
  );

  const handleOpenProject = useCallback(
    async (project: Project) => {
      if (switching) return;
      if (project.id === useProjectStore.getState().activeProjectId) {
        onOpenChange(false);
        return;
      }
      setSwitching(project.id);
      try {
        await useProjectStore.getState().switchProject(project.id);
      } finally {
        setSwitching(null);
        onOpenChange(false);
      }
    },
    [onOpenChange, switching],
  );

  const handleOpenSection = useCallback(
    (section: string) => {
      onOpenChange(false);
      onOpenSection(section);
    },
    [onOpenChange, onOpenSection],
  );

  const changeMode = useCallback((next: SidebarMode) => {
    setMode(next);
    setPref(SIDEBAR_MODE_KEY, next);
    setFocusedIdx(0);
  }, []);

  useEffect(() => {
    setFocusedIdx(0);
  }, [search]);

  const handleDropdownKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const sessionItems = visibleEntries;
      const projectItems = filteredProjectGroups;
      const rowCount =
        mode === "sessions" ? sessionItems.length : projectItems.length;
      const totalItems = rowCount + SIDEBAR_SECTIONS.length + 1;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setFocusedIdx((prev) => Math.min(prev + 1, totalItems - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setFocusedIdx((prev) => Math.max(prev - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const sectionIdx = rowCount;
        const usageIdx = rowCount + SIDEBAR_SECTIONS.length;
        if (focusedIdx < rowCount) {
          if (mode === "sessions") handleOpenSession(sessionItems[focusedIdx]);
          else handleOpenProject(projectItems[focusedIdx].project);
        } else if (focusedIdx < usageIdx) {
          handleOpenSection(SIDEBAR_SECTIONS[focusedIdx - sectionIdx].id);
        } else {
          handleOpenSection("usage");
        }
      }
    },
    [
      focusedIdx,
      handleOpenProject,
      handleOpenSession,
      handleOpenSection,
      filteredProjectGroups,
      mode,
      visibleEntries,
    ],
  );

  const handleButtonClick = () => {
    setFocusedIdx(0);
    setSearch("");
    onOpenChange(!isOpen);
  };

  const itemClassName = (index: number, base = "") =>
    `${base} ${focusedIdx === index ? "bg-neutral-800 text-neutral-100" : ""}`;

  const renderSessionCard = (entry: SessionEntry, index: number) => {
    const { project, thread, machine } = entry;
    const running = threadBusy(project.id, thread);
    const busyKey =
      HARNESS_PROTOCOLS[thread.harnessId] === "proxy" && thread.providerSessionId
        ? thread.providerSessionId
        : thread.id;
    const since =
      busySince[busyKey] ??
      (running ? Date.parse(thread.updatedAt) : undefined);
    const selected = isActiveEntry(entry);
    return (
      <div key={`${project.id}:${thread.id}`} className="px-2 pb-1.5">
        <button
          role="option"
          aria-selected={selected}
          onClick={() => void handleOpenSession(entry)}
          className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
            selected
              ? "border-blue-600 bg-blue-950/30"
              : focusedIdx === index
                ? "border-neutral-600 bg-neutral-800"
                : "border-neutral-800 hover:bg-neutral-800"
          } ${switching === project.id ? "opacity-50" : ""}`}
        >
          <ProjectIcon
            projectId={project.id}
            name={project.name}
            className={`h-7 w-7 shrink-0 rounded-md object-cover ${selected ? "ring-1 ring-blue-500" : ""}`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              {running && <Spinner />}
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-neutral-100">
                {thread.title || "Untitled"}
              </span>
              <span className="shrink-0 text-[10px] text-neutral-600 whitespace-nowrap">
                {running
                  ? formatElapsed(now - (since ?? now))
                  : formatSessionTime(Date.parse(thread.updatedAt))}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-[10px] text-neutral-500">
              <span className="shrink-0 rounded bg-neutral-800 px-1 py-px uppercase tracking-wide text-neutral-400">
                {HARNESS_LABELS[thread.harnessId]}
              </span>
              <span className="min-w-0 truncate">{project.name}</span>
              {thread.taskId && taskNames[thread.taskId] && (
                <>
                  <span className="shrink-0 text-neutral-700">·</span>
                  <span className="min-w-0 truncate text-indigo-300">{taskNames[thread.taskId]}</span>
                </>
              )}
              <span className="shrink-0 text-neutral-700">·</span>
              <span className="min-w-0 truncate">{machine}</span>
            </div>
          </div>
        </button>
      </div>
    );
  };

  const renderProjectCard = (
    group: (typeof filteredProjectGroups)[number],
    index: number,
  ) => {
    const { project, threads, shownThreads } = group;
    const loading = threads === undefined;
    const selected = project.id === activeProjectId;
    const projectBusy = Object.keys(ocBusy[project.id] ?? {}).length > 0;
    const machine = machineName(project.connectionId);
    return (
      <div key={project.id} className="px-2 pb-1.5">
        <div
          role="option"
          aria-selected={selected || focusedIdx === index}
          onClick={() => void handleOpenProject(project)}
          className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
            selected
              ? "border-blue-600 bg-blue-950/30"
              : focusedIdx === index
                ? "border-neutral-600 bg-neutral-800"
                : "border-neutral-800 hover:bg-neutral-800"
          } ${switching === project.id ? "opacity-50" : ""}`}
        >
          <div className="flex items-center gap-2">
            <ProjectIcon
              projectId={project.id}
              name={project.name}
              className={`h-6 w-6 shrink-0 rounded-md object-cover ${selected ? "ring-1 ring-blue-500" : ""}`}
            />
            <div className="min-w-0 flex-1">
              <div
                className={`truncate text-[12px] ${selected ? "font-medium text-neutral-100" : "text-neutral-100"}`}
              >
                {switching === project.id ? "Switching…" : project.name}
              </div>
              {project.directory && (
                <div className="truncate font-mono text-[10px] text-neutral-500">
                  {project.directory}
                </div>
              )}
            </div>
            {projectBusy && <Spinner />}
            {selected && (
              <span className="shrink-0 text-[10px] text-blue-400">active</span>
            )}
          </div>

          {loading ? (
            <div className="mt-1.5 ml-8 flex items-center gap-1.5 text-[11px] text-neutral-500">
              <Spinner className="text-neutral-500" /> Sessions…
            </div>
          ) : shownThreads.length > 0 ? (
            <div className="mt-1.5 ml-8 flex flex-col gap-1">
              {shownThreads.map((thread) => {
                const running = threadBusy(project.id, thread);
                const busyKey =
                  HARNESS_PROTOCOLS[thread.harnessId] === "proxy" &&
                  thread.providerSessionId
                    ? thread.providerSessionId
                    : thread.id;
                const since =
                  busySince[busyKey] ??
                  (running ? Date.parse(thread.updatedAt) : undefined);
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleOpenSession({ project, thread, machine });
                    }}
                    className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors hover:bg-neutral-800/60 cursor-pointer"
                    title={thread.title}
                  >
                    {running ? (
                      <Spinner />
                    ) : (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-700" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-[11px] text-neutral-300">
                      {thread.title || "Untitled"}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-[10px] text-neutral-600">
                      {running
                        ? formatElapsed(now - (since ?? now))
                        : formatSessionTime(Date.parse(thread.updatedAt))}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className={embedded ? "relative" : ""}>
      <button
        ref={buttonRef}
        onClick={handleButtonClick}
        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition-colors cursor-pointer ${
          embedded ? "" : "fixed top-4 left-4 z-[10000] shadow-2xl backdrop-blur-md"
        } ${
          isOpen
            ? "border-blue-500 bg-blue-600 text-white"
            : embedded
              ? "border-neutral-700 bg-neutral-800 text-neutral-200 hover:bg-neutral-700 hover:text-white"
              : "border-neutral-700 bg-neutral-900/90 text-neutral-300 hover:bg-neutral-800"
        }`}
        title={isOpen ? "Close menu" : "Switch project"}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 6h16" />
          <path d="M4 12h16" />
          <path d="M4 18h16" />
        </svg>
        <span className="max-w-24 truncate text-[11px] font-medium">
          {activeProjectName ?? "Menu"}
        </span>
        {(terminalBusy || Object.keys(ocBusy[activeProjectId ?? ""] ?? {}).length > 0) && (
          <Spinner className="text-amber-300" />
        )}
      </button>

      {isOpen && (
        <div
          ref={dropdownRef}
          role="listbox"
          tabIndex={-1}
          onKeyDown={handleDropdownKeyDown}
          className="fixed top-0 left-0 bottom-0 z-[10002] w-72 max-w-[85vw] bg-neutral-900 border-r border-neutral-700 shadow-2xl flex flex-col outline-none animate-[fadeSlideIn_0.12s_ease-out]"
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-neutral-800 shrink-0">
            <div
              role="tablist"
              aria-label="Sidebar view"
              className="flex items-center gap-0.5 rounded-md border border-neutral-800 bg-neutral-950 p-0.5"
            >
              {(["sessions", "projects"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab}
                  onClick={() => changeMode(tab)}
                  className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    mode === tab
                      ? "bg-neutral-800 text-neutral-100"
                      : "text-neutral-500 hover:text-neutral-300"
                  }`}
                >
                  {tab === "sessions" ? "Sessions" : "Projects"}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {terminalBusy && (
                <span className="flex items-center gap-1 text-[10px] text-amber-300">
                  <Spinner className="text-amber-300" /> terminal
                </span>
              )}
              <button
                onClick={() => onOpenChange(false)}
                className="flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 transition-colors cursor-pointer hover:bg-neutral-800 hover:text-neutral-200"
                title="Close"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <div className="shrink-0 border-b border-neutral-800 px-2 py-1.5">
            <div className="relative">
              <svg
                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
              <input
                ref={searchRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  mode === "projects"
                    ? "Search projects…"
                    : "Search sessions…"
                }
                className="w-full rounded-md border border-neutral-700 bg-neutral-950 py-1.5 pl-7 pr-7 text-[12px] text-neutral-100 placeholder-neutral-500 outline-none focus:border-blue-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  title="Clear search"
                  className="absolute right-1.5 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200 cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto py-1">
            {mode === "projects" ? (
              projects.length === 0 ? (
                <div className="flex items-center justify-center gap-1.5 px-3 py-3 text-[12px] text-neutral-500">
                  No projects yet
                </div>
              ) : filteredProjectGroups.length === 0 ? (
                <div className="flex items-center justify-center gap-1.5 px-3 py-3 text-[12px] text-neutral-500">
                  {normalizedSearch
                    ? "No matching projects"
                    : "No projects yet"}
                </div>
              ) : (
                filteredProjectGroups.map((group, index) =>
                  renderProjectCard(group, index),
                )
              )
            ) : visibleEntries.length === 0 ? (
              <div className="flex items-center justify-center gap-1.5 px-3 py-3 text-[12px] text-neutral-500">
                {projects.length === 0 ? (
                  "No projects yet"
                ) : !sessionsReady ? (
                  <>
                    <Spinner className="text-neutral-500" /> Loading sessions…
                  </>
                ) : normalizedSearch ? (
                  "No matching sessions"
                ) : (
                  "No sessions yet"
                )}
              </div>
            ) : (
              <>
                {visibleEntries.map((entry, index) =>
                  renderSessionCard(entry, index),
                )}
                {hasMore ? (
                  <div className="px-2 pb-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleCount((v) => Math.min(v + 20, 200))
                      }
                      className="w-full rounded-lg border border-neutral-800 py-2 text-[11px] text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200 cursor-pointer"
                    >
                      Load more
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div className="shrink-0 border-t border-neutral-800">
            {SIDEBAR_SECTIONS.map((section, sectionIndex) => {
              const index = navCount + sectionIndex;
              return (
                <button
                  key={section.id}
                  role="option"
                  aria-selected={focusedIdx === index}
                  onClick={() => handleOpenSection(section.id)}
                  className={itemClassName(
                    index,
                    "flex w-full items-center gap-2 px-3 py-2.5 text-left text-[12px] text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 transition-colors cursor-pointer",
                  )}
                >
                  {section.icon === "projects" ? (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                    >
                      <path d="M2 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V7z" />
                    </svg>
                  ) : (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                    >
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33h.01A1.65 1.65 0 009 3.09V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51h.01a1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.01a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
                    </svg>
                  )}
                  {section.label}
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="ml-auto shrink-0 text-neutral-600"
                  >
                    <path d="M9 18l6-6-6-6" />
                  </svg>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                useDockerStore.getState().togglePanel();
              }}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[12px] text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <Boxes size={14} className="shrink-0" />
              Docker Manager
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                useSysMonStore.getState().togglePanel();
              }}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[12px] text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <Activity size={14} className="shrink-0" />
              System Monitor
            </button>

            <button
              type="button"
              role="option"
              aria-selected={
                focusedIdx === navCount + SIDEBAR_SECTIONS.length
              }
              onClick={() => handleOpenSection("usage")}
              className={itemClassName(
                navCount + SIDEBAR_SECTIONS.length,
                "block w-full border-t border-neutral-800 bg-neutral-950/70 px-3 py-2 text-left transition-colors cursor-pointer hover:bg-neutral-900",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] uppercase tracking-wide text-neutral-500">
                  Usage Today
                </div>
                <div className="text-[10px] text-neutral-400">
                  Input {formatCompact(usageStats?.totalPromptTokens)}
                </div>
              </div>
              {!usageLoading && !usageError && recentRequests.length > 0 && (
                <div className="mt-1.5 border-t border-neutral-800 pt-1.5">
                  {recentRequests.map((item, index) => (
                    <div
                      key={`${item.timestamp}-${item.model}-${index}`}
                      className="flex items-center justify-between gap-2 text-[10px]"
                    >
                      <div className="min-w-0 truncate text-neutral-300">
                        {item.model}
                      </div>
                      <div className="shrink-0 text-neutral-500 whitespace-nowrap">
                        {formatDate(item.timestamp)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
