import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { Drawer } from "expo-router/drawer";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ensureNotifications } from "@/agent/notify";
import { startKeepAlive } from "@/agent/keepAlive";
import { useGlobalNotifications } from "@/agent/useGlobalNotifications";
import { BackButton, SidebarContent } from "@/components/Sidebar";
import { initConfig } from "@/config";
import { hydratePrefs } from "@/lib/prefs";
import { useAppStore } from "@/stores/useAppStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { theme } from "@/theme";

export default function RootLayout() {
  const router = useRouter();
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledRef = useRef<string | null>(null);
  useGlobalNotifications();

  const [fontsLoaded] = useFonts([
    {
      fontFamily: theme.mono,
      fontDefinitions: [
        { path: require("../assets/fonts/JetBrainsMono-Regular.ttf"), weight: "400", style: "normal" },
        { path: require("../assets/fonts/JetBrainsMono-Bold.ttf"), weight: "700", style: "normal" },
        { path: require("../assets/fonts/JetBrainsMono-Italic.ttf"), weight: "400", style: "italic" },
      ],
    },
  ]);

  useEffect(() => {
    void initConfig()
      .then(() => hydratePrefs())
      .then(() => useSettingsStore.getState().load())
      .then(async () => {
        if (!useSettingsStore.getState().notify) return;
        await ensureNotifications();
        void startKeepAlive();
      });
  }, []);

  useEffect(() => {
    const req = lastResponse?.notification.request;
    if (!req || handledRef.current === req.identifier) return;
    handledRef.current = req.identifier;
    const data = req.content.data as {
      projectId?: string;
      sessionId?: string;
    } | null;
    if (data?.projectId) useAppStore.getState().setActiveProject(data.projectId);
    if (data?.sessionId) useAppStore.getState().requestSession(data.sessionId);
    router.navigate("/");
  }, [lastResponse, router]);

  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Drawer
          drawerContent={(props) => <SidebarContent {...props} />}
          screenOptions={{
            headerStyle: { backgroundColor: theme.bgAlt },
            headerTintColor: theme.fg,
            headerLeft: () => <BackButton />,
            headerLeftContainerStyle: { paddingStart: theme.pad },
            sceneStyle: { backgroundColor: theme.bg },
            drawerType: "front",
            // Only a narrow strip at the screen edge opens the drawer. Making
            // this the full window width (it was) turned every horizontal drag
            // anywhere into a drawer pan, so horizontal lists (harness tabs,
            // chips, terminal key bar, tabs) could never scroll.
            swipeEdgeWidth: 40,
          }}
        >
          <Drawer.Screen name="(tabs)" options={{ headerShown: false }} />
          <Drawer.Screen name="monitor" options={{ headerShown: false }} />
          <Drawer.Screen name="usage" options={{ headerShown: false }} />
          <Drawer.Screen name="docker" options={{ headerShown: false }} />
          <Drawer.Screen name="connections" options={{ title: "Connections" }} />
          <Drawer.Screen name="files" options={{ headerShown: false }} />
          <Drawer.Screen name="projects" options={{ title: "Projects" }} />
          <Drawer.Screen name="settings" options={{ title: "Settings" }} />
        </Drawer>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
