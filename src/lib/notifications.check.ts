import assert from "node:assert/strict";
import {
  NOTIFICATION_KINDS,
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_LIMIT,
  NOTIFICATION_PREF_KEY,
  createNotification,
  deleteNotification,
  filterNotifications,
  formatNotificationTime,
  inferNotificationKind,
  isNotificationKind,
  markAllNotificationsRead,
  markNotificationRead,
  newNotifications,
  normalizeNotifications,
  notificationId,
  recordNotification,
  summarizeNotifications,
  unreadNotificationCount,
  type AppNotification,
} from "./notifications.js";

assert.equal(NOTIFICATION_PREF_KEY, "notifications");
assert.equal(NOTIFICATION_LIMIT, 100);
assert.deepEqual([...NOTIFICATION_KINDS], [
  "agent",
  "question",
  "permission",
  "terminal",
  "system",
]);
assert.equal(NOTIFICATION_KIND_LABELS.question, "Question");

assert.equal(isNotificationKind("agent"), true);
assert.equal(isNotificationKind("inbox"), false);
assert.equal(isNotificationKind(null), false);

assert.equal(inferNotificationKind("opencode-question"), "question");
assert.equal(inferNotificationKind("opencode-permission"), "permission");
assert.equal(inferNotificationKind("opencode-done", "Project — OpenCode selesai"), "agent");
assert.equal(inferNotificationKind("claude-code"), "terminal");
assert.equal(inferNotificationKind("terminal-bell"), "terminal");
assert.equal(inferNotificationKind("random", "Claude finished"), "agent");
assert.equal(inferNotificationKind("random", "Something"), "system");
assert.equal(inferNotificationKind("", "Permission needed"), "permission");

assert.equal(notificationId(1000, () => 0), "ntf-rs-0");

// Create + clipping + fallbacks.
assert.equal(createNotification({ title: " ", body: " " }, 1000, "x"), null);
const created = createNotification(
  { title: "  Project — done \n", body: "  Turn   complete  ", tag: "opencode-done" },
  1000,
  "n1",
);
assert.deepEqual(created, {
  id: "n1",
  title: "Project — done",
  body: "Turn complete",
  tag: "opencode-done",
  kind: "agent",
  createdAt: 1000,
  read: false,
});
const untitled = createNotification(
  { title: "", body: "Question waiting", tag: "opencode-question" },
  2000,
  "n2",
);
assert.equal(untitled?.title, "Notification");
assert.equal(untitled?.kind, "question");
const clipped = createNotification(
  { title: "x".repeat(200), body: "y".repeat(700) },
  3000,
  "n3",
);
assert.equal(clipped?.title.length, 160);
assert.equal(clipped?.body.length, 500);
assert.equal(createNotification({ title: "t", body: "b", kind: "permission" as const }, 3000, "n4")?.kind, "permission");

// Normalize filters invalid entries, dedupes, fills fallbacks, sorts desc, caps.
const normalized = normalizeNotifications(
  [
    null,
    { id: "a", title: "Old", body: "x", createdAt: 10, read: true },
    { id: "a", title: "Dup", body: "y", createdAt: 99 },
    { id: "", title: "No id", body: "z" },
    { id: "empty", title: " ", body: " " },
    { id: "q", title: "Need input", body: "choose", tag: "opencode-question", createdAt: "bad" },
    { id: "b", title: "New", body: "y", kind: "weird", createdAt: 50 },
  ],
  999,
);
assert.deepEqual(normalized.map((entry) => entry.id), ["q", "b", "a"]);
assert.equal(normalized[0].kind, "question");
assert.equal(normalized[0].createdAt, 999);
assert.equal(normalized[1].kind, "system");
assert.equal(normalized[2].read, true);
const many = normalizeNotifications(
  Array.from({ length: 120 }, (_, i) => ({
    id: `n${i}`,
    title: "t",
    body: "b",
    createdAt: i,
    read: false,
  })),
  200,
);
assert.equal(many.length, NOTIFICATION_LIMIT);
assert.equal(many[0].id, "n119");
assert.equal(many[99].id, "n20");

// recordNotification dedupes unread same-tag, replaces read tags with new entries.
let entries: AppNotification[] = [created as AppNotification];
entries = recordNotification(
  entries,
  { title: "Project — done again", body: "Next turn", tag: "opencode-done" },
  4000,
  "ignored-id",
);
assert.equal(entries.length, 1);
assert.equal(entries[0].id, "n1");
assert.equal(entries[0].title, "Project — done again");
assert.equal(entries[0].body, "Next turn");
assert.equal(entries[0].createdAt, 4000);
assert.equal(entries[0].read, false);
entries = recordNotification(
  entries,
  { title: "Another project done", body: "ok", tag: "opencode-done" },
  5000,
  "n5",
);
assert.equal(entries.length, 1); // still unread same tag collapses
entries = [markNotificationRead(entries, "n1")[0]];
entries = recordNotification(entries, { title: "New done", body: "ok", tag: "opencode-done" }, 6000, "n6");
assert.deepEqual(entries.map((entry) => entry.id), ["n6", "n1"]);
assert.equal(entries[1].read, true);
const emptyRecord = recordNotification(entries, { title: " ", body: " " }, 7000);
assert.equal(emptyRecord, entries);

// Cap via record.
const full = normalizeNotifications(
  Array.from({ length: 100 }, (_, i) => ({
    id: `f${i}`,
    title: "t",
    body: "b",
    tag: `tag-${i}`,
    createdAt: 100 - i,
    read: false,
  })),
  1000,
);
const capped = recordNotification(full, { title: "New", body: "b", tag: "fresh" }, 2000, "new");
assert.equal(capped.length, NOTIFICATION_LIMIT);
assert.equal(capped[0].id, "new");
assert.equal(capped.some((entry) => entry.id === "f99"), false);

// Read/delete/clear helpers.
assert.equal(markNotificationRead(entries, "missing"), entries);
const markedN6 = markNotificationRead(entries, "n6");
assert.equal(markedN6[0].read, true);
assert.equal(markNotificationRead(markedN6, "n6"), markedN6);
const readAll = markAllNotificationsRead(entries);
assert.equal(readAll.every((entry) => entry.read), true);
assert.equal(markAllNotificationsRead(readAll), readAll);
assert.equal(unreadNotificationCount(entries), 1);
assert.equal(unreadNotificationCount(readAll), 0);
assert.equal(deleteNotification(entries, "missing"), entries);
assert.equal(deleteNotification(entries, "n6").some((entry) => entry.id === "n6"), false);

// Mark explicit read + unread.
let toggleEntry: AppNotification[] = [
  { ...(created as AppNotification), read: false },
];
assert.equal(markNotificationRead(toggleEntry, "n1")[0].read, true);
assert.equal(
  markNotificationRead(readAll, "n1", false).find((entry) => entry.id === "n1")?.read,
  false,
);

// Filter and summarize.
const list: AppNotification[] = [
  { id: "1", title: "Done", body: "Agent turn finished", tag: "opencode-done", kind: "agent", createdAt: 10, read: false },
  { id: "2", title: "Ask", body: "Which option?", tag: "opencode-question", kind: "question", createdAt: 20, read: false },
  { id: "3", title: "Shell", body: "Claude finished", tag: "claude-code", kind: "terminal", createdAt: 30, read: true },
];
assert.deepEqual(filterNotifications(list, { read: "unread" }).map((e) => e.id), ["2", "1"]);
assert.deepEqual(filterNotifications(list, { read: "read" }).map((e) => e.id), ["3"]);
assert.deepEqual(filterNotifications(list, { kind: "terminal" }).map((e) => e.id), ["3"]);
assert.deepEqual(filterNotifications(list, { kind: "all", search: "agent" }).map((e) => e.id), ["1"]);
assert.deepEqual(filterNotifications(list, { search: "which option" }).map((e) => e.id), ["2"]);
assert.deepEqual(filterNotifications(list, { search: "zzz" }), []);
assert.equal(filterNotifications(list).length, 3);

const summary = summarizeNotifications(list);
assert.deepEqual(summary, {
  total: 3,
  unread: 2,
  read: 1,
  byKind: { agent: 1, question: 1, permission: 0, terminal: 1, system: 0 },
});

// Relative time formatting.
const now = 1_000_000_000;
assert.equal(formatNotificationTime(now - 10_000, now), "just now");
assert.equal(formatNotificationTime(now - 5 * 60_000, now), "5m ago");
assert.equal(formatNotificationTime(now - 2 * 3_600_000, now), "2h ago");
assert.equal(formatNotificationTime(now - 3 * 86_400_000, now), "3d ago");
assert.equal(formatNotificationTime(-1, now), "—");
assert.equal(formatNotificationTime(Number.NaN, now), "—");

// Snackbar queue: only alerts raised after mount, never the replayed history.
const oldAlert = createNotification({ title: "old", body: "", tag: "a" }, 1_000, "n1")!;
const freshAlert = createNotification({ title: "fresh", body: "", tag: "b" }, 5_000, "n2")!;
const laterAlert = createNotification({ title: "later", body: "", tag: "c" }, 9_000, "n3")!;
assert.deepEqual(
  newNotifications([oldAlert, freshAlert, laterAlert], 5_000, new Set()).map((e) => e.id),
  ["n2", "n3"],
);
assert.deepEqual(
  newNotifications([oldAlert, freshAlert, laterAlert], 5_000, new Set(["n2"])).map((e) => e.id),
  ["n3"],
);
assert.deepEqual(newNotifications([oldAlert], 5_000, new Set()), []);

console.log("notifications.check: ok");
