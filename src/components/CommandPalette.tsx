import { useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  Folder,
  GitBranch,
  Layers,
  Monitor,
  Search,
  Settings,
  X,
} from "lucide-react";
import {
  WORKSPACE_PANEL_EVENT,
  clampPaletteIndex,
  flattenCommandGroups,
  groupCommands,
  movePaletteIndex,
  type CommandCategory,
  type PaletteCommand,
  type WorkspacePanelId,
} from "@/lib/commandPalette";
import { useDockerStore } from "@/stores/useDockerStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useSysMonStore } from "@/stores/useSysMonStore";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenSection: (section: string) => void;
  onOpenSwitcher: () => void;
}

const CATEGORY_ICONS: Record<CommandCategory, typeof Layers> = {
  workspace: Layers,
  panel: Monitor,
  project: Folder,
  task: GitBranch,
  navigation: Boxes,
  settings: Settings,
};

function dispatchWorkspacePanel(panel: WorkspacePanelId) {
  window.dispatchEvent(
    new CustomEvent(WORKSPACE_PANEL_EVENT, { detail: { panel } }),
  );
}

export default function CommandPalette({
  open,
  onClose,
  onOpenSection,
  onOpenSwitcher,
}: CommandPaletteProps) {
  const projects = useProjectStore((s) => s.projects);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const activeTaskId = useProjectStore((s) => s.activeTaskId);
  const tasks = useProjectStore((s) => s.tasks);
  const previousProjectId = useProjectStore((s) => s.previousProjectId);
  const switchProject = useProjectStore((s) => s.switchProject);
  const switchTask = useProjectStore((s) => s.switchTask);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const commands = useMemo<PaletteCommand[]>(() => {
    const list: PaletteCommand[] = [];

    list.push(
      {
        id: "workspace.agent",
        title: "Open Agent workspace",
        subtitle: "Focus the agent chat",
        category: "workspace",
        keywords: ["agent", "chat", "opencode", "sparkles"],
        action: () => dispatchWorkspacePanel("agent"),
      },
      {
        id: "workspace.orchestrator",
        title: "Open Orchestrator workspace",
        subtitle: "Lead agent, workers, and feedback",
        category: "workspace",
        keywords: ["orchestrator", "orchestration", "workers", "lead", "multi-agent"],
        shortcut: "Ctrl+Shift+O",
        action: () => dispatchWorkspacePanel("orchestrator"),
      },
      {
        id: "workspace.terminal",
        title: "Open Terminal workspace",
        subtitle: "SSH terminal panes and tabs",
        category: "workspace",
        keywords: ["terminal", "ssh", "shell", "console"],
        action: () => dispatchWorkspacePanel("terminal"),
      },
      {
        id: "workspace.git",
        title: "Open Git workspace",
        subtitle: "Git status, diff, and commits",
        category: "workspace",
        keywords: ["git", "branch", "commit", "diff"],
        shortcut: "Ctrl+Shift+G",
        action: () => dispatchWorkspacePanel("git"),
      },
      {
        id: "workspace.code",
        title: "Open Code workspace",
        subtitle: "File explorer and editor",
        category: "workspace",
        keywords: ["code", "editor", "files", "explorer"],
        shortcut: "Ctrl+Shift+E",
        action: () => dispatchWorkspacePanel("code"),
      },
    );

    list.push(
      {
        id: "panel.docker",
        title: "Toggle Docker panel",
        subtitle: "Containers, images, and volumes",
        category: "panel",
        keywords: ["docker", "containers", "images", "volumes"],
        action: () => useDockerStore.getState().togglePanel(),
      },
      {
        id: "panel.sysmon",
        title: "Toggle System Monitor",
        subtitle: "CPU, memory, network, disk, and processes",
        category: "panel",
        keywords: ["sysmon", "system", "monitor", "btop", "processes", "ports"],
        action: () => useSysMonStore.getState().togglePanel(),
      },
    );

    if (previousProjectId) {
      const previous = projects.find((p) => p.id === previousProjectId);
      if (previous) {
        list.push({
          id: `project.previous.${previous.id}`,
          title: `Switch back to ${previous.name}`,
          subtitle: "Previous project",
          category: "project",
          keywords: ["previous", "back", "last", "project", previous.name],
          action: () => {
            void useProjectStore.getState().toggleLastProject();
          },
        });
      }
    }

    for (const project of projects) {
      const subtitle = project.directory
        ? project.directory
        : typeof project.connectionId === "number"
          ? `SSH connection #${project.connectionId}`
          : undefined;
      list.push({
        id: `project.switch.${project.id}`,
        title: `Switch project to ${project.name}`,
        subtitle,
        category: "project",
        keywords: [
          "project",
          "switch",
          project.name,
          project.directory ?? "",
        ],
        action: () => {
          if (project.id !== activeProjectId) {
            void switchProject(project.id);
          }
        },
      });
    }

    if (activeProjectId) {
      if (activeTaskId) {
        list.push({
          id: "task.root",
          title: "Use project root",
          subtitle: "Leave task worktree scope",
          category: "task",
          keywords: ["task", "root", "project", "scope", "worktree"],
          action: () => {
            void switchTask(null);
          },
        });
      }
      for (const task of tasks) {
        list.push({
          id: `task.switch.${task.id}`,
          title: `Switch task to ${task.name}`,
          subtitle: task.branch
            ? `${task.branch}${task.port ? ` · port ${task.port}` : ""}`
            : undefined,
          category: "task",
          keywords: ["task", "switch", "worktree", task.name, task.branch],
          action: () => {
            void switchTask(task.id);
          },
        });
      }
    }

    list.push(
      {
        id: "navigation.project-switcher",
        title: "Open Project Switcher",
        subtitle: "Search projects and agent sessions",
        category: "navigation",
        keywords: ["projects", "sessions", "switcher", "search"],
        shortcut: "Ctrl+Shift+P",
        action: onOpenSwitcher,
      },
      {
        id: "navigation.projects",
        title: "Open Projects",
        subtitle: "Manage project folders",
        category: "navigation",
        keywords: ["projects", "folders", "manage"],
        action: () => onOpenSection("projects"),
      },
      {
        id: "navigation.ssh",
        title: "Open SSH Manager",
        subtitle: "Connections and hosts",
        category: "navigation",
        keywords: ["ssh", "connections", "hosts", "remote"],
        action: () => onOpenSection("ssh"),
      },
      {
        id: "navigation.usage",
        title: "Open Usage",
        subtitle: "Token usage and router analytics",
        category: "navigation",
        keywords: ["usage", "tokens", "cost", "analytics", "router"],
        action: () => onOpenSection("usage"),
      },
      {
        id: "settings.open",
        title: "Open Settings",
        subtitle: "Preferences, terminal, and notifications",
        category: "settings",
        keywords: ["settings", "preferences", "config"],
        action: () => onOpenSection("settings"),
      },
      {
        id: "settings.terminal",
        title: "Open Terminal Settings",
        subtitle: "Fonts, colors, and quick-bar shortcuts",
        category: "settings",
        keywords: ["settings", "terminal", "font", "colors", "shortcuts"],
        action: () => onOpenSection("settings-terminal"),
      },
      {
        id: "settings.transfer",
        title: "Open File Transfer",
        subtitle: "SFTP upload and download",
        category: "settings",
        keywords: ["settings", "file", "transfer", "sftp", "upload", "download"],
        action: () => onOpenSection("settings-transfer"),
      },
    );

    return list;
  }, [
    activeProjectId,
    activeTaskId,
    onOpenSection,
    onOpenSwitcher,
    previousProjectId,
    projects,
    switchProject,
    switchTask,
    tasks,
  ]);

  const groups = useMemo(
    () => groupCommands(commands, query),
    [commands, query],
  );
  const flat = useMemo(() => flattenCommandGroups(groups), [groups]);
  const selectedIndex = clampPaletteIndex(activeIndex, flat.length);
  const flatIndex = useMemo(
    () => new Map(flat.map((command, index) => [command, index])),
    [flat],
  );

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        const total = flat.length;
        const current = clampPaletteIndex(activeIndexRef.current, total);
        setActiveIndex(movePaletteIndex(current, 1, total));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        const total = flat.length;
        const current = clampPaletteIndex(activeIndexRef.current, total);
        setActiveIndex(movePaletteIndex(current, -1, total));
        return;
      }
      if (e.key === "Enter") {
        const command = flat[clampPaletteIndex(activeIndexRef.current, flat.length)];
        if (!command) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
        command.action();
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [flat, onClose, open]);

  useEffect(() => {
    if (!open || selectedIndex < 0) return;
    const row = document.querySelector<HTMLElement>(
      `[data-command-index="${selectedIndex}"]`,
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [open, selectedIndex]);

  if (!open) return null;

  const execute = (command: PaletteCommand) => {
    onClose();
    command.action();
  };

  return (
    <div
      className="fixed inset-0 z-[10100] flex items-start justify-center bg-black/60 px-3 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-neutral-700 bg-neutral-900 shadow-2xl"
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
          <Search size={15} className="shrink-0 text-neutral-500" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Type a command or search…"
            className="min-w-0 flex-1 bg-transparent text-sm text-neutral-100 placeholder-neutral-500 outline-none"
            aria-label="Search commands"
            aria-controls="command-palette-list"
            aria-activedescendant={
              selectedIndex >= 0 ? `command-option-${selectedIndex}` : undefined
            }
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              title="Clear search"
              className="rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
            >
              <X size={12} />
            </button>
          )}
          <kbd className="shrink-0 rounded border border-neutral-700 bg-neutral-800 px-1.5 py-0.5 text-[10px] font-medium text-neutral-400">
            ESC
          </kbd>
        </div>

        <div
          id="command-palette-list"
          role="listbox"
          aria-label="Commands"
          className="min-h-0 max-h-[58vh] overflow-y-auto p-2"
        >
          {flat.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
              <Search size={26} strokeWidth={1} className="text-neutral-700" />
              <p className="text-xs font-medium text-neutral-300">
                No matching commands
              </p>
              <p className="text-[11px] text-neutral-500">
                Try a different keyword, or press ESC to close.
              </p>
            </div>
          ) : (
            groups.map((group) => {
              const GroupIcon = CATEGORY_ICONS[group.category];
              return (
                <div key={group.category} className="mb-2 last:mb-0">
                  <div className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                    <GroupIcon size={10} />
                    <span>{group.label}</span>
                  </div>
                  <div className="space-y-0.5">
                    {group.commands.map((command) => {
                      const index = flatIndex.get(command) ?? -1;
                      const isSelected = index === selectedIndex;
                      const Icon = CATEGORY_ICONS[command.category];
                      return (
                        <button
                          key={command.id}
                          id={`command-option-${index}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          data-command-index={index}
                          onMouseEnter={() => setActiveIndex(index)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => execute(command)}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                            isSelected
                              ? "bg-blue-600/20 text-white"
                              : "text-neutral-300 hover:bg-neutral-800"
                          }`}
                        >
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                              isSelected
                                ? "border-blue-500/40 bg-blue-500/15 text-blue-300"
                                : "border-neutral-800 bg-neutral-950 text-neutral-500"
                            }`}
                          >
                            <Icon size={12} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium">
                              {command.title}
                            </span>
                            {command.subtitle && (
                              <span className="mt-0.5 block truncate text-[11px] text-neutral-500">
                                {command.subtitle}
                              </span>
                            )}
                          </span>
                          {command.shortcut && (
                            <kbd className="shrink-0 rounded border border-neutral-800 bg-neutral-950 px-1.5 py-0.5 text-[10px] text-neutral-500">
                              {command.shortcut}
                            </kbd>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3 border-t border-neutral-800 px-3 py-2 text-[10px] text-neutral-500">
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-neutral-800 px-1">↑↓</kbd>
            navigate
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-neutral-800 px-1">↵</kbd>
            run
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-neutral-800 px-1">esc</kbd>
            close
          </span>
          <span className="ml-auto hidden sm:inline">
            Ctrl/Cmd+K to toggle
          </span>
        </div>
      </div>
    </div>
  );
}
