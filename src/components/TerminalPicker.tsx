import { useEffect, useRef } from "react";
import { Loader2, Settings2, SquareTerminal, X } from "lucide-react";
import type { SSHConnection } from "@/types";

interface TerminalPickerProps {
  open: boolean;
  connections: SSHConnection[];
  loading: boolean;
  onSelect: (connection: SSHConnection) => void;
  onManage: () => void;
  onClose: () => void;
}

export default function TerminalPicker({
  open,
  connections,
  loading,
  onSelect,
  onManage,
  onClose,
}: TerminalPickerProps) {
  const firstRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    firstRef.current?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[10020] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close terminal picker"
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New terminal"
        className="relative z-[10021] w-full max-w-sm rounded-2xl border border-neutral-700 bg-neutral-900/95 p-4 shadow-2xl backdrop-blur-md"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-neutral-100">
              New terminal
            </h2>
            <p className="mt-1 text-xs text-neutral-400">
              Pick the SSH host for this terminal.
            </p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-200 cursor-pointer"
            title="Close"
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          {loading && connections.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-neutral-500">
              <Loader2 size={14} className="animate-spin" />
              Loading connections...
            </div>
          ) : connections.length === 0 ? (
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-4 text-center">
              <p className="text-sm text-neutral-300">No SSH connections yet.</p>
              <p className="mt-1 text-xs text-neutral-500">
                Add one before opening a terminal.
              </p>
            </div>
          ) : (
            connections.map((connection, index) => (
              <button
                key={connection.id}
                ref={index === 0 ? firstRef : undefined}
                onClick={() => onSelect(connection)}
                className="flex w-full items-center gap-3 rounded-xl border border-neutral-700 bg-neutral-800/70 px-3 py-3 text-left transition-colors hover:border-blue-500 hover:bg-neutral-800 cursor-pointer"
              >
                <SquareTerminal size={16} className="shrink-0 text-blue-400" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-neutral-100">
                    {connection.name}
                  </span>
                  <span className="mt-1 block truncate text-xs text-neutral-400">
                    {connection.username}@{connection.host}:{connection.port}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>

        <button
          onClick={onManage}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white cursor-pointer"
        >
          <Settings2 size={13} />
          Manage SSH connections
        </button>
      </div>
    </div>
  );
}