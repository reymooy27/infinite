import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildRemotePreviewStartCommand,
  buildRemotePreviewStopCommand,
  LocalPreviewManager,
} from "./preview-servers.js";

async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("waitFor timed out");
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const repo = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-preview-stop-"));
const pidFile = path.join(repo, "child.pid");
const manager = new LocalPreviewManager({ startupGraceMs: 5000 });
let childPid: number | null = null;
try {
  // The parent process spawns a long-lived grandchild, like `npm run dev`
  // spawning the framework dev server. Stopping must terminate both.
  const script = [
    "const { spawn } = require('node:child_process');",
    "const fs = require('node:fs');",
    "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
    `fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));`,
    "setInterval(() => {}, 1000);",
  ].join(" ");
  const command = `${JSON.stringify(process.execPath)} -e ${JSON.stringify(script)}`;

  const started = await manager.start({
    scopeId: "scope-stop",
    directory: repo,
    command,
    port: 4123,
  });
  await waitFor(() => fs.existsSync(pidFile));
  childPid = Number.parseInt(fs.readFileSync(pidFile, "utf8"), 10);
  assert.ok(childPid > 1);
  assert.equal(isAlive(childPid), true);

  const stopped = await manager.stop(started.id);
  assert.equal(stopped?.status, "stopped");
  await waitFor(() => !isAlive(childPid as number), 3000);
  assert.equal(isAlive(childPid), false, "grandchild process should be terminated");
  childPid = null;
} finally {
  if (childPid) {
    try {
      process.kill(childPid, "SIGKILL");
    } catch {
      // already gone
    }
  }
  manager.stopAll();
  fs.rmSync(repo, { recursive: true, force: true });
}

// Remote commands must start a process group and signal the whole group.
const remoteStart = buildRemotePreviewStartCommand({
  directory: "/srv/app",
  command: "npm run dev",
  port: 5173,
  logFile: "/tmp/preview.log",
});
assert.ok(remoteStart.includes("setsid"));
const remoteStop = buildRemotePreviewStopCommand(42);
assert.ok(remoteStop.includes("-42"), "remote stop should signal the process group");

console.log("preview-servers.stop.check: ok");
