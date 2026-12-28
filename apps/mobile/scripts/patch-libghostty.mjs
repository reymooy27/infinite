#!/usr/bin/env node
// Adds a `showAccessoryBar` prop to expo-libghostty so the app can hide the
// native keyboard shortcut row and use its own QuickBar instead.
//
// Runs from postinstall (idempotent). The library version is pinned in
// package.json; if upstream changes shape, we fail loudly instead of silently
// building a half-patched native module.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const pkg = path.join(root, "node_modules/expo-libghostty");

if (!fs.existsSync(pkg)) {
  console.log("patch-libghostty: expo-libghostty not installed, skipping");
  process.exit(0);
}

function patch(relPath, edits) {
  const file = path.join(pkg, relPath);
  let src = fs.readFileSync(file, "utf8");
  let changed = false;
  for (const edit of edits) {
    if (src.includes(edit.marker)) continue;
    if (!src.includes(edit.from)) {
      console.error(`patch-libghostty: anchor not found in ${relPath}`);
      process.exit(1);
    }
    src = src.replace(edit.from, edit.to);
    changed = true;
  }
  if (changed) {
    fs.writeFileSync(file, src);
    console.log(`patch-libghostty: patched ${relPath}`);
  }
}

// --- TypeScript contract ---------------------------------------------------
patch("src/ExpoLibghostty.types.ts", [
  {
    marker: "showAccessoryBar?: boolean",
    from: "  /** User keyboard/IME input to forward to the PTY. */",
    to:
      "  /**\n" +
      "   * Show the native keyboard accessory shortcut row (default true).\n" +
      "   * Set false when the host app supplies its own QuickBar.\n" +
      "   */\n" +
      "  showAccessoryBar?: boolean;\n" +
      "  /** User keyboard/IME input to forward to the PTY. */",
  },
]);

patch("build/ExpoLibghostty.types.d.ts", [
  {
    marker: "showAccessoryBar?: boolean",
    from: "    /** User keyboard/IME input to forward to the PTY. */",
    to:
      "    /**\n" +
      "     * Show the native keyboard accessory shortcut row (default true).\n" +
      "     * Set false when the host app supplies its own QuickBar.\n" +
      "     */\n" +
      "    showAccessoryBar?: boolean;\n" +
      "    /** User keyboard/IME input to forward to the PTY. */",
  },
]);

// --- Android module + view -------------------------------------------------
patch("android/src/main/java/expo/modules/libghostty/ExpoLibghosttyModule.kt", [
  {
    marker: 'Prop("showAccessoryBar")',
    from:
      "      // PTY output bytes (base64) → terminal grid.\n",
    to:
      "      // Whether the native keyboard accessory shortcut row is shown.\n" +
      "      Prop(\"showAccessoryBar\") { view: ExpoLibghosttyView, show: Boolean ->\n" +
      "        view.setShowAccessoryBar(show)\n" +
      "      }\n\n" +
      "      // PTY output bytes (base64) → terminal grid.\n",
  },
]);

patch("android/src/main/java/expo/modules/libghostty/ExpoLibghosttyView.kt", [
  {
    marker: "private var showAccessoryBar = true",
    from:
      "  private val accessoryBar = TerminalAccessoryBar(context).also { bar ->",
    to:
      "  private var showAccessoryBar = true\n" +
      "  private val accessoryBar = TerminalAccessoryBar(context).also { bar ->",
  },
  {
    marker: "if (showAccessoryBar && imeVisible) VISIBLE else GONE",
    from:
      "    accessoryBar.visibility = if (imeVisible) VISIBLE else GONE",
    to:
      "    accessoryBar.visibility = if (showAccessoryBar && imeVisible) VISIBLE else GONE",
  },
  {
    // When the host hides the native bar it handles keyboard avoidance in JS,
    // so the native view must not also pad itself up for the IME (double push).
    marker: "val overlap = if (showAccessoryBar && imeVisible)",
    from:
      "    val overlap = if (imeVisible) (imeBottom - gapBelow).coerceAtLeast(0) else 0",
    to:
      "    val overlap = if (showAccessoryBar && imeVisible) (imeBottom - gapBelow).coerceAtLeast(0) else 0",
  },
  {
    marker: "fun setShowAccessoryBar(show: Boolean)",
    from:
      "  /** Base font size in dp; applied live (the grid reflows in place). */\n",
    to:
      "  /** Show or hide the built-in keyboard accessory shortcut row. */\n" +
      "  fun setShowAccessoryBar(show: Boolean) {\n" +
      "    showAccessoryBar = show\n" +
      "    if (!show) {\n" +
      "      accessoryBar.visibility = GONE\n" +
      "    } else {\n" +
      "      val insets = rootWindowInsets\n" +
      "      if (insets != null) syncAccessoryBar(WindowInsetsCompat.toWindowInsetsCompat(insets, this))\n" +
      "    }\n" +
      "  }\n\n" +
      "  /** Base font size in dp; applied live (the grid reflows in place). */\n",
  },
]);

// --- iOS module + view -----------------------------------------------------
patch("ios/ExpoLibghosttyModule.swift", [
  {
    marker: 'Prop("showAccessoryBar")',
    from:
      "      // PTY output bytes (base64) → terminal grid.\n",
    to:
      "      // Whether the native keyboard accessory shortcut row is shown.\n" +
      "      Prop(\"showAccessoryBar\") { (view: ExpoLibghosttyView, show: Bool) in\n" +
      "        view.setShowAccessoryBar(show)\n" +
      "      }\n\n" +
      "      // PTY output bytes (base64) → terminal grid.\n",
  },
]);

patch("ios/ExpoLibghosttyView.swift", [
  {
    marker: "func setShowAccessoryBar(",
    from:
      "  /// Feed PTY output (terminal.output on the wire) into the grid.\n",
    to:
      "  /// Show or hide the built-in keyboard accessory shortcut row.\n" +
      "  func setShowAccessoryBar(_ show: Bool) {\n" +
      "    terminalView.inputAccessoryItems =\n" +
      "      show ? TerminalInputAccessoryItem.defaultItems : []\n" +
      "  }\n\n" +
      "  /// Feed PTY output (terminal.output on the wire) into the grid.\n",
  },
]);

console.log("patch-libghostty: ok");
