import { memo, useMemo, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import hljs from "highlight.js/lib/common";
import "highlight.js/styles/github-dark.css";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  FileText,
  ListChecks,
  Loader2,
  Minimize2,
  SquarePen,
} from "lucide-react";
import { useCodeEditorStore } from "@/stores/useCodeEditorStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import {
  FILE_PATH_RE,
  ocErrorMessage,
  type OcMessageEntry,
  type OcPart,
  type SessionFileDiff,
} from "@/apps/opencode-parts";

export function trimToProject(file: string, root: string): string {
  if (!root) return file;
  const normalizedRoot = root.replace(/\/+$/, "");
  if (file.startsWith(normalizedRoot + "/")) {
    return file.slice(normalizedRoot.length + 1);
  }
  const lastSegment = normalizedRoot.split("/").pop();
  if (lastSegment && file.includes(`/${lastSegment}/`)) {
    return file.slice(file.indexOf(`/${lastSegment}/`) + 1);
  }
  return file;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function PatchView({ patch }: { patch: string }) {
  return (
    <pre className="overflow-x-auto border-t border-neutral-800 font-mono text-[11px] leading-[1.5]">
      {patch.split("\n").map((line, i) => {
        const cls =
          line.startsWith("+") && !line.startsWith("+++")
            ? "bg-emerald-500/10 text-emerald-300"
            : line.startsWith("-") && !line.startsWith("---")
              ? "bg-rose-500/10 text-rose-300"
              : line.startsWith("@@")
                ? "text-sky-300"
                : "text-neutral-400";
        return (
          <div key={i} className={`whitespace-pre px-2 ${cls}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

export function ReasoningPart({ part }: { part: OcPart }) {
  if (!part.text) return null;
  return (
    <div className="min-w-0 select-text">
      <div className="text-[10px] uppercase tracking-wider text-neutral-600">Reasoning</div>
      <div className="whitespace-pre-wrap break-words text-xs italic leading-relaxed text-neutral-500">
        {part.text}
      </div>
    </div>
  );
}

export function ToolPartView({ part }: { part: OcPart }) {
  const [open, setOpen] = useState(false);
  const state = part.state;
  const status = state?.status;
  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-[11px] text-neutral-400 transition-colors hover:bg-neutral-800/50 hover:text-neutral-200 cursor-pointer"
      >
        <ChevronRight
          size={11}
          className={`shrink-0 text-neutral-600 transition-transform ${open ? "rotate-90" : ""}`}
        />
        <span className="shrink-0 font-mono text-neutral-200">{part.tool}</span>
        {status === "pending" && (
          <span className="h-2 w-2 shrink-0 rounded-full bg-neutral-500" />
        )}
        {status === "running" && (
          <Loader2 size={11} className="shrink-0 animate-spin text-sky-300" />
        )}
        {status === "completed" && (
          <CheckCircle2 size={11} className="shrink-0 text-emerald-300/80" />
        )}
        {status === "error" && (
          <AlertCircle size={11} className="shrink-0 text-rose-300" />
        )}
        {state?.title && (
          <span className="min-w-0 truncate text-neutral-500">{state.title}</span>
        )}
      </button>
      {open && (
        <div className="ml-4 mt-0.5 space-y-1 select-text border-l border-neutral-800 pl-2">
          <pre className="whitespace-pre-wrap break-all font-mono text-[10px] text-neutral-500">
            {JSON.stringify(state?.input ?? {}, null, 2)}
          </pre>
          {status === "completed" && state?.output && (
            <pre className="whitespace-pre-wrap break-all font-mono text-[10px] text-neutral-500">
              {state.output}
            </pre>
          )}
          {status === "error" && state?.error && (
            <pre className="whitespace-pre-wrap break-all font-mono text-[10px] text-rose-400">
              {state.error}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export function ActivityGroup({ parts }: { parts: OcPart[] }) {
  const [open, setOpen] = useState(false);
  const tools = parts.filter((p) => p.type === "tool");
  const reasoning = parts.filter((p) => p.type === "reasoning");
  const running = tools.some(
    (p) => p.state?.status === "running" || p.state?.status === "pending",
  );
  const failed = tools.some((p) => p.state?.status === "error");
  let start: number | undefined;
  let end: number | undefined;
  for (const p of tools) {
    const t = p.state?.time;
    if (typeof t?.start === "number")
      start = start == null ? t.start : Math.min(start, t.start);
    if (typeof t?.end === "number") end = end == null ? t.end : Math.max(end, t.end);
  }
  const duration =
    start != null && end != null && end >= start ? formatDuration(end - start) : null;
  const summary = [
    reasoning.length > 0 ? `${reasoning.length} reasoning` : "",
    tools.length > 0 ? `${tools.length} tool call${tools.length === 1 ? "" : "s"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const active =
    [...tools].reverse().find(
      (p) => p.state?.status === "running" || p.state?.status === "pending",
    ) ?? parts[parts.length - 1];
  const current =
    active?.type === "tool"
      ? [active.tool, active.state?.title].filter(Boolean).join(" · ")
      : active?.type === "reasoning"
        ? (active.text ?? "").trim().split("\n")[0]
        : "";
  return (
    <details
      className="my-1 select-text"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="flex list-none cursor-pointer items-start gap-2 rounded-md px-1 py-1 text-[11px] text-neutral-500 transition-colors hover:bg-neutral-800/40 hover:text-neutral-300 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          size={12}
          className={`mt-0.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
        />
        {failed ? (
          <AlertCircle size={12} className="mt-0.5 shrink-0 text-rose-300" />
        ) : running ? (
          <Loader2 size={12} className="mt-0.5 shrink-0 animate-spin text-sky-300" />
        ) : (
          <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-emerald-300/70" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="shrink-0 font-medium uppercase tracking-wider">Worked</span>
            <span title={summary} className="min-w-0 truncate text-neutral-600">
              {summary}
            </span>
            <span className="ml-auto shrink-0 font-mono text-[10px] normal-case tracking-normal text-neutral-600">
              {failed ? "failed" : running ? "running" : duration ?? "done"}
            </span>
          </div>
          {current && (
            <div title={current} className="mt-0.5 truncate text-xs text-neutral-300">
              {current}
            </div>
          )}
        </div>
      </summary>
      <div className="ml-1.5 mt-1 space-y-1.5 border-l border-neutral-800 pl-3">
        {parts.map((p) =>
          p.type === "reasoning" ? (
            <ReasoningPart key={p.id} part={p} />
          ) : (
            <ToolPartView key={p.id} part={p} />
          ),
        )}
      </div>
    </details>
  );
}

export interface OcQuestionOption {
  label: string;
  description?: string;
}

export interface OcQuestionInfo {
  question: string;
  header?: string;
  options: OcQuestionOption[];
  multiple?: boolean;
  custom?: boolean;
}

export interface OcQuestion {
  requestID: string;
  sessionID: string;
  questions: OcQuestionInfo[];
}

export function QuestionPanel({
  question,
  onAnswer,
}: {
  question: OcQuestion;
  onAnswer: (answers: string[][]) => void;
}) {
  const [selected, setSelected] = useState<string[][]>(() =>
    question.questions.map(() => []),
  );
  const [custom, setCustom] = useState<string[]>(() =>
    question.questions.map(() => ""),
  );

  const toggle = (qi: number, label: string) => {
    setSelected((prev) =>
      prev.map((cur, i) => {
        if (i !== qi) return cur;
        if (cur.includes(label)) return cur.filter((l) => l !== label);
        return question.questions[i]?.multiple ? [...cur, label] : [label];
      }),
    );
  };

  const submit = () => {
    const answers = question.questions.map((q, i) => {
      const picked = [...selected[i]];
      const typed = custom[i].trim();
      if (typed && q.custom !== false && !picked.includes(typed)) picked.push(typed);
      return picked;
    });
    if (answers.some((a) => a.length === 0)) return;
    onAnswer(answers);
  };

  const ready = question.questions.every(
    (q, i) => selected[i].length > 0 || custom[i].trim().length > 0,
  );

  return (
    <div className="border-t border-neutral-800 bg-neutral-900/95">
      <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-1.5">
        <ListChecks size={13} className="shrink-0 text-amber-300" />
        <span className="text-[11px] font-medium uppercase tracking-wider text-amber-300">
          {question.questions.length > 1 ? "Questions" : "Question"}
        </span>
      </div>
      <div className="max-h-80 space-y-3 overflow-y-auto px-3 py-2.5">
        {question.questions.map((q, qi) => (
          <div key={qi} className="space-y-1.5">
            <div className="text-xs font-medium text-neutral-100">
              {q.header && (
                <span className="mr-1.5 rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-neutral-400">
                  {q.header}
                </span>
              )}
              {q.question}
            </div>
            <div className="flex flex-col gap-1.5">
              {q.options.map((o) => {
                const active = selected[qi]?.includes(o.label);
                return (
                  <button
                    key={o.label}
                    onClick={() => toggle(qi, o.label)}
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                      active
                        ? "border-amber-400/60 bg-amber-400/10"
                        : "border-neutral-800 bg-neutral-950/60 hover:border-neutral-700 hover:bg-neutral-800/60"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center border ${
                        q.multiple ? "rounded" : "rounded-full"
                      } ${active ? "border-amber-400 bg-amber-400" : "border-neutral-600"}`}
                    >
                      {active && <Check size={9} className="text-neutral-950" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs text-neutral-100">{o.label}</span>
                      {o.description && (
                        <span className="block text-[10px] text-neutral-500">
                          {o.description}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {q.custom !== false && (
              <input
                value={custom[qi]}
                onChange={(e) =>
                  setCustom((prev) => prev.map((v, i) => (i === qi ? e.target.value : v)))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && ready) {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder="Type your own answer…"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-xs text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-700"
              />
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-1.5 border-t border-neutral-800 px-3 py-2">
        <button
          onClick={submit}
          disabled={!ready}
          className="inline-flex items-center justify-center rounded-lg bg-neutral-100 px-2.5 py-1.5 text-[11px] font-medium text-neutral-950 hover:bg-white disabled:opacity-40 cursor-pointer"
        >
          Submit
        </button>
      </div>
    </div>
  );
}

export function CompactionMarker({ auto }: { auto?: boolean }) {
  return (
    <div className="flex select-none items-center gap-2 py-1 text-[10px] uppercase tracking-[0.16em] text-neutral-600">
      <span className="h-px flex-1 bg-neutral-800" />
      <Minimize2 size={11} className="shrink-0" />
      <span>{auto ? "Auto-compacted" : "Context compacted"}</span>
      <span className="h-px flex-1 bg-neutral-800" />
    </div>
  );
}

export function relTime(ts?: number): string {
  if (!ts) return "";
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function openFileInEditor(path: string, edit = false) {
  const focusBridge = (window as any).__openWorkspaceFile;
  if (focusBridge) focusBridge();
  else useCodeEditorStore.getState().openPanel();
  const tryOpen = (tries = 0) => {
    const fn = (window as any).__focusExplorerOpenFile;
    if (fn) fn(path, { edit });
    else if (tries < 20) setTimeout(() => tryOpen(tries + 1), 50);
  };
  tryOpen();
}

function copyText(raw: string, done: () => void, failed?: () => void) {
  const legacy = () => {
    // execCommand needs the textarea focused and selected; on iOS it also
    // requires an explicit range. Report real success — a silent failure is
    // what made pasted output come out empty.
    const ta = document.createElement("textarea");
    ta.value = raw;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    const sel = document.getSelection();
    const saved = sel?.rangeCount ? sel.getRangeAt(0) : null;
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, raw.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    if (saved && sel) {
      sel.removeAllRanges();
      sel.addRange(saved);
    }
    ok ? done() : failed?.();
  };
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(raw).then(done, legacy);
  } else {
    legacy();
  }
}

function nodeText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  return nodeText((node as { props?: { children?: unknown } })?.props?.children);
}

function CodePre({ children }: { children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const codeEl = (Array.isArray(children) ? children[0] : children) as {
    props?: { className?: string; children?: unknown };
  } | undefined;
  const lang = /^language-([\w+#.-]+)/.exec(String(codeEl?.props?.className ?? ""))?.[1];
  const raw = nodeText(codeEl?.props?.children ?? children).replace(/\n$/, "");
  let html = "";
  try {
    if (raw.length < 100_000) {
      html =
        lang && hljs.getLanguage(lang)
          ? hljs.highlight(raw, { language: lang }).value
          : hljs.highlightAuto(raw).value;
    }
  } catch {
    html = "";
  }
  const flash = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  const copy = () => copyText(raw, flash);
  const cls = `hljs${lang ? ` language-${lang}` : ""}`;
  return (
    <pre className="group relative select-text">
      <button
        onClick={copy}
        title="Copy code"
        className="absolute right-1.5 top-1.5 z-10 flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-800/90 px-1.5 py-0.5 text-[10px] text-neutral-300 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100 cursor-pointer"
      >
        {copied ? <Check size={10} /> : <Copy size={10} />}
        {copied ? "Copied" : "Copy"}
      </button>
      {html ? (
        <code className={cls} style={{ background: "transparent" }} dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <code className={cls} style={{ background: "transparent" }}>
          {raw}
        </code>
      )}
    </pre>
  );
}

function FilePathChip({ path }: { path: string }) {
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openFileInEditor(path);
      }}
      title={`Open ${path} in editor`}
      className="inline-flex max-w-full cursor-pointer items-baseline gap-1 rounded bg-neutral-800/80 px-1 font-mono text-[0.85em] text-sky-300 transition-colors hover:bg-neutral-700 hover:text-sky-200"
    >
      <span className="truncate">{path}</span>
    </button>
  );
}

export function SessionDiff({
  diffs,
  root,
}: {
  diffs: SessionFileDiff[];
  root?: string;
}) {
  if (diffs.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-neutral-500">
        No file changes in this session yet.
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="text-[10px] text-neutral-500">
        {diffs.length} file(s) edited in this session
      </div>
      {diffs.map((d) => {
        const display = root ? trimToProject(d.file, root) : d.file;
        return (
        <details
          key={d.file}
          className="overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60"
        >
          <summary className="flex cursor-pointer select-none items-center gap-2 px-2 py-1.5 text-xs hover:bg-neutral-800/60">
            <FileText size={12} className="shrink-0 text-neutral-500" />
            <span className="min-w-0 flex-1 truncate font-mono text-neutral-100">{display}</span>
            <span className="shrink-0 font-mono text-[10px] text-neutral-500">
              {d.edits.length} edit{d.edits.length > 1 ? "s" : ""}
            </span>
            <span className="shrink-0 font-mono text-[10px]">
              <span className="text-emerald-300">+{d.additions}</span>{" "}
              <span className="text-rose-300">-{d.deletions}</span>
            </span>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openFileInEditor(d.file);
              }}
              title={`Open ${display} in editor`}
              className="flex shrink-0 items-center gap-1 rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] normal-case text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white cursor-pointer"
            >
              <FileText size={10} /> Open
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openFileInEditor(d.file, true);
              }}
              title={`Edit ${display} in editor`}
              className="flex shrink-0 items-center gap-1 rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] normal-case text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white cursor-pointer"
            >
              <SquarePen size={10} /> Edit
            </button>
          </summary>
          {d.edits.map((e, i) => (
            <div key={`${e.messageID}_${i}`}>
              {d.edits.length > 1 && (
                <div className="border-t border-neutral-800 bg-neutral-900/80 px-2 py-0.5 text-[10px] text-neutral-500">
                  edit #{i + 1} · {e.tool}
                </div>
              )}
              <PatchView patch={e.patch} />
            </div>
          ))}
        </details>
        );
      })}
    </div>
  );
}

export const PartView = memo(function PartView({ part, isUser = false }: { part: OcPart; isUser?: boolean }) {
  const chatFontSize = useSettingsStore((s) => s.chatFontSize);
  if (part.type === "text") {
    return (
      <div
        className={`markdown-body select-text leading-relaxed ${isUser ? "text-[#FFC799]" : "text-neutral-200"}`}
        style={{ fontSize: `${chatFontSize}px` }}
      >
        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{
            pre: CodePre,
            code: ({ node: _n, className, children, ...props }) => {
              if (className?.startsWith("language-")) return <code className={className} {...props}>{children}</code>;
              const text = String(children ?? "").replace(/\n$/, "");
              return FILE_PATH_RE.test(text) ? (
                <FilePathChip path={text} />
              ) : (
                <code className={className} {...props}>{children}</code>
              );
            },
          }}
        >
          {part.text ?? ""}
        </Markdown>
      </div>
    );
  }
  if (part.type === "file") {
    if (part.mime?.startsWith("image/") && part.url) {
      return (
        <img
          src={part.url}
          alt={part.filename ?? "image"}
          className="my-1 max-h-48 max-w-[70%] rounded-lg border border-neutral-800 object-contain"
        />
      );
    }
    return (
      <div
        className={`my-1 inline-flex max-w-full select-text items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${
          isUser
            ? "border-[#EC5B2B]/30 bg-[#EC5B2B]/10 text-[#FFC799]"
            : "border-neutral-800 bg-neutral-900/60 text-neutral-300"
        }`}
      >
        <FileText size={12} className="shrink-0" />
        <button
          onClick={() => openFileInEditor(part.filename ?? "")}
          title={`Open ${part.filename ?? "file"} in editor`}
          className="min-w-0 cursor-pointer truncate underline-offset-2 hover:underline"
        >
          {part.filename ?? "file"}
        </button>
        {part.mime && <span className="shrink-0 text-neutral-500">{part.mime}</span>}
      </div>
    );
  }
  return null;
});

export const MessageRow = memo(function MessageRow({
  entry,
  activityParts,
  hideActivity = false,
}: {
  entry: OcMessageEntry;
  activityParts?: OcPart[];
  hideActivity?: boolean;
}) {
  const isUser = entry.info.role === "user";
  const [copied, setCopied] = useState(false);
  const text = entry.parts
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .filter(Boolean)
    .join("\n\n");
  const ownActivity = useMemo(
    () => entry.parts.filter((p) => p.type === "reasoning" || p.type === "tool"),
    [entry.parts],
  );
  const activity = hideActivity ? [] : (activityParts ?? ownActivity);
  const blocks = useMemo(
    () =>
      entry.parts.filter(
        (p) =>
          p.type !== "reasoning" &&
          p.type !== "tool" &&
          !(p.type === "text" && !p.text),
      ),
    [entry.parts],
  );
  const compactions = entry.parts.filter((p) => p.type === "compaction");
  if (compactions.length > 0 && compactions.length === entry.parts.length) {
    return (
      <>
        {compactions.map((p) => (
          <CompactionMarker key={p.id} auto={p.auto} />
        ))}
      </>
    );
  }
  return (
    <div
      className={`select-text ${
        isUser
          ? "overflow-hidden rounded-xl border border-[#EC5B2B]/25 bg-[#EC5B2B]/[0.07]"
          : "py-1"
      }`}
    >
      {(isUser || text) && (
        <div
          className={`group/head flex items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-neutral-500 ${
            isUser ? "border-b border-[#EC5B2B]/15 px-3 py-1.5" : "px-0 py-1"
          }`}
        >
          {isUser && (
            <>
              <span className="text-[#FFC799]">You</span>
              {entry.info.time?.created && (
                <span>· {relTime(entry.info.time.created)}</span>
              )}
            </>
          )}
          {text && (
            <button
              onClick={() => copyText(text, () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              })}
              title="Copy message"
              className={`${isUser ? "" : "ml-auto"} flex items-center gap-1 rounded-md px-1 py-0.5 normal-case tracking-normal text-neutral-500 opacity-0 transition-opacity hover:text-neutral-200 group-hover/head:opacity-100 [@media(hover:none)]:opacity-100 cursor-pointer`}
            >
              {copied ? <Check size={11} /> : <Copy size={11} />}
              {copied ? "Copied" : "Copy"}
            </button>
          )}
        </div>
      )}
      <div className={isUser ? "space-y-1 px-3 py-2" : "space-y-1"}>
        {blocks.map((p) =>
          p.type === "compaction" ? (
            <CompactionMarker key={p.id} auto={p.auto} />
          ) : (
            <PartView key={p.id} part={p} isUser={isUser} />
          ),
        )}
        {activity.length > 0 && <ActivityGroup parts={activity} />}
        {!isUser && entry.info.error && (
          <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-xs text-rose-300">
            <AlertCircle size={12} className="mt-0.5 shrink-0" />
            <span className="break-words whitespace-pre-wrap select-text">
              {ocErrorMessage(entry.info.error) ?? "Model error"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
});
