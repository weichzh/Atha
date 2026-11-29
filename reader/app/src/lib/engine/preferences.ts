import { readerBodyInputs, sameReaderInputs } from "../../../../web/navigation.mjs";
import { READER_THEMES, readerPaletteTone, resolveReaderPalette, validReaderThemeDefaults } from "../../../../web/reader-themes.mjs";
import { createStyleModulePackageCodec } from "../../../../web/style-module-package.mjs";
import { validateUserStylesheet } from "../../../../web/user-stylesheet.mjs";
import type {
  PreferencesSnapshot,
  ReaderApplicationPreferences,
  ReaderBookPreferences,
  ReaderEffectivePreferences,
  ReaderPalette,
  StyleModule,
} from "../types.ts";

export const DEFAULT_APPLICATION_PREFS: ReaderApplicationPreferences = Object.freeze({
  theme: "system",
  brightness: 100,
  fontSize: 19,
  fontFamily: "book",
  density: "standard",
});

export const DEFAULT_BOOK_PREFS: ReaderBookPreferences = Object.freeze({
  sourceStyles: true,
  userStylesEnabled: true,
  readingMode: "paged",
  pageMargin: "standard",
  paragraphIndent: "none",
  paragraphSpacing: "book",
  styleModules: [],
});

const MARGIN_PX: Record<ReaderBookPreferences["pageMargin"], number> = {
  narrow: 24,
  standard: 32,
  wide: 48,
};

export const stylePackageCodec = createStyleModulePackageCodec(validateUserStylesheet);

function validateApp(value: unknown): ReaderApplicationPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid-application-preferences");
  }
  const v = value as Record<string, unknown>;
  const theme = v.theme ?? "system";
  const brightness = v.brightness ?? 100;
  const fontSize = v.fontSize ?? 19;
  const fontFamily = v.fontFamily ?? "book";
  const density = v.density ?? "standard";
  if (
    !READER_THEMES.some(candidate => candidate === theme) ||
    !validReaderThemeDefaults(v) ||
    !Number.isInteger(brightness) ||
    Number(brightness) < 70 ||
    Number(brightness) > 120 ||
    !Number.isInteger(fontSize) ||
    Number(fontSize) < 16 ||
    Number(fontSize) > 40 ||
    !["book", "serif", "sans"].includes(String(fontFamily)) ||
    !["compact", "standard", "comfortable"].includes(String(density))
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

function validateBook(value: unknown): ReaderBookPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid-book-preferences");
  }
  const v = value as Record<string, unknown>;
  const sourceStyles = v.sourceStyles ?? true;
  const userStylesEnabled = v.userStylesEnabled ?? true;
  const readingMode = v.readingMode ?? "paged";
  const pageMargin = v.pageMargin ?? "standard";
  const paragraphIndent = v.paragraphIndent === "book" ? "none" : (v.paragraphIndent ?? "none");
  const paragraphSpacing = v.paragraphSpacing ?? "book";
  const rawModules = Array.isArray(v.styleModules) ? v.styleModules : [];
  if (
    typeof sourceStyles !== "boolean" ||
    typeof userStylesEnabled !== "boolean" ||
    !["paged", "scroll"].includes(String(readingMode)) ||
    !["narrow", "standard", "wide"].includes(String(pageMargin)) ||
    !["none", "two"].includes(String(paragraphIndent)) ||
    !["book", "compact", "comfortable"].includes(String(paragraphSpacing))
  ) {
    throw new Error("invalid-book-preferences");
  }
  const modules = [...stylePackageCodec.validateModules(rawModules, true)] as StyleModule[];
  return {
    sourceStyles,
    userStylesEnabled,
    readingMode: readingMode as ReaderBookPreferences["readingMode"],
    pageMargin: pageMargin as ReaderBookPreferences["pageMargin"],
    paragraphIndent: paragraphIndent as ReaderBookPreferences["paragraphIndent"],
    paragraphSpacing: paragraphSpacing as ReaderBookPreferences["paragraphSpacing"],
    styleModules: modules.map((m) => ({ ...m })),
  };
}

export function combinedUserCss(modules: StyleModule[]): string {
  return modules
    .filter((m) => m.enabled && m.css.trim().length > 0)
    .map((m) => m.css)
    .join("\n\n");
}

type ContentStyles = {
  sourceStyles: boolean;
  userStylesEnabled: boolean;
  userStylesheet: string;
  colorScheme: "light" | "dark" | null;
};

export function createReaderPreferences({
  content,
  reader,
  host,
  frame,
  onSync,
}: {
  content: {
    book: HTMLElement;
    setStyles: (styles: ContentStyles) => void;
    styleInputs: () => Omit<ContentStyles, "userStylesEnabled">;
  };
  reader: HTMLElement;
  host: HTMLElement;
  frame: HTMLElement;
  onSync?: (snapshot: PreferencesSnapshot) => void;
}) {
  let application: ReaderApplicationPreferences = { ...DEFAULT_APPLICATION_PREFS };
  let palette: ReaderPalette = resolveReaderPalette(application);
  let book: ReaderBookPreferences = { ...DEFAULT_BOOK_PREFS, styleModules: [] };
  let body: ReturnType<typeof readerBodyInputs> | null = null;
  let styles: ContentStyles | null = null;
  let handlers: {
    onUpdate?: (scope: "application" | "book", patch: Record<string, unknown>) => Promise<unknown>;
    onReset?: (scope: "application" | "book") => Promise<unknown>;
  } = {};

  function computeEffective(): ReaderEffectivePreferences {
    return {
      ...application,
      ...book,
      styleModules: book.styleModules.map((m) => ({ ...m })),
    };
  }

  function snapshot(): PreferencesSnapshot {
    return {
      palette,
      application: { ...application },
      book: { ...book, styleModules: book.styleModules.map((m) => ({ ...m })) },
      effective: computeEffective(),
    };
  }

  function apply(nextApplication: ReaderApplicationPreferences, nextBook: ReaderBookPreferences) {
    const nextPalette = resolveReaderPalette(nextApplication);
    const tone = readerPaletteTone(nextPalette);
    // Warm dark shares dark semantics, but its own selector can change layout.
    const theme = tone === "dark" ? "dark" : nextPalette;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const nextBody = readerBodyInputs({ ...nextApplication, ...nextBook }, nextPalette, theme, dpr);
    const userStylesheet = nextBook.userStylesEnabled ? combinedUserCss(nextBook.styleModules) : "";
    const nextStyles: ContentStyles = {
      sourceStyles: nextBook.sourceStyles,
      userStylesEnabled: Boolean(userStylesheet),
      userStylesheet,
      colorScheme: nextApplication.theme === "system" ? null : tone,
    };
    if (!sameReaderInputs(styles, nextStyles)) {
      content.setStyles(nextStyles);
      styles = nextStyles;
    }

    if (!sameReaderInputs(body, nextBody)) {
      const marginPx = MARGIN_PX[nextBook.pageMargin];
      const padY = nextBook.pageMargin === "wide" ? 56 : nextBook.pageMargin === "narrow" ? 36 : 46;
      frame.style.setProperty("--reader-dpr", String(dpr));
      frame.style.setProperty("--reader-pad-x", `${Math.round(marginPx * dpr)}px`);
      frame.style.setProperty("--reader-pad-y", `${Math.round(padY * dpr)}px`);
      frame.style.setProperty("--reader-column-gap", `${Math.round(48 * dpr)}px`);
      frame.style.setProperty(
        "--reader-col-w",
        "max(120px, min(calc(var(--reader-width, 100vw) - var(--reader-pad-x, 32px) * 2), var(--reader-content-max-width, 760px)))",
      );
      reader.dataset.readingMode = nextBook.readingMode;
      reader.dataset.theme = theme;
      host.dataset.theme = theme;
      for (const element of [host, content.book]) {
        element.dataset.fontFamily = nextApplication.fontFamily;
        element.dataset.density = nextApplication.density;
        element.dataset.readingMode = nextBook.readingMode;
        element.dataset.paragraphIndent = nextBook.paragraphIndent;
        element.dataset.paragraphSpacing = nextBook.paragraphSpacing;
      }
      content.book.dataset.theme = theme;
      if (nextPalette === "warm-dark") content.book.dataset.themePalette = nextPalette;
      else delete content.book.dataset.themePalette;
      body = nextBody;
    }

    const brightness = String(nextApplication.brightness / 100);
    if (frame.style.getPropertyValue("--reader-brightness") !== brightness) {
      frame.style.setProperty("--reader-brightness", brightness);
    }
    application = nextApplication;
    book = nextBook;
    palette = nextPalette;
    const snap = snapshot();
    onSync?.(snap);
    return snap;
  }

  function layoutInputs() {
    return { fontSize: application.fontSize, body, styles: content.styleInputs() };
  }

  function refreshSystemTheme() {
    if (application.theme !== "system" || resolveReaderPalette(application) === palette) return null;
    return apply(application, book);
  }

  function restore(next: { application: unknown; book: unknown }): PreferencesSnapshot {
    return apply(validateApp(next.application), validateBook(next.book));
  }

  function update(scope: "application" | "book", patch: Record<string, unknown>): PreferencesSnapshot {
    return scope === "application"
      ? apply(validateApp({ ...application, ...patch }), book)
      : apply(application, validateBook({ ...book, ...patch }));
  }

  function reset(scope: "application" | "book"): PreferencesSnapshot {
    return scope === "application"
      ? apply({ ...DEFAULT_APPLICATION_PREFS }, book)
      : apply(application, { ...DEFAULT_BOOK_PREFS, styleModules: [] });
  }

  function bind(nextHandlers: typeof handlers) {
    handlers = nextHandlers;
  }

  return Object.freeze({
    bind,
    layoutInputs,
    handlers: () => handlers,
    refreshSystemTheme,
    reset,
    restore,
    snapshot,
    update,
  });
}
