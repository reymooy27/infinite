import assert from "node:assert/strict";
import {
  closeEditorTab,
  createLoadingTab,
  filterQuickOpenCandidates,
  isTabDirty,
  moveQuickOpenIndex,
  nextTabPath,
  normalizeEditorTabs,
  openEditorTab,
  quickOpenSuggestions,
  removeEditorTabsUnder,
  updateEditorTab,
  type EditorTab,
} from "./editorTabs.js";

// 1. Tab lifecycle.
let tabs: EditorTab[] = [];
assert.deepEqual(tabs, []);
tabs = openEditorTab(tabs, "src/a.ts");
assert.equal(tabs.length, 1);
assert.equal(tabs[0].path, "src/a.ts");
assert.equal(tabs[0].loading, true);
assert.equal(isTabDirty(tabs[0]), false);
const sameRef = openEditorTab(tabs, "src/a.ts");
assert.equal(sameRef, tabs);
tabs = openEditorTab(tabs, "src/b.ts");
assert.deepEqual(tabs.map((tab) => tab.path), ["src/a.ts", "src/b.ts"]);

tabs = updateEditorTab(tabs, "src/a.ts", {
  content: "hello",
  editContent: "hello",
  loading: false,
  error: "",
});
assert.equal(isTabDirty(tabs[0]), false);
tabs = updateEditorTab(tabs, "src/a.ts", { editContent: "changed" });
assert.equal(isTabDirty(tabs[0]), true);
const untouched = updateEditorTab(tabs, "missing.ts", { loading: true });
assert.equal(untouched[1], tabs[1]);

// Closing inactive keeps active.
const closeInactive = closeEditorTab(tabs, "src/b.ts", "src/a.ts");
assert.deepEqual(closeInactive.tabs.map((tab) => tab.path), ["src/b.ts"]);
assert.equal(closeInactive.activePath, "src/b.ts");
// Closing active fallback to nearest previous.
tabs = updateEditorTab(tabs, "src/b.ts", { content: "b", editContent: "b", loading: false });
const closeActive = closeEditorTab(tabs, "src/b.ts", "src/b.ts");
assert.deepEqual(closeActive.tabs.map((tab) => tab.path), ["src/a.ts"]);
assert.equal(closeActive.activePath, "src/a.ts");
// Closing last clears active.
const closeLast = closeEditorTab([tabs[0]], "src/a.ts", "src/a.ts");
assert.deepEqual(closeLast, { tabs: [], activePath: null });
// Closing missing is a no-op.
assert.equal(closeEditorTab(tabs, "src/a.ts", "nope").tabs, tabs);

// Next tab wraps both ways.
assert.equal(nextTabPath(tabs, "src/a.ts", 1), "src/b.ts");
assert.equal(nextTabPath(tabs, "src/b.ts", 1), "src/a.ts");
assert.equal(nextTabPath(tabs, "src/a.ts", -1), "src/b.ts");
assert.equal(nextTabPath(tabs, null, 1), "src/a.ts");
assert.equal(nextTabPath([], null, 1), null);

// 2. Normalization / persistence.
assert.deepEqual(normalizeEditorTabs(null), []);
assert.deepEqual(normalizeEditorTabs("nope"), []);
const normalized = normalizeEditorTabs([
  null,
  { path: "" },
  { path: "src/a.ts", content: "a", editContent: "a", loading: false, error: "" },
  { path: "src/a.ts", content: "duplicate" },
  { path: "src/b.ts", loading: true },
  { path: "src/c.ts", content: 123, editContent: 5, error: 7 },
]);
assert.deepEqual(normalized, [
  { path: "src/a.ts", content: "a", loading: false, error: "", editContent: "a" },
  { path: "src/b.ts", content: "", loading: true, error: "", editContent: null },
  { path: "src/c.ts", content: "", loading: false, error: "", editContent: null },
]);
assert.deepEqual(createLoadingTab("x"), {
  path: "x",
  content: "",
  loading: true,
  error: "",
  editContent: null,
});

// 3. Removing tabs under a path.
const manyTabs = [
  createLoadingTab("src/a.ts"),
  createLoadingTab("src/dir/x.ts"),
  createLoadingTab("src/dir/nested/y.ts"),
  createLoadingTab("src/dir2/z.ts"),
];
const removedInactive = removeEditorTabsUnder(manyTabs, "src/a.ts", "src/dir");
assert.deepEqual(removedInactive.tabs.map((tab) => tab.path), ["src/a.ts", "src/dir2/z.ts"]);
assert.equal(removedInactive.activePath, "src/a.ts");
const removedActive = removeEditorTabsUnder(manyTabs, "src/dir/nested/y.ts", "src/dir");
assert.deepEqual(removedActive.tabs.map((tab) => tab.path), ["src/a.ts", "src/dir2/z.ts"]);
assert.equal(removedActive.activePath, "src/dir2/z.ts");
const removedLast = removeEditorTabsUnder([createLoadingTab("src/a.ts")], "src/a.ts", "src/a.ts");
assert.equal(removedLast.activePath, null);
const noRemove = removeEditorTabsUnder(manyTabs, "src/a.ts", "src/none");
assert.equal(noRemove.tabs, manyTabs);

// 4. Quick open ranking.
const candidates = [
  { path: "src/components/FileExplorer.tsx", name: "FileExplorer.tsx", isDir: false },
  { path: "src/components/QuickOpenPalette.tsx", name: "QuickOpenPalette.tsx", isDir: false },
  { path: "src/lib/editorTabs.ts", name: "editorTabs.ts", isDir: false },
  { path: "src/lib", name: "lib", isDir: true },
  { path: "docs/file.md", name: "file.md", isDir: false },
  { path: "src/lib/editorTabs.ts", name: "duplicate" },
  { path: "src/components/FileTile.tsx", name: "FileTile.tsx", isDir: false },
];
const query = "file";
const filtered = filterQuickOpenCandidates(candidates, query);
assert.deepEqual(filtered.map((entry) => entry.path).slice(0, 2), [
  "docs/file.md",
  "src/components/FileTile.tsx",
]);
assert.ok(filtered.some((entry) => entry.path === "src/components/FileTile.tsx"));
assert.ok(!filtered.some((entry) => entry.isDir));
assert.equal(
  filterQuickOpenCandidates(candidates, "edit").filter(
    (entry) => entry.path === "src/lib/editorTabs.ts",
  ).length,
  1,
);
assert.equal(filterQuickOpenCandidates(candidates, "", 2).length, 2);
assert.deepEqual(
  filterQuickOpenCandidates(candidates, "fexp").map((entry) => entry.path),
  ["src/components/FileExplorer.tsx"],
);
assert.deepEqual(filterQuickOpenCandidates(candidates, "zzzzz"), []);
assert.equal(filterQuickOpenCandidates(candidates, "e", 1).length, 1);

// 5. Selection cursor wraps.
assert.equal(moveQuickOpenIndex(0, 1, 3), 1);
assert.equal(moveQuickOpenIndex(2, 1, 3), 0);
assert.equal(moveQuickOpenIndex(0, -1, 3), 2);
assert.equal(moveQuickOpenIndex(5, 1, 0), 0);

// 6. Suggestions merge recent + open tabs.
const suggestions = quickOpenSuggestions(
  ["src/a.ts", "src/b.ts", "src/a.ts"],
  ["src/b.ts", "src/c.ts"],
);
assert.deepEqual(suggestions.map((entry) => entry.path), [
  "src/a.ts",
  "src/b.ts",
  "src/c.ts",
]);
assert.equal(suggestions[0].name, "a.ts");
assert.equal(quickOpenSuggestions([], [], 3).length, 0);

console.log("editorTabs.check: ok");
