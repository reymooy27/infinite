// @ts-nocheck
import { ChevronLeft, Folder, Loader2, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRemoteDirectory } from "@/hooks/useRemoteDirectory";
import { useProjectStore } from "@/stores/useProjectStore";
import type { SSHConnection } from "@/types";

function nameFromPath(value: string): string {
  return value.replace(/\/+$/, "").split("/").filter(Boolean).pop() ?? "";
}

export default function ProjectSetupModal({
  connection,
  onClose,
  onEnter,
  onCreate,
}: {
  connection: SSHConnection;
  onClose: () => void;
  onEnter: (projectId: string) => void;
  onCreate: (directory: string, name: string) => void;
}) {
  const projects = useProjectStore((s) => s.projects).filter(
    (p) => p.connectionId === connection.id && p.directory,
  );
  const { currentPath, parentPath, entries, loading, error, list } =
    useRemoteDirectory(connection.id, true);
  const [pathInput, setPathInput] = useState("");

  useEffect(() => {
    setPathInput(currentPath);
  }, [currentPath]);

  const dirs = entries.filter((e) => e.isDirectory);
  const matched = projects.find((p) => p.directory === currentPath);

  return createPortal(
    <div data-overlay-layer className="fixed inset-0 z-[10001] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-neutral-900 border border-neutral-700 rounded-xl shadow-2xl w-[28rem] max-w-[calc(100vw-2rem)] flex flex-col max-h-[80vh]">
        <div className="flex items-center justify-between px-5 py-3 border-b border-neutral-800">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white">Set up project</h2>
            <p className="text-xs text-neutral-500 truncate">
              {connection.username}@{connection.host}:{connection.port}
            </p>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 text-neutral-400 hover:text-neutral-200 cursor-pointer"
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
          {projects.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                Projects on this connection
              </div>
              {projects.map((p) => (
                <button
                  key={p.id}
                  onClick={() => onEnter(p.id)}
                  className="flex items-center gap-2 px-3 py-2 bg-neutral-800 hover:bg-neutral-700 rounded-md text-left cursor-pointer transition-colors"
                >
                  <Folder size={14} className="shrink-0 text-amber-400" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-neutral-200 truncate">{p.name}</span>
                    <span className="block text-[11px] text-neutral-500 font-mono truncate">
                      {p.directory}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Pick a folder on the server
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => parentPath && list(parentPath)}
                disabled={!parentPath || loading}
                className="shrink-0 w-8 h-8 flex items-center justify-center bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 rounded-md cursor-pointer transition-colors"
                title="Up"
              >
                <ChevronLeft size={16} className="text-neutral-200" />
              </button>
              <input
                type="text"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && list(pathInput)}
                placeholder={currentPath}
                className="flex-1 h-8 px-3 bg-neutral-800 border border-neutral-600 rounded-md text-xs text-neutral-200 placeholder-neutral-500 outline-none focus:border-blue-500 font-mono"
              />
              <button
                onClick={() => list(pathInput)}
                className="shrink-0 h-8 px-3 bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 rounded-md text-xs text-neutral-200 cursor-pointer transition-colors"
              >
                Go
              </button>
            </div>
            <div className="text-[11px] text-neutral-500 font-mono truncate">{currentPath}</div>

            <div className="flex flex-col min-h-[8rem] max-h-56 overflow-y-auto rounded-md border border-neutral-800">
              {loading ? (
                <div className="flex-1 flex items-center justify-center py-6">
                  <Loader2 size={16} className="animate-spin text-neutral-500" />
                </div>
              ) : error ? (
                <div className="px-3 py-3 text-xs text-red-400">{error}</div>
              ) : dirs.length === 0 ? (
                <div className="px-3 py-3 text-xs text-neutral-500">No subfolders here</div>
              ) : (
                dirs.map((e) => (
                  <button
                    key={e.path}
                    onClick={() => list(e.path)}
                    className="flex items-center gap-2 px-3 py-2 hover:bg-neutral-800 text-left cursor-pointer transition-colors"
                  >
                    <Folder size={14} className="shrink-0 text-amber-400" />
                    <span className="text-xs text-neutral-200 truncate">{e.name}</span>
                  </button>
                ))
              )}
            </div>

            {matched ? (
              <button
                onClick={() => onEnter(matched.id)}
                className="h-9 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-md cursor-pointer transition-colors"
              >
                Open project “{matched.name}”
              </button>
            ) : (
              <button
                onClick={() => onCreate(currentPath, nameFromPath(currentPath) || connection.name)}
                disabled={loading}
                className="h-9 flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-neutral-700 disabled:text-neutral-500 text-white text-sm font-medium rounded-md cursor-pointer transition-colors"
              >
                <Plus size={14} />
                Create project in this folder
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
