import { Tabs } from "expo-router";
import { theme } from "@/theme";

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: theme.bgAlt,
          borderTopColor: theme.border,
        },
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.fgDim,
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Agent" }} />
      <Tabs.Screen name="terminal" options={{ title: "Terminal" }} />
      <Tabs.Screen name="git" options={{ title: "Git" }} />
      <Tabs.Screen name="code" options={{ title: "Code" }} />
    </Tabs>
  );
}
