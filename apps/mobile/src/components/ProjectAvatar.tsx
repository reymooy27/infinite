import { useState } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import { getApiBase } from "@/config";

const FALLBACK = require("../../assets/icon.png");

export function ProjectAvatar({
  projectId,
  style,
}: {
  projectId: string;
  style?: StyleProp<ImageStyle>;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <Image
      source={failed ? FALLBACK : { uri: `${getApiBase()}/api/projects/${projectId}/icon` }}
      style={style}
      onError={() => setFailed(true)}
    />
  );
}