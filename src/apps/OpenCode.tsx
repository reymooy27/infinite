import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import hljs from "highlight.js/lib/common";
import "highlight.js/styles/github-dark.css";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Copy,
  Cpu,
  FileText,
  GitCompare,
  Hammer,
  HelpCircle,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  Mic,
  Minimize2,
  Plus,
  Shield,
  Square,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { api, API_BASE } from "@/lib/api";
import { clip, notify } from "@/lib/notify";
import { useProjectStore } from "@/stores/useProjectStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { useCodeEditorStore } from "@/stores/useCodeEditorStore";
import ModelPicker from "@/components/ModelPicker";
import SessionPicker, { type PickableSession } from "@/components/SessionPicker";
import VoiceInputOverlay from "@/components/VoiceInputOverlay";
import {
  appendDeltaIn,
  buildMentionParts,
  collectSessionDiffs,
  contextUsed,
  extractLastTodos,
  FILE_PATH_RE,
  historyStep,
  isSummarizing,
  lastTurnDuration,
  ocErrorMessage,
  turnStart,
  upsertInfoIn,
  upsertPartIn,
  type OcMessageEntry,
  type OcPart,
  type SessionFileDiff,
} from "./opencode-parts";
import {
  buildModelCatalog,
  type OcModel,
  type ProviderCatalog,
} from "./opencode-models";
import {
  markModelUsed,
  getSelectedModel as getSavedModel,
  setSelectedModel as persistModel,
} from "@/lib/modelPrefs";
import type { Project } from "@/types";

// Backend contract: /api/opencode/:projectId/{start,stop,status} + proxy to the
// opencode HTTP server. ponytail: proxy may 404/409 while the backend agent
// wires it up — every call treats those as "not running", never a hard error.

interface OcSession {
  id: string;
  title?: string;
  cost?: number;
  time?: { created?: number; updated?: number };
  model?: { id?: string; providerID?: string; variant?: string };
}

interface OcCommand {
  name: string;
  description?: string;
  source?: string;
  hints?: string[];
}

const MODEL_HINT: OcCommand = {
  name: "model",
  description: "Switch model: /model <provider/model>",
};

const MODES = [
  { id: "plan" as const, icon: ListChecks, label: "Plan" },
  { id: "build" as const, icon: Hammer, label: "Build" },
];

interface OcPermission {
  requestID: string;
  sessionID: string;
  label: string;
  detail: string;
}

type PermissionReply = "once" | "always" | "reject";

interface OcQuestionOption {
  label: string;
  description?: string;
}

interface OcQuestionInfo {
  question: string;
  header?: string;
  options: OcQuestionOption[];
  multiple?: boolean;
  custom?: boolean;
}

interface OcQuestion {
  requestID: string;
  sessionID: string;
  questions: OcQuestionInfo[];
}

function toQuestion(p:
  | { id?: string; sessionID?: string; questions?: unknown }
  | undefined,
): OcQuestion | null {
  if (!p?.id) return null;
  const raw = Array.isArray(p.questions) ? (p.questions as OcQuestionInfo[]) : [];
  return {
    requestID: String(p.id),
    sessionID: String(p.sessionID ?? ""),
    questions: raw.map((q) => ({
      question: String(q?.question ?? ""),
      header: q?.header ? String(q.header) : undefined,
      options: Array.isArray(q?.options)
        ? q.options.map((o: OcQuestionOption) => ({
            label: String(o?.label ?? ""),
            description: o?.description ? String(o.description) : undefined,
          }))
        : [],
      multiple: Boolean(q?.multiple),
      custom: q?.custom === undefined ? true : Boolean(q.custom),
    })),
  };
}

async function ocReq<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    const err = new Error(body.error || `Request failed: ${res.status}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return res.json() as Promise<T>;
}

function parseSessionModel(raw: unknown): OcSession["model"] | undefined {
  if (typeof raw !== "string" || raw.length === 0) return undefined;
  try {
    const m = JSON.parse(raw) as { id?: string; providerID?: string; variant?: string };
    if (!m || typeof m !== "object") return undefined;
    return { id: m.id, providerID: m.providerID, variant: m.variant };
  } catch {
    return undefined;
  }
}

function relTime(ts?: number): string {
  if (!ts) return "";
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

interface OcTodo {
  content: string;
  status?: string;
  priority?: string;
}

function PatchView({ patch }: { patch: string }) {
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

function trimToProject(file: string, root: string): string {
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

function SessionDiff({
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

interface DraftFile {
  id: string;
  name: string;
  mime: string;
  dataUrl: string;
}

const MAX_FILES = 4;
const MAX_FILE_BYTES = 4 * 1024 * 1024;

function readFileAsDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error("read failed"));
    fr.readAsDataURL(f);
  });
}

function nodeText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  return nodeText((node as { props?: { children?: unknown } })?.props?.children);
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

const PartView = memo(function PartView({ part, isUser = false }: { part: OcPart; isUser?: boolean }) {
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

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function ReasoningPart({ part }: { part: OcPart }) {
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

function ToolPartView({ part }: { part: OcPart }) {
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

function ActivityGroup({ parts }: { parts: OcPart[] }) {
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
  const label = [
    reasoning.length > 0 ? `${reasoning.length} reasoning` : "",
    tools.length > 0 ? `${tools.length} tool call${tools.length === 1 ? "" : "s"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <details
      className="my-1 select-text"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="flex list-none cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-[11px] text-neutral-500 transition-colors hover:bg-neutral-800/40 hover:text-neutral-300 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          size={12}
          className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
        />
        {failed ? (
          <AlertCircle size={12} className="shrink-0 text-rose-300" />
        ) : running ? (
          <Loader2 size={12} className="shrink-0 animate-spin text-sky-300" />
        ) : (
          <CheckCircle2 size={12} className="shrink-0 text-emerald-300/70" />
        )}
        <span className="shrink-0 font-medium uppercase tracking-wider">Worked</span>
        <span className="min-w-0 truncate text-neutral-600">{label}</span>
        <span className="ml-auto shrink-0 font-mono text-[10px] normal-case tracking-normal text-neutral-600">
          {failed ? "failed" : running ? "running" : duration ?? "done"}
        </span>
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

function QuestionPanel({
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
function CompactionMarker({ auto }: { auto?: boolean }) {
  return (
    <div className="flex select-none items-center gap-2 py-1 text-[10px] uppercase tracking-[0.16em] text-neutral-600">
      <span className="h-px flex-1 bg-neutral-800" />
      <Minimize2 size={11} className="shrink-0" />
      <span>{auto ? "Auto-compacted" : "Context compacted"}</span>
      <span className="h-px flex-1 bg-neutral-800" />
    </div>
  );
}

const MessageRow = memo(function MessageRow({ entry }: { entry: OcMessageEntry }) {
  const isUser = entry.info.role === "user";
  const [copied, setCopied] = useState(false);
  const text = entry.parts
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .filter(Boolean)
    .join("\n\n");
  const blocks = useMemo(() => {
    const out: Array<
      { kind: "part"; part: OcPart } | { kind: "activity"; parts: OcPart[] }
    > = [];
    let run: OcPart[] = [];
    const flush = () => {
      if (run.length > 0) out.push({ kind: "activity", parts: run });
      run = [];
    };
    for (const p of entry.parts) {
      if (p.type === "reasoning" || p.type === "tool") {
        run.push(p);
        continue;
      }
      if (p.type === "text" && !p.text) continue;
      if (p.type !== "text" && p.type !== "file" && p.type !== "compaction") continue;
      flush();
      out.push({ kind: "part", part: p });
    }
    flush();
    return out;
  }, [entry.parts]);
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
      <div
        className={`group/head flex items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-neutral-500 ${
          isUser ? "border-b border-[#EC5B2B]/15 px-3 py-1.5" : "px-0 py-1"
        }`}
      >
        <span className={isUser ? "text-[#FFC799]" : "text-neutral-300"}>
          {isUser ? "You" : "OpenCode"}
        </span>
        {entry.info.time?.created && <span>· {relTime(entry.info.time.created)}</span>}
        {text && (
          <button
            onClick={() => copyText(text, () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            })}
            title="Copy message"
            className="ml-auto flex items-center gap-1 rounded-md px-1 py-0.5 normal-case tracking-normal text-neutral-500 opacity-0 transition-opacity hover:text-neutral-200 group-hover/head:opacity-100 [@media(hover:none)]:opacity-100 cursor-pointer"
          >
            {copied ? <Check size={11} /> : <Copy size={11} />}
            {copied ? "Copied" : "Copy"}
          </button>
        )}
      </div>
      <div className={isUser ? "space-y-1 px-3 py-2" : "space-y-1"}>
        {blocks.map((b, i) =>
          b.kind === "activity" ? (
            <ActivityGroup key={`activity-${i}`} parts={b.parts} />
          ) : b.part.type === "compaction" ? (
            <CompactionMarker key={b.part.id} auto={b.part.auto} />
          ) : (
            <PartView key={b.part.id} part={b.part} isUser={isUser} />
          ),
        )}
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

export default function OpenCode({
  fixedProjectId,
  autoStart,
}: {
  windowId?: string;
  fixedProjectId?: string;
  autoStart?: boolean;
  onClose?: () => void;
}) {
  const activeProjectId = useProjectStore((s) => s.activeProjectId);

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [sessions, setSessions] = useState<OcSession[]>([]);
  const [sessionBusy, setSessionBusy] = useState<Record<string, boolean>>({});
  const [compacting, setCompacting] = useState<Record<string, boolean>>({});
  const [attention, setAttention] = useState<Record<string, "question" | "permission">>({});
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<OcMessageEntry[]>([]);
  const [sendingFor, setSendingFor] = useState<string | null>(null);
  const [aborting, setAborting] = useState(false);
  const [mode, setMode] = useState<"plan" | "build">("build");
  const [permission, setPermission] = useState<OcPermission | null>(null);
  const [question, setQuestion] = useState<OcQuestion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [commands, setCommands] = useState<OcCommand[]>([]);
  const [models, setModels] = useState<OcModel[]>([]);
  const [selectedModel, setSelectedModel] = useState<OcModel | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string | undefined>();
  const activeVariant =
    selectedVariant && selectedModel?.variants?.includes(selectedVariant)
      ? selectedVariant
      : undefined;
  const [configDefault, setConfigDefault] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [showSessionPicker, setShowSessionPicker] = useState(false);
  const [sessionQuery, setSessionQuery] = useState("");
  const [searchHits, setSearchHits] = useState<Array<OcSession & { snippet?: string | null }>>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [cmdIdx, setCmdIdx] = useState(0);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [todos, setTodos] = useState<OcTodo[]>([]);
  const [fileHits, setFileHits] = useState<string[]>([]);
  const [mentions, setMentions] = useState<string[]>([]);
  const [fileIdx, setFileIdx] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [now, setNow] = useState(0);

  const controllersRef = useRef<Set<AbortController>>(new Set());
  const falseStreakRef = useRef(0);
  const projectIdRef = useRef<string | null>(null);
  projectIdRef.current = projectId;
  const projectsRef = useRef<Project[]>([]);
  projectsRef.current = projects;
  // Read at fire time: the SSE/poll closures capture the first render's state.
  const notifyOc = (action: string, body: string, tag: string) => {
    const name = projectsRef.current.find((p) => p.id === projectIdRef.current)?.name;
    notify(`${name ?? "Project"} — OpenCode ${action}`, body, tag);
  };
  const activeSessionIdRef = useRef<string | null>(null);
  const sendingForRef = useRef<string | null>(null);
  sendingForRef.current = sendingFor;
  const answeredQuestionsRef = useRef<Set<string>>(new Set());
  const questionRef = useRef<OcQuestion | null>(null);
  questionRef.current = question;
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repairRef = useRef(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<Record<string, { items: string[]; cursor: number; draft: string }>>({});

  activeSessionIdRef.current = activeSessionId;

  const sending = sendingFor !== null && sendingFor === activeSessionId;

  // Server-truth busy, keyed per session. The old messages-derived busy (last
  // assistant without time.completed) stuck forever on aborted turns, and a
  // global sending flag leaked across session switches.
  const activeBusy = sending || (activeSessionId !== null && !!sessionBusy[activeSessionId]);

  const turnStartMs = useMemo(
    () => (activeBusy ? turnStart(messages) : undefined),
    [activeBusy, messages],
  );
  const lastDuration = useMemo(
    () => (activeBusy ? undefined : lastTurnDuration(messages)),
    [activeBusy, messages],
  );

  const ctxUsage = useMemo(() => {
    const used = contextUsed(messages);
    if (!used) return null;
    const known = models.find(
      (m) => m.providerID === used.providerID && m.modelID === used.modelID,
    );
    const limit = (known ?? selectedModel)?.context;
    const cap = limit && limit > 0 ? limit : undefined;
    return {
      tokens: used.tokens,
      limit: cap,
      pct: cap ? Math.min(100, Math.round((used.tokens / cap) * 100)) : null,
    };
  }, [messages, models, selectedModel]);

  const activeCompacting =
    (activeSessionId !== null && !!compacting[activeSessionId]) || isSummarizing(messages);
  const ctxBarClass =
    ctxUsage?.pct == null
      ? ""
      : ctxUsage.pct >= 85
        ? "bg-rose-400"
        : ctxUsage.pct >= 60
          ? "bg-amber-400"
          : "bg-emerald-400";
  useEffect(() => {
    if (!activeBusy) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeBusy]);

  const track = useCallback((ctrl: AbortController) => {
    controllersRef.current.add(ctrl);
    return ctrl;
  }, []);

  // Surface a backend/down-proxy failure once instead of silently rendering an
  // empty session list. AbortError is expected (cancelled on project switch).
  const reportFetchError = useCallback((err: unknown) => {
    if ((err as { name?: string })?.name === "AbortError") return;
    setError(err instanceof Error ? err.message : "Failed to load from opencode");
  }, []);

  const startServer = useCallback(async () => {
    const pid = projectIdRef.current;
    setStarting(true);
    setError(null);
    try {
      await ocReq(`/api/opencode/${encodeURIComponent(pid ?? "")}/start`, {
        method: "POST",
      });
      if (projectIdRef.current === pid) setRunning(true);
      return true;
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status === 409) {
        if (projectIdRef.current === pid) setRunning(true);
        return true;
      }
      if (projectIdRef.current === pid) setError(e.message || "Failed to start");
      return false;
    } finally {
      setStarting(false);
    }
  }, []);

  // A proxied call answers 409 (native) or 502 (host daemon, before its port
  // is reaped) once the idle reaper has stopped the serve, but the UI can still
  // think it is running for a few seconds; start it and retry once so a message
  // after idle-release lands on the first try.
  const withRestart = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if ((status === 409 || status === 502) && (await startServer())) return await run();
      throw err;
    }
  };

  const fetchSessions = useCallback(
    async (pid: string): Promise<OcSession[]> => {
      setSessionsLoading(true);
      const ctrl = track(new AbortController());
      try {
        const data = await ocReq<OcSession[]>(
          `/api/opencode/${encodeURIComponent(pid)}/proxy/session`,
          { signal: ctrl.signal },
        );
        if (projectIdRef.current !== pid) return data;
        setSessions(data);
        return data;
      } catch (err) {
        reportFetchError(err);
        return [];
      } finally {
        controllersRef.current.delete(ctrl);
        if (projectIdRef.current === pid) setSessionsLoading(false);
      }
    },
    [track, reportFetchError],
  );

  const fetchHistorySessions = useCallback(
    async (pid: string): Promise<OcSession[]> => {
      setSessionsLoading(true);
      const ctrl = track(new AbortController());
      try {
        const data = await ocReq<{
          sessions: Array<{
            id: string;
            title: string | null;
            created: number | null;
            updated: number | null;
            model: string | null;
          }>;
        }>(`/api/opencode/${encodeURIComponent(pid)}/history/sessions`, { signal: ctrl.signal });
        const mapped: OcSession[] = (data.sessions ?? []).map((s) => ({
          id: s.id,
          title: s.title ?? undefined,
          time: { created: s.created ?? undefined, updated: s.updated ?? undefined },
          model: parseSessionModel(s.model),
        }));
        if (projectIdRef.current !== pid) return mapped;
        setSessions(mapped);
        return mapped;
      } catch (err) {
        reportFetchError(err);
        return [];
      } finally {
        controllersRef.current.delete(ctrl);
        if (projectIdRef.current === pid) setSessionsLoading(false);
      }
    },
    [track, reportFetchError],
  );

  const runSearch = useCallback(
    async (pid: string, q: string) => {
      const ctrl = track(new AbortController());
      setSearchLoading(true);
      try {
        const data = await ocReq<{
          sessions: Array<{
            id: string;
            title: string | null;
            created: number | null;
            updated: number | null;
            model: string | null;
            snippet: string | null;
          }>;
        }>(`/api/opencode/${encodeURIComponent(pid)}/history/sessions?q=${encodeURIComponent(q)}`, {
          signal: ctrl.signal,
        });
        const mapped = (data.sessions ?? []).map((s) => ({
          id: s.id,
          title: s.title ?? undefined,
          time: { created: s.created ?? undefined, updated: s.updated ?? undefined },
          model: parseSessionModel(s.model),
          snippet: s.snippet,
        }));
        if (projectIdRef.current === pid) setSearchHits(mapped);
      } catch (err) {
        reportFetchError(err);
      } finally {
        controllersRef.current.delete(ctrl);
        if (projectIdRef.current === pid) setSearchLoading(false);
      }
    },
    [track, reportFetchError],
  );

  useEffect(() => {
    const q = sessionQuery.trim();
    if (!projectId || q.length < 2) {
      setSearchHits([]);
      return;
    }
    const t = setTimeout(() => void runSearch(projectId, q), 220);
    return () => clearTimeout(t);
  }, [projectId, sessionQuery, runSearch]);

  // /session/status returns { [sessionID]: { type: "busy" | "retry" | ... } };
  // absent or "idle" means the session is not running.
  const fetchStatus = useCallback(
    async (pid: string) => {
      const ctrl = track(new AbortController());
      try {
        const data = await ocReq<Record<string, { type?: string }>>(
          `/api/opencode/${encodeURIComponent(pid)}/proxy/session/status`,
          { signal: ctrl.signal },
        );
        if (projectIdRef.current !== pid) return;
        const busy: Record<string, boolean> = {};
        for (const [sid, st] of Object.entries(data ?? {})) {
          if (st?.type && st.type !== "idle") busy[sid] = true;
        }
        setSessionBusy(busy);
      } catch {
        // ignore — SSE reconciles
      } finally {
        controllersRef.current.delete(ctrl);
      }
    },
    [track, reportFetchError],
  );

  const markBusy = useCallback((sid: string, busy: boolean) => {
    setSessionBusy((prev) => {
      if (!!prev[sid] === busy) return prev;
      const next = { ...prev };
      if (busy) next[sid] = true;
      else delete next[sid];
      return next;
    });
  }, []);

  const markCompacting = useCallback((sid: string, on: boolean) => {
    setCompacting((prev) => {
      if (!!prev[sid] === on) return prev;
      const next = { ...prev };
      if (on) next[sid] = true;
      else delete next[sid];
      return next;
    });
  }, []);

  const setAttentionFor = useCallback(
    (sid: string, kind: "question" | "permission" | null) => {
      if (!sid) return;
      setAttention((prev) => {
        if (kind === null) {
          if (!(sid in prev)) return prev;
          const next = { ...prev };
          delete next[sid];
          return next;
        }
        if (prev[sid] === kind) return prev;
        return { ...prev, [sid]: kind };
      });
    },
    [],
  );

  const fetchMessages = useCallback(
    async (pid: string, sid: string): Promise<OcMessageEntry[]> => {
      const ctrl = track(new AbortController());
      try {
        const data = await ocReq<OcMessageEntry[]>(
          `/api/opencode/${encodeURIComponent(pid)}/proxy/session/${encodeURIComponent(sid)}/message`,
          { signal: ctrl.signal },
        );
        if (projectIdRef.current !== pid || activeSessionIdRef.current !== sid) return data;
        setMessages(data);
        return data;
      } catch (err) {
        try {
          const data = await ocReq<OcMessageEntry[]>(
            `/api/opencode/${encodeURIComponent(pid)}/history/sessions/${encodeURIComponent(sid)}`,
          );
          if (projectIdRef.current === pid && activeSessionIdRef.current === sid) setMessages(data);
          return data;
        } catch {
          reportFetchError(err);
          return [];
        }
      } finally {
        controllersRef.current.delete(ctrl);
      }
    },
    [track, reportFetchError],
  );

  // Project list + default selection (active project from the store).
  useEffect(() => {
    let cancelled = false;
    api
      .get<Project[]>("/api/projects")
      .then((data) => {
        if (cancelled) return;
        setProjects(data);
        const active = useProjectStore.getState().activeProjectId;
        const initial =
          active && data.some((p) => p.id === active) ? active : data[0]?.id ?? null;
        setProjectId((prev) => prev ?? initial);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // A transient /status failure must not flip a live server to "stopped".
  useEffect(() => {
    if (!projectId) return;
    falseStreakRef.current = 0;
    setRunning(false);
    setStarting(false);
    setStatusLoading(true);
    setLoadingHistory(false);
    setSendingFor(null);
    setSessionBusy({});
    setAttention({});
    setError(null);
    setNotice(null);
    setTodos([]);
    setFiles([]);
    setMentions([]);
    setShowDiff(false);
    let stopped = false;
    const poll = async () => {
      const ctrl = track(new AbortController());
      try {
        const st = await ocReq<{ running: boolean; port?: number }>(
          `/api/opencode/${encodeURIComponent(projectId)}/status`,
          { signal: ctrl.signal },
        );
        if (!stopped && typeof st?.running === "boolean") {
          if (st.running) {
            falseStreakRef.current = 0;
            setRunning(true);
          } else if (++falseStreakRef.current >= 3) {
            setRunning(false);
          }
        }
      } catch {
        // keep last known state
      } finally {
        controllersRef.current.delete(ctrl);
        if (!stopped && projectIdRef.current === projectId) setStatusLoading(false);
      }
    };
    void poll();
    const t = setInterval(() => void poll(), 4000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [projectId, track]);

  const sessionDiffs = useMemo(() => collectSessionDiffs(messages), [messages]);

  // Load sessions whenever the server is up.
  useEffect(() => {    if (!projectId || !running) return;
    void fetchSessions(projectId);
    void fetchStatus(projectId);
  }, [projectId, running, fetchSessions, fetchStatus]);

  // While stopped, list history straight from opencode's store (no serve).
  useEffect(() => {
    if (!projectId || running) return;
    void fetchHistorySessions(projectId);
  }, [projectId, running, fetchHistorySessions]);

  // Load slash commands + model catalog whenever the server is up.
  useEffect(() => {
    let live = true;
    if (!projectId || !running) {
      setCommands([]);
      setModels([]);
      setConfigDefault(null);
      setModelsLoading(false);
      return;
    }
    setModelsLoading(true);
    const ctrl = track(new AbortController());
    ocReq<OcCommand[]>(`/api/opencode/${encodeURIComponent(projectId)}/proxy/command`, {
      signal: ctrl.signal,
    })
      .then((d) => setCommands(Array.isArray(d) ? d : []))
      .catch(() => setCommands([]))
      .finally(() => controllersRef.current.delete(ctrl));
    const ctrl2 = track(new AbortController());
    Promise.all([
      ocReq<ProviderCatalog>(`/api/opencode/${encodeURIComponent(projectId)}/proxy/provider`, {
        signal: ctrl2.signal,
      }),
      ocReq<{ model?: string }>(`/api/opencode/${encodeURIComponent(projectId)}/proxy/config`, {
        signal: ctrl2.signal,
      }).catch(() => ({}) as { model?: string }),
    ])
      .then(([catalog, cfg]) => {
        setModels(buildModelCatalog(catalog));
        setConfigDefault(typeof cfg?.model === "string" ? cfg.model : null);
      })
      .catch(() => {
        setModels([]);
        setConfigDefault(null);
      })
      .finally(() => {
        controllersRef.current.delete(ctrl2);
        if (live) setModelsLoading(false);
      });
    return () => {
      live = false;
    };
  }, [projectId, running, track]);

  // Pre-select the user's last model for this project, falling back to
  // opencode's configured default so the chip is never blank on a new session
  // (POST /session returns model: null until first prompt).
  useEffect(() => {
    if (selectedModel || models.length === 0 || !projectId) return;
    const saved = getSavedModel(projectId);
    const savedModel = saved ? models.find((m) => m.label === saved.label) : undefined;
    const def =
      savedModel ??
      (configDefault ? models.find((m) => m.label === configDefault) : undefined) ??
      models.find((m) => m.isDefault);
    if (def) setSelectedModel(def);
    if (savedModel && saved?.variant && savedModel.variants?.includes(saved.variant)) {
      setSelectedVariant(saved.variant);
    }
  }, [models, selectedModel, configDefault, projectId]);

  useEffect(() => {
    if (!selectedModel || models.length === 0) return;
    const known = models.find(
      (model) =>
        model.providerID === selectedModel.providerID &&
        model.modelID === selectedModel.modelID,
    );
    if (known && known !== selectedModel) setSelectedModel(known);
  }, [models, selectedModel]);

  // Load history whenever the active session changes.
  useEffect(() => {
    if (!projectId || !activeSessionId) return;
    const sid = activeSessionId;
    let live = true;
    setLoadingHistory(true);
    void fetchMessages(projectId, sid).finally(() => {
      if (live && activeSessionIdRef.current === sid) setLoadingHistory(false);
    });
    return () => {
      live = false;
    };
  }, [projectId, running, activeSessionId, fetchMessages]);

  // Rebuild the plan checklist from history (last todowrite tool part) so the
  // view survives reloads/session switches, where no todo.updated SSE fired.
  useEffect(() => {
    const t = extractLastTodos(messages);
    if (t) setTodos(t as OcTodo[]);
  }, [messages]);

  // @-mention picker: fuzzy file search against the opencode workspace,
  // debounced so each keystroke isn't a round-trip.
  const atQuery = /(?:^|\s)@([\w./@+-]*)$/.exec(input)?.[1];
  useEffect(() => {
    if (!projectId || !running || atQuery === undefined) {
      setFileHits([]);
      return;
    }
    const ctrl = track(new AbortController());
    const t = setTimeout(() => {
      ocReq<string[]>(
        `/api/opencode/${encodeURIComponent(projectId)}/proxy/find/file?query=${encodeURIComponent(atQuery)}&type=file&limit=80`,
        { signal: ctrl.signal },
      )
        .then((d) => setFileHits(Array.isArray(d) ? d.slice(0, 30) : []))
        .catch(() => setFileHits([]))
        .finally(() => controllersRef.current.delete(ctrl));
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [atQuery, projectId, running, track]);

  // Fixed-project mode (focus mode): the panel follows the active project,
  // no selector, and starts opencode serve by itself.
  const lastFixedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!fixedProjectId || lastFixedRef.current === fixedProjectId) return;
    lastFixedRef.current = fixedProjectId;
    setProjectId(fixedProjectId);
    setActiveSessionId(null);
    activeSessionIdRef.current = null;
    autoSelectedRef.current = false;
    setMessages([]);
    setSessions([]);
    setSessionBusy({});
    setPermission(null);
    setQuestion(null);
  }, [fixedProjectId]);

  const autoSelectedRef = useRef(false);
  useEffect(() => {
    if (!autoStart || autoSelectedRef.current) return;
    if (!running || !projectId || sessions.length === 0) return;
    autoSelectedRef.current = true;
    selectSession(sessions[0]);
  }, [autoStart, running, projectId, sessions]);

  // SSE: apply part events locally (incremental, CLI-like); debounced full
  // refetch only as fallback when an event can't be applied, plus a full
  // reconcile on session.idle. Reconnects with a fixed 3s backoff; closed on
  // unmount / project change.
  useEffect(() => {
    if (!projectId || !running) return;
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const refetchHistory = () => {
      const sid = activeSessionIdRef.current;
      if (sid && projectId) void fetchMessages(projectId, sid);
    };

    const scheduleRefetch = (delay: number) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(refetchHistory, delay);
    };

    const connect = () => {
      if (closed) return;
      es = new EventSource(
        `${API_BASE}/api/opencode/${encodeURIComponent(projectId)}/proxy/event`,
      );
      es.onmessage = (ev) => {
        let data: { type?: string; properties?: Record<string, unknown> };
        try {
          data = JSON.parse(ev.data) as typeof data;
        } catch {
          return;
        }
        const type = data.type ?? "";
        const sid = String(data.properties?.sessionID ?? "");
        const isActive = !!sid && sid === activeSessionIdRef.current;
        if (type === "message.part.updated" && isActive) {
          const part = data.properties?.part as (OcPart & { messageID?: string }) | undefined;
          const mid = String(data.properties?.messageID ?? part?.messageID ?? "");
          if (part?.id && mid) {
            setMessages((prev) => upsertPartIn(prev, mid, part as OcPart));
          } else {
            scheduleRefetch(1000);
          }
        } else if (type === "message.part.delta" && isActive) {
          const props = data.properties as {
            messageID?: string;
            partID?: string;
            field?: string;
            delta?: string;
          };
          if (repairRef.current) {
            scheduleRefetch(1000);
          } else if (props.messageID && props.partID && typeof props.delta === "string") {
            const { messageID, partID } = props;
            const field = String(props.field ?? "text");
            const delta = props.delta;
            // ref side-effects must stay idempotent: StrictMode double-invokes updaters
            setMessages((prev) => {
              const next = appendDeltaIn(prev, messageID, partID, field, delta);
              if (next === null) {
                repairRef.current = true;
                scheduleRefetch(500);
                return prev;
              }
              return next;
            });
          } else {
            repairRef.current = true;
            scheduleRefetch(500);
          }
        } else if (type === "message.updated" && isActive) {
          const info = data.properties?.info as OcMessageEntry["info"] | undefined;
          if (info?.id) setMessages((prev) => upsertInfoIn(prev, info));
        } else if (type === "session.status") {
          if (sid) {
            const st = data.properties?.status as { type?: string } | undefined;
            markBusy(sid, Boolean(st?.type && st.type !== "idle"));
          }
        } else if (type === "session.compacted") {
          if (sid) markCompacting(sid, false);
          if (isActive) {
            refetchHistory();
            if (projectId) void fetchSessions(projectId);
            setNotice("Konteks di-compact.");
          }
        } else if (type === "session.idle") {
          if (sid) {
            markBusy(sid, false);
            markCompacting(sid, false);
          }
          if (isActive) {
            // Server says the turn ended; a POST /message socket still pending
            // is dead — drop "sending" so the composer unlocks.
            const wasSending = sendingForRef.current === sid;
            setSendingFor((prev) => (prev === sid ? null : prev));
            repairRef.current = false;
            refetchHistory();
            if (projectId) void fetchSessions(projectId);
            if (wasSending) notifyOc("selesai", "Turn selesai, siap input lagi", "opencode-done");
          }
        } else if (type === "session.error") {
          if (sid) {
            markBusy(sid, false);
            markCompacting(sid, false);
          }
          if (isActive) {
            setSendingFor((prev) => (prev === sid ? null : prev));
            const msg = ocErrorMessage(data.properties?.error);
            if (msg) {
              setError(msg);
              notifyOc("error", msg, "opencode-error");
            }
            refetchHistory();
          }
        } else if (type === "todo.updated" && isActive) {
          const t = data.properties?.todos;
          if (Array.isArray(t)) setTodos(t as OcTodo[]);
        } else if (
          type === "permission.asked" ||
          type === "permission.v2.asked" ||
          type === "permission.updated"
        ) {
          const p = data.properties;
          if (p && p.id) {
            const patterns = [p.patterns, p.resources].flatMap((x) =>
              Array.isArray(x) ? x.map(String) : [],
            );
            const label = String(p.permission ?? p.action ?? "permission");
            setPermission({
              requestID: String(p.id),
              sessionID: String(p.sessionID ?? ""),
              label,
              detail: patterns.join(" "),
            });
            setAttentionFor(String(p.sessionID ?? ""), "permission");
            notifyOc(
              "butuh izin",
              `${label}${patterns.length ? ` — ${clip(patterns.join(" "))}` : ""}`,
              "opencode-permission",
            );
          }
        } else if (type === "permission.replied" || type === "permission.v2.replied") {
          setPermission(null);
          setAttentionFor(String(data.properties?.sessionID ?? ""), null);
        } else if (type === "question.asked" || type === "question.v2.asked") {
          const q = toQuestion(data.properties as { id?: string; sessionID?: string; questions?: unknown });
          if (q) {
            setQuestion(q);
            setAttentionFor(q.sessionID, "question");
            const first = q.questions.map((x) => x.question).filter(Boolean).join(" | ");
            notifyOc("bertanya", first || "Menunggu jawaban", "opencode-question");
          }
        } else if (
          type === "question.replied" ||
          type === "question.rejected" ||
          type === "question.v2.replied" ||
          type === "question.v2.rejected"
        ) {
          setQuestion(null);
          setAttentionFor(String(data.properties?.sessionID ?? ""), null);
        }
      };
      es.onerror = () => {
        es?.close();
        if (closed) return;
        retryTimer = setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      es?.close();
    };
  }, [projectId, running, fetchMessages, fetchSessions, markBusy, markCompacting, setAttentionFor]);

  // Hydrate pending questions by polling GET /question. SSE only delivers
  // questions asked while connected, so a reload, session switch, or SSE gap
  // used to leave the panel spinning forever on an already-pending question.
  // ponytail: 5s fixed poll; upgrade path is refetching on es.onopen + session
  // switch instead of a timer if the request ever gets expensive.
  useEffect(() => {
    if (!projectId || !running) return;
    let stopped = false;
    const tick = async () => {
      try {
        const list = await ocReq<
          { id?: string; sessionID?: string; questions?: unknown }[]
        >(`/api/opencode/${encodeURIComponent(projectId)}/proxy/question`);
        if (stopped || !Array.isArray(list) || list.length === 0) return;
        const q = toQuestion(list[0]);
        if (q && !answeredQuestionsRef.current.has(q.requestID)) {
          if (!questionRef.current) {
            const first = q.questions.map((x) => x.question).filter(Boolean).join(" | ");
            notifyOc("bertanya", first || "Menunggu jawaban", "opencode-question");
          }
          setQuestion((prev) => prev ?? q);
          setAttentionFor(q.sessionID, "question");
        }
      } catch {
        // ignore — serve may be mid-restart
      }
    };
    void tick();
    const t = setInterval(() => void tick(), 5000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [projectId, running, setAttentionFor]);

  // Cleanup on unmount: abort in-flight fetches, drop pending debounce.
  useEffect(() => {
    return () => {
      controllersRef.current.forEach((c) => c.abort());
      controllersRef.current.clear();
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // Server-truth reconcile while busy: a session.idle lost during an SSE gap
  // would otherwise leave the spinner up and the composer locked forever.
  useEffect(() => {
    if (!projectId || !running || !activeBusy) return;
    const t = setInterval(() => void fetchStatus(projectId), 4000);
    return () => clearInterval(t);
  }, [projectId, running, activeBusy, fetchStatus]);

  // Auto-scroll unless the user scrolled up. The ResizeObserver covers the
  // case where messages resolve while the container has no size yet (window
  // opening/animating) — scroll lands at 0 then, so re-apply once it resizes.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stickRef.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Auto-grow composer.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    if (ta.scrollHeight === 0) return;
    ta.style.height = `${Math.min(ta.scrollHeight, 128)}px`;
  }, [input]);

  const rememberModel = (label: string, variant?: string) => {
    if (projectIdRef.current) persistModel(projectIdRef.current, label, variant);
  };

  const selectSession = (s: OcSession | string) => {
    const id = typeof s === "string" ? s : s.id;
    const sess = typeof s === "string" ? sessions.find((x) => x.id === id) : s;
    repairRef.current = false;
    setActiveSessionId(id);
    activeSessionIdRef.current = id;
    stickRef.current = true;
    setTodos([]);
    const sessionModel = sess?.model;
    const nextModel =
      sessionModel?.providerID && sessionModel.id
        ? models.find(
            (model) =>
              model.providerID === sessionModel.providerID &&
              model.modelID === sessionModel.id,
          ) ?? {
            harnessId: "opencode",
            providerID: sessionModel.providerID,
            providerName: sessionModel.providerID,
            modelID: sessionModel.id,
            label: `${sessionModel.providerID}/${sessionModel.id}`,
          }
        : null;
    if (nextModel) {
      setSelectedModel(nextModel);
      setSelectedVariant(
        sessionModel?.variant && nextModel.variants?.includes(sessionModel.variant)
          ? sessionModel.variant
          : undefined,
      );
      rememberModel(nextModel.label, sessionModel?.variant);
    }
    if (projectId) {
      void fetchMessages(projectId, id);
      void fetchStatus(projectId);
    }
  };

  const slashQuery = /^\/(\S*)$/.exec(input)?.[1];
  const modelQuery = /^\/model\s+(\S*)$/.exec(input)?.[1];
  const cmdList = useMemo<OcCommand[]>(() => {
    if (dismissed) return [];
    if (modelQuery !== undefined) {
      const q = modelQuery.toLowerCase();
      return models
        .filter((m) => m.label.toLowerCase().includes(q) || (m.name ?? "").toLowerCase().includes(q))
        .slice(0, 40)
        .map((m) => ({
          name: `model ${m.label}`,
          description: [m.isDefault ? "★ default" : null, m.name, m.providerName]
            .filter(Boolean)
            .join(" · "),
        }));
    }
    if (slashQuery === undefined) return [];
    const q = slashQuery.toLowerCase();
    const pool = commands.some((c) => c.name === "model") ? commands : [...commands, MODEL_HINT];
    return pool
      .filter((c) => c.name.toLowerCase().includes(q))
      .sort((a, b) =>
        a.name.toLowerCase().startsWith(q) === b.name.toLowerCase().startsWith(q)
          ? a.name.localeCompare(b.name)
          : a.name.toLowerCase().startsWith(q)
            ? -1
            : 1,
      );
  }, [slashQuery, modelQuery, dismissed, commands, models]);

  const applyCommand = (c: OcCommand) => {
    setInput(`/${c.name} `);
    setCmdIdx(0);
    taRef.current?.focus();
  };

  const mentionList = mentionDismissed || atQuery === undefined ? [] : fileHits;

  const applyMention = (path: string) => {
    setInput((i) => i.replace(/@[\w./@+-]*$/, `@${path} `));
    setMentions((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setFileIdx(0);
    taRef.current?.focus();
  };

  const deleteSession = async (s: OcSession) => {
    if (!projectId) return;
    const ctrl = track(new AbortController());
    try {
      await ocReq(
        `/api/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(s.id)}`,
        { method: "DELETE", signal: ctrl.signal },
      );
      setSessions((prev) => prev.filter((x) => x.id !== s.id));
      setAttentionFor(s.id, null);
      if (activeSessionIdRef.current === s.id) {
        const rest = sessions.filter((x) => x.id !== s.id);
        if (rest[0]) selectSession(rest[0]);
        else {
          setActiveSessionId(null);
          activeSessionIdRef.current = null;
          setMessages([]);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete session");
    } finally {
      controllersRef.current.delete(ctrl);
    }
  };

  // Local-only draft; the server session is created on first send so empty drafts never hit history.
  const newSession = () => {
    repairRef.current = false;
    activeSessionIdRef.current = null;
    setActiveSessionId(null);
    setMessages([]);
    setTodos([]);
    setFiles([]);
    setMentions([]);
    setShowDiff(false);
    setError(null);
    setNotice(null);
    setLoadingHistory(false);
    stickRef.current = true;
  };

  const createSession = async (): Promise<string | null> => {
    if (!projectId) return null;
    setCreatingSession(true);
    const ctrl = track(new AbortController());
    try {
      const s = await withRestart(() =>
        ocReq<OcSession>(`/api/opencode/${encodeURIComponent(projectId)}/proxy/session`, {
          method: "POST",
          body: "{}",
          signal: ctrl.signal,
        }),
      );
      setSessions((prev) => [s, ...prev]);
      activeSessionIdRef.current = s.id;
      setActiveSessionId(s.id);
      setMessages([]);
      setTodos([]);
      stickRef.current = true;
      return s.id;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create session");
      return null;
    } finally {
      controllersRef.current.delete(ctrl);
      setCreatingSession(false);
    }
  };

  const addFiles = async (list: FileList | File[]) => {
    const incoming = Array.from(list);
    const room = MAX_FILES - files.length;
    if (room <= 0) {
      setNotice(`Max ${MAX_FILES} attachments.`);
      return;
    }
    const accepted: DraftFile[] = [];
    for (const f of incoming.slice(0, room)) {
      if (f.size > MAX_FILE_BYTES) {
        setNotice(`${f.name}: skipped, larger than ${MAX_FILE_BYTES >> 20}MB`);
        continue;
      }
      try {
        accepted.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          mime: f.type || "application/octet-stream",
          dataUrl: await readFileAsDataUrl(f),
        });
      } catch {
        setNotice(`${f.name}: could not read file`);
      }
    }
    if (accepted.length > 0) {
      setNotice(null);
      setFiles((prev) => [...prev, ...accepted]);
    }
  };

  const send = async () => {
    const text = input.trim();
    if ((!text && files.length === 0) || !projectId) return;
    if (!running && starting) return;
    if (!running && !(await startServer())) return;
    const mc = /^\/model(?:\s+(\S*))?$/.exec(text);
    if (mc) {
      setInput("");
      const rawArg = (mc[1] ?? "").trim();
      const [modelArg = "", variantArg] = rawArg.split("#", 2);
      const arg = modelArg.toLowerCase();
      if (!arg) {
        if (models.length > 0) setShowPicker(true);
        else setNotice("No models loaded.");
        return;
      }
      const exact = models.find((m) => m.label.toLowerCase() === arg);
      const hits = exact ? [exact] : models.filter((m) => m.label.toLowerCase().includes(arg));
      if (hits.length === 0) setNotice(`No model matches "${modelArg}"`);
      else if (exact || hits.length === 1) {
        const match = hits[0];
        setSelectedModel(match);
        markModelUsed(match.label);
        if (variantArg !== undefined) {
          const variant = match.variants?.find(
            (item) => item.toLowerCase() === variantArg.toLowerCase(),
          );
          if (variant) {
            setSelectedVariant(variant);
            rememberModel(match.label, variant);
            setNotice(`Model → ${match.label} · ${variant}`);
          } else {
            setSelectedVariant(undefined);
            rememberModel(match.label);
            setNotice(`Unknown variant "${variantArg}" for ${match.label}`);
          }
        } else {
          setSelectedVariant(undefined);
          rememberModel(match.label);
          setNotice(`Model → ${match.label}`);
        }
      } else {
        setNotice(`${hits.length} matches: ${hits.slice(0, 8).map((m) => m.label).join(", ")}`);
      }
      return;
    }
    let sid = activeSessionIdRef.current;
    if (!sid) {
      sid = await createSession();
    }
    if (!sid || sendingFor === sid) return;
    const slash = /^\/([A-Za-z0-9][\w.:-]*)(?:\s+([\s\S]*))?$/.exec(text);
    const cmd = slash ? commands.find((c) => c.name === slash[1]) : undefined;
    if (text) {
      const rec = (historyRef.current[sid] ??= { items: [], cursor: 0, draft: "" });
      if (rec.items[rec.items.length - 1] !== text) rec.items.push(text);
      rec.cursor = rec.items.length;
      rec.draft = "";
    }
    setInput("");
    setError(null);
    setNotice(null);
    setSendingFor(sid);
    stickRef.current = true;
    const root = projects.find((p) => p.id === projectId)?.directory?.replace(/\/+$/, "") ?? "";
    const mentionParts = buildMentionParts(text, mentions, root);
    const optimisticId = `optimistic-${Date.now()}`;
    const optimistic: OcMessageEntry = {
      info: { id: optimisticId, role: "user", time: { created: Date.now() } },
      parts: [
        ...files.map((f, i) => ({
          id: `${optimisticId}-f${i}`,
          type: "file",
          mime: f.mime,
          filename: f.name,
          url: f.dataUrl,
        })),
        ...mentionParts.map((m, i) => ({ ...m, id: `${optimisticId}-m${i}` })),
        ...(text ? [{ id: `${optimisticId}-p`, type: "text", text }] : []),
      ],
    };
    setMessages((prev) => [...prev, optimistic]);
    markBusy(sid, true);
    const ctrl = track(new AbortController());
    const sameSession = () =>
      projectIdRef.current === projectId && activeSessionIdRef.current === sid;
    const deliver = async () => {
      if (cmd) {
        await ocReq(
          `/api/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(sid)}/command`,
          {
            method: "POST",
            body: JSON.stringify({
              command: cmd.name,
              arguments: slash?.[2]?.trim() ?? "",
              ...(selectedModel ? { model: selectedModel.label } : {}),
              ...(activeVariant ? { variant: activeVariant } : {}),
            }),
            signal: ctrl.signal,
          },
        );
        setFiles([]);
        return;
      }
      const res = await ocReq<OcMessageEntry>(
        `/api/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(sid)}/message`,
        {
          method: "POST",
          body: JSON.stringify({
            parts: [
              ...files.map((f) => ({ type: "file", mime: f.mime, filename: f.name, url: f.dataUrl })),
              ...mentionParts,
              ...(text ? [{ type: "text", text }] : []),
            ],
            agent: mode,
            ...(selectedModel
              ? { model: { providerID: selectedModel.providerID, modelID: selectedModel.modelID } }
              : {}),
            ...(activeVariant ? { variant: activeVariant } : {}),
          }),
          signal: ctrl.signal,
        },
      );
      if (sameSession()) setMessages((prev) => [...prev.filter((m) => m.info.id !== optimisticId), res]);
      setFiles([]);
      setMentions([]);
    };
    try {
      await withRestart(deliver);
    } catch (err) {
      if (sameSession()) setMessages((prev) => prev.filter((m) => m.info.id !== optimisticId));
      markBusy(sid, false);
      setError(err instanceof Error ? err.message : "Failed to send");
    } finally {
      controllersRef.current.delete(ctrl);
      setSendingFor((prev) => (prev === sid ? null : prev));
      if (sameSession()) void fetchMessages(projectId, sid);
    }
  };

  const compact = async () => {
    if (!projectId || !activeSessionId || !selectedModel || activeCompacting) return;
    const sid = activeSessionId;
    markCompacting(sid, true);
    const ctrl = track(new AbortController());
    try {
      await withRestart(() =>
        ocReq(
          `/api/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(sid)}/summarize`,
          {
            method: "POST",
            body: JSON.stringify({
              providerID: selectedModel.providerID,
              modelID: selectedModel.modelID,
            }),
            signal: ctrl.signal,
          },
        ),
      );
    } catch (err) {
      markCompacting(sid, false);
      setError(err instanceof Error ? err.message : "Failed to compact");
    } finally {
      controllersRef.current.delete(ctrl);
    }
  };

  const stop = async () => {
    if (!projectId || !activeSessionId) return;
    setAborting(true);
    const ctrl = track(new AbortController());
    try {
      await ocReq(
        `/api/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(activeSessionId)}/abort`,
        { method: "POST", signal: ctrl.signal },
      );
    } catch {
      // ignore — session.idle will reconcile
    } finally {
      controllersRef.current.delete(ctrl);
      setAborting(false);
    }
  };

  const replyPermission = async (reply: PermissionReply) => {
    if (!projectId || !permission) return;
    const req = permission;
    setPermission(null);
    setAttentionFor(req.sessionID, null);
    const ctrl = track(new AbortController());
    try {
      await ocReq(
        `/api/opencode/${encodeURIComponent(projectId)}/proxy/permission/${encodeURIComponent(req.requestID)}/reply`,
        { method: "POST", body: JSON.stringify({ reply }), signal: ctrl.signal },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reply");
    } finally {
      controllersRef.current.delete(ctrl);
    }
    if (activeSessionId) void fetchMessages(projectId, activeSessionId);
  };

  const replyQuestion = async (answers: string[][]) => {
    if (!projectId || !question) return;
    const req = question;
    answeredQuestionsRef.current.add(req.requestID);
    setQuestion(null);
    setAttentionFor(req.sessionID, null);
    const ctrl = track(new AbortController());
    try {
      await ocReq(
        `/api/opencode/${encodeURIComponent(projectId)}/proxy/question/${encodeURIComponent(req.requestID)}/reply`,
        { method: "POST", body: JSON.stringify({ answers }), signal: ctrl.signal },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to answer");
    } finally {
      controllersRef.current.delete(ctrl);
    }
    if (activeSessionId) void fetchMessages(projectId, activeSessionId);
  };

  const [scrolledUp, setScrolledUp] = useState(false);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    setScrolledUp(!stickRef.current);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = true;
    setScrolledUp(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionList.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setFileIdx((i) => (i + 1) % mentionList.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setFileIdx((i) => (i - 1 + mentionList.length) % mentionList.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applyMention(mentionList[Math.min(fileIdx, mentionList.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionDismissed(true);
        return;
      }
    }
    if (cmdList.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setCmdIdx((i) => (i + 1) % cmdList.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setCmdIdx((i) => (i - 1 + cmdList.length) % cmdList.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applyCommand(cmdList[Math.min(cmdIdx, cmdList.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissed(true);
        return;
      }
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const el = e.currentTarget;
      const multiline =
        e.key === "ArrowUp"
          ? el.value.slice(0, el.selectionStart).includes("\n")
          : el.value.slice(el.selectionEnd).includes("\n");
      if (multiline || !activeSessionId) return;
      const rec = (historyRef.current[activeSessionId] ??= { items: [], cursor: 0, draft: "" });
      if (rec.cursor === rec.items.length) rec.draft = input;
      const step = historyStep(rec.items, rec.cursor, e.key === "ArrowUp" ? -1 : 1, rec.draft);
      if (!step) return;
      rec.cursor = step.cursor;
      e.preventDefault();
      setInput(step.value);
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (ta) ta.setSelectionRange(ta.value.length, ta.value.length);
      });
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  const handleVoiceSend = useCallback((text: string) => {
    setInput((prev) => (prev ? `${prev.trimEnd()} ${text}` : text));
    setDismissed(false);
    taRef.current?.focus();
  }, []);

  const translateVoice = useCallback(async (text: string) => {
    try {
      const { ninerouterApiKey, ninerouterModel } = useSettingsStore.getState();
      const res = await fetch("/api/voice/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          apiKey: ninerouterApiKey || undefined,
          model: ninerouterModel || undefined,
        }),
      });
      if (!res.ok) throw new Error("Translation failed");
      const data = await res.json();
      return data.translated || text;
    } catch {
      return text;
    }
  }, []);

  const searching = sessionQuery.trim().length >= 2;

  const renderSessionRow = (s: OcSession, snippet?: string | null) => (
    <div
      key={s.id}
      className={`group flex items-center transition-colors ${
        s.id === activeSessionId ? "bg-neutral-800/80" : "hover:bg-neutral-800/60"
      }`}
    >
      <button
        onClick={() => selectSession(s)}
        className="block min-w-0 flex-1 px-3 py-1.5 text-left cursor-pointer"
      >
        <div className="flex items-center gap-1.5">
          {attention[s.id] === "question" ? (
            <HelpCircle size={11} aria-label="Menunggu jawaban" className="shrink-0 text-amber-400" />
          ) : attention[s.id] === "permission" ? (
            <Shield size={11} aria-label="Menunggu izin" className="shrink-0 text-amber-400" />
          ) : sessionBusy[s.id] ? (
            <Loader2 size={11} aria-label="Running" className="shrink-0 animate-spin text-indigo-300" />
          ) : null}
          <span className="truncate text-xs text-neutral-100">{s.title || "Untitled"}</span>
        </div>
        {snippet ? (
          <div className="mt-0.5 line-clamp-2 text-[10px] text-neutral-400">{snippet}</div>
        ) : null}
        <div className="mt-1 text-[10px] text-neutral-500">
          {relTime(s.time?.updated ?? s.time?.created)}
        </div>
      </button>
      {running && (
        <button
          onClick={() => void deleteSession(s)}
          className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-700 hover:text-rose-300 group-hover:opacity-100 cursor-pointer"
          title="Delete session"
        >
          <Trash2 size={12} />
        </button>
      )}
    </div>
  );

  return (
    <div
      className="flex h-full w-full flex-col bg-neutral-950 text-neutral-100 select-text"
      onContextMenu={(e) => e.stopPropagation()}
    >
      {(running || sessions.length > 0) && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-neutral-800 px-2 py-1 sm:hidden">
          <button
            onClick={() => setShowSessionPicker(true)}
            className="flex min-w-0 flex-1 items-center gap-1.5 truncate rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-left text-xs text-neutral-100 cursor-pointer"
          >
            {activeSessionId && sessionBusy[activeSessionId] && (
              <Loader2 size={11} className="shrink-0 animate-spin text-indigo-300" />
            )}
            <span className="truncate">
              {sessions.find((s) => s.id === activeSessionId)?.title || "New session"}
            </span>
          </button>
          <button
            onClick={() => setShowDiff((v) => !v)}
            disabled={!activeSessionId}
            className={`flex h-7 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10px] transition-colors disabled:opacity-40 cursor-pointer ${
              showDiff
                ? "border-neutral-700 bg-neutral-800 text-white"
                : "border-neutral-800 bg-neutral-900 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
            }`}
            title="View files edited in this session"
          >
            <GitCompare size={12} />
            Changes
            {showDiff === false && sessionDiffs.length > 0 && (
              <span className="rounded bg-neutral-700 px-1 font-mono text-[9px] text-neutral-200">
                {sessionDiffs.length}
              </span>
            )}
          </button>
          <button
              onClick={newSession}
            disabled={!running || creatingSession}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-neutral-800 bg-neutral-900 text-neutral-200 hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
            title="New session"
          >
            {creatingSession ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Plus size={14} />
            )}
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Session list */}
        <div className="hidden w-56 shrink-0 flex-col border-r border-neutral-800 sm:flex">
          <div className="flex items-center gap-2 border-b border-neutral-800 px-2 py-1">
            <span className="flex-1 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              Sessions
            </span>
            <button
              onClick={() => setShowDiff((v) => !v)}
              disabled={!activeSessionId}
              className={`flex items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] transition-colors disabled:opacity-40 cursor-pointer ${
                showDiff
                  ? "border-neutral-700 bg-neutral-800 text-white"
                  : "border-neutral-800 bg-neutral-900 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
              }`}
              title="View files edited in this session"
            >
              <GitCompare size={12} />
              Changes
              {showDiff === false && sessionDiffs.length > 0 && (
                <span className="rounded bg-neutral-700 px-1 font-mono text-[9px] text-neutral-200">
                  {sessionDiffs.length}
                </span>
              )}
            </button>
            <button
            onClick={newSession}
              disabled={!running || creatingSession}
              className="rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40 cursor-pointer"
              title="New session"
            >
              {creatingSession ? (
                <Loader2 size={14} className="animate-spin text-neutral-300" />
              ) : (
                <Plus size={14} />
              )}
            </button>
          </div>
          <div className="border-b border-neutral-800 px-2 py-1">
            <input
              value={sessionQuery}
              onChange={(e) => setSessionQuery(e.target.value)}
              placeholder="Search history…"
              className="w-full rounded-md border border-neutral-800 bg-neutral-950/70 px-2 py-1 text-xs text-neutral-100 outline-none placeholder:text-neutral-600"
            />
          </div>
          <div className="flex-1 overflow-y-auto py-1">
            {searching ? (
              searchLoading && searchHits.length === 0 ? (
                <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-neutral-500">
                  <Loader2 size={12} className="shrink-0 animate-spin" />
                  Searching…
                </div>
              ) : searchHits.length === 0 ? (
                <div className="px-3 py-2.5 text-xs text-neutral-500">No matches.</div>
              ) : (
                searchHits.map((s) => renderSessionRow(s, s.snippet))
              )
            ) : statusLoading || (running && sessionsLoading && sessions.length === 0) ? (
              <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-neutral-500">
                <Loader2 size={12} className="shrink-0 animate-spin" />
                {running ? "Loading sessions…" : "Connecting…"}
              </div>
            ) : sessions.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-neutral-500">
                {running ? "No sessions yet." : "No session history."}
              </div>
            ) : (
              sessions.map((s) => renderSessionRow(s))
            )}
          </div>
        </div>

        {/* Thread + composer */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="min-h-0 flex-1 select-text touch-auto space-y-3 overflow-y-auto overflow-x-hidden px-3 py-2.5"
          >
            {statusLoading && !running ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-neutral-500">
                <Loader2 size={14} className="animate-spin" /> Checking server…
              </div>
            ) : !activeSessionId ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-500">
                {running
                  ? "New session — type a message below to start."
                  : "Pick a session to review, or type to start."}
              </div>
            ) : showDiff ? (
              <SessionDiff
                diffs={sessionDiffs}
                root={projects.find((p) => p.id === projectId)?.directory}
              />
            ) : loadingHistory ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-neutral-500">
                <Loader2 size={14} className="animate-spin" /> Loading conversation…
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2.5 text-neutral-600">
                <MessageSquarePlus size={30} strokeWidth={1.5} />
                <p className="text-sm">New session — type a message below to start.</p>
              </div>
            ) : (
              <>
                {messages.map((m) => (
                  <MessageRow key={m.info.id} entry={m} />
                ))}
                {activeBusy ? (
                  <div className="flex items-center gap-2 text-xs text-neutral-500">
                    <Loader2 size={12} className="animate-spin" />{" "}
                    {aborting ? "stopping…" : sending ? "thinking…" : "working…"}
                    {turnStartMs != null && (
                      <span className="font-mono text-neutral-600">
                        {formatDuration(Math.max(0, now - turnStartMs))}
                      </span>
                    )}
                  </div>
                ) : lastDuration != null ? (
                  <div className="text-[11px] text-neutral-600">
                    done in {formatDuration(lastDuration)}
                  </div>
                ) : null}
              </>
            )}
          </div>

          {scrolledUp && (
            <button
              onClick={scrollToBottom}
              title="Scroll to bottom"
              className="absolute bottom-2 right-4 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-neutral-700 bg-neutral-800/90 text-neutral-300 shadow-lg transition-colors hover:bg-neutral-700 hover:text-white cursor-pointer"
            >
              <ArrowDown size={14} />
            </button>
          )}
          </div>

          {activeSessionId && todos.length > 0 && (
            <details open className="shrink-0 border-t border-neutral-800 bg-neutral-900/95">
              <summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                <ListChecks size={13} className="shrink-0 text-sky-300" />
                Plan
                <span className="ml-auto font-mono text-[10px] normal-case tracking-normal text-neutral-500">
                  {todos.filter((t) => t.status === "completed").length}/{todos.length}
                </span>
              </summary>
              <ul className="max-h-44 space-y-1 overflow-y-auto px-3 pb-2">
                {todos.map((t, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs">
                    {t.status === "completed" ? (
                      <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-emerald-300" />
                    ) : t.status === "in_progress" ? (
                      <Loader2 size={12} className="mt-0.5 shrink-0 animate-spin text-sky-300" />
                    ) : (
                      <Circle size={12} className="mt-0.5 shrink-0 text-neutral-600" />
                    )}
                    <span
                      className={
                        t.status === "completed" ? "text-neutral-500 line-through" : "text-neutral-200"
                      }
                    >
                      {t.content}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {permission && (
            <div className="flex flex-wrap items-center gap-3 border-t border-neutral-800 bg-neutral-900/80 px-3 py-2">
              <span className="min-w-0 text-xs text-neutral-400">
                <span className="font-medium text-amber-300">Permission:</span>{" "}
                {permission.label}
                {permission.detail && (
                  <span className="ml-1 font-mono text-neutral-500">
                    {permission.detail}
                  </span>
                )}
              </span>
              <div className="ml-auto flex gap-1.5">
                <button
                  onClick={() => void replyPermission("once")}
                  className="inline-flex items-center justify-center rounded-lg bg-neutral-100 px-2.5 py-1.5 text-[11px] font-medium text-neutral-950 hover:bg-white cursor-pointer"
                >
                  Once
                </button>
                <button
                  onClick={() => void replyPermission("always")}
                  className="inline-flex items-center justify-center rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 cursor-pointer"
                >
                  Always
                </button>
                <button
                  onClick={() => void replyPermission("reject")}
                  className="inline-flex items-center justify-center rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-rose-300 hover:bg-neutral-800 cursor-pointer"
                >
                  Reject
                </button>
              </div>
            </div>
          )}

          {question && !permission && (
            <QuestionPanel
              key={question.requestID}
              question={question}
              onAnswer={(answers) => void replyQuestion(answers)}
            />
          )}

          <div className="shrink-0 bg-neutral-950/95 px-3 pb-3 pt-2">
            {notice && !error && (
              <div className="px-1 pb-1.5 text-xs text-neutral-500">{notice}</div>
            )}
            {error && (
              <div className="px-1 pb-1.5 text-xs text-rose-300">{error}</div>
            )}
            {files.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {files.map((f) => (
                  <span
                    key={f.id}
                    className="flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 py-1 pl-1 pr-1.5 text-[10px] text-neutral-300"
                  >
                    {f.mime.startsWith("image/") ? (
                      <img src={f.dataUrl} alt={f.name} className="h-6 w-6 rounded object-cover" />
                    ) : (
                      <FileText size={14} className="h-6 w-6 p-1 text-neutral-500" />
                    )}
                    <span className="max-w-32 truncate">{f.name}</span>
                    <button
                      onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      className="text-neutral-500 hover:text-rose-300 cursor-pointer"
                      title="Remove"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {activeSessionId && running && (
              <div className="mb-1.5 flex items-center justify-end px-0.5">
                <button
                  type="button"
                  onClick={() => void compact()}
                  disabled={activeBusy || activeCompacting || !selectedModel}
                  title={
                    ctxUsage?.pct != null && ctxUsage.limit
                      ? `Context ${ctxUsage.pct}% used (${formatTokens(ctxUsage.tokens)} / ${formatTokens(ctxUsage.limit)}) — click to compact`
                      : ctxUsage
                        ? `Context ${formatTokens(ctxUsage.tokens)} tokens — click to compact`
                        : "Compact context to free up space"
                  }
                  className="flex items-center gap-2 rounded-lg px-2 py-1 text-[10px] text-neutral-500 transition-colors hover:bg-neutral-800/60 hover:text-neutral-300 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                >
                  {activeCompacting ? (
                    <>
                      <Loader2 size={11} className="shrink-0 animate-spin text-indigo-300" />
                      <span className="text-indigo-300">Compacting…</span>
                    </>
                  ) : (
                    <>
                      <Minimize2 size={11} className="shrink-0" />
                      {ctxUsage?.pct != null && (
                        <span className="flex h-1.5 w-14 items-center overflow-hidden rounded-full bg-neutral-800">
                          <span className={ctxBarClass} style={{ width: `${ctxUsage.pct}%` }} />
                        </span>
                      )}
                      <span className="font-mono">
                        {ctxUsage
                          ? ctxUsage.pct != null
                            ? `${ctxUsage.pct}%`
                            : `${formatTokens(ctxUsage.tokens)} tok`
                          : ""}
                      </span>
                      <span>Compact</span>
                    </>
                  )}
                </button>
              </div>
            )}
            <div className="relative">
              {cmdList.length > 0 && (
                <div className="absolute bottom-full left-0 z-10 mb-2 max-h-60 w-96 max-w-full overflow-y-auto rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
                  {cmdList.map((c, i) => (
                    <button
                      key={c.name}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyCommand(c);
                      }}
                      className={`flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left cursor-pointer ${
                        i === Math.min(cmdIdx, cmdList.length - 1)
                          ? "bg-neutral-800"
                          : "hover:bg-neutral-800/60"
                      }`}
                    >
                      <span className="shrink-0 font-mono text-sm text-neutral-100">
                        /{c.name}
                      </span>
                      {c.description && (
                        <span className="truncate text-xs text-neutral-500">
                          {c.description}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {mentionList.length > 0 && (
                <div className="absolute bottom-full left-0 z-10 mb-2 max-h-60 w-96 max-w-full overflow-y-auto rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
                  {mentionList.map((path, i) => (
                    <button
                      key={path}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyMention(path);
                      }}
                      className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left cursor-pointer ${
                        i === Math.min(fileIdx, mentionList.length - 1)
                          ? "bg-neutral-800"
                          : "hover:bg-neutral-800/60"
                      }`}
                    >
                      <FileText size={12} className="shrink-0 text-neutral-500" />
                      <span className="truncate font-mono text-xs text-neutral-100">{path}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-end gap-1.5 rounded-2xl border border-neutral-800 bg-neutral-900 p-1.5 shadow-lg transition-colors focus-within:border-neutral-700">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={files.length >= MAX_FILES}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200 disabled:opacity-40 cursor-pointer"
                  title="Attach files"
                >
                  <Plus size={17} />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  onClick={() => {
                    if (!running) void startServer();
                    setShowPicker(true);
                  }}
                  className="flex h-9 shrink-0 items-center gap-1 rounded-xl px-2 font-mono text-[11px] text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200 cursor-pointer"
                  title={selectedModel ? `Model: ${selectedModel.label}` : "Select model"}
                >
                  {modelsLoading ? (
                    <Loader2 size={13} className="shrink-0 animate-spin" />
                  ) : (
                    <Cpu size={13} className="shrink-0" />
                  )}
                  <span className="hidden max-w-28 truncate sm:inline">
                    {selectedModel
                      ? selectedModel.name || selectedModel.label
                      : modelsLoading
                        ? "loading..."
                        : "model"}
                  </span>
                </button>
                <textarea
                  ref={taRef}
                  rows={1}
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    setDismissed(false);
                    setMentionDismissed(false);
                    setCmdIdx(0);
                  }}
                  onKeyDown={handleKeyDown}
                  onPaste={(e) => {
                    if (e.clipboardData.files.length > 0) {
                      e.preventDefault();
                      void addFiles(e.clipboardData.files);
                    }
                  }}
                  placeholder="Ask anything"
                  disabled={activeBusy}
                  className="min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-sm text-neutral-100 outline-none placeholder:text-xs placeholder:font-normal placeholder:text-neutral-600 disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => setMode(mode === "plan" ? "build" : "plan")}
                  aria-label={`${mode} mode`}
                  title={
                    mode === "plan"
                      ? "Plan mode — read-only (click for build)"
                      : "Build mode (click for plan)"
                  }
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                    mode === "plan"
                      ? "bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                      : "bg-neutral-800 text-white hover:bg-neutral-700"
                  }`}
                >
                  {MODES.map(
                    (m) =>
                      m.id === mode && <m.icon key={m.id} size={15} />,
                  )}
                </button>
                <button
                  onClick={() => setVoiceOpen(true)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-neutral-400 hover:bg-neutral-800 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
                  title="Voice input"
                >
                  <Mic size={15} />
                </button>
                {activeBusy ? (
                  <button
                    onClick={() => void stop()}
                    disabled={aborting}
                    aria-busy={aborting}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
                    title={aborting ? "Stopping…" : "Stop generating"}
                  >
                    {aborting ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Square size={14} />
                    )}
                  </button>
                ) : (
                  <button
                    onClick={() => void send()}
                    disabled={!input.trim() && files.length === 0}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-950 hover:bg-white disabled:opacity-40 cursor-pointer"
                    title="Send"
                  >
                    <ArrowUp size={17} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {showSessionPicker && (
        <SessionPicker
          sessions={sessions.map(
            (s): PickableSession => ({
              id: s.id,
              title: s.title,
              busy: !!sessionBusy[s.id],
              updated: s.time?.updated ?? s.time?.created,
            }),
          )}
          loading={statusLoading || (sessionsLoading && sessions.length === 0)}
          selectedId={activeSessionId}
          onSelect={(id) => {
            setShowSessionPicker(false);
            selectSession(id);
          }}
          onNew={() => {
            setShowSessionPicker(false);
            newSession();
          }}
          onDelete={(id) => {
            const s = sessions.find((x) => x.id === id);
            if (s) void deleteSession(s);
          }}
          onClose={() => setShowSessionPicker(false)}
        />
      )}

      {showPicker && (
        <ModelPicker
          models={models}
          selected={selectedModel}
          selectedVariant={activeVariant}
          onSelectVariant={(variant) => {
            setSelectedVariant(variant);
            if (selectedModel) rememberModel(selectedModel.label, variant);
            setNotice(variant ? `Variant → ${variant}` : "Variant → default");
          }}
          onSelect={(m) => {
            setSelectedModel(m);
            setSelectedVariant(undefined);
            markModelUsed(m.label);
            rememberModel(m.label);
            setNotice(`Model → ${m.label}`);
          }}
          onClose={() => setShowPicker(false)}
        />
      )}

      <VoiceInputOverlay
        isOpen={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        onSend={handleVoiceSend}
        onTranslate={translateVoice}
      />
    </div>
  );
}
