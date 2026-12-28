// @ts-nocheck
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  RefreshCw,
  Plus,
  Terminal,
  ChevronDown,
  GitBranch,
  FileCode2,
  Sparkles,
  Workflow,
  ShieldCheck,
  Users,
  Settings2,
  ListChecks,
  Globe,
  CircleAlert,
  Bell,
} from "lucide-react";
import { SSHPane } from "@/apps/registry";
import AgentChat from "@/apps/AgentChat";
import FocusModeGitPanel from "@/components/FocusModeGitPanel";
import AuditPanel from "@/components/AuditPanel";
import AgentConfigPanel from "@/components/AgentConfigPanel";
import TaskDashboardPanel from "@/components/TaskDashboardPanel";
import PreviewPanel from "@/components/PreviewPanel";
import ProblemsPanel from "@/components/ProblemsPanel";
import ChecksPanel from "@/components/ChecksPanel";
import FileExplorer from "@/components/FileExplorer";
import AutomationPanel from "@/components/AutomationPanel";
import { runAutomationAction } from "@/lib/automationRuntime";
import {
  automationPrefKey,
  dueAutomations,
  markAutomationRun,
  normalizeAutomations,
} from "@/lib/automationPlugins";
import ParallelAgentsPanel from "@/components/ParallelAgentsPanel";
import NotificationCenterPanel from "@/components/NotificationCenterPanel";
import { unreadNotificationCount } from "@/lib/notifications";
import {
  getNotificationsSnapshot,
  subscribeNotifications,
} from "@/lib/notificationStore";
import SplitHandle from "@/components/SplitHandle";
import ProjectSwitcher from "@/components/ProjectSwitcher";
import ProjectTabs from "@/components/ProjectTabs";
import TaskSwitcher from "@/components/TaskSwitcher";
import TerminalNextButton from "@/components/TerminalNextButton";
import TerminalPicker from "@/components/TerminalPicker";
import TerminalPrevButton from "@/components/TerminalPrevButton";
import {
  buildTerminalWindow,
  resolveTerminalLaunch,
} from "@/lib/terminalLaunch";
import { getBrowserId } from "@/lib/browserId";
import { getPref, setPref } from "@/lib/prefs";
import {
  WORKSPACE_PANEL_EVENT,
  isWorkspacePanelId,
} from "@/lib/commandPalette";
import { markSwipe } from "@/lib/swipeGuard";
import { dispatchAgentPrompt } from "@/lib/agent-context";
import {
  getNextSSHTerminalTarget,
  getPrevSSHTerminalTarget,
  getVisibleSSHWindows,
} from "@/lib/sshWindowNavigation";
import { HARNESS_IDS, type HarnessId } from "@infinite/shared";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTerminalSessionStore } from "@/stores/useTerminalSessionStore";
import { useWindowStore } from "@/stores/useWindowStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { useDockerStore } from "@/stores/useDockerStore";
import { useSysMonStore } from "@/stores/useSysMonStore";
import { useSSHStore } from "@/stores/useSSHStore";
import { getSSHMetadata, type SSHConnection } from "@/types";

const WORKSPACE_PANELS = [
  { id: "agent", label: "Agent", icon: Sparkles },
  { id: "terminal", label: "Terminal", icon: Terminal },
  { id: "git", label: "Git", icon: GitBranch },
  { id: "config", label: "Config", icon: Settings2 },
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "preview", label: "Preview", icon: Globe },
  { id: "problems", label: "Problems", icon: CircleAlert },
  { id: "checks", label: "Checks", icon: ListChecks },
  { id: "code", label: "Code", icon: FileCode2 },
  { id: "automation", label: "Automations", icon: Workflow },
  { id: "audit", label: "Audit", icon: ShieldCheck },
  { id: "parallel", label: "Parallel", icon: Users },
  { id: "inbox", label: "Inbox", icon: Bell },
] as const;

type WorkspacePanel = (typeof WORKSPACE_PANELS)[number]["id"];

interface FocusModeLayoutProps {
  switcherOpen: boolean;
  setSwitcherOpen: (open: boolean) => void;
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  onOpenSection: (section: string) => void;
}

export default function FocusModeLayout({
  switcherOpen,
  setSwitcherOpen,
  settingsOpen,
  onSettingsOpenChange,
  onOpenSection,
}: FocusModeLayoutProps) {
  const windows = useWindowStore((s) => s.windows);
  const addTerminalTab = useWindowStore((s) => s.addTerminalTab);
  const closeTerminalTab = useWindowStore((s) => s.closeTerminalTab);
  const setActiveTerminalTab = useWindowStore((s) => s.setActiveTerminalTab);
  const focusModeWindowId = useSettingsStore((s) => s.focusModeWindowId);
  const setFocusModeWindowId = useSettingsStore((s) => s.setFocusModeWindowId);
  const splitRatio = useSettingsStore((s) => s.splitRatio);
  const setSplitRatio = useSettingsStore((s) => s.setSplitRatio);
  const bgColor = useSettingsStore((s) => s.bgColor);
  const dockerOpen = useDockerStore((s) => s.open);
  const toggleDockerPanel = useDockerStore((s) => s.togglePanel);
  const sysMonOpen = useSysMonStore((s) => s.open);
  const toggleSysMonPanel = useSysMonStore((s) => s.togglePanel);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const activeTask = useProjectStore((s) =>
    s.tasks.find((t) => t.id === s.activeTaskId) ?? null,
  );
  const activeProjectDirectory = useProjectStore((s) => {
    const project = s.projects.find((entry) => entry.id === s.activeProjectId);
    return project?.directory?.trim() ?? "";
  });
  const activeProjectName = useProjectStore((s) => {
    const project = s.projects.find((entry) => entry.id === s.activeProjectId);
    return project?.name;
  });
  // When a task is active, workspace panels (agent, git, files) operate on the
  // task worktree; the project root stays the fallback.
  const activeScopeId = activeTask?.id ?? activeProjectId;
  const activeScopeDirectory = activeTask?.directory ?? activeProjectDirectory;
  const activeProjectConnectionId = useProjectStore((s) => {
    const project = s.projects.find((entry) => entry.id === s.activeProjectId);
    return project?.connectionId ?? undefined;
  });
  const previousProjectName = useProjectStore((s) => {
    if (!s.previousProjectId) return null;
    return s.projects.find((p) => p.id === s.previousProjectId)?.name ?? null;
  });
  const switchTask = useProjectStore((s) => s.switchTask);
  const focusWindow = useWindowStore((s) => s.focusWindow);
  const closeWindow = useWindowStore((s) => s.closeWindow);
  const openApp = useWindowStore((s) => s.openApp);

  const [paneRefreshKey, setPaneRefreshKey] = useState(0);
  const [tabPanelOpen, setTabPanelOpen] = useState(false);
  const [initialFilePath, setInitialFilePath] = useState<string | null>(null);
  const [initialFilePosition, setInitialFilePosition] = useState<{
    path: string;
    line: number;
    column?: number;
    nonce: number;
  } | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [workspacePanel, setWorkspacePanel] = useState<WorkspacePanel>("agent");
  const notifications = useSyncExternalStore(
    subscribeNotifications,
    getNotificationsSnapshot,
    getNotificationsSnapshot,
  );
  const unreadCount = unreadNotificationCount(notifications);
  const [agentHarness, setAgentHarnessState] = useState<HarnessId>(() => {
    const saved = getPref<string>("agent-harness", "opencode");
    if ((HARNESS_IDS as readonly string[]).includes(saved)) return saved as HarnessId;
    return "opencode";
  });
  const setAgentHarness = useCallback((next: HarnessId) => {
    setAgentHarnessState(next);
    setPref("agent-harness", next);
  }, []);
  const [terminalPickerOpen, setTerminalPickerOpen] = useState(false);
  const keyboardTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const keyboardRafRef = useRef<number | null>(null);
  // Horizontal swipe-to-switch-terminal (mobile): touchstart/touchend positions
  // + a short cooldown so one gesture can't fire twice.
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeCooldownRef = useRef(0);
  const tabPanelRef = useRef<HTMLDivElement>(null);
  const tabToggleBtnRef = useRef<HTMLButtonElement>(null);

  const sshConnections = useSSHStore((s) => s.connections);
  const sshLoading = useSSHStore((s) => s.loading);
  const fetchConnections = useSSHStore((s) => s.fetchConnections);

  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  // Agent output file links call this to bring the code panel forward; the
  // explorer's own __focusExplorerOpenFile hook then opens the exact path.
  useEffect(() => {
    (window as any).__openWorkspaceFile = () => {
      setInitialFilePath(null);
      setWorkspacePanel("code");
    };
    return () => {
      delete (window as any).__openWorkspaceFile;
    };
  }, []);

  // Command palette (and other global callers) can switch workspace panels.
  useEffect(() => {
    const handler = (event: Event) => {
      const panel = (event as CustomEvent<{ panel?: unknown }>).detail?.panel;
      if (!isWorkspacePanelId(panel)) return;
      setWorkspacePanel(panel);
      setTabPanelOpen(false);
    };
    window.addEventListener(WORKSPACE_PANEL_EVENT, handler);
    return () => window.removeEventListener(WORKSPACE_PANEL_EVENT, handler);
  }, []);

  const sshWindows = getVisibleSSHWindows(windows);
  const activeWindow =
    sshWindows.find((w) => w.id === focusModeWindowId) ?? sshWindows[0] ?? null;
  const activeWindowId = activeWindow?.id ?? null;
  const inspectorOpen = workspacePanel !== "agent";
  const terminalPaneOpen =
    workspacePanel === "terminal" && Boolean(activeWindowId);

  const runCommandInTerminal = useCallback(
    (command: string, reveal = true): boolean => {
      if (!activeWindowId || !activeTabId) return false;
      window.dispatchEvent(
        new CustomEvent(`app-run-command-${activeWindowId}`, {
          detail: { command, tabId: activeTabId },
        }),
      );
      if (reveal) {
        setWorkspacePanel("terminal");
        setTabPanelOpen(false);
      }
      return true;
    },
    [activeWindowId, activeTabId],
  );

  // Run interval automations while the app is open for the active scope.
  useEffect(() => {
    if (!activeScopeId || !activeScopeDirectory) return;
    const key = automationPrefKey(activeScopeId);
    const tick = () => {
      const now = Date.now();
      const stored = normalizeAutomations(getPref<unknown>(key, []), now);
      const due = dueAutomations(stored, now);
      if (due.length === 0) return;
      let next = stored;
      for (const automation of due) {
        if (
          automation.action === "command" &&
          (!activeWindowId || !activeTabId)
        ) {
          continue;
        }
        void runAutomationAction(automation.action, automation.payload, {
          runInTerminal: (command) => runCommandInTerminal(command, false),
        });
        next = markAutomationRun(next, automation.id, now);
      }
      if (next !== stored) {
        setPref(key, next);
        window.dispatchEvent(
          new CustomEvent("infinite-automations-changed", {
            detail: { scopeId: activeScopeId },
          }),
        );
      }
    };
    tick();
    const timer = setInterval(tick, 20000);
    return () => clearInterval(timer);
  }, [
    activeScopeId,
    activeScopeDirectory,
    activeWindowId,
    activeTabId,
    runCommandInTerminal,
  ]);

  useEffect(() => {
    if (activeWindowId && activeWindowId !== focusModeWindowId) {
      setFocusModeWindowId(activeWindowId);
    }
    if (!activeWindowId && focusModeWindowId) {
      setFocusModeWindowId(null);
    }
  }, [activeWindowId, focusModeWindowId, setFocusModeWindowId]);

  const sshMeta = activeWindow ? getSSHMetadata(activeWindow) : null;
  const tabs = sshMeta?.tabs ?? [];
  const activeTabId = sshMeta?.activeTabId ?? tabs[0]?.id ?? "";
  const nextTerminal = getNextSSHTerminalTarget(
    windows,
    activeWindowId,
    activeTabId,
  );
  const prevTerminal = getPrevSSHTerminalTarget(
    windows,
    activeWindowId,
    activeTabId,
  );
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const connectionId = (activeTab?.connectionId ??
    activeWindow?.metadata?.connectionId) as number | undefined;
  const activeSessionId =
    activeWindowId && activeTabId ? `${activeWindowId}-${activeTabId}` : "";
  const activeTerminalDirectory = useTerminalSessionStore((s) =>
    activeSessionId ? s.terminalCwds[activeSessionId] : undefined,
  );
  const workspaceDirectory =
    activeTerminalDirectory || activeScopeDirectory || undefined;
  // Projects saved before connectionId existed have none; with a single saved
// connection there's no ambiguity, so use it instead of failing local access.
  const workspaceConnectionId = activeWindowId
    ? connectionId
    : activeTask
      ? (activeProjectConnectionId ?? undefined)
      : (activeProjectConnectionId ??
        (sshConnections.length === 1 ? sshConnections[0].id : undefined));
  const projectConnections =
    activeProjectConnectionId != null
      ? sshConnections.filter((c) => c.id === activeProjectConnectionId)
      : sshConnections;
  const getWindowLabel = (windowId: string) => {
    const win = sshWindows.find((item) => item.id === windowId);
    if (!win) return "Terminal";
    const meta = getSSHMetadata(win);
    return (
      (win.metadata?.title as string | undefined) ??
      meta?.tabs.find((tab) => tab.id === meta.activeTabId)?.title ??
      meta?.tabs.find((tab) => tab.id === meta.activeTabId)?.label ??
      meta?.tabs[0]?.title ??
      meta?.tabs[0]?.label ??
      "Terminal"
    );
  };

  const handleCloseWindow = (windowId: string) => {
    closeWindow(windowId);
    const remaining = sshWindows.filter((w) => w.id !== windowId);
    if (remaining.length > 0) {
      setFocusModeWindowId(remaining[0].id);
      focusWindow(remaining[0].id);
    } else {
      setFocusModeWindowId(null);
      setWorkspacePanel("agent");
    }
  };

  const handleAddTab = () => {
    if (!activeWindow) return;
    const newTabId = getBrowserId("tab-");
    addTerminalTab(activeWindow.id, {
      id: newTabId,
      label: `Tab ${tabs.length + 1}`,
      connectionId,
    });
    setWorkspacePanel("terminal");
  };

  const openTerminalForConnection = (connection: SSHConnection) => {
    const { metadata } = buildTerminalWindow(connection);
    const windowId = openApp("ssh", undefined, undefined, metadata);
    setFocusModeWindowId(windowId);
    setTerminalPickerOpen(false);
    setWorkspacePanel("terminal");
    focusWindow(windowId);
  };

  const handleAddTerminal = () => {
    const launch = resolveTerminalLaunch(projectConnections);
    switch (launch.kind) {
      case "manage":
        setTerminalPickerOpen(false);
        onOpenSection("ssh");
        return;
      case "open":
        openTerminalForConnection(launch.connection);
        return;
      case "pick":
        setTerminalPickerOpen(true);
        return;
      default: {
        const exhaustive: never = launch;
        void exhaustive;
      }
    }
  };

  const closeActiveTab = () => {
    if (!activeWindow) return;
    // If this is the last tab, close the entire window (triggers tmux cleanup)
    if (tabs.length <= 1) {
      handleCloseWindow(activeWindow.id);
      return;
    }
    closeTerminalTab(activeWindow.id, activeTabId);
  };

  const handleCloseTab = (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    if (!activeWindow) return;
    closeTerminalTab(activeWindow.id, tabId);
  };

  // WAAPI slide on pane wrapper (never remounts xterm); dir: 1=from right, -1=from left
  const paneAreaRef = useRef<HTMLDivElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const slidePane = (dir: 1 | -1) => {
    const el = paneAreaRef.current;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (!el?.animate) return;
    el.animate(
      [
        { transform: `translateX(${dir * 40}px)`, opacity: 0.5 },
        { transform: "translateX(0)", opacity: 1 },
      ],
      { duration: 180, easing: "ease-out" },
    );
  };

  const handleNextWindow = () => {
    if (!nextTerminal) return;
    slidePane(1);
    setWorkspacePanel("terminal");
    setActiveTerminalTab(nextTerminal.windowId, nextTerminal.tabId);
    setFocusModeWindowId(nextTerminal.windowId);
    focusWindow(nextTerminal.windowId);
  };

  const handlePrevWindow = () => {
    if (!prevTerminal) return;
    slidePane(-1);
    setWorkspacePanel("terminal");
    setActiveTerminalTab(prevTerminal.windowId, prevTerminal.tabId);
    setFocusModeWindowId(prevTerminal.windowId);
    focusWindow(prevTerminal.windowId);
  };

  const anyPanelOpen =
    dockerOpen ||
    sysMonOpen ||
    tabPanelOpen ||
    settingsOpen ||
    terminalPickerOpen;

  const handleSwipeStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleSwipeEnd = (e: React.TouchEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || anyPanelOpen) return;
    if (Date.now() - swipeCooldownRef.current < 300) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    swipeCooldownRef.current = Date.now();
    // Swiping must never pop the keyboard — here or in the freshly-mounted
    // pane (registry's focusTerminal checks lib/swipeGuard).
    markSwipe();
    (document.activeElement as HTMLElement | null)?.blur();
    if (dx < 0) handleNextWindow();
    else handlePrevWindow();
  };

  // Focus-mode keyboard shortcuts: Ctrl/Cmd+Shift+<key>.
  // Ref holds the latest closures so the listener stays mounted once.
  // Keyed on e.code (layout-independent). Project switch (P) + focus toggle (F)
  // are handled globally in App.tsx, so they're intentionally absent here.
  const shortcutRef = useRef<Record<string, () => void>>({});
  shortcutRef.current = {
    Period: handleNextWindow, // next terminal
    Comma: handlePrevWindow, // previous terminal
    KeyG: () => {
      if (!activeProjectId) return;
      setWorkspacePanel((prev) => (prev === "git" ? "agent" : "git"));
      setTabPanelOpen(false);
    },
    KeyE: () => {
      if (!activeProjectId) return;
      setWorkspacePanel((prev) => (prev === "code" ? "agent" : "code"));
      setTabPanelOpen(false);
    },
    KeyU: () => {
      if (!activeProjectId) return;
      setWorkspacePanel((prev) =>
        prev === "automation" ? "agent" : "automation",
      );
      setTabPanelOpen(false);
    },
    KeyA: () => {
      if (!activeProjectId) return;
      setWorkspacePanel((prev) => (prev === "audit" ? "agent" : "audit"));
      setTabPanelOpen(false);
    },
    KeyL: () => {
      if (!activeProjectId) return;
      setWorkspacePanel((prev) => (prev === "parallel" ? "agent" : "parallel"));
      setTabPanelOpen(false);
    },
    KeyB: toggleDockerPanel, // docker
    KeyM: toggleSysMonPanel, // system monitor
    KeyY: () => {
      setWorkspacePanel((prev) => (prev === "inbox" ? "agent" : "inbox"));
      setTabPanelOpen(false);
    }, // notification inbox
    KeyO: () => {
      if (!activeProjectId) return;
      setWorkspacePanel("agent");
      setTabPanelOpen(false);
    }, // opencode
    KeyK: () => {
      if (!activeWindow) return;
      setPaneRefreshKey((k) => k + 1);
    },
    KeyI: () => {
      if (!activeWindowId) return;
      window.dispatchEvent(
        new CustomEvent(`app-paste-image-${activeWindowId}`),
      );
    },
    Space: () => {
      if (workspacePanel === "agent") {
        window.dispatchEvent(new CustomEvent("infinite-voice-toggle-agent"));
      }
    },
    // Ctrl+Shift+T is browser-reserved (reopen closed tab) and can't be
    // intercepted; Enter is free everywhere.
    Enter: activeWindow ? handleAddTab : handleAddTerminal, // new terminal tab
    // Q = quit. Ctrl+Shift+W is browser-reserved (close window) so it can't be
    // used; Q closes the active tab, falling back to the window on the last tab.
    KeyQ: closeActiveTab,
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return;
      const action = shortcutRef.current[e.code];
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      action();
    };
    // Capture phase so the terminal's key handler doesn't swallow it first.
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, []);

  useEffect(() => {
    if (!tabPanelOpen) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        tabPanelRef.current &&
        !tabPanelRef.current.contains(target) &&
        tabToggleBtnRef.current &&
        !tabToggleBtnRef.current.contains(target)
      ) {
        setTabPanelOpen(false);
      }
    };
    document.addEventListener("mousedown", handler, true);
    return () => document.removeEventListener("mousedown", handler, true);
  }, [tabPanelOpen]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    if (!mq.matches) return;
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      if (keyboardRafRef.current !== null) {
        cancelAnimationFrame(keyboardRafRef.current);
      }
      keyboardRafRef.current = requestAnimationFrame(() => {
        const viewportBottom = Math.max(0, vv.height + vv.offsetTop);
        const rawHeight = Math.max(0, window.innerHeight - viewportBottom);
        const h = rawHeight < 80 ? 0 : rawHeight;

        clearTimeout(keyboardTimerRef.current);
        keyboardTimerRef.current = setTimeout(
          () => {
            setKeyboardHeight((prev) => (Math.abs(prev - h) > 24 ? h : prev));
          },
          h === 0 ? 140 : 180,
        );
        keyboardRafRef.current = null;
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      clearTimeout(keyboardTimerRef.current);
      if (keyboardRafRef.current !== null) {
        cancelAnimationFrame(keyboardRafRef.current);
      }
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  return (
    <div
      className="relative flex flex-col h-full w-full"
      style={{ backgroundColor: bgColor }}
    >
      <div className="flex items-center h-8 shrink-0 bg-neutral-950 border-b border-neutral-800 px-1 gap-1">
        <div className="min-w-0 relative z-[10001]">
          <ProjectSwitcher
            embedded
            isOpen={switcherOpen}
            onOpenChange={setSwitcherOpen}
            onOpenSection={onOpenSection}
          />
        </div>

        {previousProjectName && (
          <button
            onClick={() => void useProjectStore.getState().toggleLastProject()}
            title={`Back to "${previousProjectName}"`}
            className="max-w-24 min-w-0 truncate px-2 py-0.5 rounded border border-neutral-800 text-xs text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors cursor-pointer sm:max-w-44"
          >
            ↩ {previousProjectName}
          </button>
        )}

        {/* Mobile uses the ProjectSwitcher menu instead of the tab strip */}
        <div className="hidden min-w-0 sm:contents">
          <ProjectTabs />
        </div>
        <TaskSwitcher />

        <div className="flex-1" />
      </div>

      {activeProjectId && (
        <div className="shrink-0 bg-neutral-950 border-b border-neutral-800 px-1 py-1 flex items-center gap-1 sm:px-2">
          <div className="order-3 flex min-w-0 items-center gap-0.5">
            {WORKSPACE_PANELS.map((panel) => {
              const Icon = panel.icon;
              const isActive = workspacePanel === panel.id;
              return (
                <button
                  key={panel.id}
                  onClick={() =>
                    setWorkspacePanel(isActive ? "agent" : panel.id)
                  }
                  aria-pressed={isActive}
                  title={panel.label}
                  className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs transition-colors cursor-pointer ${
                    isActive
                      ? "bg-neutral-800 text-white"
                      : "text-neutral-300 hover:bg-neutral-800 hover:text-white"
                  }`}
                >
                  <Icon size={13} />
                  <span className="hidden sm:inline">{panel.label}</span>
                  {panel.id === "inbox" && unreadCount > 0 && (
                    <span className="min-w-4 rounded-full bg-blue-600 px-1 text-[9px] font-semibold leading-4 text-white">
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="order-2 flex-1" />
        </div>
      )}

      <div
        ref={splitContainerRef}
        className="relative flex flex-1 min-h-0"
        style={{ "--split": splitRatio }}
      >
        {activeProjectId && (
          <section
            style={
              inspectorOpen
                ? { width: "calc(var(--split, 0.55) * 100%)" }
                : undefined
            }
            className={
              inspectorOpen
                ? "hidden min-h-0 min-w-0 flex-1 flex-col md:flex md:flex-none"
                : "flex min-h-0 min-w-0 flex-1 flex-col"
            }
          >
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex min-h-0 flex-1 flex-col">
                {activeScopeDirectory ? (
                  <AgentChat
                    key={`agent:${activeScopeId}`}
                    fixedProjectId={activeProjectId}
                    autoStart
                    harness={agentHarness}
                    onSelectHarness={setAgentHarness}
                  />
                ) : (
                  <div className="flex flex-1 items-center justify-center p-6 text-center">
                    <div className="max-w-sm space-y-3">
                      <FileCode2 size={34} className="mx-auto text-neutral-600" />
                      <h2 className="text-sm font-semibold text-neutral-200">
                        Set up this project
                      </h2>
                      <p className="text-xs leading-relaxed text-neutral-500">
                        An agent harness needs a working directory before it can start.
                      </p>
                      <div className="flex flex-wrap justify-center gap-2">
                        <button
                          onClick={() => onOpenSection("projects")}
                          className="rounded-lg bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 transition-colors hover:bg-neutral-700 hover:text-white cursor-pointer"
                        >
                          Choose project folder
                        </button>
                        <button
                          onClick={handleAddTerminal}
                          className="rounded-lg border border-neutral-800 px-3 py-1.5 text-xs text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white cursor-pointer"
                        >
                          New terminal
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {inspectorOpen && activeProjectId && (
          <SplitHandle
            containerRef={splitContainerRef}
            ratio={splitRatio}
            onChange={setSplitRatio}
          />
        )}

        {activeProjectId && (
          <section
            style={
              inspectorOpen
                ? { width: "calc((1 - var(--split, 0.55)) * 100%)" }
                : undefined
            }
            className={
              inspectorOpen
                ? "relative flex min-h-0 min-w-0 flex-1 flex-col md:flex-none"
                : "hidden"
            }
          >
            {terminalPaneOpen && (
              <div className="flex shrink-0 items-center gap-1 border-b border-neutral-800 bg-neutral-950 px-2 py-1">
                <div className="relative min-w-0">
                  <button
                    ref={tabToggleBtnRef}
                    onClick={() => setTabPanelOpen((p) => !p)}
                    className={`min-w-0 flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors cursor-pointer border sm:px-2.5 ${
                      tabPanelOpen
                        ? "bg-neutral-800 text-white border-neutral-700"
                        : "text-neutral-300 border-neutral-800 hover:bg-neutral-800 hover:text-white"
                    }`}
                  >
                    <span className="w-20 min-w-0 truncate sm:w-32">
                      {tabs.find((t) => t.id === activeTabId)?.title ??
                        tabs.find((t) => t.id === activeTabId)?.label ??
                        "Tab"}
                    </span>
                    <ChevronDown
                      size={11}
                      className={`shrink-0 transition-transform ${tabPanelOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {tabPanelOpen && (
                    <div
                      ref={tabPanelRef}
                      className="absolute top-full left-0 mt-1 z-[10000] w-64 bg-neutral-900 border border-neutral-700 rounded-xl shadow-2xl overflow-y-auto"
                      style={{ maxHeight: "min(480px, calc(100vh - 60px))" }}
                    >
                      <div className="px-2 py-1.5 flex flex-col gap-0.5">
                        {sshWindows.map((win) => {
                          const isSelected = win.id === activeWindow?.id;
                          return (
                            <div
                              key={win.id}
                              onClick={() => {
                                setFocusModeWindowId(win.id);
                                setWorkspacePanel("terminal");
                                setTabPanelOpen(false);
                              }}
                              className={`flex items-center justify-between px-3 py-1.5 rounded text-xs cursor-pointer transition-colors group ${
                                isSelected
                                  ? "bg-neutral-800 text-white"
                                  : "text-neutral-400 hover:bg-neutral-800 hover:text-white"
                              }`}
                            >
                              <span className="truncate">
                                {getWindowLabel(win.id)}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[10px] uppercase tracking-[0.18em] text-neutral-500">
                                  Win
                                </span>
                                <span
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCloseWindow(win.id);
                                    setTabPanelOpen(false);
                                  }}
                                  className="text-neutral-600 hover:text-red-400 transition-colors sm:opacity-0 sm:group-hover:opacity-100"
                                >
                                  ×
                                </span>
                              </div>
                            </div>
                          );
                        })}
                        {sshWindows.length > 0 && tabs.length > 0 && (
                          <div className="border-t border-neutral-800 mt-0.5 pt-2" />
                        )}
                        {tabs.map((tab) => (
                          <div
                            key={tab.id}
                            onClick={() => {
                              if (activeWindow)
                                setActiveTerminalTab(activeWindow.id, tab.id);
                              setWorkspacePanel("terminal");
                              setTabPanelOpen(false);
                            }}
                            className={`flex items-center justify-between px-3 py-1.5 rounded text-xs cursor-pointer transition-colors group ${
                              tab.id === activeTabId
                                ? "bg-neutral-800 text-white"
                                : "text-neutral-400 hover:bg-neutral-800 hover:text-white"
                            }`}
                          >
                            <span className="truncate">
                              {tab.title ?? tab.label}
                            </span>
                            {tabs.length > 1 && (
                              <span
                                onClick={(e) => {
                                  handleCloseTab(e, tab.id);
                                  setTabPanelOpen(false);
                                }}
                                title="Close tab (Ctrl+Shift+Q)"
                                className="ml-2 shrink-0 text-neutral-600 hover:text-white transition-colors sm:opacity-0 sm:group-hover:opacity-100"
                              >
                                ×
                              </span>
                            )}
                          </div>
                        ))}
                        <div className="flex flex-col gap-1 border-t border-neutral-800 mt-0.5 pt-2">
                          <div
                            onClick={() => {
                              handleAddTab();
                              setTabPanelOpen(false);
                            }}
                            className="flex items-center gap-2 px-3 py-1.5 rounded text-xs cursor-pointer transition-colors text-neutral-500 hover:bg-neutral-800 hover:text-white"
                          >
                            <Plus size={12} />
                            <span>New tab</span>
                            <span className="ml-auto text-[10px] text-neutral-600">⇧⌃↵</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <TerminalPrevButton
                  onClick={handlePrevWindow}
                  disabled={!prevTerminal}
                  iconOnly
                  className="px-2 py-1 rounded text-xs transition-colors cursor-pointer border text-neutral-300 border-neutral-800 hover:bg-neutral-800 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed inline-flex items-center justify-center sm:px-2.5"
                />
                <TerminalNextButton
                  onClick={handleNextWindow}
                  disabled={!nextTerminal}
                  iconOnly
                  className="px-2 py-1 rounded text-xs transition-colors cursor-pointer border text-neutral-300 border-neutral-800 hover:bg-neutral-800 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed inline-flex items-center justify-center sm:px-2.5"
                />
                <button
                  onClick={() => setPaneRefreshKey((k) => k + 1)}
                  disabled={!activeWindow}
                  title="Refresh terminal (Ctrl+Shift+K)"
                  className="ml-auto px-2 py-1 rounded text-xs transition-colors cursor-pointer border text-neutral-300 border-neutral-800 hover:bg-neutral-800 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed inline-flex items-center justify-center sm:px-2.5"
                >
                  <RefreshCw size={14} />
                </button>
              </div>
            )}
            {activeWindow && (
              <div
                ref={paneAreaRef}
                className={
                  workspacePanel === "terminal"
                    ? "relative flex min-h-0 flex-1 flex-col"
                    : "hidden"
                }
                onTouchStart={handleSwipeStart}
                onTouchEnd={handleSwipeEnd}
              >
                <div className="contents">
                  {tabs.map((tab) => (
                    <SSHPane
                      key={tab.id}
                      tabId={tab.id}
                      windowId={activeWindow.id}
                      connectionId={tab.connectionId ?? connectionId}
                      isActive={tab.id === activeTabId}
                      hasNavigated={tab.hasNavigated}
                      keyboardHeight={keyboardHeight}
                      refreshNonce={paneRefreshKey}
                      isModalOpen={dockerOpen || sysMonOpen || settingsOpen}
                      enableTouchScroll
                    />
                  ))}
                </div>
              </div>
            )}

            {workspacePanel === "terminal" && !activeWindow && (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-neutral-500">
                <Terminal size={32} strokeWidth={1} />
                <p className="text-sm text-neutral-300">No terminal open</p>
                <button
                  onClick={handleAddTerminal}
                  className="rounded-lg bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 transition-colors hover:bg-neutral-700 hover:text-white cursor-pointer"
                >
                  New terminal
                </button>
              </div>
            )}

            {workspacePanel === "git" && (
              <FocusModeGitPanel
                key={`git:${activeScopeId}:${workspaceConnectionId ?? "local"}:${workspaceDirectory ?? ""}`}
                open
                embedded
                projectId={activeScopeId}
                connectionId={workspaceConnectionId}
                directory={workspaceDirectory}
                onOpenFile={(path) => {
                  setInitialFilePosition(null);
                  setInitialFilePath(path);
                  setWorkspacePanel("code");
                  setTimeout(() => {
                    (window as any).__focusExplorerOpenFile?.(path);
                  }, 50);
                }}
                onClose={() => setWorkspacePanel("agent")}
              />
            )}

            {workspacePanel === "automation" && (
              <AutomationPanel
                key={`automation:${activeScopeId}`}
                scopeId={activeScopeId}
                runInTerminal={runCommandInTerminal}
                onClose={() => setWorkspacePanel("agent")}
              />
            )}

            {workspacePanel === "audit" && (
              <AuditPanel onClose={() => setWorkspacePanel("agent")} />
            )}

            {workspacePanel === "parallel" && (
              <ParallelAgentsPanel
                key={`parallel:${activeScopeId}`}
                projectId={activeScopeId}
                directory={activeScopeDirectory}
                onClose={() => setWorkspacePanel("agent")}
              />
            )}

            {workspacePanel === "config" && (
              <AgentConfigPanel
                key={`config:${activeScopeId}:${workspaceConnectionId ?? "local"}:${workspaceDirectory ?? ""}`}
                open
                embedded
                scopeId={activeScopeId ?? activeProjectId ?? ""}
                onClose={() => setWorkspacePanel("agent")}
              />
            )}

            {workspacePanel === "tasks" && (
              <TaskDashboardPanel
                key={`tasks:${activeProjectId ?? ""}`}
                open
                embedded
                projectId={activeProjectId}
                activeTaskId={activeTask?.id ?? null}
                onSelectTask={(taskId) => {
                  void switchTask(taskId);
                  setWorkspacePanel("agent");
                }}
                onClose={() => setWorkspacePanel("agent")}
              />
            )}

            {workspacePanel === "preview" && (
              <PreviewPanel
                key={`preview:${activeScopeId}:${workspaceConnectionId ?? "local"}:${workspaceDirectory ?? ""}`}
                open
                embedded
                scopeId={activeScopeId ?? activeProjectId ?? ""}
                connectionId={workspaceConnectionId}
                directory={workspaceDirectory}
                onClose={() => setWorkspacePanel("agent")}
              />
            )}

            {workspacePanel === "problems" && (
              <ProblemsPanel
                key={`problems:${activeScopeId}:${workspaceConnectionId ?? "local"}:${workspaceDirectory ?? ""}`}
                open
                embedded
                projectId={activeScopeId}
                connectionId={workspaceConnectionId}
                onOpenFile={(path, line, column) => {
                  setInitialFilePath(null);
                  setInitialFilePosition({
                    path,
                    line,
                    column,
                    nonce: Date.now(),
                  });
                  setWorkspacePanel("code");
                }}
                onAskAgent={(prompt) => {
                  window.dispatchEvent(
                    new CustomEvent("infinite-agent-prompt", {
                      detail: {
                        text: prompt,
                        scopeId: activeScopeId ?? undefined,
                        send: false,
                      },
                    }),
                  );
                  setWorkspacePanel("agent");
                }}
                onClose={() => setWorkspacePanel("agent")}
              />
            )}

            {workspacePanel === "checks" && (
              <ChecksPanel
                key={`checks:${activeScopeId}:${activeProjectConnectionId ?? "local"}`}
                open
                projectId={activeScopeId}
                projectName={activeTask?.name ?? activeProjectName}
                onClose={() => setWorkspacePanel("agent")}
                onFixErrors={(prompt) => {
                  setWorkspacePanel("agent");
                  window.dispatchEvent(
                    new CustomEvent("infinite-agent-prompt", {
                      detail: { text: prompt, scopeId: activeScopeId, send: true },
                    }),
                  );
                }}
              />
            )}

            {workspacePanel === "code" && (
              <FileExplorer
                key={`code:${activeScopeId}:${workspaceConnectionId ?? "local"}:${workspaceDirectory ?? ""}`}
                open
                embedded
                projectId={activeScopeId}
                connectionId={workspaceConnectionId}
                directory={workspaceDirectory}
                initialPath={initialFilePath}
                initialPosition={initialFilePosition}
                onInitialPositionConsumed={() => setInitialFilePosition(null)}
                onAskAgent={({ text, send }) => {
                  dispatchAgentPrompt({
                    text,
                    scopeId: activeScopeId ?? undefined,
                    send,
                  });
                  setWorkspacePanel("agent");
                }}
                onClose={() => {
                  setInitialFilePath(null);
                  setInitialFilePosition(null);
                  setWorkspacePanel("agent");
                }}
              />
            )}

            {workspacePanel === "inbox" && (
              <NotificationCenterPanel
                onClose={() => setWorkspacePanel("agent")}
              />
            )}
          </section>
        )}

        {!activeProjectId && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-neutral-600">
            <Terminal size={48} strokeWidth={1} />
            <div className="text-center">
              <p className="text-sm text-neutral-400 mb-1">Preparing workspace</p>
              <p className="text-xs text-neutral-600">Loading projects...</p>
            </div>
          </div>
        )}
      </div>
      <TerminalPicker
        open={terminalPickerOpen}
        connections={projectConnections}
        loading={sshLoading}
        onSelect={openTerminalForConnection}
        onManage={() => {
          setTerminalPickerOpen(false);
          onOpenSection("ssh");
        }}
        onClose={() => setTerminalPickerOpen(false)}
      />
    </div>
  );
}
