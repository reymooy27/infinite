import assert from "node:assert/strict";
import {
  countDiagnostics,
  diagnosticKey,
  filterDiagnostics,
  formatDiagnosticPrompt,
  normalizeDiagnosticPath,
  type DiagnosticItem,
} from "./diagnostics.js";

const items: DiagnosticItem[] = [
  {
    path: "src/app.ts",
    line: 12,
    column: 5,
    severity: "error",
    message: "Type 'string' is not assignable to type 'number'.",
    source: "typescript",
    code: "TS2322",
  },
  {
    path: "src/app.ts",
    line: 14,
    column: 1,
    severity: "warning",
    message: "Unexpected any",
    source: "eslint",
    code: "@typescript-eslint/no-explicit-any",
  },
  {
    path: "app/main.py",
    line: 4,
    column: 5,
    severity: "error",
    message: "Local variable `x` is unused",
    source: "ruff",
    code: "F841",
  },
];

assert.equal(normalizeDiagnosticPath(".\\src\\app.ts"), "src/app.ts");
assert.equal(normalizeDiagnosticPath("./src/app.ts"), "src/app.ts");

assert.deepEqual(countDiagnostics(items), { errors: 2, warnings: 1, others: 0 });
assert.deepEqual(countDiagnostics([]), { errors: 0, warnings: 0, others: 0 });

assert.equal(filterDiagnostics(items, { path: "src/app.ts" }).length, 2);
assert.equal(filterDiagnostics(items, { path: "app" }).length, 0);
assert.equal(filterDiagnostics(items, { severity: "error" }).length, 2);
assert.equal(filterDiagnostics(items, { severity: "warning" }).length, 1);
assert.equal(filterDiagnostics(items, { severity: "error", query: "unused" }).length, 1);
assert.equal(filterDiagnostics(items, { query: "ts2322" }).length, 1);
assert.equal(filterDiagnostics(items, { query: "eslint" }).length, 1);
assert.equal(filterDiagnostics(items, { query: "nope" }).length, 0);

const key = diagnosticKey(items[0]);
assert.equal(key, "src/app.ts:12:5:typescript:TS2322:Type 'string' is not assignable to type 'number'.");
assert.notEqual(key, diagnosticKey(items[1]));

assert.equal(
  formatDiagnosticPrompt(items[0]),
  "Diagnostic (error, typescript [TS2322]) at src/app.ts:12:5:\n" +
    "Type 'string' is not assignable to type 'number'.\n\n" +
    "Please help me fix this issue.",
);
assert.equal(
  formatDiagnosticPrompt(items[2]),
  "Diagnostic (error, ruff [F841]) at app/main.py:4:5:\n" +
    "Local variable `x` is unused\n\n" +
    "Please help me fix this issue.",
);
assert.ok(!formatDiagnosticPrompt({ ...items[1], code: undefined }).includes("[]"));

console.log("diagnostics.check: ok");
