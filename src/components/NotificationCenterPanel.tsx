// @ts-nocheck
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  Bell,
  Check,
  CheckCheck,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  NOTIFICATION_KINDS,
  NOTIFICATION_KIND_LABELS,
  filterNotifications,
  formatNotificationTime,
  summarizeNotifications,
  type NotificationKind,
} from "@/lib/notifications";
import {
  clearNotifications,
  deleteNotification,
  getNotificationsSnapshot,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotifications,
} from "@/lib/notificationStore";

interface NotificationCenterPanelProps {
  onClose?: () => void;
}

const KIND_STYLES: Record<NotificationKind, string> = {
  agent: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  question: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  permission: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  terminal: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  system: "bg-neutral-500/15 text-neutral-300 border-neutral-500/30",
};

export default function NotificationCenterPanel({
  onClose,
}: NotificationCenterPanelProps) {
  const notifications = useSyncExternalStore(
    subscribeNotifications,
    getNotificationsSnapshot,
    getNotificationsSnapshot,
  );
  const [readFilter, setReadFilter] = useState<"all" | "unread" | "read">(
    "all",
  );
  const [kindFilter, setKindFilter] = useState<"all" | NotificationKind>("all");
  const [search, setSearch] = useState("");

  const summary = useMemo(
    () => summarizeNotifications(notifications),
    [notifications],
  );
  const filtered = useMemo(
    () =>
      filterNotifications(notifications, {
        read: readFilter,
        kind: kindFilter,
        search,
      }),
    [notifications, readFilter, kindFilter, search],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-950">
      <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-3 py-2">
        <Bell size={14} className="text-neutral-400" />
        <h2 className="text-xs font-semibold text-neutral-100">Inbox</h2>
        {summary.unread > 0 && (
          <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
            {summary.unread} unread
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={() => markAllNotificationsRead()}
            disabled={summary.unread === 0}
            title="Mark all read"
            className="inline-flex items-center gap-1 rounded-md border border-neutral-800 px-2 py-1 text-[11px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCheck size={12} />
            <span className="hidden sm:inline">Mark all read</span>
          </button>
          <button
            onClick={() => clearNotifications()}
            disabled={summary.total === 0}
            title="Clear all notifications"
            className="inline-flex items-center gap-1 rounded-md border border-neutral-800 px-2 py-1 text-[11px] text-neutral-300 transition-colors hover:bg-red-950/60 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={12} />
            <span className="hidden sm:inline">Clear</span>
          </button>
          {onClose && (
            <button
              onClick={onClose}
              title="Close inbox"
              className="inline-flex items-center justify-center rounded-md border border-neutral-800 p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="shrink-0 space-y-2 border-b border-neutral-800 px-3 py-2">
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wide text-neutral-500">
              Total
            </div>
            <div className="text-base font-semibold text-neutral-100">
              {summary.total}
            </div>
          </div>
          <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wide text-blue-400/80">
              Unread
            </div>
            <div className="text-base font-semibold text-blue-300">
              {summary.unread}
            </div>
          </div>
          <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wide text-neutral-500">
              Read
            </div>
            <div className="text-base font-semibold text-neutral-300">
              {summary.read}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={12}
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notifications…"
              className="w-full rounded-md border border-neutral-800 bg-neutral-900 py-1 pl-7 pr-2 text-xs text-neutral-200 placeholder-neutral-600 outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex shrink-0 rounded-md border border-neutral-800 bg-neutral-900 p-0.5">
            {(["all", "unread", "read"] as const).map((value) => (
              <button
                key={value}
                onClick={() => setReadFilter(value)}
                className={`rounded px-2 py-0.5 text-[11px] capitalize transition-colors ${
                  readFilter === value
                    ? "bg-neutral-700 text-white"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            onClick={() => setKindFilter("all")}
            className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
              kindFilter === "all"
                ? "border-neutral-500 bg-neutral-800 text-white"
                : "border-neutral-800 text-neutral-400 hover:text-neutral-200"
            }`}
          >
            All kinds
          </button>
          {NOTIFICATION_KINDS.map((kind) => (
            <button
              key={kind}
              onClick={() => setKindFilter(kind)}
              className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
                kindFilter === kind
                  ? KIND_STYLES[kind]
                  : "border-neutral-800 text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {NOTIFICATION_KIND_LABELS[kind]}
              {summary.byKind[kind] > 0 ? ` ${summary.byKind[kind]}` : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <Bell size={28} strokeWidth={1} className="text-neutral-700" />
            <p className="text-xs font-medium text-neutral-300">
              {notifications.length === 0
                ? "No notifications yet"
                : "No matching notifications"}
            </p>
            <p className="text-[11px] leading-relaxed text-neutral-500">
              {notifications.length === 0
                ? "Agent turns, questions, permission requests, and terminal bells land here."
                : "Try clearing the search or filters."}
            </p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {filtered.map((entry) => (
              <li
                key={entry.id}
                onClick={() => {
                  if (!entry.read) markNotificationRead(entry.id);
                }}
                className={`group rounded-lg border px-3 py-2 transition-colors ${
                  entry.read
                    ? "border-neutral-800/70 bg-neutral-950"
                    : "border-blue-500/25 bg-blue-500/5 hover:bg-blue-500/10 cursor-pointer"
                }`}
              >
                <div className="flex items-start gap-2">
                  <span
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      entry.read ? "bg-neutral-700" : "bg-blue-400"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`truncate text-xs ${
                          entry.read
                            ? "text-neutral-400"
                            : "font-medium text-neutral-100"
                        }`}
                      >
                        {entry.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wide ${KIND_STYLES[entry.kind]}`}
                      >
                        {NOTIFICATION_KIND_LABELS[entry.kind]}
                      </span>
                    </div>
                    {entry.body && (
                      <p className="mt-0.5 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-neutral-400">
                        {entry.body}
                      </p>
                    )}
                    <div className="mt-1 flex items-center gap-2 text-[10px] text-neutral-600">
                      <span>{formatNotificationTime(entry.createdAt)}</span>
                      <span>·</span>
                      <span className="truncate">{entry.tag}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!entry.read && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          markNotificationRead(entry.id);
                        }}
                        title="Mark read"
                        className="rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-emerald-300"
                      >
                        <Check size={12} />
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteNotification(entry.id);
                      }}
                      title="Delete notification"
                      className="rounded p-1 text-neutral-600 transition-colors hover:bg-neutral-800 hover:text-red-400"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
