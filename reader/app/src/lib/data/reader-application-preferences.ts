import { READER_THEMES, validReaderThemeDefaults } from "../../../../web/reader-themes.mjs";
import type { ReaderApplicationPreferences } from "../types.ts";

export const DEFAULT_APPLICATION_PREFS: Readonly<ReaderApplicationPreferences> = Object.freeze({
  theme: "system",
  brightness: 100,
  fontSize: 19,
  fontFamily: "book",
  density: "standard",
});

export type ReaderTypography = Pick<ReaderApplicationPreferences, "brightness" | "fontSize" | "fontFamily" | "density">;

export const readerTypography = {
  fontSize: { min: 16, max: 40, step: 1 },
  brightness: { min: 70, max: 120, step: 1 },
  fontFamily: [
    { value: "book", label: "书籍原设" },
    { value: "serif", label: "人文衬线" },
    { value: "sans", label: "现代无衬线" },
  ],
  density: [
    { value: "compact", label: "紧凑" },
    { value: "standard", label: "标准" },
    { value: "comfortable", label: "舒展" },
  ],
} as const satisfies {
  [K in keyof ReaderTypography]: ReaderTypography[K] extends number
    ? { min: number; max: number; step: number }
    : readonly { value: ReaderTypography[K]; label: string }[];
};

export function validateReaderApplicationPreferences(value: unknown): ReaderApplicationPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid-application-preferences");
  }
  const v = value as Record<string, unknown>;
  const theme = v.theme ?? DEFAULT_APPLICATION_PREFS.theme;
  const brightness = v.brightness ?? DEFAULT_APPLICATION_PREFS.brightness;
  const fontSize = v.fontSize ?? DEFAULT_APPLICATION_PREFS.fontSize;
  const fontFamily = v.fontFamily ?? DEFAULT_APPLICATION_PREFS.fontFamily;
  const density = v.density ?? DEFAULT_APPLICATION_PREFS.density;
  if (
    !READER_THEMES.some(candidate => candidate === theme) ||
    !validReaderThemeDefaults(v) ||
    !Number.isInteger(brightness) ||
    Number(brightness) < readerTypography.brightness.min ||
    Number(brightness) > readerTypography.brightness.max ||
    !Number.isInteger(fontSize) ||
    Number(fontSize) < readerTypography.fontSize.min ||
    Number(fontSize) > readerTypography.fontSize.max ||
    !readerTypography.fontFamily.some((option) => option.value === String(fontFamily)) ||
    !readerTypography.density.some((option) => option.value === String(density))
  ) {
    throw new Error("invalid-application-preferences");
  }
  return {
    theme: theme as ReaderApplicationPreferences["theme"],
    ...(Object.hasOwn(v, "dayTheme") ? { dayTheme: v.dayTheme as ReaderApplicationPreferences["dayTheme"] } : {}),
    ...(Object.hasOwn(v, "nightTheme") ? { nightTheme: v.nightTheme as ReaderApplicationPreferences["nightTheme"] } : {}),
    brightness: Number(brightness),
    fontSize: Number(fontSize),
    fontFamily: fontFamily as ReaderApplicationPreferences["fontFamily"],
    density: density as ReaderApplicationPreferences["density"],
  };
}
