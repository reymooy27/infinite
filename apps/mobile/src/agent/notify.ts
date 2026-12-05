import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";
import { useSettingsStore } from "@/stores/useSettingsStore";

const CHANNEL_ID = "agent";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let ready = false;

/** Ask for permission + create the Android channel. Idempotent. */
export async function ensureNotifications(): Promise<boolean> {
  if (ready) return true;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Agent",
      importance: Notifications.AndroidImportance.HIGH,
    }).catch(() => {});
  }
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) {
    perm = await Notifications.requestPermissionsAsync();
  }
  ready = perm.granted;
  return ready;
}

/** True only when notifications are enabled and the app is not on screen. */
export function shouldNotify(): boolean {
  return useSettingsStore.getState().notify && AppState.currentState !== "active";
}

export async function notify(title: string, body: string): Promise<void> {
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: "default" },
      trigger: Platform.OS === "android" ? { channelId: CHANNEL_ID } : null,
    });
  } catch {
    // best-effort; never let a failed notification break the stream
  }
}
