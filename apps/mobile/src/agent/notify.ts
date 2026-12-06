import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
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

export function shouldNotify(): boolean {
  return useSettingsStore.getState().notify;
}

type NotifyData = { projectId?: string; sessionId?: string };

export async function notify(
  title: string,
  body: string,
  data: NotifyData = {},
): Promise<boolean> {
  try {
    if (!(await ensureNotifications())) return false;
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: "default", data },
      trigger: Platform.OS === "android" ? { channelId: CHANNEL_ID } : null,
    });
    return true;
  } catch {
    return false;
  }
}
