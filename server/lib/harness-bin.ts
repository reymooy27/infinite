import fs from "fs";
import os from "os";
import path from "path";

// Resolve the claude/codex CLI the same way hostd/opencode-hostd.mjs does.
// The backend often runs under systemd/pm2 with a PATH that excludes
// ~/.local/bin, ~/.bun/bin and nvm, so spawning the bare name fails with
// ENOENT even though the CLI is installed. Return the absolute path when we can
// find it; callers fall back to the bare name so a normal PATH still works.
export type HarnessBin =
  | "claude"
  | "codex"
  | "agy"
  | "omp"
  | "dsh"
  | "claude-agent-acp"
  | "codex-acp";

const ENV_VAR: Record<HarnessBin, string> = {
  claude: "CLAUDE_BIN",
  codex: "CODEX_BIN",
  agy: "AGY_BIN",
  omp: "OMP_BIN",
  dsh: "DSH_BIN",
  "claude-agent-acp": "CLAUDE_ACP_BIN",
  "codex-acp": "CODEX_ACP_BIN",
};

function candidates(name: HarnessBin): string[] {
  const list: string[] = [];
  const explicit = process.env[ENV_VAR[name]];
  if (explicit) list.push(explicit);
  for (const d of (process.env.PATH || "").split(path.delimiter)) {
    if (d) list.push(path.join(d, name));
  }
  const home = os.homedir();
  list.push(
    path.join(home, ".local", "bin", name),
    path.join(home, ".bun", "bin", name),
    path.join(home, ".npm-global", "bin", name),
    path.join(home, ".opencode", "bin", name),
    path.join("/usr/local/bin", name),
    path.join("/usr/bin", name),
  );
  try {
    const nvm = path.join(home, ".nvm", "versions", "node");
    for (const v of fs.readdirSync(nvm)) list.push(path.join(nvm, v, "bin", name));
  } catch {
    /* no nvm on this host */
  }
  return list;
}

export function resolveHarnessBin(name: HarnessBin): string {
  for (const c of candidates(name)) {
    try {
      fs.accessSync(c, fs.constants.X_OK);
      return c;
    } catch {
      /* not this candidate */
    }
  }
  return name;
}
