import { Ionicons } from "@expo/vector-icons";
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
      <Tabs.Screen
        name="index"
        options={{
          title: "Agent",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="sparkles-outline" color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="terminal"
        options={{
          title: "Terminal",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="terminal-outline" color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="git"
        options={{
          title: "Git",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="git-branch-outline" color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="code"
        options={{
          title: "Code",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="code-slash-outline" color={color as string} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
