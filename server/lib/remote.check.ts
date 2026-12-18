// Runnable self-check for the cross-platform remote helpers.
// Run: npx tsx server/lib/remote.check.ts   (exits non-zero on failure)
import assert from "node:assert/strict";
import { fromSftpPath, quotePowerShellArg, encodePowerShell } from "./remote.js";
import { agentPreflight } from "./agent-preflight.js";

// Windows OpenSSH SFTP paths (/C:/...) convert to shell-friendly C:/ paths.
assert.equal(fromSftpPath("/C:/Users/me/proj"), "C:/Users/me/proj");
assert.equal(fromSftpPath("C:\\Users\\me"), "C:/Users/me");
assert.equal(fromSftpPath("/home/rey/proj"), "/home/rey/proj"); // POSIX untouched

// PowerShell single-quote escaping.
assert.equal(quotePowerShellArg("a'b"), "'a''b'");
assert.equal(quotePowerShellArg("C:/My Folder"), "'C:/My Folder'");

// EncodedCommand round-trips the script (UTF-16LE base64) and never leaks quoting.
const script = "Set-Location -LiteralPath 'C:/My Folder'; & 'git' 'status'; exit $LASTEXITCODE";
const cmd = encodePowerShell(script);
assert.ok(cmd.startsWith("powershell -NoProfile -NonInteractive -EncodedCommand "));
const b64 = cmd.slice("powershell -NoProfile -NonInteractive -EncodedCommand ".length);
assert.equal(Buffer.from(b64, "base64").toString("utf16le"), script);

// Agent preflight: remote projects and missing local dirs get actionable errors.
assert.match(
  agentPreflight({ directory: "C:/work", connectionId: 3 }, "opencode") ?? "",
  /on a remote machine/,
);
assert.match(
  agentPreflight({ directory: "/definitely/not/here", connectionId: null }, "claude") ?? "",
  /does not exist on the backend host/,
);
assert.equal(
  agentPreflight({ directory: process.cwd(), connectionId: null }, "codex"),
  null,
);
// A project with an SSH connection whose folder *is* visible to the agent host
// must still start — the connection is for git/files, not a reason to refuse.
assert.equal(
  agentPreflight({ directory: process.cwd(), connectionId: 3 }, "opencode"),
  null,
);
// With the host daemon the folder is checked on the host, not here.
assert.equal(
  agentPreflight({ directory: "/not/here", connectionId: 3 }, "opencode", { checkLocalDirectory: false }),
  null,
);

console.log("remote.check: ok");
