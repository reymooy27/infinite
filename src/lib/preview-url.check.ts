import assert from "node:assert/strict";
import { previewUrlCandidates } from "./preview.js";

// The server reports `url` (an SSH tunnel bound to its own loopback, which a
// browser on another machine cannot open) and `directUrl` (ssh host + port).
// The browser must try the direct URL first.
assert.deepEqual(
  previewUrlCandidates({
    url: "http://127.0.0.1:42693",
    directUrl: "http://100.101.46.57:9872",
  }),
  ["http://100.101.46.57:9872", "http://127.0.0.1:42693"],
);

// No direct URL (older payload / local server): fall back to the tunnel only.
assert.deepEqual(
  previewUrlCandidates({ url: "http://127.0.0.1:5173" }),
  ["http://127.0.0.1:5173"],
);
assert.deepEqual(
  previewUrlCandidates({ url: "http://127.0.0.1:5173", directUrl: null }),
  ["http://127.0.0.1:5173"],
);

// Same URL twice must not be probed twice.
assert.deepEqual(
  previewUrlCandidates({ url: "http://127.0.0.1:5173", directUrl: "http://127.0.0.1:5173" }),
  ["http://127.0.0.1:5173"],
);

// Nothing to try at all.
assert.deepEqual(previewUrlCandidates({ url: null, directUrl: null }), []);
