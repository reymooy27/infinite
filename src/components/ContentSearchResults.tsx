import type { ReactNode } from "react";
import { LoaderCircle, Search, Sparkles } from "lucide-react";

export type ContentSearchMatch = {
  line: number;
  column: number;
  text: string;
  match: string;
};

export type ContentSearchFile = {
  path: string;
  matches: ContentSearchMatch[];
};

interface Props {
  query: string;
  files: ContentSearchFile[] | null;
  totalMatches: number;
  truncated: boolean;
  loading: boolean;
  error: string;
  onOpen: (file: ContentSearchFile, match: ContentSearchMatch) => void;
  onAskAgent: (file: ContentSearchFile, match: ContentSearchMatch) => void;
}

function highlightLine(
  text: string,
  match: string,
  column: number,
): ReactNode {
  if (!match) return text;
  let start = Math.max(0, (column || 1) - 1);
  if (text.slice(start, start + match.length) !== match) {
    const index = text.indexOf(match);
    if (index === -1) return text;
    start = index;
  }
  const end = start + match.length;
  return (
    <>
      {start > 0 && <span>{text.slice(0, start)}</span>}
      <mark className="rounded bg-amber-500/25 px-0.5 text-amber-200">
        {text.slice(start, end)}
      </mark>
      {end < text.length && <span>{text.slice(end)}</span>}
    </>
  );
}

export default function ContentSearchResults({
  query,
  files,
  totalMatches,
  truncated,
  loading,
  error,
  onOpen,
  onAskAgent,
}: Props) {
  if (error) {
    return (
      <div className="mx-2 my-2 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-200">
        {error}
      </div>
    );
  }
  if (query.trim().length < 2) {
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-6 text-center text-[11px] text-neutral-500">
        <Search size={18} strokeWidth={1.5} />
        <span>Type at least 2 characters to search file contents</span>
      </div>
    );
  }
  if (loading && !files) {
    return (
      <div className="flex items-center justify-center py-6 text-neutral-500">
        <LoaderCircle size={14} className="animate-spin mr-2" />
        <span className="text-xs">Searching contents...</span>
      </div>
    );
  }
  if (!files || files.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-xs text-neutral-500">
        No content matches
      </div>
    );
  }
  return (
    <div className="space-y-1 px-1 pb-2">
      <div className="flex items-center justify-between px-2 py-1 text-[9px] uppercase tracking-wider text-neutral-600">
        <span>
          {totalMatches} {totalMatches === 1 ? "match" : "matches"} in{" "}
          {files.length} {files.length === 1 ? "file" : "files"}
        </span>
        {loading && <LoaderCircle size={10} className="animate-spin" />}
      </div>
      {truncated && (
        <div className="mx-1 rounded border border-amber-500/20 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200/80">
          Showing the first {totalMatches} matches. Narrow your search to see
          more.
        </div>
      )}
      {files.map((file) => {
        const first = file.matches[0];
        return (
          <div
            key={file.path}
            className="overflow-hidden rounded-md border border-neutral-800/70 bg-neutral-900/40"
          >
            <button
              type="button"
              onClick={() => first && onOpen(file, first)}
              className="flex w-full items-center gap-1.5 border-b border-neutral-800/70 bg-neutral-900/70 px-2 py-1 text-left text-[11px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white"
              title={file.path}
            >
              <span className="min-w-0 flex-1 truncate font-mono">
                {file.path}
              </span>
              <span className="shrink-0 rounded bg-neutral-800 px-1 text-[9px] text-neutral-400">
                {file.matches.length}
              </span>
            </button>
            {file.matches.map((match, index) => (
              <div
                key={`${match.line}:${match.column}:${index}`}
                className="group flex items-start gap-1 border-b border-neutral-800/40 last:border-b-0 hover:bg-neutral-800/50"
              >
                <button
                  type="button"
                  onClick={() => onOpen(file, match)}
                  className="flex min-w-0 flex-1 items-start gap-2 px-2 py-1 text-left"
                  title={`${file.path}:${match.line}:${match.column}\n${match.text}`}
                >
                  <span className="w-8 shrink-0 text-right font-mono text-[10px] text-neutral-600 group-hover:text-neutral-400">
                    {match.line}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-neutral-400 group-hover:text-neutral-200">
                    {highlightLine(match.text, match.match, match.column)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onAskAgent(file, match)}
                  title="Add match to agent chat"
                  aria-label={`Add match in ${file.path} line ${match.line} to agent chat`}
                  className="mr-1 mt-0.5 rounded p-1 text-neutral-600 hover:bg-sky-500/10 hover:text-sky-300"
                >
                  <Sparkles size={11} />
                </button>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
