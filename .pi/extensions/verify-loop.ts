// Freepi / pi equivalent of .claude/hooks/*.sh — enforces the verify loop in-session.
// Loaded automatically from .pi/extensions/.
//
// Stop gate: before the agent settles, run this repo's checks (npm test, lint,
// typecheck). If they fail, append a message and request one continuation so the
// agent fixes the code instead of finishing on red.
import { spawnSync } from "node:child_process";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const CHECKS: Array<[string, string[]]> = [
  ["npm", ["test"]],
  ["npm", ["run", "lint"]],
  ["npm", ["run", "typecheck"]],
];

/** How many times a run may be continued before we give up and tell the user. */
const MAX_CONTINUATIONS = 2;

export interface RunResult {
  status: number | null;
  output: string;
}

export type Runner = (cmd: string, args: string[], cwd: string) => RunResult;

const defaultRunner: Runner = (cmd, args, cwd) => {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    timeout: 300_000,
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  return {
    status: res.status,
    output: `${res.stdout ?? ""}${res.stderr ?? ""}`,
  };
};

export interface CheckSummary {
  ok: boolean;
  output: string;
}

/** Runs every check, stopping at the first failure. */
export function runChecks(cwd: string, runner: Runner = defaultRunner): CheckSummary {
  let output = "";
  for (const [cmd, args] of CHECKS) {
    const label = `${cmd} ${args.join(" ")}`;
    const res = runner(cmd, args, cwd);
    output += `$ ${label}\n${res.output.trim()}\n\n`;
    if (res.status !== 0) return { ok: false, output: output.trim() };
  }
  return { ok: true, output: output.trim() };
}

/** True when the working tree has changes worth verifying (ignores guard/log dirs). */
export function hasChanges(cwd: string, runner: Runner = defaultRunner): boolean {
  const res = runner("git", ["status", "--porcelain"], cwd);
  if (res.status !== 0) return true;
  return res.output
    .split("\n")
    .map((line) => line.slice(3).trim())
    .filter(Boolean)
    .some((p) => !p.startsWith(".relay/") && !p.startsWith(".freepi/"));
}

/** Test file convention in this repo (see AGENTS.md). */
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|\.(test|spec|check)\./;
/** .env, .env.local, server/.env — secrets, never readable. */
const ENV_FILE = /(^|\/)\.env(\.|$)/;
const PROTECTED_BRANCHES = ["main", "master"];

/** Path relative to the project, forward slashes. */
export function relPath(input: string, cwd: string): string {
  return path.relative(cwd, path.resolve(cwd, input)).split(path.sep).join("/");
}

/** True if `rel` is committed on main or master. */
export function existsOnBase(rel: string, cwd: string, runner: Runner = defaultRunner): boolean {
  return PROTECTED_BRANCHES.some((b) => runner("git", ["cat-file", "-e", `${b}:${rel}`], cwd).status === 0);
}

/** True when a bash command would push to main/master (explicitly, or by being on it). */
export function pushesToProtected(command: string, cwd: string, runner: Runner = defaultRunner): boolean {
  if (!/\bgit\s+push\b/.test(command)) return false;
  if (/\bgit\s+push\b[^&|;]*\s(main|master)\b/.test(command)) return true;
  // No explicit branch: resolve the current one.
  const rest = command.replace(/^[\s\S]*\bgit\s+push\b/, "").trim();
  const hasRefspec = rest.split(/[\s&|;]/).some((t) => t && !t.startsWith("-") && t !== "origin" && t !== "upstream");
  if (hasRefspec) return false;
  const head = runner("git", ["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  return PROTECTED_BRANCHES.includes(head.output.trim());
}

export default function verifyLoop(pi: ExtensionAPI) {
  let continuations = 0;

  pi.on("before_agent_start", async (event) => {
    // A fresh user prompt starts a new episode: reset the retry budget.
    if (event.messageType === "user") continuations = 0;
  });

  // Guardrails: deny secrets, deny protected-branch pushes, block edits to
  // tests that already exist on the base branch.
  pi.on("tool_call", async (event, ctx) => {
    const name = event.toolName;
    if (name === "read" || name === "grep" || name === "edit" || name === "write") {
      const input = event.input as { path?: string };
      if (typeof input.path === "string") {
        const rel = relPath(input.path, ctx.cwd);
        if (ENV_FILE.test(rel)) {
          return { block: true, reason: `Blocked: ${rel} holds secrets and must not be read or written.` };
        }
        if ((name === "edit" || name === "write") && TEST_FILE.test(rel) && existsOnBase(rel, ctx.cwd)) {
          return { block: true, reason: `Blocked: ${rel} is an existing test. Add a new test file instead.` };
        }
      }
    }
    if (name === "bash") {
      const command = (event.input as { command?: string }).command ?? "";
      if (pushesToProtected(command, ctx.cwd)) {
        return { block: true, reason: "Blocked: pushing to main/master is not allowed. Open a PR from your feature branch." };
      }
    }
  });

  pi.on("agent_before_settle", async (event, ctx) => {
    if (!event.canContinue) return;
    if (!hasChanges(ctx.cwd)) return;

    const { ok, output } = runChecks(ctx.cwd);
    if (ok) {
      continuations = 0;
      return;
    }

    const tail = output.split("\n").slice(-30).join("\n");
    if (continuations >= MAX_CONTINUATIONS) {
      ctx.ui.notify(
        `Checks still failing after ${MAX_CONTINUATIONS} fix attempts. Stopping — fix the code manually.`,
        "error",
      );
      return;
    }
    continuations += 1;

    return {
      continue: true,
      entries: [
        {
          type: "custom_message" as const,
          customType: "verify-loop",
          display: true,
          content:
            "Checks failed. Fix the code, not the tests.\n\n" +
            "```\n" +
            tail +
            "\n```",
        },
      ],
    };
  });
}
