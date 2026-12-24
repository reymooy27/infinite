// @ts-nocheck

import { useCallback, useEffect, useRef, useState } from "react";
import SSHPanel from "./SSHPanel";
import SettingsPanel from "./SettingsPanel";
import ProjectsPanel from "./ProjectsPanel";
import UsagePanel from "./UsagePanel";

type SidebarPage =
  | "projects"
  | "ssh"
  | "usage"
  | "settings"
  | "settings-terminal"
  | "settings-transfer";

export default function Sidebar({
  openSection,
  onOpenSectionConsumed,
  onBackToSettings,
}: {
  openSection?: string | null;
  onOpenSectionConsumed?: () => void;
  onBackToSettings?: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activePage, setActivePage] = useState<SidebarPage>("projects");
  const sheetRef = useRef<HTMLDivElement>(null);

  const isSidebarPage = (value: string): value is SidebarPage =>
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
    setActivePage("projects");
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
    activePage === "projects"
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
    if (activePage === "ssh" && onBackToSettings) {
      handleClose();
      onBackToSettings();
      return;
    }
    handleClose();
  };

  return (
    <>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={handleClose}
          className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/70 p-3 md:p-6"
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
