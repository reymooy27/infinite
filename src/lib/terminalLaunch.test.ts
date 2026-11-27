import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildTerminalWindow,
  resolveTerminalLaunch,
  type TerminalConnection,
} from "./terminalLaunch.ts";

const alpha: TerminalConnection = { id: 1, name: "Alpha" };
const beta: TerminalConnection = { id: 2, name: "Beta" };

test("opens SSH manager when no connection exists", () => {
  assert.deepEqual(resolveTerminalLaunch([]), {
    kind: "manage",
    connections: [],
  });
});

test("opens the only saved connection directly", () => {
  assert.deepEqual(resolveTerminalLaunch([alpha]), {
    kind: "open",
    connection: alpha,
  });
});

test("asks for a connection when several exist", () => {
  assert.deepEqual(resolveTerminalLaunch([alpha, beta]), {
    kind: "pick",
    connections: [alpha, beta],
  });
});

test("builds one active SSH terminal tab", () => {
  const { tabId, metadata } = buildTerminalWindow(alpha);

  assert.match(tabId, /^tab-/);
  assert.deepEqual(metadata, {
    connectionId: 1,
    title: "Alpha",
    activeTabId: tabId,
    tabs: [{ id: tabId, label: "Tab 1", connectionId: 1 }],
  });
});