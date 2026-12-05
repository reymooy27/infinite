import {
  Text as RNText,
  TextInput as RNTextInput,
  type TextInputProps,
  type TextProps,
} from "react-native";
import { theme } from "@/theme";

export function Text({ style, ...props }: TextProps) {
  return <RNText {...props} style={[{ fontFamily: theme.mono }, style]} />;
}

export function TextInput({ style, ...props }: TextInputProps) {
  return <RNTextInput {...props} style={[{ fontFamily: theme.mono }, style]} />;
}
