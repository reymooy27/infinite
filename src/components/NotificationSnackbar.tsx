import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { newNotifications, type AppNotification } from "@/lib/notifications";
import {
  getNotificationsSnapshot,
  subscribeNotifications,
} from "@/lib/notificationStore";

const VISIBLE_LIMIT = 3;
const DISMISS_MS = 5000;

/** Floating in-app alert for notifications arriving while the tab is visible. */
export default function NotificationSnackbar() {
  const notifications = useSyncExternalStore(
    subscribeNotifications,
    getNotificationsSnapshot,
    getNotificationsSnapshot,
  );
  const [snackbars, setSnackbars] = useState<AppNotification[]>([]);
  const mountedAt = useRef(Date.now());
  const shown = useRef(new Set<string>());

  useEffect(() => {
    const fresh = newNotifications(notifications, mountedAt.current, shown.current);
    if (fresh.length === 0) return;
    for (const entry of fresh) shown.current.add(entry.id);
    // A hidden tab already gets the OS notification; replaying them on return
    // would stack stale alerts over the app.
    if (document.visibilityState !== "visible") return;
    setSnackbars((current) => [...current, ...fresh].slice(-VISIBLE_LIMIT));
  }, [notifications]);

  // FIFO: the oldest alert leaves after DISMISS_MS, so each one gets at least
  // that long without needing a timer per item.
  useEffect(() => {
    if (snackbars.length === 0) return;
    const timer = setTimeout(
      () => setSnackbars((current) => current.slice(1)),
      DISMISS_MS,
    );
    return () => clearTimeout(timer);
  }, [snackbars]);

  if (snackbars.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-2 z-[10070] flex flex-col items-center gap-1.5 px-3"
    >
      {snackbars.map((entry) => (
        <div
          key={entry.id}
          className="pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-xl border border-neutral-700 bg-neutral-900/95 px-3 py-2 shadow-2xl backdrop-blur-md"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-neutral-100">
              {entry.title}
            </p>
            {entry.body && (
              <p className="mt-0.5 line-clamp-2 break-words text-[11px] leading-relaxed text-neutral-400">
                {entry.body}
              </p>
            )}
          </div>
          <button
            onClick={() =>
              setSnackbars((current) =>
                current.filter((item) => item.id !== entry.id),
              )
            }
            aria-label="Dismiss notification"
            className="shrink-0 rounded p-0.5 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-200 cursor-pointer"
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
