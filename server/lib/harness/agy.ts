import type { HarnessEvent } from "../../routes/claude.js";
import { createCliHarnessAdapter, modelFlag } from "./cli.js";

// Antigravity CLI (`agy`) headless stream-json: `event` names the record
// (init, step_update, result). Text arrives as step_update text deltas.
export function normalizeAgyEvent(
  raw: Record<string, unknown>,
  sessionId = "",
): HarnessEvent | null {
  const event = typeof raw.event === "string" ? raw.event : "";

  if (event === "init") {
    const init = (raw.init ?? {}) as Record<string, unknown>;
    const id = String(raw.conversation_id ?? init.conversation_id ?? sessionId);
    return id ? { type: "session", sessionId: id } : null;
  }

  if (event === "step_update") {
    const step = (raw.step_update ?? {}) as Record<string, unknown>;
    const delta = typeof step.text_delta === "string" ? step.text_delta : "";
    const type = typeof step.step_type === "string" ? step.step_type : "";
    const sid = String(step.conversation_id ?? sessionId);
    if (delta && (!type || type === "agent_response")) {
      return {
        type: "message",
        sessionId: sid,
        role: "assistant",
        parts: [{ kind: "text", text: delta }],
      };
    }
    return null;
  }

  if (event === "result") {
    const result = (raw.result ?? {}) as Record<string, unknown>;
    const sid = String(result.conversation_id ?? sessionId);
    return {
      type: "result",
      sessionId: sid,
      isError: result.status !== "SUCCESS",
    };
  }

  return null;
}

export const agyAdapter = createCliHarnessAdapter("agy", {
  bin: "agy",
  buildArgs: (opts) => {
    const args = ["-p", opts.prompt, "--output-format", "stream-json"];
    const model = modelFlag(opts.model);
    if (model) args.push("--model", model);
    if (opts.resume) args.push("--conversation", opts.resume);
    if (opts.mode === "plan") {
      args.push("--mode", "plan");
    } else {
      args.push("--mode", "accept-edits", "--dangerously-skip-permissions");
    }
    return args;
  },
  normalize: normalizeAgyEvent,
});
