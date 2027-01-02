import assert from "node:assert/strict";
import * as openCodeModels from "./opencode-models.ts";

const { shouldLoadOpenCodeCatalog } = openCodeModels;
assert.equal(
  typeof shouldLoadOpenCodeCatalog,
  "function",
  "Catalog demand must account for the picker harness independently of the active session",
);

assert.equal(shouldLoadOpenCodeCatalog(false, false, true, "opencode"), true);
assert.equal(shouldLoadOpenCodeCatalog(false, true, true, "opencode"), true);
assert.equal(shouldLoadOpenCodeCatalog(false, true, true, "codex"), false);
assert.equal(shouldLoadOpenCodeCatalog(false, false, false, "opencode"), false);
assert.equal(shouldLoadOpenCodeCatalog(true, true, false, "opencode"), true);
assert.equal(shouldLoadOpenCodeCatalog(true, false, true, "opencode"), true);
