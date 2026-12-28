import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  appendLogs,
  buildRemotePreviewDetectCommand,
  buildRemotePreviewInspectCommand,
  buildRemotePreviewLogsCommand,
  buildRemotePreviewStartCommand,
  buildRemotePreviewStatusCommand,
  buildRemotePreviewStopCommand,
  detectPreviewCommand,
  isListeningLog,
  LocalPreviewManager,
  parsePort,
  parsePortFromLogs,
  parseRemotePid,
  parseRemotePreviewDetectOutput,
  parseRemotePreviewInspect,
  parseRemoteStatus,
  previewUrl,
  quoteShellArg,
} from "./preview-servers.js";

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("waitFor timed out");
}

// 1. Port helpers.
assert.equal(parsePort("3000"), 3000);
assert.equal(parsePort(" 5173 "), 5173);
assert.equal(parsePort(8080), 8080);
assert.equal(parsePort("0"), null);
assert.equal(parsePort("65536"), null);
assert.equal(parsePort("abc"), null);
assert.equal(parsePort("3000x"), null);
assert.equal(parsePort(-1), null);
assert.equal(previewUrl(5173), "http://127.0.0.1:5173");

// 2. Dev command detection.
const npmDetect = detectPreviewCommand({
  scripts: { build: "vite build", dev: "vite", start: "node server.js" },
});
assert.equal(npmDetect.script, "dev");
assert.equal(npmDetect.command, "npm run dev");
assert.equal(npmDetect.port, 5173);
assert.deepEqual(npmDetect.scripts, ["build", "dev", "start"]);

const pnpmDetect = detectPreviewCommand(
  { scripts: { start: "next dev -p 4100" } },
  { lockfiles: ["pnpm-lock.yaml"], fallbackPort: 9000 },
);
assert.equal(pnpmDetect.command, "pnpm run start");
assert.equal(pnpmDetect.port, 4100);

const yarnDetect = detectPreviewCommand(
  { scripts: { preview: "astro preview --port=4322" } },
  { lockfiles: ["yarn.lock"] },
);
assert.equal(yarnDetect.command, "yarn preview");
assert.equal(yarnDetect.port, 4322);

const bunDetect = detectPreviewCommand(
  { scripts: { "dev:web": "nuxt dev" } },
  { lockfiles: ["bun.lockb"] },
);
assert.equal(bunDetect.script, "dev:web");
assert.equal(bunDetect.command, "bun run dev:web");
assert.equal(bunDetect.port, 3000);

const fallbackDetect = detectPreviewCommand(
  { scripts: { dev: "node ./scripts/start.js" } },
  { fallbackPort: 4567 },
);
assert.equal(fallbackDetect.command, "npm run dev");
assert.equal(fallbackDetect.port, 4567);

const noScripts = detectPreviewCommand({ scripts: { build: "tsc" } }, { fallbackPort: 4000 });
assert.equal(noScripts.command, null);
assert.equal(noScripts.script, null);
assert.equal(noScripts.port, 4000);
assert.equal(detectPreviewCommand(null).command, null);

// 3. Log parsing.
const logs = [
  "VITE v5 ready in 120 ms",
  "  Local:   http://localhost:5173/",
  "  Network: http://192.168.1.2:5173/",
  "Local: http://localhost:5000/",
];
assert.equal(parsePortFromLogs(logs), 5000);
assert.equal(parsePortFromLogs(["no url here"]), null);
assert.equal(parsePortFromLogs(["http://127.0.0.1:3000"]), 3000);
assert.equal(isListeningLog("Local: http://localhost:5173/"), true);
assert.equal(isListeningLog("ready in 5 ms"), true);
assert.equal(isListeningLog("compiling modules"), false);
assert.deepEqual(appendLogs(["a", "b"], ["c", "d"], 3), ["b", "c", "d"]);

// 4. StackedLog remote command quoting / parsing.
assert.equal(quoteShellArg("/tmp/it's"), "'/tmp/it'\\''s'");
const startCmd = buildRemotePreviewStartCommand({
  directory: "/tmp/it's work",
  command: "npm run dev",
  port: 5173,
  logFile: "/tmp/preview log.txt",
});
assert.ok(startCmd.includes("cd -- '/tmp/it'\\''s work'"));
assert.ok(startCmd.includes("PORT=5173 HOST=127.0.0.1 npm run dev"));
assert.ok(startCmd.includes("nohup sh -c"));
assert.ok(startCmd.includes("> '/tmp/preview log.txt' 2>&1"));
assert.ok(startCmd.endsWith("echo $!)"));
assert.equal(parseRemotePid("12345\n"), 12345);
assert.equal(parseRemotePid("noise\n\n678\n"), 678);
assert.equal(parseRemotePid("abc"), null);
assert.equal(parseRemotePid("0"), null);
assert.equal(buildRemotePreviewStatusCommand(42), "kill -0 42 2>/dev/null && echo running || echo stopped");
assert.throws(() => buildRemotePreviewStatusCommand(0), /Invalid preview process id/);
assert.throws(() => buildRemotePreviewStopCommand(-5), /Invalid preview process id/);
assert.ok(buildRemotePreviewStopCommand(42).includes("kill -9 42"));
assert.ok(buildRemotePreviewLogsCommand("/tmp/x y.log", 50).includes("tail -n 50 -- '/tmp/x y.log'"));
assert.equal(parseRemoteStatus("running\n"), "running");
assert.equal(parseRemoteStatus("stopped\n"), "stopped");

const inspectCmd = buildRemotePreviewInspectCommand(42, "/tmp/preview.log");
assert.ok(inspectCmd.includes("@@INFINITE_PREVIEW_STATUS"));
assert.ok(inspectCmd.includes("@@INFINITE_PREVIEW_LOG"));
assert.ok(inspectCmd.includes("tail -n 200 -- '/tmp/preview.log'"));
const inspectParsed = parseRemotePreviewInspect(
  [
    "@@INFINITE_PREVIEW_STATUS",
    "running",
    "@@INFINITE_PREVIEW_LOG",
    "line one",
    "Local: http://localhost:4321/",
  ].join("\n"),
);
assert.equal(inspectParsed.status, "running");
assert.deepEqual(inspectParsed.logs, ["line one", "Local: http://localhost:4321/"]);
const stoppedParsed = parseRemotePreviewInspect(
  "@@INFINITE_PREVIEW_STATUS\nstopped\n@@INFINITE_PREVIEW_LOG\n",
);
assert.equal(stoppedParsed.status, "stopped");
assert.deepEqual(stoppedParsed.logs, []);

const detectCmd = buildRemotePreviewDetectCommand("/srv/my app");
assert.ok(detectCmd.includes("cd -- '/srv/my app'"));
assert.ok(detectCmd.includes("package.json"));
assert.ok(detectCmd.includes("pnpm-lock.yaml"));
const detectParsed = parseRemotePreviewDetectOutput(
  [
    "@@INFINITE_PREVIEW_PKG",
    JSON.stringify({ scripts: { dev: "vite --port 6000" } }),
    "",
    "@@INFINITE_PREVIEW_LOCK",
    "pnpm-lock.yaml",
    "package-lock.json",
  ].join("\n"),
);
assert.deepEqual(detectParsed.lockfiles, ["pnpm-lock.yaml", "package-lock.json"]);
const remoteDetection = detectPreviewCommand(detectParsed.pkg, {
  lockfiles: detectParsed.lockfiles,
});
assert.equal(remoteDetection.command, "pnpm run dev");
assert.equal(remoteDetection.port, 6000);
assert.deepEqual(parseRemotePreviewDetectOutput("garbage"), { pkg: null, lockfiles: [] });

// 5. Local manager lifecycle with a real shell process.
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-preview-"));
const manager = new LocalPreviewManager({ startupGraceMs: 5000, maxLogLines: 3 });
try {
  await assert.rejects(
    () =>
      manager.start({
        scopeId: "scope-1",
        directory: path.join(repo, "missing"),
        command: "echo hi",
        port: 4000,
      }),
    /Project directory not found/,
  );
  await assert.rejects(
    () =>
      manager.start({
        scopeId: "scope-1",
        directory: repo,
        command: " ",
        port: 4000,
      }),
    /Command is required/,
  );
  await assert.rejects(
    () =>
      manager.start({
        scopeId: "scope-1",
        directory: repo,
        command: "echo hi",
        port: "nope",
      }),
    /Invalid port/,
  );

  const started = await manager.start({
    scopeId: "scope-1",
    directory: repo,
    command:
      "printf 'booting\\nready in 5ms\\nLocal: http://localhost:4321/\\n'; sleep 5",
    port: 4000,
  });
  assert.equal(started.status, "starting");
  assert.equal(started.url, "http://127.0.0.1:4000");
  assert.equal(started.remote, false);
  assert.equal(started.scopeId, "scope-1");
  assert.ok(started.pid);

  await waitFor(() => {
    const info = manager.get(started.id);
    return Boolean(info && info.logs.some((line) => line.includes("localhost:4321")));
  });
  const running = manager.get(started.id);
  assert.equal(running?.status, "running");
  assert.equal(running?.port, 4321);
  assert.equal(running?.url, "http://127.0.0.1:4321");
  assert.ok((running?.logs.length ?? 0) <= 3);
  assert.deepEqual(
    manager.list("scope-1").map((item) => item.id),
    [started.id],
  );
  assert.deepEqual(manager.list("other-scope"), []);

  // A second active server on the same port is rejected.
  await assert.rejects(
    () =>
      manager.start({
        scopeId: "scope-1",
        directory: repo,
        command: "sleep 5",
        port: 4321,
      }),
    /already used/,
  );

  const restarted = await manager.restart(started.id);
  assert.notEqual(restarted.id, started.id);
  assert.equal(restarted.status, "starting");
  const old = manager.get(started.id);
  assert.equal(old?.status, "stopped");
  const stoppedNew = await manager.stop(restarted.id);
  assert.equal(stoppedNew?.status, "stopped");

  // Non-zero exit marks the server as failed.
  const bad = await manager.start({
    scopeId: "scope-1",
    directory: repo,
    command: "echo boom; exit 7",
    port: 5001,
  });
  await waitFor(() => manager.get(bad.id)?.status === "error");
  const failed = manager.get(bad.id);
  assert.equal(failed?.exitCode, 7);
  assert.equal(failed?.error, "Exited with code 7");
  assert.ok(failed?.logs.some((line) => line.includes("boom")));

  const missing = await manager.stop("does-not-exist");
  assert.equal(missing, null);
} finally {
  manager.stopAll();
  fs.rmSync(repo, { recursive: true, force: true });
}

console.log("preview-servers.check: ok");
