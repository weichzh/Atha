// The reading profile is independent of application appearance. Missing defaults
// are valid v1 records; reading them must not write back a new record.
export const DEFAULT_DAY_THEME = "light";
export const DEFAULT_NIGHT_THEME = "dark";
export const READER_DAY_THEMES = /** @type {const} */ (["light", "paper"]);
export const READER_NIGHT_THEMES = /** @type {const} */ (["dark", "warm-dark"]);
export const READER_THEMES = /** @type {const} */ (["system", ...READER_DAY_THEMES, ...READER_NIGHT_THEMES]);

/** @param {{dayTheme?: unknown, nightTheme?: unknown}} preferences */
export function validReaderThemeDefaults(preferences) {
  return (
    (!Object.hasOwn(preferences, "dayTheme") || READER_DAY_THEMES.some(theme => theme === preferences.dayTheme)) &&
    (!Object.hasOwn(preferences, "nightTheme") || READER_NIGHT_THEMES.some(theme => theme === preferences.nightTheme))
  );
}

/**
 * @param {{
 *   theme: typeof READER_THEMES[number],
 *   dayTheme?: typeof READER_DAY_THEMES[number],
 *   nightTheme?: typeof READER_NIGHT_THEMES[number]
 * }} preferences
 * @param {boolean} [systemDark]
 */
export function resolveReaderPalette(preferences, systemDark = globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false) {
  if (preferences.theme !== "system") return preferences.theme;
  return systemDark
    ? preferences.nightTheme ?? DEFAULT_NIGHT_THEME
    : preferences.dayTheme ?? DEFAULT_DAY_THEME;
}

/** @param {string} palette */
export function readerPaletteTone(palette) {
  return READER_NIGHT_THEMES.some(theme => theme === palette) ? "dark" : "light";
}
