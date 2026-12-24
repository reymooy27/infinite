// @ts-nocheck

import { useCallback, useEffect, useRef, useState } from "react";
import SSHPanel from "./SSHPanel";
import SettingsPanel from "./SettingsPanel";
import ProjectsPanel from "./ProjectsPanel";
import UsagePanel from "./UsagePanel";
import { useProjectStore } from "@/stores/useProjectStore";

type SidebarPage =
  | "root"
  | "projects"
  | "ssh"
  | "usage"
  | "settings"
  | "settings-terminal"
  | "settings-transfer";

const ROOT_ITEMS = [
  {
    id: "projects",
    label: "Projects",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V7z" />
      </svg>
    ),
  },
  {
    id: "ssh",
    label: "SSH Manager",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 17l6-6-6-6" />
        <path d="M10 17l6-6-6-6" />
      </svg>
    ),
  },
  {
    id: "usage",
    label: "Usage",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 3v18h18" />
        <path d="M7 15l4-4 3 3 5-7" />
      </svg>
    ),
  },
  {
    id: "settings",
    label: "Settings",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33h.01A1.65 1.65 0 009 3.09V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51h.01a1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.01a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
      </svg>
    ),
  },
] as const;

export default function Sidebar({
  openSection,
  onOpenSectionConsumed,
}: {
  openSection?: string | null;
  onOpenSectionConsumed?: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activePage, setActivePage] = useState<SidebarPage>("root");
  const activeProjectName = useProjectStore((s) => {
    const p = s.projects.find((p) => p.id === s.activeProjectId);
    return p?.name ?? null;
  });
  const sheetRef = useRef<HTMLDivElement>(null);

  const isSidebarPage = (value: string): value is SidebarPage =>
    value === "root" ||
    value === "projects" ||
    value === "ssh" ||
    value === "usage" ||
    value === "settings" ||
    value === "settings-terminal" ||
    value === "settings-transfer";

  // Open to a specific section on external request
  useEffect(() => {
    if (openSection && isSidebarPage(openSection)) {
      const frame = requestAnimationFrame(() => {
        setActivePage(openSection);
        setIsOpen(true);
        onOpenSectionConsumed?.();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [openSection, onOpenSectionConsumed]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    setActivePage("root");
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDownOutside = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.("[data-overlay-layer]")) return;
      if (sheetRef.current && !sheetRef.current.contains(target as Node)) {
        handleClose();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };

    document.addEventListener("mousedown", handlePointerDownOutside, true);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDownOutside, true);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [handleClose, isOpen]);

    const title =
    activePage === "root"
      ? "Menu"
      : activePage === "projects"
        ? "Projects"
        : activePage === "ssh"
          ? "SSH Manager"
          : activePage === "usage"
            ? "Usage"
            : activePage === "settings"
              ? "Settings"
              : activePage === "settings-transfer"
                ? "File Transfer"
                : "Terminal";

  const handleBack = () => {
    if (
      activePage === "settings-terminal" ||
      activePage === "settings-transfer"
    ) {
      setActivePage("settings");
      return;
    }
    if (activePage === "ssh" || activePage === "usage" || activePage === "settings" || activePage === "projects") {
      setActivePage("root");
    }
  };

  return (
    <>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={handleClose}
          className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm md:p-6"
        >
          <button
            type="button"
            aria-label="Close modal"
            className="absolute inset-0"
            onClick={handleClose}
          />
          <div
            ref={sheetRef}
            onClick={(event) => event.stopPropagation()}
            className="relative flex h-full max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950 shadow-2xl"
          >
              <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3 shrink-0">
                <div className="flex items-center gap-1.5">
                  {activePage !== "root" && (
                    <button
                      onClick={handleBack}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 transition-colors cursor-pointer hover:bg-neutral-800 hover:text-neutral-200"
                      title="Back"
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
                        <path d="M15 18l-6-6 6-6" />
                      </svg>
                    </button>
                  )}
                  <h2 className="text-[13px] font-semibold text-neutral-200">
                    {title}
                  </h2>
                </div>
                <button
                  onClick={handleClose}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 transition-colors cursor-pointer hover:bg-neutral-800 hover:text-neutral-200"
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
              <div className="min-h-0 flex-1 overflow-y-auto">
                {activePage === "root" && (
                  <div className="p-2.5">
                    <div className="space-y-1.5">
                      {ROOT_ITEMS.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => setActivePage(item.id)}
                          className="flex w-full items-center justify-between rounded-lg border border-neutral-700 bg-neutral-800/70 px-3 py-2.5 text-left transition-colors cursor-pointer hover:border-neutral-600 hover:bg-neutral-800"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="scale-90 text-neutral-300">
                              {item.icon}
                            </span>
                            <div className="flex flex-col">
                              <span className="text-[13px] font-medium text-neutral-100">
                                {item.label}
                              </span>
                              {item.id === "projects" && activeProjectName && (
                                <span className="text-[11px] text-neutral-500">
                                  {activeProjectName}
                                </span>
                              )}
                            </div>
                          </div>
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="shrink-0 text-neutral-500"
                          >
                            <path d="M9 18l6-6-6-6" />
                          </svg>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {activePage === "projects" && <ProjectsPanel />}
                {activePage === "ssh" && <SSHPanel />}
                {activePage === "usage" && <UsagePanel />}
                {(activePage === "settings" ||
                  activePage === "settings-terminal" ||
                  activePage === "settings-transfer") && (
                  <SettingsPanel
                    currentPage={
                      activePage === "settings-terminal"
                        ? "terminal"
                        : activePage === "settings-transfer"
                          ? "transfer"
                          : "root"
                    }
                    onOpenTerminal={() => setActivePage("settings-terminal")}
                    onOpenTransfer={() => setActivePage("settings-transfer")}
                    onOpenSection={(section) => {
                      if (isSidebarPage(section)) setActivePage(section);
                    }}
                  />
                )}
              </div>
            </div>
          </div>
      )}
    </>
  );
}
