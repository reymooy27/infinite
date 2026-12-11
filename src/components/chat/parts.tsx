import { useState } from "react";
import { AlertCircle, Check, CheckCircle2, ChevronRight, ListChecks, Loader2, Minimize2 } from "lucide-react";
import type { OcPart } from "@/apps/opencode-parts";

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
