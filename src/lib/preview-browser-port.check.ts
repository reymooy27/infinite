import assert from "node:assert/strict";
import { previewUrlCandidates } from "./preview.js";

const local = {
  url: "http://127.0.0.1:3000",
  directUrl: "http://127.0.0.1:3000",
  browserPort: 13000,
};

assert.deepEqual(previewUrlCandidates(local, "192.168.1.71"), [
  "http://192.168.1.71:13000",
]);
assert.deepEqual(previewUrlCandidates(local, "[::1]"), ["http://[::1]:13000"]);
assert.deepEqual(previewUrlCandidates({ ...local, browserPort: null }, "localhost"), [
  "http://127.0.0.1:3000",
]);
