// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, GitBranch, Plus, Trash2 } from "lucide-react";
import { useProjectStore } from "@/stores/useProjectStore";

// Scope picker for the agent workspace: "Project root" or a task's worktree.
// A task is an isolated branch+directory; picking one re-keys every agent API
// call (sessions, serve, history) to the worktree.
export default function TaskSwitcher() {
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const tasks = useProjectStore((s) => s.tasks);
  const activeTaskId = useProjectStore((s) => s.activeTaskId);
  const switchTask = useProjectStore((s) => s.switchTask);
  const createTask = useProjectStore((s) => s.createTask);
  const deleteTask = useProjectStore((s) => s.deleteTask);

  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  const activeTask = tasks.find((t) => t.id === activeTaskId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, [open]);

  if (!activeProjectId) return null;

  const submitCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    try {
      const task = await createTask(activeProjectId, trimmed);
      if (task) {
        await switchTask(task.id);
        setName("");
        setCreating(false);
        setOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create task");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (task) => {
    if (busy) return;
    const dirty = !window.confirm(
      `Delete task "${task.name}"? Its worktree is removed; uncommitted changes block deletion.`,
    );
    if (dirty) return;
    setBusy(true);
    setError("");
    let err = await deleteTask(activeProjectId, task.id);
    if (err && /--force|modified|untracked/i.test(err)) {
      if (window.confirm(`Worktree has uncommitted changes. Force delete it?\n\n${err}`)) {
        err = await deleteTask(activeProjectId, task.id, true);
      }
    }
    if (err) setError(err);
    setBusy(false);
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={
          activeTask
            ? `${activeTask.name} — ${activeTask.branch}${activeTask.port ? ` · port ${activeTask.port}` : ""}`
            : "Project root"
        }
        className={`flex min-w-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] transition-colors cursor-pointer ${
          activeTask
            ? "border-indigo-700 bg-indigo-950/60 text-indigo-200 hover:bg-indigo-950"
            : "border-neutral-800 text-neutral-300 hover:bg-neutral-800 hover:text-white"
        }`}
      >
        <GitBranch size={11} className="shrink-0" />
        <span className="max-w-24 truncate sm:max-w-36">
          {activeTask ? activeTask.name : "Project root"}
        </span>
        <ChevronDown size={10} className="shrink-0 opacity-60" />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-[10005] mt-1 w-64 rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl">
          <div className="max-h-64 overflow-y-auto p-1.5">
            <button
              type="button"
              onClick={() => {
                void switchTask(null);
                setOpen(false);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-neutral-800 cursor-pointer ${
                activeTaskId ? "text-neutral-400" : "text-neutral-100"
              }`}
            >
              <GitBranch size={12} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">Project root</span>
              {!activeTaskId && <Check size={12} className="shrink-0 text-indigo-300" />}
            </button>
            {tasks.map((t) => (
              <div
                key={t.id}
                className={`group flex items-center rounded-lg hover:bg-neutral-800 ${
                  activeTaskId === t.id ? "bg-neutral-800/70" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    void switchTask(t.id);
                    setOpen(false);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-xs text-neutral-100 cursor-pointer"
                >
                  <GitBranch size={12} className="shrink-0 text-indigo-300" />
                  <span className="min-w-0 flex-1 truncate">
                    {t.name}
                    <span className="block truncate font-mono text-[10px] text-neutral-500">
                      {t.branch}
                      {t.port ? ` · :${t.port}` : ""}
                    </span>
                  </span>
                  {activeTaskId === t.id && <Check size={12} className="shrink-0 text-indigo-300" />}
                </button>
                <button
                  type="button"
                  onClick={() => void remove(t)}
                  disabled={busy}
                  title="Delete task"
                  className="mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-neutral-500 hover:bg-neutral-700 hover:text-rose-300 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {tasks.length === 0 && (
              <div className="px-2 py-1.5 text-[11px] text-neutral-500">No tasks yet.</div>
            )}
          </div>
          <div className="border-t border-neutral-800 p-1.5">
            {creating ? (
              <div className="flex flex-col gap-1.5">
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void submitCreate();
                    if (e.key === "Escape") setCreating(false);
                  }}
                  placeholder="Task name (e.g. fix login bug)"
                  disabled={busy}
                  className="w-full rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-100 outline-none focus:border-indigo-600"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void submitCreate()}
                    disabled={busy || !name.trim()}
                    className="flex-1 rounded-md bg-indigo-600 px-2 py-1 text-xs text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer"
                  >
                    {busy ? "Creating…" : "Create worktree"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreating(false);
                      setError("");
                    }}
                    className="rounded-md border border-neutral-700 px-2 py-1 text-xs text-neutral-300 hover:bg-neutral-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-neutral-300 hover:bg-neutral-800 hover:text-white cursor-pointer"
              >
                <Plus size={12} /> New task
              </button>
            )}
            {error && <p className="mt-1.5 px-1 text-[11px] text-rose-300">{error}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
