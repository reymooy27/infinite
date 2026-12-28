import { useState } from "react";
import { LoaderCircle, RotateCcw, X } from "lucide-react";

export type DiffHunk = {
  id: string;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
  additions: number;
  deletions: number;
};

export type DiffFile = {
  path: string;
  oldPath: string | null;
  status: "modified" | "added" | "deleted" | "renamed" | "binary";
  binary: boolean;
  renamed: boolean;
  isNew: boolean;
  isDeleted: boolean;
  headerLines: string[];
  hunks: DiffHunk[];
};

type Props = {
  file: DiffFile | null;
  rawDiff: string;
  staged: boolean;
  untracked: boolean;
  onRevertHunks?: (hunkIds: string[]) => Promise<void> | void;
};

type DisplayLine = {
  kind: "add" | "del" | "ctx" | "meta";
  oldLine: number | null;
  newLine: number | null;
  text: string;
};

function buildDisplayLines(hunk: DiffHunk): DisplayLine[] {
  let oldLine = hunk.oldStart;
  let newLine = hunk.newStart;
  return hunk.lines.map((line) => {
    if (line.startsWith("\\")) {
      return { kind: "meta" as const, oldLine: null, newLine: null, text: line };
    }
    if (line.startsWith("+")) {
      const next = newLine;
      newLine += 1;
      return { kind: "add" as const, oldLine: null, newLine: next, text: line.slice(1) };
    }
    if (line.startsWith("-")) {
      const next = oldLine;
      oldLine += 1;
      return { kind: "del" as const, oldLine: next, newLine: null, text: line.slice(1) };
    }
    const oldNext = oldLine;
    const newNext = newLine;
    oldLine += 1;
    newLine += 1;
    return {
      kind: "ctx" as const,
      oldLine: oldNext,
      newLine: newNext,
      text: line.startsWith(" ") ? line.slice(1) : line,
    };
  });
}

function RawDiffFallback({ diff }: { diff: string }) {
  return (
    <pre className="whitespace-pre font-mono text-[11px] leading-relaxed">
      {diff.split("\n").map((line, index) => {
        let className = "text-neutral-400";
        if (line.startsWith("+") && !line.startsWith("+++")) {
          className = "text-emerald-400";
        } else if (line.startsWith("-") && !line.startsWith("---")) {
          className = "text-rose-400";
        } else if (line.startsWith("@@")) {
          className = "text-sky-400";
        } else if (
          line.startsWith("diff") ||
          line.startsWith("index") ||
          line.startsWith("---") ||
          line.startsWith("+++")
        ) {
          className = "text-neutral-500";
        }
        return (
          <div key={index} className={className}>
            {line || "\u00A0"}
          </div>
        );
      })}
    </pre>
  );
}

function lineTone(kind: DisplayLine["kind"]) {
  switch (kind) {
    case "add":
      return "bg-emerald-500/10 text-emerald-200";
    case "del":
      return "bg-rose-500/10 text-rose-200";
    case "meta":
      return "text-neutral-500 italic";
    default:
      return "text-neutral-300";
  }
}

export default function HunkDiffView({
  file,
  rawDiff,
  staged,
  untracked,
  onRevertHunks,
}: Props) {
  const [confirmingHunkId, setConfirmingHunkId] = useState<string | null>(null);
  const [pendingHunkId, setPendingHunkId] = useState<string | null>(null);

  if (!file) {
    if (rawDiff.trim()) return <RawDiffFallback diff={rawDiff} />;
    return (
      <div className="py-4 text-center text-[11px] text-neutral-500">
        No changes to display
      </div>
    );
  }

  const revertBlockedReason = untracked
    ? "Untracked files cannot be reverted by hunk; discard the file instead"
    : file.binary
      ? "Binary files cannot be reverted by hunk"
      : !onRevertHunks
        ? "Hunk revert is unavailable"
        : null;

  const handleRevert = async (hunkId: string) => {
    if (!onRevertHunks) return;
    setConfirmingHunkId(null);
    setPendingHunkId(hunkId);
    try {
      await onRevertHunks([hunkId]);
    } finally {
      setPendingHunkId(null);
    }
  };

  return (
    <div className="space-y-2">
      {file.binary && (
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 px-2.5 py-1.5 text-[11px] text-neutral-400">
          Binary file{staged ? " (staged)" : ""} — no text hunks to review.
        </div>
      )}
      {revertBlockedReason && !file.binary && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5 text-[10px] text-amber-200/80">
          {revertBlockedReason}
        </div>
      )}
      {file.hunks.length === 0 && !file.binary && (
        <div className="py-2 text-center text-[11px] text-neutral-500">
          No text hunks{file.renamed ? " (file renamed)" : ""}.
        </div>
      )}
      {file.hunks.map((hunk) => {
        const lines = buildDisplayLines(hunk);
        const isPending = pendingHunkId === hunk.id;
        const isConfirming = confirmingHunkId === hunk.id;
        const disabled = Boolean(revertBlockedReason) || pendingHunkId !== null;
        return (
          <div
            key={hunk.id}
            className="overflow-hidden rounded-lg border border-neutral-800 bg-neutral-950/60"
          >
            <div className="flex items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-900/80 px-2 py-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-mono text-[10px] text-sky-300">
                  {hunk.header}
                </span>
                <span className="shrink-0 text-[10px] text-emerald-400">
                  +{hunk.additions}
                </span>
                <span className="shrink-0 text-[10px] text-rose-400">
                  -{hunk.deletions}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {isConfirming ? (
                  <>
                    <span className="text-[10px] text-neutral-400">
                      Revert hunk?
                    </span>
                    <button
                      onClick={() => void handleRevert(hunk.id)}
                      className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20"
                    >
                      Revert
                    </button>
                    <button
                      onClick={() => setConfirmingHunkId(null)}
                      className="rounded p-0.5 text-neutral-500 hover:bg-neutral-800 hover:text-white"
                      title="Cancel"
                    >
                      <X size={11} />
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => setConfirmingHunkId(hunk.id)}
                    disabled={disabled}
                    className="inline-flex items-center gap-1 rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-300 transition-colors hover:border-neutral-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    title={revertBlockedReason ?? "Revert this hunk only"}
                  >
                    {isPending ? (
                      <LoaderCircle size={10} className="animate-spin" />
                    ) : (
                      <RotateCcw size={10} />
                    )}
                    Revert
                  </button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-max font-mono text-[11px] leading-relaxed">
                {lines.map((line, index) => (
                  <div
                    key={index}
                    className={`grid grid-cols-[3rem_3rem_minmax(0,1fr)] ${lineTone(line.kind)}`}
                  >
                    <span className="select-none border-r border-neutral-800/80 px-1 text-right text-[10px] text-neutral-600">
                      {line.oldLine ?? ""}
                    </span>
                    <span className="select-none border-r border-neutral-800/80 px-1 text-right text-[10px] text-neutral-600">
                      {line.newLine ?? ""}
                    </span>
                    <span className="whitespace-pre px-2">
                      {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
                      {line.text || "\u00A0"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
