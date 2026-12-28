import assert from "node:assert/strict";
import {
  ACTION_LABELS,
  TRIGGER_LABELS,
  automationFromPlugin,
  automationId,
  automationInputFromPlugin,
  automationPrefKey,
  createAutomation,
  createBuiltinPlugins,
  createPlugin,
  deleteAutomation,
  deletePlugin,
  dueAutomations,
  formatInterval,
  isAutomationDue,
  isSafeAutomationUrl,
  markAutomationRun,
  nextAutomationRunAt,
  normalizeAutomations,
  normalizeInterval,
  normalizePlugins,
  parseAutomationTags,
  pluginId,
  pluginPrefKey,
  searchAutomations,
  searchPlugins,
  summarizeAutomationWorkspace,
  toggleAutomationEnabled,
  togglePluginEnabled,
  updateAutomation,
  updatePlugin,
  validateActionPayload,
  allWorkspaceTags,
  type Automation,
} from "./automationPlugins.js";

// Basic predicates/validation.
assert.equal(isSafeAutomationUrl("https://example.com/docs"), true);
assert.equal(isSafeAutomationUrl("http://localhost:3000"), true);
assert.equal(isSafeAutomationUrl("javascript:alert(1)"), false);
assert.equal(isSafeAutomationUrl("file:///etc/passwd"), false);
assert.equal(isSafeAutomationUrl("not a url"), false);
assert.equal(isSafeAutomationUrl(""), false);
assert.equal(isSafeAutomationUrl(null), false);

assert.equal(validateActionPayload("prompt", "  hi  "), null);
assert.equal(validateActionPayload("prompt", "  "), "Prompt is required");
assert.equal(validateActionPayload("command", "npm test"), null);
assert.equal(validateActionPayload("command", ""), "Command is required");
assert.equal(validateActionPayload("url", "https://example.com"), null);
assert.equal(validateActionPayload("url", "ftp://example.com"), "Only http(s) URLs can be opened");
assert.equal(validateActionPayload("nope", "x"), "Unknown automation action");

assert.equal(normalizeInterval(undefined), 30);
assert.equal(normalizeInterval("60"), 60);
assert.equal(normalizeInterval(0), 1);
assert.equal(normalizeInterval(99999), 1440);
assert.equal(normalizeInterval(5.9), 5);
assert.equal(normalizeInterval("bad"), 30);

assert.deepEqual(parseAutomationTags("api, #review , api\nQA"), ["api", "review", "QA"]);
assert.deepEqual(parseAutomationTags(["a", " A ", "b"]), ["a", "b"]);
assert.deepEqual(parseAutomationTags(undefined), []);

assert.equal(automationId(1000, () => 0), "auto-rs-0");
assert.equal(pluginId(1000, () => 0), "plug-rs-0");
assert.equal(automationPrefKey("proj-1"), "automations:proj-1");
assert.equal(automationPrefKey("  "), "automations:default");
assert.equal(pluginPrefKey("proj-1"), "plugins:proj-1");
assert.equal(ACTION_LABELS.prompt, "Draft in agent");
assert.equal(TRIGGER_LABELS.interval, "Interval");

// Creation validation + defaults.
assert.equal(
  createAutomation({ name: "x", action: "url", payload: "javascript:alert(1)" }, 1000, "bad"),
  null,
);
assert.equal(
  createAutomation({ name: "x", action: "command", payload: "  " }, 1000, "bad"),
  null,
);
const created = createAutomation(
  {
    name: "Sync docs",
    description: "  Draft a docs update  ",
    action: "prompt",
    payload: "Update the docs for the latest change",
    tags: "docs, review, docs",
    trigger: "interval",
    intervalMinutes: 90,
    enabled: true,
  },
  1000,
  "a1",
);
assert.deepEqual(created, {
  id: "a1",
  name: "Sync docs",
  description: "Draft a docs update",
  action: "prompt",
  payload: "Update the docs for the latest change",
  trigger: "interval",
  intervalMinutes: 90,
  enabled: true,
  tags: ["docs", "review"],
  lastRunAt: null,
  createdAt: 1000,
  updatedAt: 1000,
});
const fallback = createAutomation(
  { name: " ", action: "command", payload: "npm test\n--watch" },
  2000,
  "a2",
);
assert.equal(fallback?.name, "npm test");
assert.equal(fallback?.trigger, "manual");
assert.equal(fallback?.intervalMinutes, 30);
assert.equal(fallback?.enabled, true);

// Normalize filtering/dedupe/fallbacks and sorting enabled first/updated desc.
const normalized = normalizeAutomations(
  [
    null,
    { id: "a", name: "Disabled", action: "prompt", payload: "x", enabled: false, createdAt: 1, updatedAt: 50 },
    { id: "a", name: "Dup", action: "prompt", payload: "x", createdAt: 1, updatedAt: 99 },
    { id: "", name: "No id", action: "prompt", payload: "x" },
    { id: "bad-action", name: "Bad", action: "shell", payload: "x" },
    { id: "bad-url", name: "Bad url", action: "url", payload: "ftp://x" },
    { id: "b", action: "url", payload: "https://example.com", trigger: "weird", tags: "docs", createdAt: "no", updatedAt: 5 },
    { id: "c", name: "Enabled", action: "command", payload: "npm run lint", createdAt: 10, updatedAt: 20 },
  ],
  999,
);
assert.deepEqual(normalized.map((entry) => entry.id), ["c", "b", "a"]);
assert.equal(normalized[0].enabled, true);
assert.equal(normalized[1].name, "https://example.com");
assert.equal(normalized[1].trigger, "manual");
assert.equal(normalized[1].createdAt, 999);
assert.equal(normalized[1].updatedAt, 5);
assert.deepEqual(normalized[1].tags, ["docs"]);
assert.equal(normalized[2].enabled, false);

// Update/toggle/mark/delete.
let automations: Automation[] = [created as Automation, fallback as Automation];
assert.equal(updateAutomation(automations, "missing", { name: "x" }, 3000), automations);
assert.equal(updateAutomation(automations, "a1", { payload: "  " }, 3000), automations);
assert.equal(updateAutomation(automations, "a1", { action: "url", payload: "ftp://x" }, 3000), automations);
automations = updateAutomation(
  automations,
  "a1",
  { name: "Updated", description: "new", action: "command", payload: "npm run build", tags: "build", intervalMinutes: 15, enabled: false },
  3000,
);
const updated = automations.find((entry) => entry.id === "a1")!;
assert.equal(updated.name, "Updated");
assert.equal(updated.payload, "npm run build");
assert.equal(updated.action, "command");
assert.deepEqual(updated.tags, ["build"]);
assert.equal(updated.intervalMinutes, 15);
assert.equal(updated.enabled, false);
assert.equal(updated.updatedAt, 3000);
assert.equal(automations[0].id, "a2"); // enabled entries first after sort
assert.equal(toggleAutomationEnabled(automations, "missing", 4000), automations);
automations = toggleAutomationEnabled(automations, "a1", 4000);
assert.equal(automations[0].id, "a1");
assert.equal(automations[0].enabled, true);
const beforeMark = automations;
automations = markAutomationRun(automations, "a1", 5000);
assert.equal(automations.find((entry) => entry.id === "a1")?.lastRunAt, 5000);
assert.equal(automations.find((entry) => entry.id === "a1")?.updatedAt, 4000);
assert.equal(markAutomationRun(automations, "missing", 6000), automations);
assert.notEqual(beforeMark, automations);
assert.equal(deleteAutomation(automations, "missing"), automations);
assert.deepEqual(deleteAutomation(automations, "a1").map((entry) => entry.id), ["a2"]);

// Scheduling: interval due calculation, disabled/manual ignored.
const scheduled = createAutomation(
  { name: "s", action: "prompt", payload: "hi", trigger: "interval", intervalMinutes: 10 },
  10_000,
  "sched",
)! as Automation;
assert.equal(nextAutomationRunAt(scheduled), 10_000 + 10 * 60_000);
assert.equal(isAutomationDue(scheduled, 10_000 + 10 * 60_000 - 1), false);
assert.equal(isAutomationDue(scheduled, 10_000 + 10 * 60_000), true);
const disabled = { ...scheduled, enabled: false };
assert.equal(nextAutomationRunAt(disabled), null);
assert.equal(isAutomationDue(disabled, Number.MAX_SAFE_INTEGER), false);
const manual = { ...scheduled, trigger: "manual" as const };
assert.equal(nextAutomationRunAt(manual), null);
assert.equal(isAutomationDue(manual, Number.MAX_SAFE_INTEGER), false);
const ran = markAutomationRun([scheduled], "sched", 10_000 + 10 * 60_000)[0];
assert.equal(nextAutomationRunAt(ran), 10_000 + 20 * 60_000);
const due = dueAutomations(
  [
    { ...scheduled, id: "late", name: "Late", lastRunAt: 0, createdAt: 0 },
    { ...scheduled, id: "soon", name: "Soon", lastRunAt: 5_000, createdAt: 0 },
    manual,
    disabled,
  ],
  10_000 + 10 * 60_000,
);
assert.deepEqual(due.map((entry) => entry.id), ["late", "soon"]);
assert.equal(formatInterval(1), "every 1 min");
assert.equal(formatInterval(59), "every 59 min");
assert.equal(formatInterval(60), "every 1h");
assert.equal(formatInterval(90), "every 1h 30m");
assert.equal(formatInterval(0), "every 1 min");

// Search automations.
const searchable = normalizeAutomations(
  [
    { id: "1", name: "Deploy notes", action: "prompt", payload: "write release notes", tags: ["release"], createdAt: 1, updatedAt: 10 },
    { id: "2", name: "Lint", action: "command", payload: "npm run lint", tags: ["quality"], createdAt: 1, updatedAt: 20, enabled: false },
    { id: "3", name: "Docs site", action: "url", payload: "https://example.com/docs", tags: ["docs"], createdAt: 1, updatedAt: 30 },
  ],
  100,
);
assert.deepEqual(searchAutomations(searchable, "").map((e) => e.id), ["3", "1", "2"]);
assert.deepEqual(searchAutomations(searchable, "release notes").map((e) => e.id), ["1"]);
assert.deepEqual(searchAutomations(searchable, "command").map((e) => e.id), ["2"]);
assert.deepEqual(searchAutomations(searchable, "example docs").map((e) => e.id), ["3"]);
assert.deepEqual(searchAutomations(searchable, "zzz"), []);

// Plugins: builtin seeds + CRUD + conversion.
const builtins = createBuiltinPlugins(1000);
assert.equal(builtins.length, 4);
assert.ok(builtins.every((plugin) => plugin.builtin === true && plugin.enabled));
assert.ok(builtins.some((plugin) => plugin.action === "command" && plugin.payload === "npm test"));
const custom = createPlugin(
  { name: "Open dashboard", description: " docs ", action: "url", payload: "https://example.com", tags: "ops, web" },
  2000,
  "p1",
);
assert.deepEqual(custom, {
  id: "p1",
  name: "Open dashboard",
  description: "docs",
  action: "url",
  payload: "https://example.com",
  tags: ["ops", "web"],
  enabled: true,
  createdAt: 2000,
  updatedAt: 2000,
});
assert.equal(createPlugin({ name: "x", action: "url", payload: "javascript:1" }, 2000), null);
assert.equal(createPlugin({ name: "x", action: "command", payload: "" }, 2000), null);

let plugins = [...builtins, custom as NonNullable<typeof custom>];
const normalizedPlugins = normalizePlugins(
  [
    null,
    { id: "p1", action: "url", payload: "https://example.com", enabled: false, createdAt: 5, updatedAt: 6, tags: "ops" },
    { id: "p1", name: "dup", action: "prompt", payload: "x" },
    { id: "bad", action: "url", payload: "ftp://x" },
    { id: "p2", name: "Prompt", action: "prompt", payload: "line1\nline2", createdAt: 1, updatedAt: 2 },
  ],
  999,
);
assert.deepEqual(normalizedPlugins.map((p) => p.id), ["p1", "p2"]);
assert.equal(normalizedPlugins[0].name, "https://example.com");
assert.equal(normalizedPlugins[0].enabled, false);
assert.equal(normalizedPlugins[0].createdAt, 5);
assert.equal(normalizedPlugins[1].name, "Prompt");
assert.deepEqual(normalizePlugins("bad"), []);

assert.equal(updatePlugin(plugins, "missing", { name: "x" }, 3000), plugins);
assert.equal(updatePlugin(plugins, "p1", { payload: "" }, 3000), plugins);
plugins = updatePlugin(plugins, "p1", { name: "Renamed", action: "prompt", payload: "hello world", tags: "ai", enabled: false }, 3000);
const updatedPlugin = plugins.find((p) => p.id === "p1")!;
assert.equal(updatedPlugin.name, "Renamed");
assert.equal(updatedPlugin.action, "prompt");
assert.equal(updatedPlugin.payload, "hello world");
assert.equal(updatedPlugin.enabled, false);
assert.equal(updatedPlugin.updatedAt, 3000);
assert.equal(updatedPlugin.builtin, undefined);
assert.equal(togglePluginEnabled(plugins, "missing", 4000), plugins);
plugins = togglePluginEnabled(plugins, "p1", 4000);
assert.equal(plugins.find((p) => p.id === "p1")?.enabled, true);
assert.equal(deletePlugin(plugins, "missing"), plugins);
assert.equal(deletePlugin(plugins, "p1").some((p) => p.id === "p1"), false);

const plugin = custom!;
assert.deepEqual(automationInputFromPlugin(plugin), {
  name: "Open dashboard",
  description: "docs",
  action: "url",
  payload: "https://example.com",
  trigger: "manual",
  enabled: true,
  tags: ["ops", "web"],
});
const converted = automationFromPlugin(plugin, 5000, "conv");
assert.equal(converted?.id, "conv");
assert.equal(converted?.name, "Open dashboard");
assert.equal(converted?.action, "url");
assert.equal(converted?.trigger, "manual");
assert.deepEqual(searchPlugins(plugins, "hello").map((p) => p.id), ["p1"]);
assert.equal(searchPlugins(plugins, "lint").length, 1);
assert.equal(searchPlugins(plugins, "zzz").length, 0);

// Summary + tags.
assert.deepEqual(allWorkspaceTags([scheduled], [{ ...plugin, tags: ["docs", "OPS"] }]), ["docs", "OPS"].sort((a, b) => a.localeCompare(b)));
const summary = summarizeAutomationWorkspace([scheduled], plugins, 10_000 + 10 * 60_000);
assert.equal(summary.automations, 1);
assert.equal(summary.enabledAutomations, 1);
assert.equal(summary.scheduled, 1);
assert.equal(summary.dueNow, 1);
assert.equal(summary.plugins, plugins.length);
assert.ok(summary.enabledPlugins >= 1);
assert.ok(summary.tags.includes("testing"));

console.log("automationPlugins.check: ok");
