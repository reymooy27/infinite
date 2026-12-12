import { useState } from "react";
import { Image, View, type ImageStyle, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "@/components/Text";
import { getApiBase } from "@/config";

function hue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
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

  if (failed) {
    const initial = (name.trim()[0] ?? "?").toUpperCase();
    return (
      <View
        style={[
          style as StyleProp<ViewStyle>,
          { alignItems: "center", justifyContent: "center", backgroundColor: `hsl(${hue(name)}, 55%, 42%)` },
        ]}
      >
        <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>{initial}</Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri: `${getApiBase()}/api/projects/${projectId}/icon` }}
      style={style}
      onError={() => setFailed(true)}
    />
  );
}