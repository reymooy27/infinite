// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import SettingsPanel from "./SettingsPanel";
import type { TransferRequest } from "@/stores/useFileTransferStore";

interface SettingsSidebarProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenSection?: (section: string) => void;
  transferRequest?: TransferRequest | null;
  onTransferConsumed?: () => void;
}

export default function SettingsSidebar({
  isOpen,
  onOpenChange,
  onOpenSection,
  transferRequest,
  onTransferConsumed,
}: SettingsSidebarProps) {
  const [page, setPage] = useState<"root" | "terminal" | "transfer">("root");
  const [activeTransfer, setActiveTransfer] = useState<TransferRequest | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) setPage("root");
  }, [isOpen]);

  useEffect(() => {
    if (!transferRequest) return;
    setActiveTransfer(transferRequest);
    setPage("transfer");
    onTransferConsumed?.();
  }, [transferRequest, onTransferConsumed]);

  useEffect(() => {
    if (!isOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onOpenChange]);

  if (!isOpen) return null;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Settings"
      className="fixed top-0 right-0 bottom-0 z-[10002] w-80 max-w-[85vw] bg-neutral-900 border-l border-neutral-700 shadow-2xl flex flex-col animate-[slideInRight_0.12s_ease-out]"
    >
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-neutral-800 shrink-0">
        <div className="flex items-center gap-1.5">
          {page !== "root" && (
            <button
              onClick={() => setPage("root")}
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
            {page === "root" ? "Settings" : page === "terminal" ? "Terminal" : "File Transfer"}
          </h2>
        </div>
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
      <div className="flex-1 min-h-0 overflow-y-auto">
        <SettingsPanel
          currentPage={page}
          onOpenTerminal={() => setPage("terminal")}
          onOpenTransfer={() => {
            setActiveTransfer(null);
            setPage("transfer");
          }}
          onOpenSection={onOpenSection}
          transferRequest={activeTransfer}
        />
      </div>
    </div>
  );
}