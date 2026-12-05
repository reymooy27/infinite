// Self-check for requestedRelPath path normalization. Run: node server/routes/files.check.mjs
// Inlined copy of the function under test (source is TS; no build step needed here).
import assert from "node:assert/strict";

function requestedRelPath(baseDir, raw) {
  let p = (raw ?? "").trim();
  if (p.startsWith("file://")) p = decodeURIComponent(p.slice("file://".length));
  const base = baseDir.replace(/\/+$/, "");
  if (p === base) return "";
  if (p.startsWith(`${base}/`)) p = p.slice(base.length + 1);
  return p.replace(/^\.\//, "");
}

const base = "/home/rey/project/infinite";

assert.equal(requestedRelPath(base, "src/App.jsx"), "src/App.jsx");
assert.equal(requestedRelPath(base, "./src/App.jsx"), "src/App.jsx");
assert.equal(requestedRelPath(base, "  src/App.jsx  "), "src/App.jsx");
assert.equal(requestedRelPath(base, "/home/rey/project/infinite/src/App.jsx"), "src/App.jsx");
assert.equal(
  requestedRelPath(base, "file:///home/rey/project/infinite/src/App.jsx"),
  "src/App.jsx",
);
assert.equal(
  requestedRelPath(base, "file:///home/rey/project/infinite/a%20b/x.ts"),
  "a b/x.ts",
);
assert.equal(requestedRelPath(base, base), "");
assert.equal(requestedRelPath(`${base}/`, "/home/rey/project/infinite/src/App.jsx"), "src/App.jsx");
assert.equal(requestedRelPath(base, "/etc/passwd"), "/etc/passwd");
assert.equal(requestedRelPath(base, ""), "");
assert.equal(requestedRelPath(base, null), "");

console.log("files.check: ok");
