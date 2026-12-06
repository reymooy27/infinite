import { Drawer } from "expo-router/drawer";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ensureNotifications } from "@/agent/notify";
import { MenuButton, SidebarContent } from "@/components/Sidebar";
import { initConfig } from "@/config";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { theme } from "@/theme";

export default function RootLayout() {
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
    void initConfig();
    void useSettingsStore
      .getState()
      .load()
      .then(() => {
        if (useSettingsStore.getState().notify) void ensureNotifications();
      });
  }, []);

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
            headerLeft: () => <MenuButton />,
            sceneStyle: { backgroundColor: theme.bg },
            drawerType: "front",
          }}
        >
          <Drawer.Screen name="(tabs)" options={{ headerShown: false }} />
          <Drawer.Screen name="monitor" options={{ headerShown: false }} />
          <Drawer.Screen name="docker" options={{ headerShown: false }} />
          <Drawer.Screen name="connections" options={{ title: "Connections" }} />
          <Drawer.Screen name="projects" options={{ title: "Projects" }} />
          <Drawer.Screen name="settings" options={{ title: "Settings" }} />
        </Drawer>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
