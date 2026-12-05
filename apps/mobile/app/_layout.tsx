import { Stack } from "expo-router";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ensureNotifications } from "@/agent/notify";
import { MenuButton, Sidebar } from "@/components/Sidebar";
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
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.bgAlt },
          headerTintColor: theme.fg,
          contentStyle: { backgroundColor: theme.bg },
          headerLeft: () => <MenuButton />,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="monitor" options={{ headerShown: false }} />
        <Stack.Screen name="docker" options={{ headerShown: false }} />
        <Stack.Screen name="connections" options={{ title: "Connections" }} />
        <Stack.Screen name="projects" options={{ title: "Projects" }} />
        <Stack.Screen name="settings" options={{ title: "Settings" }} />
      </Stack>
      <Sidebar />
    </SafeAreaProvider>
  );
}