// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  Pencil,
  Pin,
  Plus,
  Search,
  Send,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { getPref, setPref } from "@/lib/prefs";
import {
  buildMemoryContext,
  createMemoryEntry,
  deleteMemoryEntry,
  normalizeMemoryEntries,
  searchMemoryEntries,
  summarizeMemory,
  togglePinnedMemory,
  updateMemoryEntry,
  type MemoryEntry,
} from "@/lib/projectMemory";

interface ProjectMemoryPanelProps {
  projectId: string | null;
  onClose?: () => void;
}

function relativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export default function ProjectMemoryPanel({
  projectId,
  onClose,
}: ProjectMemoryPanelProps) {
  const storageKey = `project-memory:${projectId ?? "none"}`;
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [tags, setTags] = useState("");
  const [pinned, setPinned] = useState(false);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    setEntries(normalizeMemoryEntries(getPref<unknown>(storageKey, [])));
    setQuery("");
    setFormOpen(false);
    setEditingId(null);
    setTitle("");
    setContent("");
    setTags("");
    setPinned(false);
    setFeedback("");
  }, [projectId, storageKey]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);

  const summary = useMemo(() => summarizeMemory(entries), [entries]);
  const filtered = useMemo(
    () => searchMemoryEntries(entries, query),
    [entries, query],
  );

  const applyEntries = (next: MemoryEntry[]) => {
    setEntries(next);
    if (projectId) setPref(storageKey, next);
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setContent("");
    setTags("");
    setPinned(false);
    setFormOpen(false);
  };

  const openAdd = () => {
    resetForm();
    setFormOpen(true);
  };

  const openEdit = (entry: MemoryEntry) => {
    setEditingId(entry.id);
    setTitle(entry.title);
    setContent(entry.content);
    setTags(entry.tags.join(", "));
    setPinned(entry.pinned);
    setFormOpen(true);
    setFeedback("");
  };

  const saveForm = () => {
    if (!projectId) return;
    if (!title.trim() && !content.trim()) return;
    const now = Date.now();
    if (editingId) {
      applyEntries(
        updateMemoryEntry(
          entries,
          editingId,
          { title, content, tags, pinned },
          now,
        ),
      );
      setFeedback("Memory updated");
    } else {
      const entry = createMemoryEntry(
        { title, content, tags, pinned },
        now,
      );
      if (!entry) return;
      applyEntries([entry, ...entries]);
      setFeedback("Memory saved");
    }
    resetForm();
  };

  const removeEntry = (entry: MemoryEntry) => {
    if (!window.confirm(`Delete memory "${entry.title}"?`)) return;
    applyEntries(deleteMemoryEntry(entries, entry.id));
    if (editingId === entry.id) resetForm();
    setFeedback("Memory deleted");
  };

  const copyContext = async () => {
    const context = buildMemoryContext(entries);
    if (!context) return;
    try {
      await navigator.clipboard.writeText(context);
      setFeedback("Context copied");
    } catch {
      setFeedback("Could not copy context");
    }
  };

  const useInAgent = () => {
    const context = buildMemoryContext(entries);
    if (!context) return;
    window.dispatchEvent(
      new CustomEvent("infinite-agent-context", { detail: context }),
    );
    setFeedback("Added to agent prompt");
  };

  if (!projectId) return null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-neutral-900">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-neutral-800 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BookOpen size={14} className="text-neutral-400" />
            <h2 className="text-[13px] font-medium text-neutral-100">
              Project memory
            </h2>
            {summary.total > 0 && (
              <span className="text-[10px] text-neutral-500">
                {summary.total} {summary.total === 1 ? "note" : "notes"}
                {summary.pinned > 0 ? ` · ${summary.pinned} pinned` : ""}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-neutral-500">
            Durable decisions, gotchas, and context for this project. Saved across sessions.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Close project memory"
            aria-label="Close project memory"
            className="shrink-0 cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="shrink-0 border-b border-neutral-800 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative min-w-[10rem] flex-1">
            <Search
              size={12}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memory…"
              aria-label="Search project memory"
              className="w-full rounded-md border border-neutral-700 bg-neutral-950 py-1.5 pl-7 pr-2.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
            />
          </div>
          <button
            type="button"
            onClick={() => void copyContext()}
            disabled={entries.length === 0}
            title="Copy all memory as markdown"
            className="flex cursor-pointer items-center gap-1.5 rounded-md border border-neutral-700 px-2.5 py-1.5 text-[11px] text-neutral-300 transition-colors hover:border-neutral-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Copy size={11} />
            Copy
          </button>
          <button
            type="button"
            onClick={useInAgent}
            disabled={entries.length === 0}
            title="Append all memory context to the agent prompt"
            className="flex cursor-pointer items-center gap-1.5 rounded-md border border-neutral-700 px-2.5 py-1.5 text-[11px] text-neutral-300 transition-colors hover:border-neutral-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send size={11} />
            Use in agent
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="flex cursor-pointer items-center gap-1.5 rounded-md bg-sky-600 px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-sky-500"
          >
            <Plus size={11} />
            Add memory
          </button>
        </div>
        {feedback && (
          <div className="mt-2 flex items-center gap-1.5 text-[10px] text-emerald-300">
            <Check size={11} />
            {feedback}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        <div className="flex flex-col gap-2.5">
          {formOpen && (
            <div
              className="rounded-lg border border-neutral-700 bg-neutral-950/70 p-2.5"
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  saveForm();
                }
              }}
            >
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[12px] font-medium text-neutral-100">
                  {editingId ? "Edit memory" : "New memory"}
                </h3>
                <button
                  type="button"
                  onClick={resetForm}
                  aria-label="Cancel memory form"
                  className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
                >
                  <X size={12} />
                </button>
              </div>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title (e.g. Auth flow)"
                aria-label="Memory title"
                autoFocus
                className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[12px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
              />
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Details, decisions, commands, gotchas…"
                aria-label="Memory content"
                rows={4}
                className="mt-1.5 w-full resize-y rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[12px] leading-relaxed text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <div className="flex min-w-[10rem] flex-1 items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5">
                  <Tag size={11} className="shrink-0 text-neutral-500" />
                  <input
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="Tags, comma separated"
                    aria-label="Memory tags"
                    className="min-w-0 flex-1 bg-transparent text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-neutral-300">
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={(e) => setPinned(e.target.checked)}
                    className="accent-sky-500"
                  />
                  Pin
                </label>
                <button
                  type="button"
                  onClick={saveForm}
                  disabled={!title.trim() && !content.trim()}
                  className="ml-auto cursor-pointer rounded-md bg-sky-600 px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {editingId ? "Update" : "Save"}
                </button>
              </div>
              <div className="mt-1.5 text-[10px] text-neutral-600">
                Tip: Ctrl/Cmd+Enter inside a field or click {editingId ? "Update" : "Save"}.
              </div>
            </div>
          )}

          {entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-neutral-500">
              <BookOpen size={28} strokeWidth={1} />
              <p className="text-xs text-neutral-300">No project memories yet</p>
              <p className="max-w-xs text-[11px] text-neutral-500">
                Capture architecture decisions, commands, and conventions so they are easy to reuse.
              </p>
              <button
                type="button"
                onClick={openAdd}
                className="mt-1 flex cursor-pointer items-center gap-1.5 rounded-md bg-neutral-800 px-3 py-1.5 text-[11px] text-neutral-200 transition-colors hover:bg-neutral-700 hover:text-white"
              >
                <Plus size={11} />
                Add first memory
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-[11px] text-neutral-500">
              No memories match “{query.trim()}”.
            </div>
          ) : (
            filtered.map((entry) => (
              <article
                key={entry.id}
                className={`rounded-lg border p-2.5 transition-colors ${
                  entry.pinned
                    ? "border-amber-500/30 bg-amber-500/[0.04]"
                    : "border-neutral-800 bg-neutral-950/60"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="break-words text-[12px] font-medium text-neutral-100">
                        {entry.title}
                      </h3>
                      {entry.pinned && (
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] text-amber-200">
                          Pinned
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] text-neutral-600">
                      Updated {relativeTime(entry.updatedAt)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        applyEntries(togglePinnedMemory(entries, entry.id, Date.now()))
                      }
                      title={entry.pinned ? "Unpin memory" : "Pin memory"}
                      aria-label={entry.pinned ? "Unpin memory" : "Pin memory"}
                      className={`cursor-pointer rounded p-1 transition-colors hover:bg-neutral-800 ${
                        entry.pinned
                          ? "text-amber-300"
                          : "text-neutral-500 hover:text-white"
                      }`}
                    >
                      <Pin size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(entry)}
                      title="Edit memory"
                      aria-label="Edit memory"
                      className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
                    >
                      <Pencil size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeEntry(entry)}
                      title="Delete memory"
                      aria-label="Delete memory"
                      className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-rose-300"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
                {entry.content && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-neutral-300">
                    {entry.content}
                  </p>
                )}
                {entry.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {entry.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-400"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
