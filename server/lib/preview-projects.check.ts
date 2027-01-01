import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildRemotePreviewStartCommand,
  detectPreviewCommand,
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

// 1. Non-web project detection.
const rust = detectPreviewCommand(null, { files: ["Cargo.toml", "Cargo.lock"] });
assert.equal(rust.project, "rust");
assert.equal(rust.command, "cargo run");
assert.equal(rust.port, 8080);

const trunk = detectPreviewCommand(null, { files: ["Cargo.toml", "Trunk.toml"] });
assert.equal(trunk.command, "trunk serve --address 127.0.0.1 --port 8080");

const go = detectPreviewCommand(null, { files: ["go.mod", "go.sum"] });
assert.equal(go.project, "go");
assert.equal(go.command, "go run .");
assert.equal(go.port, 8080);

const android = detectPreviewCommand(null, {
  files: ["app/src/main/AndroidManifest.xml", "gradlew", "build.gradle.kts"],
  fallbackPort: 4000,
});
assert.equal(android.project, "android");
assert.equal(android.command, "./gradlew installDebug");
assert.equal(android.port, null);

const androidNoWrapper = detectPreviewCommand(null, {
  files: ["AndroidManifest.xml"],
});
assert.equal(androidNoWrapper.command, "gradle installDebug");

// package.json without scripts falls back to native manifests.
const mixed = detectPreviewCommand(
  { scripts: { build: "tsc" } },
  { files: ["package.json", "go.mod"] },
);
assert.equal(mixed.project, "go");
assert.equal(mixed.command, "go run .");

const unknown = detectPreviewCommand(null, { files: ["README.md"] });
assert.equal(unknown.command, null);
assert.equal(unknown.project, null);

// 2. Remote start command writes the real process-group pid even if setsid forks.
const remoteStart = buildRemotePreviewStartCommand({
  directory: "/srv/app",
  command: "cargo run",
  port: 8080,
  logFile: "/tmp/preview.log",
  pidFile: "/tmp/preview.pid",
});
assert.ok(remoteStart.includes("exec sh -c"));
assert.ok(remoteStart.includes("/tmp/preview.pid"));
assert.ok(remoteStart.includes("PORT=8080 HOST=127.0.0.1 cargo run"));

// 3. Portless local project starts and stops, and stop still reaches a child
// left behind after its shell leader exits.
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-preview-projects-"));
const pidFile = path.join(repo, "child.pid");
const manager = new LocalPreviewManager({ startupGraceMs: 5000 });
let childPid: number | null = null;
try {
  const portless = await manager.start({
    scopeId: "scope-projects",
    directory: repo,
    command: "echo android-task-done; sleep 5",
    port: null,
  });
  assert.equal(portless.port, null);
  assert.equal(portless.url, null);
  const stoppedPortless = await manager.stop(portless.id);
  assert.equal(stoppedPortless?.status, "stopped");

  const childScript = [
    "const fs = require('node:fs');",
    `fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));`,
    "setInterval(() => {}, 1000);",
  ].join(" ");
  const command = `${JSON.stringify(process.execPath)} -e ${JSON.stringify(childScript)} &`;
  const started = await manager.start({
    scopeId: "scope-projects",
    directory: repo,
    command,
    port: 4321,
  });
  await waitFor(() => fs.existsSync(pidFile));
  childPid = Number.parseInt(fs.readFileSync(pidFile, "utf8"), 10);
  assert.ok(childPid > 1);
  await waitFor(() => manager.get(started.id)?.status === "running");
  assert.equal(isAlive(childPid), true);

  const stopped = await manager.stop(started.id);
  assert.equal(stopped?.status, "stopped");
  await waitFor(() => !isAlive(childPid as number), 3000);
  assert.equal(isAlive(childPid), false, "child should be gone after stop");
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

console.log("preview-projects.check: ok");
