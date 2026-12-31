import { normalizeCodexEvent } from "../../routes/codex.js";
import type { HarnessAdapter, RunHarnessOptions } from "./adapter.js";
import { runAcp } from "./acp.js";
import { execHarness } from "./exec.js";

function mcpArgs(opts: RunHarnessOptions): string[] {
  const args: string[] = [];
  for (const server of opts.mcpServers ?? []) {
    const prefix = `mcp_servers.${server.name}`;
    if (server.url) {
      args.push("-c", `${prefix}.url=${JSON.stringify(server.url)}`);
      for (const [key, value] of Object.entries(server.headers ?? {})) {
        args.push("-c", `${prefix}.http_headers.${key}=${JSON.stringify(value)}`);
      }
    } else {
      args.push("-c", `${prefix}.command=${JSON.stringify(server.command ?? "")}`);
      args.push("-c", `${prefix}.args=${JSON.stringify(server.args ?? [])}`);
      for (const [key, value] of Object.entries(server.env ?? {})) {
        args.push("-c", `${prefix}.env.${key}=${JSON.stringify(value)}`);
      }
    }
  }
  return args;
}

export function buildArgs(opts: RunHarnessOptions): string[] {
  const sandbox = opts.mode === "plan" ? "read-only" : "danger-full-access";
  const approval = opts.mode === "plan" ? "on-request" : "never";
  if (opts.resume) {
    const args = ["exec", "resume", opts.resume, opts.prompt, "--json"];
    args.push("-c", `sandbox_mode=${sandbox}`);
    args.push("-c", `approval_policy=${approval}`);
    if (opts.model) args.push("-c", `model=${opts.model}`);
    args.push(...mcpArgs(opts));
    return args;
  }
  const args = ["exec", opts.prompt, "--json", "--skip-git-repo-check", "--sandbox", sandbox];
  args.push("-c", `approval_policy=${approval}`);
  if (opts.model) args.push("-c", `model=${opts.model}`);
  args.push(...mcpArgs(opts));
  return args;
}

export const codexAdapter: HarnessAdapter = {
  id: "codex",
  buildArgs: (opts) => buildArgs(opts),
  run: async (opts) => {
    if (process.env.CODEX_TRANSPORT !== "cli") return runAcp("codex-acp", opts);
    let threadId = opts.resume ?? "";
    return execHarness({
      bin: "codex",
      args: buildArgs(opts),
      directory: opts.directory,
      env: opts.env,
      signal: opts.signal,
      interactive: false,
      onLine: (line) => {
        try {
          const event = normalizeCodexEvent(JSON.parse(line), threadId);
          if (!event) return;
          if (event.type === "session") threadId = event.sessionId;
          opts.onEvent(event);
        } catch {
          /* not JSON */
        }
      },
      onError: (message) => opts.onEvent({ type: "error", message }),
    });
  },
};
