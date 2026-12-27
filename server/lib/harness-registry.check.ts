import assert from "node:assert/strict";
import {
  HARNESS_IDS,
  HARNESS_REGISTRY,
  getHarness,
  isHarnessId,
} from "./harness-registry.js";

assert.deepEqual(HARNESS_IDS, ["opencode", "claude", "codex", "agy", "omp", "dsh"]);
for (const id of HARNESS_IDS) {
  const entry = getHarness(id);
  assert.ok(entry, `registry entry for ${id}`);
  assert.equal(entry.id, id);
  assert.ok(entry.label.length > 0);
  assert.ok(entry.protocol === "proxy" || entry.protocol === "thread");
  if (entry.protocol === "thread") {
    assert.equal(entry.bin, id, "thread harness bin matches id");
  }
  for (const value of Object.values(entry.capabilities)) {
    assert.equal(typeof value, "boolean", `${id} capability is boolean`);
  }
}
assert.equal(getHarness("unknown"), null);
assert.equal(isHarnessId("opencode"), true);
assert.equal(isHarnessId("unknown"), false);
assert.equal(isHarnessId(42), false);
assert.equal(HARNESS_REGISTRY.opencode.protocol, "proxy");
assert.equal(HARNESS_REGISTRY.claude.protocol, "thread");

console.log("harness-registry.check: ok");
