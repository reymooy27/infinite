// Regression guard for horizontal lists in the mobile app.
//
// The drawer pan gesture is attached to the whole app. When swipeEdgeWidth was
// the full window width, every horizontal drag anywhere was claimed by the
// drawer, so horizontal lists (harness tabs, chips, terminal key bar) could
// never scroll. Keep the swipe zone at the screen edge.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(here, "../..");
const layout = fs.readFileSync(path.join(mobileRoot, "app/_layout.tsx"), "utf8");
const match = layout.match(/swipeEdgeWidth:\s*(\d+)/);
assert.ok(match, "Drawer sets a numeric swipeEdgeWidth");
assert.ok(
  Number(match[1]) <= 60,
  `swipeEdgeWidth is ${match[1]} — must stay an edge strip, not the full width`,
);
assert.doesNotMatch(
  layout,
  /swipeEdgeWidth:\s*width\b/,
  "swipeEdgeWidth must not be the window width",
);

const modelSheet = fs.readFileSync(
  path.join(mobileRoot, "src/agent/ModelSheet.tsx"),
  "utf8",
);
assert.match(
  modelSheet,
  /<ScrollView[\s\S]{0,160}contentContainerStyle=\{styles\.harnessBar\}/,
  "harness picker sits in a horizontal ScrollView",
);

console.log("horizontal.check: ok");
