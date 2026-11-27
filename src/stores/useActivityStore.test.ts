import assert from "node:assert/strict";
import { test } from "node:test";
import { anyTerminalBusy, useActivityStore } from "./useActivityStore.ts";

test("marks terminal busy within window and idle after", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  t.mock.timers.setTime(100_000);
  useActivityStore.setState({ terminals: {} });

  useActivityStore.getState().bumpTerminal("w1-t1");
  assert.equal(anyTerminalBusy(useActivityStore.getState().terminals), true);

  t.mock.timers.setTime(104_000);
  assert.equal(anyTerminalBusy(useActivityStore.getState().terminals), false);
});

test("throttles bumps within 500ms", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  t.mock.timers.setTime(200_000);
  useActivityStore.setState({ terminals: {} });

  useActivityStore.getState().bumpTerminal("w2-t1");
  const first = useActivityStore.getState().terminals["w2-t1"];
  useActivityStore.getState().bumpTerminal("w2-t1");
  assert.equal(useActivityStore.getState().terminals["w2-t1"], first);

  t.mock.timers.setTime(200_600);
  useActivityStore.getState().bumpTerminal("w2-t1");
  assert.ok(useActivityStore.getState().terminals["w2-t1"] > first);
});
