import { isSafeAutomationUrl, type AutomationAction } from "./automationPlugins";

export interface RunAutomationOptions {
  runInTerminal?: (command: string) => boolean;
}

export interface RunAutomationResult {
  ok: boolean;
  outcome: "prompt" | "terminal" | "clipboard" | "url" | "blocked";
  message: string;
}

/**
 * Execute a declarative automation action.
 *
 * - prompt: append into the mounted AgentChat composer via a window event.
 * - command: write into the active terminal when available, otherwise copy it
 *   to the clipboard so the user can run it manually.
 * - url: open only http(s) URLs in a new tab.
 */
export async function runAutomationAction(
  action: AutomationAction,
  payload: string,
  options: RunAutomationOptions = {},
): Promise<RunAutomationResult> {
  const value = typeof payload === "string" ? payload.trim() : "";
  if (!value) {
    return { ok: false, outcome: "blocked", message: "Automation payload is empty" };
  }
  if (action === "prompt") {
    window.dispatchEvent(
      new CustomEvent("infinite-automation-prompt", { detail: value }),
    );
    return {
      ok: true,
      outcome: "prompt",
      message: "Prompt added to agent composer",
    };
  }
  if (action === "url") {
    if (!isSafeAutomationUrl(value)) {
      return {
        ok: false,
        outcome: "blocked",
        message: "Only http(s) URLs can be opened",
      };
    }
    window.open(value, "_blank", "noopener,noreferrer");
    return { ok: true, outcome: "url", message: "Opened URL in a new tab" };
  }
  if (options.runInTerminal?.(value)) {
    return {
      ok: true,
      outcome: "terminal",
      message: "Command sent to active terminal",
    };
  }
  try {
    await navigator.clipboard.writeText(value);
    return {
      ok: true,
      outcome: "clipboard",
      message: "No active terminal — command copied to clipboard",
    };
  } catch {
    return {
      ok: false,
      outcome: "blocked",
      message: "No active terminal and clipboard copy failed",
    };
  }
}
