// Freepi / pi equivalent of .claude/hooks/*.sh — enforces the verify loop in-session.
// Loaded automatically from .pi/extensions/.
//
// Stop gate: before the agent settles, run this repo's checks (npm test, lint,
// typecheck). If they fail, append a message and request one continuation so the
// agent fixes the code instead of finishing on red.
import { spawnSync } from "node:child_process";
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

export default function verifyLoop(pi: ExtensionAPI) {
  let continuations = 0;

  pi.on("before_agent_start", async (event) => {
    // A fresh user prompt starts a new episode: reset the retry budget.
    if (event.messageType === "user") continuations = 0;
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
