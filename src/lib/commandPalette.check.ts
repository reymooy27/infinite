import assert from "node:assert/strict";
import {
  COMMAND_CATEGORY_LABELS,
  COMMAND_CATEGORY_ORDER,
  WORKSPACE_PANEL_EVENT,
  WORKSPACE_PANEL_IDS,
  clampPaletteIndex,
  filterCommands,
  flattenCommandGroups,
  groupCommands,
  isWorkspacePanelId,
  movePaletteIndex,
  movePaletteIndexByStep,
  normalizeCommandText,
  rankCommands,
  scoreCommandMatch,
  type PaletteCommand,
} from "./commandPalette.js";

const noop = () => {};
const commands: PaletteCommand[] = [
  {
    id: "workspace.agent",
    title: "Open Agent workspace",
    subtitle: "Focus the agent chat",
    category: "workspace",
    keywords: ["chat", "opencode", "sparkles"],
    shortcut: "Ctrl+Shift+O",
    action: noop,
  },
  {
    id: "workspace.git",
    title: "Open Git workspace",
    subtitle: "Git status and commits",
    category: "workspace",
    keywords: ["git", "branch", "commit"],
    shortcut: "Ctrl+Shift+G",
    action: noop,
  },
  {
    id: "panel.docker",
    title: "Toggle Docker panel",
    subtitle: "Containers, images, volumes",
    category: "panel",
    keywords: ["docker", "containers"],
    action: noop,
  },
  {
    id: "project.switch.abc",
    title: "Switch project to Alpha",
    subtitle: "/home/me/alpha",
    category: "project",
    keywords: ["alpha", "project"],
    action: noop,
  },
  {
    id: "task.1",
    title: "Switch task to Fix login",
    subtitle: "fix/login",
    category: "task",
    keywords: ["fix", "login", "worktree"],
    action: noop,
  },
  {
    id: "settings.open",
    title: "Open Settings",
    category: "settings",
    keywords: ["preferences", "config"],
    action: noop,
  },
];

assert.equal(WORKSPACE_PANEL_EVENT, "infinite-workspace-panel");
assert.deepEqual([...WORKSPACE_PANEL_IDS], [
  "agent",
  "orchestrator",
  "terminal",
  "git",
  "code",
]);
assert.equal(isWorkspacePanelId("orchestrator"), true);
assert.equal(isWorkspacePanelId("agent"), true);
assert.equal(isWorkspacePanelId("inbox"), false);
assert.equal(isWorkspacePanelId(null), false);
assert.deepEqual([...COMMAND_CATEGORY_ORDER], [
  "workspace",
  "panel",
  "project",
  "task",
  "navigation",
  "settings",
]);
assert.equal(COMMAND_CATEGORY_LABELS.workspace, "Workspace");
assert.equal(normalizeCommandText("  OPEN   Settings \n"), "open settings");
assert.equal(normalizeCommandText(undefined), "");
assert.equal(normalizeCommandText(123), "");

// Empty query matches all with score 0 and preserves order.
assert.equal(scoreCommandMatch(commands[0], ""), 0);
assert.equal(scoreCommandMatch(commands[0], "   "), 0);
assert.deepEqual(rankCommands(commands, "").map((c) => c.id), commands.map((c) => c.id));
assert.equal(filterCommands(commands, "").length, commands.length);

// Matching tokens, ordering by score.
const git = scoreCommandMatch(commands[1], "git");
const docker = scoreCommandMatch(commands[2], "docker");
const agent = scoreCommandMatch(commands[0], "agent");
assert.ok(git !== null && docker !== null && agent !== null);
assert.equal(scoreCommandMatch(commands[0], "zzzzz"), null);
assert.equal(scoreCommandMatch(commands[0], "agent zzzzz"), null);

// Substring, keyword, subtitle, and word-prefix matches.
assert.notEqual(scoreCommandMatch(commands[0], "open"), null);
assert.notEqual(scoreCommandMatch(commands[0], "opencode"), null);
assert.notEqual(scoreCommandMatch(commands[0], "focus"), null);
assert.notEqual(scoreCommandMatch(commands[2], "containers"), null);
assert.notEqual(scoreCommandMatch(commands[3], "alpha"), null);
assert.notEqual(scoreCommandMatch(commands[5], "preferences"), null);
assert.notEqual(scoreCommandMatch(commands[0], "wa"), null); // subsequence "wa" in workspace
assert.equal(scoreCommandMatch(commands[0], "wz"), null);

// Multi-token query must match every token.
assert.notEqual(scoreCommandMatch(commands[5], "open settings"), null);
assert.deepEqual(
  rankCommands(commands, "open settings").map((c) => c.id),
  ["settings.open"],
);

// Exact title outranks prefix, prefix outranks generic include.
const scoringCommands: PaletteCommand[] = [
  { id: "a", title: "Open Settings", category: "settings", action: noop },
  { id: "b", title: "Open settings panel", category: "settings", action: noop },
  { id: "c", title: "Reopen settings", category: "settings", action: noop },
];
const ranked = rankCommands(scoringCommands, "open settings");
assert.deepEqual(ranked.map((c) => c.id), ["a", "b", "c"]);
assert.ok(
  scoreCommandMatch(scoringCommands[0], "open settings")! >
    scoreCommandMatch(scoringCommands[1], "open settings")!,
);
assert.ok(
  scoreCommandMatch(scoringCommands[1], "open settings")! >
    scoreCommandMatch(scoringCommands[2], "open settings")!,
);

// Tie-breaker preserves source order.
const tied: PaletteCommand[] = [
  { id: "t1", title: "Same", category: "settings", action: noop },
  { id: "t2", title: "Same", category: "settings", action: noop },
];
assert.deepEqual(rankCommands(tied, "same").map((c) => c.id), ["t1", "t2"]);

// Grouping follows category order and skips empty categories.
const groups = groupCommands(commands, "");
assert.deepEqual(
  groups.map((g) => g.category),
  ["workspace", "panel", "project", "task", "settings"],
);
assert.equal(groups[0].label, "Workspace");
assert.deepEqual(
  flattenCommandGroups(groups).map((c) => c.id),
  commands.map((c) => c.id),
);
const filteredGroups = groupCommands(commands, "docker");
assert.deepEqual(filteredGroups.map((g) => g.category), ["panel"]);
assert.equal(filteredGroups[0].commands[0].id, "panel.docker");
assert.deepEqual(groupCommands(commands, "zzzzz"), []);
assert.deepEqual(flattenCommandGroups([]), []);

// Selection wrap helpers.
assert.equal(clampPaletteIndex(0, 0), -1);
assert.equal(clampPaletteIndex(-3, 5), 0);
assert.equal(clampPaletteIndex(9, 5), 4);
assert.equal(clampPaletteIndex(Number.NaN, 5), 0);
assert.equal(clampPaletteIndex(2, 5), 2);
assert.equal(movePaletteIndex(0, 1, 3), 1);
assert.equal(movePaletteIndex(2, 1, 3), 0);
assert.equal(movePaletteIndex(0, -1, 3), 2);
assert.equal(movePaletteIndex(-1, 1, 3), 1);
assert.equal(movePaletteIndex(0, 2, 3), 2);
assert.equal(movePaletteIndex(0, -2, 3), 1);
assert.equal(movePaletteIndex(0, 1, 0), -1);
assert.equal(movePaletteIndexByStep(1, 1, 3), 2);
assert.equal(movePaletteIndexByStep(0, -1, 3), 2);

console.log("commandPalette.check: ok");
