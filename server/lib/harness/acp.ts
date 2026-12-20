import type { HarnessEvent } from "../../routes/claude.js";
import type { HarnessBin } from "../harness-bin.js";
import type { RunHarnessOptions, RunHarnessResult } from "./adapter.js";
import { execHarness, type ExecHandle } from "./exec.js";

interface RpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface PendingPermission {
  rpcId: string | number;
  options: Array<{ optionId: string; kind?: string }>;
}

function permissionDetail(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const i = input as Record<string, unknown>;
  const pick =
    (typeof i.command === "string" && i.command) ||
    (typeof i.file_path === "string" && i.file_path) ||
    (typeof i.path === "string" && i.path) ||
    (typeof i.pattern === "string" && i.pattern) ||
    (typeof i.url === "string" && i.url) ||
    "";
  return String(pick).slice(0, 200);
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (!item || typeof item !== "object") return "";
        const c = item as Record<string, unknown>;
        if (c.type === "content" && c.content && typeof c.content === "object") {
          const inner = c.content as Record<string, unknown>;
          return typeof inner.text === "string" ? inner.text : "";
        }
        return typeof c.text === "string" ? c.text : "";
      })
      .join("");
  }
  if (content && typeof content === "object") {
    const c = content as Record<string, unknown>;
    if (typeof c.text === "string") return c.text;
  }
  return "";
}

function toolOutput(update: Record<string, unknown>): string {
  if (update.rawOutput !== undefined) {
    return typeof update.rawOutput === "string"
      ? update.rawOutput
      : JSON.stringify(update.rawOutput);
  }
  return textFromContent(update.content);
}

interface AcpMode {
  id?: string;
  name?: string;
}

function pickModeId(
  bin: HarnessBin,
  mode: "plan" | "build" | undefined,
  available: AcpMode[],
): string | undefined {
  const find = (...patterns: string[]) =>
    available.find((m) => {
      const id = String(m.id ?? "").toLowerCase();
      const name = String(m.name ?? "").toLowerCase();
      return patterns.some((p) => id.includes(p) || name.includes(p));
    })?.id;
  if (bin === "codex-acp") {
    if (mode === "plan") return find("read-only", "read only");
    return (
      find("agent-full-access", "full access", "full-access") ??
      find("workspace-write", "workspace") ??
      find("agent")
    );
  }
  if (mode === "plan") return find("plan");
  return (
    find("bypasspermissions", "bypass permissions", "bypass") ??
    find("acceptedits", "accept edits", "accept")
  );
}

function pickModelValue(
  config: Record<string, unknown>,
  model: string,
): string | undefined {
  const options = Array.isArray(config.options)
    ? (config.options as Array<Record<string, unknown>>)
    : [];
  const wanted = model.toLowerCase();
  const match =
    options.find((o) => String(o.value ?? "") === model) ??
    options.find((o) => String(o.value ?? "").toLowerCase().includes(wanted)) ??
    options.find((o) => String(o.name ?? "").toLowerCase().includes(wanted));
  const value = match?.value;
  return value === undefined || value === null ? undefined : String(value);
}

export async function runAcp(
  bin: HarnessBin,
  opts: RunHarnessOptions,
): Promise<RunHarnessResult> {
  let nextId = 1;
  const pending = new Map<string, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();
  const pendingPermissions = new Map<string, PendingPermission>();
  let handle: ExecHandle | null = null;
  let sessionId = "";
  let loadingSession = false;
  let textBuffer = "";
  let currentMessageId: string | null = null;

  const writeLine = (msg: unknown) => {
    if (!handle) return;
    handle.write(JSON.stringify(msg) + "\n");
  };

  const request = (method: string, params: unknown): Promise<unknown> => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(String(id), { resolve, reject });
      writeLine({ jsonrpc: "2.0", id, method, params });
    });
  };

  const respond = (id: string | number, result: unknown) => {
    writeLine({ jsonrpc: "2.0", id, result });
  };

  const emit = (event: HarnessEvent) => opts.onEvent(event);

  const flushText = () => {
    if (!textBuffer) return;
    const text = textBuffer;
    textBuffer = "";
    emit({
      type: "message",
      sessionId,
      role: "assistant",
      parts: [{ kind: "text", text }],
    });
  };

  const answerPermission = (requestId: string, reply: "once" | "always" | "reject") => {
    const req = pendingPermissions.get(requestId);
    if (!req) return;
    pendingPermissions.delete(requestId);
    const wanted =
      reply === "reject" ? "reject" : reply === "always" ? "allow_always" : "allow_once";
    const pick =
      req.options.find((o) => o.kind === wanted) ??
      req.options.find((o) =>
        reply === "reject"
          ? String(o.kind ?? "").startsWith("reject")
          : String(o.kind ?? "").startsWith("allow"),
      ) ??
      req.options[0];
    respond(
      req.rpcId,
      pick
        ? { outcome: { outcome: "selected", optionId: pick.optionId } }
        : { outcome: { outcome: "cancelled" } },
    );
  };
  opts.onResolveReady?.(answerPermission);

  const handleUpdate = (params: Record<string, unknown>) => {
    if (loadingSession) return;
    const update = (params.update ?? {}) as Record<string, unknown>;
    const kind = update.sessionUpdate;
    if (kind === "agent_message_chunk") {
      const content = update.content as Record<string, unknown> | undefined;
      const text =
        content && content.type === "text" && typeof content.text === "string"
          ? content.text
          : "";
      const messageId = typeof update.messageId === "string" ? update.messageId : null;
      if (messageId && currentMessageId && messageId !== currentMessageId) flushText();
      if (messageId) currentMessageId = messageId;
      textBuffer += text;
      return;
    }
    if (kind === "tool_call") {
      flushText();
      const toolCallId = String(update.toolCallId ?? "");
      if (!toolCallId) return;
      emit({
        type: "message",
        sessionId,
        role: "assistant",
        parts: [
          {
            kind: "tool",
            id: toolCallId,
            name: String(update.name ?? update.title ?? update.kind ?? "tool"),
            input: update.rawInput,
          },
        ],
      });
      return;
    }
    if (kind === "tool_call_update") {
      flushText();
      const toolCallId = String(update.toolCallId ?? "");
      if (!toolCallId) return;
      const status = String(update.status ?? "");
      const output = toolOutput(update);
      if (status === "completed" || status === "failed" || output) {
        emit({
          type: "message",
          sessionId,
          role: "assistant",
          parts: [
            {
              kind: "tool",
              id: toolCallId,
              name: "tool_result",
              output,
              isError: status === "failed",
            },
          ],
        });
      }
      return;
    }
  };

  const handleMessage = (msg: RpcMessage) => {
    if (msg.id !== undefined && msg.id !== null && !msg.method) {
      const p = pending.get(String(msg.id));
      if (!p) return;
      pending.delete(String(msg.id));
      if (msg.error) p.reject(new Error(String(msg.error.message ?? "ACP error")));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method && msg.id !== undefined && msg.id !== null) {
      if (msg.method === "session/request_permission") {
        const params = (msg.params ?? {}) as Record<string, unknown>;
        const toolCall = (params.toolCall ?? {}) as Record<string, unknown>;
        const requestId = String(msg.id);
        const options = Array.isArray(params.options)
          ? (params.options as Array<Record<string, unknown>>).map((o) => ({
              optionId: String(o.optionId ?? ""),
              kind: o.kind ? String(o.kind) : undefined,
            }))
          : [];
        pendingPermissions.set(requestId, { rpcId: msg.id, options });
        opts.onPermission?.({
          requestID: requestId,
          label: String(toolCall.title ?? toolCall.name ?? toolCall.kind ?? "tool"),
          detail: permissionDetail(toolCall.rawInput),
        });
        return;
      }
      respond(msg.id, null);
      return;
    }
    if (msg.method === "session/update") {
      handleUpdate((msg.params ?? {}) as Record<string, unknown>);
    }
  };

  const start = async () => {
    await request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        auth: { terminal: false },
      },
      clientInfo: { name: "Infinite", version: "1.0" },
    });
    let sessionInfo: Record<string, unknown> = {};
    if (opts.resume) {
      try {
        sessionInfo = ((await request("session/resume", {
          sessionId: opts.resume,
          cwd: opts.directory,
          mcpServers: [],
        })) ?? {}) as Record<string, unknown>;
        sessionId = opts.resume;
      } catch {
        try {
          loadingSession = true;
          sessionInfo = ((await request("session/load", {
            sessionId: opts.resume,
            cwd: opts.directory,
            mcpServers: [],
          })) ?? {}) as Record<string, unknown>;
          sessionId = opts.resume;
        } catch {
          sessionId = "";
        } finally {
          loadingSession = false;
        }
      }
    }
    if (!sessionId) {
      sessionInfo = ((await request("session/new", {
        cwd: opts.directory,
        mcpServers: [],
      })) ?? {}) as Record<string, unknown>;
      sessionId = String(sessionInfo.sessionId ?? "");
    }
    if (!sessionId) throw new Error("ACP agent did not return a session id");

    const modes = sessionInfo.modes as
      | { currentModeId?: string; availableModes?: AcpMode[] }
      | undefined;
    const modeId = pickModeId(bin, opts.mode, modes?.availableModes ?? []);
    if (modeId && modeId !== modes?.currentModeId) {
      await request("session/set_mode", { sessionId, modeId }).catch(() => {});
    }
    if (opts.model) {
      const configs = Array.isArray(sessionInfo.configOptions)
        ? (sessionInfo.configOptions as Array<Record<string, unknown>>)
        : [];
      const modelConfig =
        configs.find((c) => c.category === "model") ??
        configs.find((c) => c.id === "model" || c.id === "modelId");
      if (modelConfig) {
        const value = pickModelValue(modelConfig, opts.model);
        if (value !== undefined && value !== modelConfig.currentValue) {
          await request("session/set_config_option", {
            sessionId,
            configId: modelConfig.id,
            value,
          }).catch(() => {});
        }
      }
    }

    emit({ type: "session", sessionId });
    try {
      await request("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text: opts.prompt }],
      });
      flushText();
      emit({ type: "result", sessionId, isError: false });
    } catch (err) {
      flushText();
      emit({
        type: "result",
        sessionId,
        isError: true,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      handle?.close();
    }
  };

  return execHarness({
    bin,
    args: [],
    directory: opts.directory,
    signal: opts.signal,
    interactive: true,
    onStart: (h) => {
      handle = h;
      void start().catch((err) => {
        emit({ type: "error", message: err instanceof Error ? err.message : String(err) });
        handle?.close();
      });
    },
    onLine: (line) => {
      let msg: RpcMessage;
      try {
        msg = JSON.parse(line) as RpcMessage;
      } catch {
        return;
      }
      handleMessage(msg);
    },
    onError: (message) => emit({ type: "error", message }),
  });
}
