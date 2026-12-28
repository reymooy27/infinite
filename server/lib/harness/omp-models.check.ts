// Run: node_modules/.bin/tsx server/lib/harness/omp-models.check.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ompAdapter } from "./omp.js";
import type { RunHarnessOptions } from "./adapter.js";

const baseOpts: RunHarnessOptions = {
  harness: "omp",
  directory: "/tmp",
  prompt: "hi",
  mode: "build",
  signal: new AbortController().signal,
  onEvent: () => {},
};

// The omp picker keeps its "let omp decide" default and adds FreePi models.
// The list lives in packages/shared (the UI's copy), outside this TypeScript
// program, so read it as text: any entry removed from the picker fails here.
const sharedHarness = fs.readFileSync(
  path.resolve(import.meta.dirname, "../../../packages/shared/src/harness.ts"),
  "utf8",
);
const ompBlock = sharedHarness.match(/omp: \[([\s\S]*?)\n {2}\],/)?.[1] ?? "";
assert.ok(ompBlock.includes('staticModel("omp", "default", "Default", true)'), "omp default entry missing");
const freepiIds = [...ompBlock.matchAll(/staticModel\("omp", "(freepi\/[^"]+)"/g)].map((m) => m[1]);
assert.ok(freepiIds.length >= 3, `expected freepi models in the omp picker, got ${freepiIds.length}`);
assert.ok(freepiIds.includes("freepi/deepseek-v4.1-flash"));

// A picked freepi model is forwarded verbatim on --model; "default" adds no flag.
const picked = ompAdapter.buildArgs({ ...baseOpts, model: "freepi/deepseek-v4.1-flash" }, false);
const at = picked.indexOf("--model");
assert.ok(at !== -1, "--model flag missing");
assert.equal(picked[at + 1], "freepi/deepseek-v4.1-flash");
assert.deepEqual(picked.slice(0, 3), ["-p", "--mode", "json"]);
assert.equal(picked[picked.length - 2], "--");
assert.equal(picked[picked.length - 1], "hi");

const defaulted = ompAdapter.buildArgs({ ...baseOpts, model: "default" }, false);
assert.equal(defaulted.includes("--model"), false, "default must not pass --model");
