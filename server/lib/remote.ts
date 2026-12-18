import { runSSHCommand, type SSHConnection } from "./ssh.js";
import { fromSftpPath } from "./win-path.js";

export { fromSftpPath };

// One cross-platform command layer for REST routes (git, docker, sysmon).
// Windows OpenSSH defaults to cmd.exe, so POSIX commands (`uname`, `ls`,
// `cd --`, single-quote quoting) fail there. We detect the remote OS once per
// connection and, on Windows, run everything through Windows PowerShell with
// -EncodedCommand (base64 UTF-16LE), which sidesteps every shell-quoting issue.

export type RemoteOs = "posix" | "windows";

const osCache = new Map<number, RemoteOs>();

export async function detectRemoteOs(connection: SSHConnection): Promise<RemoteOs> {
  const cached = osCache.get(connection.id);
  if (cached) return cached;
  let os: RemoteOs = "posix";
  try {
    const { stdout, code } = await runSSHCommand(connection, "uname -s", { timeoutMs: 10000 });
    os = code === 0 && /(linux|darwin|bsd|solaris|aix|gnu)/i.test(stdout) ? "posix" : "windows";
  } catch {
    os = "posix";
  }
  osCache.set(connection.id, os);
  return os;
}

export function quotePowerShellArg(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function encodePowerShell(script: string): string {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`;
}

export function runPowerShell(
  connection: SSHConnection,
  script: string,
  opts: { timeoutMs?: number } = {},
) {
  return runSSHCommand(connection, encodePowerShell(script), opts);
}

/** Run `posix` on Linux/macOS, `powershell` (or `posix`) on Windows hosts. */
export async function runRemote(
  connection: SSHConnection,
  cmds: { posix: string; powershell?: string },
  opts: { timeoutMs?: number } = {},
) {
  const os = await detectRemoteOs(connection);
  if (os === "windows") return runPowerShell(connection, cmds.powershell ?? cmds.posix, opts);
  return runSSHCommand(connection, cmds.posix, opts);
}