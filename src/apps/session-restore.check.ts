import assert from "node:assert/strict";
import { pickSessionToRestore } from "./session-restore.ts";

const older = { id: "older", updatedAt: "2026-12-29T00:00:00Z" };
const latest = { id: "latest-codex", updatedAt: "2026-12-30T00:00:00Z" };
const openCode = { id: "standalone", time: { updated: 1760000000000 } };

assert.deepEqual(pickSessionToRestore([older, latest], []), { thread: latest });
assert.deepEqual(pickSessionToRestore([older, latest], [openCode]), { thread: latest });
assert.deepEqual(pickSessionToRestore([], [{ id: "older" }, openCode]), { session: openCode });
assert.equal(pickSessionToRestore([], []), undefined);
