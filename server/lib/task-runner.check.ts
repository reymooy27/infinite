import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createLocalExecutor,
  createLocalFs,
  detectCommands,
  RunActiveError,
  RunManager,
  type RunRecord,
} from "./task-runner.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-task-runner-"));

function write(dir: string, rel: string, content: string) {
  const target = path.join(dir, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

async function waitForRun(manager: RunManager, id: string, timeoutMs = 8000): Promise<RunRecord> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = manager.get(id);
    if (run && run.status !== "running") return run;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Run ${id} did not finish in time`);
}

async function waitForOutput(manager: RunManager, id: string, needle: string, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = manager.get(id);
    if (run?.output.includes(needle)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Run ${id} never produced ${needle}`);
}

// 1. package.json detection uses the lockfile package manager.
const pkgDir = path.join(root, "pkg");
write(
  pkgDir,
  "package.json",
  JSON.stringify({
    scripts: {
      test: "vitest run",
      lint: "eslint .",
      "type-check": "tsc --noEmit",
      build: "vite build",
      dev: "vite",
    },
  }),
);
write(pkgDir, "pnpm-lock.yaml", "lockfileVersion: 9\n");
const pkgCommands = await detectCommands(createLocalFs(pkgDir));
assert.deepEqual(
  pkgCommands.map((c) => c.kind),
  ["test", "lint", "typecheck", "build", "dev"],
);
assert.deepEqual(
  pkgCommands.map((c) => c.command),
  [
    "pnpm run test",
    "pnpm run lint",
    "pnpm run type-check",
    "pnpm run build",
    "pnpm run dev",
  ],
);
assert.equal(pkgCommands[0].source, "package.json");

// The npm init placeholder test script is not a real check.
const npmDir = path.join(root, "npm");
write(
  npmDir,
  "package.json",
  JSON.stringify({
    scripts: {
      test: 'echo "Error: no test specified" && exit 1',
      build: "tsc",
    },
  }),
);
const npmCommands = await detectCommands(createLocalFs(npmDir));
assert.deepEqual(npmCommands.map((c) => c.kind), ["build"]);
assert.equal(npmCommands[0].command, "npm run build");

// 2. Fallbacks fill missing kinds from Makefile and Python config.
const pyDir = path.join(root, "python");
write(pyDir, "Makefile", "test:\n\techo make-test\nbuild:\n\techo build\n");
write(pyDir, "pyproject.toml", "[tool.pytest.ini_options]\n[tool.ruff]\nline-length = 100\n");
const pyCommands = await detectCommands(createLocalFs(pyDir));
assert.deepEqual(
  pyCommands.map((c) => [c.kind, c.command]),
  [
    ["test", "make test"],
    ["lint", "ruff check ."],
    ["build", "make build"],
  ],
);

const rustDir = path.join(root, "rust");
write(rustDir, "Cargo.toml", '[package]\nname = "demo"\n');
const rustCommands = await detectCommands(createLocalFs(rustDir));
assert.deepEqual(
  rustCommands.map((c) => c.kind),
  ["test", "lint", "typecheck", "build", "dev"],
);

// 3. Execution: env injection, exit codes, output capture and cancellation.
const runDir = path.join(root, "run");
write(
  runDir,
  "package.json",
  JSON.stringify({
    scripts: {
      test:
        "node -e \"console.log('hello-check'); console.log('PORT=' + (process.env.PORT ?? 'unset')); console.log('TASK=' + (process.env.INFINITE_TASK_ID ?? 'none'))\"",
      lint: "node -e \"console.log('ROOT_PORT=' + (process.env.PORT ?? 'unset'))\"",
      build: "node -e \"console.error('boom'); process.exit(3)\"",
      dev: "node -e \"console.log('started'); setTimeout(() => console.log('done'), 600)\"",
    },
  }),
);
const runCommands = await detectCommands(createLocalFs(runDir));
const commandById = new Map(runCommands.map((c) => [c.id, c]));
const manager = new RunManager();

const testRun = await manager.start({
  scopeId: "scope-run",
  command: commandById.get("package:test")!,
  directory: runDir,
  env: { PORT: "3102", INFINITE_TASK_ID: "task-1" },
  executor: createLocalExecutor(),
});
assert.equal(testRun.status, "running");
const passed = await waitForRun(manager, testRun.id);
assert.equal(passed.status, "passed");
assert.equal(passed.exitCode, 0);
assert.match(passed.output, /hello-check/);
assert.match(passed.output, /PORT=3102/);
assert.match(passed.output, /TASK=task-1/);
assert.ok(typeof passed.durationMs === "number" && passed.durationMs >= 0);
assert.ok(passed.finishedAt);

// A project-root run must not inherit the backend's own PORT.
const previousPort = process.env.PORT;
process.env.PORT = "9999";
let lintRun: RunRecord;
try {
  lintRun = await manager.start({
    scopeId: "scope-run",
    command: commandById.get("package:lint")!,
    directory: runDir,
    env: {},
    executor: createLocalExecutor(),
  });
  lintRun = await waitForRun(manager, lintRun.id);
} finally {
  if (previousPort === undefined) delete process.env.PORT;
  else process.env.PORT = previousPort;
}
assert.equal(lintRun.status, "passed");
assert.match(lintRun.output, /ROOT_PORT=unset/);

const failedRun = await manager.start({
  scopeId: "scope-run",
  command: commandById.get("package:build")!,
  directory: runDir,
  env: {},
  executor: createLocalExecutor(),
});
const failed = await waitForRun(manager, failedRun.id);
assert.equal(failed.status, "failed");
assert.equal(failed.exitCode, 3);
assert.match(failed.output, /boom/);

// Finished runs replay a snapshot to late subscribers.
const snapshotTypes: string[] = [];
let snapshotStatus = "";
manager.subscribe(lintRun.id, (event) => {
  snapshotTypes.push(event.type);
  if (event.type === "snapshot") snapshotStatus = event.run.status;
});
assert.deepEqual(snapshotTypes, ["snapshot"]);
assert.equal(snapshotStatus, "passed");

// One active run per scope; cancelling clears the guard.
const devCommand = commandById.get("package:dev")!;
const devRun = await manager.start({
  scopeId: "scope-run",
  command: devCommand,
  directory: runDir,
  env: {},
  executor: createLocalExecutor(),
});
let activeError: unknown = null;
try {
  await manager.start({
    scopeId: "scope-run",
    command: devCommand,
    directory: runDir,
    env: {},
    executor: createLocalExecutor(),
  });
} catch (err) {
  activeError = err;
}
assert.ok(activeError instanceof RunActiveError);
assert.equal(activeError.activeRunId, devRun.id);

await waitForOutput(manager, devRun.id, "started");
const cancelledRequest = manager.cancel(devRun.id);
assert.ok(cancelledRequest);
const cancelled = await waitForRun(manager, devRun.id);
assert.equal(cancelled.status, "cancelled");

const nextRun = await manager.start({
  scopeId: "scope-run",
  command: devCommand,
  directory: runDir,
  env: {},
  executor: createLocalExecutor(),
});
assert.notEqual(nextRun.id, devRun.id);
manager.cancel(nextRun.id);
const nextCancelled = await waitForRun(manager, nextRun.id);
assert.equal(nextCancelled.status, "cancelled");

// 4. Output is capped and marked truncated.
const loudDir = path.join(root, "loud");
write(
  loudDir,
  "package.json",
  JSON.stringify({ scripts: { lint: "node -e \"console.log('x'.repeat(200))\"" } }),
);
const loudCommands = await detectCommands(createLocalFs(loudDir));
const loudManager = new RunManager({ maxOutputBytes: 32 });
const loudRun = await loudManager.start({
  scopeId: "scope-loud",
  command: loudCommands[0],
  directory: loudDir,
  env: {},
  executor: createLocalExecutor(),
});
const loudDone = await waitForRun(loudManager, loudRun.id);
assert.equal(loudDone.status, "passed");
assert.equal(loudDone.truncated, true);
assert.match(loudDone.output, /\[output truncated\]/);
assert.equal(loudDone.output.includes("x".repeat(40)), false);

// Recent runs are listed newest-first.
const history = manager.listForScope("scope-run");
assert.ok(history.length >= 4);
assert.equal(history[0].id, nextRun.id);

fs.rmSync(root, { recursive: true, force: true });
console.log("task-runner.check: ok");
