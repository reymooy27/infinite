import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildRemoteDiagnosticsCommand,
  parseEslintJson,
  parseRemoteDiagnosticsOutput,
  parseRuffJson,
  parseTscOutput,
  REMOTE_SECTION_PREFIX,
  REMOTE_UNAVAILABLE_MARKER,
  runLocalDiagnostics,
} from "./diagnostics.js";

// 1. tsc parser: both output formats, windows/absolute paths, global errors, cap.
const tscOut = [
  "src/app.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.",
  "src/app.ts(14,1): warning TS6133: 'unused' is declared but its value is never read.",
  "src/old.tsx:3:9 - error TS2304: Cannot find name 'foo'.",
  "error TS5083: Cannot read file '/x/tsconfig.json'.",
  "some unrelated noise line",
].join("\n");
const parsedTsc = parseTscOutput(tscOut);
assert.equal(parsedTsc.truncated, false);
assert.equal(parsedTsc.diagnostics.length, 4);
assert.deepEqual(
  parsedTsc.diagnostics.map((d) => `${d.path}:${d.line}:${d.column}:${d.severity}:${d.code}`),
  [
    "src/app.ts:12:5:error:TS2322",
    "src/app.ts:14:1:warning:TS6133",
    "src/old.tsx:3:9:error:TS2304",
    "tsconfig.json:1:1:error:TS5083",
  ],
);
assert.equal(parsedTsc.diagnostics[0].source, "typescript");
assert.equal(
  parsedTsc.diagnostics[0].message,
  "Type 'string' is not assignable to type 'number'.",
);

const strippedTsc = parseTscOutput(
  "C:\\repo\\src\\win.ts(2,3): error TS1001: msg\n/repo/src/abs.ts(4,5): warning TS1002: msg2\n",
  { baseDir: "/repo" },
);
// Windows path still normalized to forward slashes; absolute path strip works.
assert.equal(strippedTsc.diagnostics[1].path, "src/abs.ts");
assert.equal(strippedTsc.diagnostics[0].path, "C:/repo/src/win.ts");

const cappedTsc = parseTscOutput(tscOut, { maxDiagnostics: 2 });
assert.equal(cappedTsc.diagnostics.length, 2);
assert.equal(cappedTsc.truncated, true);

// 2. ESLint JSON parser: relative paths, warnings/errors, fatal, invalid output.
const eslintOut = JSON.stringify([
  {
    filePath: "/repo/src/app.ts",
    messages: [
      {
        line: 7,
        column: 3,
        severity: 2,
        message: "Unexpected any",
        ruleId: "@typescript-eslint/no-explicit-any",
      },
      { line: 9, column: 1, severity: 1, message: "Unexpected console", ruleId: "no-console" },
    ],
  },
  {
    filePath: "/repo/src/broken.ts",
    messages: [
      { line: 1, column: 1, severity: 2, fatal: true, message: "Parsing error: Unexpected token" },
    ],
  },
]);
const parsedEslint = parseEslintJson(eslintOut, { baseDir: "/repo" });
assert.equal(parsedEslint.diagnostics.length, 3);
assert.deepEqual(
  parsedEslint.diagnostics.map((d) => `${d.path}:${d.line}:${d.severity}:${d.code}`),
  [
    "src/app.ts:7:error:@typescript-eslint/no-explicit-any",
    "src/app.ts:9:warning:no-console",
    "src/broken.ts:1:error:fatal",
  ],
);
const byPath = new Map(parsedEslint.diagnostics.map((d) => [`${d.path}:${d.line}`, d]));
assert.equal(byPath.get("src/app.ts:7")?.severity, "error");
assert.equal(byPath.get("src/app.ts:9")?.severity, "warning");
assert.equal(byPath.get("src/broken.ts:1")?.code, "fatal");
assert.throws(() => parseEslintJson("not json"), /Invalid ESLint JSON output/);

// 3. Ruff JSON parser.
const ruffOut = JSON.stringify([
  {
    filename: "/repo/app/main.py",
    code: "F841",
    message: "Local variable `x` is assigned to but never used",
    location: { row: 4, column: 5 },
    end_location: { row: 4, column: 6 },
  },
  {
    filename: "/repo/app/main.py",
    code: "W291",
    message: "Trailing whitespace",
    location: { row: 2, column: 10 },
    end_location: { row: 2, column: 11 },
  },
]);
const parsedRuff = parseRuffJson(ruffOut, { baseDir: "/repo" });
assert.equal(parsedRuff.diagnostics.length, 2);
assert.equal(parsedRuff.diagnostics[0].path, "app/main.py");
assert.equal(parsedRuff.diagnostics[0].line, 2);
assert.equal(parsedRuff.diagnostics[0].severity, "warning");
assert.equal(parsedRuff.diagnostics[1].line, 4);
assert.equal(parsedRuff.diagnostics[1].severity, "error");
assert.equal(parsedRuff.diagnostics[1].endLine, 4);
assert.equal(parsedRuff.diagnostics[1].endColumn, 6);
assert.equal(parsedRuff.diagnostics[1].source, "ruff");

// 4. Remote command quoting and section markers.
const remoteCmd = buildRemoteDiagnosticsCommand({
  directory: "/tmp/it's hard",
});
assert.ok(remoteCmd.includes("cd -- '/tmp/it'\\''s hard'"));
assert.ok(remoteCmd.includes("@@INFINITE_SECTION:typescript"));
assert.ok(remoteCmd.includes("@@INFINITE_SECTION:eslint"));
assert.ok(remoteCmd.includes("@@INFINITE_SECTION:ruff"));
assert.ok(remoteCmd.includes("@@INFINITE_UNAVAILABLE@@"));
assert.ok(remoteCmd.includes("--noEmit --pretty false"));
assert.ok(remoteCmd.includes("--format json"));
assert.ok(remoteCmd.includes("ruff check --output-format json"));
assert.ok(remoteCmd.includes("node_modules/.bin/tsc"));
assert.ok(remoteCmd.includes("head -n 4000"));

// 5. Remote output parser handles markers, unavailable sections and parse errors.
const remoteOut = [
  `${REMOTE_SECTION_PREFIX}typescript`,
  "src/a.ts(1,2): error TS1000: Bad.",
  `${REMOTE_SECTION_PREFIX}eslint`,
  JSON.stringify([
    {
      filePath: "/repo/src/a.ts",
      messages: [{ line: 1, column: 2, severity: 1, message: "warn", ruleId: "no-x" }],
    },
  ]),
  `${REMOTE_SECTION_PREFIX}ruff`,
  REMOTE_UNAVAILABLE_MARKER,
  `${REMOTE_SECTION_PREFIX}end`,
].join("\n");
const parsedRemote = parseRemoteDiagnosticsOutput(remoteOut, { baseDir: "/repo" });
assert.deepEqual(
  parsedRemote.sources.map((s) => `${s.name}:${s.status}:${s.count}`),
  ["typescript:ok:1", "eslint:ok:1", "ruff:unavailable:0"],
);
assert.equal(parsedRemote.diagnostics.length, 2);
assert.deepEqual(parsedRemote.diagnostics.map((d) => d.path), ["src/a.ts", "src/a.ts"]);
assert.ok(parsedRemote.sources[2].message?.includes("not available"));

const brokenRemote = [
  `${REMOTE_SECTION_PREFIX}eslint`,
  "not json",
  `${REMOTE_SECTION_PREFIX}end`,
].join("\n");
const parsedBrokenRemote = parseRemoteDiagnosticsOutput(brokenRemote);
assert.equal(parsedBrokenRemote.sources[0].status, "error");
assert.equal(parsedBrokenRemote.diagnostics.length, 0);

const noToolsRemote = [`${REMOTE_SECTION_PREFIX}typescript`, REMOTE_UNAVAILABLE_MARKER, `${REMOTE_SECTION_PREFIX}end`].join("\n");
const parsedNoTools = parseRemoteDiagnosticsOutput(noToolsRemote);
assert.equal(parsedNoTools.sources[0].status, "unavailable");
assert.equal(parsedNoTools.sources[0].count, 0);

// 6. Local execution with fake tool binaries in a temp project.
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-diagnostics-"));
try {
  fs.writeFileSync(path.join(repo, "tsconfig.json"), "{}");
  fs.writeFileSync(path.join(repo, "eslint.config.js"), "export default [];");
  const binDir = path.join(repo, "node_modules", ".bin");
  fs.mkdirSync(binDir, { recursive: true });
  const tscBin = path.join(binDir, "tsc");
  fs.writeFileSync(
    tscBin,
    "#!/bin/sh\n" +
      "echo 'src/index.ts(2,4): error TS2322: Bad assignment.'\n" +
      "echo 'src/other.ts(5,1): warning TS6133: Unused.'\n",
  );
  fs.chmodSync(tscBin, 0o755);
  const eslintBin = path.join(binDir, "eslint");
  fs.writeFileSync(
    eslintBin,
    "#!/bin/sh\n" +
      "printf '[{\"filePath\":\"%s/src/index.ts\",\"messages\":[{\"line\":2,\"column\":5,\"severity\":1,\"message\":\"Unexpected any\",\"ruleId\":\"no-explicit-any\"}]}]\\n' \"$PWD\"\n",
  );
  fs.chmodSync(eslintBin, 0o755);

  const result = await runLocalDiagnostics(repo, { timeoutMs: 10_000 });
  assert.deepEqual(
    result.sources.map((s) => `${s.name}:${s.status}:${s.count}`),
    ["typescript:ok:2", "eslint:ok:1"],
  );
  assert.equal(result.diagnostics.length, 3);
  assert.equal(result.truncated, false);
  assert.equal(typeof result.generatedAt, "string");
  assert.equal(typeof result.durationMs, "number");
  assert.deepEqual(
    result.diagnostics.map((d) => `${d.path}:${d.line}:${d.source}:${d.severity}`),
    [
      "src/index.ts:2:typescript:error",
      "src/index.ts:2:eslint:warning",
      "src/other.ts:5:typescript:warning",
    ],
  );

  const limited = await runLocalDiagnostics(repo, { timeoutMs: 10_000, maxDiagnostics: 1 });
  assert.equal(limited.diagnostics.length, 1);
  assert.equal(limited.truncated, true);

  // Timeout is reported on the source instead of rejecting.
  fs.writeFileSync(tscBin, "#!/bin/sh\nsleep 2\n");
  const timedOut = await runLocalDiagnostics(repo, { timeoutMs: 100 });
  assert.equal(timedOut.sources[0].name, "typescript");
  assert.equal(timedOut.sources[0].status, "timeout");
  assert.ok(timedOut.sources[0].message?.includes("Timed out"));
} finally {
  fs.rmSync(repo, { recursive: true, force: true });
}

// 7. Missing tool binary -> unavailable source; empty dir -> no sources.
const tsOnly = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-diagnostics-ts-"));
try {
  fs.writeFileSync(path.join(tsOnly, "tsconfig.json"), "{}");
  const prevPath = process.env.PATH;
  process.env.PATH = "";
  try {
    const result = await runLocalDiagnostics(tsOnly);
    assert.deepEqual(
      result.sources.map((s) => `${s.name}:${s.status}`),
      ["typescript:unavailable"],
    );
    assert.equal(result.diagnostics.length, 0);
  } finally {
    process.env.PATH = prevPath;
  }
} finally {
  fs.rmSync(tsOnly, { recursive: true, force: true });
}

const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-diagnostics-empty-"));
try {
  const result = await runLocalDiagnostics(emptyDir);
  assert.deepEqual(result.sources, []);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.truncated, false);
} finally {
  fs.rmSync(emptyDir, { recursive: true, force: true });
}

console.log("diagnostics.check: ok");
