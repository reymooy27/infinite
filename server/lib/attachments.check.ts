import assert from "node:assert/strict";
import fs from "node:fs";
import { materializeAttachments, cleanupAttachments } from "./attachments.js";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const dataUrl = `data:image/png;base64,${png.toString("base64")}`;

const result = materializeAttachments([
  { name: "shot.png", mime: "image/png", dataUrl },
  { name: "../../etc/evil.sh", mime: "text/plain", dataUrl },
  { name: "bad.bin", mime: "x", dataUrl: "not-a-data-url" },
]);

assert.equal(result.paths.length, 2, "two valid attachments written");
assert.ok(result.note.includes("Attached files"), "note names the files");
for (const p of result.paths) {
  assert.ok(fs.existsSync(p), `written: ${p}`);
  assert.equal(fs.readFileSync(p).length, png.length);
  assert.equal(p.startsWith(result.dir ?? "\0"), true, "written inside temp dir, no escape");
}
assert.equal(result.paths.some((p) => p.includes("..")), false, "no traversal in written paths");

cleanupAttachments(result.dir);
assert.equal(result.dir && fs.existsSync(result.dir), false, "temp dir removed");

const empty = materializeAttachments([]);
assert.equal(empty.paths.length, 0);
assert.equal(empty.note, "");

const oversize = materializeAttachments([
  { name: "big.bin", mime: "application/octet-stream", dataUrl: `data:application/octet-stream;base64,${Buffer.alloc(5 * 1024 * 1024).toString("base64")}` },
]);
assert.equal(oversize.paths.length, 0, "oversize file skipped");
cleanupAttachments(oversize.dir);

console.log("attachments.check: ok");
