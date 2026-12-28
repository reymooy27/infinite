import assert from "node:assert/strict";
import {
  createAltScreenState,
  scanAltScreen,
  scrollKeys,
} from "./altScreen.js";

const state = createAltScreenState();
assert.equal(scanAltScreen(state, "hello\r\n"), false, "primary screen first");
assert.equal(scanAltScreen(state, "\x1b[?1049h"), true, "tmux/vim enters alt screen");
assert.equal(scanAltScreen(state, "\x1b[?1049l"), false, "leaving restores primary");

// Sequence split across two PTY chunks (base64 frames are arbitrary slices).
const split = createAltScreenState();
assert.equal(scanAltScreen(split, "output\x1b[?10"), false, "partial sequence ignored");
assert.equal(scanAltScreen(split, "49hmore output"), true, "split sequence detected");
assert.equal(scanAltScreen(split, "\x1b[?1049l"), false, "exit after split");

// 47 and 1047 also switch screens.
const legacy = createAltScreenState();
assert.equal(scanAltScreen(legacy, "\x1b[?47h"), true);
assert.equal(scanAltScreen(legacy, "\x1b[?47l"), false);

// Scroll mapping: finger down (positive) = older lines = cursor up.
assert.equal(scrollKeys(0), "");
assert.equal(scrollKeys(1), "\x1b[A");
assert.equal(scrollKeys(3), "\x1b[A\x1b[A\x1b[A");
assert.equal(scrollKeys(-2), "\x1b[B\x1b[B");
assert.equal(scrollKeys(50).length, 10 * 3, "capped at 10 rows");

console.log("altScreen.check: ok");
