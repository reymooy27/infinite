import assert from "node:assert/strict";
import {
  addPendingPermission,
  broadcast,
  createRun,
  finishRun,
  getRun,
  interruptRun,
  onRunEnd,
  pendingPermissions,
  replyPermission,
  setRunResolver,
  subscribeRun,
} from "./thread-runs.js";

const run = createRun("t1");
assert.ok(run);
assert.equal(createRun("t1"), null, "second run on same thread is rejected");

const events: string[] = [];
const unsubscribe = subscribeRun("t1", (event) => events.push(event.type));
assert.ok(unsubscribe);
let ended = 0;
onRunEnd("t1", () => {
  ended++;
});
let answered = "";
setRunResolver("t1", (id, reply) => {
  answered = `${id}:${reply}`;
});
addPendingPermission("t1", {
  requestID: "r1",
  sessionId: "s1",
  label: "Bash",
  detail: "ls",
});
assert.deepEqual(
  pendingPermissions("t1").map((p) => p.requestID),
  ["r1"],
);
assert.equal(replyPermission("t1", "missing", "once"), false);
assert.equal(replyPermission("t1", "r1", "once"), true);
assert.equal(answered, "r1:once");
assert.equal(pendingPermissions("t1").length, 0);

broadcast("t1", {
  type: "message",
  sessionId: "s1",
  role: "assistant",
  parts: [{ kind: "text", text: "hi" }],
});
assert.deepEqual(events, ["message"]);

assert.equal(interruptRun("t1"), true);
assert.equal(run.controller.signal.aborted, true);

finishRun("t1", run);
assert.equal(getRun("t1"), undefined);
assert.equal(ended, 1);
unsubscribe?.();
assert.equal(interruptRun("t1"), false);

console.log("thread-runs.check: ok");
