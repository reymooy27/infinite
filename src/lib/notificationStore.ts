import { getPref, setPref } from "@/lib/prefs";
import {
  NOTIFICATION_PREF_KEY,
  deleteNotification as deleteEntry,
  markAllNotificationsRead as markAllRead,
  markNotificationRead as markOneRead,
  normalizeNotifications,
  recordNotification,
  unreadNotificationCount,
  type AppNotification,
  type NotificationInput,
} from "@/lib/notifications";

export const NOTIFICATIONS_CHANGED_EVENT = "infinite-notifications-changed";

let cache: AppNotification[] | null = null;
const listeners = new Set<() => void>();

function read(): AppNotification[] {
  if (!cache) {
    cache = normalizeNotifications(
      getPref<unknown>(NOTIFICATION_PREF_KEY, []),
    );
  }
  return cache;
}

function write(next: AppNotification[]) {
  cache = next;
  setPref(NOTIFICATION_PREF_KEY, next);
  for (const listener of listeners) listener();
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(NOTIFICATIONS_CHANGED_EVENT, {
        detail: { unread: unreadNotificationCount(next) },
      }),
    );
  }
}

export function subscribeNotifications(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getNotificationsSnapshot(): AppNotification[] {
  return read();
}

/** Record an alert in the in-app center. Returns the latest list. */
export function pushNotification(
  input: NotificationInput,
): AppNotification[] {
  const current = read();
  const next = recordNotification(current, input, Date.now());
  if (next !== current) write(next);
  return next;
}

export function markNotificationRead(
  id: string,
  readState = true,
): AppNotification[] {
  const current = read();
  const next = markOneRead(current, id, readState);
  if (next !== current) write(next);
  return next;
}

export function markAllNotificationsRead(): AppNotification[] {
  const current = read();
  const next = markAllRead(current);
  if (next !== current) write(next);
  return next;
}

export function deleteNotification(id: string): AppNotification[] {
  const current = read();
  const next = deleteEntry(current, id);
  if (next !== current) write(next);
  return next;
}

export function clearNotifications(): AppNotification[] {
  const current = read();
  if (current.length === 0) return current;
  const next: AppNotification[] = [];
  write(next);
  return next;
}

/** Reload from prefs after hydration and notify subscribers if changed. */
export function reloadNotifications(): AppNotification[] {
  cache = null;
  const next = read();
  for (const listener of listeners) listener();
  return next;
}
