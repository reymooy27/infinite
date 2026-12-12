import { useState } from "react";
import { Image } from "expo-image";
import { StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "@/components/Text";
import { getApiBase } from "@/config";

const PALETTE = [
  "#2563eb", "#7c3aed", "#db2777", "#dc2626", "#d97706",
  "#059669", "#0891b2", "#4f46e5", "#65a30d", "#c026d3",
];

function projectColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function ProjectAvatar({
  projectId,
  name,
  style,
}: {
  projectId: string;
  name: string;
  style?: StyleProp<ImageStyle>;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const initial = (name.trim()[0] ?? "?").toUpperCase();

  return (
    <View
      style={[
        style as StyleProp<ViewStyle>,
        styles.box,
        !loaded && { backgroundColor: projectColor(name) },
      ]}
    >
      {!loaded ? <Text style={styles.initial}>{initial}</Text> : null}
      {!failed ? (
        <Image
          source={{ uri: `${getApiBase()}/api/projects/${projectId}/icon` }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          accessible={false}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden", alignItems: "center", justifyContent: "center" },
  initial: { color: "#fff", fontSize: 11, fontWeight: "700" },
});