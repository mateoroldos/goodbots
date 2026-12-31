import type { Theme } from "#lib/settings/theme.ts";

export const themeWords = {
  system: "System",
  light: "Light",
  dark: "Dark",
} as const satisfies Record<Theme, string>;
