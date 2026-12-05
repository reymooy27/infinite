import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ensureNotifications } from "@/agent/notify";
import { MenuButton, Sidebar } from "@/components/Sidebar";
import { initConfig } from "@/config";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { theme } from "@/theme";

export default function RootLayout() {
  useEffect(() => {
    void initConfig();
    void useSettingsStore
      .getState()
      .load()
      .then(() => {
        if (useSettingsStore.getState().notify) void ensureNotifications();
      });
  }, []);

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
        <Stack.Screen name="monitor" options={{ title: "System Monitor" }} />
        <Stack.Screen name="docker" options={{ title: "Docker" }} />
        <Stack.Screen name="connections" options={{ title: "Connections" }} />
        <Stack.Screen name="projects" options={{ title: "Projects" }} />
        <Stack.Screen name="settings" options={{ title: "Settings" }} />
      </Stack>
      <Sidebar />
    </SafeAreaProvider>
  );
}