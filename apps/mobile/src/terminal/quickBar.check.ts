// Regression guard for the terminal shortcut bar: the native libghostty
// accessory row must be disabled and the app's own QuickBar must ride above
// the keyboard.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(here, "../..");

const terminalView = fs.readFileSync(
  path.join(mobileRoot, "src/terminal/TerminalView.tsx"),
  "utf8",
);
assert.match(
  terminalView,
  /showAccessoryBar=\{false\}/,
  "TerminalView disables expo-libghostty's native accessory bar",
);

const screen = fs.readFileSync(
  path.join(mobileRoot, "app/(tabs)/terminal.tsx"),
  "utf8",
);
const kavAt = screen.indexOf("<KeyboardAvoidingView");
const quickBarAt = screen.indexOf("quickBarSlots.map");
const kavCloseAt = screen.indexOf("</KeyboardAvoidingView>");
assert.ok(kavAt >= 0 && quickBarAt > kavAt && quickBarAt < kavCloseAt,
  "QuickBar sits inside a KeyboardAvoidingView so it lifts above the keyboard");

const patchScript = fs.readFileSync(
  path.join(mobileRoot, "scripts/patch-libghostty.mjs"),
  "utf8",
);
for (const platformFile of [
  "ExpoLibghosttyModule.kt",
  "ExpoLibghosttyView.kt",
  "ExpoLibghosttyModule.swift",
  "ExpoLibghosttyView.swift",
]) {
  assert.ok(
    patchScript.includes(platformFile),
    `patch-libghostty patches ${platformFile}`,
  );
}

assert.match(
  patchScript,
  /showAccessoryBar && imeVisible/,
  "native IME padding is skipped when the host handles keyboard avoidance",
);

console.log("quickBar.check: ok");
