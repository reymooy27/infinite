export const theme = {
  bg: "#0a0a0a",
  bgAlt: "#141414",
  bgElevated: "#1c1c1c",
  border: "#262626",
  fg: "#e0e0e0",
  fgDim: "#8a8a8a",
  // accent: text/icons/borders/active tint on dark surfaces.
  accent: "#3b82f6",
  // primary: filled controls. Darker blue so white label clears 4.5:1 (AA).
  primary: "#2563eb",
  onPrimary: "#ffffff",
  ok: "#22c55e",
  warn: "#f59e0b",
  danger: "#ef4444",
  diffAdd: "#34d399",
  diffDel: "#fb7185",
  diffHunk: "#38bdf8",
  ahead: "#38bdf8",
  behind: "#fcd34d",
  mono: "JetBrains Mono",
  radius: 10,
  pad: 12,
  // Minimum tap area (Android 48dp; iOS 44pt).
  hit: 48,
} as const;

export type Theme = typeof theme;
