export const theme = {
  bg: "#0a0a0a",
  bgAlt: "#141414",
  bgElevated: "#1c1c1c",
  border: "#262626",
  fg: "#e0e0e0",
  fgDim: "#8a8a8a",
  accent: "#3b82f6",
  ok: "#22c55e",
  warn: "#f59e0b",
  danger: "#ef4444",
  mono: "monospace",
  radius: 10,
  pad: 12,
} as const;

export type Theme = typeof theme;
