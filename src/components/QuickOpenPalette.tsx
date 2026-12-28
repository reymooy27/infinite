// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileCode2, LoaderCircle, Search, X } from "lucide-react";
import {
  filterQuickOpenCandidates,
  moveQuickOpenIndex,
  quickOpenSuggestions,
  type QuickOpenCandidate,
} from "@/lib/editorTabs";

interface QuickOpenPaletteProps {
  open: boolean;
  projectId: string | null;
  connectionId?: number;
  recentPaths: string[];
  openPaths: string[];
  onSelect: (path: string) => void;
  onClose: () => void;
}

export default function QuickOpenPalette({
  open,
  projectId,
  connectionId,
  recentPaths,
  openPaths,
  onSelect,
  onClose,
}: QuickOpenPaletteProps) {
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<QuickOpenCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);

  const suggestions = useMemo(
    () => quickOpenSuggestions(recentPaths, openPaths),
    [recentPaths, openPaths],
  );

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setEntries([]);
    setError("");
    setIndex(0);
    setLoading(false);
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!projectId || trimmed.length < 2) {
      requestIdRef.current += 1;
      setEntries([]);
      setLoading(false);
      setError("");
      return;
    }
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError("");
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: trimmed });
      if (connectionId) params.set("connectionId", String(connectionId));
      fetch(
        `/api/projects/${projectId}/files/search?${params.toString()}`,
      )
        .then((res) => res.json().then((body) => ({ ok: res.ok, body })))
        .then(({ ok, body }) => {
          if (requestId !== requestIdRef.current) return;
          if (!ok) throw new Error(body?.error || "Search failed");
          setEntries(Array.isArray(body.entries) ? body.entries : []);
        })
        .catch((err) => {
          if (requestId !== requestIdRef.current) return;
          setEntries([]);
          setError(err instanceof Error ? err.message : "Search failed");
        })
        .finally(() => {
          if (requestId !== requestIdRef.current) return;
          setLoading(false);
        });
    }, 120);
    return () => clearTimeout(timer);
  }, [open, projectId, connectionId, query]);

  const results = useMemo(() => {
    const trimmed = query.trim();
    const source = trimmed.length < 2 ? suggestions : entries;
    return filterQuickOpenCandidates(source, trimmed);
  }, [entries, query, suggestions]);

  useEffect(() => {
    setIndex((current) =>
      results.length === 0 ? 0 : Math.min(current, results.length - 1),
    );
  }, [results.length]);

  if (!open) return null;

  const choose = (candidate: QuickOpenCandidate | undefined) => {
    if (!candidate) return;
    onSelect(candidate.path);
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[10080] flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-sm">
      <button
        type="button"
        aria-label="Close quick open"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-label="Quick open file"
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-xl border border-neutral-700 bg-neutral-950 shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
          <Search size={14} className="shrink-0 text-neutral-500" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((current) =>
                  moveQuickOpenIndex(current, 1, results.length),
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((current) =>
                  moveQuickOpenIndex(current, -1, results.length),
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(results[index]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }
            }}
            placeholder="Search files by name or path…"
            aria-label="Quick open file search"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-neutral-100 outline-none placeholder:text-neutral-600"
          />
          {loading && (
            <LoaderCircle
              size={13}
              className="animate-spin text-neutral-500"
            />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick open"
            className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            <X size={12} />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-1.5">
          {error ? (
            <p className="px-2.5 py-3 text-[11px] text-rose-300">{error}</p>
          ) : results.length === 0 ? (
            <p className="px-2.5 py-4 text-center text-[11px] text-neutral-500">
              {query.trim().length > 0 && query.trim().length < 2
                ? "Type at least 2 characters to search files."
                : loading
                  ? "Searching…"
                  : query.trim().length === 0
                    ? "No recent files. Start typing to search the project."
                    : "No matching files."}
            </p>
          ) : (
            <>
              {query.trim().length < 2 && (
                <p className="px-2.5 pb-1 pt-0.5 text-[9px] uppercase tracking-wider text-neutral-600">
                  Recent and open
                </p>
              )}
              {results.map((candidate, itemIndex) => {
                const active = itemIndex === index;
                const name = candidate.name ?? candidate.path.split("/").pop();
                const dir = candidate.path.includes("/")
                  ? candidate.path.slice(0, candidate.path.lastIndexOf("/"))
                  : "";
                return (
                  <button
                    key={candidate.path}
                    type="button"
                    onMouseEnter={() => setIndex(itemIndex)}
                    onClick={() => choose(candidate)}
                    className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors ${
                      active
                        ? "bg-sky-500/15 text-white"
                        : "text-neutral-300 hover:bg-neutral-800/70"
                    }`}
                  >
                    <FileCode2
                      size={12}
                      className="shrink-0 text-neutral-500"
                    />
                    <span className="min-w-0 flex-1 truncate text-[12px]">
                      {name}
                    </span>
                    {dir && (
                      <span className="max-w-[55%] truncate font-mono text-[10px] text-neutral-500">
                        {dir}
                      </span>
                    )}
                  </button>
                );
              })}
            </>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-neutral-800 px-3 py-1.5 text-[9px] text-neutral-600">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
