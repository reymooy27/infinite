import fs from "node:fs";
import { getHarness, type AgentKind } from "./harness-registry.js";

export type { AgentKind } from "./harness-registry.js";

function labelFor(agent: AgentKind): string {
  return getHarness(agent)?.label ?? agent;
}

/**
 * Reason the embedded agent cannot start for this project, or null if it can.
 *
 * The agent is spawned with `cwd = project.directory` on whichever host can see
 * that folder (the backend host, or the host daemon's machine for a
 * containerised backend). A project may keep an SSH connection for git/files
 * while the same folder also exists on that host, so `connectionId` is only a
 * hint: it explains a folder that is actually missing, it does not block on its
 * own. The real check is the folder, whose absence otherwise surfaces as a bare
 * ENOENT ("no such file or directory") that looks like a Git/agent bug.
 */
export function agentPreflight(
  project: { directory: string | null; connectionId: number | null },
  agent: AgentKind,
  opts: { checkLocalDirectory?: boolean } = {},
): string | null {
  const label = labelFor(agent);
  if (!project.directory) {
    return "This project has no working directory. Set one in the project settings.";
  }
  // Under the host daemon the folder lives on the host, not in the backend's
  // filesystem view; the daemon checks it (and names it) when asked to start.
  if (opts.checkLocalDirectory === false) return null;
  try {
    if (!fs.statSync(project.directory).isDirectory()) {
      return `The project path is not a folder on the backend host: ${project.directory}`;
    }
  } catch {
    if (project.connectionId != null) {
      return `This project's folder (${project.directory}) is on a remote machine, but the ${label} agent runs on the backend host, where that folder does not exist. Open a Terminal tab on that machine and run ${label} there, or set the project directory to a folder on the backend host.`;
    }
    return `The project directory does not exist on the backend host: ${project.directory}. Create it, or pick another folder.`;
  }
  return null;
}

/** Friendly ENOENT text for a missing agent binary. */
export function missingBinaryMessage(agent: AgentKind): string {
  if (agent === "opencode") {
    return 'opencode CLI not found on the backend host — install it with "curl -fsSL https://opencode.ai/install | bash"';
  }
  if (agent === "claude") {
    return 'claude CLI not found on the backend host — install Claude Code and run "claude /login"';
  }
  return 'codex CLI not found on the backend host — install it with "npm install -g @openai/codex" and run "codex login"';
}