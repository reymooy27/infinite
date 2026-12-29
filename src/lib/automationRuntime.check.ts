import assert from "node:assert/strict";
import { runAutomationAction } from "./automationRuntime.js";

const events: CustomEvent[] = [];
(globalThis as unknown as { window: unknown }).window = {
  dispatchEvent(event: CustomEvent) {
    events.push(event);
    return true;
  },
};

const focused = await runAutomationAction("prompt", "  review this  ", {
  focusAgent: true,
});
assert.equal(focused.ok, true);
assert.equal(focused.outcome, "prompt");
assert.equal(events.length, 2);
assert.equal(events[0].type, "infinite-automation-prompt");
assert.deepEqual(events[0].detail, { text: "review this", newSession: true });
assert.equal(events[1].type, "infinite-workspace-panel");
assert.deepEqual(events[1].detail, { panel: "agent" });

events.length = 0;
const background = await runAutomationAction("prompt", "status check");
assert.equal(background.ok, true);
assert.equal(events.length, 1);
assert.equal(events[0].type, "infinite-automation-prompt");
assert.deepEqual(events[0].detail, {
  text: "status check",
  newSession: false,
});

events.length = 0;
const empty = await runAutomationAction("prompt", "   ", { focusAgent: true });
assert.equal(empty.ok, false);
assert.equal(empty.outcome, "blocked");
assert.equal(events.length, 0);

console.log("automationRuntime.check: ok");
