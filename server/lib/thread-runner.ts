import { runHarnessStream as defaultRunHarnessStream } from "./harness-run.js";
import { hostdConfigured } from "./hostd.js";
import { agentPreflight } from "./agent-preflight.js";
import { createCheckpoint } from "./checkpoints.js";
import { resolveScope } from "./scope.js";
import { scopeEnv } from "./task-env.js";
import { logger } from "./logger.js";
import type { HarnessEvent } from "../routes/claude.js";
import type { HarnessMcpServer } from "./harness/adapter.js";
import { continueThreadPrompt } from "./thread-context.js";
import { getHarness } from "./harness-registry.js";
import {
  addPendingPermission,
  addPendingQuestion,
  broadcast,
  finishRun,
  setQuestionResolver,
  setRunResolver,
  type ThreadRun,
} from "./thread-runs.js";
import {
  addCheckpoint,
  appendThreadEvent,
  loadThreadMessages,
  preserveImportedThreadHistory,
  partsFromHarness,
  setProviderSession,
  updateThread,
  type ThreadDto,
} from "./thread-store.js";

let runHarnessStreamImpl: typeof defaultRunHarnessStream = defaultRunHarnessStream;

export function setThreadRunnerStreamForTests(
  fn: typeof defaultRunHarnessStream | null,
): void {
  runHarnessStreamImpl = fn ?? defaultRunHarnessStream;
}

export function partId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// A thread runs in its owning task's worktree when taskId is set, otherwise in
// the project root. Both resolve through the same scope helper the agent routes use.
export async function threadScope(
  thread: ThreadDto,
): Promise<{ directory: string | null; connectionId: number | null }> {
  const scope = await resolveScope(thread.taskId ?? thread.projectId);
  return { directory: scope?.directory ?? null, connectionId: scope?.connectionId ?? null };
}

export interface ExecuteThreadTurnInput {
  prompt: string;
  model?: string;
  mode?: "plan" | "build";
}

export interface ExecuteThreadTurnOptions {
  mcpServers?: HarnessMcpServer[];
  // Mirrors every streamed harness event (including synthesized permission
  // requests) to the caller so the orchestrator can react to worker activity.
  onEvent?: (event: HarnessEvent) => void;
}

export interface ExecuteThreadTurnResult {
  hadError: boolean;
  assistantText: string;
  error: string | null;
}

// Runs one harness turn for an already-created ThreadRun. Used by the HTTP SSE
// route and by the orchestrator (which passes an orchestration MCP server).
export async function executeThreadTurn(
  thread: ThreadDto,
  run: ThreadRun,
  input: ExecuteThreadTurnInput,
  options: ExecuteThreadTurnOptions = {},
): Promise<ExecuteThreadTurnResult> {
  const harness = getHarness(thread.harnessId);
  let hadError = false;
  let errorMessage: string | null = null;
  let assistantText = "";
  let resultText = "";
  const textChunks: string[] = [];
  let persist: Promise<void> = Promise.resolve();
  let providerSessionId = thread.providerSessionId;

  const finish = async (): Promise<ExecuteThreadTurnResult> => {
    setRunResolver(thread.id, null);
    setQuestionResolver(thread.id, null);
    await persist;
    await updateThread(thread.id, { status: hadError ? "error" : "idle" }).catch(() => {});
    finishRun(thread.id, run);
    const text = (resultText || textChunks.join("") || "").trim() || assistantText;
    if (text) assistantText = text;
    return { hadError, assistantText, error: errorMessage };
  };

  if (!harness) {
    hadError = true;
    errorMessage = `unknown harness: ${thread.harnessId}`;
    broadcast(thread.id, { type: "error", message: errorMessage });
    return finish();
  }
  if (harness.protocol !== "thread") {
    hadError = true;
    errorMessage = `${harness.label} threads stream through the ${harness.id} proxy`;
    broadcast(thread.id, { type: "error", message: errorMessage });
    return finish();
  }

  // Catch at construction, not in `finally`: the persist chain can reject while
  // runHarnessStream is still awaiting, and Node kills the process on an
  // unhandled rejection. Swallowing here keeps `persist` always-resolving.
  const track = (fn: () => Promise<void>) => {
    persist = persist.then(fn).catch((err) => {
      hadError = true;
      logger.error("[Threads] persist error", {
        threadId: thread.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  };

  try {
    const { directory, connectionId } = await threadScope(thread);
    if (!directory) {
      hadError = true;
      errorMessage = "Project has no directory";
      broadcast(thread.id, { type: "error", message: errorMessage });
      return finish();
    }
    const runProblem = agentPreflight(
      { directory, connectionId },
      harness.id,
      { checkLocalDirectory: !hostdConfigured },
    );
    if (runProblem) {
      hadError = true;
      errorMessage = runProblem;
      broadcast(thread.id, { type: "error", message: runProblem });
      return finish();
    }

    const prompt = input.prompt.trim();
    const runPrompt = thread.providerSessionId
      ? prompt
      : continueThreadPrompt(await loadThreadMessages(thread), prompt);
    await preserveImportedThreadHistory(thread);
    const checkpointLabel = prompt.slice(0, 60);
    const checkpoint = await createCheckpoint(directory, checkpointLabel).catch(() => null);
    if (checkpoint) await addCheckpoint(thread.id, checkpoint, checkpointLabel).catch(() => {});

    if (!thread.title || thread.title === "New task") {
      await updateThread(thread.id, { title: prompt.slice(0, 60) });
    }
    await updateThread(thread.id, {
      status: "running",
      ...(input.model ? { modelLabel: input.model } : {}),
    });
    await appendThreadEvent(thread.id, "user", [
      { id: partId(), type: "text", text: prompt },
    ]);

    const handle = (event: HarnessEvent) => {
      if (event.type === "error") {
        hadError = true;
        errorMessage = event.message;
      }
      if (event.type === "session") {
        if (event.sessionId && event.sessionId !== providerSessionId) {
          const sessionId = event.sessionId;
          providerSessionId = sessionId;
          track(() => setProviderSession(thread.id, sessionId, input.model ?? thread.modelLabel));
        }
      }
      if (event.type === "question") {
        addPendingQuestion(thread.id, event.question);
      }
      if (event.type === "message") {
        const role = event.role;
        if (role === "assistant") {
          for (const part of event.parts) {
            if (part.kind === "text" && part.text) textChunks.push(part.text);
          }
        }
        const parts = partsFromHarness(event.parts, partId());
        track(() => appendThreadEvent(thread.id, role, parts));
      }
      if (event.type === "result") {
        if (event.text) resultText = event.text;
        if (event.isError) {
          hadError = true;
          errorMessage = event.text || errorMessage || "Harness returned an error";
        }
      }
      if (event.type === "error") {
        const message = event.message;
        track(() =>
          appendThreadEvent(thread.id, "assistant", [{ id: partId(), type: "text", text: message }]),
        );
      }
      broadcast(thread.id, event);
      options.onEvent?.(event);
    };

    await runHarnessStreamImpl({
      harness: harness.id,
      directory,
      env: await scopeEnv(thread.taskId ?? undefined),
      prompt: runPrompt,
      model: input.model,
      resume: thread.providerSessionId ?? undefined,
      mode: input.mode,
      mcpServers: options.mcpServers,
      signal: run.controller.signal,
      onEvent: handle,
      onPermission: (perm) => {
        const entry = {
          requestID: perm.requestID,
          sessionId: providerSessionId ?? thread.id,
          label: perm.label,
          detail: perm.detail,
        };
        addPendingPermission(thread.id, entry);
        const permissionEvent = { type: "permission" as const, ...entry };
        broadcast(thread.id, permissionEvent);
        options.onEvent?.(permissionEvent);
      },
      onResolveReady: (resolve) => setRunResolver(thread.id, resolve),
      onQuestionResolveReady: (resolve) => setQuestionResolver(thread.id, resolve),
    });
  } catch (err) {
    hadError = true;
    errorMessage = err instanceof Error ? err.message : String(err);
    logger.error("[Threads] run error", { threadId: thread.id, error: errorMessage });
    broadcast(thread.id, { type: "error", message: errorMessage });
  }
  return finish();
}
