import { Platform } from "react-native";
import BackgroundService, {
  type BackgroundTaskOptions,
} from "react-native-background-actions";

// Android-only keep-alive: a foreground service holds the process open so the
// OpenCode SSE stream stays connected and local notifications keep firing while
// the app is backgrounded. The task body just idles; the service is the point.
const OPTIONS: BackgroundTaskOptions = {
  taskName: "infinite-agent",
  taskTitle: "Infinite",
  taskDesc: "Notifikasi agen aktif",
  taskIcon: { name: "ic_launcher", type: "mipmap" },
  color: "#0a0a0a",
  linkingURI: "infinite://",
  foregroundServiceType: ["dataSync"],
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function startKeepAlive(): Promise<void> {
  if (Platform.OS !== "android" || BackgroundService.isRunning()) return;
  try {
    await BackgroundService.start(async () => {
      while (BackgroundService.isRunning()) await sleep(10000);
    }, OPTIONS);
  } catch {
    // start rejected (e.g. FGS permission) — fall back to foreground-only notifs
  }
}

export async function stopKeepAlive(): Promise<void> {
  if (Platform.OS !== "android" || !BackgroundService.isRunning()) return;
  try {
    await BackgroundService.stop();
  } catch {
    // already stopped
  }
}
