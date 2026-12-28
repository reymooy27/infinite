import assert from "node:assert/strict";
import {
  buildPreviewQuery,
  formatPreviewStatus,
  isPreviewActive,
  parsePreviewPort,
  previewStatusDotClass,
  shouldPollPreview,
  type PreviewServerInfo,
} from "./preview.js";

assert.equal(parsePreviewPort("5173"), 5173);
assert.equal(parsePreviewPort(" 3000 "), 3000);
assert.equal(parsePreviewPort(8080), 8080);
assert.equal(parsePreviewPort("0"), null);
assert.equal(parsePreviewPort("70000"), null);
assert.equal(parsePreviewPort("abc"), null);
assert.equal(parsePreviewPort(null), null);

assert.equal(isPreviewActive("starting"), true);
assert.equal(isPreviewActive("running"), true);
assert.equal(isPreviewActive("stopped"), false);
assert.equal(isPreviewActive("error"), false);

const base: PreviewServerInfo = {
  id: "a",
  scopeId: "project-1",
  name: "Preview 5173",
  command: "npm run dev",
  port: 5173,
  url: "http://127.0.0.1:5173",
  status: "running",
  pid: 123,
  error: null,
  logs: [],
  startedAt: "2026-01-01T00:00:00.000Z",
  stoppedAt: null,
  exitCode: null,
  connectionId: null,
  directory: "/repo",
  remote: false,
};

assert.equal(shouldPollPreview([base]), true);
assert.equal(shouldPollPreview([]), false);
assert.equal(shouldPollPreview([{ ...base, status: "stopped" }]), false);
assert.equal(shouldPollPreview([{ ...base, status: "starting" }]), true);

assert.equal(formatPreviewStatus("starting"), "Starting…");
assert.equal(formatPreviewStatus("running"), "Running");
assert.equal(formatPreviewStatus("stopped"), "Stopped");
assert.equal(formatPreviewStatus("error"), "Error");
assert.equal(previewStatusDotClass("running"), "bg-emerald-400");
assert.equal(previewStatusDotClass("error"), "bg-rose-400");

assert.equal(buildPreviewQuery({}), "");
assert.equal(buildPreviewQuery({ connectionId: 2, directory: "/repo" }), "?connectionId=2&directory=%2Frepo");
assert.equal(buildPreviewQuery({ directory: "   " }), "");
assert.equal(buildPreviewQuery({ connectionId: Number.NaN }), "");

console.log("preview.check: ok");
